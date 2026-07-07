const { isAdditiveMetric } = require("../../domain/comparison-metric-schema");
const { numericValue } = require("../../domain/live-data-sheet-metrics");
const {
  durationMinutes,
  getField,
  isContinuation,
  normalizeSheetDate,
} = require("./sheet-metric-reader");

const QIANCHUAN_DAILY_ADDITIVE_KEYS = [
  "qianchuanSpend",
  "qianchuanGmv",
  "qianchuanTotalPaidAmount",
  "qianchuanNetRevenue",
  "qianchuanNetPaidAmount",
  "qianchuanTotalDealOrders",
  "qianchuanNetDealOrders",
  "qianchuanRefundAmount1h",
  "qianchuanLiveRefundAmount",
  "qianchuanViewers",
  "qianchuanExposureCount",
  "qianchuanProductExposure",
  "qianchuanProductClicks",
  "qianchuanNewFans",
  "qianchuanShares",
];

const QIANCHUAN_SUMMARY_ADDITIVE_KEYS = [
  "qianchuanSpend",
  "qianchuanGmv",
  "qianchuanTotalPaidAmount",
  "qianchuanNetRevenue",
  "qianchuanNetPaidAmount",
  "qianchuanNetDealOrders",
  "qianchuanRefundAmount1h",
  "qianchuanLiveRefundAmount",
  "qianchuanViewers",
  "qianchuanExposureCount",
  "qianchuanTotalDealOrders",
  "qianchuanProductExposure",
  "qianchuanProductClicks",
  "qianchuanNewFans",
  "qianchuanShares",
];

function metricValue(metrics, key) {
  return numericValue(metrics?.[key]?.value);
}

function firstFinite(...values) {
  for (const value of values) {
    const number = numericValue(value);
    if (Number.isFinite(number)) return number;
  }
  return null;
}

function addFinite(target, key, value) {
  if (!Number.isFinite(value)) return false;
  target[key] = (target[key] || 0) + value;
  return true;
}

function sheetSortKey(sheet) {
  const dateTime = Date.parse(
    `${normalizeSheetDate(getField(sheet, "business_date", "businessDate"))}T00:00:00Z`
  );
  const endMinute = Number(getField(sheet, "end_minute", "endMinute"));
  return (
    (Number.isFinite(dateTime) ? Math.floor(dateTime / 60_000) : 0) +
    (Number.isFinite(endMinute) ? endMinute : 0)
  );
}

function latestSheetMetric(sheets, key) {
  let latestValue = null;
  let latestSortKey = -Infinity;

  for (const sheet of sheets || []) {
    const metrics = sheet.combinedMetrics || {};
    const value = metricValue(metrics, key);
    const sortKey = sheetSortKey(sheet);
    if (Number.isFinite(value) && sortKey >= latestSortKey) {
      latestValue = value;
      latestSortKey = sortKey;
    }
  }

  return latestValue;
}

function toMetricMap(values) {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, { value }])
  );
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

function deriveQianchuanMetrics(base) {
  const derived = {};
  const grossAmount = firstFinite(
    base.qianchuanGmv?.value,
    base.qianchuanTotalPaidAmount?.value
  );
  const spend = metricValue(base, "qianchuanSpend");
  const netRevenue = firstFinite(
    base.qianchuanNetRevenue?.value,
    base.qianchuanNetPaidAmount?.value
  );
  const refundAmount1h = metricValue(base, "qianchuanRefundAmount1h");
  const liveRefundAmount = metricValue(base, "qianchuanLiveRefundAmount");
  const viewers = metricValue(base, "qianchuanViewers");
  const qianchuanExposureCount = metricValue(base, "qianchuanExposureCount");
  const productExposure = metricValue(base, "qianchuanProductExposure");
  const productClicks = metricValue(base, "qianchuanProductClicks");
  const newFans = metricValue(base, "qianchuanNewFans");
  const shares = metricValue(base, "qianchuanShares");
  const netDealOrders = metricValue(base, "qianchuanNetDealOrders");
  const totalDealOrders = metricValue(base, "qianchuanTotalDealOrders");

  if (Number.isFinite(grossAmount) && spend > 0) {
    derived.qianchuanPaymentRoi = { value: grossAmount / spend };
  }
  if (Number.isFinite(netRevenue) && spend > 0) {
    derived.qianchuanNetRevenueRoi = { value: netRevenue / spend };
  }
  if (Number.isFinite(grossAmount) && viewers > 0) {
    derived.qianchuanGpm = { value: (grossAmount / viewers) * 1000 };
  }
  if (Number.isFinite(refundAmount1h) && grossAmount > 0) {
    derived.qianchuanRefundRate1h = { value: (refundAmount1h / grossAmount) * 100 };
  }
  if (Number.isFinite(liveRefundAmount) && grossAmount > 0) {
    derived.qianchuanLiveRefundRate = { value: (liveRefundAmount / grossAmount) * 100 };
  }
  if (Number.isFinite(viewers) && qianchuanExposureCount > 0) {
    derived.qianchuanExposureViewRate = { value: (viewers / qianchuanExposureCount) * 100 };
  }
  if (Number.isFinite(totalDealOrders) && viewers > 0) {
    derived.qianchuanViewConversionRate = { value: (totalDealOrders / viewers) * 100 };
  }
  if (Number.isFinite(productClicks) && productExposure > 0) {
    derived.qianchuanProductClickRate = { value: (productClicks / productExposure) * 100 };
  }
  if (Number.isFinite(newFans) && viewers > 0) {
    derived.qianchuanFanConversionRate = { value: (newFans / viewers) * 100 };
  }
  if (Number.isFinite(shares) && viewers > 0) {
    derived.qianchuanShareRate = { value: (shares / viewers) * 100 };
  }
  if (Number.isFinite(netRevenue) && netDealOrders > 0) {
    derived.qianchuanNetOrderAverageValue = { value: netRevenue / netDealOrders };
  }
  if (Number.isFinite(grossAmount) && totalDealOrders > 0) {
    derived.qianchuanAverageOrderValue = { value: grossAmount / totalDealOrders };
  }
  if (Number.isFinite(netRevenue) && netDealOrders > 0) {
    derived.qianchuanNetAverageOrderValue = { value: netRevenue / netDealOrders };
  }

  return derived;
}

function aggregateQianchuanGroup(sheets) {
  const sums = {};
  let totalDurationMinutes = 0;

  for (const sheet of sheets) {
    totalDurationMinutes += durationMinutes(sheet);
    const metrics = sheet.combinedMetrics || {};

    for (const [key, metric] of Object.entries(metrics)) {
      if (isAdditiveMetric(key)) {
        addFinite(sums, key, numericValue(metric.value));
      }
    }
  }
  const onlineViewers = latestSheetMetric(sheets, "qianchuanOnlineViewers");
  if (Number.isFinite(onlineViewers)) {
    sums.qianchuanOnlineViewers = onlineViewers;
  }

  const base = toMetricMap(sums);
  const derived = deriveQianchuanMetrics(base);

  return {
    metrics: { ...base, ...derived },
    sheets,
    sheetIds: sheets.map((s) => Number(s.id)),
    sheetCount: sheets.length,
    totalDurationMinutes,
    continuationCount: sheets.filter(isContinuation).length,
  };
}

function createDailyBucket() {
  const values = {};
  for (const key of QIANCHUAN_DAILY_ADDITIVE_KEYS) values[key] = 0;
  return {
    values,
    presentKeys: new Set(),
  };
}

function addDailyMetric(bucket, key, value) {
  if (addFinite(bucket.values, key, value)) {
    bucket.presentKeys.add(key);
  }
}

function buildQianchuanDailyTrends(sheets) {
  const dateMap = new Map();

  for (const sheet of sheets) {
    const date = normalizeSheetDate(getField(sheet, "business_date", "businessDate"));
    if (!date) continue;
    const metrics = sheet.combinedMetrics || {};
    if (!dateMap.has(date)) dateMap.set(date, createDailyBucket());
    const bucket = dateMap.get(date);

    for (const key of QIANCHUAN_DAILY_ADDITIVE_KEYS) {
      addDailyMetric(bucket, key, metricValue(metrics, key));
    }
  }

  const sortedDates = Array.from(dateMap.keys()).sort();
  return sortedDates.map((date) => {
    const { values: day, presentKeys } = dateMap.get(date);
    const grossAmount = presentKeys.has("qianchuanGmv")
      ? day.qianchuanGmv
      : presentKeys.has("qianchuanTotalPaidAmount")
        ? day.qianchuanTotalPaidAmount
        : 0;
    const result = { date, gmv: round2(grossAmount) };
    for (const key of QIANCHUAN_DAILY_ADDITIVE_KEYS) {
      result[key] = round2(day[key]);
    }
    result.qianchuanPaymentRoi =
      (presentKeys.has("qianchuanGmv") || presentKeys.has("qianchuanTotalPaidAmount")) &&
      day.qianchuanSpend > 0
        ? round2(grossAmount / day.qianchuanSpend)
        : null;
    result.qianchuanNetRevenueRoi =
      presentKeys.has("qianchuanNetRevenue") && day.qianchuanSpend > 0
        ? round2(day.qianchuanNetRevenue / day.qianchuanSpend)
        : null;
    result.qianchuanGpm =
      (presentKeys.has("qianchuanGmv") || presentKeys.has("qianchuanTotalPaidAmount")) &&
      day.qianchuanViewers > 0
        ? round2((grossAmount / day.qianchuanViewers) * 1000)
        : null;
    result.qianchuanRefundRate1h = grossAmount > 0
      ? Math.round((day.qianchuanRefundAmount1h / grossAmount) * 10000) / 100
      : null;
    result.qianchuanLiveRefundRate = grossAmount > 0
      ? Math.round((day.qianchuanLiveRefundAmount / grossAmount) * 10000) / 100
      : null;
    result.qianchuanExposureViewRate = day.qianchuanExposureCount > 0
      ? Math.round((day.qianchuanViewers / day.qianchuanExposureCount) * 10000) / 100
      : null;
    result.qianchuanViewConversionRate = day.qianchuanViewers > 0
      ? Math.round((day.qianchuanTotalDealOrders / day.qianchuanViewers) * 10000) / 100
      : null;
    result.qianchuanProductClickRate = day.qianchuanProductExposure > 0
      ? Math.round((day.qianchuanProductClicks / day.qianchuanProductExposure) * 10000) / 100
      : null;
    result.qianchuanFanConversionRate = day.qianchuanViewers > 0
      ? Math.round((day.qianchuanNewFans / day.qianchuanViewers) * 10000) / 100
      : null;
    result.qianchuanShareRate = day.qianchuanViewers > 0
      ? Math.round((day.qianchuanShares / day.qianchuanViewers) * 10000) / 100
      : null;
    return result;
  });
}

function groupHasMetric(groups, key) {
  return groups.some((group) =>
    Number.isFinite(numericValue(group.metrics[key]?.value))
  );
}

function latestGroupSheetMetric(groups, key) {
  let latestValue = null;
  let latestSortKey = -Infinity;

  for (const group of groups || []) {
    for (const sheet of group.sheets || []) {
      const value = numericValue(sheet.metrics?.[key]?.value);
      const dateTime = Date.parse(`${sheet.businessDate || ""}T00:00:00Z`);
      const endMinute = Number(sheet.endMinute);
      const sortKey =
        (Number.isFinite(dateTime) ? Math.floor(dateTime / 60_000) : 0) +
        (Number.isFinite(endMinute) ? endMinute : 0);
      if (Number.isFinite(value) && sortKey >= latestSortKey) {
        latestValue = value;
        latestSortKey = sortKey;
      }
    }
  }

  if (latestValue !== null) return latestValue;
  const groupValues = groups
    .map((group) => metricValue(group.metrics, key))
    .filter(Number.isFinite);
  return groupValues.length ? groupValues[groupValues.length - 1] : null;
}

function sumGroupMetric(groups, key) {
  return groups.reduce((sum, group) => {
    const value = numericValue(group.metrics[key]?.value);
    return Number.isFinite(value) ? sum + value : sum;
  }, 0);
}

function buildQianchuanSummary(groups) {
  const summary = {};
  for (const key of QIANCHUAN_SUMMARY_ADDITIVE_KEYS) {
    summary[key] = sumGroupMetric(groups, key);
  }

  const hasGrossAmount =
    groupHasMetric(groups, "qianchuanGmv") ||
    groupHasMetric(groups, "qianchuanTotalPaidAmount");
  const hasQianchuanNetRevenue = groupHasMetric(groups, "qianchuanNetRevenue");
  const hasQianchuanNetPaidAmount = groupHasMetric(groups, "qianchuanNetPaidAmount");

  const grossAmount = groupHasMetric(groups, "qianchuanGmv")
    ? summary.qianchuanGmv
    : summary.qianchuanTotalPaidAmount || 0;
  const spend = summary.qianchuanSpend || 0;
  const netRevenue = hasQianchuanNetRevenue
    ? summary.qianchuanNetRevenue
    : hasQianchuanNetPaidAmount
      ? summary.qianchuanNetPaidAmount
      : 0;
  const refundAmount1h = summary.qianchuanRefundAmount1h || 0;
  const liveRefundAmount = summary.qianchuanLiveRefundAmount || 0;
  const viewers = summary.qianchuanViewers || 0;
  const exposureCount = summary.qianchuanExposureCount || 0;
  const totalDealOrders = summary.qianchuanTotalDealOrders || 0;
  const productExposure = summary.qianchuanProductExposure || 0;
  const productClicks = summary.qianchuanProductClicks || 0;
  const newFans = summary.qianchuanNewFans || 0;
  const shares = summary.qianchuanShares || 0;

  if (hasGrossAmount && spend > 0) {
    summary.qianchuanPaymentRoi = round2(grossAmount / spend);
  }
  if ((hasQianchuanNetRevenue || hasQianchuanNetPaidAmount) && spend > 0) {
    summary.qianchuanNetRevenueRoi = round2(netRevenue / spend);
  }
  if (hasGrossAmount && viewers > 0) {
    summary.qianchuanGpm = round2((grossAmount / viewers) * 1000);
  }
  if (grossAmount > 0) {
    summary.qianchuanRefundRate1h = Math.round((refundAmount1h / grossAmount) * 10000) / 100;
    summary.qianchuanLiveRefundRate = Math.round((liveRefundAmount / grossAmount) * 10000) / 100;
  }
  if (exposureCount > 0) {
    summary.qianchuanExposureViewRate = Math.round((viewers / exposureCount) * 10000) / 100;
  }
  if (viewers > 0) {
    summary.qianchuanViewConversionRate = Math.round((totalDealOrders / viewers) * 10000) / 100;
    summary.qianchuanFanConversionRate = Math.round((newFans / viewers) * 10000) / 100;
    summary.qianchuanShareRate = Math.round((shares / viewers) * 10000) / 100;
  }
  if (productExposure > 0) {
    summary.qianchuanProductClickRate = Math.round((productClicks / productExposure) * 10000) / 100;
  }
  summary.qianchuanOnlineViewers = latestGroupSheetMetric(
    groups,
    "qianchuanOnlineViewers"
  );

  return summary;
}

module.exports = {
  QIANCHUAN_DAILY_ADDITIVE_KEYS,
  QIANCHUAN_SUMMARY_ADDITIVE_KEYS,
  aggregateQianchuanGroup,
  buildQianchuanDailyTrends,
  buildQianchuanSummary,
  deriveQianchuanMetrics,
};
