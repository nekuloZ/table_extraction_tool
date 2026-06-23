const {
  METRIC_DEFINITION_MAP,
} = require("./metric-definitions");

const CUMULATIVE_METRIC_KEYS = new Set([
  "liveRevenue",
  "dealItems",
  "dealPeople",
  "refundAmount",
  "qianchuanSpend",
  "cumulativeViewers",
  "exposureCount",
]);

function numericValue(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  const text = String(value)
    .trim()
    .replace(/[￥¥,\s%]/g, "");
  const multiplier = /万$/u.test(text) ? 10_000 : 1;
  const number = Number(text.replace(/万$/u, ""));
  return Number.isFinite(number) ? number * multiplier : null;
}

function normalizeMetrics(metrics = {}) {
  return Object.fromEntries(
    Object.entries(metrics).map(([key, metric]) => {
      const source =
        metric && typeof metric === "object" && !Array.isArray(metric)
          ? metric
          : { value: metric };
      const definition = METRIC_DEFINITION_MAP[key] || {};
      return [
        key,
        {
          ...source,
          label: source.label || definition.label || key,
          kind: source.kind || definition.kind || "counter",
          value: numericValue(source.value),
        },
      ];
    })
  );
}

function calculateMetrics(
  currentMetrics,
  predecessorMetrics,
  { isContinuation = false } = {}
) {
  if (isContinuation && !predecessorMetrics) {
    return {
      metrics: {},
      warnings: [],
      waitingPredecessor: true,
    };
  }

  const warnings = [];
  const metrics = Object.fromEntries(
    Object.entries(currentMetrics || {}).map(([key, metric]) => {
      if (!isContinuation || !CUMULATIVE_METRIC_KEYS.has(key)) {
        return [key, { ...metric }];
      }
      const predecessor = predecessorMetrics?.[key];
      if (
        metric?.value === null ||
        metric?.value === undefined ||
        predecessor?.value === null ||
        predecessor?.value === undefined
      ) {
        return [key, { ...metric }];
      }
      const value = metric.value - predecessor.value;
      if (value < 0) {
        warnings.push({
          code: "negative_continuation_delta",
          metricKey: key,
          message: `${metric.label || key}接播扣减后为负数，请人工确认`,
        });
      }
      return [key, { ...metric, value }];
    })
  );

  return {
    metrics,
    warnings,
    waitingPredecessor: false,
  };
}

function applyManualOverrides(calculatedMetrics, overrides = {}) {
  const result = Object.fromEntries(
    Object.entries(calculatedMetrics || {}).map(([key, metric]) => [
      key,
      { ...metric },
    ])
  );
  for (const [key, value] of Object.entries(overrides || {})) {
    const normalized = numericValue(
      value && typeof value === "object" ? value.value : value
    );
    result[key] = {
      ...(result[key] || {
        label: METRIC_DEFINITION_MAP[key]?.label || key,
        kind: METRIC_DEFINITION_MAP[key]?.kind || "counter",
      }),
      value: normalized,
    };
  }
  return result;
}

module.exports = {
  CUMULATIVE_METRIC_KEYS,
  applyManualOverrides,
  calculateMetrics,
  normalizeMetrics,
  numericValue,
};
