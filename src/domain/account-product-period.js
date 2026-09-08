const { toShanghaiDate } = require("../db/time");

function fail(code, details = {}) {
  throw Object.assign(new Error(code), { code, ...details });
}

function normalizeProductName(value) {
  if (typeof value !== "string") fail("PRODUCT_NAME_INVALID");
  const name = value.trim();
  if (!name || [...name].length > 30) fail("PRODUCT_NAME_INVALID");
  return name;
}

function productId(value) {
  if (!["number", "string"].includes(typeof value) || !/^\d+$/.test(String(value))) fail("PRODUCT_ID_INVALID");
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) fail("PRODUCT_ID_INVALID");
  return id;
}

function dateText(value) {
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) fail("PRODUCT_PERIOD_DATE_INVALID");
    value = toShanghaiDate(value);
  }
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) {
    fail("PRODUCT_PERIOD_DATE_INVALID");
  }
  const parsed = new Date(value + "T00:00:00Z");
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    fail("PRODUCT_PERIOD_DATE_INVALID");
  }
  return value;
}

function shiftDay(date, days) {
  const value = new Date(date + "T00:00:00Z");
  value.setUTCDate(value.getUTCDate() + days);
  return dateText(value.toISOString().slice(0, 10));
}

function normalizePeriods(periods) {
  if (!Array.isArray(periods)) fail("PRODUCT_PERIODS_INVALID");
  const rows = periods.map(row => {
    const startDate = dateText(row?.startDate);
    const endDate = row?.endDate == null ? null : dateText(row.endDate);
    if (endDate !== null && endDate < startDate) fail("PRODUCT_PERIOD_RANGE_INVALID");
    return { productId: productId(row?.productId), startDate, endDate };
  }).sort((a, b) => a.startDate.localeCompare(b.startDate));
  for (let index = 1; index < rows.length; index++) {
    const previous = rows[index - 1];
    if (previous.endDate === null || previous.endDate >= rows[index].startDate) {
      fail("PRODUCT_PERIOD_OVERLAP", { conflicts: [previous, rows[index]] });
    }
  }
  return rows;
}

// 首尾包含；null 仅代表开放结束。范围外记录保持原归属，不自动填补空档。
function replaceRange(rows, startDate, endDate, nextProductId) {
  const result = [];
  for (const row of rows) {
    if ((row.endDate !== null && row.endDate < startDate) || (endDate !== null && row.startDate > endDate)) {
      result.push({ ...row });
      continue;
    }
    if (row.startDate < startDate) result.push({ ...row, endDate: shiftDay(startDate, -1) });
    if (endDate !== null && endDate !== "9999-12-31" && (row.endDate === null || row.endDate > endDate)) {
      result.push({ ...row, startDate: shiftDay(endDate, 1) });
    }
  }
  if (nextProductId !== null) result.push({ productId: nextProductId, startDate, endDate });
  return normalizePeriods(result);
}

function applyPeriodOperation(periods, operation, { today } = {}) {
  const rows = normalizePeriods(periods);
  if (!["replace", "clear", "switch", "cancel"].includes(operation?.type)) {
    fail("PRODUCT_PERIOD_OPERATION_INVALID");
  }
  const startDate = dateText(operation.startDate);
  if (operation.type === "cancel") {
    if (startDate <= dateText(today)) fail("PRODUCT_PERIOD_NOT_FUTURE");
    const index = rows.findIndex(row => row.startDate === startDate);
    if (index < 0) fail("PRODUCT_PERIOD_NOT_FOUND");
    const previous = rows[index - 1];
    if (!previous || previous.endDate === null || shiftDay(previous.endDate, 1) !== startDate) {
      fail("PRODUCT_PERIOD_NO_PREDECESSOR");
    }
    previous.endDate = rows[index + 1] ? shiftDay(rows[index + 1].startDate, -1) : null;
    rows.splice(index, 1);
    return normalizePeriods(rows);
  }
  const nextProductId = operation.type === "clear" ? null : productId(operation.productId);
  if (operation.type === "switch") {
    const conflicts = rows.filter(row => row.startDate >= startDate);
    if (conflicts.length) fail("PRODUCT_PERIOD_FUTURE_CONFLICT", { conflicts });
    return replaceRange(rows, startDate, null, nextProductId);
  }
  const endDate = dateText(operation.endDate);
  if (endDate < startDate) fail("PRODUCT_PERIOD_RANGE_INVALID");
  return replaceRange(rows, startDate, endDate, nextProductId);
}

module.exports = { normalizeProductName, normalizePeriods, applyPeriodOperation };
