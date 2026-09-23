import { historyCorrectionChanges } from "@/streamers/lib/history-correction";

const labels = { startDate: "开始日", endDate: "结束日", state: "期间状态", legacyUnverified: "历史核实状态",
  stage: "合作阶段", endType: "结束类型" };
const names = { open: "进行中", closed: "已结束", trialing: "试播", part_time: "兼职", full_time: "全职",
  trial_abandoned: "试播不录用", cooperation_ended: "结束合作" };
const valueLabel = (value, field) => field === "legacyUnverified" ? (value ? "待核实" : "已核实")
  : value === null ? "未填写" : names[value] || String(value);
const control = "mt-1 min-h-11 w-full min-w-0 rounded-md border border-ed-border bg-ed-surface px-2";

// Presentation only: the original drawer owns reads, drafts, confirmation and the sole writer.
export function StreamerHistoryCorrection({ detail, base, edited, pending, review, choices = {},
  onSelect, onChange, onChoice, onApplyReview, onReload, disabled, loading, error, acknowledged, onAcknowledge }) {
  if (pending) {
    const rows = [
      ...Object.entries(pending.cooperationChanges || {}).map(([field, value]) => ({ scope: "合作段", field, value })),
      ...(pending.stageChanges || []).flatMap(row => Object.entries(row.changes).map(([field, value]) => ({ scope: "阶段 #" + row.stagePeriodId, field, value }))),
    ];
    return <div data-history-pending className="space-y-2">
      <p>合作段 #{pending.cooperationId} · 原请求基准版本 {pending.expectedRevision}</p>
      <p className="text-xs text-ed-warning">以下是固定的原请求，不是当前历史。恢复后不推测原值；先核对原请求结果，不能更换目标或内容。</p>
      {rows.map(row => <p key={row.scope + row.field} className="break-words text-xs">{row.scope} · {labels[row.field]} → {valueLabel(row.value, row.field)}</p>)}
    </div>;
  }
  const changes = historyCorrectionChanges(base, edited);
  return <div data-history-correction className="min-w-0 space-y-3">
    {loading ? <p role="status">正在读取最新合作历程，原草稿保留…</p> : null}
    <p className="text-xs text-ed-muted">只更正已核实的历史，不改直播数据单。相邻阶段边界请分别修改，系统不会自动推算日期。</p>
    <label className="block">要更正的合作段<select aria-label="要更正的合作段" value={base?.cooperationId || ""} disabled={disabled || Boolean(review)} onChange={event => onSelect(Number(event.target.value))} className={control}>
      <option value="">请选择合作段</option>
      {(detail?.cooperationPeriods || []).map(row => <option key={row.id} value={row.id}>#{row.id} · {row.startDate || "开始日待核对"} — {row.endDate || (row.state === "open" ? "至今" : "结束日待核对")}</option>)}
    </select></label>
    {detail && !detail.cooperationPeriods.length ? <p role="status" className="text-ed-warning">尚无合作历史，不能从当前标签推断期间。</p> : null}
    {base && edited ? <>
      <p className="text-xs text-ed-muted">草稿基准版本 {base.expectedRevision}；读取最新内容不会直接覆盖草稿。</p>
      <fieldset disabled={disabled || Boolean(review)} className="min-w-0 space-y-3">
        <PeriodFields title="合作段" row={edited.cooperation} original={base.cooperation} onChange={(key, value) => onChange(null, key, value)} />
        {edited.stages.map(row => <PeriodFields key={row.stagePeriodId} title={"阶段 #" + row.stagePeriodId} row={row}
          original={base.stages.find(item => item.stagePeriodId === row.stagePeriodId)} isStage onChange={(key, value) => onChange(row.stagePeriodId, key, value)} />)}
      </fieldset>
      {review ? <div className="space-y-3 rounded-md border border-ed-warning/45 p-3" data-history-review>
        <p className="font-medium">最新版本 {review.base.expectedRevision} · 逐项核对</p>
        {review.changes.map(row => <div key={row.key} className="space-y-1 border-t border-ed-border pt-2">
          <p>{row.stagePeriodId ? "阶段 #" + row.stagePeriodId : "合作段"} · {labels[row.field]}</p>
          <p className="text-xs">原值：{valueLabel(row.before, row.field)}；我的修改：{valueLabel(row.value, row.field)}；最新值：{valueLabel(row.latest, row.field)}</p>
          <div className="flex flex-wrap gap-2">{[["mine", "保留我的修改"], ["latest", "采用最新值"]].map(([choice, label]) =>
            <button key={choice} type="button" aria-label={row.key + " " + label} aria-pressed={choices[row.key] === choice} onClick={() => onChoice(row.key, choice)}
              className="min-h-11 rounded-md border border-ed-border px-2 aria-pressed:bg-ed-primary aria-pressed:text-ed-surface">{label}</button>)}</div>
        </div>)}
        <button type="button" disabled={disabled || review.changes.some(row => !choices[row.key])} onClick={onApplyReview} className="min-h-11 rounded-md border border-ed-border px-3 disabled:opacity-50">采用核对结果</button>
      </div> : <button type="button" disabled={disabled} onClick={onReload} className="min-h-11 rounded-md border border-ed-border px-3">读取最新并逐项核对</button>}
      <div data-history-diff className="space-y-2 rounded-md border border-ed-border p-3">
        <p className="font-medium">本次更正前后值</p>
        {changes.length ? changes.map(row => <p key={row.key} className="break-words text-xs">{row.stagePeriodId ? "阶段 #" + row.stagePeriodId : "合作段"} · {labels[row.field]}：{valueLabel(row.before, row.field)} → {valueLabel(row.value, row.field)}</p>)
          : <p className="text-xs text-ed-muted">尚无修改，不会产生更正记录。</p>}
      </div>
      {error ? <p role="status" className="text-xs text-ed-warning">{error}</p> : null}
      <label className="flex min-h-11 items-center gap-2"><input type="checkbox" aria-label="已核对历史更正前后值" checked={acknowledged}
        disabled={disabled || Boolean(review) || !changes.length || Boolean(error)} onChange={event => onAcknowledge(event.target.checked)} />已核对前后值及操作原因</label>
    </> : null}
  </div>;
}

function PeriodFields({ title, row, original, isStage = false, onChange }) {
  return <div className="min-w-0 space-y-2 rounded-md border border-ed-border p-3">
    <p className="font-medium">{title}</p>
    {["startDate", "endDate"].map(field => <label key={field} className="block text-xs">{labels[field]}
      <input type="date" aria-label={title + " " + labels[field]} value={row[field] || ""} onChange={event => onChange(field, event.target.value || null)} className={control} />
    </label>)}
    <label className="block text-xs">期间状态<select aria-label={title + " 期间状态"} value={row.state} onChange={event => onChange("state", event.target.value)} className={control}><option value="open">进行中</option><option value="closed">已结束</option></select></label>
    {isStage ? <label className="block text-xs">合作阶段<select aria-label={title + " 合作阶段"} value={row.stage || ""} onChange={event => onChange("stage", event.target.value || null)} className={control}>
      <option value="" disabled>阶段待核对</option><option value="trialing">试播</option><option value="part_time">兼职</option><option value="full_time">全职</option>
    </select></label> : <label className="block text-xs">结束类型<select aria-label={title + " 结束类型"} value={row.endType || ""} onChange={event => onChange("endType", event.target.value || null)} className={control}>
      <option value="">未填写</option><option value="cooperation_ended">结束合作</option><option value="trial_abandoned">试播不录用</option>
    </select></label>}
    {original.legacyUnverified ? <label className="flex min-h-11 items-center gap-2 text-xs"><input type="checkbox" aria-label={title + " 历史已核实"} checked={!row.legacyUnverified} onChange={event => onChange("legacyUnverified", !event.target.checked)} />本段历史日期和阶段已核实</label> : <p className="text-xs text-ed-muted">本段历史已核实</p>}
  </div>;
}
