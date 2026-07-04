const {
  buildMaterialSummary,
  normalizeMaterialRecord,
  normalizeMaterialRecords,
  parseMaterialCsv,
} = require("../domain/qianchuan-materials");

function materialImportError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}

function numberOrNull(value) {
  if (value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function round(value, precision = 2) {
  if (value === null || value === undefined) return null;
  const factor = 10 ** precision;
  return Math.round((Number(value) + Number.EPSILON) * factor) / factor;
}

function normalizeTabType(value) {
  const text = String(value || "video").toLowerCase();
  if (["live_room", "live-room", "live", "room", "直播间画面"].includes(text)) {
    return "live_room";
  }
  if (["video", "视频"].includes(text)) return "video";
  if (["aigc", "aigc素材"].includes(text)) return "aigc";
  return "unknown";
}

function normalizeSource(value, fallback = "manual_json") {
  const source = String(value || fallback);
  if (["manual_json", "manual_csv", "extension"].includes(source)) {
    return source;
  }
  return fallback;
}

function extractRecords(input = {}) {
  if (Array.isArray(input.records)) return input.records;
  if (Array.isArray(input.rows)) return input.rows;
  if (Array.isArray(input.data)) return input.data;
  if (input.csvText) return parseMaterialCsv(input.csvText);
  return [];
}

function isVisibleTextMaterialRecord(record = {}) {
  return String(record.source || record.rawRow?.source || "").trim() === "visible_text";
}

function rejectVisibleTextRecords(records = []) {
  const pollutedCount = records.filter(isVisibleTextMaterialRecord).length;
  if (pollutedCount > 0) {
    throw materialImportError(
      `素材采集未识别到真实表格，已拒绝 ${pollutedCount} 条页面文本兜底数据`,
      422
    );
  }
}

function hasDomTableRows(records = []) {
  return records.some((record) => Array.isArray(record.rawCells));
}

function rejectOutdatedExtensionPayload({ source, input, records }) {
  if (source !== "extension" || !hasDomTableRows(records)) return;
  const rawPayload = input.rawPayload || {};
  const isModernPayload =
    rawPayload.pageScope === "all_pages" &&
    rawPayload.collectionMode === "all_pages_natural_order";
  if (isModernPayload) return;

  throw materialImportError(
    "素材采集插件版本过旧，已拒绝入库；请重新加载最新版插件后再采集",
    426
  );
}

function extractTabSummary(input = {}) {
  return (
    input.tabSummary ||
    input.summaryRow ||
    input.rawPayload?.tabSummary ||
    input.meta?.tabSummary ||
    null
  );
}

function hasImportableTab(input = {}) {
  return extractRecords(input).length > 0 || Boolean(extractTabSummary(input));
}

function buildBatchSummary({ items, tabType, tabSummary }) {
  const fallback = buildMaterialSummary(items);
  if (!tabSummary) return fallback;

  const normalized = normalizeMaterialRecord(
    {
      ...tabSummary,
      tabType,
      title: tabSummary.title || tabSummary.label || "tab-summary",
    },
    { tabType }
  );
  const pick = (value, fallbackValue) => {
    const number = numberOrNull(value);
    return number === null ? fallbackValue : number;
  };

  return {
    ...fallback,
    totalItems: pick(tabSummary.totalItems, fallback.totalItems),
    totalSpend: round(pick(normalized.spend, fallback.totalSpend)),
    totalRevenue: round(pick(normalized.revenue, fallback.totalRevenue)),
    totalImpressions: Math.round(pick(normalized.impressions, fallback.totalImpressions)),
    totalClicks: Math.round(pick(normalized.clicks, fallback.totalClicks)),
    totalOrders: Math.round(pick(normalized.orders, fallback.totalOrders)),
    payRoi: pick(normalized.payRoi, fallback.payRoi),
    source: "tab_summary",
  };
}

function payloadTabs(input = {}) {
  if (Array.isArray(input.tabs)) return input.tabs;
  return [
    {
      tabType: input.tabType,
      records: input.records,
      rows: input.rows,
      data: input.data,
      csvText: input.csvText,
      rawPayload: input,
    },
  ];
}

function normalizeMaterialImportPayload(input = {}) {
  const tabType = normalizeTabType(input.tabType);
  const rawRecords = extractRecords(input);
  rejectVisibleTextRecords(rawRecords);
  const tabSummary = extractTabSummary(input);
  const source = normalizeSource(
    input.source,
    input.csvText ? "manual_csv" : "manual_json"
  );
  rejectOutdatedExtensionPayload({
    source,
    input,
    records: rawRecords,
  });
  const items = normalizeMaterialRecords(rawRecords, { tabType });

  if (!items.length && !tabSummary) {
    throw materialImportError("没有可保存的素材数据");
  }
  const summary = buildBatchSummary({ items, tabType, tabSummary });
  return {
    tabType,
    source,
    rawRecords,
    tabSummary,
    items,
    summary,
  };
}

module.exports = {
  buildBatchSummary,
  extractRecords,
  extractTabSummary,
  hasImportableTab,
  normalizeMaterialImportPayload,
  normalizeSource,
  normalizeTabType,
  payloadTabs,
};
