import { useMemo, useState } from "react";
import { Bell, X } from "lucide-react";
import { Link } from "react-router-dom";

const toneClass = {
  error: "border-ed-danger/35 bg-ed-danger-soft text-ed-danger",
  warning: "border-ed-warning/35 bg-ed-warning-soft text-ed-warning",
  info: "border-ed-info/30 bg-ed-info-soft text-ed-info",
  success: "border-ed-success/35 bg-ed-success-soft text-ed-success",
};

function formatCreatedAt(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function PendingMessageBubble({ messages = [], title = "待处理消息" }) {
  const [open, setOpen] = useState(false);
  const visibleMessages = useMemo(
    () => messages.filter((message) => message && message.message),
    [messages]
  );

  if (!visibleMessages.length) return null;

  return (
    <div className="fixed bottom-5 right-5 z-40">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="pending-message-drawer"
        onClick={() => setOpen((current) => !current)}
        aria-label={`${title}，${visibleMessages.length} 条`}
        title={`${title}（${visibleMessages.length} 条）`}
        className="relative inline-flex h-11 w-11 items-center justify-center rounded-full border border-ed-border bg-ed-surface text-ed-ink shadow-lg hover:bg-ed-surface-soft"
      >
        <Bell className="h-4 w-4 text-ed-warning" />
        <span className="absolute right-0 top-0 inline-flex min-h-5 min-w-5 items-center justify-center rounded-full bg-ed-primary px-1 text-[10px] font-semibold leading-5 text-ed-surface">
          {visibleMessages.length > 99 ? "99+" : visibleMessages.length}
        </span>
      </button>

      {open && (
        <section
          id="pending-message-drawer"
          role="dialog"
          aria-label={title}
          className="fixed inset-x-3 bottom-20 max-h-[70vh] overflow-y-auto rounded-xl border border-ed-border bg-ed-surface p-3 shadow-xl sm:absolute sm:inset-x-auto sm:bottom-14 sm:right-0 sm:w-[25rem]"
        >
          <header className="mb-3 flex items-center justify-between gap-3 px-1">
            <div>
              <h2 className="text-sm font-semibold text-ed-ink">{title}</h2>
              <p className="mt-0.5 text-xs text-ed-muted">状态刷新后会自动从此处收敛。</p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-md p-1.5 text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink"
              aria-label="收起待处理消息"
            >
              <X className="h-4 w-4" />
            </button>
          </header>
          <div className="space-y-2">
            {visibleMessages.map((item) => (
              <article key={item.id} className={`rounded-lg border p-3 text-sm ${toneClass[item.mode] || toneClass.info}`}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    {item.title && <h3 className="font-semibold">{item.title}</h3>}
                    <p className={item.title ? "mt-1" : ""}>{item.message}</p>
                    {item.reasonCode && <p className="mt-1 text-[11px] opacity-75">{item.reasonCode}</p>}
                    {formatCreatedAt(item.createdAt) && (
                      <p className="mt-1 text-[11px] opacity-75">创建于 {formatCreatedAt(item.createdAt)}</p>
                    )}
                  </div>
                  {item.onDismiss && (
                    <button type="button" onClick={item.onDismiss} className="shrink-0 rounded p-1 hover:bg-ed-surface/60" aria-label={`忽略${item.title || "此消息"}`}>
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                {item.href ? (
                  <Link
                    to={item.href}
                    onClick={() => setOpen(false)}
                    className="mt-3 inline-flex h-8 items-center rounded-md border border-current/35 bg-ed-surface px-2.5 text-xs font-semibold hover:bg-ed-surface-soft"
                  >
                    {item.actionLabel || "查看详情"}
                  </Link>
                ) : item.onAction ? (
                  <button
                    type="button"
                    onClick={item.onAction}
                    disabled={item.pending}
                    className="mt-3 inline-flex h-8 items-center rounded-md border border-current/35 bg-ed-surface px-2.5 text-xs font-semibold hover:bg-ed-surface-soft disabled:opacity-50"
                  >
                    {item.pending ? item.pendingLabel || "处理中…" : item.actionLabel || "处理"}
                  </button>
                ) : null}
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
