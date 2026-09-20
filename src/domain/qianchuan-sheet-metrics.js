const {
  QIANCHUAN_CALCULATED_METRIC_KEYS,
  QIANCHUAN_METRIC_REGISTRY,
} = require("./qianchuan-metric-registry");
const {
  applyContinuationDelta,
  validateContinuationMetrics,
} = require("./continuation-metrics");
const {
  QIANCHUAN_HOURLY_METRIC_SOURCES,
} = require("./qianchuan-hourly-metrics");
const {
  CALCULATION_STATUS,
  calculationState,
  directCalculation,
  ratioCalculation,
} = require("./calculation-semantics");

const {
  metricDefinitionMap: QIANCHUAN_METRIC_DEFINITION_MAP,
} = QIANCHUAN_METRIC_REGISTRY;

// 千川后台中累计型的基础指标，接播时需要扣减前序数据单的最终值
const CUMULATIVE_METRIC_KEYS = new Set([
  "qianchuanGmv",
  "qianchuanSpend",
  "qianchuanTotalDealOrders",
  "qianchuanTotalPaidAmount",
  "qianchuanNetRevenue",
  "qianchuanNetPaidAmount",
  "qianchuanNetDealOrders",
  "qianchuanRefundAmount1h",
  "qianchuanRefundOrders1h",
  "qianchuanLiveRefundAmount",
  "qianchuanViewers",
  "qianchuanExposureCount",
  "qianchuanProductExposure",
  "qianchuanProductClicks",
  "qianchuanNewFans",
  "qianchuanComments",
  "qianchuanShares",
  "qianchuanTips",
  "qianchuanCouponAmount",
  "qianchuanPlatformSubsidy",
  "qianchuanPreSaleEstimate",
]);

// 这些字段完全由基础 OCR 原值和接播扣减结果派生，不能作为人工最终覆盖值保存。
const DERIVED_METRIC_KEYS = new Set(QIANCHUAN_CALCULATED_METRIC_KEYS);

const RAW_METRIC_KEYS = new Set(
  Object.keys(QIANCHUAN_METRIC_DEFINITION_MAP).filter(
    (key) => !DERIVED_METRIC_KEYS.has(key)
  )
);

function numericValue(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  const text = String(value)
    .trim()
    .replace(/[￥¥,，\s]/g, "")
    .replace(/元$/, "")
    .replace(/%$/, "");
  const multiplier = /万$/u.test(text) ? 10_000 : 1;
  const number = Number(text.replace(/万$/u, ""));
  return Number.isFinite(number) ? number * multiplier : null;
}

function parseDurationSeconds(raw) {
  // OCR carries unit text; plugins and subsequent normalization carry numeric seconds.
  const text = String(raw ?? "").replace(/\s+/g, "");
  if (!text) return null;
  if (/^\d+(?:\.\d+)?$/.test(text)) {
    const seconds = Number(text);
    return Number.isFinite(seconds) ? seconds : null;
  }
  const match = text.match(/^(?:(\d+)小时)?(?:(\d+)分(?:钟)?)?(?:(\d+(?:\.\d+)?)秒)?$/);
  if (!match) return null;
  const seconds = Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0);
  return Number.isFinite(seconds) ? seconds : null;
}

function normalizeMetrics(metrics = {}) {
  return Object.fromEntries(
    Object.entries(metrics).map(([key, metric]) => {
      const source =
        metric && typeof metric === "object" && !Array.isArray(metric)
          ? metric
          : { value: metric };
      const definition = QIANCHUAN_METRIC_DEFINITION_MAP[key] || {};

      let value;
      if (definition.kind === "duration") {
        value = parseDurationSeconds(source.value);
      } else {
        value = numericValue(source.value);
      }

      return [
        key,
        {
          ...source,
          label: source.label || definition.label || key,
          kind: source.kind || definition.kind || "counter",
          value,
        },
      ];
    })
  );
}

function metric(key, value) {
  const definition = QIANCHUAN_METRIC_DEFINITION_MAP[key] || {};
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

function valueOf(metrics, key) {
  const v = metrics[key]?.value;
  return Number.isFinite(v) ? v : null;
}

function deriveCalculation(metrics, { durationMinutes = 0 } = {}) {
  const derived = {};
  const calculationStates = {};
  const set = (key, result) => {
    calculationStates[key] = result.state;
    if (result.metric) derived[key] = result.metric;
  };

  // 接播场次先扣减累计基础指标，再统一重算这些派生值；不要沿用 OCR 的累计口径。
  const gmv = valueOf(metrics, "qianchuanGmv");
  const viewers = valueOf(metrics, "qianchuanViewers");
  const exposureCount = valueOf(metrics, "qianchuanExposureCount");
  const spend = valueOf(metrics, "qianchuanSpend");
  const orders = valueOf(metrics, "qianchuanTotalDealOrders");
  const netRevenue = valueOf(metrics, "qianchuanNetRevenue");
  const netOrders = valueOf(metrics, "qianchuanNetDealOrders");
  const refundAmount1h = valueOf(metrics, "qianchuanRefundAmount1h");
  const liveRefundAmount = valueOf(metrics, "qianchuanLiveRefundAmount");
  const productExposure = valueOf(metrics, "qianchuanProductExposure");
  const productClicks = valueOf(metrics, "qianchuanProductClicks");
  const newFans = valueOf(metrics, "qianchuanNewFans");
  const shares = valueOf(metrics, "qianchuanShares");

  set("qianchuanGpm", ratioMetric("qianchuanGpm", gmv, viewers, 1000, ["qianchuanGmv", "qianchuanViewers"]));
  set("qianchuanAverageOrderValue", ratioMetric("qianchuanAverageOrderValue", gmv, orders, 1, ["qianchuanGmv", "qianchuanTotalDealOrders"]));
  set(
    "qianchuanNetAverageOrderValue",
    ratioMetric("qianchuanNetAverageOrderValue", netRevenue, netOrders, 1, ["qianchuanNetRevenue", "qianchuanNetDealOrders"])
  );

  set("qianchuanPaymentRoi", ratioMetric("qianchuanPaymentRoi", gmv, spend, 1, ["qianchuanGmv", "qianchuanSpend"]));
  set(
    "qianchuanCostPerThousandExposure",
    ratioMetric(
      "qianchuanCostPerThousandExposure",
      spend,
      exposureCount,
      1000,
      ["qianchuanSpend", "qianchuanExposureCount"]
    )
  );
  set("qianchuanNetRevenueRoi", ratioMetric("qianchuanNetRevenueRoi", netRevenue, spend, 1, ["qianchuanNetRevenue", "qianchuanSpend"]));
  set("qianchuanTotalOrderCost", ratioMetric("qianchuanTotalOrderCost", spend, orders, 1, ["qianchuanSpend", "qianchuanTotalDealOrders"]));
  set("qianchuanNetOrderCost", ratioMetric("qianchuanNetOrderCost", spend, netOrders, 1, ["qianchuanSpend", "qianchuanNetDealOrders"]));
  set(
    "qianchuanRefundRate1h",
    ratioMetric("qianchuanRefundRate1h", refundAmount1h, gmv, 100, ["qianchuanRefundAmount1h", "qianchuanGmv"])
  );
  set(
    "qianchuanLiveRefundRate",
    ratioMetric("qianchuanLiveRefundRate", liveRefundAmount, gmv, 100, ["qianchuanLiveRefundAmount", "qianchuanGmv"])
  );
  set(
    "qianchuanExposureViewRate",
    ratioMetric("qianchuanExposureViewRate", viewers, exposureCount, 100, ["qianchuanViewers", "qianchuanExposureCount"])
  );
  set(
    "qianchuanViewConversionRate",
    ratioMetric("qianchuanViewConversionRate", orders, viewers, 100, ["qianchuanTotalDealOrders", "qianchuanViewers"])
  );
  set(
    "qianchuanProductClickRate",
    ratioMetric("qianchuanProductClickRate", productClicks, productExposure, 100, ["qianchuanProductClicks", "qianchuanProductExposure"])
  );
  set(
    "qianchuanFanConversionRate",
    ratioMetric("qianchuanFanConversionRate", newFans, viewers, 100, ["qianchuanNewFans", "qianchuanViewers"])
  );
  set("qianchuanShareRate", ratioMetric("qianchuanShareRate", shares, viewers, 100, ["qianchuanShares", "qianchuanViewers"]));
  set(
    "qianchuanNetRevenueSettlementRate",
    ratioMetric("qianchuanNetRevenueSettlementRate", netRevenue, gmv, 100, ["qianchuanNetRevenue", "qianchuanGmv"])
  );
  set(
    "qianchuanNetOrderSettlementRate",
    ratioMetric("qianchuanNetOrderSettlementRate", netOrders, orders, 100, ["qianchuanNetDealOrders", "qianchuanTotalDealOrders"])
  );
  const durationHours = Number(durationMinutes) / 60;
  for (const [key, sourceKey] of Object.entries(QIANCHUAN_HOURLY_METRIC_SOURCES)) {
    const source = valueOf(metrics, sourceKey);
    if (!Number.isFinite(durationHours) || durationHours <= 0) {
      calculationStates[key] = calculationState(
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
    calculationStates[key] = hourly.state;
    if (hourly.value !== null) derived[key] = metric(key, hourly.value);
  }

  return { metrics: derived, calculationStates };
}

function deriveMetrics(metrics, options = {}) {
  return deriveCalculation(metrics, options).metrics;
}

function calculateMetrics(
  rawMetrics,
  predecessorMetrics,
  { isContinuation = false, durationMinutes = 0 } = {}
) {
  if (isContinuation && !predecessorMetrics) {
    return {
      metrics: {},
      warnings: [],
      waitingPredecessor: true,
      calculationStates: {},
    };
  }

  const normalized = normalizeMetrics(rawMetrics);
  const continuation = validateContinuationMetrics(
    normalized,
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
    normalized,
    predecessorMetrics,
    CUMULATIVE_METRIC_KEYS,
    { isContinuation, round: rounded }
  );

  const derived = deriveCalculation(normalized, { durationMinutes });

  return {
    metrics: {
      ...normalized,
      ...derived.metrics,
    },
    warnings,
    waitingPredecessor: false,
    calculationStates: derived.calculationStates,
  };
}

function buildFinalMetrics(calculatedMetrics, { durationMinutes = 0 } = {}) {
  // 最终指标只从扣减后的基础字段派生，人工修正必须在 raw_metrics 阶段完成。
  const base = Object.fromEntries(
    Object.entries(calculatedMetrics || {}).map(([key, item]) => [
      key,
      { ...item },
    ])
  );
  return {
    ...base,
    ...deriveMetrics(base, { durationMinutes }),
  };
}

module.exports = {
  DERIVED_METRIC_KEYS,
  RAW_METRIC_KEYS,
  buildFinalMetrics,
  calculateMetrics,
  CUMULATIVE_METRIC_KEYS,
  deriveCalculation,
  deriveMetrics,
  normalizeMetrics,
  numericValue,
  parseDurationSeconds,
};
