export function ScheduleShareDialog({
  isOpen,
  activeRoom,
  activeRoomChatId,
  shareDate,
  onShareDateChange,
  sharingSchedule,
  onClose,
  onSubmit,
}) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 px-4">
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-schedule-title"
        onSubmit={onSubmit}
        className="w-full max-w-md rounded-xl border border-ed-border bg-ed-surface p-5 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="share-schedule-title"
              className="text-base font-semibold text-ed-ink"
            >
              发送排班到飞书
            </h2>
            <p className="mt-1 text-sm text-ed-muted">
              确认日期后，只发送当前直播间对应日期的排班。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={sharingSchedule}
            className="rounded-md px-2 py-1 text-sm text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink disabled:opacity-50"
          >
            关闭
          </button>
        </div>

        <div className="mt-4 rounded-lg border border-ed-border bg-ed-surface-soft px-3 py-2 text-sm">
          <div className="flex items-center justify-between gap-3">
            <span className="text-ed-muted">直播间</span>
            <span className="font-medium text-ed-ink">{activeRoom || "-"}</span>
          </div>
          <div className="mt-2 flex items-center justify-between gap-3">
            <span className="text-ed-muted">飞书群</span>
            <span className="font-medium text-ed-ink">
              {activeRoomChatId ? "已配置" : "未配置"}
            </span>
          </div>
        </div>

        <label
          htmlFor="share-schedule-date"
          className="mt-4 block text-sm font-medium text-ed-ink"
        >
          发送日期
        </label>
        <input
          id="share-schedule-date"
          type="date"
          value={shareDate}
          onChange={(event) => onShareDateChange(event.target.value)}
          className="mt-2 w-full rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
          aria-label="选择发送排班日期"
        />

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={sharingSchedule}
            className="rounded-lg border border-ed-border px-4 py-2 text-sm text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink disabled:opacity-50"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={sharingSchedule}
            className="rounded-lg bg-ed-primary px-4 py-2 text-sm font-medium text-white hover:bg-ed-primary/90 disabled:opacity-60"
          >
            {sharingSchedule ? "发送中…" : "确认发送"}
          </button>
        </div>
      </form>
    </div>
  );
}
