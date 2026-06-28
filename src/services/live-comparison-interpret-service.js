const {
  deriveMetrics,
  numericValue,
} = require("../domain/live-data-sheet-metrics");
const {
  isAdditiveMetric,
  buildMetricsSchema,
  getAllComparisonMetricKeys,
} = require("../domain/comparison-metric-schema");

const BASE_METRIC_KEYS = [
  "liveRevenue",
  "dealItems",
  "dealPeople",
  "refundAmount",
  "qianchuanSpend",
  "cumulativeViewers",
  "exposureCount",
  "netRevenue",
];

const TEMPLATE_CONFIG = {
  daily: {
    groupBy: "hostName",
    sortBy: "liveRevenue",
    showTotalCard: true,
    dateMode: "range",
  },
  hostRace: {
    groupBy: "hostName",
    sortBy: "paymentRoi",
    showTotalCard: false,
    dateMode: "range",
  },
  accountRace: {
    groupBy: "accountName",
    sortBy: "paymentRoi",
    showTotalCard: false,
    dateMode: "range",
  },
  weekOverWeek: {
    groupBy: "weekLabel",
    sortBy: "startMinute",
    showTotalCard: false,
    dateMode: "weekOverWeek",
  },
  qianchuanOperator: {
    groupBy: "hostName",
    sortBy: "qianchuanPaymentRoi",
    showTotalCard: true,
    dateMode: "range",
  },
  qianchuanOperatorSlot: {
    groupBy: "hostTimeSlot",
    sortBy: "qianchuanPaymentRoi",
    showTotalCard: true,
    dateMode: "range",
  },
};

const AUDIENCES = new Set(["boss", "operator", "host"]);
const QIANCHUAN_TEMPLATES = new Set(["qianchuanOperator", "qianchuanOperatorSlot"]);

function isQianchuanTemplate(template) {
  return QIANCHUAN_TEMPLATES.has(template);
}

function interpretError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}

function normalizeDate(value) {
  const date = String(value || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw interpretError("date 格式应为 YYYY-MM-DD");
  }
  return date;
}

function addDays(dateStr, days) {
  const date = new Date(`${dateStr}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function durationMinutes(sheet) {
  return Number(sheet.end_minute ?? sheet.endMinute) -
    Number(sheet.start_minute ?? sheet.startMinute);
}

function getField(sheet, snake, camel) {
  return sheet[snake] ?? sheet[camel];
}

function getActiveMetrics(sheet) {
  const finalMetrics = getField(sheet, "final_metrics", "finalMetrics") || {};
  const calculatedMetrics =
    getField(sheet, "calculated_metrics", "calculatedMetrics") || {};
  const normalizedMetrics =
    getField(sheet, "normalized_metrics", "normalizedMetrics") || {};

  const result = {};
  for (const key of BASE_METRIC_KEYS) {
    for (const source of [finalMetrics, calculatedMetrics, normalizedMetrics]) {
      const value = numericValue(source[key]?.value);
      if (Number.isFinite(value)) {
        result[key] = { value };
        break;
      }
    }
  }
  return result;
}

function getAllMetrics(sheet) {
  const finalMetrics = getField(sheet, "final_metrics", "finalMetrics") || {};
  const calculatedMetrics =
    getField(sheet, "calculated_metrics", "calculatedMetrics") || {};
  const normalizedMetrics =
    getField(sheet, "normalized_metrics", "normalizedMetrics") || {};

  const result = {};
  for (const source of [finalMetrics, calculatedMetrics, normalizedMetrics]) {
    for (const [key, metric] of Object.entries(source)) {
      if (result[key] == null) {
        const value = numericValue(metric?.value);
        if (Number.isFinite(value)) {
          result[key] = { value };
        }
      }
    }
  }
  return result;
}

const QIANCHUAN_BASE_METRIC_KEYS = [
  "liveRevenue",
  "dealPeople",
  "dealItems",
  "refundAmount",
  "cumulativeViewers",
  "exposureCount",
  "qianchuanSpend",
  "qianchuanNetRevenue",
  "qianchuanNetDealOrders",
  "qianchuanRefundAmount1h",
  "qianchuanRefundOrders1h",
  "qianchuanViewers",
  "qianchuanExposureCount",
  "qianchuanGmv",
  "qianchuanTotalDealOrders",
  "qianchuanTotalPaidAmount",
  "qianchuanNetPaidAmount",
  "qianchuanLiveRefundAmount",
  "qianchuanProductExposure",
  "qianchuanProductClicks",
  "qianchuanNewFans",
  "qianchuanComments",
  "qianchuanShares",
  "qianchuanTips",
  "qianchuanCouponAmount",
  "qianchuanPlatformSubsidy",
  "qianchuanPreSaleEstimate",
  "qianchuanNetOrderCost",
  "qianchuanTotalOrderCost",
  "qianchuanOnlineViewers",
  "qianchuanAvgStayDuration",
  "qianchuanAverageOrderValue",
  "qianchuanNetAverageOrderValue",
  "qianchuanLikesRate",
  "qianchuanNetRevenueSettlementRate",
  "qianchuanNetOrderSettlementRate",
];

function getQianchuanActiveMetrics(sheet) {
  const finalMetrics = getField(sheet, "final_metrics", "finalMetrics") || {};
  const normalizedMetrics =
    getField(sheet, "normalized_metrics", "normalizedMetrics") || {};

  const result = {};
  for (const key of QIANCHUAN_BASE_METRIC_KEYS) {
    for (const source of [finalMetrics, normalizedMetrics]) {
      const value = numericValue(source[key]?.value);
      if (Number.isFinite(value)) {
        result[key] = { value };
        break;
      }
    }
  }
  return result;
}

function toIntegerId(value) {
  if (Number.isInteger(value)) return value;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "string" && /^-?\d+$/.test(value)) return Number(value);
  return null;
}

function joinLiveAndQianchuanSheets(liveSheets, qianchuanSheets) {
  const qianchuanByScheduleId = new Map();
  const qianchuanByLiveSheetId = new Map();

  for (const sheet of qianchuanSheets) {
    const status = String(getField(sheet, "status", "status") || "");
    if (status !== "completed") continue;
    const scheduleId = toIntegerId(getField(sheet, "schedule_entry_id", "scheduleEntryId"));
    const liveSheetId = toIntegerId(getField(sheet, "live_data_sheet_id", "liveDataSheetId"));
    if (scheduleId && scheduleId > 0) {
      qianchuanByScheduleId.set(scheduleId, sheet);
    }
    if (liveSheetId && liveSheetId > 0) {
      qianchuanByLiveSheetId.set(liveSheetId, sheet);
    }
  }

  const joined = [];
  for (const liveSheet of liveSheets) {
    const scheduleId = toIntegerId(getField(liveSheet, "schedule_entry_id", "scheduleEntryId"));
    const liveSheetId = toIntegerId(getField(liveSheet, "id"));
    const qianchuanSheet =
      (liveSheetId && qianchuanByLiveSheetId.get(liveSheetId)) ||
      (scheduleId && scheduleId > 0 && qianchuanByScheduleId.get(scheduleId)) ||
      null;

    const qianchuanMetrics = qianchuanSheet
      ? getQianchuanActiveMetrics(qianchuanSheet)
      : {};
    const liveMetrics = getActiveMetrics(liveSheet);

    joined.push({
      ...liveSheet,
      final_metrics: { ...(liveSheet.final_metrics || {}), ...(qianchuanSheet?.final_metrics || {}) },
      calculated_metrics: { ...(liveSheet.calculated_metrics || {}), ...(qianchuanSheet?.calculated_metrics || {}) },
      normalized_metrics: { ...(liveSheet.normalized_metrics || {}), ...(qianchuanSheet?.normalized_metrics || {}) },
      qianchuanSheetId: qianchuanSheet ? getField(qianchuanSheet, "id") : null,
      hasQianchuanData: Boolean(qianchuanSheet),
      combinedMetrics: { ...liveMetrics, ...qianchuanMetrics },
    });
  }

  return joined;
}

function isInterpretableSheet(sheet, metricsExtractor = getActiveMetrics) {
  const status = String(getField(sheet, "status", "status") || "");
  if (status !== "completed") return false;
  const metrics = metricsExtractor(sheet);
  return Object.keys(metrics).length > 0;
}

function isContinuation(sheet) {
  const predecessorId = toIntegerId(getField(sheet, "predecessor_sheet_id", "predecessorSheetId"));
  return predecessorId !== null && predecessorId > 0;
}

function resolveDateRange(template, params) {
  const config = TEMPLATE_CONFIG[template];
  if (!config) throw interpretError(`template 无效: ${template}`);

  if (config.dateMode === "single") {
    const date = normalizeDate(params.date);
    return { startDate: date, endDate: date, dates: [date] };
  }

  if (config.dateMode === "weekOverWeek") {
    const date = normalizeDate(params.date);
    const previous = addDays(date, -7);
    return { startDate: previous, endDate: date, dates: [previous, date] };
  }

  // range
  const endDate = normalizeDate(params.endDate || params.date);
  const startDate = normalizeDate(
    params.startDate || (params.date ? params.date : addDays(endDate, -6))
  );
  if (startDate > endDate) {
    throw interpretError("startDate 不能晚于 endDate");
  }
  const dates = [];
  let current = startDate;
  while (current <= endDate) {
    dates.push(current);
    current = addDays(current, 1);
  }
  return { startDate, endDate, dates };
}

async function fetchSheets(repository, template, params) {
  const { dates } = resolveDateRange(template, params);

  if (dates.length === 1) {
    return repository.listByBusinessDate(dates[0]);
  }

  if (!repository.listByDateRange) {
    const all = [];
    for (const date of dates) {
      const rows = await repository.listByBusinessDate(date);
      all.push(...rows);
    }
    return all;
  }

  return repository.listByDateRange(dates[0], dates[dates.length - 1]);
}

function formatMinutes(minutes) {
  const h = Math.floor(minutes / 60) % 24;
  const m = Math.floor(minutes) % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function groupKeyForTemplate(sheet, template, params = {}, multiRoom = false) {
  const config = TEMPLATE_CONFIG[template];
  if (template === "weekOverWeek") {
    const sheetDate = String(getField(sheet, "business_date", "businessDate") || "");
    const baseDate = normalizeDate(params.date);
    const previousDate = addDays(baseDate, -7);
    if (sheetDate === baseDate) return "本周";
    if (sheetDate === previousDate) return "上周";
    return "其他周";
  }

  const roomName = String(getField(sheet, "room_name", "roomName") || "").trim();
  const withRoom = (name) =>
    multiRoom && roomName ? `${name} · ${roomName}` : name;

  if (config.groupBy === "hostName") {
    return withRoom(String(getField(sheet, "host_name", "hostName") || "未填写").trim());
  }
  if (config.groupBy === "accountName") {
    return withRoom(String(getField(sheet, "account_name", "accountName") || "未填写").trim());
  }
  if (config.groupBy === "hostTimeSlot") {
    const hostName = String(getField(sheet, "host_name", "hostName") || "未填写").trim();
    const startMinute = Number(getField(sheet, "start_minute", "startMinute") ?? 0);
    const endMinute = Number(getField(sheet, "end_minute", "endMinute") ?? 0);
    const timeSlot = `${formatMinutes(startMinute)}-${formatMinutes(endMinute)}`;
    return `${hostName} · ${timeSlot}`;
  }
  return "默认分组";
}

function groupTypeForTemplate(template) {
  const config = TEMPLATE_CONFIG[template];
  if (config.groupBy === "hostName") return "host";
  if (config.groupBy === "accountName") return "account";
  if (config.groupBy === "weekLabel") return "week";
  if (config.groupBy === "hostTimeSlot") return "hostTimeSlot";
  return "unknown";
}

function filterSheets(sheets, template, params) {
  const roomName = String(params.roomName || "").trim();
  const accountName = String(params.accountName || "").trim();
  const hostName = String(params.hostName || "").trim();

  return sheets.filter((sheet) => {
    if (roomName && String(getField(sheet, "room_name", "roomName") || "") !== roomName) {
      return false;
    }
    if (accountName && accountName !== "all") {
      if (String(getField(sheet, "account_name", "accountName") || "") !== accountName) {
        return false;
      }
    }
    if (hostName && hostName !== "all") {
      if (String(getField(sheet, "host_name", "hostName") || "") !== hostName) {
        return false;
      }
    }
    return true;
  });
}

function aggregateGroup(sheets, template) {
  const sums = {};
  let totalDurationMinutes = 0;

  for (const sheet of sheets) {
    totalDurationMinutes += durationMinutes(sheet);
    const metrics = getActiveMetrics(sheet);
    for (const [key, metric] of Object.entries(metrics)) {
      if (isAdditiveMetric(key)) {
        sums[key] = (sums[key] || 0) + numericValue(metric.value);
      }
    }
  }

  // Re-derive metrics from aggregated base values
  const base = Object.fromEntries(
    Object.entries(sums).map(([key, value]) => [key, { value }])
  );
  const derived = deriveMetrics(base, { durationMinutes: totalDurationMinutes });

  return {
    metrics: { ...base, ...derived },
    sheets,
    sheetIds: sheets.map((s) => Number(s.id)),
    sheetCount: sheets.length,
    totalDurationMinutes,
    continuationCount: sheets.filter(isContinuation).length,
  };
}

function deriveQianchuanMetrics(base) {
  const derived = {};
  const gmv = numericValue(base.qianchuanGmv?.value);
  const liveGmv = numericValue(base.liveRevenue?.value);
  const spend = numericValue(base.qianchuanSpend?.value);
  const netRevenue = numericValue(base.qianchuanNetRevenue?.value) || numericValue(base.netRevenue?.value);
  const refundAmount1h = numericValue(base.qianchuanRefundAmount1h?.value);
  const liveRefundAmount = numericValue(base.qianchuanLiveRefundAmount?.value);
  const viewers = numericValue(base.qianchuanViewers?.value);
  const qianchuanExposureCount = numericValue(base.qianchuanExposureCount?.value);
  const exposureCount = numericValue(base.exposureCount?.value);
  const dealPeople = numericValue(base.dealPeople?.value);
  const cumulativeViewers = numericValue(base.cumulativeViewers?.value);
  const productExposure = numericValue(base.qianchuanProductExposure?.value);
  const productClicks = numericValue(base.qianchuanProductClicks?.value);
  const newFans = numericValue(base.qianchuanNewFans?.value);
  const shares = numericValue(base.qianchuanShares?.value);
  const netDealOrders = numericValue(base.qianchuanNetDealOrders?.value);
  const totalDealOrders = numericValue(base.qianchuanTotalDealOrders?.value);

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

    // 千川净成交金额按单场回退：单场缺失 qianchuanNetRevenue 时，用直播数据单 netRevenue 补齐
    const qianchuanNetRevenue = numericValue(metrics.qianchuanNetRevenue?.value);
    const netRevenue = numericValue(metrics.netRevenue?.value);
    const effectiveNetRevenue = Number.isFinite(qianchuanNetRevenue)
      ? qianchuanNetRevenue
      : netRevenue;
    if (Number.isFinite(effectiveNetRevenue)) {
      sums.qianchuanNetRevenue = (sums.qianchuanNetRevenue || 0) + effectiveNetRevenue;
    }

    for (const [key, metric] of Object.entries(metrics)) {
      if (key === "qianchuanNetRevenue") continue;
      if (isAdditiveMetric(key)) {
        sums[key] = (sums[key] || 0) + numericValue(metric.value);
      }
    }
  }

  const base = Object.fromEntries(
    Object.entries(sums).map(([key, value]) => [key, { value }])
  );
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

function formatMetricValue(value, unit) {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  if (unit === "currency") return Math.round(value * 100) / 100;
  if (unit === "ratio") return Math.round(value * 10000) / 10000;
  if (unit === "multiple") return Math.round(value * 100) / 100;
  return Math.round(value);
}

function normalizeSheetDate(value) {
  if (!value) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = String(value);
  const iso = text.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? text : parsed.toISOString().slice(0, 10);
}

function buildSheetOutput(sheet) {
  return {
    id: Number(sheet.id),
    businessDate: normalizeSheetDate(getField(sheet, "business_date", "businessDate")),
    roomName: String(getField(sheet, "room_name", "roomName") || ""),
    hostName: String(getField(sheet, "host_name", "hostName") || ""),
    accountName: String(getField(sheet, "account_name", "accountName") || ""),
    startMinute: Number(getField(sheet, "start_minute", "startMinute")),
    endMinute: Number(getField(sheet, "end_minute", "endMinute")),
    metrics: getAllMetrics(sheet),
    isContinuation: isContinuation(sheet),
  };
}

function buildGroupOutput(key, aggregate, rank, schemaMap) {
  const metrics = {};
  for (const [metricKey, metric] of Object.entries(aggregate.metrics)) {
    const schema = schemaMap[metricKey];
    metrics[metricKey] = {
      value: formatMetricValue(metric.value, schema?.unit),
      unit: schema?.unit || "counter",
    };
  }

  const sheets = (aggregate.sheets || []).map(buildSheetOutput);
  const roomNames = [...new Set(sheets.map((s) => s.roomName).filter(Boolean))];
  const accountNames = [...new Set(sheets.map((s) => s.accountName).filter(Boolean))];
  const startMinutes = sheets.map((s) => s.startMinute).filter(Number.isFinite);
  const endMinutes = sheets.map((s) => s.endMinute).filter(Number.isFinite);

  return {
    id: `${aggregate.groupType || "group"}-${key}`,
    label: key,
    type: aggregate.groupType,
    rank,
    sheetCount: aggregate.sheetCount,
    sheetIds: aggregate.sheetIds,
    sheets,
    roomName: roomNames[0] || "",
    roomNames,
    accountName: accountNames[0] || "",
    accountNames,
    startMinute: startMinutes.length ? Math.min(...startMinutes) : null,
    endMinute: endMinutes.length ? Math.max(...endMinutes) : null,
    totalDurationMinutes: aggregate.totalDurationMinutes,
    continuationCount: aggregate.continuationCount,
    metrics,
    flags: [],
  };
}

function sortGroups(groups, template) {
  const config = TEMPLATE_CONFIG[template];
  const sortKey = config.sortBy;
  if (!sortKey) return groups;

  return [...groups].sort((left, right) => {
    const leftValue = left.metrics[sortKey]?.value ?? null;
    const rightValue = right.metrics[sortKey]?.value ?? null;
    if (leftValue === null && rightValue === null) return 0;
    if (leftValue === null) return 1;
    if (rightValue === null) return -1;
    return rightValue - leftValue;
  });
}

function calculateAverage(groups, metricKey) {
  const values = groups
    .map((g) => g.metrics[metricKey]?.value)
    .filter((v) => Number.isFinite(v));
  if (!values.length) return null;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function detectAnomalies(groups, schemaMap) {
  const facts = [];

  for (const metricKey of Object.keys(schemaMap)) {
    const schema = schemaMap[metricKey];
    const sorted = [...groups]
      .map((g, index) => ({ group: g, value: g.metrics[metricKey]?.value, index }))
      .filter((item) => Number.isFinite(item.value))
      .sort((left, right) => right.value - left.value);

    if (sorted.length > 0) {
      facts.push({
        type: "rank",
        metric: metricKey,
        metricLabel: schema.label,
        group: sorted[0].group.label,
        groupType: sorted[0].group.type,
        rank: 1,
        value: sorted[0].value,
      });
    }

    if (sorted.length > 1) {
      facts.push({
        type: "rank",
        metric: metricKey,
        metricLabel: schema.label,
        group: sorted[sorted.length - 1].group.label,
        groupType: sorted[sorted.length - 1].group.type,
        rank: sorted.length,
        value: sorted[sorted.length - 1].value,
      });
    }

    const average = calculateAverage(groups, metricKey);
    if (average === null || sorted.length < 2) continue;

    for (const item of sorted) {
      const deviation = average === 0
        ? (item.value > 0 ? Infinity : 0)
        : (item.value - average) / average;

      if (Math.abs(deviation) >= 0.3) {
        facts.push({
          type: "anomaly",
          metric: metricKey,
          metricLabel: schema.label,
          group: item.group.label,
          groupType: item.group.type,
          value: item.value,
          benchmark: average,
          deviation: `${deviation >= 0 ? "+" : ""}${Math.round(deviation * 100)}%`,
          direction: deviation >= 0 ? "significantlyAboveAverage" : "significantlyBelowAverage",
        });
      } else if (Math.abs(deviation) >= 0.1) {
        facts.push({
          type: "deviation",
          metric: metricKey,
          metricLabel: schema.label,
          group: item.group.label,
          groupType: item.group.type,
          value: item.value,
          benchmark: average,
          deviation: `${deviation >= 0 ? "+" : ""}${Math.round(deviation * 100)}%`,
          direction: deviation >= 0 ? "aboveAverage" : "belowAverage",
        });
      }
    }
  }

  return facts;
}

function generateQuestions(groups, facts, audience) {
  const questions = [];

  if (audience === "boss") {
    const topLiveRevenue = facts.find(
      (f) => f.type === "rank" && f.metric === "liveRevenue" && f.rank === 1
    );
    if (topLiveRevenue) {
      const group = groups.find((g) => g.label === topLiveRevenue.group);
      const roi = group?.metrics?.paymentRoi?.value;
      questions.push(
        `${topLiveRevenue.group} GMV 最高（¥${topLiveRevenue.value}），支付 ROI 为 ${roi ?? "未知"}，可重点关注其效率。`
      );
    }
  }

  if (audience === "operator") {
    const anomalies = facts.filter((f) => f.type === "anomaly");
    for (const a of anomalies) {
      questions.push(
        `${a.group} 的 ${a.metricLabel} 为 ${a.value}，比组内均值 ${Math.round(a.benchmark * 100) / 100} 偏离 ${a.deviation}，建议核实。`
      );
    }
    if (anomalies.length === 0) {
      questions.push("当前分组内没有显著异常指标，可关注排名变化趋势。");
    }
  }

  if (audience === "host") {
    // Host perspective requires hostName param to be meaningful
    questions.push("请结合具体主播名查看个人在组内的排名和关键指标差异。");
  }

  return questions;
}

function buildQianchuanDailyTrends(sheets) {
  const dateMap = new Map();
  const additiveKeys = [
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

  for (const sheet of sheets) {
    const date = normalizeSheetDate(getField(sheet, "business_date", "businessDate"));
    if (!date) continue;
    const metrics = sheet.combinedMetrics || {};
    if (!dateMap.has(date)) {
      const initial = {};
      for (const key of additiveKeys) initial[key] = 0;
      dateMap.set(date, initial);
    }
    const day = dateMap.get(date);
    for (const key of additiveKeys) {
      const value = numericValue(metrics[key]?.value);
      if (Number.isFinite(value)) {
        day[key] += value;
      }
    }
  }

  const sortedDates = Array.from(dateMap.keys()).sort();
  return sortedDates.map((date) => {
    const day = dateMap.get(date);
    const gmv = day.liveRevenue || 0;
    const result = { date, gmv: Math.round(gmv * 100) / 100 };
    for (const key of additiveKeys) {
      result[key] = Math.round(day[key] * 100) / 100;
    }
    result.qianchuanPaymentRoi = day.qianchuanSpend > 0
      ? Math.round((gmv / day.qianchuanSpend) * 100) / 100
      : null;
    const effectiveNetRevenue = day.qianchuanNetRevenue || day.netRevenue || 0;
    result.qianchuanNetRevenueRoi = day.qianchuanSpend > 0
      ? Math.round((effectiveNetRevenue / day.qianchuanSpend) * 100) / 100
      : null;
    result.qianchuanGpm = day.qianchuanViewers > 0
      ? Math.round((gmv / day.qianchuanViewers) * 1000 * 100) / 100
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

function buildSummary(groups, template) {
  const isQianchuan = isQianchuanTemplate(template);
  const summary = {};
  const additiveKeys = isQianchuan
    ? [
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
      ]
    : [
        "liveRevenue",
        "qianchuanSpend",
        "dealPeople",
        "dealItems",
        "refundAmount",
        "cumulativeViewers",
        "exposureCount",
      ];

  for (const key of additiveKeys) {
    const value = groups.reduce((sum, g) => sum + (g.metrics[key]?.value || 0), 0);
    summary[key] = Number.isFinite(value) ? value : null;
  }

  if (isQianchuan) {
    const gmv = summary.liveRevenue || 0;
    const spend = summary.qianchuanSpend || 0;
    const netRevenue = summary.qianchuanNetRevenue || summary.netRevenue || 0;
    const refundAmount1h = summary.qianchuanRefundAmount1h || 0;
    const liveRefundAmount = summary.qianchuanLiveRefundAmount || 0;
    const viewers = summary.qianchuanViewers || 0;
    const exposureCount = summary.qianchuanExposureCount || 0;
    const dealPeople = summary.dealPeople || 0;
    const productExposure = summary.qianchuanProductExposure || 0;
    const productClicks = summary.qianchuanProductClicks || 0;
    const newFans = summary.qianchuanNewFans || 0;
    const shares = summary.qianchuanShares || 0;

    if (spend > 0) {
      summary.qianchuanPaymentRoi = Math.round((gmv / spend) * 100) / 100;
      summary.qianchuanNetRevenueRoi = Math.round((netRevenue / spend) * 100) / 100;
    }
    if (viewers > 0) {
      summary.qianchuanGpm = Math.round((gmv / viewers) * 1000 * 100) / 100;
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

  // Derived summary metrics for legacy templates
  const totalSpend = summary.qianchuanSpend || 0;
  const totalLiveRevenue = summary.liveRevenue || 0;

  if (totalSpend > 0) {
    summary.paymentRoi = Math.round((totalLiveRevenue / totalSpend) * 100) / 100;
  }
  if (totalLiveRevenue > 0 && summary.refundAmount) {
    summary.returnRate = Math.round((summary.refundAmount / totalLiveRevenue) * 10000) / 100;
  }
  if (summary.cumulativeViewers > 0 && summary.dealPeople) {
    summary.viewConversionRate =
      Math.round((summary.dealPeople / summary.cumulativeViewers) * 10000) / 100;
  }
  if (summary.dealPeople > 0) {
    summary.gmvAverageOrderValue =
      Math.round((summary.liveRevenue / summary.dealPeople) * 100) / 100;
  }

  return summary;
}

function createLiveComparisonInterpretService({
  repository,
  liveRepository,
  qianchuanRepository,
  config,
  now = () => new Date(),
} = {}) {
  const liveDataRepository = liveRepository || repository;
  if (!liveDataRepository) {
    throw new Error("live-comparison-interpret-service 需要 liveRepository 或 repository");
  }
  const disableQianchuanData = config?.disableQianchuanData === true;

  return {
    async interpret({ template, params = {}, audience = "operator", options = {} } = {}) {
      params = params || {};
      options = options || {};
      console.log("[interpret] request", { template, params, audience });
      if (!template || typeof template !== "string") {
        throw interpretError("缺少 template");
      }
      if (!TEMPLATE_CONFIG[template]) {
        throw interpretError(`template 无效: ${template}`);
      }
      if (!AUDIENCES.has(audience)) {
        throw interpretError("audience 必须是 boss/operator/host 之一");
      }

      const isQianchuan = isQianchuanTemplate(template);
      if (isQianchuan && !qianchuanRepository) {
        throw interpretError("qianchuanOperator 模板需要 qianchuanRepository");
      }

      const allLiveSheets = await fetchSheets(liveDataRepository, template, params);
      let allSheets = allLiveSheets;
      if (isQianchuan && disableQianchuanData) {
        allSheets = allLiveSheets.map((sheet) => ({
          ...sheet,
          final_metrics: sheet.final_metrics || {},
          calculated_metrics: sheet.calculated_metrics || {},
          normalized_metrics: sheet.normalized_metrics || {},
          qianchuanSheetId: null,
          hasQianchuanData: false,
          combinedMetrics: getActiveMetrics(sheet),
        }));
      } else if (isQianchuan) {
        const allQianchuanSheets = await fetchSheets(
          qianchuanRepository,
          template,
          params
        );
        allSheets = joinLiveAndQianchuanSheets(allLiveSheets, allQianchuanSheets);
      }
      const excludedSheets = {
        pending: 0,
        needsReview: 0,
        notStarted: 0,
        processing: 0,
        other: 0,
      };

      for (const sheet of allSheets) {
        const status = String(getField(sheet, "status", "status") || "");
        if (status === "completed") continue;
        const camelStatus = snakeToCamel(status);
        if (camelStatus in excludedSheets) excludedSheets[camelStatus] += 1;
        else excludedSheets.other += 1;
      }

      const interpretableSheets = isQianchuan
        ? allSheets.filter(
            (s) =>
              isInterpretableSheet(s, (sheet) => sheet.combinedMetrics || {})
          )
        : allSheets.filter((s) => isInterpretableSheet(s));
      const filteredSheets = filterSheets(interpretableSheets, template, params);

      const distinctRooms = new Set(
        filteredSheets.map((sheet) => String(getField(sheet, "room_name", "roomName") || "").trim())
      );
      distinctRooms.delete("");
      const multiRoom =
        distinctRooms.size > 1 && !String(params.roomName || "").trim();

      const groupMap = new Map();
      for (const sheet of filteredSheets) {
        const key = groupKeyForTemplate(sheet, template, params, multiRoom);
        if (!groupMap.has(key)) groupMap.set(key, []);
        groupMap.get(key).push(sheet);
      }

      const groupType = groupTypeForTemplate(template);
      const aggregates = [];
      for (const [key, sheets] of groupMap) {
        const aggregate = isQianchuan
          ? aggregateQianchuanGroup(sheets)
          : aggregateGroup(sheets, template);
        aggregate.groupType = groupType;
        aggregate.label = key;
        aggregates.push(aggregate);
      }

      const schemaMap = buildMetricsSchema(getAllComparisonMetricKeys());
      let groups = aggregates.map((agg, index) =>
        buildGroupOutput(agg.label, agg, index + 1, schemaMap)
      );
      groups = sortGroups(groups, template);

      // Re-assign ranks after sorting
      groups.forEach((group, index) => {
        group.rank = index + 1;
      });

      const facts = detectAnomalies(groups, schemaMap);
      const questions = generateQuestions(groups, facts, audience);

      // Attach flags to groups based on facts
      for (const fact of facts) {
        const group = groups.find((g) => g.label === fact.group);
        if (!group) continue;
        if (fact.type === "rank" && fact.rank === 1) {
          group.flags.push(`highest${capitalize(fact.metric)}`);
        }
        if (fact.type === "rank" && fact.rank === groups.length) {
          group.flags.push(`lowest${capitalize(fact.metric)}`);
        }
        if (fact.type === "anomaly" || fact.type === "deviation") {
          group.flags.push(fact.direction);
        }
      }

      const summary =
        TEMPLATE_CONFIG[template].showTotalCard && groups.length > 0
          ? buildSummary(groups, template)
          : null;

      const dailyTrends = isQianchuan
        ? buildQianchuanDailyTrends(filteredSheets)
        : undefined;

      console.log("[interpret] success", {
        template,
        groupCount: groups.length,
        factCount: facts.length,
      });

      return {
        metadata: {
          template,
          params,
          audience,
          generatedAt: now().toISOString(),
          timezone: "Asia/Shanghai",
          metricSource: "final_metrics",
          metricSourceNote:
            "仅使用已确认数据单的 final_metrics；未确认场次已排除",
          groupCount: groups.length,
          totalSheets: allSheets.length,
          interpretableSheets: interpretableSheets.length,
          filteredSheets: filteredSheets.length,
          excludedSheets,
        },
        summary,
        dailyTrends,
        groups,
        metricsSchema: schemaMap,
        insights: {
          facts,
          questions,
        },
        rawSheets: options.includeRawSheets
          ? filteredSheets.map((sheet) => ({
              id: Number(sheet.id),
              businessDate: normalizeSheetDate(getField(sheet, "business_date", "businessDate")),
              roomName: String(getField(sheet, "room_name", "roomName") || ""),
              hostName: String(getField(sheet, "host_name", "hostName") || ""),
              accountName: String(getField(sheet, "account_name", "accountName") || ""),
              startMinute: Number(getField(sheet, "start_minute", "startMinute")),
              endMinute: Number(getField(sheet, "end_minute", "endMinute")),
              metrics: isQianchuan
                ? sheet.combinedMetrics || {}
                : getActiveMetrics(sheet),
              isContinuation: isContinuation(sheet),
            }))
          : undefined,
      };
    },
  };
}

function capitalize(str) {
  return String(str).charAt(0).toUpperCase() + String(str).slice(1);
}

function snakeToCamel(str) {
  return String(str).replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
}

module.exports = {
  createLiveComparisonInterpretService,
  TEMPLATE_CONFIG,
};
