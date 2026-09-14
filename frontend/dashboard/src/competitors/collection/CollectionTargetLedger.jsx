import { Ellipsis, History, Loader2, Pencil, Play } from "lucide-react";
import { StatusPill } from "../../components/StatusPill";
import DataTable from "../../comparison/components/DataTable";
import { EmptyPanel, PrimaryButton, SecondaryButton, SectionTitle } from "./collectionUi";

function resultCountLabel(recordCount) {
  return Number.isFinite(recordCount) ? "入库 " + recordCount + " 条" : "未返回入库条数";
}

function nextScheduleLabel(row, formatTime) {
  if (row.latestRun?.projectionStatus === "failed") return "资料库投影失败，请打开运行记录重试入库";
  if (row.action.key === "evidence" && row.latestRun?.status === "succeeded") return "明日 12:00 计划采集";
  if (row.latestRun?.status === "claimed") return "正在采集，等待结果";
  if (row.latestRunSla?.deadlineAt) return "会话队列预计在 " + formatTime(row.latestRunSla.deadlineAt) + " 前完成";
  if (row.latestRun?.status === "queued") return "任务已排队，等待终端领取";
  return row.nextLabel;
}

function targetColumns({ actionMenuTargetId, deleteTarget, formatTime, handleTargetAction, manualRunTargetId, openTargetDrawer, setActionMenuTargetId, setSelectedTargetId }) {
  return [
    { key: "targetLabel", label: "同行目标", width: 230, fixed: true, fixedLocked: true, truncate: false, format: (value, row) => row.isEvidence ? <span className="text-xs text-ed-muted">{value}</span> : <span className="min-w-0"><span className="block truncate font-semibold text-ed-ink">{value}</span><span className="mt-1 flex flex-wrap gap-1.5 text-xs text-ed-muted"><StatusPill tone="neutral">{row.targetKindLabel}</StatusPill></span></span> },
    { key: "classificationLabel", label: "平台类目", width: 205, truncate: false, format: (value, row) => row.isEvidence ? <span className="text-xs text-ed-muted">—</span> : <span className="text-xs leading-5 text-ed-ink-soft">{value}</span> },
    { key: "sessionLabel", label: "同行采集会话", width: 215, truncate: false, format: (value, row) => row.isEvidence ? <span className="break-words text-xs text-ed-muted">{value}</span> : <span className="min-w-0"><span className="block truncate font-medium text-ed-ink">{value}</span><span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-ed-muted"><span>采集终端</span><StatusPill tone={row.sessionHealthKey === "ready" ? "success" : "warning"}>{row.sessionHealthLabel}</StatusPill></span></span> },
    { key: "latestRunLabel", label: "最新采集", width: 205, truncate: false, format: (value, row) => row.isEvidence ? <span className="break-words text-xs leading-5 text-ed-muted">{row.latestLabel}</span> : <span className="min-w-0"><StatusPill tone={row.latestRunTone}>{value}</StatusPill><span className="mt-1 block text-xs text-ed-muted">{row.lastRunAt ? formatTime(row.lastRunAt) : "等待首次任务"}</span>{row.latestRun ? <span className="mt-1 block text-xs text-ed-muted">{resultCountLabel(row.recordCount)}</span> : null}{row.latestRunSla?.deadlineAt ? <span className="mt-1 block text-xs text-ed-muted">会话时限 {formatTime(row.latestRunSla.deadlineAt)}</span> : null}</span> },
    { key: "nextLabel", label: "计划与下一步", width: 220, truncate: false, format: (value, row) => row.isEvidence ? <span className="break-words text-xs leading-5 text-ed-muted">{value}</span> : <span className="break-words text-sm leading-5 text-ed-ink-soft">{nextScheduleLabel(row, formatTime)}</span> },
    { key: "actionLabel", label: "操作", width: 170, sortable: false, mono: false, truncate: false, format: (value, row) => {
      if (row.isEvidence) return row.evidenceUrl ? <a className="text-xs font-semibold text-ed-primary hover:underline" href={row.evidenceUrl} target="_blank" rel="noreferrer">打开证据链接</a> : <button type="button" onClick={() => setSelectedTargetId(row.target?.id || null)} className="text-xs font-semibold text-ed-primary hover:underline">查看任务证据</button>;
      const isManualRunning = manualRunTargetId === row.target.id;
      const menuOpen = actionMenuTargetId === row.target.id;
      return <span className="relative flex flex-wrap justify-end gap-1"><button type="button" onClick={() => handleTargetAction(row)} disabled={isManualRunning} aria-busy={isManualRunning || undefined} aria-label={row.action.label + " 同行 " + row.target.douyinAccountId} className="inline-flex min-h-11 items-center gap-1 rounded-md border border-ed-border bg-ed-surface px-2 text-xs font-semibold text-ed-ink hover:bg-ed-surface-soft disabled:opacity-60">{isManualRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}{row.action.label}</button><button type="button" onClick={() => setActionMenuTargetId(menuOpen ? null : row.target.id)} aria-haspopup="menu" aria-expanded={menuOpen} aria-label={"更多同行操作 " + row.target.douyinAccountId} className="inline-flex h-11 w-11 items-center justify-center rounded-md border border-ed-border text-ed-ink hover:bg-ed-surface-soft"><Ellipsis className="h-4 w-4" /></button>{menuOpen ? <span role="menu" className="absolute right-0 top-10 z-30 w-28 rounded-lg border border-ed-border bg-ed-surface p-1 shadow-lg"><button type="button" role="menuitem" onClick={() => { setActionMenuTargetId(null); openTargetDrawer(row.target); }} className="flex w-full items-center gap-1 rounded-md px-2 py-1.5 text-left text-xs text-ed-ink hover:bg-ed-surface-soft"><Pencil className="h-3.5 w-3.5" />编辑同行</button><button type="button" role="menuitem" onClick={() => { setActionMenuTargetId(null); setSelectedTargetId(row.target.id); }} className="flex w-full items-center gap-1 rounded-md px-2 py-1.5 text-left text-xs text-ed-ink hover:bg-ed-surface-soft"><History className="h-3.5 w-3.5" />查看证据</button><button type="button" role="menuitem" onClick={() => deleteTarget(row.target)} className="flex w-full items-center gap-1 rounded-md px-2 py-1.5 text-left text-xs text-ed-danger hover:bg-ed-danger-soft">删除同行</button></span> : null}</span>;
    } },
  ];
}

export function CollectionTargetLedger({
  actionMenuTargetId,
  data,
  deleteTarget,
  formatTime,
  handleTargetAction,
  highlightedTargetId,
  loading,
  manualRunTargetId,
  openTargetDrawer,
  openProfileUpdate,
  selectedTargetRow,
  setActionMenuTargetId,
  setSelectedTargetId,
  setTargetFilter,
  setTargetSort,
  targetFilter,
  targetSort,
  visibleTargetRows,
}) {
  const columns = targetColumns({ actionMenuTargetId, deleteTarget, formatTime, handleTargetAction, manualRunTargetId, openTargetDrawer, setActionMenuTargetId, setSelectedTargetId });
  return <section id="collection-targets" className="rounded-xl border border-ed-border bg-ed-surface p-4 sm:p-5">
    <SectionTitle icon={History} title="同行目标账本" description="按需要处理优先排序；平台类目、会话当前状态和任务证据保持在同一行。" action={<div className="flex items-center gap-2"><button type="button" onClick={() => setTargetFilter(targetFilter === "attention" ? "all" : "attention")} className="text-sm font-semibold text-ed-primary hover:underline">{targetFilter === "attention" ? "查看全部" : "查看待处理"}</button><StatusPill tone="neutral">{data.targets.length} 个目标</StatusPill></div>} />
    {loading ? <div className="flex items-center justify-center gap-2 py-12 text-sm text-ed-muted"><Loader2 className="h-4 w-4 animate-spin" />正在加载采集配置…</div> : null}
    {!loading && visibleTargetRows.length ? <div className="mt-4 grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start"><DataTable tableId="competitor-collection-targets" columns={columns} rows={visibleTargetRows} sortKey={targetSort.key} sortDirection={targetSort.direction} onSort={(key) => setTargetSort((current) => ({ key, direction: current.key === key && current.direction === "asc" ? "desc" : "asc" }))} getSubRows={(row) => row.detailRows || []} getRowKey={(row) => row.rowKey} getRowClassName={(row) => [Number(row.target?.id) === Number(highlightedTargetId) ? "bg-ed-success-soft/70 outline outline-2 outline-ed-success/30" : "", Number(row.target?.id) === Number(selectedTargetRow?.target?.id) ? "bg-ed-surface-soft" : ""].join(" ")} onRowActivate={(row) => { if (!row.isEvidence && row.target?.id) setSelectedTargetId(row.target.id); }} emptyText={targetFilter === "attention" ? "当前没有需要处理的同行目标" : "还没有同行目标"} />
      {selectedTargetRow ? <aside className="min-w-0 rounded-lg border border-ed-border bg-ed-surface xl:sticky xl:top-4"><div className="border-b border-ed-border px-4 py-3"><p className="text-xs font-semibold tracking-wide text-ed-accent">当前目标检查器</p><div className="mt-2 flex items-center justify-between gap-3"><p className="truncate font-semibold text-ed-ink">{selectedTargetRow.targetLabel}</p><StatusPill tone={selectedTargetRow.sessionHealthKey === "ready" ? "success" : "warning"}>{selectedTargetRow.sessionHealthLabel}</StatusPill></div></div><div className="px-4 py-3 flex flex-wrap items-center gap-3">{selectedTargetRow.target.confirmedProfile?.avatar ? <img src={selectedTargetRow.target.confirmedProfile.avatar} alt="" className="h-10 w-10 rounded-full object-cover" referrerPolicy="no-referrer" /> : null}{selectedTargetRow.target.confirmedProfile?.profileUrl ? <a href={selectedTargetRow.target.confirmedProfile.profileUrl} target="_blank" rel="noreferrer" className="text-sm text-ed-primary underline">已保存主页</a> : <span className="text-sm text-ed-muted">尚未确认主页</span>}<SecondaryButton onClick={() => openProfileUpdate(selectedTargetRow.target)}>更新资料</SecondaryButton></div><dl className="divide-y divide-ed-border text-sm"><div className="grid grid-cols-[88px_minmax(0,1fr)] gap-3 px-4 py-3"><dt className="text-ed-muted">平台类目</dt><dd className="min-w-0 break-words text-ed-ink-soft">{selectedTargetRow.classificationLabel}</dd></div><div className="grid grid-cols-[88px_minmax(0,1fr)] gap-3 px-4 py-3"><dt className="text-ed-muted">绑定会话</dt><dd className="min-w-0 break-words text-ed-ink-soft">{selectedTargetRow.sessionLabel}</dd></div><div className="grid grid-cols-[88px_minmax(0,1fr)] gap-3 px-4 py-3"><dt className="text-ed-muted">最新任务</dt><dd className="min-w-0 break-words text-ed-ink-soft">{selectedTargetRow.latestRunLabel} · {selectedTargetRow.lastRunAt ? formatTime(selectedTargetRow.lastRunAt) : "尚无记录"}</dd></div><div className="grid grid-cols-[88px_minmax(0,1fr)] gap-3 px-4 py-3"><dt className="text-ed-muted">下一步</dt><dd className="min-w-0 break-words text-ed-ink-soft">{nextScheduleLabel(selectedTargetRow, formatTime)}</dd></div></dl><div className="m-4 rounded-lg border border-ed-border bg-ed-surface-soft p-3"><StatusPill tone={selectedTargetRow.sessionHealthKey === "ready" ? "success" : "warning"}>终端连接</StatusPill><p className="mt-2 text-xs leading-5 text-ed-muted">最近服务端确认：{selectedTargetRow.sessionLastReceivedAt ? formatTime(selectedTargetRow.sessionLastReceivedAt) : "暂无心跳记录"}。在线不代表登录有效；补抓结果以实际执行为准，历史失败不会阻断新补抓。</p></div><div className="grid grid-cols-2 gap-2 border-t border-ed-border p-4"><SecondaryButton onClick={() => openTargetDrawer(selectedTargetRow.target)}>编辑归属</SecondaryButton><PrimaryButton onClick={() => handleTargetAction(selectedTargetRow)} disabled={manualRunTargetId === selectedTargetRow.target.id}>{selectedTargetRow.action.label}</PrimaryButton></div></aside> : null}</div> : null}
    {!loading && !visibleTargetRows.length ? <div className="mt-4"><EmptyPanel title={targetFilter === "attention" ? "当前没有需要处理的同行目标" : "还没有同行目标"} description={targetFilter === "attention" ? "所有目标当前均可继续等待每日计划或查看最新结果。" : "在上方输入同行抖音号后，选择已确认会话及其可用的平台类目。"} action={targetFilter === "attention" ? <SecondaryButton onClick={() => setTargetFilter("all")}>查看全部同行</SecondaryButton> : null} /></div> : null}
  </section>;
}
