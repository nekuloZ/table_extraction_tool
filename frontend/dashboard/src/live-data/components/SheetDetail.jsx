import { useMemo, useState } from "react";
import { timeRange } from "@/lib/date";
import { STATUS_META } from "@/lib/metrics";
import { UploadZone } from "./UploadZone";
import { MetricEditor } from "./MetricEditor";
import { ReadonlyMetrics } from "./ReadonlyMetrics";
import { Button } from "@tremor/react";
import { Eye, Edit, XCircle } from "lucide-react";

export function SheetDetail({
  sheet,
  sheets,
  uploading,
  onUpload,
  onConfirm,
  onNotStartedOpen,
  onContextOpen,
  onImageOpen,
}) {
  const [overrides, setOverrides] = useState({});
  const [feedback, setFeedback] = useState(null);

  const predecessor = useMemo(
    () => sheets.find((item) => Number(item.id) === Number(sheet?.predecessorSheetId)),
    [sheets, sheet?.predecessorSheetId]
  );

  if (!sheet) {
    return (
      <section className="flex-1 flex items-center justify-center p-12 text-center">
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

  const status = STATUS_META[sheet.status] || STATUS_META.pending;
  const hasSnapshot = Boolean(sheet.currentSnapshotId);
  const editable = !["processing", "waiting_predecessor", "not_started"].includes(
    sheet.status
  );
  const canConfirm =
    Object.keys(sheet.calculatedMetrics || {}).length > 0 &&
    !["processing", "waiting_predecessor", "not_started"].includes(sheet.status);
  const durationHours = (sheet.endMinute - sheet.startMinute) / 60;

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
              {sheet.accountName} · {sheet.operatorName || "运营未填写"} ·{" "}
              {sheet.productName || "产品待识别"}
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

        {sheet.predecessorSheetId && (
          <div className="mt-4 p-3 rounded-lg bg-purple-50 text-sm text-purple-800">
            <strong>接播数据单</strong> · 累计指标将扣减
            {predecessor
              ? `前一场 ${predecessor.hostName}（${timeRange(predecessor)}）`
              : "前序数据单"}
            的最终值。
          </div>
        )}

        {(sheet.upstreamChanged || (Array.isArray(sheet.calculationWarnings) ? sheet.calculationWarnings : []).length > 0) && (
          <div className="mt-4 p-3 rounded-lg bg-orange-50 text-sm text-orange-800 space-y-1">
            {sheet.upstreamChanged && (
              <strong>前序数据已变化，请重新核对本场结果。</strong>
            )}
            {(Array.isArray(sheet.calculationWarnings) ? sheet.calculationWarnings : []).map((warning, idx) => (
              <p key={idx}>{warning.message}</p>
            ))}
          </div>
        )}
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
              <h3 className="text-base font-bold text-ed-ink">上传中控截图</h3>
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
                  核对真实指标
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
                <span className="text-xs px-1.5 py-0.5 rounded bg-blue-100 text-blue-700">
                  可编辑
                </span>
              </div>
              <MetricEditor
                sheet={sheet}
                editable={editable}
                onOverridesChange={setOverrides}
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-2">
                <h4 className="text-sm font-bold text-ed-ink">业绩数据</h4>
                <span className="text-xs px-1.5 py-0.5 rounded bg-gray-100 text-gray-600">
                  自动计算
                </span>
              </div>
              <ReadonlyMetrics
                sheet={sheet}
                group="performance"
                emptyText="基础数据完整后自动计算"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-2">
                <h4 className="text-sm font-bold text-ed-ink">每小时数据</h4>
                <span className="text-xs px-1.5 py-0.5 rounded bg-gray-100 text-gray-600">
                  {durationHours.toLocaleString("zh-CN", {
                    maximumFractionDigits: 2,
                  })}{" "}
                  小时
                </span>
              </div>
              <ReadonlyMetrics
                sheet={sheet}
                group="hourly"
                emptyText="基础数据完整后自动计算"
              />
            </div>
          </div>
        </section>
      </div>

      <footer className="p-3 md:p-4 border-t border-ed-border bg-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <Button
          variant="secondary"
          icon={XCircle}
          onClick={onNotStartedOpen}
          disabled={uploading || sheet.status === "processing"}
          className="w-full sm:w-auto"
        >
          标记未开播
        </Button>
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
          <span className="text-xs md:text-sm text-ed-muted">
            {sheet.status === "waiting_predecessor"
              ? "前序数据确认后会自动计算"
              : sheet.status === "completed"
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
    </section>
  );
}
