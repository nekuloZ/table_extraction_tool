const {
  METRIC_DEFINITION_MAP,
} = require("./metric-definitions");

const BASE_METRIC_KEYS = [
  "liveRevenue",
  "dealItems",
  "dealPeople",
  "refundAmount",
  "qianchuanSpend",
  "cumulativeViewers",
  "exposureCount",
  "netRevenue",
];

const CUMULATIVE_METRIC_KEYS = new Set(
  BASE_METRIC_KEYS.filter((key) => key !== "netRevenue")
);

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

function metric(key, value) {
  const definition = METRIC_DEFINITION_MAP[key] || {};
  return {
    label: definition.label || key,
    kind: definition.kind || "counter",
    value,
  };
}

function rounded(value) {
  return Math.round((value + Number.EPSILON) * 10_000) / 10_000;
}

function ratioMetric(key, numerator, denominator, multiplier = 1) {
  if (
    !Number.isFinite(numerator) ||
    !Number.isFinite(denominator) ||
    denominator === 0
  ) {
    return null;
  }
  return metric(key, rounded((numerator / denominator) * multiplier));
}

function baseMetrics(metrics = {}) {
  return Object.fromEntries(
    BASE_METRIC_KEYS.filter((key) => metrics[key]).map((key) => [
      key,
      { ...metrics[key] },
    ])
  );
}

function deriveMetrics(metrics, { durationMinutes = 0 } = {}) {
  const value = (key) => numericValue(metrics[key]?.value);
  const derived = {};
  const set = (key, result) => {
    if (result) derived[key] = result;
  };

  set(
    "revenuePerThousandViews",
    ratioMetric(
      "revenuePerThousandViews",
      value("liveRevenue"),
      value("cumulativeViewers"),
      1000
    )
  );
  set(
    "gmvAverageOrderValue",
    ratioMetric(
      "gmvAverageOrderValue",
      value("liveRevenue"),
      value("dealPeople")
    )
  );
  set(
    "averageOrderValue",
    ratioMetric(
      "averageOrderValue",
      value("netRevenue"),
      value("dealPeople")
    )
  );
  set(
    "returnRate",
    ratioMetric(
      "returnRate",
      value("refundAmount"),
      value("liveRevenue"),
      100
    )
  );
  set(
    "viewConversionRate",
    ratioMetric(
      "viewConversionRate",
      value("dealPeople"),
      value("cumulativeViewers"),
      100
    )
  );
  set(
    "exposureEntryRate",
    ratioMetric(
      "exposureEntryRate",
      value("cumulativeViewers"),
      value("exposureCount"),
      100
    )
  );
  set(
    "paymentRoi",
    ratioMetric(
      "paymentRoi",
      value("liveRevenue"),
      value("qianchuanSpend")
    )
  );
  set(
    "netRevenueRoi",
    ratioMetric(
      "netRevenueRoi",
      value("netRevenue"),
      value("qianchuanSpend")
    )
  );

  const durationHours = Number(durationMinutes) / 60;
  if (Number.isFinite(durationHours) && durationHours > 0) {
    const hourlySources = {
      hourlyExposure: "exposureCount",
      hourlyViewers: "cumulativeViewers",
      hourlyOrders: "dealItems",
      hourlyOrderPeople: "dealPeople",
      hourlyGmv: "liveRevenue",
      hourlyNetRevenue: "netRevenue",
      hourlySpend: "qianchuanSpend",
    };
    for (const [targetKey, sourceKey] of Object.entries(hourlySources)) {
      const sourceValue = value(sourceKey);
      if (Number.isFinite(sourceValue)) {
        derived[targetKey] = metric(
          targetKey,
          rounded(sourceValue / durationHours)
        );
      }
    }
  }

  return derived;
}

function calculateMetrics(
  currentMetrics,
  predecessorMetrics,
  { isContinuation = false, durationMinutes = 0, forceContinuation = false } = {}
) {
  if (isContinuation && !predecessorMetrics) {
    return {
      metrics: {},
      warnings: [],
      waitingPredecessor: true,
    };
  }

  const warnings = [];
  const base = baseMetrics(currentMetrics);

  // 自动接播保护：如果任一累计指标前序值大于当前值，说明数据不连续，
  // 不按接播扣减（手动强制接播除外）。
  let valueRegression = false;
  if (isContinuation && !forceContinuation) {
    for (const key of CUMULATIVE_METRIC_KEYS) {
      const current = base[key];
      const predecessor = predecessorMetrics?.[key];
      if (
        current?.value === null ||
        current?.value === undefined ||
        predecessor?.value === null ||
        predecessor?.value === undefined
      ) {
        continue;
      }
      if (predecessor.value > current.value) {
        valueRegression = true;
        break;
      }
    }
  }

  const shouldSubtract = isContinuation && !valueRegression;

  for (const [key, current] of Object.entries(base)) {
    if (!shouldSubtract || !CUMULATIVE_METRIC_KEYS.has(key)) continue;
    const predecessor = predecessorMetrics?.[key];
    if (
      current?.value === null ||
      current?.value === undefined ||
      predecessor?.value === null ||
      predecessor?.value === undefined
    ) {
      continue;
    }
    current.value = rounded(current.value - predecessor.value);
    if (current.value < 0) {
      warnings.push({
        code: "negative_continuation_delta",
        metricKey: key,
        message: `${current.label || key}接播扣减后为负数，请人工确认`,
      });
    }
  }

  return {
    metrics: {
      ...base,
      ...deriveMetrics(base, { durationMinutes }),
    },
    warnings,
    waitingPredecessor: false,
  };
}

function applyManualOverrides(calculatedMetrics, overrides = {}) {
  const result = Object.fromEntries(
    Object.entries(calculatedMetrics || {}).map(([key, item]) => [
      key,
      { ...item },
    ])
  );
  for (const [key, value] of Object.entries(overrides || {})) {
    const normalized = numericValue(
      value && typeof value === "object" ? value.value : value
    );
    result[key] = {
      ...(result[key] || metric(key, null)),
      value: normalized,
    };
  }
  return result;
}

function buildFinalMetrics(
  calculatedMetrics,
  overrides = {},
  { durationMinutes = 0 } = {}
) {
  const corrected = baseMetrics(
    applyManualOverrides(calculatedMetrics, overrides)
  );
  return {
    ...corrected,
    ...deriveMetrics(corrected, { durationMinutes }),
  };
}

module.exports = {
  BASE_METRIC_KEYS,
  CUMULATIVE_METRIC_KEYS,
  applyManualOverrides,
  buildFinalMetrics,
  calculateMetrics,
  deriveMetrics,
  normalizeMetrics,
  numericValue,
};
