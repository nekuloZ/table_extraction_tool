const { LIVE_METRIC_REGISTRY } = require("../live-metric-registry");
const {
  QIANCHUAN_METRIC_DEFINITION_MAP,
} = require("../qianchuan-metric-definitions");
const { numericValue } = require("../live-data-sheet-metrics");

const COMPARISON_SOURCES = Object.freeze(["live", "qianchuan"]);

// 直播对比只消费直播数据单自己的基础值。千川消耗和 ROI 属于千川来源，
// 即使历史 live_data_sheets 中仍存有同名字段，也不能进入直播对比。
const LIVE_ADDITIVE_KEYS = Object.freeze([
  "liveRevenue",
  "dealItems",
  "dealPeople",
  "refundAmount",
  "cumulativeViewers",
  "exposureCount",
]);
const LIVE_LATEST_KEYS = Object.freeze(["onlineViewers"]);
const LIVE_SOURCE_EXCLUDED_KEYS = new Set([
  "qianchuanSpend",
  "paymentRoi",
  "netRevenueRoi",
  "costPerThousandExposure",
  "hourlySpend",
]);

const QIANCHUAN_ADDITIVE_KEYS = Object.freeze([
  "qianchuanSpend",
  "qianchuanGmv",
  "qianchuanTotalPaidAmount",
  "qianchuanNetRevenue",
  "qianchuanNetPaidAmount",
  "qianchuanTotalDealOrders",
  "qianchuanNetDealOrders",
  "qianchuanRefundAmount1h",
  "qianchuanRefundOrders1h",
  "qianchuanLiveRefundAmount",
  "qianchuanExposureCount",
  "qianchuanViewers",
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
const QIANCHUAN_LATEST_KEYS = Object.freeze(["qianchuanOnlineViewers"]);

function assertSource(source) {
  if (!COMPARISON_SOURCES.includes(source)) {
    throw new Error(`未知对比数据来源: ${source}`);
  }
}

function getField(sheet, snake, camel = snake) {
  return sheet?.[snake] ?? sheet?.[camel];
}

function finalMetricsOf(sheet) {
  const metrics = getField(sheet, "final_metrics", "finalMetrics");
  return metrics && typeof metrics === "object" ? metrics : {};
}

function metricDefinition(source, key) {
  if (source === "live") {
    return LIVE_METRIC_REGISTRY.metricDefinitionMap[key] || null;
  }
  return QIANCHUAN_METRIC_DEFINITION_MAP[key] || null;
}

function metric(key, value, source) {
  const definition = metricDefinition(source, key) || {};
  return {
    label: definition.label || key,
    kind: definition.kind || "counter",
    value,
  };
}

function rounded(value) {
  return Math.round((value + Number.EPSILON) * 10_000) / 10_000;
}

function ratio(numerator, denominator, multiplier = 1) {
  if (
    !Number.isFinite(numerator) ||
    !Number.isFinite(denominator) ||
    denominator === 0
  ) {
    return null;
  }
  return rounded((numerator / denominator) * multiplier);
}

function absoluteEndKey(sheet) {
  const date = String(getField(sheet, "business_date", "businessDate") || "").slice(0, 10);
  const startOfDay = Date.parse(`${date}T00:00:00Z`);
  const endMinute = Number(getField(sheet, "end_minute", "endMinute"));
  if (!Number.isFinite(startOfDay) || !Number.isFinite(endMinute)) return -Infinity;
  return startOfDay + endMinute * 60_000;
}

function sourceMetricKeys(source) {
  assertSource(source);
  if (source === "live") {
    return Object.keys(LIVE_METRIC_REGISTRY.metricDefinitionMap).filter(
      (key) => !LIVE_SOURCE_EXCLUDED_KEYS.has(key)
    );
  }
  return Object.keys(QIANCHUAN_METRIC_DEFINITION_MAP);
}

function readFinalSourceMetrics(source, sheet) {
  assertSource(source);
  const finalMetrics = finalMetricsOf(sheet);
  const result = {};

  for (const key of sourceMetricKeys(source)) {
    const value = numericValue(finalMetrics[key]?.value ?? finalMetrics[key]);
    if (Number.isFinite(value)) result[key] = metric(key, value, source);
  }
  return result;
}

function addMetrics(source, sheets, keys) {
  const totals = {};
  const present = new Set();

  for (const sheet of sheets) {
    const values = readFinalSourceMetrics(source, sheet);
    for (const key of keys) {
      const value = numericValue(values[key]?.value);
      if (!Number.isFinite(value)) continue;
      totals[key] = (totals[key] || 0) + value;
      present.add(key);
    }
  }

  return Object.fromEntries(
    [...present].map((key) => [key, metric(key, rounded(totals[key]), source)])
  );
}

function latestMetrics(source, sheets, keys) {
  const latest = {};
  const latestKeys = {};

  for (const sheet of sheets) {
    const values = readFinalSourceMetrics(source, sheet);
    const sortKey = absoluteEndKey(sheet);
    for (const key of keys) {
      const value = numericValue(values[key]?.value);
      if (!Number.isFinite(value) || sortKey < (latestKeys[key] ?? -Infinity)) {
        continue;
      }
      latestKeys[key] = sortKey;
      latest[key] = metric(key, value, source);
    }
  }

  return latest;
}

function deriveLiveMetrics(base, durationMinutes) {
  const value = (key) => numericValue(base[key]?.value);
  const liveRevenue = value("liveRevenue");
  const refundAmount = value("refundAmount");
  const netRevenue =
    Number.isFinite(liveRevenue) && Number.isFinite(refundAmount)
      ? rounded(liveRevenue - refundAmount)
      : null;
  const derived = {};
  const set = (key, result) => {
    if (Number.isFinite(result)) derived[key] = metric(key, result, "live");
  };

  set("netRevenue", netRevenue);
  set("revenuePerThousandViews", ratio(liveRevenue, value("cumulativeViewers"), 1000));
  set("gmvAverageOrderValue", ratio(liveRevenue, value("dealPeople")));
  set("averageOrderValue", ratio(netRevenue, value("dealPeople")));
  set("returnRate", ratio(refundAmount, liveRevenue, 100));
  set("viewConversionRate", ratio(value("dealPeople"), value("cumulativeViewers"), 100));
  set("exposureEntryRate", ratio(value("cumulativeViewers"), value("exposureCount"), 100));

  const hours = Number(durationMinutes) / 60;
  if (Number.isFinite(hours) && hours > 0) {
    for (const [key, baseKey] of Object.entries({
      hourlyExposure: "exposureCount",
      hourlyViewers: "cumulativeViewers",
      hourlyOrders: "dealItems",
      hourlyOrderPeople: "dealPeople",
      hourlyGmv: "liveRevenue",
      hourlyNetRevenue: "netRevenue",
    })) {
      const baseValue = baseKey === "netRevenue" ? netRevenue : value(baseKey);
      if (Number.isFinite(baseValue)) set(key, rounded(baseValue / hours));
    }
  }

  return derived;
}

function deriveQianchuanMetrics(base, durationMinutes = 0) {
  const value = (key) => numericValue(base[key]?.value);
  const gmv = value("qianchuanGmv");
  const spend = value("qianchuanSpend");
  const netRevenue = value("qianchuanNetRevenue");
  const viewers = value("qianchuanViewers");
  const exposure = value("qianchuanExposureCount");
  const totalOrders = value("qianchuanTotalDealOrders");
  const netOrders = value("qianchuanNetDealOrders");
  const derived = {};
  const set = (key, result) => {
    if (Number.isFinite(result)) derived[key] = metric(key, result, "qianchuan");
  };

  set("qianchuanPaymentRoi", ratio(gmv, spend));
  set("qianchuanNetRevenueRoi", ratio(netRevenue, spend));
  set("qianchuanGpm", ratio(gmv, viewers, 1000));
  set("qianchuanCostPerThousandExposure", ratio(spend, exposure, 1000));
  set("qianchuanRefundRate1h", ratio(value("qianchuanRefundAmount1h"), gmv, 100));
  set("qianchuanLiveRefundRate", ratio(value("qianchuanLiveRefundAmount"), gmv, 100));
  set("qianchuanExposureViewRate", ratio(viewers, exposure, 100));
  set("qianchuanViewConversionRate", ratio(totalOrders, viewers, 100));
  set("qianchuanProductClickRate", ratio(value("qianchuanProductClicks"), value("qianchuanProductExposure"), 100));
  set("qianchuanFanConversionRate", ratio(value("qianchuanNewFans"), viewers, 100));
  set("qianchuanShareRate", ratio(value("qianchuanShares"), viewers, 100));
  set("qianchuanAverageOrderValue", ratio(gmv, totalOrders));
  set("qianchuanNetAverageOrderValue", ratio(netRevenue, netOrders));
  set("qianchuanTotalOrderCost", ratio(spend, totalOrders));
  set("qianchuanNetOrderCost", ratio(spend, netOrders));

  const hours = Number(durationMinutes) / 60;
  if (Number.isFinite(hours) && hours > 0) {
    for (const [key, baseKey] of Object.entries({
      qianchuanHourlyGmv: "qianchuanGmv",
      qianchuanHourlyNetRevenue: "qianchuanNetRevenue",
      qianchuanHourlySpend: "qianchuanSpend",
      qianchuanHourlyExposure: "qianchuanExposureCount",
      qianchuanHourlyViewers: "qianchuanViewers",
      qianchuanHourlyOrders: "qianchuanTotalDealOrders",
      qianchuanHourlyNetOrders: "qianchuanNetDealOrders",
    })) {
      const baseValue = value(baseKey);
      if (Number.isFinite(baseValue)) set(key, rounded(baseValue / hours));
    }
  }
  return derived;
}

function durationMinutes(sheet) {
  const start = Number(getField(sheet, "start_minute", "startMinute"));
  const end = Number(getField(sheet, "end_minute", "endMinute"));
  return Number.isFinite(start) && Number.isFinite(end) && end > start
    ? end - start
    : 0;
}

function aggregateSourceMetrics(source, sheets = []) {
  assertSource(source);
  const includedSheets = sheets.filter((sheet) => String(sheet?.status || "") === "completed");
  const duration = includedSheets.reduce(
    (total, sheet) => total + durationMinutes(sheet),
    0
  );
  const additiveKeys =
    source === "live" ? LIVE_ADDITIVE_KEYS : QIANCHUAN_ADDITIVE_KEYS;
  const latestKeys =
    source === "live" ? LIVE_LATEST_KEYS : QIANCHUAN_LATEST_KEYS;
  const base = {
    ...addMetrics(source, includedSheets, additiveKeys),
    ...latestMetrics(source, includedSheets, latestKeys),
  };
  const derived =
    source === "live"
      ? deriveLiveMetrics(base, duration)
      : deriveQianchuanMetrics(base, duration);

  return {
    source,
    durationMinutes: duration,
    metrics: { ...base, ...derived },
  };
}

module.exports = {
  COMPARISON_SOURCES,
  LIVE_ADDITIVE_KEYS,
  LIVE_LATEST_KEYS,
  QIANCHUAN_ADDITIVE_KEYS,
  QIANCHUAN_LATEST_KEYS,
  aggregateSourceMetrics,
  assertSource,
  deriveLiveMetrics,
  deriveQianchuanMetrics,
  readFinalSourceMetrics,
  sourceMetricKeys,
};
