import { metricMeta } from "./constants.js";

export function formatMetric(value, kind) {
  if (value === null || value === undefined || value === "" || !Number.isFinite(Number(value))) {
    return "—";
  }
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
        ? "paymentRoi"
        : unit === "currency"
        ? "liveRevenue"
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
  const keys = new Set(Object.keys(metricMeta));
  for (const source of sources) {
    for (const key of Object.keys(source)) keys.add(key);
  }
  const result = {};
  for (const key of keys) {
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

function quantile(sorted, q) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

export function distribution(values) {
  const nums = values
    .map((v) => numericValue(v))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  if (!nums.length) return null;
  const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
  const variance = nums.reduce((a, b) => a + (b - mean) ** 2, 0) / nums.length;
  return {
    count: nums.length,
    min: nums[0],
    max: nums[nums.length - 1],
    mean,
    std: Math.sqrt(variance),
    p50: quantile(nums, 0.5),
    p90: quantile(nums, 0.9),
  };
}

export function distributionForGroup(group, metricKey) {
  const values = (group.sheets || [])
    .map((s) => metricValue(s.metrics, metricKey))
    .filter(Number.isFinite);
  return distribution(values);
}
