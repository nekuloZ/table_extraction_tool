import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, CircleSlash, Eye, GitBranch, Loader2 } from "lucide-react";

const sourceLabel = {
  plugin_auto: "插件自动上传",
  ocr_manual: "OCR 人工补录",
  manual_calculated: "人工核算补录",
};

const reasonLabel = {
  SHEET_INPUT_MANUAL_REVIEW_REQUIRED: "等待人工核对",
  SHEET_INPUT_SCHEMA_UNSUPPORTED: "字段版本不支持",
  SHEET_INPUT_TARGET_UNRESOLVED: "待人工归属",
  SHEET_INPUT_SOURCE_UNVERIFIED: "来源待校验",
  SHEET_INPUT_REVISION_CONFLICT: "数据已变化，需重新核对",
  SHEET_DOWNSTREAM_COMPLETED_CONFLICT: "已影响完成态下游",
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

export function SheetReviewPanel({
  review,
  disabled = false,
  actionLoading = false,
  onAdopt,
  onIgnore,
  onReopenAndAdopt,
  targetCandidateId = null,
}) {
  const [ignoreCandidate, setIgnoreCandidate] = useState(null);
  const [ignoreReason, setIgnoreReason] = useState("");
  const [reopenCandidate, setReopenCandidate] = useState(null);
  const [actionError, setActionError] = useState(null);
  const pendingCandidates = useMemo(
    () => (review?.inputVersions || []).filter((item) => item.status === "pending"),
    [review?.inputVersions]
  );
  const targetCandidate = useMemo(
    () => (review?.inputVersions || []).find((item) => Number(item.id) === Number(targetCandidateId)) || null,
    [review?.inputVersions, targetCandidateId]
  );
  const targetCandidateRef = useRef(null);

  useEffect(() => {
    if (!targetCandidateId || !targetCandidateRef.current) return;
    targetCandidateRef.current.scrollIntoView({ block: "center" });
  }, [targetCandidate?.status, targetCandidateId]);

  if (!review) return null;
  const readOnly = Boolean(review.readOnlyReason);
  const completedSheets = review.reopenPlan?.completedSheets || [];
  const needsReopen = Boolean(review.reopenPlan?.required);
  const adoptedInput = (review.inputVersions || []).find((item) => item.status === "adopted") || null;
  const latestPendingCandidate = pendingCandidates[0] || null;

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
    <section aria-label="版本与候选核对" className="space-y-3 rounded-lg border border-ed-border bg-ed-surface p-3 md:p-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="text-base font-bold text-ed-ink">版本与候选核对</h3>
          <p className="mt-0.5 text-xs text-ed-muted">候选、证据和确认版本按同一条数据单时间线保留；采用或忽略只在此详情内完成。</p>
        </div>
        {readOnly ? <span className="inline-flex w-fit items-center gap-1 rounded bg-ed-warning-soft px-2 py-1 text-xs font-semibold text-ed-warning"><CircleSlash className="h-3.5 w-3.5" />历史只读 · {review.readOnlyReason}</span> : null}
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-md border border-ed-border bg-ed-surface-soft p-2.5">
          <p className="text-xs font-semibold text-ed-muted">当前数据来源</p>
          <p className="mt-1 text-sm font-semibold text-ed-ink">{versionCaption(review.currentVersion, "尚无版本")}</p>
          <p className="mt-1 text-xs text-ed-muted">{adoptedInput ? `${sourceLabel[adoptedInput.sourceType] || adoptedInput.sourceType} · 已显式采用` : review.sheet.status === "completed" ? "历史确认版本仍可追溯。" : "尚未采用输入；插件到达后先进入候选核对。"}</p>
        </div>
        <div className="rounded-md border border-ed-border bg-ed-surface-soft p-2.5">
          <p className="text-xs font-semibold text-ed-muted">待采用候选</p>
          <p className="mt-1 text-sm font-semibold text-ed-ink">{latestPendingCandidate ? `${sourceLabel[latestPendingCandidate.sourceType] || latestPendingCandidate.sourceType} · ${versionCaption(latestPendingCandidate, "候选")}` : "当前没有待采用候选"}</p>
          <p className="mt-1 text-xs text-ed-muted">{latestPendingCandidate ? "先在下方核对字段与证据，再选择采用或忽略。" : `上次确认：${versionCaption(review.confirmedVersion, "暂无已确认版本")}`}</p>
        </div>
      </div>

      {review.completionBlockers?.length ? (
        <div role="status" className="rounded-md border border-ed-warning/35 bg-ed-warning-soft p-3 text-sm text-ed-warning">
          <strong className="flex items-center gap-1.5"><AlertTriangle className="h-4 w-4" />完成前仍需补录</strong>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs">
            {review.completionBlockers.map((item) => <li key={item.metricKey}>{item.label}：{item.recoveryHint}</li>)}
          </ul>
        </div>
      ) : null}

      {readOnly ? (
        <p className="rounded-md border border-ed-border bg-ed-surface-soft p-3 text-sm text-ed-muted">历史数据单保留版本、输入和证据时间线；补录、归属、采用、忽略、重开等写操作已全部锁定。</p>
      ) : null}

      {targetCandidateId ? (
        <div role="status" className="rounded-md border border-ed-info/30 bg-ed-info-soft p-3 text-sm text-ed-info">
          {targetCandidate
            ? `已定位候选 #${targetCandidate.id} · 当前状态：${candidateState(targetCandidate).label}。`
            : "该候选已处理或已不存在，待处理消息已按最新状态刷新。"}
        </div>
      ) : null}

      <details open={pendingCandidates.length > 0} className="rounded-md border border-ed-border bg-ed-surface">
        <summary className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2.5 text-sm font-semibold text-ed-ink marker:hidden">
          <span>输入与证据时间线</span>
          <span className="text-xs font-normal text-ed-muted">待处理 {pendingCandidates.length} 条 · 按需展开历史</span>
        </summary>
        <div className="space-y-2 border-t border-ed-border p-3">
        {!review.inputVersions?.length ? <p className="rounded-md border border-dashed border-ed-border p-3 text-sm text-ed-muted">尚无版本化输入。插件正常上传或提交 OCR 补录后会在这里留下证据。</p> : review.inputVersions.map((candidate) => {
          const state = candidateState(candidate);
          const evidenceBlocked = candidate.reviewReasonCode === "EVIDENCE_UNAVAILABLE";
          const canWrite = !readOnly && candidate.status === "pending" && !evidenceBlocked;
          return (
            <article ref={Number(candidate.id) === Number(targetCandidateId) ? targetCandidateRef : null} key={candidate.id} className={`rounded-md border bg-ed-surface-soft p-3 ${Number(candidate.id) === Number(targetCandidateId) ? "border-ed-info ring-1 ring-ed-info/30" : "border-ed-border"}`}>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-sm text-ed-ink">{sourceLabel[candidate.sourceType] || candidate.sourceType}</strong>
                    <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${state.tone === "success" ? "bg-ed-success-soft text-ed-success" : state.tone === "warning" ? "bg-ed-warning-soft text-ed-warning" : "bg-ed-surface text-ed-muted"}`}>{state.label}</span>
                    {candidate.reviewReasonCode ? <span className="text-xs text-ed-muted">{reasonLabel[candidate.reviewReasonCode] || candidate.reviewReasonCode}</span> : null}
                  </div>
                  <p className="mt-1 text-xs text-ed-muted">{formatTime(candidate.capturedAt || candidate.createdAt)} · 字段补丁 {Object.keys(candidate.basePatch || {}).length} 项{candidate.sourceMetadata?.calculationReason ? ` · 核算原因：${candidate.sourceMetadata.calculationReason}` : ""}{candidate.ignoredReason ? ` · 忽略原因：${candidate.ignoredReason}` : ""}</p>
                </div>
                {canWrite ? (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={actionLoading} onClick={() => needsReopen ? setReopenCandidate(candidate) : void runAction(() => onAdopt(candidate.id))} className="h-8 rounded-md bg-ed-primary px-2.5 text-xs font-semibold text-ed-surface disabled:opacity-50">{needsReopen ? "整链重开并采用" : "采用候选"}</button>
                    <button type="button" disabled={actionLoading} onClick={() => { setIgnoreCandidate(candidate); setIgnoreReason(""); setActionError(null); }} className="h-8 rounded-md border border-ed-border bg-ed-surface px-2.5 text-xs font-semibold text-ed-ink disabled:opacity-50">忽略候选</button>
                  </div>
                ) : null}
              </div>
              <details className="mt-2 rounded border border-ed-border bg-ed-surface px-2.5 py-2 text-xs text-ed-muted">
                <summary className="cursor-pointer font-semibold text-ed-ink">展开字段补丁与证据</summary>
                <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-5">{JSON.stringify(candidate.basePatch, null, 2)}</pre>
                {candidate.sourceMetadata?.ocrRaw !== null ? <details className="mt-2"><summary className="cursor-pointer">OCR 原文</summary><pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-5">{JSON.stringify(candidate.sourceMetadata.ocrRaw, null, 2)}</pre></details> : null}
                {candidate.evidence?.length ? <div className="mt-2 flex flex-wrap gap-2">{candidate.evidence.map((evidence) => <a key={`${candidate.id}-${evidence.snapshotId || evidence.objectKey}`} href={evidence.snapshotId ? `/api/snapshots/${evidence.snapshotId}/image` : "#"} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-ed-primary hover:underline"><Eye className="h-3.5 w-3.5" />证据 {evidence.originalFilename || evidence.snapshotId || "原图"}</a>)}</div> : null}
              </details>
            </article>
          );
        })}
        </div>
      </details>

      {ignoreCandidate ? (
        <div className="rounded-md border border-ed-warning/35 bg-ed-warning-soft p-3">
          <p className="text-sm font-semibold text-ed-ink">忽略候选不会删除截图、OCR 原文或候选记录</p>
          <p className="mt-1 text-xs text-ed-muted">该动作仅移出待处理队列，后续仍可从时间线显式采用。请填写原因后再次确认。</p>
          <label className="mt-3 block text-xs font-semibold text-ed-ink">忽略原因<textarea value={ignoreReason} onChange={(event) => setIgnoreReason(event.target.value)} rows={2} className="mt-1 w-full rounded-md border border-ed-border bg-ed-surface px-2.5 py-2 text-sm font-normal text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10" /></label>
          <div className="mt-3 flex justify-end gap-2"><button type="button" onClick={() => setIgnoreCandidate(null)} className="h-8 rounded-md border border-ed-border bg-ed-surface px-2.5 text-xs font-semibold text-ed-ink">取消</button><button type="button" disabled={!ignoreReason.trim() || actionLoading} onClick={() => void runAction(() => onIgnore({ inputVersionId: ignoreCandidate.id, reason: ignoreReason.trim() }), () => setIgnoreCandidate(null))} className="h-8 rounded-md bg-ed-warning px-2.5 text-xs font-semibold text-ed-surface disabled:opacity-50">确认忽略</button></div>
        </div>
      ) : null}

      {reopenCandidate ? (
        <div className="rounded-md border border-ed-danger/35 bg-ed-danger-soft p-3">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-ed-danger"><GitBranch className="h-4 w-4" />整链重开并采用</p>
          <p className="mt-1 text-xs text-ed-ink-soft">当前操作会保留已确认版本、追加候选新版本，并把下列已完成数据单一次性转为待确认；服务端会再次核对每条 revision。</p>
          <ul className="mt-2 space-y-1 text-xs text-ed-ink">{completedSheets.map((sheet) => <li key={sheet.id}>#{sheet.id} · {sheet.hostName || "未命名主播"} · revision {sheet.revision}{sheet.role === "current" ? "（当前）" : "（下游）"}</li>)}</ul>
          <div className="mt-3 flex justify-end gap-2"><button type="button" onClick={() => setReopenCandidate(null)} className="h-8 rounded-md border border-ed-border bg-ed-surface px-2.5 text-xs font-semibold text-ed-ink">取消</button><button type="button" disabled={actionLoading} onClick={() => void runAction(() => onReopenAndAdopt(reopenCandidate.id), () => setReopenCandidate(null))} className="inline-flex h-8 items-center gap-1 rounded-md bg-ed-danger px-2.5 text-xs font-semibold text-ed-surface disabled:opacity-50">{actionLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}确认整链重开并采用</button></div>
        </div>
      ) : null}

      {actionError ? <p role="alert" className="text-sm text-ed-danger">{actionError}</p> : null}
      {readOnly && review.inputVersions?.length ? <p className="flex items-center gap-1.5 text-xs text-ed-muted"><CheckCircle2 className="h-3.5 w-3.5" />历史证据仍可按需展开，不会被本次读取改变。</p> : null}
    </section>
  );
}
