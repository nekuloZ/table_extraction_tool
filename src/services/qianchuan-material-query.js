const { deriveMaterialMetrics } = require("../domain/qianchuan-materials");
const { normalizeTabType } = require("./qianchuan-material-import");
const {
  applyAssetPoolShares,
  buildAssetRows,
  buildScopeSummary,
  buildTrendPoints,
} = require("./qianchuan-material-analytics");

function dateText(value) {
  if (!value) return "";
  if (typeof value === "string") return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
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

  if (tabType === "aigc" && !materialId) {
    return {
      assetType: "aigc",
      assetKey: `aigc:${roomKey}:${accountKey}`,
      assetLabel: "AIGC素材",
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
    capturedAt: row.captured_at || row.created_at || null,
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

function serializeTabSnapshot(row) {
  return {
    ...serializeItem({
      ...row,
      material_id: null,
      title: row.title || "",
      raw_row: row.raw_row || row.raw_summary || {},
    }),
    totalItems: Number(row.total_items || 0),
    summary: {
      totalItems: Number(row.total_items || 0),
      totalImpressions: numberOrNull(row.impressions),
      totalClicks: numberOrNull(row.clicks),
      totalOrders: numberOrNull(row.orders),
      totalRevenue: numberOrNull(row.revenue),
      totalSpend: numberOrNull(row.spend),
      payRoi: numberOrNull(row.pay_roi),
    },
    rawSummary: row.raw_summary || {},
  };
}

function shiftDate(value, days) {
  const date = new Date(`${dateText(value)}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function normalizeAssetScope(input = {}, now) {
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

function buildMaterialAssetsResponse({ scope, result, poolResult = null }) {
  const batches = result.batches.map(serializeBatch);
  const tabSnapshots = (result.tabSnapshots || []).map(serializeTabSnapshot);
  const tabSummaryItems = tabSnapshots.filter(
    (snapshot) => snapshot.tabType === "live_room" || snapshot.tabType === "aigc"
  );
  const assetItems = (result.assetSnapshots || result.items || []).map(serializeItem);
  const items = [...tabSummaryItems, ...assetItems];
  const assetRows = buildAssetRows(items);
  const sharePoolRows = poolResult
    ? buildAssetRows([
        ...(poolResult.tabSnapshots || [])
          .map(serializeTabSnapshot)
          .filter(
            (snapshot) =>
              snapshot.tabType === "live_room" || snapshot.tabType === "aigc"
          ),
        ...((poolResult.assetSnapshots || poolResult.items || []).map(
          serializeItem
        )),
      ])
    : assetRows;
  const assets = applyAssetPoolShares(assetRows, sharePoolRows);
  const trendPoints = buildTrendPoints(tabSnapshots);
  return {
    scope,
    batches,
    tabSnapshots,
    summary: buildScopeSummary(assets, trendPoints),
    trendPoints,
    assets,
    liveRoomAssets: assets.filter((asset) => asset.assetType === "live_room"),
    videoAssets: assets.filter((asset) => asset.assetType === "video"),
    aigcAssets: assets.filter((asset) => asset.assetType === "aigc"),
  };
}

module.exports = {
  buildMaterialAssetsResponse,
  normalizeAssetScope,
  serializeBatch,
  serializeItem,
};
