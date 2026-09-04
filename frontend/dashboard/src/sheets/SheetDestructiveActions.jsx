import { MoreHorizontal, RotateCcw, Trash2, XCircle } from "lucide-react";

export function SheetDestructiveActions({
  onMarkNotStarted,
  markNotStartedDisabled = false,
  onReset,
  resetDisabled = false,
  onDeleteActualSegment,
  deleteActualSegmentDisabled = false,
  triggerClassName = "",
  menuItemClassName = "",
}) {
  const hasMarkNotStarted = typeof onMarkNotStarted === "function";
  const hasReset = typeof onReset === "function";
  const hasDeleteActualSegment = typeof onDeleteActualSegment === "function";
  if (!hasMarkNotStarted && !hasReset && !hasDeleteActualSegment) return null;

  return (
    <details className="relative">
      <summary
        title="更多操作"
        aria-label="更多操作"
        className={`flex h-10 w-10 ${triggerClassName} cursor-pointer list-none items-center justify-center rounded-lg border border-ed-border bg-ed-surface text-ed-ink transition-colors hover:bg-ed-surface-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus [&::-webkit-details-marker]:hidden`}
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
      </summary>
      <div role="menu" className="absolute right-0 z-30 mt-2 w-44 rounded-xl border border-ed-border bg-ed-surface p-1.5 shadow-lg shadow-ed-ink/10">
        {hasMarkNotStarted ? (
          <button
            type="button"
            role="menuitem"
            onClick={onMarkNotStarted}
            disabled={markNotStartedDisabled}
            className={`flex w-full ${menuItemClassName} items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-ed-ink hover:bg-ed-surface-soft disabled:cursor-not-allowed disabled:text-ed-muted`}
          >
            <XCircle className="h-4 w-4" aria-hidden="true" />
            标记未开播
          </button>
        ) : null}
        {hasReset ? (
          <button
            type="button"
            role="menuitem"
            onClick={onReset}
            disabled={resetDisabled}
            className={`flex w-full ${menuItemClassName} items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-ed-danger hover:bg-ed-danger-soft disabled:cursor-not-allowed disabled:text-ed-muted`}
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            重置清零
          </button>
        ) : null}
        {hasDeleteActualSegment ? (
          <button
            type="button"
            role="menuitem"
            onClick={onDeleteActualSegment}
            disabled={deleteActualSegmentDisabled}
            className={`flex w-full ${menuItemClassName} items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-ed-danger hover:bg-ed-danger-soft disabled:cursor-not-allowed disabled:text-ed-muted`}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            删除续播数据单
          </button>
        ) : null}
      </div>
    </details>
  );
}
