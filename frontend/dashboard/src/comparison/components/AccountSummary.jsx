import {
  SUMMARY_VARIANT_STYLES,
  normalizeSummaryCaption,
  normalizeSummaryMetricKey,
  normalizeSummaryMetrics,
  normalizeSummaryVariant,
} from "./summaryLayout";

function MetricTile({ label, children, className = "" }) {
  return (
    <div
      className={[
        "comparison-summary-metric-tile flex min-h-[64px] flex-col justify-between rounded-lg bg-ed-metric-surface p-2",
        className,
      ].join(" ")}
    >
      <span className="text-[10px] text-ed-muted">{label}</span>
      {children}
    </div>
  );
}

function normalizeSummaryScope(scope) {
  const parts = Array.isArray(scope?.parts) ? scope.parts.filter((part) => part?.label && part?.value) : [];
  return {
    parts,
    ariaLabel: typeof scope?.ariaLabel === "string" ? scope.ariaLabel : undefined,
  };
}

export default function AccountSummary({
  account,
  caption,
  headingId,
  variant = "account",
  primaryLabel,
  primaryValue,
  primaryInMetrics = false,
  metrics = [],
  scope,
}) {
  const normalizedVariant = normalizeSummaryVariant(variant);
  const layout = SUMMARY_VARIANT_STYLES[normalizedVariant];
  const safeMetrics = normalizeSummaryMetrics(metrics);
  const captionInfo = normalizeSummaryCaption(caption);
  const scopeInfo = normalizeSummaryScope(scope);
  const AccountHeading = headingId ? "h3" : "span";

  return (
    <div
      data-variant={normalizedVariant}
      data-primary-layout={primaryInMetrics ? "matrix" : undefined}
      className={[
        "comparison-summary-card overflow-hidden rounded-xl border border-ed-border bg-ed-surface shadow-sm",
        layout.card,
      ].join(" ")}
    >
      <div className="comparison-summary-card-head flex items-center justify-between gap-3 px-3 py-2">
        <AccountHeading
          id={headingId}
          className={[
            "font-semibold text-ed-ink",
            layout.heading,
          ].join(" ")}
        >
          {account}
        </AccountHeading>
        {scopeInfo.parts.length ? (
          <span className="comparison-summary-scope" aria-label={scopeInfo.ariaLabel}>
            {scopeInfo.parts.map((part, index) => (
              <span key={`${part.label}:${index}`} data-tone={part.tone || ""}>
                <b>{part.label}</b>
                <span>{part.value}</span>
              </span>
            ))}
          </span>
        ) : captionInfo.visible ? (
          <span
            className="comparison-summary-caption truncate rounded-full bg-ed-surface-soft px-2 py-0.5 text-xs text-ed-muted"
            title={captionInfo.title}
          >
            {captionInfo.value}
          </span>
        ) : null}
      </div>
      <div
        className={[
          "comparison-summary-card-body grid gap-1.5 p-1 pt-0",
          layout.content,
        ].join(" ")}
      >
        {!primaryInMetrics && (
          <div
            className={[
              "comparison-summary-primary flex flex-col justify-between rounded-lg bg-ed-surface-soft p-3",
              layout.primary,
            ].join(" ")}
          >
            <span className="text-xs text-ed-muted">{primaryLabel}</span>
            <div
              className={[
                "comparison-summary-primary-value mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1 font-display font-semibold leading-none text-ed-ink md:flex-nowrap [&_.text-ed-muted]:font-sans [&_.text-ed-muted]:text-ed-muted",
                layout.value,
              ].join(" ")}
            >
              {primaryValue}
            </div>
          </div>
        )}

        <div
          className={[
            "comparison-summary-metrics grid gap-1.5",
            layout.metrics,
          ].join(" ")}
        >
          {safeMetrics.map((metric, index) => (
            <MetricTile
              key={normalizeSummaryMetricKey(metric, index)}
              label={metric?.label}
              className={metric?.className || ""}
            >
              <div
                className={[
                  "mt-1 flex flex-wrap items-baseline gap-x-1.5 text-sm font-mono font-medium",
                  metric?.tone === "danger" ? "text-ed-danger" : "text-ed-ink",
                ].join(" ")}
              >
                {metric?.value}
              </div>
            </MetricTile>
          ))}
        </div>
      </div>
    </div>
  );
}
