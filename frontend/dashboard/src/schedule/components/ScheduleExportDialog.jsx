import { StatusBanner } from "@/components/StatusBanner";

export function ScheduleExportDialog({
  isOpen,
  exportMode,
  onExportModeChange,
  exportMonth,
  onExportMonthChange,
  exportStartDate,
  onExportStartDateChange,
  exportEndDate,
  onExportEndDateChange,
  exportRoomScope,
  onExportRoomScopeChange,
  activeRoom,
  exportingSchedule,
  exportError,
  onClose,
  onSubmit,
}) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 px-4">
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-schedule-title"
        onSubmit={onSubmit}
        className="w-full max-w-lg rounded-xl border border-ed-border bg-ed-surface p-5 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="export-schedule-title"
              className="text-base font-semibold text-ed-ink"
            >
              导出排班 Excel
            </h2>
            <p className="mt-1 text-sm text-ed-muted">
              生成包含排班总览、实际总览和明细的企业排班表。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={exportingSchedule}
            className="rounded-md px-2 py-1 text-sm text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink disabled:opacity-50"
          >
            关闭
          </button>
        </div>

        {exportError && (
          <StatusBanner tone="error" className="mt-4">
            {exportError}
          </StatusBanner>
        )}

        <div className="mt-4 grid grid-cols-2 gap-2 rounded-lg border border-ed-border bg-ed-surface-soft p-1">
          <button
            type="button"
            onClick={() => onExportModeChange("month")}
            className={`rounded-md px-3 py-2 text-sm font-medium ${
              exportMode === "month"
                ? "bg-ed-primary text-ed-surface"
                : "text-ed-ink-soft hover:bg-ed-surface hover:text-ed-ink"
            }`}
          >
            指定月份
          </button>
          <button
            type="button"
            onClick={() => onExportModeChange("range")}
            className={`rounded-md px-3 py-2 text-sm font-medium ${
              exportMode === "range"
                ? "bg-ed-primary text-ed-surface"
                : "text-ed-ink-soft hover:bg-ed-surface hover:text-ed-ink"
            }`}
          >
            自定义范围
          </button>
        </div>

        {exportMode === "month" ? (
          <div className="mt-4">
            <label
              htmlFor="schedule-export-month"
              className="block text-sm font-medium text-ed-ink"
            >
              导出月份
            </label>
            <input
              id="schedule-export-month"
              type="month"
              value={exportMonth}
              onChange={(event) => onExportMonthChange(event.target.value)}
              className="mt-2 w-full rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
            />
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="schedule-export-start"
                className="block text-sm font-medium text-ed-ink"
              >
                开始日期
              </label>
              <input
                id="schedule-export-start"
                type="date"
                value={exportStartDate}
                onChange={(event) =>
                  onExportStartDateChange(event.target.value)
                }
                className="mt-2 w-full rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
              />
            </div>
            <div>
              <label
                htmlFor="schedule-export-end"
                className="block text-sm font-medium text-ed-ink"
              >
                结束日期
              </label>
              <input
                id="schedule-export-end"
                type="date"
                value={exportEndDate}
                onChange={(event) => onExportEndDateChange(event.target.value)}
                className="mt-2 w-full rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
              />
            </div>
          </div>
        )}

        <label
          htmlFor="schedule-export-room-scope"
          className="mt-4 block text-sm font-medium text-ed-ink"
        >
          直播间范围
        </label>
        <select
          id="schedule-export-room-scope"
          value={exportRoomScope}
          onChange={(event) => onExportRoomScopeChange(event.target.value)}
          className="mt-2 w-full rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
        >
          <option value="active">
            当前直播间{activeRoom ? `：${activeRoom}` : ""}
          </option>
          <option value="all">全部直播间</option>
        </select>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={exportingSchedule}
            className="rounded-lg border border-ed-border px-4 py-2 text-sm text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink disabled:opacity-50"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={exportingSchedule}
            className="rounded-lg bg-ed-primary px-4 py-2 text-sm font-medium text-ed-surface hover:opacity-90 disabled:opacity-60"
          >
            {exportingSchedule ? "导出中…" : "下载 Excel"}
          </button>
        </div>
      </form>
    </div>
  );
}
