import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dialog } from "@headlessui/react";
import { CompetitorTaskDrawer } from "@/competitors/CompetitorTaskDrawer";
import { shanghaiDate } from "@/lib/date";
import { accountProductApi } from "../accountProductApi";
import { matchesAccount, periodSummary } from "../accountProductPeriodModel";
import { AccountProductPeriodsEditor } from "./AccountProductPeriodsEditor";
import { OperatingProductsManager } from "./OperatingProductsManager";
import "../accountProductPeriods.css";

export function ScheduleAccountsDrawer({ open, accounts = [], loading, saving, error, onClose, onCreate, onRename, onRetry }) {
  const [products, setProducts] = useState([]);
  const [snapshots, setSnapshots] = useState({});
  const [loadError, setLoadError] = useState("");
  const [fetching, setFetching] = useState(false);
  const [search, setSearch] = useState("");
  const [product, setProduct] = useState("all");
  const [expanded, setExpanded] = useState(null);
  const [manager, setManager] = useState(false);
  const [newAccount, setNewAccount] = useState(false);
  const [newName, setNewName] = useState("");
  const [renaming, setRenaming] = useState(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [protection, setProtection] = useState({ dirty: false, busy: false, uncertain: false });
  const [leaveAction, setLeaveAction] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [reload, setReload] = useState(0);
  const [editEpoch, setEditEpoch] = useState(0);
  const [today, setToday] = useState(shanghaiDate);
  const generation = useRef(0);
  const protectionRef = useRef(protection);
  const continueRef = useRef(null);
  const confirmed = useMemo(() => accounts.filter(a => a.status === "confirmed" && !a.mergedIntoAccountId), [accounts]);
  const ids = confirmed.map(a => a.id).join(",");
  const onProtectionChange = useCallback(value => { protectionRef.current = value; setProtection(value); }, []);
  const resetEditing = () => {
    setEditEpoch(value => value + 1);
    onProtectionChange({ dirty: false, busy: false, uncertain: false });
    setExpanded(null); setManager(false); setRenaming(null); setNewAccount(false); setNewName(""); setRenameDraft("");
  };
  const dirty = protection.dirty || Boolean(newName.trim()) || Boolean(renaming && renameDraft !== renaming.displayName);
  const busy = protection.busy || saving;
  const guard = action => {
    if (protectionRef.current.busy || saving) return;
    if (protectionRef.current.dirty || newName.trim() || (renaming && renameDraft !== renaming.displayName)) setLeaveAction(() => action);
    else action();
  };
  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => { if (!protectionRef.current.dirty) setToday(shanghaiDate()); }, 30000);
    return () => clearInterval(timer);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const token = ++generation.current;
    setFetching(true); setLoadError("");
    // 每条账号单独保留错误，失败的配置不能被当作“未配置”。
    Promise.all([accountProductApi.products(), Promise.all(ids.split(",").filter(Boolean).map(async id => {
      try { return [id, { data: await accountProductApi.read(id) }]; }
      catch { return [id, { error: true }]; }
    }))]).then(([dictionary, entries]) => {
      if (generation.current !== token) return;
      setProducts(dictionary); setSnapshots(Object.fromEntries(entries));
    }).catch(() => {
      if (generation.current === token) setLoadError("经营品读取失败，当前信息可能已过期。请重试。");
    }).finally(() => { if (generation.current === token) setFetching(false); });
    return () => { generation.current++; };
  }, [open, ids, reload]);
  useEffect(() => {
    if (!open || !dirty) return;
    const prevent = event => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", prevent);
    return () => window.removeEventListener("beforeunload", prevent);
  }, [open, dirty]);

  const visible = confirmed.filter(a => matchesAccount(a, snapshots[a.id]?.data, search, product, today));
  const failedCount = Object.values(snapshots).filter(s => s.error).length;
  function focusAccount(id) {
    requestAnimationFrame(() => document.getElementById(`account-product-toggle-${id}`)?.focus());
  }
  function saved(account, snapshot) {
    setSnapshots(current => ({ ...current, [account.id]: { data: snapshot } }));
    const removed = !matchesAccount(account, snapshot, search, product, today);
    setFeedback({ account, removed });
    if (removed) { setExpanded(null); requestAnimationFrame(() => document.getElementById("account-product-view-saved")?.focus()); }
  }
  return <>
    <CompetitorTaskDrawer open={open} wide onClose={() => guard(() => { resetEditing(); onClose(); })}
      title="账号管理" description="维护账号与经营品生效时间段；关联直播间仅作参考，不决定经营品归属。" panelId="schedule-accounts-drawer">
      <div className="account-products">
        <div className="ap-toolbar">
          <label className="ap-grow">账号搜索<input type="search" placeholder="名称或 ID" value={search} disabled={busy}
            onChange={e => { const value = e.target.value; guard(() => { resetEditing(); setSearch(value); }); }} /></label>
          <label>当前经营品<select value={product} disabled={busy || fetching || Boolean(loadError)}
            onChange={e => { const value = e.target.value; guard(() => { resetEditing(); setProduct(value); }); }}>
            <option value="all">全部经营品</option><option value="unconfigured">未配置</option>
            {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select></label>
          <button className="ap-button" disabled={busy} onClick={() => guard(() => { resetEditing(); setManager(!manager); })}>管理经营品</button>
          <button className="ap-button ap-primary" disabled={busy} onClick={() => guard(() => { resetEditing(); setNewAccount(true); })}>新增账号</button>
          <button className="ap-button" disabled={busy || fetching || loading} onClick={() => guard(() => { resetEditing(); setReload(n => n + 1); onRetry?.(); })}>刷新</button>
        </div>
        {feedback && <div role="status" className="ap-feedback">已保存。{feedback.removed ? "该账号已不符合当前筛选。" : "当前配置已重新读取。"}
          <button id="account-product-view-saved" className="ap-link" onClick={() => guard(() => {
            resetEditing(); setSearch(String(feedback.account.id)); setProduct("all"); setExpanded(feedback.account.id); focusAccount(feedback.account.id);
          })}>查看该账号</button></div>}
        {(error || loadError) && <p role="alert" className="ap-error">{error || loadError} 请使用上方“刷新”重试。</p>}
        {failedCount > 0 && <p role="alert" className="ap-error">{failedCount} 个账号经营品读取失败，不计入经营品筛选；请刷新重试。</p>}
        {newAccount && <form className="ap-toolbar ap-editor" onSubmit={async e => {
          e.preventDefault(); if (await onCreate(newName.trim())) { setNewName(""); setNewAccount(false); }
        }}><label className="ap-grow">新增账号名称<input autoFocus required maxLength={30} disabled={saving} value={newName} onChange={e => setNewName(e.target.value)} /></label>
          <button className="ap-button ap-primary" disabled={saving || !newName.trim()}>保存账号</button>
          <button className="ap-button" type="button" onClick={() => guard(resetEditing)}>取消</button></form>}
        {manager && !fetching && !loadError && <OperatingProductsManager key={editEpoch} products={products} onChange={setProducts} onProtectionChange={onProtectionChange} />}
        <div className="ap-section-heading"><h3>账号名单 <span className="ap-note">{visible.length} / {confirmed.length}</span></h3>
          <span className="ap-note">当前日期 {today} · 上海时区{fetching ? " · 正在读取…" : ""}</span></div>
        <div className="ap-account-head" aria-hidden="true"><span>账号 / ID</span><span>当前经营品</span><span>当前段日期</span><span>下一次换品</span><span>关联直播间</span><span>操作</span></div>
        {(loading || fetching) && !Object.keys(snapshots).length ? <div role="status" className="ap-skeleton">正在读取账号与经营品…</div> : !visible.length ?
          <div className="ap-skeleton">{confirmed.length ? <>没有符合筛选的账号。<button className="ap-link" onClick={() => guard(() => { resetEditing(); setSearch(""); setProduct("all"); })}>清除筛选</button></> : "暂无正式账号，请新增账号。"}</div> :
          visible.map(account => {
            const record = snapshots[account.id];
            const summary = record?.data ? periodSummary(record.data.periods, today) : {};
            const name = id => products.find(p => String(p.id) === String(id))?.name || `经营品 #${id}`;
            return <article className={`ap-account ${expanded === account.id ? "is-expanded" : ""}`} key={account.id}>
              <div className="ap-account-row">
                <div><strong>{account.displayName}</strong><small>ID {account.id}</small></div>
                <div><span className="ap-mobile-label">当前品</span>{!record ? "读取中…" : record.error ? "读取失败" : summary.current ? name(summary.current.productId) : "未配置"}</div>
                <div className="ap-secondary"><span className="ap-mobile-label">当前段</span>{summary.current ? <>{summary.current.startDate}<br />至 {summary.current.endDate || "持续生效"}</> : "—"}</div>
                <div className="ap-secondary"><span className="ap-mobile-label">下次换品</span>{summary.next ? <>{name(summary.next.productId)}<small>{summary.next.startDate} 生效</small></> : "—"}</div>
                <div className="ap-secondary ap-rooms"><span className="ap-mobile-label">关联直播间</span>{account.roomNames?.join("、") || "尚未关联直播间"}</div>
                <div className="ap-actions">
                  <button id={`account-product-toggle-${account.id}`} className="ap-button" disabled={busy || !record?.data || Boolean(loadError)} aria-expanded={expanded === account.id} aria-controls={`account-product-editor-${account.id}`}
                    onClick={() => guard(() => { resetEditing(); setExpanded(expanded === account.id ? null : account.id); })}>{expanded === account.id ? "收起" : "经营品"}</button>
                  <button className="ap-link" disabled={busy} aria-label={`修改 ${account.displayName} 的账号名称`} onClick={() => guard(() => { resetEditing(); setRenaming(account); setRenameDraft(account.displayName); })}>改名</button>
                </div>
              </div>
              {renaming?.id === account.id && <form className="ap-toolbar ap-editor" onSubmit={async e => {
                e.preventDefault(); if (await onRename(account.id, renameDraft.trim())) setRenaming(null);
              }}><label className="ap-grow">账号名称<input autoFocus required maxLength={30} disabled={saving} value={renameDraft} onChange={e => setRenameDraft(e.target.value)} /></label>
                <button className="ap-button ap-primary" disabled={saving || !renameDraft.trim()}>保存名称</button>
                <button className="ap-button" type="button" onClick={() => guard(resetEditing)}>取消</button>
                <p className="ap-note w-full">改名只更新账号展示名称，名称不能重复；不修改历史数据单。</p></form>}
              {expanded === account.id && record?.data && <div id={`account-product-editor-${account.id}`}>
                <AccountProductPeriodsEditor key={account.id + ":" + editEpoch} account={account} snapshot={record.data} products={products} today={today} onSaved={saved} onProtectionChange={onProtectionChange} />
              </div>}
            </article>;
          })}
      </div>
    </CompetitorTaskDrawer>
    <Dialog open={Boolean(leaveAction)} onClose={() => setLeaveAction(null)} initialFocus={continueRef} className="relative z-[60]">
      <div className="fixed inset-0 bg-ed-ink/35" aria-hidden="true" />
      <div className="fixed inset-0 flex items-center justify-center p-4"><Dialog.Panel className="account-products w-full max-w-md rounded-lg border border-ed-border bg-ed-surface p-6 shadow-xl">
        <Dialog.Title className="text-base font-bold">有未保存的修改</Dialog.Title>
        <Dialog.Description className="ap-note mt-3">{protection.uncertain ? "原操作结果仍待核对。离开不会撤销可能已提交的配置，建议继续编辑并确认原操作结果。" : "离开将丢弃当前输入，不会自动保存。"}</Dialog.Description>
        <div className="ap-actions mt-4"><button ref={continueRef} className="ap-button ap-primary" onClick={() => setLeaveAction(null)}>继续编辑</button>
          <button className="ap-button" onClick={() => { const action = leaveAction; setLeaveAction(null); resetEditing(); action(); }}>放弃修改并离开</button></div>
      </Dialog.Panel></div>
    </Dialog>
  </>;
}
