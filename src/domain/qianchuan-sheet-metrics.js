const {
  QIANCHUAN_CALCULATED_METRIC_KEYS,
  QIANCHUAN_METRIC_REGISTRY,
} = require("./qianchuan-metric-registry");
const {
  applyContinuationDelta,
} = require("./continuation-metrics");
const {
  deriveQianchuanHourlyValues,
} = require("./qianchuan-hourly-metrics");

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
  const text = String(raw || "").trim();
  if (!text) return null;

  // 37秒, 2分30秒, 1小时20分30秒
  const secondMatch = text.match(/(\d+(?:\.\d+)?)\s*秒/);
  const minuteMatch = text.match(/(\d+)\s*分/);
  const hourMatch = text.match(/(\d+)\s*小时/);

  let seconds = 0;
  if (hourMatch) seconds += Number(hourMatch[1]) * 3600;
  if (minuteMatch) seconds += Number(minuteMatch[1]) * 60;
  if (secondMatch) seconds += Number(secondMatch[1]);

  return seconds > 0 ? seconds : null;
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

function ratioMetric(key, numerator, denominator, multiplier = 1) {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator)) {
    return null;
  }
  // 0 是插件已确认的事实值。没有成交时 0/0 按零业务结果展示；
  // 只有分子非零、分母为零才是不成立的公式，不能伪造数值。
  if (denominator === 0) {
    return numerator === 0 ? metric(key, 0) : null;
  }
  return metric(key, rounded((numerator / denominator) * multiplier));
}

function valueOf(metrics, key) {
  const v = metrics[key]?.value;
  return Number.isFinite(v) ? v : null;
}

function deriveMetrics(metrics, { durationMinutes = 0 } = {}) {
  const derived = {};
  const set = (key, result) => {
    if (result !== null) derived[key] = result;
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

  set("qianchuanGpm", ratioMetric("qianchuanGpm", gmv, viewers, 1000));
  set("qianchuanAverageOrderValue", ratioMetric("qianchuanAverageOrderValue", gmv, orders));
  set(
    "qianchuanNetAverageOrderValue",
    ratioMetric("qianchuanNetAverageOrderValue", netRevenue, netOrders)
  );

  set("qianchuanPaymentRoi", ratioMetric("qianchuanPaymentRoi", gmv, spend));
  set(
    "qianchuanCostPerThousandExposure",
    ratioMetric(
      "qianchuanCostPerThousandExposure",
      spend,
      exposureCount,
      1000
    )
  );
  set("qianchuanNetRevenueRoi", ratioMetric("qianchuanNetRevenueRoi", netRevenue, spend));
  set("qianchuanTotalOrderCost", ratioMetric("qianchuanTotalOrderCost", spend, orders));
  set("qianchuanNetOrderCost", ratioMetric("qianchuanNetOrderCost", spend, netOrders));
  set(
    "qianchuanRefundRate1h",
    ratioMetric("qianchuanRefundRate1h", refundAmount1h, gmv, 100)
  );
  set(
    "qianchuanLiveRefundRate",
    ratioMetric("qianchuanLiveRefundRate", liveRefundAmount, gmv, 100)
  );
  set(
    "qianchuanExposureViewRate",
    ratioMetric("qianchuanExposureViewRate", viewers, exposureCount, 100)
  );
  set(
    "qianchuanViewConversionRate",
    ratioMetric("qianchuanViewConversionRate", orders, viewers, 100)
  );
  set(
    "qianchuanProductClickRate",
    ratioMetric("qianchuanProductClickRate", productClicks, productExposure, 100)
  );
  set(
    "qianchuanFanConversionRate",
    ratioMetric("qianchuanFanConversionRate", newFans, viewers, 100)
  );
  set("qianchuanShareRate", ratioMetric("qianchuanShareRate", shares, viewers, 100));
  set(
    "qianchuanNetRevenueSettlementRate",
    ratioMetric("qianchuanNetRevenueSettlementRate", netRevenue, gmv, 100)
  );
  set(
    "qianchuanNetOrderSettlementRate",
    ratioMetric("qianchuanNetOrderSettlementRate", netOrders, orders, 100)
  );
  for (const [key, value] of Object.entries(
    deriveQianchuanHourlyValues(metrics, durationMinutes)
  )) {
    set(key, metric(key, value));
  }

  return derived;
}

function calculateMetrics(
  rawMetrics,
  predecessorMetrics,
  { isContinuation = false, forceContinuation = false, durationMinutes = 0 } = {}
) {
  if (isContinuation && !predecessorMetrics) {
    return {
      metrics: {},
      warnings: [],
      waitingPredecessor: true,
    };
  }

  const normalized = normalizeMetrics(rawMetrics);
  const warnings = applyContinuationDelta(
    normalized,
    predecessorMetrics,
    CUMULATIVE_METRIC_KEYS,
    { isContinuation, forceContinuation, round: rounded }
  );

  const derived = deriveMetrics(normalized, { durationMinutes });

  return {
    metrics: {
      ...normalized,
      ...derived,
    },
    warnings,
    waitingPredecessor: false,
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
  deriveMetrics,
  normalizeMetrics,
  numericValue,
  parseDurationSeconds,
};
