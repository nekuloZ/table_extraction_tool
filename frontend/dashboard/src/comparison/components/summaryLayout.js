export const COMPACT_SUMMARY_STYLE = Object.freeze({
  card: "p-1",
  heading: "text-sm",
  content: "",
  primary: "min-h-[92px]",
  value: "text-2xl md:text-3xl",
  metrics: "grid-cols-2 xl:grid-cols-3",
});

export const SUMMARY_VARIANT_STYLES = Object.freeze({
  overall: Object.freeze({
    card: "p-1.5",
    heading: "text-base",
    content: "lg:grid-cols-[minmax(420px,1.05fr)_minmax(0,1fr)]",
    primary: "min-h-[118px] md:p-4",
    value: "text-3xl md:text-4xl",
    metrics: "grid-cols-2 md:grid-cols-3",
  }),
  segment: COMPACT_SUMMARY_STYLE,
  session: COMPACT_SUMMARY_STYLE,
  device: Object.freeze({
    card: "p-1",
    heading: "text-sm",
    content: "",
    primary: "min-h-[82px]",
    value: "text-xl md:text-2xl",
    metrics: "grid-cols-2 xl:grid-cols-4",
  }),
  account: COMPACT_SUMMARY_STYLE,
});

export function normalizeSummarySegments(value) {
  return Array.isArray(value) ? value : [];
}

export function normalizeSummaryMetrics(value) {
  return Array.isArray(value) ? value : [];
}

export function normalizeSummaryMetricKey(metric, index) {
  const key = metric?.key;
  if (
    (typeof key === "string" || typeof key === "number") &&
    String(key) !== ""
  ) {
    return key;
  }

  const label = metric?.label;
  if (
    (typeof label === "string" || typeof label === "number") &&
    String(label) !== ""
  ) {
    return label;
  }

  return index;
}

export function normalizeSummaryCaption(value) {
  const visible =
    value !== null &&
    value !== undefined &&
    value !== false &&
    value !== "";
  const title =
    typeof value === "string" || typeof value === "number"
      ? String(value)
      : undefined;

  return Object.freeze({ value, title, visible });
}

export function normalizeSummaryVariant(value) {
  if (typeof value !== "string") return "account";
  return Object.hasOwn(SUMMARY_VARIANT_STYLES, value) ? value : "account";
}
