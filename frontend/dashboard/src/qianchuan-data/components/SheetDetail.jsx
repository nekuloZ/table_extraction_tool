import { useMemo, useState } from "react";
import { timeRange } from "@/lib/date";
import { QIANCHUAN_STATUS_META } from "@/qianchuan-data/lib/metrics";
import { UploadZone } from "@/live-data/components/UploadZone";
import { LocalScreenshotLibrary } from "@/live-data/components/LocalScreenshotLibrary";
import { SnapshotSelector } from "@/live-data/components/SnapshotSelector";
import { MetricEditor } from "./MetricEditor";
import { ReadonlyMetrics } from "./ReadonlyMetrics";
import { ImageDialog } from "@/live-data/components/ImageDialog";
import {
  buildQianchuanSheetDetailState,
  qianchuanFeedbackFromError,
  qianchuanFeedbackMessage,
} from "@/qianchuan-data/lib/sheetDetailModel";
import { Button } from "@tremor/react";
import { Eye, Edit, RotateCcw } from "lucide-react";

export function SheetDetail({
  sheet,
  uploading,
  onUpload,
  onConfirm,
  onReset,
  onContextOpen,
  onImageOpen,
  onRefresh,
}) {
  const [overrides, setOverrides] = useState({});
  const [feedback, setFeedback] = useState(null);
  const [imageOpen, setImageOpen] = useState(false);

  const detailState = useMemo(
    () =>
      buildQianchuanSheetDetailState({
        sheet,
        statusMeta: QIANCHUAN_STATUS_META,
        uploading,
      }),
    [sheet, uploading]
  );

  if (!sheet) {
    return (
      <section className="flex-1 flex items-center justify-center p-12 text-center">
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
    groups,
    hasSnapshot,
    editable,
    confirmDisabled,
    footerHint,
    confirmLabel,
    resetDisabled,
  } = detailState;

  const handleUpload = async (file, errorMessage) => {
    if (errorMessage) {
      setFeedback(qianchuanFeedbackMessage("error", errorMessage));
      return;
    }
    try {
      await onUpload(file);
      setFeedback(
        qianchuanFeedbackMessage(
          "success",
          "截图识别完成，请核对真实指标"
        )
      );
    } catch (err) {
      setFeedback(qianchuanFeedbackFromError(err, "上传失败"));
    }
  };

  const handleConfirm = async () => {
    try {
      await onConfirm(overrides);
      setOverrides({});
      setFeedback(qianchuanFeedbackMessage("success", "数据单已完成"));
    } catch (err) {
      setFeedback(qianchuanFeedbackFromError(err, "保存失败"));
    }
  };

  const handleReset = async () => {
    if (!onReset) return;
    const confirmed = window.confirm(
      "确认重置清零这张千川数据单？当前指标、人工修正和完成状态会清空，截图历史会保留。"
    );
    if (!confirmed) return;
    try {
      await onReset();
      setOverrides({});
      setFeedback(qianchuanFeedbackMessage("success", "数据单已重置清零"));
    } catch (err) {
      setFeedback(qianchuanFeedbackFromError(err, "重置失败"));
    }
  };

  return (
    <section className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
      <div className="p-4 md:p-6 border-b border-ed-border bg-white/50">
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3 md:gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span className="text-sm font-medium text-ed-primary">
                {timeRange(sheet)}
              </span>
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                  status.tone === "success"
                    ? "bg-green-100 text-green-800"
                    : status.tone === "warning"
                      ? "bg-yellow-100 text-yellow-800"
                      : status.tone === "danger"
                        ? "bg-red-100 text-red-800"
                        : status.tone === "muted"
                          ? "bg-gray-100 text-gray-600"
                          : "bg-gray-100 text-gray-700"
                }`}
              >
                {status.label}
              </span>
            </div>
            <h2 className="text-2xl font-bold text-ed-ink">
              {sheet.hostName} · {sheet.roomName}
            </h2>
            <p className="text-sm text-ed-muted mt-1">
              {sheet.accountName} · {sheet.operatorName || "运营未填写"}
            </p>
          </div>
          <Button
            variant="secondary"
            icon={Edit}
            onClick={onContextOpen}
            className="shrink-0 w-full md:w-auto"
          >
            调整实际信息
          </Button>
        </div>
      </div>

      {feedback && (
        <div
          className={`mx-4 md:mx-6 mt-3 md:mt-4 rounded-lg px-3 md:px-4 py-2.5 md:py-3 text-sm ${
            feedback.mode === "error"
              ? "bg-red-50 text-red-700 border border-red-100"
              : "bg-green-50 text-green-700 border border-green-100"
          }`}
        >
          {feedback.message}
        </div>
      )}

      <div className="flex-1 overflow-auto p-4 md:p-6 space-y-5 md:space-y-6 min-h-0">
        <section>
          <div className="flex items-center gap-2 mb-2">
            <span className="flex items-center justify-center w-6 h-6 rounded bg-ed-primary text-white text-xs font-bold">
              01
            </span>
            <div>
              <h3 className="text-base font-bold text-ed-ink">截图工具</h3>
              <p className="text-xs text-ed-muted">
                当前截图、单张上传、本地截图库分开处理；历史截图和 OCR 缓存都会保留。
              </p>
            </div>
          </div>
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
        </section>

        <section>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <span className="flex items-center justify-center w-6 h-6 rounded bg-ed-primary text-white text-xs font-bold">
                02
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
                    <span className="text-xs px-1.5 py-0.5 rounded bg-blue-100 text-blue-700">
                      {group.partialEditable ? "部分可编辑" : "可编辑"}
                    </span>
                  )}
                </div>
                {group.editable ? (
                  <MetricEditor
                    sheet={sheet}
                    group={group.key}
                    editable={editable}
                    onOverridesChange={setOverrides}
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

      <footer className="p-3 md:p-4 border-t border-ed-border bg-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <Button
          variant="secondary"
          icon={RotateCcw}
          onClick={handleReset}
          disabled={resetDisabled}
          className="w-full sm:w-auto text-red-700"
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
