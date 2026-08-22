export function SheetListProgressHeader({
  eyebrow = "按时段排序",
  title,
  total,
  processed,
  summary,
}) {
  const percent = total ? Math.round((processed / total) * 100) : 0;

  return (
    <div className="border-b border-ed-border p-3">
      <div className="mb-2 flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold text-ed-muted">{eyebrow}</p>
          <h2 className="text-lg font-bold text-ed-ink">{title}</h2>
        </div>
        <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-ed-primary/10 text-sm font-semibold tabular-nums text-ed-primary">
          {total}
        </span>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between text-sm">
          <span className="text-ed-muted">当天进度</span>
          <strong className="tabular-nums text-ed-ink">
            {processed} / {total}
          </strong>
        </div>
        <div
          className="h-2 overflow-hidden rounded-full bg-ed-border"
          aria-label={`当天进度 ${processed} / ${total}`}
        >
          <div
            className="h-full bg-ed-primary transition-[width]"
            style={{ width: `${percent}%` }}
          />
        </div>
        <p className="text-xs text-ed-muted">{summary}</p>
      </div>
    </div>
  );
}
