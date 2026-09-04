import { useEffect, useMemo, useRef, useState } from "react";
import { timeRange } from "@/lib/date";
import { QIANCHUAN_STATUS_META } from "@/qianchuan-data/lib/metrics";
import { ImageDialog } from "@/live-data/components/ImageDialog";
import { activateSheetOperationContext, beginSheetOperation } from "@/live-data/lib/sheetOperationGuard";
import {
  buildQianchuanSheetDetailState,
  qianchuanFeedbackFromError,
  qianchuanFeedbackMessage,
} from "@/qianchuan-data/lib/sheetDetailModel";
import { Button } from "@tremor/react";
import { ArrowLeft, Eye } from "lucide-react";
import { StatusPill } from "@/components/StatusPill";
import { TransientToast } from "@/components/TransientToast";
import { SheetNavigationControls } from "@/components/SheetNavigationControls";
import { MetricVersionMetrics } from "@/sheets/MetricVersionMetrics";
import { SheetReviewPanel } from "@/sheets/SheetReviewPanel";
import { RevisionConflictRecovery } from "@/sheets/RevisionConflictRecovery";
import { isSheetRevisionConflict } from "@/sheets/revisionConflict";
import { SheetDestructiveActions } from "@/sheets/SheetDestructiveActions";

export function SheetDetail({
  sheet,
  navigation,
  review,
  targetCandidateId,
  reviewLoading,
  onPrepareOcr,
  onSubmitOcr,
  onSubmitManual,
  onAdoptCandidate,
  onIgnoreCandidate,
  onReopenAndAdoptCandidate,
  onRestoreMetricVersion,
  onConfirm,
  onReset,
  onImageOpen,
  onRefresh,
  revisionConflict,
  onRefreshAfterConflict,
  onRevisionConflict,
  mobileActive,
  onMobileBack,
  mobileBackRef,
  mobileBackLabel = "返回千川单列表",
  emptyDescription = "从账号千川链选择实际直播场次，上传对应场次的千川后台截图。",
  contentFlow = false,
}) {
  const [feedback, setFeedback] = useState(null);
  const [imageOpen, setImageOpen] = useState(false);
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
      buildQianchuanSheetDetailState({
        sheet,
        statusMeta: QIANCHUAN_STATUS_META,
        uploading: saving,
        workflow: review?.workflow || null,
      }),
    [review?.workflow, sheet, saving]
  );
  useEffect(() => {
    setFeedback(null);
    setImageOpen(false);
  }, [sheet?.id]);
  if (!sheet) {
    return (
      <section className={`${mobileActive ? "flex" : "hidden"} flex-1 items-center justify-center p-12 text-center lg:flex`}>
        <div>
          <strong className="block text-lg text-ed-ink mb-1">
            选择一条千川数据单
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
    readOnlyCopy,
    hasSnapshot,
    editable,
    canRecordInput,
    confirmDisabled,
    footerHint,
    confirmLabel,
    resetDisabled,
  } = detailState;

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
      setFeedback(qianchuanFeedbackMessage("success", "数据单已完成"));
    } catch (err) {
      if (!isCurrentOperation()) return;
      if (isSheetRevisionConflict(err)) onRevisionConflict?.(err);
      setFeedback(qianchuanFeedbackFromError(err, "保存失败"));
    } finally {
      if (isCurrentOperation()) setSaving(false);
    }
  };

  const handleReset = async () => {
    if (!onReset) return;
    const confirmed = window.confirm(
      "确认重置清零这张千川数据单？当前指标、人工修正和完成状态会清空，截图历史会保留。"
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
      setFeedback(qianchuanFeedbackMessage("success", "数据单已重置清零"));
    } catch (err) {
      if (!isCurrentOperation()) return;
      if (isSheetRevisionConflict(err)) onRevisionConflict?.(err);
      setFeedback(qianchuanFeedbackFromError(err, "重置失败"));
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
          className="mb-3 inline-flex items-center gap-1.5 rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm font-medium text-ed-ink lg:hidden"
        >
          <ArrowLeft className="h-4 w-4" />
          {mobileBackLabel}
        </button>
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3 md:gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span className="text-sm font-medium text-ed-primary">
                {timeRange(sheet)}
              </span>
              <StatusPill tone={status.tone}>{status.label}</StatusPill>
              {isReadOnly && (
                <StatusPill tone="warning">{readOnlyCopy.label}</StatusPill>
              )}
            </div>
            <h2 className="text-2xl font-bold text-ed-ink">
              {sheet.hostName} · {sheet.roomName}
            </h2>
            <p className="text-sm text-ed-muted mt-1">
              {sheet.accountName} · {sheet.operatorName || "运营未填写"}
            </p>
          </div>
          <div className="flex w-full flex-col gap-2 md:w-auto md:flex-row md:items-center">
            <SheetNavigationControls {...navigation} />
            <SheetDestructiveActions
              onReset={handleReset}
              resetDisabled={resetDisabled}
            />
          </div>
        </div>
        {isReadOnly && (
          <div role="status" className="mt-4 rounded-lg border border-ed-warning/30 bg-ed-warning-soft p-3 text-sm text-ed-warning">
            {readOnlyCopy.message}
          </div>
        )}
        {sheet.liveDataSheetId && !isReadOnly && (
          <p className="mt-3 text-xs text-ed-muted">
            场次信息由绑定的直播数据单同步；千川仅独立维护其原始指标、证据和备注。
          </p>
        )}
      </div>

      <TransientToast toast={feedback} />
      <RevisionConflictRecovery
        conflict={revisionConflict}
        onRefresh={onRefreshAfterConflict}
      />

      <div className={`space-y-4 p-3 md:space-y-5 md:p-4 ${contentFlow ? "" : "flex-1 min-h-0 overflow-auto"}`}>
        {review ? (
          <SheetReviewPanel
            review={review}
            targetCandidateId={targetCandidateId}
            disabled={reviewLoading}
            sourceTitle="千川插件数据"
            stackSourcePanels
            onPrepareOcr={onPrepareOcr}
            onSubmitOcr={onSubmitOcr}
            onSubmitManual={onSubmitManual}
            onAdopt={onAdoptCandidate}
            onIgnore={onIgnoreCandidate}
            onReopenAndAdopt={onReopenAndAdoptCandidate}
            onRestoreMetricVersion={onRestoreMetricVersion}
          />
        ) : null}

        <section className="border-t border-ed-border pt-3 md:pt-4">
          <div className="mb-2 flex items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-ed-ink">
                核对千川指标
              </h3>
              <p className="text-xs text-ed-muted">
                录入值与系统计算分开核对。
              </p>
            </div>
            <button
              type="button"
              onClick={() => setImageOpen(true)}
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
        </section>
      </div>

      <footer className="flex shrink-0 flex-col gap-3 border-t border-ed-border bg-ed-surface p-3 sm:flex-row sm:items-center sm:justify-end md:p-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
          <span className="text-xs md:text-sm text-ed-muted">
            {footerHint}
          </span>
          <Button
            onClick={handleConfirm}
            disabled={confirmDisabled}
            loading={saving}
            className="w-full sm:w-auto"
          >
            {confirmLabel}
          </Button>
        </div>
      </footer>

      <ImageDialog
        isOpen={imageOpen}
        onClose={() => setImageOpen(false)}
        snapshotId={sheet?.currentSnapshotId}
      />
    </section>
  );
}
