import { useEffect, useMemo, useRef, useState } from "react";
import { timeRange } from "@/lib/date";
import { STATUS_META } from "@/lib/metrics";
import {
  buildSheetDetailState,
  feedbackFromError,
  feedbackMessage,
} from "@/live-data/lib/sheetDetailModel";
import {
  activateSheetOperationContext,
  beginSheetOperation,
} from "@/live-data/lib/sheetOperationGuard";
import { Button } from "@tremor/react";
import { ArrowLeft, Eye, Edit, GitBranchPlus, RotateCcw, XCircle } from "lucide-react";
import { StatusPill } from "@/components/StatusPill";
import { SheetNavigationControls } from "@/components/SheetNavigationControls";
import { MetricVersionMetrics } from "@/sheets/MetricVersionMetrics";
import { SheetReviewPanel } from "@/sheets/SheetReviewPanel";
import { RevisionConflictRecovery } from "@/sheets/RevisionConflictRecovery";
import { isSheetRevisionConflict } from "@/sheets/revisionConflict";

function hasPlannedTimeRange(sheet) {
  const startMinute = sheet?.plannedStartMinute;
  const endMinute = sheet?.plannedEndMinute;
  return (
    startMinute !== null &&
    startMinute !== undefined &&
    endMinute !== null &&
    endMinute !== undefined &&
    Number.isFinite(Number(startMinute)) &&
    Number.isFinite(Number(endMinute))
  );
}

export function SheetDetail({
  sheet,
  sheets,
  navigation,
  review,
  targetCandidateId,
  reviewLoading,
  reviewError,
  onReviewRetry,
  onPrepareOcr,
  onSubmitOcr,
  onSubmitManual,
  onAdoptCandidate,
  onIgnoreCandidate,
  onReopenAndAdoptCandidate,
  onRestoreMetricVersion,
  onConfirm,
  onReset,
  onNotStartedOpen,
  onContextOpen,
  onActualSegmentOpen,
  onImageOpen,
  onRefresh,
  revisionConflict,
  onRefreshAfterConflict,
  onRevisionConflict,
  mobileActive,
  onMobileBack,
  mobileBackRef,
}) {
  const [feedback, setFeedback] = useState(null);
  const [saving, setSaving] = useState(false);
  const activeSheetIdRef = useRef(sheet?.id ?? null);
  const operationSequenceRef = useRef(0);

  activateSheetOperationContext(
    activeSheetIdRef,
    operationSequenceRef,
    sheet?.id ?? null
  );

  const detailState = useMemo(
    () =>
      buildSheetDetailState({
        sheet,
        sheets,
        statusMeta: STATUS_META,
        uploading: saving,
        workflow: review?.workflow || null,
      }),
    [review?.workflow, sheet, sheets, saving]
  );

  useEffect(() => {
    setFeedback(null);
  }, [sheet?.id]);

  if (!sheet) {
    return (
      <section className={`${mobileActive ? "flex" : "hidden"} flex-1 items-center justify-center p-12 text-center lg:flex`}>
        <div>
          <strong className="block text-lg text-ed-ink mb-1">
            选择一条数据单
          </strong>
          <p className="text-sm text-ed-muted">
            从左侧按排班时段选择，上传对应场次的中控截图。
          </p>
        </div>
      </section>
    );
  }

  const {
    status,
    isScheduleOrphaned,
    isReadOnly,
    readOnlyReason,
    predecessor,
    hasSnapshot,
    editable,
    canRecordInput,
    canConfirm,
    hasCalculationNotice,
    calculationWarnings,
    footerHint,
    confirmLabel,
    notStartedDisabled,
    resetDisabled,
  } = detailState;
  const reviewUnavailable = Boolean(reviewError) || !review;
  const hasPlannedTime = hasPlannedTimeRange(sheet);

  const handleConfirm = async () => {
    const isCurrentOperation = beginSheetOperation(
      activeSheetIdRef,
      operationSequenceRef,
      sheet.id
    );
    setSaving(true);
    try {
      await onConfirm();
      if (!isCurrentOperation()) return;
      setFeedback(feedbackMessage("success", "数据单已完成"));
    } catch (err) {
      if (!isCurrentOperation()) return;
      if (isSheetRevisionConflict(err)) onRevisionConflict?.(err);
      setFeedback(feedbackFromError(err, "保存失败"));
    } finally {
      if (isCurrentOperation()) setSaving(false);
    }
  };

  const handleReset = async () => {
    if (!onReset) return;
    const confirmed = window.confirm(
      "确认重置清零这张数据单？当前指标、人工修正和完成状态会清空，截图历史会保留。"
    );
    if (!confirmed) return;
    const isCurrentOperation = beginSheetOperation(
      activeSheetIdRef,
      operationSequenceRef,
      sheet.id
    );
    setSaving(true);
    try {
      await onReset();
      if (!isCurrentOperation()) return;
      setFeedback(feedbackMessage("success", "数据单已重置清零"));
    } catch (err) {
      if (!isCurrentOperation()) return;
      if (isSheetRevisionConflict(err)) onRevisionConflict?.(err);
      setFeedback(feedbackFromError(err, "重置失败"));
    } finally {
      if (isCurrentOperation()) setSaving(false);
    }
  };

  return (
    <section className={`${mobileActive ? "flex" : "hidden"} h-full min-w-0 flex-1 flex-col overflow-hidden lg:flex`}>
      <div className="border-b border-ed-border bg-ed-surface/60 p-4 md:p-6">
        <button
          ref={mobileBackRef}
          type="button"
          onClick={onMobileBack}
          className="mb-3 inline-flex items-center gap-1.5 rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm font-medium text-ed-ink lg:hidden"
        >
          <ArrowLeft className="h-4 w-4" />
          返回数据单列表
        </button>
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3 md:gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span className="text-sm font-medium text-ed-primary">
                {timeRange(sheet)}
              </span>
              <StatusPill tone={status.tone}>{status.label}</StatusPill>
              {isReadOnly && (
                <StatusPill tone="warning">{isScheduleOrphaned ? "排班已删除" : "历史只读"}</StatusPill>
              )}
            </div>
            <h2 className="text-2xl font-bold text-ed-ink">
              {sheet.hostName} · {sheet.roomName}
            </h2>
            <p className="text-sm text-ed-muted mt-1">
              {sheet.accountName} · {sheet.operatorName || "运营未填写"} ·{" "}
              {sheet.productName || "产品待识别"}
            </p>
            <p className="mt-1 text-xs text-ed-muted">
              第 {sheet.segmentNo || 1} 段 · 原排班 #{sheet.scheduleEntryId || "-"}
              {hasPlannedTime
                ? ` · 计划 ${timeRange({ startMinute: sheet.plannedStartMinute, endMinute: sheet.plannedEndMinute })}`
                : ""}
              {` · 实际 ${timeRange(sheet)}`}
            </p>
          </div>
          <div className="flex w-full flex-col gap-2 md:w-auto md:flex-row md:items-center">
            <SheetNavigationControls {...navigation} />
            <Button
              variant="secondary"
              icon={Edit}
              onClick={onContextOpen}
              disabled={isReadOnly}
              className="shrink-0 w-full md:w-auto"
            >
              编辑数据单
            </Button>
            <Button
              variant="secondary"
              icon={GitBranchPlus}
              onClick={onActualSegmentOpen}
              disabled={isReadOnly || !sheet.contextOverridden}
              title={sheet.contextOverridden ? "新增同一排班下的续播实际数据单" : "请先保存本段实际结束时间"}
              className="shrink-0 w-full md:w-auto"
            >
              新增续播
            </Button>
          </div>
        </div>

        {isReadOnly && (
          <div role="status" className="mt-4 rounded-lg border border-ed-warning/30 bg-ed-warning-soft p-3 text-sm text-ed-warning">
            {readOnlyReason || "对应排班已删除"}，数据单与截图仅保留作历史核对，不能再上传或修改指标。
          </div>
        )}

        {sheet.predecessorSheetId && (
          <div className="mt-4 p-3 rounded-lg border border-ed-primary/15 bg-ed-primary/10 text-sm text-ed-primary">
            <strong>接播数据单</strong> · 累计指标将扣减
            {predecessor
              ? `前一场 ${predecessor.hostName}（${timeRange(predecessor)}）`
              : "前序数据单"}
            的最终值。
          </div>
        )}

        {hasCalculationNotice && (
          <div className="mt-4 space-y-1 rounded-lg border border-ed-warning/30 bg-ed-warning-soft p-3 text-sm text-ed-warning">
            {sheet.upstreamChanged && (
              <strong>前序数据已变化，请重新核对本场结果。</strong>
            )}
            {calculationWarnings.map((warning, idx) => (
              <p key={idx}>{warning.message}</p>
            ))}
          </div>
        )}
      </div>

      {feedback && (
        <div
          role={feedback.mode === "error" ? "alert" : "status"}
          className={`mx-4 mt-3 rounded-lg border px-3 py-2.5 text-sm md:mx-6 md:mt-4 md:px-4 md:py-3 ${
            feedback.mode === "error"
              ? "border-ed-danger/35 bg-ed-danger-soft text-ed-danger"
              : "border-ed-success/35 bg-ed-success-soft text-ed-success"
          }`}
        >
          {feedback.message}
        </div>
      )}
      <RevisionConflictRecovery
        conflict={revisionConflict}
        onRefresh={onRefreshAfterConflict}
      />

      <div className="flex-1 overflow-auto p-4 md:p-6 space-y-5 md:space-y-6 min-h-0">
        {reviewError ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 border border-ed-danger/35 bg-ed-danger-soft px-3 py-2.5 text-sm text-ed-danger md:px-4"
          >
            <span>当前版本读取失败，指标和补录操作尚未加载。</span>
            <button
              type="button"
              onClick={() => void onReviewRetry?.().catch(() => {})}
              className="rounded-md border border-ed-danger/35 bg-ed-surface px-2.5 py-1.5 text-xs font-semibold text-ed-danger"
            >
              重新读取
            </button>
          </div>
        ) : review ? (
          <SheetReviewPanel
            review={review}
            targetCandidateId={targetCandidateId}
            disabled={reviewLoading}
            sourceTitle="直播插件数据"
            onPrepareOcr={onPrepareOcr}
            onSubmitOcr={onSubmitOcr}
            onSubmitManual={onSubmitManual}
            onAdopt={onAdoptCandidate}
            onIgnore={onIgnoreCandidate}
            onReopenAndAdopt={onReopenAndAdoptCandidate}
            onRestoreMetricVersion={onRestoreMetricVersion}
          />
        ) : (
          <div role="status" className="border border-dashed border-ed-border px-4 py-3 text-sm text-ed-muted">
            {reviewLoading ? "正在读取当前版本与指标…" : "当前版本尚未加载，请刷新后重试。"}
          </div>
        )}

        {!reviewUnavailable ? <section>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded bg-ed-primary text-xs font-bold text-ed-surface">
                02
              </span>
              <div>
                <h3 className="text-base font-bold text-ed-ink">
                  核对直播指标
                </h3>
                <p className="text-xs text-ed-muted">
                  接播先扣减累计值，再统一计算业绩和每小时指标。
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onImageOpen}
              disabled={!hasSnapshot}
              className="inline-flex items-center gap-1.5 text-sm text-ed-primary hover:underline disabled:text-ed-muted disabled:no-underline"
            >
              <Eye className="w-4 h-4" />
              查看原图
            </button>
          </div>

          <MetricVersionMetrics
            sheet={sheet}
            registry={review?.metricRegistry}
            review={review}
            onSubmitManual={onSubmitManual}
            manualDisabled={!canRecordInput || reviewLoading}
          />
        </section> : null}
      </div>

      <footer className="flex shrink-0 flex-col gap-3 border-t border-ed-border bg-ed-surface p-3 sm:flex-row sm:items-center sm:justify-between md:p-4">
        <div className="flex flex-col sm:flex-row gap-2">
          <Button
            variant="secondary"
            icon={XCircle}
            onClick={onNotStartedOpen}
            disabled={notStartedDisabled}
            className="w-full sm:w-auto"
          >
            标记未开播
          </Button>
          <Button
            variant="secondary"
            icon={RotateCcw}
            onClick={handleReset}
            disabled={resetDisabled}
            className="w-full text-ed-danger sm:w-auto"
          >
            重置清零
          </Button>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
          <span className="text-xs md:text-sm text-ed-muted">
            {reviewError ? "当前版本读取失败，请重试后再确认" : footerHint}
          </span>
          <Button
            onClick={handleConfirm}
            disabled={!canConfirm || saving || reviewUnavailable}
            loading={saving}
            className="w-full sm:w-auto"
          >
            {confirmLabel}
          </Button>
        </div>
      </footer>
    </section>
  );
}
