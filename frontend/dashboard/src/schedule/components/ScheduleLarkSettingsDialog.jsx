import { ArrowDown, ArrowUp, Plus, Trash2, X } from "lucide-react";

export function ScheduleLarkSettingsDialog({
  isOpen,
  activeRoom,
  chatIdDraft,
  onChatIdDraftChange,
  accountNames,
  newAccountName,
  onNewAccountNameChange,
  onAddAccount,
  onRemoveAccount,
  onMoveAccount,
  error,
  accountInUseEntries = [],
  saving,
  onClose,
  onSubmit,
  onResolveAccountInUse,
}) {
  if (!isOpen) return null;
  const hasAccounts = accountNames.length > 0;
  const hasLarkTarget = Boolean(chatIdDraft.trim());
  const affectedDates = [...new Set(
    accountInUseEntries
      .map((entry) => String(entry?.scheduleDate || "").trim())
      .filter(Boolean)
  )];
  const affectedDateLabel = affectedDates.slice(0, 3).join("、");
  const hiddenDateCount = Math.max(affectedDates.length - 3, 0);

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
              {activeRoom || "当前直播间"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <section
          aria-label="当前房间配置状态"
          className="mt-4 grid gap-2 rounded-lg border border-ed-border bg-ed-surface-soft p-3 text-sm sm:grid-cols-2"
        >
          <div>
            <p className="font-medium text-ed-ink">直播账号</p>
            <p className={hasAccounts ? "mt-1 text-xs text-ed-success" : "mt-1 text-xs text-ed-warning"}>
              {hasAccounts
                ? `已配置 ${accountNames.length} 个账号`
                : "待补齐：仍可本地编排，外发前必须补齐"}
            </p>
          </div>
          <div>
            <p className="font-medium text-ed-ink">飞书目标</p>
            <p className={hasLarkTarget ? "mt-1 text-xs text-ed-success" : "mt-1 text-xs text-ed-warning"}>
              {hasLarkTarget
                ? "已配置：可进入发送核验"
                : "待补齐：仅影响发送，不影响本地编排"}
            </p>
          </div>
        </section>

        <section className="py-4">
          <div className="flex items-end gap-2">
            <label className="min-w-0 flex-1 text-sm font-medium text-ed-ink">
              直播账号
              <input
                type="text"
                value={newAccountName}
                onChange={(event) => onNewAccountNameChange(event.target.value)}
                placeholder="例如：小小号"
                className="mt-2 w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
              />
            </label>
            <button
              type="button"
              onClick={onAddAccount}
              disabled={!newAccountName.trim()}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-ed-border px-3 text-sm font-medium text-ed-ink hover:border-ed-primary hover:text-ed-primary disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Plus className="h-4 w-4" />
              添加
            </button>
          </div>

          <div className="mt-3 divide-y divide-ed-border border-y border-ed-border">
            {accountNames.length === 0 ? (
              <p className="py-4 text-sm text-ed-muted">
                暂无账号。仍可先录入排班，外发前需补齐账号。
              </p>
            ) : (
              accountNames.map((accountName, index) => (
                <div
                  key={accountName}
                  className="flex min-h-11 items-center gap-2 py-2"
                >
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-ed-ink">
                    {accountName}
                  </span>
                  <button
                    type="button"
                    onClick={() => onMoveAccount(index, -1)}
                    disabled={index === 0}
                    aria-label={`上移 ${accountName}`}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink disabled:opacity-30"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onMoveAccount(index, 1)}
                    disabled={index === accountNames.length - 1}
                    aria-label={`下移 ${accountName}`}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink disabled:opacity-30"
                  >
                    <ArrowDown className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveAccount(index)}
                    aria-label={`移除 ${accountName}`}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md text-ed-danger hover:bg-ed-danger-soft"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))
            )}
          </div>
          <p className="mt-2 text-xs text-ed-muted">
            顺序会用于后续选择；若账号仍被未来排班引用，系统会阻止移除并提示先处理关联班次。
          </p>
        </section>

        <section className="border-t border-ed-border pt-4">
          <label className="block text-sm font-medium text-ed-ink">
            飞书群 chat_id
          </label>
          <input
            type="text"
            value={chatIdDraft}
            onChange={(event) => onChatIdDraftChange(event.target.value)}
            placeholder="例如：oc_xxx"
            className="mt-2 w-full rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
          />
          <p className="mt-2 text-xs text-ed-muted">
            留空后不能直接发送当前直播间排班，避免误发到其他群。
          </p>
        </section>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-md border border-ed-danger/35 bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger"
          >
            <p>{error}</p>
            {accountInUseEntries.length > 0 && (
              <div className="mt-2 border-t border-ed-danger/20 pt-2">
                <p className="text-xs leading-5">
                  受影响未来排班：{accountInUseEntries.length} 条
                  {affectedDateLabel ? `（${affectedDateLabel}${hiddenDateCount ? ` 等 ${affectedDates.length} 天` : ""}）` : ""}
                </p>
                <button
                  type="button"
                  onClick={onResolveAccountInUse}
                  className="mt-2 rounded-md border border-ed-danger/35 bg-ed-surface px-3 py-1.5 text-xs font-semibold text-ed-danger hover:bg-ed-danger-soft"
                >
                  去处理关联排班
                </button>
              </div>
            )}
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
