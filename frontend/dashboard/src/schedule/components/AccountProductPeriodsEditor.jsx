import { useEffect, useRef, useState } from "react";
import { accountProductApi } from "../accountProductApi";
import { newOperationId, operationFromDraft, periodRows, periodSummary, productError, saveResultUncertain } from "../accountProductPeriodModel";

const labels = { replace: "修正历史归属", clear: "清除这段归属", cancel: "取消未来换品" };
export function PeriodList({ periods, products, today, onCancel }) {
  const rows = periodRows(periods, today);
  return rows.length ? <div className="ap-periods">
    <div className="ap-period-row ap-period-head" aria-hidden="true"><span>经营品</span><span>生效日期（含首尾）</span><span>状态 / 操作</span></div>
    {rows.map(row => <div className="ap-period-row" key={row.startDate + row.status}>
      <strong>{row.gap ? "未分类" : products.find(p => String(p.id) === String(row.productId))?.name || `经营品 #${row.productId}`}</strong>
      <span className="font-mono">{row.startDate} — {row.endDate || "持续生效"}</span>
      <span><span className={row.status === "当前" ? "text-ed-success" : "text-ed-muted"}>{row.status}</span>
        {onCancel && row.status === "待生效" && <button type="button" className="ap-link" onClick={() => onCancel(row)}>取消换品</button>}
      </span>
    </div>)}
  </div> : <p className="ap-note">未配置经营品；没有覆盖的日期保留为未分类。</p>;
}
export function AccountProductPeriodsEditor({ account, snapshot, products, today, onSaved, onProtectionChange }) {
  const [draft, setDraft] = useState(null);
  const [preview, setPreview] = useState(null);
  const [phase, setPhase] = useState("idle");
  const [error, setError] = useState(null);
  const pending = useRef(null);
  const lock = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const busy = ["previewing", "saving", "reading"].includes(phase);
  const uncertain = ["unknown", "read-error"].includes(phase);
  const { current, next } = periodSummary(snapshot.periods, today);
  const switchLabel = current ? "换品" : "设置当前经营品";
  useEffect(() => {
    onProtectionChange({ dirty: Boolean(draft), busy, uncertain });
  }, [draft, busy, uncertain, onProtectionChange]);

  function start(type, row) {
    setDraft({ type, productId: "", startDate: row?.startDate || today, endDate: row?.endDate || today });
    setPreview(null); setError(null); setPhase("editing"); pending.current = null;
  }
  function change(key, value) {
    setDraft(current => ({ ...current, [key]: value }));
    setPreview(null); setError(null); setPhase("editing"); pending.current = null;
  }
  async function doPreview(event) {
    event.preventDefault();
    if (lock.current) return;
    lock.current = true; setPhase("previewing"); setError(null); pending.current = null;
    try {
      const next = await accountProductApi.preview(account.id, operationFromDraft(draft));
      if (!mounted.current) return;
      setPreview(next); setPhase("preview");
    } catch (err) {
      if (mounted.current) { setError(err); setPreview(null); setPhase("editing"); }
    } finally { lock.current = false; }
  }
  async function readConfirmed() {
    setPhase("reading");
    try {
      const current = await accountProductApi.read(account.id);
      if (!mounted.current) return;
      setDraft(null); setPreview(null); setPhase("idle"); setError(null); pending.current = null;
      onProtectionChange({ dirty: false, busy: false, uncertain: false });
      onSaved(account, current);
    } catch (err) {
      if (mounted.current) { setError(err); setPhase("read-error"); }
    }
  }
  async function save() {
    if (lock.current) return;
    lock.current = true; setPhase("saving"); setError(null);
    try {
      if (!pending.current) pending.current = { operationId: newOperationId(), expectedRevision: preview.revision, operation: preview.operation };
      await accountProductApi.apply(account.id, pending.current);
      if (mounted.current) await readConfirmed();
    } catch (err) {
      if (!mounted.current) return;
      setError(err);
      if (saveResultUncertain(err)) setPhase("unknown");
      else { setPhase("editing"); setPreview(null); pending.current = null; }
    } finally { lock.current = false; }
  }
  return <section className="ap-editor" aria-label={`${account.displayName}经营品时间段`} aria-busy={busy}>
    <div className="ap-section-heading"><h3>经营品时间段</h3><span className="ap-note">配置版本 {snapshot.revision}</span></div>
    <PeriodList periods={snapshot.periods} products={products} today={today} onCancel={!draft ? row => start("cancel", row) : null} />
    {!draft ? <>
      <div className="ap-daily-action">
        <div><h4>{current ? "换品时，再确定上一段的结束日期" : "先设置现在经营的品"}</h4>
          <p className="ap-note">只需选择经营品和开始日期，无需预填结束日期。</p>
        </div>
        <button className="ap-button ap-primary" type="button" onClick={() => start("switch")}>{switchLabel}</button>
      </div>
      <details className="ap-history-actions">
        <summary>历史维护<span>修正或清除已知日期范围的归属</span></summary>
        <div className="ap-actions">
          <button className="ap-button" type="button" onClick={() => start("replace")}>修正历史归属</button>
          <button className="ap-button text-ed-danger" type="button" onClick={() => start("clear")}>清除这段归属</button>
        </div>
      </details>
    </> : <>
      <form className="ap-edit-form" onSubmit={doPreview}>
        <h4>{draft.type === "switch" ? switchLabel : labels[draft.type]}</h4>
        <p className="ap-note">{draft.type === "switch" ? "从开始日期起持续生效。以后换品时，系统会自动衔接旧品的结束日期。" : draft.type === "cancel" ? "取消尚未生效的换品，继续相邻前段经营品；后续计划不变。" : draft.type === "clear" ? "仅清除指定日期的归属，这些日期将进入未分类，不延续前品。" : "仅用于补录或修正已知日期范围。日常设置当前品无需填写结束日期。"}</p>
        {draft.type === "switch" && next && <p className="ap-plan-notice">已有 {next.startDate} 起的待生效计划。若新设置与计划冲突，预览会提示，不会自动覆盖。</p>}
        <fieldset disabled={busy || uncertain}>
          {["switch", "replace"].includes(draft.type) && <label>经营品<select required value={draft.productId} onChange={e => change("productId", e.target.value)}>
            <option value="">请选择经营品</option>{products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select></label>}
          <label>{draft.type === "cancel" ? "取消的生效日期" : "开始日期"}<input required type="date" min="0001-01-01" max="9999-12-31" readOnly={draft.type === "cancel"} value={draft.startDate} onChange={e => change("startDate", e.target.value)} /></label>
          {["replace", "clear"].includes(draft.type) && <label>结束日期<input required type="date" min={draft.startDate || "0001-01-01"} max="9999-12-31" value={draft.endDate} onChange={e => change("endDate", e.target.value)} /></label>}
          {draft.type === "switch" && <div className="ap-open-end"><span>结束方式</span><strong>持续生效</strong><small>无需填写结束日期</small></div>}
        </fieldset>
        {!products.length && ["switch", "replace"].includes(draft.type) && <p className="ap-note">请先在“管理经营品”中新增经营品。</p>}
        <div className="ap-actions"><button type="submit" className="ap-button" disabled={busy || uncertain}>{phase === "previewing" ? "正在预览…" : "预览修改"}</button></div>
      </form>
      {error && <div role="alert" className="ap-error">
        {phase === "unknown" ? "保存结果待确认。请确认原操作结果，不要再次发起新的修改。" : phase === "read-error" ? "保存已确认，当前配置读取失败；请重新读取，原操作不会重复提交。" : productError(error)}
        {error.details?.conflicts && <PeriodList periods={error.details.conflicts} products={products} today={today} />}
      </div>}
      {preview && <div className="ap-preview">
        <h4>修改预览 · 版本 {preview.revision}</h4>
        <div className="ap-preview-grid"><section><h5>修改前</h5><PeriodList periods={preview.before} products={products} today={today} /></section>
          <section><h5>修改后</h5><PeriodList periods={preview.after} products={products} today={today} /></section></div>
        <p className="ap-note">请核对日期范围。只有确认保存才会生效；直播与千川分析归属会更新，原始数据单不变。</p>
      </div>}
      <div className="ap-actions ap-save-bar" role="status">
        {phase === "preview" && <button className="ap-button ap-primary" type="button" onClick={save}>确认保存</button>}
        {phase === "unknown" && <button className="ap-button ap-primary" type="button" onClick={save}>确认原操作结果</button>}
        {phase === "read-error" && <button className="ap-button ap-primary" type="button" onClick={readConfirmed}>重新读取当前配置</button>}
        {busy && <span>{phase === "saving" ? "正在保存…" : phase === "reading" ? "保存已确认，正在读取当前配置…" : "正在读取服务端预览…"}</span>}
        {!busy && !uncertain && <span className="ap-note">取消编辑请收起本账号，未保存修改会再次确认。</span>}
      </div>
    </>}
  </section>;
}
