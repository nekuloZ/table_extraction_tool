const TONE_CLASS = {
  warning: "border-ed-warning/35 bg-ed-warning-soft text-ed-warning",
  info: "border-ed-info/30 bg-ed-info-soft text-ed-info",
  muted: "border-ed-border bg-ed-surface text-ed-ink-soft",
};

export function DataCompletenessIndex({ model, activeFilter = "", onSelect }) {
  const unavailable = model?.state === "unavailable";
  const items = model?.items || [];

  return (
    <section
      aria-label="数据完整性"
      className="mb-3 rounded-lg border border-ed-border bg-ed-surface-soft px-3 py-2.5 md:px-4"
    >
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div className="shrink-0">
          <h2 className="text-sm font-semibold text-ed-ink">数据完整性</h2>
          <p className="text-xs text-ed-muted">
            {unavailable
              ? model?.message
              : model?.message || "按输入、候选与确认状态核对当前范围。"}
          </p>
        </div>
        {unavailable ? null : items.length ? (
          <div className="flex flex-wrap gap-2" role="group" aria-label="完整性筛选">
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                title={item.detail}
                aria-pressed={activeFilter === item.id}
                onClick={() => onSelect?.(item)}
                className={`inline-flex min-h-11 items-center gap-2 rounded-md border px-3 py-2 text-sm font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ed-primary/30 ${
                  activeFilter === item.id
                    ? "border-ed-primary bg-ed-primary text-ed-surface"
                    : TONE_CLASS[item.tone] || TONE_CLASS.muted
                }`}
              >
                <span>{item.label}</span>
                <span className="font-mono text-xs">{item.count}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="text-sm text-ed-success">{model?.message}</p>
        )}
      </div>
    </section>
  );
}
