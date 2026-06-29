const { numericValue } = require("../../domain/live-data-sheet-metrics");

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

function getField(sheet, snake, camel = snake) {
  return sheet[snake] ?? sheet[camel];
}

function durationMinutes(sheet) {
  return Number(sheet.end_minute ?? sheet.endMinute) -
    Number(sheet.start_minute ?? sheet.startMinute);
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
    const scheduleId = toIntegerId(
      getField(sheet, "schedule_entry_id", "scheduleEntryId")
    );
    const liveSheetId = toIntegerId(
      getField(sheet, "live_data_sheet_id", "liveDataSheetId")
    );
    if (scheduleId && scheduleId > 0) {
      qianchuanByScheduleId.set(scheduleId, sheet);
    }
    if (liveSheetId && liveSheetId > 0) {
      qianchuanByLiveSheetId.set(liveSheetId, sheet);
    }
  }

  const joined = [];
  for (const liveSheet of liveSheets) {
    const scheduleId = toIntegerId(
      getField(liveSheet, "schedule_entry_id", "scheduleEntryId")
    );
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
      final_metrics: {
        ...(liveSheet.final_metrics || {}),
        ...(qianchuanSheet?.final_metrics || {}),
      },
      calculated_metrics: {
        ...(liveSheet.calculated_metrics || {}),
        ...(qianchuanSheet?.calculated_metrics || {}),
      },
      normalized_metrics: {
        ...(liveSheet.normalized_metrics || {}),
        ...(qianchuanSheet?.normalized_metrics || {}),
      },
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
  const predecessorId = toIntegerId(
    getField(sheet, "predecessor_sheet_id", "predecessorSheetId")
  );
  return predecessorId !== null && predecessorId > 0;
}

function normalizeSheetDate(value) {
  if (!value) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = String(value);
  const iso = text.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime())
    ? text
    : parsed.toISOString().slice(0, 10);
}

function buildSheetOutput(sheet) {
  return {
    id: Number(sheet.id),
    businessDate: normalizeSheetDate(
      getField(sheet, "business_date", "businessDate")
    ),
    roomName: String(getField(sheet, "room_name", "roomName") || ""),
    hostName: String(getField(sheet, "host_name", "hostName") || ""),
    accountName: String(getField(sheet, "account_name", "accountName") || ""),
    startMinute: Number(getField(sheet, "start_minute", "startMinute")),
    endMinute: Number(getField(sheet, "end_minute", "endMinute")),
    metrics: getAllMetrics(sheet),
    isContinuation: isContinuation(sheet),
  };
}

module.exports = {
  buildSheetOutput,
  durationMinutes,
  getActiveMetrics,
  getAllMetrics,
  getField,
  getQianchuanActiveMetrics,
  isContinuation,
  isInterpretableSheet,
  joinLiveAndQianchuanSheets,
  normalizeSheetDate,
  toIntegerId,
};
