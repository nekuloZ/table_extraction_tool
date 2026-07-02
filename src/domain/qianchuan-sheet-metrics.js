const {
  QIANCHUAN_METRIC_DEFINITION_MAP,
} = require("./qianchuan-metric-definitions");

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
  if (
    !Number.isFinite(numerator) ||
    !Number.isFinite(denominator) ||
    denominator === 0
  ) {
    return null;
  }
  return metric(key, rounded((numerator / denominator) * multiplier));
}

function valueOf(metrics, key) {
  const v = metrics[key]?.value;
  return Number.isFinite(v) ? v : null;
}

function deriveMetrics(metrics) {
  const derived = {};
  const set = (key, result) => {
    if (result) derived[key] = result;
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
  if (gmv && orders) {
    set("qianchuanAverageOrderValue", ratioMetric("qianchuanAverageOrderValue", gmv, orders));
  }
  if (netRevenue && netOrders) {
    set(
      "qianchuanNetAverageOrderValue",
      ratioMetric("qianchuanNetAverageOrderValue", netRevenue, netOrders)
    );
  }

  set("qianchuanPaymentRoi", ratioMetric("qianchuanPaymentRoi", gmv, spend));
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

  return derived;
}

function calculateMetrics(
  rawMetrics,
  predecessorMetrics,
  { isContinuation = false, forceContinuation = false } = {}
) {
  if (isContinuation && !predecessorMetrics) {
    return {
      metrics: {},
      warnings: [],
      waitingPredecessor: true,
    };
  }

  const warnings = [];
  const normalized = normalizeMetrics(rawMetrics);

  // 自动接播保护：任一累计指标前序值大于当前值时，不按接播扣减（手动强制除外）。
  let valueRegression = false;
  if (isContinuation && !forceContinuation) {
    for (const key of CUMULATIVE_METRIC_KEYS) {
      const current = normalized[key];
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

  for (const [key, current] of Object.entries(normalized)) {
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

  const derived = deriveMetrics(normalized);

  return {
    metrics: {
      ...normalized,
      ...derived,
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
    const definition = QIANCHUAN_METRIC_DEFINITION_MAP[key] || {};
    const normalized =
      definition.kind === "duration"
        ? parseDurationSeconds(value && typeof value === "object" ? value.value : value)
        : numericValue(value && typeof value === "object" ? value.value : value);
    result[key] = {
      ...(result[key] || metric(key, null)),
      value: normalized,
    };
  }
  return result;
}

function buildFinalMetrics(calculatedMetrics, overrides = {}) {
  const corrected = applyManualOverrides(calculatedMetrics, overrides);
  const recalculated = {
    ...corrected,
    ...deriveMetrics(corrected),
  };
  return applyManualOverrides(recalculated, overrides);
}

module.exports = {
  buildFinalMetrics,
  calculateMetrics,
  deriveMetrics,
  normalizeMetrics,
  numericValue,
  parseDurationSeconds,
};
