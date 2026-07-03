const DELTA_METRICS = [
  "impressions",
  "clicks",
  "orders",
  "revenue",
  "spend",
];

function numberOrNull(value) {
  if (value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function sumMetric(records, key) {
  return records.reduce((total, record) => total + (Number(record[key]) || 0), 0);
}

function round(value, precision = 2) {
  if (value === null || value === undefined) return null;
  const factor = 10 ** precision;
  return Math.round((Number(value) + Number.EPSILON) * factor) / factor;
}

function normalizeKey(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function finiteMetric(record, key) {
  const value = Number(record?.[key]);
  return Number.isFinite(value) ? value : null;
}

function itemTime(item) {
  const time = new Date(item.capturedAt || item.businessDate || 0).getTime();
  return Number.isFinite(time) ? time : 0;
}

function buildDelta(latest, previous) {
  if (!latest) return null;
  const delta = {};
  const hasPrevious = Boolean(previous);
  for (const key of DELTA_METRICS) {
    const latestValue = finiteMetric(latest, key);
    const previousValue = finiteMetric(previous, key);
    if (latestValue === null) {
      delta[key] = null;
      continue;
    }
    if (previousValue === null) {
      delta[key] = hasPrevious ? round(latestValue, 2) : 0;
      continue;
    }
    const difference = latestValue - previousValue;
    delta[key] = round(difference >= 0 ? difference : 0, 2);
  }
  return withDerivedIntervalMetrics(delta);
}

function withDerivedIntervalMetrics(record) {
  const derived = { ...record };
  derived.clickRate =
    Number(derived.impressions) > 0
      ? round((Number(derived.clicks) || 0) / derived.impressions * 100, 4)
      : 0;
  derived.conversionRate =
    Number(derived.clicks) > 0
      ? round((Number(derived.orders) || 0) / derived.clicks * 100, 4)
      : 0;
  derived.payRoi =
    Number(derived.spend) > 0
      ? round((Number(derived.revenue) || 0) / derived.spend, 4)
      : 0;
  derived.averageOrderValue =
    Number(derived.orders) > 0
      ? round((Number(derived.revenue) || 0) / derived.orders, 2)
      : 0;
  derived.costPerOrder =
    Number(derived.orders) > 0
      ? round((Number(derived.spend) || 0) / derived.orders, 2)
      : 0;
  derived.thousandImpressionRevenue =
    Number(derived.impressions) > 0
      ? round((Number(derived.revenue) || 0) / derived.impressions * 1000, 2)
      : 0;
  derived.thousandImpressionOrders =
    Number(derived.impressions) > 0
      ? round((Number(derived.orders) || 0) / derived.impressions * 1000, 4)
      : 0;
  return derived;
}

function metricShare(value, total) {
  const number = Number(value);
  const denominator = Number(total);
  if (!Number.isFinite(number) || !Number.isFinite(denominator)) return null;
  return denominator > 0 ? round((number / denominator) * 100, 4) : null;
}

function withAssetPoolShares(record, totals) {
  if (!record) return null;
  return {
    ...record,
    revenueShare: metricShare(record.revenue, totals.revenue),
    spendShare: metricShare(record.spend, totals.spend),
  };
}

function captureShareBucketKey(item) {
  const time = new Date(item?.capturedAt || item?.businessDate || 0).getTime();
  if (!Number.isFinite(time)) return String(item?.capturedAt || "");
  const bucketMs = 5 * 60 * 1000;
  return String(Math.round(time / bucketMs) * bucketMs);
}

function cumulativeFromHistory(history = []) {
  const latest = history[history.length - 1] || null;
  if (!latest) return null;
  const cumulative = { ...latest };
  for (const key of DELTA_METRICS) {
    cumulative[key] = round(
      history.reduce((total, item) => total + (Number(item.interval?.[key]) || 0), 0)
    );
  }
  return withDerivedIntervalMetrics(cumulative);
}

function applyAssetPoolShares(assets, poolAssets = assets) {
  const poolCumulativeRecords = poolAssets
    .map((asset) => cumulativeFromHistory(asset.history || []))
    .filter(Boolean);
  const latestTotals = poolCumulativeRecords.reduce(
    (totals, asset) => ({
      revenue: totals.revenue + (Number(asset.revenue) || 0),
      spend: totals.spend + (Number(asset.spend) || 0),
    }),
    { revenue: 0, spend: 0 }
  );
  const intervalTotalsByBucket = new Map();

  for (const asset of poolAssets) {
    for (const item of asset.history || []) {
      const key = captureShareBucketKey(item);
      const current = intervalTotalsByBucket.get(key) || {
        revenue: 0,
        spend: 0,
      };
      current.revenue += Number(item.interval?.revenue) || 0;
      current.spend += Number(item.interval?.spend) || 0;
      intervalTotalsByBucket.set(key, current);
    }
  }

  return assets.map((asset) => {
    const history = (asset.history || []).map((item) => {
      const intervalTotals = intervalTotalsByBucket.get(
        captureShareBucketKey(item)
      ) || {
        revenue: 0,
        spend: 0,
      };
      return {
        ...item,
        interval: withAssetPoolShares(item.interval, intervalTotals),
      };
    });
    const latest = withAssetPoolShares(cumulativeFromHistory(history), latestTotals);
    const previous = history.length > 1 ? history[history.length - 2] : null;
    const current = history[history.length - 1] || null;

    return {
      ...asset,
      latest,
      previous,
      delta: current?.interval || null,
      history,
    };
  });
}

function materialStatus(latest, delta) {
  const spend = Number(delta?.spend ?? latest?.spend ?? 0);
  const revenue = Number(delta?.revenue ?? latest?.revenue ?? 0);
  const orders = Number(delta?.orders ?? latest?.orders ?? 0);
  if (revenue > 0 || orders > 0) return "effective";
  if (spend > 0) return "waste";
  return "watch";
}

function buildAssetRows(items) {
  const groups = new Map();
  for (const item of items) {
    const group = groups.get(item.assetKey) || [];
    group.push(item);
    groups.set(item.assetKey, group);
  }

  return Array.from(groups.entries())
    .map(([assetKey, history]) => {
      const orderedHistory = [...history].sort((left, right) => itemTime(left) - itemTime(right));
      const enrichedHistory = orderedHistory.map((item, index) => ({
        ...item,
        interval: buildDelta(item, orderedHistory[index - 1] || null),
      }));
      const latest = enrichedHistory[enrichedHistory.length - 1] || null;
      const previous = enrichedHistory[enrichedHistory.length - 2] || null;
      const delta = latest?.interval || null;
      return {
        assetKey,
        assetType: latest?.assetType || "video",
        assetLabel: latest?.assetLabel || latest?.title || "-",
        tabType: latest?.tabType || "video",
        roomName: latest?.roomName || "",
        accountName: latest?.accountName || "",
        materialId: latest?.materialId || null,
        title: latest?.title || "",
        status: materialStatus(latest, delta),
        captureCount: orderedHistory.length,
        latest,
        previous,
        delta,
        history: enrichedHistory,
      };
    })
    .sort((left, right) => {
      const rightSpend = Number(right.delta?.spend ?? right.latest?.spend ?? 0);
      const leftSpend = Number(left.delta?.spend ?? left.latest?.spend ?? 0);
      return rightSpend - leftSpend;
    });
}

function buildTrendPoints(batches) {
  const orderedBatches = [...batches].sort((left, right) => {
    const leftTime = new Date(left.capturedAt || left.createdAt || 0).getTime();
    const rightTime = new Date(right.capturedAt || right.createdAt || 0).getTime();
    return leftTime - rightTime || Number(left.id || 0) - Number(right.id || 0);
  });
  const previousByScope = new Map();
  return orderedBatches
    .map((batch) => {
      const summary = batch.summary || {};
      const current = {
        capturedAt: batch.capturedAt || batch.createdAt,
        businessDate: batch.businessDate,
        roomName: batch.roomName,
        accountName: batch.accountName,
        tabType: batch.tabType,
        totalItems: Number(batch.totalItems || summary.totalItems || 0),
        impressions: numberOrNull(summary.totalImpressions),
        clicks: numberOrNull(summary.totalClicks),
        orders: numberOrNull(summary.totalOrders),
        spend: numberOrNull(summary.totalSpend),
        revenue: numberOrNull(summary.totalRevenue),
        payRoi: numberOrNull(summary.payRoi),
      };
      const key = [
        normalizeKey(batch.roomName),
        normalizeKey(batch.accountName),
        batch.tabType,
      ].join("::");
      const previous = previousByScope.get(key) || null;
      previousByScope.set(key, current);
      return {
        ...current,
        ...buildDelta(current, previous),
        totalItems: current.totalItems,
      };
    })
    .sort((left, right) => {
      const leftTime = new Date(left.capturedAt || 0).getTime();
      const rightTime = new Date(right.capturedAt || 0).getTime();
      return leftTime - rightTime;
    });
}

function trendTypeTotals(trendPoints, tabType) {
  const typedBatches = trendPoints.filter((point) => point.tabType === tabType);
  return {
    spend: round(sumMetric(typedBatches, "spend")),
    revenue: round(sumMetric(typedBatches, "revenue")),
  };
}

function buildScopeSummary(assets, trendPoints = []) {
  const latestItems = assets.map((asset) => asset.latest).filter(Boolean);
  const hasTrendPoints = trendPoints.length > 0;
  const totalSpend = hasTrendPoints
    ? round(sumMetric(trendPoints, "spend"))
    : round(sumMetric(latestItems, "spend"));
  const totalRevenue = hasTrendPoints
    ? round(sumMetric(trendPoints, "revenue"))
    : round(sumMetric(latestItems, "revenue"));
  const lastCapturedAt =
    (hasTrendPoints
      ? trendPoints
          .map((point) => point.capturedAt)
          .filter(Boolean)
          .sort()
          .at(-1)
      : latestItems
          .map((item) => item.capturedAt)
          .filter(Boolean)
          .sort()
          .at(-1)) || null;
  const liveRoomTotals = trendTypeTotals(trendPoints, "live_room");
  const videoTotals = trendTypeTotals(trendPoints, "video");
  const aigcTotals = trendTypeTotals(trendPoints, "aigc");

  return {
    totalAssets: assets.length,
    liveRoomAssets: assets.filter((asset) => asset.assetType === "live_room").length,
    videoAssets: assets.filter((asset) => asset.assetType === "video").length,
    aigcAssets: assets.filter((asset) => asset.assetType === "aigc").length,
    effectiveAssets: assets.filter((asset) => asset.status === "effective").length,
    wasteAssets: assets.filter((asset) => asset.status === "waste").length,
    totalSpend,
    totalRevenue,
    payRoi: totalSpend > 0 ? round(totalRevenue / totalSpend, 4) : 0,
    liveRoomSpend: liveRoomTotals.spend,
    liveRoomRevenue: liveRoomTotals.revenue,
    videoSpend: videoTotals.spend,
    videoRevenue: videoTotals.revenue,
    aigcSpend: aigcTotals.spend,
    aigcRevenue: aigcTotals.revenue,
    lastCapturedAt,
  };
}

module.exports = {
  applyAssetPoolShares,
  buildAssetRows,
  buildDelta,
  buildScopeSummary,
  buildTrendPoints,
  materialStatus,
};
