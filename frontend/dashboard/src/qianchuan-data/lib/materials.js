export const EMPTY_ANALYSIS = {
  scope: {},
  summary: {},
  trendPoints: [],
  assets: [],
  liveRoomAssets: [],
  videoAssets: [],
  aigcAssets: [],
};

export const TAB_OPTIONS = [
  { value: "all", label: "整体" },
  { value: "live_room", label: "直播间画面" },
  { value: "video", label: "视频素材" },
  { value: "aigc", label: "AIGC素材" },
];

export const TREND_GRANULARITY_OPTIONS = [
  { value: "30m", label: "30分钟粒度", minutes: 30 },
  { value: "1h", label: "1小时粒度", minutes: 60 },
];

export const DETAIL_GRANULARITY_OPTIONS = [
  { value: "30m", label: "每30分钟", minutes: 30 },
  { value: "60m", label: "每60分钟", minutes: 60 },
  { value: "day", label: "每日", unit: "day" },
];

export const METRIC_OPTIONS = [
  { value: "spend", label: "消耗(元)", shortLabel: "消耗", formatter: formatCurrency },
  {
    value: "payRoi",
    label: "支付 ROI",
    shortLabel: "支付 ROI",
    formatter: formatRatio,
  },
  {
    value: "revenue",
    label: "成交金额(元)",
    shortLabel: "成交金额",
    formatter: formatCurrency,
  },
  {
    value: "orders",
    label: "成交订单数",
    shortLabel: "成交订单",
    formatter: formatNumber,
  },
  { value: "impressions", label: "展现次数", shortLabel: "展现", formatter: formatNumber },
  { value: "clicks", label: "点击次数", shortLabel: "点击", formatter: formatNumber },
];

export const STATUS_META = {
  effective: {
    label: "有效",
    className: "bg-ed-success-soft text-ed-success ring-ed-success/30",
  },
  waste: {
    label: "空耗",
    className: "bg-ed-danger-soft text-ed-danger ring-ed-danger/30",
  },
  watch: {
    label: "观察",
    className: "bg-ed-surface-soft text-ed-muted ring-ed-border",
  },
};

export function assetTypeLabel(assetType) {
  if (assetType === "live_room") return "直播间画面";
  if (assetType === "aigc") return "AIGC素材";
  return "视频素材";
}

export function buildAccountGroups(assets) {
  const groups = new Map();
  for (const asset of assets || []) {
    const roomName = asset.roomName || "";
    const accountName = asset.accountName || "";
    const key = `${roomName}::${accountName}`;
    const group = groups.get(key) || {
      key,
      roomName,
      accountName,
      assets: [],
      liveRoomAssets: [],
      videoAssets: [],
      aigcAssets: [],
    };
    group.assets.push(asset);
    if (asset.assetType === "live_room") group.liveRoomAssets.push(asset);
    if (asset.assetType === "video") group.videoAssets.push(asset);
    if (asset.assetType === "aigc") group.aigcAssets.push(asset);
    groups.set(key, group);
  }

  return Array.from(groups.values())
    .map((group) => ({
      ...group,
      summary: summarizeAssets(group.assets),
      liveRoom: summarizeAssets(group.liveRoomAssets),
      video: summarizeAssets(group.videoAssets),
      aigc: summarizeAssets(group.aigcAssets),
    }))
    .sort((left, right) => right.summary.totalSpend - left.summary.totalSpend);
}

export function summarizeAssets(assets = []) {
  const latestItems = assets.map((asset) => asset.latest).filter(Boolean);
  const totalSpend = round(sumBy(latestItems, "spend"));
  const totalRevenue = round(sumBy(latestItems, "revenue"));
  const totalOrders = round(sumBy(latestItems, "orders"));
  const totalImpressions = round(sumBy(latestItems, "impressions"));
  const totalClicks = round(sumBy(latestItems, "clicks"));
  const lastCapturedAt = latestItems
    .map((item) => item.capturedAt)
    .filter(Boolean)
    .sort()
    .at(-1);
  return {
    totalAssets: assets.length,
    effectiveAssets: assets.filter((asset) => asset.status === "effective").length,
    wasteAssets: assets.filter((asset) => asset.status === "waste").length,
    watchAssets: assets.filter((asset) => asset.status === "watch").length,
    totalSpend,
    totalRevenue,
    totalOrders,
    totalImpressions,
    totalClicks,
    payRoi: totalSpend > 0 ? round(totalRevenue / totalSpend, 4) : null,
    lastCapturedAt: lastCapturedAt || null,
  };
}

export function buildDetailRows(history = [], granularity = "30m") {
  const groups = new Map();
  for (const item of history) {
    const capturedAt = item.capturedAt || item.businessDate;
    const key = detailBucketKey(capturedAt, granularity);
    const row = groups.get(key) || {
      key,
      capturedAt: key,
      time: detailBucketLabel(key, granularity),
      spend: 0,
      revenue: 0,
      orders: 0,
      impressions: 0,
      clicks: 0,
      sourceCount: 0,
    };
    const interval = item.interval || item;
    row.spend += numberOrZero(interval.spend);
    row.revenue += numberOrZero(interval.revenue);
    row.orders += numberOrZero(interval.orders);
    row.impressions += numberOrZero(interval.impressions);
    row.clicks += numberOrZero(interval.clicks);
    row.sourceCount += 1;
    row.payRoi = row.spend > 0 ? round(row.revenue / row.spend, 4) : null;
    row.clickRate =
      row.impressions > 0 ? round(row.clicks / row.impressions * 100, 4) : null;
    row.conversionRate =
      row.clicks > 0 ? round(row.orders / row.clicks * 100, 4) : null;
    row.averageOrderValue =
      row.orders > 0 ? round(row.revenue / row.orders, 2) : null;
    row.costPerOrder = row.orders > 0 ? round(row.spend / row.orders, 2) : null;
    groups.set(key, row);
  }
  return Array.from(groups.values()).sort(
    (left, right) => new Date(left.capturedAt) - new Date(right.capturedAt)
  );
}

export function buildTrendRows(points = [], granularity = "30m") {
  const groups = new Map();
  const bucketMinutes = trendGranularityMinutes(granularity);
  for (const point of points) {
    const key = captureBucketKey(point.capturedAt, bucketMinutes);
    const bucketTime = formatDateTime(key || point.capturedAt);
    const row = groups.get(key) || {
      key,
      capturedAt: key || point.capturedAt,
      time: bucketTime,
      spend: 0,
      revenue: 0,
      orders: 0,
      impressions: 0,
      clicks: 0,
      totalItems: 0,
      liveRoomSpend: 0,
      videoSpend: 0,
      aigcSpend: 0,
      liveRoomRevenue: 0,
      videoRevenue: 0,
      aigcRevenue: 0,
    };
    row.spend += numberOrZero(point.spend);
    row.revenue += numberOrZero(point.revenue);
    row.orders += numberOrZero(point.orders);
    row.impressions += numberOrZero(point.impressions);
    row.clicks += numberOrZero(point.clicks);
    row.totalItems += numberOrZero(point.totalItems);
    if (point.tabType === "live_room") {
      row.liveRoomSpend += numberOrZero(point.spend);
      row.liveRoomRevenue += numberOrZero(point.revenue);
    }
    if (point.tabType === "video") {
      row.videoSpend += numberOrZero(point.spend);
      row.videoRevenue += numberOrZero(point.revenue);
    }
    if (point.tabType === "aigc") {
      row.aigcSpend += numberOrZero(point.spend);
      row.aigcRevenue += numberOrZero(point.revenue);
    }
    row.payRoi = row.spend > 0 ? round(row.revenue / row.spend, 4) : null;
    groups.set(key, row);
  }
  return Array.from(groups.values()).sort(
    (left, right) => new Date(left.capturedAt) - new Date(right.capturedAt)
  );
}

export function detailGranularityMinutes(value) {
  return DETAIL_GRANULARITY_OPTIONS.find((option) => option.value === value)?.minutes || 30;
}

export function detailBucketKey(value, granularity) {
  if (granularity === "day") return formatDateOnly(value);
  return captureBucketKey(value, detailGranularityMinutes(granularity));
}

export function detailBucketLabel(value, granularity) {
  if (granularity === "day") return formatDateOnly(value);
  return formatDateTime(value);
}

export function trendGranularityMinutes(value) {
  return TREND_GRANULARITY_OPTIONS.find((option) => option.value === value)?.minutes || 30;
}

export function captureBucketKey(value, bucketMinutes) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value || "");
  const minute = Math.floor(date.getMinutes() / bucketMinutes) * bucketMinutes;
  date.setMinutes(minute, 0, 0);
  return date.toISOString();
}

export function sumBy(items, key) {
  return items.reduce((sum, item) => sum + numberOrZero(item[key]), 0);
}

export function numberOrZero(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

export function round(value, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round((Number(value) || 0) * factor) / factor;
}

export function uniqueText(values) {
  return Array.from(
    new Set(
      values
        .map((value) => String(value || "").trim())
        .filter(Boolean)
    )
  );
}

export function formatNumber(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "-";
  }
  return Number(value).toLocaleString("zh-CN");
}

export function compactAxisValue(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "";
  if (Math.abs(number) >= 10000) return `${Math.round(number / 10000)}万`;
  if (Math.abs(number) >= 1000) return `${Math.round(number / 1000)}k`;
  if (Math.abs(number) > 0 && Math.abs(number) < 1) return number.toFixed(2);
  return String(Math.round(number));
}

export function formatCurrency(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "-";
  }
  return `¥${Number(value).toLocaleString("zh-CN", {
    maximumFractionDigits: 2,
  })}`;
}

export function formatRatio(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "-";
  }
  return Number(value).toFixed(2);
}

export function formatPercent(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "-";
  }
  return `${Number(value).toFixed(2)}%`;
}

export function formatDateTime(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDateOnly(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const fields = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );
  return `${fields.year}-${fields.month}-${fields.day}`;
}
