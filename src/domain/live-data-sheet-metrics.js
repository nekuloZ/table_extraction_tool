const { LIVE_METRIC_REGISTRY } = require("./live-metric-registry");
const {
  applyContinuationDelta,
  validateContinuationMetrics,
} = require("./continuation-metrics");
const {
  CALCULATION_STATUS,
  calculationState,
  directCalculation,
  ratioCalculation,
} = require("./calculation-semantics");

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

function ratioMetric(key, numerator, denominator, multiplier = 1, dependencyKeys = []) {
  const result = ratioCalculation({
    numerator,
    denominator,
    multiplier,
    round: rounded,
    dependencyKeys,
  });
  return {
    metric: result.value === null ? null : metric(key, result.value),
    state: result.state,
  };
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

function deriveCalculation(metrics, { durationMinutes = 0 } = {}) {
  const derived = {};
  const calculationStates = {};
  const sourceValue = (key) => numericValue(metrics[key]?.value);
  const derivedValue = (key) => numericValue(derived[key]?.value);
  const value = (key) =>
    key === "netRevenue" ? derivedValue(key) : sourceValue(key);
  const set = (key, result) => {
    calculationStates[key] = result.state;
    if (result.metric) derived[key] = result.metric;
  };

  const liveRevenue = sourceValue("liveRevenue");
  const refundAmount = sourceValue("refundAmount");
  const netRevenue = directCalculation({
    value:
      Number.isFinite(liveRevenue) && Number.isFinite(refundAmount)
        ? rounded(liveRevenue - refundAmount)
        : null,
    dependencyKeys: ["liveRevenue", "refundAmount"],
  });
  set("netRevenue", {
    metric:
      netRevenue.value === null ? null : metric("netRevenue", netRevenue.value),
    state: netRevenue.state,
  });

  set(
      "revenuePerThousandViews",
      ratioMetric(
        "revenuePerThousandViews",
        value("liveRevenue"),
        value("cumulativeViewers"),
        1000,
        ["liveRevenue", "cumulativeViewers"]
      )
  );
  set(
    "gmvAverageOrderValue",
    ratioMetric(
        "gmvAverageOrderValue",
        value("liveRevenue"),
        value("dealPeople"),
        1,
        ["liveRevenue", "dealPeople"]
    )
  );
  set(
    "averageOrderValue",
    ratioMetric(
        "averageOrderValue",
        value("netRevenue"),
        value("dealPeople"),
        1,
        ["netRevenue", "dealPeople"]
    )
  );
  set(
    "returnRate",
    ratioMetric(
        "returnRate",
        value("refundAmount"),
        value("liveRevenue"),
        100,
        ["refundAmount", "liveRevenue"]
    )
  );
  set(
    "viewConversionRate",
    ratioMetric(
        "viewConversionRate",
        value("dealPeople"),
        value("cumulativeViewers"),
        100,
        ["dealPeople", "cumulativeViewers"]
    )
  );
  set(
    "exposureEntryRate",
    ratioMetric(
        "exposureEntryRate",
        value("cumulativeViewers"),
        value("exposureCount"),
        100,
        ["cumulativeViewers", "exposureCount"]
    )
  );
  set(
    "paymentRoi",
    ratioMetric(
        "paymentRoi",
        value("liveRevenue"),
        value("qianchuanSpend"),
        1,
        ["liveRevenue", "qianchuanSpend"]
    )
  );
  set(
    "netRevenueRoi",
    ratioMetric(
        "netRevenueRoi",
        value("netRevenue"),
        value("qianchuanSpend"),
        1,
        ["netRevenue", "qianchuanSpend"]
    )
  );
  set(
    "costPerThousandExposure",
    ratioMetric(
        "costPerThousandExposure",
        value("qianchuanSpend"),
        value("exposureCount"),
        1000,
        ["qianchuanSpend", "exposureCount"]
    )
  );

  const durationHours = Number(durationMinutes) / 60;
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
    const source = value(sourceKey);
    if (!Number.isFinite(durationHours) || durationHours <= 0) {
      calculationStates[targetKey] = calculationState(
        CALCULATION_STATUS.NOT_COMPUTABLE,
        "invalid_duration",
        [sourceKey]
      );
      continue;
    }
    const hourly = directCalculation({
      value: Number.isFinite(source) ? rounded(source / durationHours) : null,
      dependencyKeys: [sourceKey],
    });
    calculationStates[targetKey] = hourly.state;
    if (hourly.value !== null) derived[targetKey] = metric(targetKey, hourly.value);
  }

  return { metrics: derived, calculationStates };
}

function deriveMetrics(metrics, options = {}) {
  return deriveCalculation(metrics, options).metrics;
}

function calculateMetrics(
  currentMetrics,
  predecessorMetrics,
  {
    isContinuation = false,
    durationMinutes = 0,
    manualOverrides = {},
  } = {}
) {
  if (isContinuation && !predecessorMetrics) {
    return {
      metrics: {},
      warnings: [],
      waitingPredecessor: true,
      calculationStates: {},
    };
  }

  const base = applyManualOverrides(currentMetrics, manualOverrides);
  const continuation = validateContinuationMetrics(
    base,
    predecessorMetrics,
    CUMULATIVE_METRIC_KEYS,
    { isContinuation }
  );
  if (!continuation.valid) {
    return {
      metrics: {},
      warnings: continuation.warnings,
      waitingPredecessor: false,
      needsReview: true,
      continuationBlocked: true,
      calculationStates: {},
    };
  }
  const warnings = applyContinuationDelta(
    base,
    predecessorMetrics,
    CUMULATIVE_METRIC_KEYS,
    { isContinuation, round: rounded }
  );

  const derived = deriveCalculation(base, { durationMinutes });
  return {
    metrics: {
      ...base,
      ...derived.metrics,
    },
    warnings,
    waitingPredecessor: false,
    calculationStates: derived.calculationStates,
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
  deriveCalculation,
  deriveMetrics,
  normalizeMetrics,
  numericValue,
};
