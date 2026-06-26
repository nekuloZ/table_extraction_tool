import { metricMeta } from "./constants.js";

export function formatMetric(value, kind) {
  if (!Number.isFinite(Number(value))) return "—";
  const number = Number(value);
  if (kind === "currency") {
    return new Intl.NumberFormat("zh-CN", {
      style: "currency",
      currency: "CNY",
      minimumFractionDigits: Number.isInteger(number) ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(number);
  }
  if (kind === "ratio") {
    return `${number.toFixed(2)}%`;
  }
  if (kind === "multiple") {
    return number.toFixed(2);
  }
  return new Intl.NumberFormat("zh-CN", {
    maximumFractionDigits: 0,
  }).format(number);
}

export function formatMetricValue(value, unit) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const meta =
    metricMeta[
      unit === "ratio"
        ? "returnRate"
        : unit === "multiple"
        ? "netRevenueRoi"
        : unit === "currency"
        ? "netRevenue"
        : "dealPeople"
    ];
  return formatMetric(value, meta?.kind || "counter");
}

export function numericValue(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function activeMetrics(sheet) {
  const sources = [
    sheet.final_metrics || sheet.finalMetrics || {},
    sheet.calculated_metrics || sheet.calculatedMetrics || {},
    sheet.normalized_metrics || sheet.normalizedMetrics || {},
    sheet.metrics || {},
  ];
  const result = {};
  for (const key of Object.keys(metricMeta)) {
    for (const source of sources) {
      const value = numericValue(source[key]?.value);
      if (value !== null) {
        result[key] = { value };
        break;
      }
    }
  }
  return result;
}

export function metricValue(metrics, key) {
  return numericValue(metrics?.[key]?.value);
}
