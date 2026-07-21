import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, X } from "lucide-react";

const KIND_OPTIONS = [
  { value: "reply", label: "自动回复" },
  { value: "manual_zone", label: "禁发区（转人工）" },
];

function parseKeywords(value) {
  return value
    .split(/[,，\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function QuickReplyEditDrawer({ entry, onClose, onSave, warnings = [] }) {
  const panelRef = useRef(null);
  const closeButtonRef = useRef(null);
  const [kind, setKind] = useState(entry?.kind || "reply");
  const [category, setCategory] = useState(entry?.category || "");
  const [keywordsText, setKeywordsText] = useState(
    (entry?.keywords || []).join("、")
  );
  const [replyText, setReplyText] = useState(entry?.replyText || "");
  const [priority, setPriority] = useState(entry?.priority ?? "");
  const [enabled, setEnabled] = useState(entry?.enabled ?? true);
  const [saving, setSaving] = useState(false);

  const isNew = !entry?.id;
  const title = isNew ? "新增话术" : "编辑话术";

  useEffect(() => {
    closeButtonRef.current?.focus();
    function handleKeyDown(event) {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    }
    function handleFocusIn(event) {
      if (panelRef.current && !panelRef.current.contains(event.target)) {
        closeButtonRef.current?.focus();
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("focusin", handleFocusIn);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("focusin", handleFocusIn);
    };
  }, [onClose]);

  const keywordChips = useMemo(() => parseKeywords(keywordsText), [keywordsText]);

  async function handleSubmit(event) {
    event.preventDefault();
    if (!category.trim() || keywordChips.length === 0 || !replyText.trim()) return;
    setSaving(true);
    try {
      await onSave({
        kind,
        category: category.trim(),
        keywords: keywordChips,
        replyText: replyText.trim(),
        priority: priority === "" ? 0 : Number(priority),
        enabled,
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/30">
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-reply-edit-title"
        className="flex h-full w-full max-w-lg flex-col border-l border-ed-border bg-ed-surface shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-ed-border px-4 py-3">
          <h2 id="quick-reply-edit-title" className="text-base font-bold text-ed-ink">
            {title}
          </h2>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="关闭编辑"
            className="rounded-md p-2 text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="min-h-0 flex-1 overflow-y-auto p-4">
          {warnings.length > 0 && (
            <div className="mb-4 flex items-start gap-2 rounded-lg border border-ed-warning/40 bg-ed-warning-soft px-3 py-2 text-sm text-ed-warning">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                {warnings.map((w) => (
                  <p key={w.entryId}>
                    与「{w.category}」共享关键词：{w.sharedKeywords.join("、")}
                  </p>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-4">
            <label className="block text-sm">
              <span className="mb-1 block text-xs text-ed-muted">类型</span>
              <select
                value={kind}
                onChange={(event) => setKind(event.target.value)}
                className="h-10 w-full rounded-lg border border-ed-border bg-ed-surface px-3 text-sm text-ed-ink outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
              >
                {KIND_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-sm">
              <span className="mb-1 block text-xs text-ed-muted">分类</span>
              <input
                type="text"
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                required
                placeholder="例如：扬程"
                className="h-10 w-full rounded-lg border border-ed-border bg-ed-surface px-3 text-sm text-ed-ink outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
              />
            </label>

            <label className="block text-sm">
              <span className="mb-1 block text-xs text-ed-muted">
                关键词（用逗号/顿号/空格分隔）
              </span>
              <textarea
                value={keywordsText}
                onChange={(event) => setKeywordsText(event.target.value)}
                required
                placeholder="扬程, 多高, 多远"
                className="min-h-[80px] w-full rounded-lg border border-ed-border bg-ed-surface p-3 text-sm text-ed-ink outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
              />
              {keywordChips.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {keywordChips.map((keyword) => (
                    <span
                      key={keyword}
                      className="inline-flex items-center rounded-full bg-ed-surface-soft px-2 py-0.5 text-xs text-ed-ink-soft"
                    >
                      {keyword}
                    </span>
                  ))}
                </div>
              )}
            </label>

            <label className="block text-sm">
              <span className="mb-1 block text-xs text-ed-muted">回复内容 / 人工动作说明</span>
              <textarea
                value={replyText}
                onChange={(event) => setReplyText(event.target.value)}
                required
                placeholder={kind === "manual_zone" ? "例如：人工精回 + 引导客服一对一" : "输入自动回复话术"}
                className="min-h-[120px] w-full rounded-lg border border-ed-border bg-ed-surface p-3 text-sm text-ed-ink outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm">
                <span className="mb-1 block text-xs text-ed-muted">优先级</span>
                <input
                  type="number"
                  value={priority}
                  onChange={(event) => setPriority(event.target.value)}
                  placeholder="越小越靠前"
                  className="h-10 w-full rounded-lg border border-ed-border bg-ed-surface px-3 text-sm text-ed-ink outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
                />
              </label>

              <label className="flex items-end gap-2 pb-2 text-sm text-ed-ink-soft">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(event) => setEnabled(event.target.checked)}
                  className="h-4 w-4 rounded border-ed-border"
                />
                启用
              </label>
            </div>
          </div>
        </form>

        <div className="border-t border-ed-border p-4">
          <button
            type="submit"
            disabled={saving}
            onClick={handleSubmit}
            className="w-full rounded-lg bg-ed-primary px-4 py-2.5 text-sm font-semibold text-ed-surface shadow-sm transition hover:opacity-90 disabled:cursor-not-allowed disabled:bg-ed-muted"
          >
            {saving ? "保存中" : isNew ? "新增话术" : "保存修改"}
          </button>
        </div>
      </div>
    </div>
  );
}
