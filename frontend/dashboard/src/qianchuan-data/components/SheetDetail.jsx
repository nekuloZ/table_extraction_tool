import { useEffect, useMemo, useRef, useState } from "react";
import { timeRange } from "@/lib/date";
import { QIANCHUAN_STATUS_META } from "@/qianchuan-data/lib/metrics";
import { UploadZone } from "@/live-data/components/UploadZone";
import { LocalScreenshotLibrary } from "@/live-data/components/LocalScreenshotLibrary";
import { SnapshotSelector } from "@/live-data/components/SnapshotSelector";
import { MetricEditor } from "./MetricEditor";
import { ReadonlyMetrics } from "./ReadonlyMetrics";
import { QianchuanDashboardEvidence } from "./QianchuanDashboardEvidence";
import { ImageDialog } from "@/live-data/components/ImageDialog";
import {
  activateSheetOperationContext,
  beginDraftRevision,
  beginSheetOperation,
  invalidateDraftRevision,
} from "@/live-data/lib/sheetOperationGuard";
import {
  buildQianchuanSheetDetailState,
  qianchuanFeedbackFromError,
  qianchuanFeedbackMessage,
} from "@/qianchuan-data/lib/sheetDetailModel";
import { Button } from "@tremor/react";
import { ArrowLeft, Eye, Edit, RotateCcw } from "lucide-react";
import { StatusPill } from "@/components/StatusPill";
import { SheetNavigationControls } from "@/components/SheetNavigationControls";

export function SheetDetail({
  sheet,
  navigation,
  uploading,
  onUpload,
  onConfirm,
  onReset,
  onContextOpen,
  onImageOpen,
  dashboardEvidence = [],
  dashboardEvidenceLoading = false,
  dashboardEvidenceError = null,
  onEvidenceRefresh,
  onRefresh,
  mobileActive,
  onMobileBack,
  mobileBackRef,
}) {
  const [overrides, setOverrides] = useState({});
  const [feedback, setFeedback] = useState(null);
  const [imageOpen, setImageOpen] = useState(false);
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
      buildQianchuanSheetDetailState({
        sheet,
        statusMeta: QIANCHUAN_STATUS_META,
        uploading,
      }),
    [sheet, uploading]
  );
  useEffect(() => {
    overridesDirtyRef.current = false;
    setOverrides(sheet?.manualOverrides || {});
    setFeedback(null);
    setImageOpen(false);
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
    groups,
    hasSnapshot,
    editable,
    confirmDisabled,
    footerHint,
    confirmLabel,
    resetDisabled,
  } = detailState;
  const isLiveLinked = Boolean(sheet.liveDataSheetId);

  const handleUpload = async (file, errorMessage) => {
    if (errorMessage) {
      setFeedback(qianchuanFeedbackMessage("error", errorMessage));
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
        qianchuanFeedbackMessage(
          "success",
          "截图识别完成，请核对真实指标"
        )
      );
    } catch (err) {
      if (!isCurrentOperation()) return;
      setFeedback(qianchuanFeedbackFromError(err, "上传失败"));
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
      setFeedback(qianchuanFeedbackMessage("success", "数据单已完成"));
    } catch (err) {
      if (!isCurrentOperation()) return;
      setFeedback(qianchuanFeedbackFromError(err, "保存失败"));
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
    const isCurrentDraftRevision = beginDraftRevision(draftRevisionRef);
    try {
      await onReset();
      if (!isCurrentOperation()) return;
      if (isCurrentDraftRevision()) {
        overridesDirtyRef.current = false;
        setOverrides({});
      }
      setFeedback(qianchuanFeedbackMessage("success", "数据单已重置清零"));
    } catch (err) {
      if (!isCurrentOperation()) return;
      setFeedback(qianchuanFeedbackFromError(err, "重置失败"));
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
              {isScheduleOrphaned && (
                <StatusPill tone="warning">排班已删除</StatusPill>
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
                disabled={isScheduleOrphaned}
                className="shrink-0 w-full md:w-auto"
              >
                调整实际信息
              </Button>
            )}
          </div>
        </div>
        {isScheduleOrphaned && (
          <div role="status" className="mt-4 rounded-lg border border-ed-warning/30 bg-ed-warning-soft p-3 text-sm text-ed-warning">
            对应排班已删除，数据单与截图只保留作历史核对，不能再上传、切换截图或修改指标。请重新排班后使用新数据单。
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
              apiBase="/api/qianchuan-data-sheets"
              title="当前采用截图"
              description="按直播间、账号和千川大屏类型筛选截图；选错图时直接切换。"
              onChanged={onRefresh}
              onImageOpen={() => setImageOpen(true)}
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
                  localPoolKeywords={["千川大屏", "qianchuan_dashboard"]}
                />
              </div>
            </div>
          )}
        </section>

        <QianchuanDashboardEvidence
          captures={dashboardEvidence}
          loading={dashboardEvidenceLoading}
          error={dashboardEvidenceError}
          onRefresh={onEvidenceRefresh}
        />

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
                  截图识别后按分组展示，可人工修正关键指标。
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

          <div className="grid grid-cols-1 xl:grid-cols-2 2xl:grid-cols-3 gap-4">
            {groups.map((group) => (
              <div key={group.key}>
                <div className="flex items-center justify-between mb-2">
                  <div className="min-w-0">
                    <h4 className="text-sm font-bold text-ed-ink">
                      {group.title}
                    </h4>
                    {group.description && (
                      <p
                        className="mt-0.5 truncate text-xs text-ed-muted"
                        title={group.description}
                      >
                        {group.description}
                      </p>
                    )}
                  </div>
                  {group.editable && (
                    <span className="rounded bg-ed-info-soft px-1.5 py-0.5 text-xs text-ed-info">
                      {group.partialEditable ? "部分可编辑" : "可编辑"}
                    </span>
                  )}
                </div>
                {group.editable ? (
                  <MetricEditor
                    sheet={sheet}
                    group={group.key}
                    editable={editable}
                    draftOverrides={overrides}
                    onOverridesChange={handleOverridesChange}
                  />
                ) : (
                  <ReadonlyMetrics
                    sheet={sheet}
                    group={group.key}
                    emptyText={group.emptyText}
                  />
                )}
              </div>
            ))}
          </div>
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
            loading={uploading}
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
