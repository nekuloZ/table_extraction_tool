import { ChevronDown, ChevronUp } from "lucide-react";

export function SheetNavigationControls({
  index = -1,
  total = 0,
  canGoPrevious = false,
  canGoNext = false,
  goPrevious,
  goNext,
}) {
  if (!total || index < 0) return null;

  return (
    <div
      className="flex items-center gap-1 rounded-md border border-ed-border bg-ed-surface p-1"
      aria-label="数据单快捷切换"
    >
      <span className="px-1.5 text-xs tabular-nums text-ed-muted">
        {index + 1} / {total}
      </span>
      <button
        type="button"
        onClick={goPrevious}
        disabled={!canGoPrevious}
        title="上一条（Alt + ↑）"
        aria-label="上一条"
        aria-keyshortcuts="Alt+ArrowUp"
        className="inline-flex h-8 items-center justify-center gap-1 rounded px-2 text-xs font-medium text-ed-ink hover:bg-ed-surface-soft disabled:cursor-not-allowed disabled:text-ed-muted disabled:hover:bg-transparent focus:outline-none focus:ring-2 focus:ring-ed-primary/30"
      >
        <ChevronUp className="h-4 w-4" />
        上一条
      </button>
      <button
        type="button"
        onClick={goNext}
        disabled={!canGoNext}
        title="下一条（Alt + ↓）"
        aria-label="下一条"
        aria-keyshortcuts="Alt+ArrowDown"
        className="inline-flex h-8 items-center justify-center gap-1 rounded px-2 text-xs font-medium text-ed-ink hover:bg-ed-surface-soft disabled:cursor-not-allowed disabled:text-ed-muted disabled:hover:bg-transparent focus:outline-none focus:ring-2 focus:ring-ed-primary/30"
      >
        <ChevronDown className="h-4 w-4" />
        下一条
      </button>
    </div>
  );
}
