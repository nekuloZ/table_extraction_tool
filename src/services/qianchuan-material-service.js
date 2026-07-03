const crypto = require("node:crypto");
const {
  buildMaterialSummary,
  deriveMaterialMetrics,
  normalizeMaterialRecord,
  normalizeMaterialRecords,
  parseMaterialCsv,
} = require("../domain/qianchuan-materials");

function materialError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}

function dateText(value) {
  if (!value) return "";
  if (typeof value === "string") return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

function formatShanghaiDate(value) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const fields = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );
  return `${fields.year}-${fields.month}-${fields.day}`;
}

function normalizeDateOnly(value) {
  const text = String(value || "").trim();
  const match = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (!match) return "";
  return [
    match[1],
    match[2].padStart(2, "0"),
    match[3].padStart(2, "0"),
  ].join("-");
}

function shanghaiDateFrom(value, fallback) {
  const dateOnly = normalizeDateOnly(value);
  if (dateOnly) return dateOnly;
  const parsed = new Date(value);
  if (Number.isFinite(parsed.getTime())) return formatShanghaiDate(parsed);
  return formatShanghaiDate(fallback);
}

function numberOrNull(value) {
  if (value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function objectOrEmpty(value) {
  if (!value) return {};
  if (typeof value === "object") return value;
  try {
    const parsed = JSON.parse(String(value));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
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

function hashText(value) {
  const text = String(value || "");
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash << 5) - hash + text.charCodeAt(index);
    hash |= 0;
  }
  return Math.abs(hash).toString(36);
}

function materialAssetIdentity({ tabType, materialId, title, roomName, accountName }) {
  const roomKey = normalizeKey(roomName) || "unknown_room";
  const accountKey = normalizeKey(accountName) || "unknown_account";
  if (tabType === "live_room") {
    return {
      assetType: "live_room",
      assetKey: `live_room:${roomKey}:${accountKey}`,
      assetLabel: "直播间画面",
    };
  }

  const stableId = materialId
    ? `id:${String(materialId)}`
    : `title:${hashText(title)}`;
  if (tabType === "aigc") {
    return {
      assetType: "aigc",
      assetKey: `aigc:${roomKey}:${accountKey}:${stableId}`,
      assetLabel: title || materialId || "未命名 AIGC 素材",
    };
  }

  return {
    assetType: "video",
    assetKey: `video:${roomKey}:${accountKey}:${stableId}`,
    assetLabel: title || materialId || "未命名视频素材",
  };
}

function serializeTask(row, token = null) {
  return {
    id: Number(row.id),
    qianchuanDataSheetId: Number(row.qianchuan_data_sheet_id),
    token,
    status: String(row.status || "pending"),
    requestedTabs: row.requested_tabs || row.requestedTabs || [],
    expiresAt: row.expires_at || row.expiresAt,
    completedAt: row.completed_at || row.completedAt || null,
    errorMessage: row.error_message || row.errorMessage || null,
  };
}

function serializeMaterialTask(row) {
  const hasLink = Boolean(row.qianchuan_url);
  const hasBatch =
    row.latest_batch_id !== null && row.latest_batch_id !== undefined;
  const hasCaptureTask =
    row.latest_capture_task_id !== null &&
    row.latest_capture_task_id !== undefined;
  return {
    id: Number(row.id),
    qianchuanDataSheetId: Number(row.id),
    scheduleEntryId:
      row.schedule_entry_id === null || row.schedule_entry_id === undefined
        ? null
        : Number(row.schedule_entry_id),
    liveDataSheetId:
      row.live_data_sheet_id === null || row.live_data_sheet_id === undefined
        ? null
        : Number(row.live_data_sheet_id),
    businessDate: dateText(row.business_date),
    roomName: String(row.room_name || ""),
    hostName: String(row.host_name || ""),
    accountName: String(row.account_name || ""),
    operatorName: String(row.operator_name || ""),
    startMinute: Number(row.start_minute || 0),
    endMinute: Number(row.end_minute || 0),
    qianchuanUrl: row.qianchuan_url || "",
    captureStatus: hasLink
      ? hasBatch
        ? "completed"
        : row.latest_capture_task_status || "pending"
      : "missing_url",
    latestCaptureTaskId: hasCaptureTask
      ? Number(row.latest_capture_task_id)
      : null,
    latestCaptureTaskStatus: row.latest_capture_task_status || "",
    latestCaptureErrorCode: row.latest_capture_error_code || "",
    latestCaptureErrorMessage: row.latest_capture_error_message || "",
    latestCaptureExecutorId:
      row.latest_capture_executor_id === null ||
      row.latest_capture_executor_id === undefined
        ? null
        : Number(row.latest_capture_executor_id),
    latestBatchId: hasBatch ? Number(row.latest_batch_id) : null,
    latestCapturedAt: row.latest_captured_at || null,
    latestSummary: row.latest_summary || {},
    latestTotalItems: Number(row.latest_total_items || 0),
  };
}

function serializeBatch(row) {
  return {
    id: Number(row.id),
    qianchuanDataSheetId:
      row.qianchuan_data_sheet_id === null ||
      row.qianchuan_data_sheet_id === undefined
        ? null
        : Number(row.qianchuan_data_sheet_id),
    liveDataSheetId:
      row.live_data_sheet_id === null || row.live_data_sheet_id === undefined
        ? null
        : Number(row.live_data_sheet_id),
    captureTaskId:
      row.capture_task_id === null || row.capture_task_id === undefined
        ? null
        : Number(row.capture_task_id),
    executorCaptureTaskId:
      row.executor_capture_task_id === null ||
      row.executor_capture_task_id === undefined
        ? null
        : Number(row.executor_capture_task_id),
    businessDate: dateText(row.business_date),
    roomName: String(row.room_name || ""),
    hostName: String(row.host_name || ""),
    accountName: String(row.account_name || ""),
    operatorName: String(row.operator_name || ""),
    tabType: String(row.tab_type || "video"),
    source: String(row.source || "manual_json"),
    status: String(row.status || "completed"),
    totalItems: Number(row.total_items || 0),
    summary: row.summary || {},
    errorMessage: row.error_message || null,
    createdAt: row.created_at || null,
    capturedAt: row.created_at || null,
  };
}

function serializeItem(row) {
  const tabType = String(row.tab_type || "video");
  const roomName = String(row.room_name || "");
  const accountName = String(row.account_name || "");
  const title = String(row.title || "");
  const materialId = tabType === "live_room" ? null : row.material_id || null;
  const identity = materialAssetIdentity({
    tabType,
    materialId,
    title,
    roomName,
    accountName,
  });
  const serialized = {
    id: Number(row.id),
    batchId: Number(row.batch_id),
    tabType,
    ...identity,
    roomName,
    hostName: String(row.host_name || ""),
    accountName,
    operatorName: String(row.operator_name || ""),
    businessDate: dateText(row.business_date),
    capturedAt: row.captured_at || row.created_at || null,
    materialId,
    title: title || identity.assetLabel,
    impressions: numberOrNull(row.impressions),
    clicks: numberOrNull(row.clicks),
    clickRate: numberOrNull(row.click_rate),
    conversionRate: numberOrNull(row.conversion_rate),
    orders: numberOrNull(row.orders),
    revenue: numberOrNull(row.revenue),
    revenueShare: numberOrNull(row.revenue_share),
    spend: numberOrNull(row.spend),
    spendShare: numberOrNull(row.spend_share),
    payRoi: numberOrNull(row.pay_roi),
    averageOrderValue: numberOrNull(row.average_order_value),
    costPerOrder: numberOrNull(row.cost_per_order),
    thousandImpressionRevenue: numberOrNull(row.thousand_impression_revenue),
    thousandImpressionOrders: numberOrNull(row.thousand_impression_orders),
    netRoi: numberOrNull(row.net_roi),
    oneHourRefundRate: numberOrNull(row.one_hour_refund_rate),
    rawRow: row.raw_row || {},
  };
  const batchSummary = objectOrEmpty(row.batch_summary || row.batchSummary);
  return deriveMaterialMetrics(serialized, {
    totalRevenue: numberOrNull(batchSummary.totalRevenue),
    totalSpend: numberOrNull(batchSummary.totalSpend),
  });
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

function hashToken(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}

function createToken() {
  return crypto.randomBytes(32).toString("base64url");
}

function normalizeBusinessDate(value, now) {
  if (value) return dateText(value);
  return dateText(now());
}

function shiftDate(value, days) {
  const date = new Date(`${dateText(value)}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function normalizeScope(input = {}, now) {
  const toDate = dateText(input.toDate || input.endDate || input.date || now());
  const fromDate = dateText(
    input.fromDate || input.startDate || shiftDate(toDate, -6)
  );
  const tabTypeText = String(input.tabType || "all");
  const tabType =
    tabTypeText === "all" || tabTypeText === ""
      ? "all"
      : normalizeTabType(tabTypeText);
  return {
    fromDate,
    toDate,
    roomName: String(input.roomName || "").trim(),
    accountName: String(input.accountName || "").trim(),
    tabType,
  };
}

function normalizeQianchuanUrl(value) {
  const text = String(value || "").trim();
  if (!text) throw materialError("请填写千川推广页链接");
  let url;
  try {
    url = new URL(text);
  } catch {
    throw materialError("千川推广页链接格式不正确");
  }
  if (url.protocol !== "https:") {
    throw materialError("千川推广页链接必须是 https");
  }
  if (
    url.hostname !== "qianchuan.jinritemai.com" ||
    !url.pathname.startsWith("/uni-prom/detail")
  ) {
    throw materialError(
      "千川推广页链接必须来自 qianchuan.jinritemai.com/uni-prom/detail"
    );
  }
  if (!url.searchParams.get("adId")) {
    throw materialError("千川推广页链接必须包含 adId");
  }
  return url.toString();
}

function extractAdId(value) {
  try {
    return new URL(String(value || "")).searchParams.get("adId") || "";
  } catch {
    return "";
  }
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
    throw materialError(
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

  throw materialError(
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

function uploadMinuteInShanghai(value, fallback) {
  const parsed = new Date(value);
  const date = Number.isFinite(parsed.getTime()) ? parsed : fallback;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(date);
  const fields = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );
  return Number(fields.hour || 0) * 60 + Number(fields.minute || 0);
}

function sheetTimeScore(row, minute) {
  const startMinute = Number(row.start_minute || 0);
  const endMinute = Number(row.end_minute || 0);
  const normalizedMinute = normalizeMinuteForSheet(row, minute);
  if (
    Number.isFinite(startMinute) &&
    Number.isFinite(endMinute) &&
    normalizedMinute >= startMinute &&
    normalizedMinute < endMinute
  ) {
    return 0;
  }
  return Math.min(
    Math.abs(normalizedMinute - startMinute),
    Math.abs(normalizedMinute - endMinute)
  );
}

function normalizeMinuteForSheet(row, minute) {
  const startMinute = Number(row.start_minute);
  const endMinute = Number(row.end_minute);
  if (!Number.isFinite(startMinute) || !Number.isFinite(endMinute)) {
    return minute;
  }
  if (endMinute >= 24 * 60 && minute < startMinute) {
    return minute + 24 * 60;
  }
  if (endMinute < startMinute && minute < startMinute) {
    return minute + 24 * 60;
  }
  return minute;
}

function sheetContainsMinute(row, minute, graceMinutes = 5) {
  const startMinute = Number(row.start_minute);
  let endMinute = Number(row.end_minute);
  if (!Number.isFinite(startMinute) || !Number.isFinite(endMinute)) {
    return true;
  }
  if (endMinute < startMinute) endMinute += 24 * 60;
  const normalizedMinute = normalizeMinuteForSheet(row, minute);
  return (
    normalizedMinute >= startMinute - graceMinutes &&
    normalizedMinute <= endMinute + graceMinutes
  );
}

function sheetStrictlyContainsMinute(row, minute) {
  const startMinute = Number(row.start_minute);
  let endMinute = Number(row.end_minute);
  if (!Number.isFinite(startMinute) || !Number.isFinite(endMinute)) {
    return true;
  }
  if (endMinute < startMinute) endMinute += 24 * 60;
  const normalizedMinute = normalizeMinuteForSheet(row, minute);
  return normalizedMinute >= startMinute && normalizedMinute < endMinute;
}

function sheetInterval(row) {
  const startMinute = Number(row.start_minute);
  let endMinute = Number(row.end_minute);
  if (!Number.isFinite(startMinute) || !Number.isFinite(endMinute)) {
    return null;
  }
  if (endMinute < startMinute) endMinute += 24 * 60;
  return { startMinute, endMinute };
}

function normalizeMinuteForWindow(window, minute) {
  if (window.endMinute > 24 * 60 && minute < window.startMinute) {
    return minute + 24 * 60;
  }
  return minute;
}

function accountWindowsFromSheets(rows, gapMinutes = 0) {
  const intervals = rows
    .map((row) => ({ row, interval: sheetInterval(row) }))
    .filter((item) => item.interval)
    .sort(
      (left, right) =>
        left.interval.startMinute - right.interval.startMinute ||
        Number(left.row.id || 0) - Number(right.row.id || 0)
    );

  const windows = [];
  for (const item of intervals) {
    const { row, interval } = item;
    const current = windows[windows.length - 1];
    if (!current || interval.startMinute > current.endMinute + gapMinutes) {
      windows.push({
        startMinute: interval.startMinute,
        endMinute: interval.endMinute,
        rows: [row],
      });
      continue;
    }
    current.endMinute = Math.max(current.endMinute, interval.endMinute);
    current.rows.push(row);
  }
  return windows;
}

function windowContainsMinute(window, minute, graceMinutes = 0) {
  const normalizedMinute = normalizeMinuteForWindow(window, minute);
  return (
    normalizedMinute >= window.startMinute - graceMinutes &&
    normalizedMinute <= window.endMinute + graceMinutes
  );
}

function windowDistance(window, minute) {
  const normalizedMinute = normalizeMinuteForWindow(window, minute);
  if (normalizedMinute >= window.startMinute && normalizedMinute <= window.endMinute) {
    return 0;
  }
  return Math.min(
    Math.abs(normalizedMinute - window.startMinute),
    Math.abs(normalizedMinute - window.endMinute)
  );
}

function selectSheetForMaterialUpload(candidates, uploadMinute) {
  const windows = accountWindowsFromSheets(candidates);
  const matchedWindow =
    windows.find((window) => windowContainsMinute(window, uploadMinute)) ||
    [...windows].sort(
      (left, right) =>
        windowDistance(left, uploadMinute) - windowDistance(right, uploadMinute) ||
        left.startMinute - right.startMinute
    )[0];

  const rows = matchedWindow?.rows?.length ? matchedWindow.rows : candidates;
  const matched = [...rows].sort((left, right) => {
    const leftInside = sheetStrictlyContainsMinute(left, uploadMinute) ? 0 : 1;
    const rightInside = sheetStrictlyContainsMinute(right, uploadMinute) ? 0 : 1;
    return (
      leftInside - rightInside ||
      sheetTimeScore(left, uploadMinute) - sheetTimeScore(right, uploadMinute) ||
      Number(left.start_minute || 0) - Number(right.start_minute || 0) ||
      Number(left.id || 0) - Number(right.id || 0)
    );
  })[0];

  return { matched, matchedWindow };
}

function formatMinuteLabel(value) {
  const normalized = ((Number(value) % (24 * 60)) + 24 * 60) % (24 * 60);
  const hour = Math.floor(normalized / 60);
  const minute = normalized % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function materialContextFromRow(row, matchedWindow = null) {
  return {
    qianchuanDataSheetId: null,
    liveDataSheetId: null,
    businessDate: dateText(row.business_date || row.schedule_date),
    roomName: row.room_name || "",
    hostName: null,
    accountName: row.account_name || "",
    operatorName: row.operator_name || null,
    rawMatch: {
      scheduleEntryId:
        row.schedule_entry_id === null || row.schedule_entry_id === undefined
          ? null
          : Number(row.schedule_entry_id),
      sourceQianchuanDataSheetId:
        row.id === null || row.id === undefined ? null : Number(row.id),
      accountWindow: matchedWindow
        ? {
            startMinute: matchedWindow.startMinute,
            endMinute: matchedWindow.endMinute,
          }
        : null,
    },
  };
}

const DELTA_METRICS = [
  "impressions",
  "clicks",
  "orders",
  "revenue",
  "spend",
];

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

function createQianchuanMaterialService({
  repository,
  ensureDataSheets = async () => {},
  now = () => new Date(),
}) {
  async function getRequiredSheet(id) {
    const sheetId = Number(id);
    if (!Number.isInteger(sheetId) || sheetId <= 0) {
      throw materialError("请选择有效的千川数据单");
    }
    const sheet = await repository.getQianchuanSheet(sheetId);
    if (!sheet) throw materialError("千川数据单不存在", 404);
    return sheet;
  }

  async function resolveImportContext(input = {}) {
    if (input.materialContext) return input.materialContext;

    const explicitId = Number(
      input.qianchuanDataSheetId || input.qianchuan_data_sheet_id
    );
    if (Number.isInteger(explicitId) && explicitId > 0) {
      const sheet = await getRequiredSheet(explicitId);
      return materialContextFromRow(sheet);
    }

    const rawPayload = input.rawPayload || {};
    const capturedAt =
      input.capturedAt ||
      input.uploadedAt ||
      input.finishedAt ||
      rawPayload.capturedAt ||
      rawPayload.uploadedAt ||
      rawPayload.finishedAt;
    const current = now();
    const businessDate = shanghaiDateFrom(
      input.businessDate || input.date || capturedAt,
      current
    );

    const roomName = normalizeKey(
      input.roomName || rawPayload.roomName || rawPayload.executorRoomName
    );
    const accountName = normalizeKey(
      input.accountName ||
        rawPayload.accountName ||
        rawPayload.executorAccountName
    );
    const pageAdId = extractAdId(
      input.pageUrl || rawPayload.pageUrl || rawPayload.configuredPageUrl
    );
    if (!roomName && !accountName && !pageAdId) {
      throw materialError("缺少直播间、账号或千川链接，无法匹配素材账号");
    }
    const rows = repository.listMaterialContextsByBusinessDate
      ? await repository.listMaterialContextsByBusinessDate(businessDate)
      : await (async () => {
          await ensureDataSheets(businessDate);
          return repository.listCaptureTasksByBusinessDate(businessDate);
        })();
    const candidates = rows.filter((row) => {
      if (roomName && normalizeKey(row.room_name) !== roomName) return false;
      if (accountName && normalizeKey(row.account_name) !== accountName) {
        return false;
      }
      if (pageAdId && extractAdId(row.qianchuan_url) !== pageAdId) return false;
      return true;
    });
    if (!candidates.length) {
      throw materialError("未匹配到可保存素材数据的账号开播记录", 404);
    }

    const uploadMinute = uploadMinuteInShanghai(capturedAt, current);
    const { matched, matchedWindow } = selectSheetForMaterialUpload(
      candidates,
      uploadMinute
    );
    if (matchedWindow && !windowContainsMinute(matchedWindow, uploadMinute, 5)) {
      throw materialError(
        [
          "素材采集时间不在账号开播时段内，已拒绝入库",
          `${matched.room_name || ""} / ${matched.account_name || ""}`,
          `${formatMinuteLabel(matchedWindow.startMinute)}-${formatMinuteLabel(matchedWindow.endMinute)}`,
          `采集时间 ${formatMinuteLabel(uploadMinute)}`,
        ]
          .filter(Boolean)
          .join("；"),
        409
      );
    }
    return materialContextFromRow(matched, matchedWindow);
  }

  async function saveImportedMaterials(input = {}) {
    const context = await resolveImportContext(input);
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
      throw materialError("没有可保存的素材数据");
    }
    const summary = buildBatchSummary({ items, tabType, tabSummary });
    const result = await repository.createBatchWithItems({
      qianchuanDataSheetId: context.qianchuanDataSheetId,
      liveDataSheetId: context.liveDataSheetId,
      captureTaskId: input.captureTaskId || null,
      executorCaptureTaskId: input.executorCaptureTaskId || null,
      businessDate: context.businessDate,
      roomName: context.roomName,
      hostName: context.hostName,
      accountName: context.accountName,
      operatorName: context.operatorName,
      tabType,
      source,
      summary,
      items,
      rawPayload: {
        importedAt: now().toISOString(),
        ...(input.rawPayload || {}),
        rawRecordCount: rawRecords.length,
        tabSummary,
        materialMatch: context.rawMatch,
      },
    });

    return {
      batch: serializeBatch(result.batch),
      items: result.items.map(serializeItem),
    };
  }

  return {
    async listCaptureTasks(value) {
      const businessDate = normalizeBusinessDate(value, now);
      await ensureDataSheets(businessDate);
      const rows = await repository.listCaptureTasksByBusinessDate(businessDate);
      return {
        businessDate,
        tasks: rows.map(serializeMaterialTask),
      };
    },

    async listBySheetId(qianchuanDataSheetId) {
      await getRequiredSheet(qianchuanDataSheetId);
      const result = await repository.listBySheetId(qianchuanDataSheetId);
      return {
        batches: result.batches.map(serializeBatch),
        items: result.items.map(serializeItem),
      };
    },

    async listAssets(input = {}) {
      const scope = normalizeScope(input, now);
      const result = await repository.listByScope(scope);
      const batches = result.batches.map(serializeBatch);
      const items = result.items.map(serializeItem);
      const assetRows = buildAssetRows(items);
      let sharePoolRows = assetRows;
      if (scope.tabType !== "all") {
        const poolResult = await repository.listByScope({
          ...scope,
          tabType: "all",
        });
        sharePoolRows = buildAssetRows(poolResult.items.map(serializeItem));
      }
      const assets = applyAssetPoolShares(assetRows, sharePoolRows);
      const trendPoints = buildTrendPoints(batches);
      return {
        scope,
        summary: buildScopeSummary(assets, trendPoints),
        trendPoints,
        assets,
        liveRoomAssets: assets.filter((asset) => asset.assetType === "live_room"),
        videoAssets: assets.filter((asset) => asset.assetType === "video"),
        aigcAssets: assets.filter((asset) => asset.assetType === "aigc"),
      };
    },

    async saveMaterialLink(input = {}) {
      const roomName = String(input.roomName || "").trim();
      const accountName = String(input.accountName || "").trim();
      const qianchuanUrl = normalizeQianchuanUrl(input.qianchuanUrl);
      if (!roomName || !accountName) {
        throw materialError("直播间和账号不能为空");
      }
      const row = await repository.upsertMaterialLink({
        roomName,
        accountName,
        qianchuanUrl,
      });
      return {
        id: Number(row.id),
        roomName: row.room_name,
        accountName: row.account_name,
        qianchuanUrl: row.qianchuan_url,
        updatedAt: row.updated_at,
      };
    },

    async createCaptureTask(input = {}) {
      const sheet = await getRequiredSheet(input.qianchuanDataSheetId);
      const link = await repository.getMaterialLink({
        roomName: sheet.room_name,
        accountName: sheet.account_name,
      });
      if (!link?.qianchuan_url) {
        throw materialError("请先配置该直播间和账号对应的千川推广页链接");
      }
      const token = createToken();
      const requestedTabs = Array.isArray(input.tabs)
        ? input.tabs.map(normalizeTabType)
        : ["live_room", "video"];
      const ttlMinutes = Number(input.ttlMinutes || 120);
      const expiresAt = new Date(
        now().getTime() + Math.max(10, ttlMinutes) * 60 * 1000
      );
      const row = await repository.createCaptureTask({
        qianchuanDataSheetId: Number(sheet.id),
        tokenHash: hashToken(token),
        requestedTabs,
        expiresAt,
      });
      return {
        ...serializeTask(row, token),
        qianchuanUrl: link.qianchuan_url,
        sheet: serializeMaterialTask({
          ...sheet,
          qianchuan_url: link.qianchuan_url,
        }),
        uploadPath: `/api/qianchuan-materials/tasks/${token}/upload`,
      };
    },

    async importMaterials(input = {}) {
      const tabs = payloadTabs(input).filter(hasImportableTab);
      if (!tabs.length) throw materialError("没有可保存的素材数据");
      if (!Array.isArray(input.tabs)) return saveImportedMaterials(input);

      const materialContext = await resolveImportContext(input);
      const batches = [];
      const items = [];
      for (const tab of tabs) {
        const saved = await saveImportedMaterials({
          ...input,
          ...tab,
          materialContext,
          source: input.source || "extension",
          rawPayload: {
            ...(input.rawPayload || {}),
            ...(tab.rawPayload || {}),
            tabType: tab.tabType,
            tabMeta: tab.meta || {},
            tabSummary: extractTabSummary(tab),
          },
        });
        batches.push(saved.batch);
        items.push(...saved.items);
      }
      return {
        qianchuanDataSheetId: null,
        materialContext,
        batches,
        items,
      };
    },

    async uploadByToken(token, input = {}) {
      if (!token) throw materialError("缺少抓取任务 token", 401);
      const task = await repository.getCaptureTaskByTokenHash(hashToken(token));
      if (!task) throw materialError("抓取任务不存在或 token 无效", 404);
      if (new Date(task.expires_at).getTime() < now().getTime()) {
        throw materialError("抓取任务已过期，请重新生成", 410);
      }
      if (!["pending", "completed"].includes(task.status)) {
        throw materialError("抓取任务不可继续上传，请重新生成", 409);
      }

      try {
        const batches = [];
        for (const tab of payloadTabs(input)) {
          const saved = await saveImportedMaterials({
            ...tab,
            qianchuanDataSheetId: Number(task.qianchuan_data_sheet_id),
            captureTaskId: Number(task.id),
            source: "extension",
            rawPayload: tab.rawPayload || tab,
          });
          batches.push(saved.batch);
        }
        const updatedTask = await repository.markCaptureTaskCompleted(task.id);
        return {
          task: serializeTask(updatedTask),
          batches,
        };
      } catch (error) {
        await repository.markCaptureTaskFailed(task.id, error.message);
        throw error;
      }
    },
  };
}

module.exports = {
  createQianchuanMaterialService,
  materialError,
};
