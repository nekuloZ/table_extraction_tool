import { useState } from "react";
import { timeRange } from "@/lib/date";
import { QIANCHUAN_STATUS_META } from "@/qianchuan-data/lib/metrics";
import { UploadZone } from "@/live-data/components/UploadZone";
import { MetricEditor } from "./MetricEditor";
import { ReadonlyMetrics } from "./ReadonlyMetrics";
import { ImageDialog } from "@/live-data/components/ImageDialog";
import { Button } from "@tremor/react";
import { Eye, Edit } from "lucide-react";

const GROUPS = [
  { key: "performance", title: "成交与消耗", emptyText: "上传截图后显示成交指标" },
  { key: "orders", title: "订单与退款", emptyText: "上传截图后显示订单指标" },
  { key: "audience", title: "流量与粉丝", emptyText: "上传截图后显示流量指标" },
  { key: "engagement", title: "互动指标", emptyText: "上传截图后显示互动指标" },
  { key: "efficiency", title: "效率指标", emptyText: "数据完整后自动计算" },
];

export function SheetDetail({
  sheet,
  uploading,
  onUpload,
  onConfirm,
  onContextOpen,
  onImageOpen,
}) {
  const [overrides, setOverrides] = useState({});
  const [feedback, setFeedback] = useState(null);
  const [imageOpen, setImageOpen] = useState(false);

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

  const status = QIANCHUAN_STATUS_META[sheet.status] || QIANCHUAN_STATUS_META.pending;
  const hasSnapshot = Boolean(sheet.currentSnapshotId);
  const editable = sheet.status !== "processing";
  const canConfirm =
    Object.keys(sheet.normalizedMetrics || {}).length > 0 &&
    sheet.status !== "processing";

  const handleUpload = async (file, errorMessage) => {
    if (errorMessage) {
      setFeedback({ message: errorMessage, mode: "error" });
      return;
    }
    try {
      await onUpload(file);
      setFeedback({ message: "截图识别完成，请核对真实指标", mode: "success" });
    } catch (err) {
      setFeedback({ message: err.message || "上传失败", mode: "error" });
    }
  };

  const handleConfirm = async () => {
    try {
      await onConfirm(overrides);
      setOverrides({});
      setFeedback({ message: "数据单已完成", mode: "success" });
    } catch (err) {
      setFeedback({ message: err.message || "保存失败", mode: "error" });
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
          <div className="flex items-center gap-2 mb-3">
            <span className="flex items-center justify-center w-6 h-6 rounded bg-ed-primary text-white text-xs font-bold">
              01
            </span>
            <div>
              <h3 className="text-base font-bold text-ed-ink">上传千川截图</h3>
              <p className="text-xs text-ed-muted">
                每个数据单保留一张当前截图；重新上传会替换当前结果。
              </p>
            </div>
          </div>
          <UploadZone
            sheet={sheet}
            uploading={uploading}
            onUpload={handleUpload}
          />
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
            {GROUPS.map((group) => (
              <div key={group.key}>
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-sm font-bold text-ed-ink">
                    {group.title}
                  </h4>
                  {group.key === "performance" && (
                    <span className="text-xs px-1.5 py-0.5 rounded bg-blue-100 text-blue-700">
                      可编辑
                    </span>
                  )}
                </div>
                {group.key === "performance" ? (
                  <MetricEditor
                    sheet={sheet}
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

      <footer className="p-3 md:p-4 border-t border-ed-border bg-white flex flex-col sm:flex-row sm:items-center sm:justify-end gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
          <span className="text-xs md:text-sm text-ed-muted">
            {sheet.status === "completed"
              ? "已完成，可再次修正"
              : "确认后计入当天完成进度"}
          </span>
          <Button
            onClick={handleConfirm}
            disabled={!canConfirm || uploading}
            loading={uploading}
            className="w-full sm:w-auto"
          >
            {sheet.status === "completed" ? "保存修正" : "确认并完成"}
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
