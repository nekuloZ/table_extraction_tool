import { X } from "lucide-react";

export function ScheduleLarkSettingsDialog({
  isOpen,
  roomNameDraft,
  onRoomNameDraftChange,
  productNameDraft,
  onProductNameDraftChange,
  accountIds,
  accounts = [],
  onToggleAccount,
  error,
  saving,
  onClose,
  onSubmit,
  onOpenAccounts,
}) {
  if (!isOpen) return null;
  const selectedCount = accountIds.length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 px-4">
      <form
        onSubmit={onSubmit}
        className="w-full max-w-xl rounded-lg border border-ed-border bg-ed-surface p-5 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-ed-border pb-4">
          <div>
            <h2 className="text-base font-semibold text-ed-ink">直播间设置</h2>
            <p className="mt-1 text-sm text-ed-muted">
              房间属性和可用账号；发送群请在“发送配置”维护。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭直播间设置"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <section className="grid gap-4 py-4 sm:grid-cols-2">
          <label className="block text-sm font-medium text-ed-ink">
            直播间名称
            <input
              type="text"
              value={roomNameDraft}
              onChange={(event) => onRoomNameDraftChange(event.target.value)}
              className="mt-2 w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
            />
          </label>
          <label className="block text-sm font-medium text-ed-ink">
            直播间的品
            <input
              type="text"
              value={productNameDraft}
              onChange={(event) => onProductNameDraftChange(event.target.value)}
              placeholder="例如：吹风机"
              className="mt-2 w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
            />
          </label>
        </section>

        <section className="border-t border-ed-border pt-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-ed-ink">可用直播账号</h3>
              <p className="mt-1 text-xs text-ed-muted">
                已选择 {selectedCount} 个。账号身份在账号管理中维护；这里仅决定本直播间可选范围。
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenAccounts}
              className="shrink-0 rounded-md border border-ed-border px-3 py-2 text-xs font-semibold text-ed-ink hover:border-ed-primary hover:text-ed-primary"
            >
              账号管理
            </button>
          </div>
          <div className="mt-3 max-h-56 divide-y divide-ed-border overflow-y-auto rounded-md border border-ed-border">
            {accounts.length === 0 ? (
              <p className="px-3 py-4 text-sm text-ed-muted">
                暂无可选择账号。请先在账号管理中新增或确认迁移账号。
              </p>
            ) : (
              accounts.map((account) => {
                const selected = accountIds.includes(Number(account.id));
                return (
                  <label
                    key={account.id}
                    className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-ed-surface-soft"
                  >
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={() => onToggleAccount(account.id)}
                      className="h-4 w-4 rounded border-ed-border text-ed-primary focus:ring-ed-primary"
                    />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-ed-ink">
                      {account.displayName}
                    </span>
                    <span className={`text-xs ${account.status === "confirmed" ? "text-ed-success" : "text-ed-warning"}`}>
                      {account.status === "confirmed" ? "已确认" : "待确认"}
                    </span>
                  </label>
                );
              })
            )}
          </div>
        </section>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-md border border-ed-danger/35 bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger"
          >
            {error}
          </div>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-ed-border px-4 py-2 text-sm text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-ed-primary px-4 py-2 text-sm font-medium text-ed-surface hover:opacity-90 disabled:opacity-50"
          >
            {saving ? "保存中…" : "保存设置"}
          </button>
        </div>
      </form>
    </div>
  );
}
