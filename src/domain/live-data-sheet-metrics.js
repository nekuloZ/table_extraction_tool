const { LIVE_METRIC_REGISTRY } = require("./live-metric-registry");
const {
  applyContinuationDelta,
} = require("./continuation-metrics");

const { metricDefinitionMap: METRIC_DEFINITION_MAP } = LIVE_METRIC_REGISTRY;

const BASE_METRIC_KEYS = [
  "liveRevenue",
  "dealItems",
  "dealPeople",
  "refundAmount",
  "qianchuanSpend",
  "cumulativeViewers",
  "exposureCount",
  "onlineViewers",
];

const CUMULATIVE_METRIC_KEYS = new Set(
  BASE_METRIC_KEYS.filter((key) => key !== "onlineViewers")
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
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator)) {
    return null;
  }
  // 插件已明确回传 0 时，它是有效业务事实而不是缺失值。没有任何成交时，
  // 以 0 展示该场的客单价/退款率；若分子非零而分母为 0，才保留为不可计算。
  if (denominator === 0) {
    return numerator === 0 ? metric(key, 0) : null;
  }
  return metric(key, rounded((numerator / denominator) * multiplier));
}

function baseMetrics(metrics = {}) {
  return Object.fromEntries(
    BASE_METRIC_KEYS.filter((key) => {
      const value = metrics[key];
      return value !== null && value !== undefined && value !== "";
    }).map((key) => {
      const source = metrics[key];
      return [
        key,
        source && typeof source === "object" && !Array.isArray(source)
          ? { ...source }
          : metric(key, numericValue(source)),
      ];
    })
  );
}

function applyManualOverrides(sourceMetrics, overrides = {}) {
  const result = baseMetrics(sourceMetrics);
  for (const [key, value] of Object.entries(overrides || {})) {
    if (!BASE_METRIC_KEYS.includes(key)) continue;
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

function deriveMetrics(metrics, { durationMinutes = 0 } = {}) {
  const derived = {};
  const sourceValue = (key) => numericValue(metrics[key]?.value);
  const derivedValue = (key) => numericValue(derived[key]?.value);
  const value = (key) =>
    key === "netRevenue" ? derivedValue(key) : sourceValue(key);
  const set = (key, result) => {
    if (result) derived[key] = result;
  };

  const liveRevenue = sourceValue("liveRevenue");
  const refundAmount = sourceValue("refundAmount");
  if (Number.isFinite(liveRevenue) && Number.isFinite(refundAmount)) {
    derived.netRevenue = metric(
      "netRevenue",
      rounded(liveRevenue - refundAmount)
    );
  }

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
  set(
    "costPerThousandExposure",
    ratioMetric(
      "costPerThousandExposure",
      value("qianchuanSpend"),
      value("exposureCount"),
      1000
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
  {
    isContinuation = false,
    durationMinutes = 0,
    forceContinuation = false,
    manualOverrides = {},
  } = {}
) {
  if (isContinuation && !predecessorMetrics) {
    return {
      metrics: {},
      warnings: [],
      waitingPredecessor: true,
    };
  }

  const base = applyManualOverrides(currentMetrics, manualOverrides);
  const warnings = applyContinuationDelta(
    base,
    predecessorMetrics,
    CUMULATIVE_METRIC_KEYS,
    { isContinuation, forceContinuation, round: rounded }
  );

  return {
    metrics: {
      ...base,
      ...deriveMetrics(base, { durationMinutes }),
    },
    warnings,
    waitingPredecessor: false,
  };
}

function buildFinalMetrics(
  calculatedMetrics,
  overrides = {},
  { durationMinutes = 0 } = {}
) {
  // overrides 是 OCR/截图源值修正，不允许在最终层直接覆盖系统计算值。
  const corrected = baseMetrics(calculatedMetrics);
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
