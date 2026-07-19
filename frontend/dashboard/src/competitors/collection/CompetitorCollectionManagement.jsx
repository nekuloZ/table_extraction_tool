import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  Link2,
  Loader2,
  Monitor,
  Pencil,
  Play,
  Plus,
  RefreshCcw,
  Settings2,
} from "lucide-react";
import { api } from "@/api";
import { StatusPill } from "../../components/StatusPill";
import { CompetitorTaskDrawer } from "../CompetitorTaskDrawer";
import {
  buildCollectionSummary,
  collectionRunLabel,
  collectionRunTone,
  collectionSourceLabel,
  collectionTargetKindLabel,
  connectionKey,
  createCollectionTargetDraft,
  filterCollectionConnections,
  normalizeCategories,
  validateCollectionTargetDraft,
} from "./collectionModel";

const EMPTY_DATA = { accounts: [], targets: [], runs: [], connections: [], devices: [] };
const INPUT_CLASS = "mt-2 h-10 w-full rounded-lg border border-ed-border bg-ed-background px-3 text-sm text-ed-ink outline-none focus:border-ed-focus";

function responseData(response) {
  return Array.isArray(response?.data) ? response.data : [];
}

function formatTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return String(value);
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function latestRunForTarget(targetId, runs) {
  return runs.find((run) => Number(run.watchTargetId) === Number(targetId)) || null;
}

function sourceSummary(target) {
  const connection = target.browserConnection || {};
  return connection.accountName || connection.roomName || target.containerId || "未绑定";
}

function SectionTitle({ icon: Icon, title, description, action }) {
  return (
    <div className="flex flex-col gap-3 border-b border-ed-border pb-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex gap-3">
        <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-ed-primary-soft text-ed-primary">
          <Icon className="h-4 w-4" />
        </span>
        <div>
          <h2 className="text-base font-bold text-ed-ink">{title}</h2>
          <p className="mt-1 text-xs leading-5 text-ed-muted">{description}</p>
        </div>
      </div>
      {action}
    </div>
  );
}

function EmptyPanel({ title, description, action }) {
  return (
    <div className="rounded-xl border border-dashed border-ed-border bg-ed-surface px-5 py-8 text-center">
      <p className="font-semibold text-ed-ink">{title}</p>
      <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-ed-muted">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

function SecondaryButton({ children, ...props }) {
  return <button type="button" className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-ed-border bg-ed-surface px-3 text-sm font-semibold text-ed-ink transition hover:bg-ed-surface-soft disabled:cursor-not-allowed disabled:opacity-60" {...props}>{children}</button>;
}

function PrimaryButton({ children, ...props }) {
  return <button type="button" className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-ed-primary px-4 text-sm font-semibold text-ed-background shadow-sm transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60" {...props}>{children}</button>;
}

function FieldLabel({ children, required = false }) {
  return <label className="block text-sm font-semibold text-ed-ink">{children}{required ? <span className="ml-1 text-ed-danger">*</span> : null}</label>;
}

function FieldHint({ children }) {
  return <p className="mt-1 text-xs leading-5 text-ed-muted">{children}</p>;
}

export function CompetitorCollectionManagement() {
  const [data, setData] = useState(EMPTY_DATA);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [drawer, setDrawer] = useState(null);
  const [quickDouyinAccountId, setQuickDouyinAccountId] = useState("");
  const [quickEntryError, setQuickEntryError] = useState("");
  const [targetDraft, setTargetDraft] = useState(createCollectionTargetDraft());
  const [accountDraft, setAccountDraft] = useState({ id: null, name: "", categories: "", status: "active" });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const firstFieldRef = useRef(null);

  const load = async ({ quiet = false } = {}) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError("");
    const requests = [
      api.get("/api/competitors/collection/access-accounts"),
      api.get("/api/competitors/collection/targets"),
      api.get("/api/competitors/collection/runs?limit=50"),
      api.get("/api/browser-sessions/connections"),
      api.get("/api/browser-sessions/devices"),
    ];
    const labels = ["访问账号", "同行目标", "任务历史", "固定来源", "终端状态"];
    const settled = await Promise.allSettled(requests);
    const failures = settled.map((item, index) => item.status === "rejected" ? labels[index] : null).filter(Boolean);
    const [accounts, targets, runs, connections, devices] = settled.map((item) =>
      item.status === "fulfilled" ? responseData(item.value) : null
    );
    setData((current) => ({
      accounts: accounts || current.accounts,
      targets: targets || current.targets,
      runs: runs || current.runs,
      connections: connections || current.connections,
      devices: devices || current.devices,
    }));
    if (failures.length) setError("部分信息暂时不可用：" + failures.join("、") + "。可先处理其余配置。");
    setLoading(false);
    setRefreshing(false);
  };

  useEffect(() => {
    load();
  }, []);

  const collectionConnections = useMemo(() => filterCollectionConnections(data.connections), [data.connections]);
  const summary = useMemo(() => buildCollectionSummary({ targets: data.targets, runs: data.runs }), [data.targets, data.runs]);
  const selectedAccount = data.accounts.find((item) => String(item.id) === String(targetDraft.accessAccountId));
  const expectedSource = targetDraft.targetKind === "enterprise" ? "compass" : "buyin";
  const compatibleConnections = collectionConnections.filter((item) => item.sourceType === expectedSource);

  const openTargetDrawer = (target = null, options = {}) => {
    setFormError("");
    setTargetDraft(createCollectionTargetDraft(target, options));
    setDrawer({ mode: "target", editing: Boolean(target) });
  };

  const startTargetSetup = (event) => {
    event.preventDefault();
    const douyinAccountId = quickDouyinAccountId.trim();
    if (!douyinAccountId) {
      setQuickEntryError("请输入要添加的同行抖音号，再继续配置采集。");
      return;
    }
    setQuickEntryError("");
    openTargetDrawer(null, { douyinAccountId });
  };

  const openAccountDrawer = (account = null) => {
    setFormError("");
    setAccountDraft({ id: account?.id || null, name: account?.name || "", categories: (account?.categories || []).join("，"), status: account?.status || "active" });
    setDrawer({ mode: "account", editing: Boolean(account) });
  };

  const saveTarget = async () => {
    try {
      setSaving(true);
      setFormError("");
      const payload = validateCollectionTargetDraft(targetDraft, data.accounts, data.connections);
      if (targetDraft.id) await api.patch("/api/competitors/collection/targets/" + targetDraft.id, payload);
      else await api.post("/api/competitors/collection/targets", payload);
      setDrawer(null);
      setNotice(targetDraft.id ? "同行目标已更新。" : "同行目标已创建，将在每日 07:00 采集。");
      await load({ quiet: true });
    } catch (saveError) {
      setFormError(saveError?.message || "保存同行目标失败");
    } finally {
      setSaving(false);
    }
  };

  const saveAccount = async () => {
    const name = accountDraft.name.trim();
    const categories = normalizeCategories(accountDraft.categories);
    if (!name) return setFormError("请填写抖店访问账号名称");
    if (!categories.length) return setFormError("至少添加一个可查询的品类");
    try {
      setSaving(true);
      setFormError("");
      const payload = { name, categories, status: accountDraft.status };
      if (accountDraft.id) await api.patch("/api/competitors/collection/access-accounts/" + accountDraft.id, payload);
      else await api.post("/api/competitors/collection/access-accounts", payload);
      setDrawer(null);
      setNotice(accountDraft.id ? "访问账号已更新。" : "访问账号已添加。");
      await load({ quiet: true });
    } catch (saveError) {
      setFormError(saveError?.message || "保存访问账号失败");
    } finally {
      setSaving(false);
    }
  };

  const createManualRun = async (target) => {
    if (!window.confirm("现在为抖音号「" + target.douyinAccountId + "」创建一次手动补抓？这不会覆盖每日 07:00 的定时记录。")) return;
    try {
      setNotice("");
      await api.post("/api/competitors/collection/targets/" + target.id + "/manual-runs", {});
      setNotice("已创建手动补抓任务，终端会在可用时领取。");
      await load({ quiet: true });
    } catch (runError) {
      setError(runError?.message || "创建手动补抓任务失败");
    }
  };

  const scheduleStatus = summary.needsAttention
    ? { tone: "warning", text: summary.needsAttention + " 个需处理" }
    : summary.todayRuns.length && summary.scheduledDone === summary.todayRuns.length
      ? { tone: "success", text: "今日已完成" }
      : { tone: "info", text: "等待今日采集" };
  const messageClass = error
    ? "border-ed-warning bg-ed-warning-soft text-ed-warning"
    : "border-ed-success bg-ed-success-soft text-ed-success";

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-ed-border bg-ed-surface p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-ed-ink">添加与采集概览</h2>
              <StatusPill tone={scheduleStatus.tone}>{scheduleStatus.text}</StatusPill>
            </div>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-ed-muted">每天上海时间 07:00 为每个同行目标保存当时可见的最新历史列表。手动补抓会单独留痕，不会覆盖定时记录。</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <SecondaryButton onClick={() => load({ quiet: true })} disabled={refreshing}>
              {refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCcw className="h-4 w-4" />}刷新
            </SecondaryButton>
            <SecondaryButton onClick={() => openAccountDrawer()}><Settings2 className="h-4 w-4" />管理抖店访问账号</SecondaryButton>
          </div>
        </div>
        <form onSubmit={startTargetSetup} className="mt-5 border-y border-ed-border py-4" noValidate>
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
            <div className="min-w-0 flex-1">
              <FieldLabel required>同行抖音号</FieldLabel>
              <input
                value={quickDouyinAccountId}
                onChange={(event) => {
                  setQuickDouyinAccountId(event.target.value);
                  if (quickEntryError) setQuickEntryError("");
                }}
                placeholder="输入要监控的同行抖音号"
                aria-describedby="competitor-id-entry-hint"
                className={INPUT_CLASS}
              />
              <p id="competitor-id-entry-hint" className="mt-1 text-xs leading-5 text-ed-muted">下一步选择达人号或企业号、抖店访问账号与已登录的固定来源。</p>
            </div>
            <PrimaryButton type="submit"><Plus className="h-4 w-4" />开始配置采集</PrimaryButton>
          </div>
          {quickEntryError ? <p role="alert" className="mt-3 rounded-lg bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger">{quickEntryError}</p> : null}
        </form>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg bg-ed-surface-soft px-3 py-3"><p className="text-xs font-semibold text-ed-muted">今日 07:00</p><p className="mt-1 text-lg font-bold text-ed-ink">{summary.scheduledDone} / {summary.targetCount}</p><p className="mt-1 text-xs text-ed-muted">已完成 / 已监控目标</p></div>
          <div className="rounded-lg bg-ed-surface-soft px-3 py-3"><p className="text-xs font-semibold text-ed-muted">可用固定来源</p><p className="mt-1 text-lg font-bold text-ed-ink">{collectionConnections.length}</p><p className="mt-1 text-xs text-ed-muted">只使用独立同行查询容器</p></div>
          <div className="rounded-lg bg-ed-surface-soft px-3 py-3"><p className="text-xs font-semibold text-ed-muted">需要处理</p><p className="mt-1 text-lg font-bold text-ed-ink">{summary.needsAttention}</p><p className="mt-1 text-xs text-ed-muted">失败、需登录或已错过的定时任务</p></div>
        </div>
      </section>

      {notice || error ? <div className={"flex items-start gap-2 rounded-lg border px-3 py-2 text-sm " + messageClass}>
        {error ? <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />}<span>{error || notice}</span>
      </div> : null}

      <section className="rounded-xl border border-ed-border bg-ed-surface p-4 shadow-sm sm:p-5">
        <SectionTitle icon={Link2} title="同行目标" description="达人号通过精选联盟查询；企业号通过罗盘查询，并且只选择一个主品类。" action={<StatusPill tone="neutral">{data.targets.length} 个目标</StatusPill>} />
        {loading ? <div className="flex items-center justify-center gap-2 py-12 text-sm text-ed-muted"><Loader2 className="h-4 w-4 animate-spin" />正在加载采集配置…</div> : null}
        {!loading && data.targets.length ? <div className="mt-4 overflow-x-auto">
          <table className="min-w-[760px] w-full text-left text-sm">
            <thead className="border-b border-ed-border text-xs text-ed-muted"><tr><th className="px-3 py-3 font-semibold">抖音号</th><th className="px-3 py-3 font-semibold">查询规则</th><th className="px-3 py-3 font-semibold">访问账号与来源</th><th className="px-3 py-3 font-semibold">最近任务</th><th className="px-3 py-3 text-right font-semibold">操作</th></tr></thead>
            <tbody className="divide-y divide-ed-border">
              {data.targets.map((target) => {
                const latestRun = latestRunForTarget(target.id, data.runs);
                return <tr key={target.id} className="align-top">
                  <td className="px-3 py-3 font-semibold text-ed-ink">{target.douyinAccountId}</td>
                  <td className="px-3 py-3"><p className="text-ed-ink">{collectionTargetKindLabel(target.targetKind)}</p><p className="mt-1 text-xs text-ed-muted">{target.targetKind === "enterprise" ? target.primaryCategory : "精选联盟达人搜索"}</p></td>
                  <td className="px-3 py-3"><p className="text-ed-ink">{target.accessAccountName || "—"}</p><p className="mt-1 text-xs text-ed-muted">{collectionSourceLabel(target.sourceType)} · {sourceSummary(target)}</p></td>
                  <td className="px-3 py-3">{latestRun ? <><StatusPill tone={collectionRunTone(latestRun.status)}>{collectionRunLabel(latestRun.status)}</StatusPill><p className="mt-1 text-xs text-ed-muted">{formatTime(latestRun.finishedAt || latestRun.scheduledFor || latestRun.createdAt)}</p></> : <span className="text-xs text-ed-muted">尚无任务记录</span>}</td>
                  <td className="px-3 py-3"><div className="flex justify-end gap-2"><button type="button" onClick={() => openTargetDrawer(target)} className="inline-flex h-9 items-center gap-1 rounded-md px-2 text-xs font-semibold text-ed-ink hover:bg-ed-surface-soft"><Pencil className="h-3.5 w-3.5" />编辑</button><button type="button" onClick={() => createManualRun(target)} className="inline-flex h-9 items-center gap-1 rounded-md border border-ed-border px-2 text-xs font-semibold text-ed-ink hover:bg-ed-surface-soft"><Play className="h-3.5 w-3.5" />手动补抓</button></div></td>
                </tr>;
              })}
            </tbody>
          </table>
        </div> : null}
        {!loading && !data.targets.length ? <div className="mt-4"><EmptyPanel title="还没有同行目标" description="在上方输入同行抖音号后，选择对应抖店账号和已登录的固定浏览器来源。" /></div> : null}
      </section>

      <div className="grid gap-5 xl:grid-cols-2">
        <section className="rounded-xl border border-ed-border bg-ed-surface p-4 shadow-sm sm:p-5">
          <SectionTitle icon={Settings2} title="访问账号" description="一个抖店账号可覆盖多个品类；企业号目标从其中手动选一个主品类。" action={<button type="button" onClick={() => openAccountDrawer()} className="text-sm font-semibold text-ed-primary hover:underline">新增账号</button>} />
          <div className="mt-4 space-y-3">
            {data.accounts.length ? data.accounts.map((account) => <div key={account.id} className="flex gap-3 rounded-lg border border-ed-border p-3"><div className="min-w-0 flex-1"><div className="flex items-center gap-2"><p className="truncate font-semibold text-ed-ink">{account.name}</p><StatusPill tone={account.status === "active" ? "success" : "muted"}>{account.status === "active" ? "启用" : "停用"}</StatusPill></div><p className="mt-2 text-xs leading-5 text-ed-muted">{account.categories?.join(" · ") || "未配置品类"}</p></div><button type="button" onClick={() => openAccountDrawer(account)} aria-label={"编辑" + account.name} className="inline-flex h-9 w-9 items-center justify-center rounded-md text-ed-ink hover:bg-ed-surface-soft"><Pencil className="h-4 w-4" /></button></div>) : <EmptyPanel title="还没有访问账号" description="添加可登录抖店的访问账号后，才能绑定同行目标。" />}
          </div>
        </section>
        <section className="rounded-xl border border-ed-border bg-ed-surface p-4 shadow-sm sm:p-5">
          <SectionTitle icon={Monitor} title="终端与固定来源" description="浏览器登录态只保留在采集电脑的独立容器里；实时千川容器不会出现在这里。" action={<StatusPill tone={collectionConnections.length ? "success" : "warning"}>{collectionConnections.length ? "来源可选" : "等待绑定"}</StatusPill>} />
          <div className="mt-4 space-y-3">
            {collectionConnections.length ? collectionConnections.map((connection) => <div key={connectionKey(connection)} className="rounded-lg border border-ed-border p-3"><div className="flex items-start justify-between gap-3"><div><p className="font-semibold text-ed-ink">{collectionSourceLabel(connection.sourceType)} · {connection.accountName || connection.roomName}</p><p className="mt-1 text-xs text-ed-muted">终端 {connection.ownerDeviceId} · 容器 {connection.containerId}</p></div><StatusPill tone={connection.bindingStatus === "bound" ? "success" : "info"}>{connection.bindingStatus === "bound" ? "已绑定" : "已登记"}</StatusPill></div></div>) : <EmptyPanel title="暂时没有独立同行来源" description="请在采集电脑打开 Electron 应用，创建独立会话并手动登录后，用侧边插件完成绑定。" />}
            {data.devices.length ? <p className="text-xs text-ed-muted">已登记 {data.devices.length} 台终端；来源会由所属终端领取任务。</p> : null}
          </div>
        </section>
      </div>

      <section className="rounded-xl border border-ed-border bg-ed-surface p-4 shadow-sm sm:p-5">
        <SectionTitle icon={Clock3} title="任务历史" description="保留最近 50 条定时与手动任务，便于确认每天 07:00 的采集结果。" action={<StatusPill tone="neutral">最近 50 条</StatusPill>} />
        {data.runs.length ? <div className="mt-4 overflow-x-auto"><table className="min-w-[760px] w-full text-left text-sm"><thead className="border-b border-ed-border text-xs text-ed-muted"><tr><th className="px-3 py-3 font-semibold">时间</th><th className="px-3 py-3 font-semibold">目标</th><th className="px-3 py-3 font-semibold">触发方式</th><th className="px-3 py-3 font-semibold">结果</th><th className="px-3 py-3 font-semibold">说明</th></tr></thead><tbody className="divide-y divide-ed-border">{data.runs.map((run) => <tr key={run.id}><td className="px-3 py-3 text-ed-muted">{formatTime(run.finishedAt || run.scheduledFor || run.createdAt)}</td><td className="px-3 py-3 font-medium text-ed-ink">{run.targetSnapshot?.douyinAccountId || data.targets.find((item) => Number(item.id) === Number(run.watchTargetId))?.douyinAccountId || "目标 #" + run.watchTargetId}</td><td className="px-3 py-3 text-ed-ink">{run.triggerType === "manual" ? "手动补抓" : "每日 07:00"}</td><td className="px-3 py-3"><StatusPill tone={collectionRunTone(run.status)}>{collectionRunLabel(run.status)}</StatusPill></td><td className="max-w-sm px-3 py-3 text-xs leading-5 text-ed-muted">{run.errorMessage || run.errorCode || (run.status === "succeeded" ? "已保存历史列表" : "—")}</td></tr>)}</tbody></table></div> : <div className="mt-4"><EmptyPanel title="尚无任务历史" description="新增同行后，系统会在下一次每日 07:00 采集；也可以对单个目标发起手动补抓。" /></div>}
      </section>

      <CompetitorTaskDrawer open={Boolean(drawer)} onClose={() => !saving && setDrawer(null)} initialFocusRef={firstFieldRef} title={drawer?.mode === "account" ? (drawer.editing ? "编辑访问账号" : "新增访问账号") : (drawer?.editing ? "编辑同行目标" : "配置同行采集")} description={drawer?.mode === "account" ? "配置这个抖店账号可用于查询的品类；不会保存密码或登录态。" : "确认查询规则，并绑定独立同行查询来源。登录态只保留在所属采集电脑的浏览器容器里。"} panelId="competitor-collection-drawer">
        {drawer?.mode === "account" ? <div className="space-y-5">
          <div><FieldLabel required>抖店访问账号名称</FieldLabel><input ref={firstFieldRef} value={accountDraft.name} onChange={(event) => setAccountDraft((current) => ({ ...current, name: event.target.value }))} placeholder="例如：抖店主账号" className={INPUT_CLASS} /></div>
          <div><FieldLabel required>可查询品类</FieldLabel><textarea value={accountDraft.categories} onChange={(event) => setAccountDraft((current) => ({ ...current, categories: event.target.value }))} placeholder="智能家居，汽车用品，3C数码家电/电器" rows={4} className="mt-2 w-full rounded-lg border border-ed-border bg-ed-background px-3 py-2 text-sm text-ed-ink outline-none focus:border-ed-focus" /><FieldHint>用逗号或换行分隔。企业号目标只能从这里选择一个主品类。</FieldHint></div>
          <div><FieldLabel>状态</FieldLabel><select value={accountDraft.status} onChange={(event) => setAccountDraft((current) => ({ ...current, status: event.target.value }))} className={INPUT_CLASS}><option value="active">启用</option><option value="inactive">停用</option></select></div>
          {formError ? <p className="rounded-lg bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger">{formError}</p> : null}
          <div className="flex justify-end gap-2 border-t border-ed-border pt-4"><SecondaryButton onClick={() => setDrawer(null)} disabled={saving}>取消</SecondaryButton><PrimaryButton onClick={saveAccount} disabled={saving}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}保存账号</PrimaryButton></div>
        </div> : <div className="space-y-5">
          <div><FieldLabel required>抖音号</FieldLabel><input ref={firstFieldRef} value={targetDraft.douyinAccountId} onChange={(event) => setTargetDraft((current) => ({ ...current, douyinAccountId: event.target.value }))} placeholder="输入抖音号搜索使用的账号 ID" className={INPUT_CLASS} /></div>
          <fieldset><legend className="text-sm font-semibold text-ed-ink">目标类型</legend><div className="mt-2 grid gap-2 sm:grid-cols-2"><button type="button" onClick={() => setTargetDraft((current) => ({ ...current, targetKind: "creator", sourceType: "buyin", primaryCategory: "", connectionKey: "" }))} className={"rounded-lg border p-3 text-left " + (targetDraft.targetKind === "creator" ? "border-ed-primary bg-ed-primary-soft" : "border-ed-border")}><p className="font-semibold text-ed-ink">达人号</p><p className="mt-1 text-xs text-ed-muted">通过精选联盟按抖音号搜索</p></button><button type="button" onClick={() => setTargetDraft((current) => ({ ...current, targetKind: "enterprise", sourceType: "compass", connectionKey: "" }))} className={"rounded-lg border p-3 text-left " + (targetDraft.targetKind === "enterprise" ? "border-ed-primary bg-ed-primary-soft" : "border-ed-border")}><p className="font-semibold text-ed-ink">企业号</p><p className="mt-1 text-xs text-ed-muted">通过商家罗盘达人榜单搜索</p></button></div></fieldset>
          <div><FieldLabel required>抖店访问账号</FieldLabel><select value={targetDraft.accessAccountId} onChange={(event) => setTargetDraft((current) => ({ ...current, accessAccountId: event.target.value, primaryCategory: "" }))} className={INPUT_CLASS}><option value="">请选择访问账号</option>{data.accounts.filter((item) => item.status === "active").map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></div>
          {targetDraft.targetKind === "enterprise" ? <div><FieldLabel required>主品类</FieldLabel><select value={targetDraft.primaryCategory} onChange={(event) => setTargetDraft((current) => ({ ...current, primaryCategory: event.target.value }))} disabled={!selectedAccount} className={INPUT_CLASS + " disabled:opacity-50"}><option value="">请选择一个主品类</option>{(selectedAccount?.categories || []).map((category) => <option key={category} value={category}>{category}</option>)}</select><FieldHint>每个企业号只选择一个主品类；需要改品类时编辑此目标即可。</FieldHint></div> : null}
          <div><FieldLabel required>固定浏览器来源</FieldLabel><select value={targetDraft.connectionKey} onChange={(event) => setTargetDraft((current) => ({ ...current, connectionKey: event.target.value }))} className={INPUT_CLASS}><option value="">请选择已绑定的{collectionSourceLabel(expectedSource)}来源</option>{compatibleConnections.map((connection) => <option key={connectionKey(connection)} value={connectionKey(connection)}>{connection.accountName || connection.roomName} · {connection.ownerDeviceId} / {connection.containerId}</option>)}</select><FieldHint>{compatibleConnections.length ? "任务只会由这个终端和容器领取，不会占用实时直播数据会话。" : "暂时没有匹配来源，请先在采集电脑创建独立会话、登录并用插件绑定。"}</FieldHint></div>
          {formError ? <p className="rounded-lg bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger">{formError}</p> : null}
          <div className="flex justify-end gap-2 border-t border-ed-border pt-4"><SecondaryButton onClick={() => setDrawer(null)} disabled={saving}>取消</SecondaryButton><PrimaryButton onClick={saveTarget} disabled={saving}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}{targetDraft.id ? "保存修改" : "创建同行"}</PrimaryButton></div>
        </div>}
      </CompetitorTaskDrawer>
    </div>
  );
}
