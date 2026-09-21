import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, CircleSlash, Eye, GitBranch, Loader2 } from "lucide-react";
import { FallbackCorrectionPanel } from "@/sheets/FallbackCorrectionPanel";

const sourceLabel = {
  plugin_auto: "插件自动上传",
  ocr_manual: "OCR 补录",
  manual_calculated: "人工核算",
};

const reasonLabel = {
  SHEET_INPUT_MANUAL_REVIEW_REQUIRED: "等待核对",
  SHEET_INPUT_SCHEMA_UNSUPPORTED: "字段版本不支持",
  SHEET_INPUT_TARGET_UNRESOLVED: "待人工归属",
  SHEET_INPUT_SOURCE_UNVERIFIED: "来源待校验",
  SHEET_INPUT_REVISION_CONFLICT: "数据已变化",
  SHEET_DOWNSTREAM_COMPLETED_CONFLICT: "影响已完成接播",
  SHEET_INPUT_COMPLETED_PROTECTED: "已完成数据受保护",
  EVIDENCE_UNAVAILABLE: "证据暂不可读",
};

function formatTime(value) {
  if (!value) return "时间未记录";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleString("zh-CN", { hour12: false });
}

function versionCaption(version, fallback) {
  if (!version) return fallback;
  return `v${version.id} · ${formatTime(version.createdAt)}`;
}

function candidateState(candidate) {
  if (candidate.status === "adopted") return { label: "已采用", tone: "success" };
  if (candidate.status === "ignored") return { label: "已忽略", tone: "muted" };
  return { label: "待处理", tone: "warning" };
}

function versionSource(version, inputVersions) {
  const input = (inputVersions || []).find(
    (item) => Number(item.id) === Number(version?.sourceInputVersionId)
  );
  if (version?.origin === "recovery") return "历史恢复";
  if (version?.origin === "system_recalculation") return "服务端公式更新";
  return sourceLabel[input?.sourceType] || "服务端计算";
}

function sourceSummary(review, sourceTitle) {
  const source = review?.source || { state: "awaiting_input" };
  const calculation = review?.calculation || { kind: "none" };
  if (source.state === "adopted_input") {
    return {
      title: source.sourceType === "plugin_auto"
        ? sourceTitle
        : sourceLabel[source.sourceType] || sourceTitle,
      label: "已采用",
      tone: "success",
      caption:
        calculation.kind === "recalculation_only"
          ? "当前按接播关系重新计算"
          : "当前采用版本",
    };
  }
  if (source.state === "unknown") {
    return {
      title: "来源待确认",
      label: "来源未知",
      tone: "warning",
      caption: "保留当前计算；可用 OCR 或人工补录生成新候选。",
    };
  }
  return {
    title: "尚未采用本场数据",
    label: "待数据",
    tone: "warning",
    caption: "可通过截图 OCR 或人工核算补录，再采用为当前版本。",
  };
}

export function SheetReviewPanel({
  review,
  disabled = false,
  actionLoading = false,
  onPrepareOcr,
  onPrepareSavedOcr,
  ocrEntryRef,
  onSubmitOcr,
  onRefreshOcr,
  onSubmitManual,
  onAdopt,
  onIgnore,
  onReopenAndAdopt,
  onRestoreMetricVersion,
  targetCandidateId = null,
  sourceTitle = "插件数据",
  stackSourcePanels = false,
}) {
  const [ignoreCandidate, setIgnoreCandidate] = useState(null);
  const [ignoreReason, setIgnoreReason] = useState("");
  const [reopenCandidate, setReopenCandidate] = useState(null);
  const [restoreVersion, setRestoreVersion] = useState(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [actionError, setActionError] = useState(null);
  const targetCandidateRef = useRef(null);
  const pendingCandidates = useMemo(
    () => (review?.inputVersions || []).filter((item) => item.status === "pending"),
    [review?.inputVersions]
  );
  const targetCandidate = useMemo(
    () => (review?.inputVersions || []).find((item) => Number(item.id) === Number(targetCandidateId)) || null,
    [review?.inputVersions, targetCandidateId]
  );

  useEffect(() => {
    if (targetCandidateId && targetCandidateRef.current) {
      targetCandidateRef.current.scrollIntoView({ block: "center" });
    }
  }, [targetCandidate?.status, targetCandidateId]);

  if (!review) return null;
  const readOnly = Boolean(review.readOnlyReason);
  const metricVersions = review.metricVersions || [];
  const completedSheets = review.reopenPlan?.completedSheets || [];
  const needsReopen = Boolean(review.reopenPlan?.required);
  const busy = disabled || actionLoading;
  const source = sourceSummary(review, sourceTitle);
  const canRecordInput = review.workflow?.canRecordInput !== false;
  const canAdopt = review.workflow?.canAdopt !== false;
  const canRestore = review.workflow?.canRestore !== false;
  const completionBlockerCount = review.completionBlockers?.length || 0;

  const runAction = async (run, close) => {
    setActionError(null);
    try {
      await run();
      close?.();
    } catch (error) {
      setActionError(error?.message || "操作失败，请刷新后重新核对。");
    }
  };

  return (
    <section aria-label="数据来源与版本" className="border-y border-ed-border bg-ed-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ed-border px-3 py-2.5 md:px-4">
        <div className="flex min-w-0 items-baseline gap-2">
          <h3 className="shrink-0 text-sm font-bold text-ed-ink">数据来源</h3>
          <p className="truncate text-xs text-ed-muted">先确认采用版本，再核对指标。</p>
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
          <span className={`rounded px-2 py-1 text-xs font-semibold ${source.tone === "success" ? "bg-ed-success-soft text-ed-success" : "bg-ed-warning-soft text-ed-warning"}`}>{source.label}</span>
          {completionBlockerCount ? <span role="status" aria-label={`缺 ${completionBlockerCount} 项待补录字段`} className="rounded border border-ed-danger/35 bg-ed-danger-soft px-2 py-1 text-xs font-semibold text-ed-danger">缺 {completionBlockerCount} 项</span> : null}
          {metricVersions.length > 1 ? <button type="button" aria-controls="metric-version-history" aria-expanded={historyOpen} onClick={() => setHistoryOpen((open) => !open)} className="h-7 rounded-md border border-ed-border bg-ed-surface px-2 text-xs font-semibold text-ed-ink hover:bg-ed-canvas focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus">历史 {metricVersions.length} 版</button> : null}
          {readOnly ? <span className="inline-flex items-center gap-1 rounded bg-ed-warning-soft px-2 py-1 text-xs font-semibold text-ed-warning"><CircleSlash className="h-3.5 w-3.5" />历史只读</span> : null}
        </div>
      </div>

      <div className={stackSourcePanels ? "grid gap-2 p-2 md:p-3" : "grid gap-2 p-2 md:grid-cols-[minmax(0,1.7fr)_minmax(360px,1fr)] md:p-3"}>
        <article className="rounded-lg border border-ed-border bg-ed-surface-soft p-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-sm font-bold text-ed-ink">{source.title} · 当前版本</p>
              <p className="mt-1 text-xs text-ed-muted">{review.currentVersion ? `${versionCaption(review.currentVersion, "当前版本")} · ${source.caption}` : source.caption}</p>
            </div>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <a href="#metric-ledger" className="inline-flex h-7 items-center rounded-md bg-ed-surface px-2.5 text-xs font-semibold text-ed-ink shadow-sm ring-1 ring-ed-border hover:bg-ed-canvas">查看当前版本</a>
          </div>
        </article>

        <FallbackCorrectionPanel
          key={review.sheet.id}
          ocrEntryRef={ocrEntryRef}
          onPrepareSavedOcr={onPrepareSavedOcr}
          variant="source"
          sheetId={review.sheet.id}
          disabled={readOnly || busy || !canRecordInput}
          fields={review.metricRegistry?.fields || []}
          metricValues={review.currentVersion?.baseMetrics || review.sheet?.rawMetrics || {}}
          onPrepareOcr={onPrepareOcr}
          onSubmitOcr={onSubmitOcr}
          onRefreshOcr={onRefreshOcr}
          onSubmitManual={onSubmitManual}
        />
      </div>

      {targetCandidateId && !targetCandidate ? <p className="mx-3 mb-3 text-xs text-ed-muted md:mx-4">该待处理输入已更新，请以当前版本为准。</p> : null}

      {pendingCandidates.length ? (
        <details open className="border-t border-ed-border bg-ed-surface">
          <summary className="cursor-pointer px-3 py-2.5 text-sm font-semibold text-ed-ink marker:hidden md:px-4">待采用输入 <span className="ml-1 text-xs font-normal text-ed-muted">{pendingCandidates.length}</span></summary>
          <div className="divide-y divide-ed-border border-t border-ed-border">
            {pendingCandidates.map((candidate) => {
              const state = candidateState(candidate);
              const blocked = candidate.reviewReasonCode === "EVIDENCE_UNAVAILABLE";
              return (
                <article ref={Number(candidate.id) === Number(targetCandidateId) ? targetCandidateRef : null} key={candidate.id} className="px-3 py-3 md:px-4">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <p className="text-sm font-semibold text-ed-ink">{sourceLabel[candidate.sourceType] || candidate.sourceType} <span className={`ml-1.5 rounded px-1.5 py-0.5 text-xs ${state.tone === "warning" ? "bg-ed-warning-soft text-ed-warning" : "bg-ed-surface-soft text-ed-muted"}`}>{state.label}</span></p>
                      <p className="mt-1 text-xs text-ed-muted">{formatTime(candidate.capturedAt || candidate.createdAt)} · {reasonLabel[candidate.reviewReasonCode] || candidate.reviewReasonCode || "可采用"}</p>
                    </div>
                    {!readOnly && !blocked ? <div className="flex gap-2">{canAdopt ? <button type="button" disabled={busy} onClick={() => needsReopen ? setReopenCandidate(candidate) : void runAction(() => onAdopt(candidate.id))} className="h-8 rounded-md bg-ed-primary px-2.5 text-xs font-semibold text-ed-surface disabled:opacity-50">{needsReopen ? "整链重开并采用" : "采用"}</button> : null}<button type="button" disabled={busy} onClick={() => { setIgnoreCandidate(candidate); setIgnoreReason(""); }} className="h-8 rounded-md border border-ed-border bg-ed-surface px-2.5 text-xs font-semibold text-ed-ink disabled:opacity-50">忽略</button></div> : null}
                  </div>
                  <details className="mt-2 text-xs text-ed-muted"><summary className="cursor-pointer">字段与证据</summary><pre className="mt-2 max-h-40 overflow-auto rounded border border-ed-border bg-ed-surface-soft p-2 font-mono text-[11px] leading-5">{JSON.stringify(candidate.basePatch, null, 2)}</pre>{candidate.evidence?.length ? <div className="mt-2">{candidate.evidence.map((evidence) => <a key={`${candidate.id}-${evidence.snapshotId || evidence.objectKey}`} href={evidence.snapshotId ? `/api/snapshots/${evidence.snapshotId}/image` : "#"} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-ed-primary hover:underline"><Eye className="h-3.5 w-3.5" />查看证据</a>)}</div> : null}</details>
                </article>
              );
            })}
          </div>
        </details>
      ) : null}

      {metricVersions.length > 1 ? (
        <details id="metric-version-history" open={historyOpen} onToggle={(event) => setHistoryOpen(event.currentTarget.open)} className="border-t border-ed-border bg-ed-surface">
          <summary className="cursor-pointer px-3 py-2.5 text-sm font-semibold text-ed-ink marker:hidden md:px-4">指标版本历史 <span className="ml-1 text-xs font-normal text-ed-muted">{metricVersions.length} 版</span></summary>
          <div className="divide-y divide-ed-border border-t border-ed-border">
            {metricVersions.map((version) => {
              const isCurrent = Number(version.id) === Number(review.currentVersion?.id);
              return <div key={version.id} className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between md:px-4"><div><p className="text-sm font-semibold text-ed-ink">{versionCaption(version, `v${version.id}`)}{isCurrent ? <span className="ml-2 rounded bg-ed-success-soft px-1.5 py-0.5 text-xs text-ed-success">当前</span> : null}</p><p className="mt-0.5 text-xs text-ed-muted">{versionSource(version, review.inputVersions)}</p></div>{!isCurrent && !readOnly && canRestore ? <button type="button" disabled={busy} onClick={() => { setRestoreVersion(version); setActionError(null); }} className="h-8 w-fit rounded-md border border-ed-border bg-ed-surface px-2.5 text-xs font-semibold text-ed-ink disabled:opacity-50">恢复此版</button> : null}</div>;
            })}
          </div>
        </details>
      ) : null}

      {ignoreCandidate ? <div className="border-t border-ed-warning/35 bg-ed-warning-soft p-3 md:p-4"><p className="text-sm font-semibold text-ed-ink">忽略不会删除截图、OCR 原文或候选记录</p><textarea value={ignoreReason} onChange={(event) => setIgnoreReason(event.target.value)} rows={2} placeholder="填写忽略原因" className="mt-2 w-full rounded-md border border-ed-border bg-ed-surface px-2.5 py-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10" /><div className="mt-2 flex justify-end gap-2"><button type="button" onClick={() => setIgnoreCandidate(null)} className="h-8 rounded-md border border-ed-border bg-ed-surface px-2.5 text-xs font-semibold text-ed-ink">取消</button><button type="button" disabled={busy || !ignoreReason.trim()} onClick={() => void runAction(() => onIgnore({ inputVersionId: ignoreCandidate.id, reason: ignoreReason.trim() }), () => setIgnoreCandidate(null))} className="h-8 rounded-md bg-ed-warning px-2.5 text-xs font-semibold text-ed-surface disabled:opacity-50">确认忽略</button></div></div> : null}

      {reopenCandidate ? <div className="border-t border-ed-danger/35 bg-ed-danger-soft p-3 md:p-4"><p className="flex items-center gap-1.5 text-sm font-semibold text-ed-danger"><GitBranch className="h-4 w-4" />整链重开并采用</p><p className="mt-1 text-xs text-ed-ink-soft">保留已有版本，追加该候选输入，并将受影响的已完成数据单改回待核对。</p><ul className="mt-2 text-xs text-ed-ink">{completedSheets.map((sheet) => <li key={sheet.id}>#{sheet.id} · {sheet.hostName || "未命名主播"} · revision {sheet.revision}</li>)}</ul><div className="mt-3 flex justify-end gap-2"><button type="button" onClick={() => setReopenCandidate(null)} className="h-8 rounded-md border border-ed-border bg-ed-surface px-2.5 text-xs font-semibold text-ed-ink">取消</button><button type="button" disabled={busy} onClick={() => void runAction(() => onReopenAndAdopt(reopenCandidate.id), () => setReopenCandidate(null))} className="inline-flex h-8 items-center gap-1 rounded-md bg-ed-danger px-2.5 text-xs font-semibold text-ed-surface disabled:opacity-50">{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}确认整链重开并采用</button></div></div> : null}

          {restoreVersion ? <div className="border-t border-ed-warning/35 bg-ed-warning-soft p-3 md:p-4"><p className="text-sm font-semibold text-ed-ink">恢复 {versionCaption(restoreVersion, `v${restoreVersion.id}`)}</p><p className="mt-1 text-xs text-ed-ink-soft">不会覆盖原版本；服务端将追加新的当前版本并重新计算接播下游。</p>{needsReopen ? <p className="mt-1 text-xs text-ed-danger">涉及已完成数据单，确认后将整链重开并回到待核对。</p> : null}<div className="mt-3 flex justify-end gap-2"><button type="button" onClick={() => setRestoreVersion(null)} className="h-8 rounded-md border border-ed-border bg-ed-surface px-2.5 text-xs font-semibold text-ed-ink">取消</button><button type="button" disabled={busy} onClick={() => void runAction(() => onRestoreMetricVersion(restoreVersion.id), () => setRestoreVersion(null))} className={`h-8 rounded-md px-2.5 text-xs font-semibold text-ed-surface disabled:opacity-50 ${needsReopen ? "bg-ed-danger" : "bg-ed-primary"}`}>{needsReopen ? "确认整链重开并恢复" : "确认恢复此版"}</button></div></div> : null}

      {actionError ? <p role="alert" className="border-t border-ed-danger/35 px-3 py-2 text-sm text-ed-danger md:px-4">{actionError}</p> : null}
      {readOnly && review.inputVersions?.length ? <p className="flex items-center gap-1.5 border-t border-ed-border px-3 py-2 text-xs text-ed-muted md:px-4"><CheckCircle2 className="h-3.5 w-3.5" />历史版本与证据仅供核对。</p> : null}
    </section>
  );
}
