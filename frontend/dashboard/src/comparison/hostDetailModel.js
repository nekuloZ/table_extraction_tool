import { adaptSheetToComparisonRow } from "./api.js";
import { enrichAnomalyFields, finiteNumber } from "./anomalyRules.js";

export const ACCOUNT_ORDER = ["大号", "小号"];

export function statusLabel(status) {
  return {
    pending: "待上传",
    processing: "识别中",
    needs_review: "待确认",
    waiting_predecessor: "等待前序",
    completed: "已确认",
    not_started: "未开播",
    failed: "识别失败",
  }[status] || status || "—";
}

export function compareHostDetailRows(left, right) {
  const dateCompare = String(right.businessDate || "").localeCompare(
    String(left.businessDate || "")
  );
  if (dateCompare !== 0) return dateCompare;
  return Number(right.startMinute || 0) - Number(left.startMinute || 0);
}

export function buildHostDetailRows(sheets) {
  return (sheets || [])
    .map((sheet) => {
      const row = adaptSheetToComparisonRow(sheet, `host-${sheet.hostName}`);
      const enrichedRow = {
        ...row,
        key: `host-session-${sheet.id}`,
        operatorName: sheet.operatorName || sheet.operator_name || "—",
        productName: sheet.productName || sheet.product_name || "—",
        status: sheet.status || "pending",
        statusLabel: statusLabel(sheet.status),
        notStartedReason: sheet.notStartedReason || sheet.not_started_reason || "",
      };
      return enrichAnomalyFields(enrichedRow);
    })
    .sort(compareHostDetailRows);
}

export function filterHostDetailRows(
  rows = [],
  { roomName = "", accountName = "" } = {}
) {
  return rows.filter(
    (row) =>
      (!roomName || row.roomName === roomName) &&
      (!accountName || row.accountName === accountName)
  );
}

export function sumRows(rows, key) {
  let total = 0;
  let hasValue = false;
  for (const row of rows) {
    const value = finiteNumber(row[key]);
    if (value === null) continue;
    total += value;
    hasValue = true;
  }
  return hasValue ? total : null;
}

export function divide(numerator, denominator, multiplier = 1) {
  if (
    !Number.isFinite(numerator) ||
    !Number.isFinite(denominator) ||
    denominator === 0
  ) {
    return null;
  }
  return (numerator / denominator) * multiplier;
}

export function buildHostSummary(rows) {
  const includedRows = rows.filter((row) => !row.isAnomaly);
  const gmv = sumRows(includedRows, "gmv");
  const netRevenue = sumRows(includedRows, "netRevenue");
  const spend = sumRows(includedRows, "qianchuanSpend");
  const refundAmount = sumRows(includedRows, "refundAmount");
  const dealPeople = sumRows(includedRows, "dealPeople");
  const dealItems = sumRows(includedRows, "dealItems");
  const cumulativeViewers = sumRows(includedRows, "cumulativeViewers");
  const exposureCount = sumRows(includedRows, "exposureCount");

  return {
    includedCount: includedRows.length,
    excludedCount: rows.length - includedRows.length,
    gmv,
    netRevenue,
    spend,
    paymentRoi: divide(gmv, spend),
    returnRate: divide(refundAmount, gmv, 100),
    netRevenueRoi: divide(netRevenue, spend),
    dealPeople,
    dealItems,
    cumulativeViewers,
    exposureCount,
    exposureEntryRate: divide(cumulativeViewers, exposureCount, 100),
    viewConversionRate: divide(dealPeople, cumulativeViewers, 100),
    averageOrderValue: divide(gmv, dealPeople),
  };
}

export function buildHostActivitySummary(rows) {
  const liveRows = rows.filter((row) => row.status !== "not_started");
  const liveDays = new Set(
    liveRows
      .map((row) => row.businessDate)
      .filter((date) => date && date !== "—")
  );
  return {
    liveDayCount: liveDays.size,
    liveSessionCount: liveRows.length,
    durationHours: sumRows(liveRows, "durationHours") || 0,
  };
}

export function formatDurationHours(hours) {
  if (!Number.isFinite(Number(hours)) || Number(hours) <= 0) return "0小时";
  const totalMinutes = Math.round(Number(hours) * 60);
  const wholeHours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (wholeHours && minutes) return `${wholeHours}小时${minutes}分钟`;
  if (wholeHours) return `${wholeHours}小时`;
  return `${minutes}分钟`;
}

function accountSortValue(accountName) {
  const index = ACCOUNT_ORDER.indexOf(accountName);
  return index === -1 ? ACCOUNT_ORDER.length : index;
}

export function buildHostAccountSummaries(rows) {
  const groups = new Map();
  for (const row of rows) {
    const accountName = row.accountName || "未填写";
    if (!groups.has(accountName)) {
      groups.set(accountName, []);
    }
    groups.get(accountName).push(row);
  }

  return [...groups.entries()]
    .sort(
      ([leftName], [rightName]) =>
        accountSortValue(leftName) - accountSortValue(rightName) ||
        leftName.localeCompare(rightName, "zh-CN")
    )
    .map(([accountName, accountRows]) => ({
      accountName,
      ...buildHostSummary(accountRows),
    }));
}
