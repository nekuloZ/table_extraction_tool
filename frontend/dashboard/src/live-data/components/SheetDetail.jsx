import { useEffect, useMemo, useRef, useState } from "react";
import { timeRange } from "@/lib/date";
import { STATUS_META } from "@/lib/metrics";
import {
  buildSheetDetailState,
  feedbackFromError,
  feedbackMessage,
} from "@/live-data/lib/sheetDetailModel";
import { canDeleteActualSegment } from "@/live-data/lib/sheets";
import {
  activateSheetOperationContext,
  beginSheetOperation,
} from "@/live-data/lib/sheetOperationGuard";
import { Button } from "@tremor/react";
import { ArrowLeft, Eye, Edit, GitBranchPlus } from "lucide-react";
import { StatusPill } from "@/components/StatusPill";
import { TransientToast } from "@/components/TransientToast";
import { SheetNavigationControls } from "@/components/SheetNavigationControls";
import { MetricVersionMetrics } from "@/sheets/MetricVersionMetrics";
import { SheetReviewPanel } from "@/sheets/SheetReviewPanel";
import { RevisionConflictRecovery } from "@/sheets/RevisionConflictRecovery";
import { isSheetRevisionConflict } from "@/sheets/revisionConflict";
import { SheetDestructiveActions } from "@/sheets/SheetDestructiveActions";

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
  onDeleteActualSegment,
  onImageOpen,
  onRefresh,
  revisionConflict,
  onRefreshAfterConflict,
  onRevisionConflict,
  mobileActive,
  onMobileBack,
  mobileBackRef,
  mobileBackLabel = "返回数据单列表",
  emptyDescription = "从左侧按排班时段选择，上传对应场次的中控截图。",
  contentFlow = false,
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
        statusMeta: STATUS_META,
        uploading: saving,
        workflow: review?.workflow || null,
      }),
    [review?.workflow, sheet, saving]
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
            {emptyDescription}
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
  const canDeleteCurrentActualSegment = !isReadOnly
    && canDeleteActualSegment(sheet)
    && typeof onDeleteActualSegment === "function";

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
    <section className={`${mobileActive ? "flex" : "hidden"} min-w-0 flex-1 flex-col lg:flex ${contentFlow ? "" : "h-full overflow-hidden"}`}>
      <div className="border-b border-ed-border bg-ed-surface/60 p-3 md:p-4">
        <button
          ref={mobileBackRef}
          type="button"
          onClick={onMobileBack}
          className="mb-2 inline-flex min-h-11 items-center gap-1.5 rounded-md border border-ed-border bg-ed-surface px-2.5 text-sm font-medium text-ed-ink lg:hidden"
        >
          <ArrowLeft className="h-4 w-4" />
          {mobileBackLabel}
        </button>
        <div className="flex min-w-0 flex-col gap-2">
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
            <h2 className="text-xl font-bold text-ed-ink md:text-2xl">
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
          <div className="flex flex-col gap-2 border-t border-ed-border pt-2.5 md:flex-row md:items-center md:justify-between">
            <SheetNavigationControls {...navigation} mobileTouchTargets />
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2 md:flex md:items-center">
              <Button
                variant="secondary"
                icon={Edit}
                onClick={onContextOpen}
                disabled={isReadOnly}
                className="min-h-11 shrink-0 w-full md:min-h-10 md:w-auto"
              >
                编辑数据单
              </Button>
              <Button
                variant="secondary"
                icon={GitBranchPlus}
                onClick={onActualSegmentOpen}
                disabled={isReadOnly || !sheet.contextOverridden}
                title={sheet.contextOverridden ? "新增同一排班下的续播实际数据单" : "请先保存本段实际结束时间"}
                className="min-h-11 shrink-0 w-full md:min-h-10 md:w-auto"
              >
                新增续播
              </Button>
              <SheetDestructiveActions
                onMarkNotStarted={onNotStartedOpen}
                markNotStartedDisabled={notStartedDisabled}
                onReset={handleReset}
                resetDisabled={resetDisabled}
                onDeleteActualSegment={canDeleteCurrentActualSegment ? () => onDeleteActualSegment(sheet) : undefined}
                triggerClassName="h-11 w-11 md:h-10 md:w-10"
                menuItemClassName="min-h-11 md:min-h-0"
              />
            </div>
          </div>
        </div>

        {isReadOnly && (
          <div role="status" className="mt-4 rounded-lg border border-ed-warning/30 bg-ed-warning-soft p-3 text-sm text-ed-warning">
            {readOnlyReason || "对应排班已删除"}，数据单与截图仅保留作历史核对，不能再上传或修改指标。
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

      <TransientToast toast={feedback} />
      <RevisionConflictRecovery
        conflict={revisionConflict}
        onRefresh={onRefreshAfterConflict}
      />

      <div className={`space-y-4 p-3 md:space-y-5 md:p-4 ${contentFlow ? "" : "flex-1 min-h-0 overflow-auto"}`}>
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

        {!reviewUnavailable ? <section className="border-t border-ed-border pt-3 md:pt-4">
          <div className="mb-2 flex items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-ed-ink">
                核对直播指标
              </h3>
              <p className="text-xs text-ed-muted">
                接播先扣减累计值，再统一计算业绩和每小时指标。
              </p>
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

      <footer className="flex shrink-0 flex-col gap-3 border-t border-ed-border bg-ed-surface p-3 sm:flex-row sm:items-center sm:justify-end md:p-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
          <span className="text-xs md:text-sm text-ed-muted">
            {reviewError ? "当前版本读取失败，请重试后再确认" : footerHint}
          </span>
          <Button
            onClick={handleConfirm}
            disabled={!canConfirm || saving || reviewUnavailable}
            loading={saving}
            className="min-h-11 w-full sm:min-h-10 sm:w-auto"
          >
            {confirmLabel}
          </Button>
        </div>
      </footer>
    </section>
  );
}
