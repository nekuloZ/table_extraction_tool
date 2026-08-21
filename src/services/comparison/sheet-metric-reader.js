const { numericValue } = require("../../domain/live-data-sheet-metrics");

const BASE_METRIC_KEYS = [
  "liveRevenue",
  "dealItems",
  "dealPeople",
  "refundAmount",
  "qianchuanSpend",
  "cumulativeViewers",
  "exposureCount",
  "onlineViewers",
  "netRevenue",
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

function toIntegerId(value) {
  if (Number.isInteger(value)) return value;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "string" && /^-?\d+$/.test(value)) return Number(value);
  return null;
}

function isInterpretableSheet(sheet, metricsExtractor = getActiveMetrics) {
  const status = String(getField(sheet, "status", "status") || "");
  if (status !== "completed") return false;
  const metrics = metricsExtractor(sheet);
  return Object.keys(metrics).length > 0;
}

function isContinuation(sheet) {
  const predecessorId = toIntegerId(
    getField(sheet, "predecessor_live_sheet_id", "predecessorLiveSheetId")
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
  const outputMetrics = sheet.combinedMetrics || getAllMetrics(sheet);
  const qianchuanSheetId = toIntegerId(
    getField(sheet, "qianchuanSheetId", "qianchuanSheetId")
  );
  const liveDataSheetId = toIntegerId(
    getField(sheet, "live_data_sheet_id", "liveDataSheetId")
  );

  return {
    id: Number(sheet.id),
    qianchuanSheetId,
    liveDataSheetId,
    businessDate: normalizeSheetDate(
      getField(sheet, "business_date", "businessDate")
    ),
    roomName: String(getField(sheet, "room_name", "roomName") || ""),
    hostName: String(getField(sheet, "host_name", "hostName") || ""),
    accountName: String(getField(sheet, "account_name", "accountName") || ""),
    startMinute: Number(getField(sheet, "start_minute", "startMinute")),
    endMinute: Number(getField(sheet, "end_minute", "endMinute")),
    metrics: outputMetrics,
    isContinuation: isContinuation(sheet),
  };
}

module.exports = {
  buildSheetOutput,
  durationMinutes,
  getActiveMetrics,
  getAllMetrics,
  getField,
  isContinuation,
  isInterpretableSheet,
  normalizeSheetDate,
  toIntegerId,
};
