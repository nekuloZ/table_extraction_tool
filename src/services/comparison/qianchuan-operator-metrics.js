const { isAdditiveMetric } = require("../../domain/comparison-metric-schema");
const { numericValue } = require("../../domain/live-data-sheet-metrics");
const {
  durationMinutes,
  getField,
  isContinuation,
  normalizeSheetDate,
} = require("./sheet-metric-reader");

const QIANCHUAN_DAILY_ADDITIVE_KEYS = [
  "liveRevenue",
  "dealPeople",
  "qianchuanSpend",
  "netRevenue",
  "qianchuanNetRevenue",
  "qianchuanRefundAmount1h",
  "qianchuanLiveRefundAmount",
  "qianchuanViewers",
  "qianchuanExposureCount",
  "qianchuanGmv",
  "qianchuanProductExposure",
  "qianchuanProductClicks",
  "qianchuanNewFans",
  "qianchuanShares",
];

const QIANCHUAN_SUMMARY_ADDITIVE_KEYS = [
  "liveRevenue",
  "dealPeople",
  "dealItems",
  "refundAmount",
  "cumulativeViewers",
  "exposureCount",
  "qianchuanSpend",
  "netRevenue",
  "qianchuanNetRevenue",
  "qianchuanNetDealOrders",
  "qianchuanRefundAmount1h",
  "qianchuanLiveRefundAmount",
  "qianchuanViewers",
  "qianchuanExposureCount",
  "qianchuanGmv",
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
  const liveGmv = metricValue(base, "liveRevenue");
  const spend = metricValue(base, "qianchuanSpend");
  const netRevenue = firstFinite(
    base.qianchuanNetRevenue?.value,
    base.netRevenue?.value
  );
  const refundAmount1h = metricValue(base, "qianchuanRefundAmount1h");
  const liveRefundAmount = metricValue(base, "qianchuanLiveRefundAmount");
  const viewers = metricValue(base, "qianchuanViewers");
  const qianchuanExposureCount = metricValue(base, "qianchuanExposureCount");
  const exposureCount = metricValue(base, "exposureCount");
  const dealPeople = metricValue(base, "dealPeople");
  const cumulativeViewers = metricValue(base, "cumulativeViewers");
  const productExposure = metricValue(base, "qianchuanProductExposure");
  const productClicks = metricValue(base, "qianchuanProductClicks");
  const newFans = metricValue(base, "qianchuanNewFans");
  const shares = metricValue(base, "qianchuanShares");
  const netDealOrders = metricValue(base, "qianchuanNetDealOrders");
  const totalDealOrders = metricValue(base, "qianchuanTotalDealOrders");

  const effectiveGmv = liveGmv;

  if (Number.isFinite(effectiveGmv) && spend > 0) {
    derived.qianchuanPaymentRoi = { value: effectiveGmv / spend };
  }
  if (Number.isFinite(netRevenue) && spend > 0) {
    derived.qianchuanNetRevenueRoi = { value: netRevenue / spend };
  }
  if (Number.isFinite(effectiveGmv) && viewers > 0) {
    derived.qianchuanGpm = { value: (effectiveGmv / viewers) * 1000 };
  }
  if (Number.isFinite(refundAmount1h) && effectiveGmv > 0) {
    derived.qianchuanRefundRate1h = { value: (refundAmount1h / effectiveGmv) * 100 };
  }
  if (Number.isFinite(liveRefundAmount) && effectiveGmv > 0) {
    derived.qianchuanLiveRefundRate = { value: (liveRefundAmount / effectiveGmv) * 100 };
  }
  if (Number.isFinite(viewers) && qianchuanExposureCount > 0) {
    derived.qianchuanExposureViewRate = { value: (viewers / qianchuanExposureCount) * 100 };
  }
  if (Number.isFinite(dealPeople) && viewers > 0) {
    derived.qianchuanViewConversionRate = { value: (dealPeople / viewers) * 100 };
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
  if (Number.isFinite(effectiveGmv) && totalDealOrders > 0) {
    derived.qianchuanAverageOrderValue = { value: effectiveGmv / totalDealOrders };
  }
  if (Number.isFinite(netRevenue) && netDealOrders > 0) {
    derived.qianchuanNetAverageOrderValue = { value: netRevenue / netDealOrders };
  }
  if (Number.isFinite(cumulativeViewers) && exposureCount > 0) {
    derived.exposureEntryRate = { value: (cumulativeViewers / exposureCount) * 100 };
  }
  if (Number.isFinite(dealPeople) && cumulativeViewers > 0) {
    derived.viewConversionRate = { value: (dealPeople / cumulativeViewers) * 100 };
  }
  if (Number.isFinite(liveGmv) && dealPeople > 0) {
    derived.gmvAverageOrderValue = { value: liveGmv / dealPeople };
  }

  return derived;
}

function aggregateQianchuanGroup(sheets) {
  const sums = {};
  let totalDurationMinutes = 0;

  for (const sheet of sheets) {
    totalDurationMinutes += durationMinutes(sheet);
    const metrics = sheet.combinedMetrics || {};

    const qianchuanNetRevenue = metricValue(metrics, "qianchuanNetRevenue");
    const netRevenue = metricValue(metrics, "netRevenue");
    const effectiveNetRevenue = Number.isFinite(qianchuanNetRevenue)
      ? qianchuanNetRevenue
      : netRevenue;
    addFinite(sums, "qianchuanNetRevenue", effectiveNetRevenue);

    for (const [key, metric] of Object.entries(metrics)) {
      if (key === "qianchuanNetRevenue") continue;
      if (isAdditiveMetric(key)) {
        addFinite(sums, key, numericValue(metric.value));
      }
    }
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

    const qianchuanNetRevenue = metricValue(metrics, "qianchuanNetRevenue");
    const netRevenue = metricValue(metrics, "netRevenue");
    const effectiveNetRevenue = Number.isFinite(qianchuanNetRevenue)
      ? qianchuanNetRevenue
      : netRevenue;
    addDailyMetric(bucket, "qianchuanNetRevenue", effectiveNetRevenue);

    for (const key of QIANCHUAN_DAILY_ADDITIVE_KEYS) {
      if (key === "qianchuanNetRevenue") continue;
      addDailyMetric(bucket, key, metricValue(metrics, key));
    }
  }

  const sortedDates = Array.from(dateMap.keys()).sort();
  return sortedDates.map((date) => {
    const { values: day, presentKeys } = dateMap.get(date);
    const gmv = day.liveRevenue || 0;
    const result = { date, gmv: round2(gmv) };
    for (const key of QIANCHUAN_DAILY_ADDITIVE_KEYS) {
      result[key] = round2(day[key]);
    }
    result.qianchuanPaymentRoi =
      presentKeys.has("liveRevenue") && day.qianchuanSpend > 0
        ? round2(gmv / day.qianchuanSpend)
        : null;
    result.qianchuanNetRevenueRoi =
      presentKeys.has("qianchuanNetRevenue") && day.qianchuanSpend > 0
        ? round2(day.qianchuanNetRevenue / day.qianchuanSpend)
        : null;
    result.qianchuanGpm =
      presentKeys.has("liveRevenue") && day.qianchuanViewers > 0
        ? round2((gmv / day.qianchuanViewers) * 1000)
        : null;
    result.qianchuanRefundRate1h = gmv > 0
      ? Math.round((day.qianchuanRefundAmount1h / gmv) * 10000) / 100
      : null;
    result.qianchuanLiveRefundRate = gmv > 0
      ? Math.round((day.qianchuanLiveRefundAmount / gmv) * 10000) / 100
      : null;
    result.qianchuanExposureViewRate = day.qianchuanExposureCount > 0
      ? Math.round((day.qianchuanViewers / day.qianchuanExposureCount) * 10000) / 100
      : null;
    result.qianchuanViewConversionRate = day.qianchuanViewers > 0
      ? Math.round((day.dealPeople / day.qianchuanViewers) * 10000) / 100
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

  const hasLiveRevenue = groupHasMetric(groups, "liveRevenue");
  const hasQianchuanNetRevenue = groupHasMetric(groups, "qianchuanNetRevenue");
  const hasNetRevenue = groupHasMetric(groups, "netRevenue");

  const gmv = summary.liveRevenue || 0;
  const spend = summary.qianchuanSpend || 0;
  const netRevenue = hasQianchuanNetRevenue
    ? summary.qianchuanNetRevenue
    : hasNetRevenue
      ? summary.netRevenue
      : 0;
  const refundAmount1h = summary.qianchuanRefundAmount1h || 0;
  const liveRefundAmount = summary.qianchuanLiveRefundAmount || 0;
  const viewers = summary.qianchuanViewers || 0;
  const exposureCount = summary.qianchuanExposureCount || 0;
  const dealPeople = summary.dealPeople || 0;
  const productExposure = summary.qianchuanProductExposure || 0;
  const productClicks = summary.qianchuanProductClicks || 0;
  const newFans = summary.qianchuanNewFans || 0;
  const shares = summary.qianchuanShares || 0;

  if (hasLiveRevenue && spend > 0) {
    summary.qianchuanPaymentRoi = round2(gmv / spend);
  }
  if ((hasQianchuanNetRevenue || hasNetRevenue) && spend > 0) {
    summary.qianchuanNetRevenueRoi = round2(netRevenue / spend);
  }
  if (hasLiveRevenue && viewers > 0) {
    summary.qianchuanGpm = round2((gmv / viewers) * 1000);
  }
  if (gmv > 0) {
    summary.qianchuanRefundRate1h = Math.round((refundAmount1h / gmv) * 10000) / 100;
    summary.qianchuanLiveRefundRate = Math.round((liveRefundAmount / gmv) * 10000) / 100;
  }
  if (exposureCount > 0) {
    summary.qianchuanExposureViewRate = Math.round((viewers / exposureCount) * 10000) / 100;
  }
  if (viewers > 0) {
    summary.qianchuanViewConversionRate = Math.round((dealPeople / viewers) * 10000) / 100;
    summary.qianchuanFanConversionRate = Math.round((newFans / viewers) * 10000) / 100;
    summary.qianchuanShareRate = Math.round((shares / viewers) * 10000) / 100;
  }
  if (productExposure > 0) {
    summary.qianchuanProductClickRate = Math.round((productClicks / productExposure) * 10000) / 100;
  }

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
