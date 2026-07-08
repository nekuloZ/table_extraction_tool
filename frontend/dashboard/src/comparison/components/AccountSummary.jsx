function MetricTile({ label, children, className = "" }) {
  return (
    <div
      className={[
        "flex min-h-[64px] flex-col justify-between rounded-lg bg-ed-surface-soft p-2",
        className,
      ].join(" ")}
    >
      <span className="text-[10px] text-ed-muted">{label}</span>
      {children}
    </div>
  );
}

export default function AccountSummary({
  account,
  caption,
  variant = "account",
  primaryLabel,
  primaryValue,
  metrics = [],
}) {
  const isOverall = variant === "overall";

  return (
    <div
      className={[
        "overflow-hidden rounded-xl border border-ed-border bg-ed-surface shadow-sm",
        isOverall ? "p-1.5" : "p-1",
      ].join(" ")}
    >
      <div className="flex items-center justify-between gap-3 px-3 py-2">
        <span
          className={[
            "font-semibold text-ed-ink",
            isOverall ? "text-base" : "text-sm",
          ].join(" ")}
        >
          {account}
        </span>
        {caption ? (
          <span
            className="truncate rounded-full bg-ed-surface-soft px-2 py-0.5 text-xs text-ed-muted"
            title={caption}
          >
            {caption}
          </span>
        ) : null}
      </div>
      <div
        className={[
          "grid gap-1.5 p-1 pt-0",
          isOverall
            ? "lg:grid-cols-[minmax(420px,1.05fr)_minmax(0,1fr)]"
            : "",
        ].join(" ")}
      >
        <div
          className={[
            "flex flex-col justify-between rounded-lg bg-ed-surface-soft p-3",
            isOverall ? "min-h-[118px] md:p-4" : "min-h-[92px]",
          ].join(" ")}
        >
          <span className="text-xs text-ed-muted">{primaryLabel}</span>
          <div
            className={[
              "mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1 font-serif font-semibold leading-none text-ed-ink md:flex-nowrap",
              isOverall ? "text-3xl md:text-4xl" : "text-2xl md:text-3xl",
            ].join(" ")}
          >
            {primaryValue}
          </div>
        </div>

        <div
          className={[
            "grid gap-1.5",
            isOverall ? "grid-cols-2 md:grid-cols-3" : "grid-cols-2 xl:grid-cols-3",
          ].join(" ")}
        >
          {metrics.map((metric, index) => (
            <MetricTile
              key={index}
              label={metric.label}
              className={metric.className || ""}
            >
              <div
                className={[
                  "mt-1 flex flex-wrap items-baseline gap-x-1.5 text-sm font-mono font-medium",
                  metric.tone === "danger" ? "text-red-700" : "text-ed-ink",
                ].join(" ")}
              >
                {metric.value}
              </div>
            </MetricTile>
          ))}
        </div>
      </div>
    </div>
  );
}
