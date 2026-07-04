export function ScheduleLarkSettingsDialog({
  isOpen,
  activeRoom,
  chatIdDraft,
  onChatIdDraftChange,
  saving,
  onClose,
  onSubmit,
}) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 px-4">
      <form
        onSubmit={onSubmit}
        className="w-full max-w-lg rounded-xl border border-ed-border bg-ed-surface p-5 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-ed-ink">
              {activeRoom || "当前直播间"}飞书群
            </h2>
            <p className="mt-1 text-sm text-ed-muted">
              每个直播间单独配置一个群 ID；手动发送时会先确认日期，只发送当前直播间对应日期排班。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md px-2 py-1 text-sm text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink"
          >
            关闭
          </button>
        </div>

        <label className="mt-4 block text-sm font-medium text-ed-ink">
          群 chat_id
        </label>
        <input
          type="text"
          value={chatIdDraft}
          onChange={(event) => onChatIdDraftChange(event.target.value)}
          placeholder="例如：oc_xxx"
          className="mt-2 w-full rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
        />
        <p className="mt-2 text-xs text-ed-muted">
          例如 oc_xxx。留空后不能直接发送当前直播间排班，避免误发到默认群。
        </p>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-ed-border px-4 py-2 text-sm text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-ed-primary px-4 py-2 text-sm font-medium text-white hover:bg-ed-primary/90"
          >
            {saving ? "保存中…" : "保存设置"}
          </button>
        </div>
      </form>
    </div>
  );
}
