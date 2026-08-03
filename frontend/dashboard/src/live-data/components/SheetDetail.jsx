import { useEffect, useMemo, useRef, useState } from "react";
import { timeRange } from "@/lib/date";
import { STATUS_META } from "@/lib/metrics";
import { UploadZone } from "./UploadZone";
import { LocalScreenshotLibrary } from "./LocalScreenshotLibrary";
import { SnapshotSelector } from "./SnapshotSelector";
import { MetricEditor } from "./MetricEditor";
import { ReadonlyMetrics } from "./ReadonlyMetrics";
import {
  buildSheetDetailState,
  feedbackFromError,
  feedbackMessage,
} from "@/live-data/lib/sheetDetailModel";
import { buildDraftFinalMetrics } from "@/live-data/lib/metricEditorModel";
import {
  activateSheetOperationContext,
  beginDraftRevision,
  beginSheetOperation,
  invalidateDraftRevision,
} from "@/live-data/lib/sheetOperationGuard";
import { Button } from "@tremor/react";
import { ArrowLeft, Eye, Edit, GitBranchPlus, RotateCcw, XCircle } from "lucide-react";
import { StatusPill } from "@/components/StatusPill";
import { SheetNavigationControls } from "@/components/SheetNavigationControls";

export function SheetDetail({
  sheet,
  sheets,
  navigation,
  uploading,
  onUpload,
  onConfirm,
  onReset,
  onNotStartedOpen,
  onContextOpen,
  onActualSegmentOpen,
  onImageOpen,
  onRefresh,
  mobileActive,
  onMobileBack,
  mobileBackRef,
}) {
  const [overrides, setOverrides] = useState({});
  const [feedback, setFeedback] = useState(null);
  const overridesDirtyRef = useRef(false);
  const activeSheetIdRef = useRef(sheet?.id ?? null);
  const operationSequenceRef = useRef(0);
  const draftRevisionRef = useRef(0);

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
        uploading,
      }),
    [sheet, sheets, uploading]
  );

  useEffect(() => {
    overridesDirtyRef.current = false;
    setOverrides(sheet?.manualOverrides || {});
    setFeedback(null);
  }, [sheet?.id]);

  useEffect(() => {
    if (!overridesDirtyRef.current) {
      setOverrides(sheet?.manualOverrides || {});
    }
  }, [sheet?.manualOverrides]);

  const handleOverridesChange = (next) => {
    invalidateDraftRevision(draftRevisionRef);
    overridesDirtyRef.current = true;
    setOverrides(next);
  };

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
    predecessor,
    hasSnapshot,
    editable,
    canConfirm,
    durationLabel,
    hasCalculationNotice,
    calculationWarnings,
    footerHint,
    confirmLabel,
    notStartedDisabled,
    resetDisabled,
  } = detailState;

  const previewSheet = {
    ...sheet,
    finalMetrics: buildDraftFinalMetrics(
      sheet,
      overrides,
      predecessor
    ),
  };

  const handleUpload = async (file, errorMessage) => {
    if (errorMessage) {
      setFeedback(feedbackMessage("error", errorMessage));
      return;
    }
    const isCurrentOperation = beginSheetOperation(
      activeSheetIdRef,
      operationSequenceRef,
      sheet.id
    );
    try {
      await onUpload(file);
      if (!isCurrentOperation()) return;
      setFeedback(
        feedbackMessage("success", "截图识别完成，请核对真实指标")
      );
    } catch (err) {
      if (!isCurrentOperation()) return;
      setFeedback(feedbackFromError(err, "上传失败"));
    }
  };

  const handleConfirm = async () => {
    const isCurrentOperation = beginSheetOperation(
      activeSheetIdRef,
      operationSequenceRef,
      sheet.id
    );
    const isCurrentDraftRevision = beginDraftRevision(draftRevisionRef);
    try {
      await onConfirm(overrides);
      if (!isCurrentOperation()) return;
      if (isCurrentDraftRevision()) {
        overridesDirtyRef.current = false;
        setOverrides({});
      }
      setFeedback(feedbackMessage("success", "数据单已完成"));
    } catch (err) {
      if (!isCurrentOperation()) return;
      setFeedback(feedbackFromError(err, "保存失败"));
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
    const isCurrentDraftRevision = beginDraftRevision(draftRevisionRef);
    try {
      await onReset();
      if (!isCurrentOperation()) return;
      if (isCurrentDraftRevision()) {
        overridesDirtyRef.current = false;
        setOverrides({});
      }
      setFeedback(feedbackMessage("success", "数据单已重置清零"));
    } catch (err) {
      if (!isCurrentOperation()) return;
      setFeedback(feedbackFromError(err, "重置失败"));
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
              {isScheduleOrphaned && (
                <StatusPill tone="warning">排班已删除</StatusPill>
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
              {sheet.plannedStartMinute !== null && sheet.plannedEndMinute !== null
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
              disabled={isScheduleOrphaned}
              className="shrink-0 w-full md:w-auto"
            >
              调整实际信息
            </Button>
            <Button
              variant="secondary"
              icon={GitBranchPlus}
              onClick={onActualSegmentOpen}
              disabled={isScheduleOrphaned || !sheet.contextOverridden}
              title={sheet.contextOverridden ? "新增同一排班下的续播实际数据单" : "请先保存本段实际结束时间"}
              className="shrink-0 w-full md:w-auto"
            >
              新增续播
            </Button>
          </div>
        </div>

        {isScheduleOrphaned && (
          <div role="status" className="mt-4 rounded-lg border border-ed-warning/30 bg-ed-warning-soft p-3 text-sm text-ed-warning">
            对应排班已删除，数据单与截图只保留作历史核对，不能再上传、切换截图或修改指标。请重新排班后使用新数据单。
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

      <div className="flex-1 overflow-auto p-4 md:p-6 space-y-5 md:space-y-6 min-h-0">
        <section>
          <div className="flex items-center gap-2 mb-2">
            <span className="flex h-6 w-6 items-center justify-center rounded bg-ed-primary text-xs font-bold text-ed-surface">
              01
            </span>
            <div>
              <h3 className="text-base font-bold text-ed-ink">截图工具</h3>
              <p className="text-xs text-ed-muted">
                当前截图、单张上传、本地截图库分开处理；历史截图和 OCR 缓存都会保留。
              </p>
            </div>
          </div>
          {isScheduleOrphaned ? (
            <div className="rounded-lg border border-ed-border bg-ed-surface-soft p-3 text-sm text-ed-muted">
              历史截图仍可通过“查看原图”核对；截图上传、切换和 OCR 已锁定。
            </div>
          ) : (
            <div className="space-y-3">
              <SnapshotSelector
              sheet={sheet}
              apiBase="/api/live-data-sheets"
              title="当前采用截图"
              description="按直播间、账号和页面类型筛选截图；选错图时直接切回正确时间。"
              onChanged={onRefresh}
              onImageOpen={onImageOpen}
              onFeedback={setFeedback}
            />
              <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
                <UploadZone
                  sheet={sheet}
                  uploading={uploading}
                  onUpload={handleUpload}
                />
                <LocalScreenshotLibrary
                  sheet={sheet}
                  uploading={uploading}
                  onUpload={handleUpload}
                  localPoolKeywords={["直播大屏", "中控", "compass_live_dashboard"]}
                />
              </div>
            </div>
          )}
        </section>

        <section>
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

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            <div>
              <div className="flex items-center justify-between mb-2">
                <h4 className="text-sm font-bold text-ed-ink">基础数据</h4>
                <span className="rounded bg-ed-info-soft px-1.5 py-0.5 text-xs text-ed-info">
                  可编辑
                </span>
              </div>
              <MetricEditor
                sheet={previewSheet}
                predecessor={predecessor}
                editable={editable}
                draftOverrides={overrides}
                onOverridesChange={handleOverridesChange}
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-2">
                <h4 className="text-sm font-bold text-ed-ink">业绩数据</h4>
                <span className="rounded bg-ed-surface-soft px-1.5 py-0.5 text-xs text-ed-muted">
                  自动计算
                </span>
              </div>
              <ReadonlyMetrics
                sheet={previewSheet}
                group="performance"
                emptyText="基础数据完整后自动计算"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-2">
                <h4 className="text-sm font-bold text-ed-ink">每小时数据</h4>
                <span className="rounded bg-ed-surface-soft px-1.5 py-0.5 text-xs text-ed-muted">
                  {durationLabel}
                </span>
              </div>
              <ReadonlyMetrics
                sheet={previewSheet}
                group="hourly"
                emptyText="基础数据完整后自动计算"
              />
            </div>
          </div>
        </section>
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
            {footerHint}
          </span>
          <Button
            onClick={handleConfirm}
            disabled={!canConfirm || uploading}
            loading={uploading}
            className="w-full sm:w-auto"
          >
            {confirmLabel}
          </Button>
        </div>
      </footer>
    </section>
  );
}
