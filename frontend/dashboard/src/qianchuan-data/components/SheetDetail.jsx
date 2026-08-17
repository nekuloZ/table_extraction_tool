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
import { ArrowLeft, Eye, Edit, RotateCcw } from "lucide-react";
import { StatusPill } from "@/components/StatusPill";
import { SheetNavigationControls } from "@/components/SheetNavigationControls";
import { MetricVersionMetrics } from "@/sheets/MetricVersionMetrics";
import { SheetReviewPanel } from "@/sheets/SheetReviewPanel";
import { FallbackCorrectionPanel } from "@/sheets/FallbackCorrectionPanel";
import { fallbackEligibility } from "@/sheets/fallbackEligibility";
import { RevisionConflictRecovery } from "@/sheets/RevisionConflictRecovery";
import { isSheetRevisionConflict } from "@/sheets/revisionConflict";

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
  onConfirm,
  onReset,
  onContextOpen,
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
      }),
    [sheet, saving]
  );
  const fallback = useMemo(
    () => fallbackEligibility({ sheet, review }),
    [review, sheet]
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
            从左侧按排班时段选择，上传对应场次的千川后台截图。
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
    confirmDisabled,
    footerHint,
    confirmLabel,
    resetDisabled,
  } = detailState;
  const isLiveLinked = Boolean(sheet.liveDataSheetId);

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
    <section className={`${mobileActive ? "flex" : "hidden"} h-full min-w-0 flex-1 flex-col overflow-hidden lg:flex`}>
      <div className="border-b border-ed-border bg-ed-surface/60 p-4 md:p-6">
        <button
          ref={mobileBackRef}
          type="button"
          onClick={onMobileBack}
          className="mb-3 inline-flex items-center gap-1.5 rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm font-medium text-ed-ink lg:hidden"
        >
          <ArrowLeft className="h-4 w-4" />
          返回千川单列表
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
              {sheet.accountName} · {sheet.operatorName || "运营未填写"}
            </p>
          </div>
          <div className="flex w-full flex-col gap-2 md:w-auto md:flex-row md:items-center">
            <SheetNavigationControls {...navigation} />
            {isLiveLinked ? (
              <span className="rounded-md border border-ed-border bg-ed-surface-soft px-3 py-2 text-sm text-ed-muted">
                实际时间已同步自直播数据单
              </span>
            ) : (
              <Button
                variant="secondary"
                icon={Edit}
                onClick={onContextOpen}
                disabled={isReadOnly}
                className="shrink-0 w-full md:w-auto"
              >
                调整实际信息
              </Button>
            )}
          </div>
        </div>
        {isReadOnly && (
          <div role="status" className="mt-4 rounded-lg border border-ed-warning/30 bg-ed-warning-soft p-3 text-sm text-ed-warning">
            {readOnlyReason || "对应排班已删除"}，数据单与截图仅保留作历史核对，不能再上传或修改指标。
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
        {review ? (
          <SheetReviewPanel
            review={review}
            targetCandidateId={targetCandidateId}
            disabled={reviewLoading}
            onAdopt={onAdoptCandidate}
            onIgnore={onIgnoreCandidate}
            onReopenAndAdopt={onReopenAndAdoptCandidate}
          />
        ) : null}

        {fallback.eligible && review ? (
          <FallbackCorrectionPanel
            sheetId={sheet.id}
            disabled={!editable || reviewLoading}
            fields={review?.metricRegistry?.fields || []}
            onPrepareOcr={onPrepareOcr}
            onSubmitOcr={onSubmitOcr}
            onSubmitManual={onSubmitManual}
          />
        ) : null}

        <section>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded bg-ed-primary text-xs font-bold text-ed-surface">
                03
              </span>
              <div>
                <h3 className="text-base font-bold text-ed-ink">
                  核对千川指标
                </h3>
                <p className="text-xs text-ed-muted">
                  当前数据来自已采用输入；OCR 补录需后续明确采用后才会生效。
                </p>
              </div>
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

          <MetricVersionMetrics sheet={sheet} registry={review?.metricRegistry} />
        </section>
      </div>

      <footer className="flex shrink-0 flex-col gap-3 border-t border-ed-border bg-ed-surface p-3 sm:flex-row sm:items-center sm:justify-between md:p-4">
        <Button
          variant="secondary"
          icon={RotateCcw}
          onClick={handleReset}
          disabled={resetDisabled}
          className="w-full text-ed-danger sm:w-auto"
        >
          重置清零
        </Button>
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
