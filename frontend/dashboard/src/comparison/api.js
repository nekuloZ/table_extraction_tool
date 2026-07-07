export async function api(path, options = {}) {
  const response = await fetch(path, options);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `请求失败（${response.status}）`);
  }
  return payload.data;
}

export async function fetchInterpret(template, params, audience, options = {}) {
  return api("/api/live-comparison/interpret", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      template,
      params,
      audience,
      options: { includeRawSheets: true, ...options },
    }),
  });
}

export function fetchLiveComparisonInterpret(template, params, audience, options = {}) {
  return fetchInterpret(template, params, audience, {
    ...options,
    dataSource: "liveDataSheets",
  });
}

export function fetchQianchuanComparisonInterpret(
  template,
  params,
  audience,
  options = {}
) {
  return fetchInterpret(template, params, audience, {
    ...options,
    dataSource: "qianchuanDataSheets",
    requireQianchuanData: true,
  });
}

export async function fetchSheetsByDate(date) {
  const payload = await api(`/api/live-data-sheets?date=${encodeURIComponent(date)}`);
  return payload?.sheets || [];
}

export async function fetchLiveDataSheet(id) {
  return api(`/api/live-data-sheets/${encodeURIComponent(id)}`);
}

export async function fetchHostSessions(hostName, range = {}) {
  const query = new URLSearchParams();
  if (range.startDate) query.set("startDate", range.startDate);
  if (range.endDate) query.set("endDate", range.endDate);
  const suffix = query.toString() ? `?${query.toString()}` : "";
  return api(
    `/api/live-comparison/hosts/${encodeURIComponent(hostName)}/sessions${suffix}`
  );
}

export async function fetchQianchuanSheetsByDate(date) {
  const payload = await api(
    `/api/qianchuan-data-sheets?date=${encodeURIComponent(date)}`
  );
  return payload?.sheets || [];
}

export async function loadScheduleOptions() {
  const [rooms, streamers] = await Promise.all([
    api("/api/schedules/rooms"),
    api("/api/schedules/streamers"),
  ]);
  return {
    rooms: (rooms || []).map((item) => item.name).filter(Boolean),
    streamers: (streamers || []).map((item) => item.name).filter(Boolean),
  };
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function minutesToTime(minutes) {
  if (!Number.isFinite(minutes)) return "—";
  const dayOffset = Math.floor(minutes / 1440);
  const minuteOfDay = minutes % 1440;
  const h = Math.floor(minuteOfDay / 60);
  const m = Math.floor(minuteOfDay) % 60;
  const label = `${pad2(h)}:${pad2(m)}`;
  return dayOffset > 0 ? `次日${label}` : label;
}

function firstFinite(values, ...keys) {
  for (const key of keys) {
    const v = values[key];
    if (Number.isFinite(v)) return v;
  }
  return null;
}

function ratio(numerator, denominator) {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) {
    return null;
  }
  return (numerator / denominator) * 100;
}

function deriveCanonicalMetrics(m, durationHours) {
  // 去重：同一业务概念在直播/千川两个来源中只取一个，优先千川，缺失时回退到直播
  const gmv = firstFinite(m, "liveRevenue");
  const viewers = firstFinite(m, "qianchuanViewers", "cumulativeViewers");
  const exposureCount = firstFinite(m, "qianchuanExposureCount", "exposureCount");
  const dealPeople = firstFinite(m, "dealPeople");
  const dealItems = firstFinite(m, "dealItems", "qianchuanTotalDealOrders");
  const refundAmount = firstFinite(m, "refundAmount", "qianchuanLiveRefundAmount", "qianchuanRefundAmount1h");
  const spend = firstFinite(m, "qianchuanSpend");
  const netRevenue = firstFinite(m, "netRevenue");

  return {
    gmv,
    viewers,
    exposureCount,
    dealPeople,
    dealItems,
    refundAmount,
    spend,
    netRevenue,
    // 基于去重后的基础指标重新计算核心比率，避免直播/千川混用导致口径不一致
    paymentRoi: firstFinite(m, "paymentRoi", "qianchuanPaymentRoi"),
    netRevenueRoi: firstFinite(m, "netRevenueRoi", "qianchuanNetRevenueRoi"),
    gpm: gmv && viewers ? (gmv / viewers) * 1000 : null,
    cpm: spend && exposureCount ? (spend / exposureCount) * 1000 : null,
    gmvAverageOrderValue: gmv && dealPeople ? gmv / dealPeople : null,
    returnRate: ratio(refundAmount, gmv),
    viewConversionRate: ratio(dealPeople, viewers),
    exposureEntryRate: ratio(viewers, exposureCount),
    productExposure: firstFinite(m, "qianchuanProductExposure"),
    productClicks: firstFinite(m, "qianchuanProductClicks"),
    productClickRate: firstFinite(m, "qianchuanProductClickRate"),
    newFans: firstFinite(m, "qianchuanNewFans"),
    fanConversionRate: firstFinite(m, "qianchuanFanConversionRate"),
    comments: firstFinite(m, "qianchuanComments"),
    shares: firstFinite(m, "qianchuanShares"),
    shareRate: firstFinite(m, "qianchuanShareRate"),
    tips: firstFinite(m, "qianchuanTips"),
    likesRate: firstFinite(m, "qianchuanLikesRate"),
    onlineViewers: firstFinite(m, "onlineViewers", "qianchuanOnlineViewers"),
    avgStayDuration: firstFinite(m, "qianchuanAvgStayDuration"),
    couponAmount: firstFinite(m, "qianchuanCouponAmount"),
    platformSubsidy: firstFinite(m, "qianchuanPlatformSubsidy"),
    preSaleEstimate: firstFinite(m, "qianchuanPreSaleEstimate"),
    totalPaidAmount: firstFinite(m, "qianchuanTotalPaidAmount"),
    netPaidAmount: firstFinite(m, "qianchuanNetPaidAmount"),
    netDealOrders: firstFinite(m, "qianchuanNetDealOrders"),
    totalOrderCost: firstFinite(m, "qianchuanTotalOrderCost"),
    netOrderCost: firstFinite(m, "qianchuanNetOrderCost"),
    netRevenueSettlementRate: firstFinite(m, "qianchuanNetRevenueSettlementRate"),
    netOrderSettlementRate: firstFinite(m, "qianchuanNetOrderSettlementRate"),
    hourlyExposure: exposureCount && durationHours ? exposureCount / durationHours : null,
    hourlyViewers: viewers && durationHours ? viewers / durationHours : null,
    hourlyOrders: dealItems && durationHours ? dealItems / durationHours : null,
    hourlyOrderPeople: dealPeople && durationHours ? dealPeople / durationHours : null,
    hourlyGmv: gmv && durationHours ? gmv / durationHours : null,
    hourlySpend: spend && durationHours ? spend / durationHours : null,
    hourlyNetRevenue: netRevenue && durationHours ? netRevenue / durationHours : null,
    revenuePerThousandViews: gmv && viewers ? (gmv / viewers) * 1000 : null,
  };
}

function withComparisonMetricAliases(metrics) {
  return {
    ...metrics,
    qianchuanPaymentRoi: firstFinite(
      metrics,
      "qianchuanPaymentRoi",
      "paymentRoi"
    ),
    qianchuanNetRevenueRoi: firstFinite(
      metrics,
      "qianchuanNetRevenueRoi",
      "netRevenueRoi"
    ),
    qianchuanSpend: firstFinite(metrics, "qianchuanSpend", "spend"),
  };
}

export function adaptInterpretGroup(group) {
  const sheets = group.sheets || [];
  const roomName = group.roomName || (sheets[0] && sheets[0].roomName) || "";
  const hostName = group.hostName || (sheets[0] && sheets[0].hostName) || "";
  const accountName = group.accountName || (sheets[0] && sheets[0].accountName) || "";
  const startMinute = group.startMinute ?? null;
  const endMinute = group.endMinute ?? null;

  let timeRange = "—";
  if (Number.isFinite(startMinute) && Number.isFinite(endMinute)) {
    timeRange = `${minutesToTime(startMinute)} - ${minutesToTime(endMinute)}`;
  }

  const durationHours = group.totalDurationMinutes ? group.totalDurationMinutes / 60 : 0;
  const rawMetrics = {};
  for (const [key, metric] of Object.entries(group.metrics || {})) {
    rawMetrics[key] = metric.value;
  }

  const metrics = withComparisonMetricAliases({
    ...rawMetrics,
    ...deriveCanonicalMetrics(rawMetrics, durationHours),
  });

  return {
    key: group.id,
    label: group.label,
    roomName,
    hostName,
    accountName,
    timeRange,
    rank: group.rank,
    type: group.type,
    flags: group.flags || [],
    sheets,
    durationHours,
    sheetCount: group.sheetCount,
    ...metrics,
  };
}

export function adaptSheetToComparisonRow(sheet, parentKey = "") {
  const startMinute = Number(sheet.startMinute ?? sheet.start_minute);
  const endMinute = Number(sheet.endMinute ?? sheet.end_minute);
  const liveDataSheetId = Number(sheet.liveDataSheetId ?? sheet.live_data_sheet_id);
  const sourceSheetId = sheet.id;
  const durationMinutes =
    Number.isFinite(startMinute) && Number.isFinite(endMinute)
      ? Math.max(0, endMinute - startMinute)
      : 0;
  const durationHours = durationMinutes / 60;
  const rawMetrics = {};
  for (const [key, metric] of Object.entries(sheet.metrics || {})) {
    rawMetrics[key] = metric.value;
  }
  const canonicalMetrics = deriveCanonicalMetrics(rawMetrics, durationHours);
  const metrics = withComparisonMetricAliases({
    ...rawMetrics,
    ...canonicalMetrics,
  });

  return {
    key: `${parentKey || "sheet"}-${sheet.id || `${sheet.businessDate}-${startMinute}`}`,
    sheetId:
      Number.isFinite(liveDataSheetId) && liveDataSheetId > 0
        ? liveDataSheetId
        : sourceSheetId,
    qianchuanSheetId: sheet.qianchuanSheetId ?? sheet.qianchuan_sheet_id ?? null,
    isDetailRow: true,
    businessDate: sheet.businessDate || sheet.business_date || "—",
    roomName: sheet.roomName || sheet.room_name || "—",
    hostName: sheet.hostName || sheet.host_name || "—",
    accountName: sheet.accountName || sheet.account_name || "—",
    accountStructure: sheet.accountName || sheet.account_name || "—",
    timeRange:
      Number.isFinite(startMinute) && Number.isFinite(endMinute)
        ? `${minutesToTime(startMinute)} - ${minutesToTime(endMinute)}`
        : "—",
    startMinute,
    endMinute,
    sheetCount: 1,
    durationHours,
    ...metrics,
  };
}
