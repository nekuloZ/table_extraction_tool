import {
  addDays,
  DAY_MINUTES,
  shanghaiDate,
  shanghaiMinuteOfDay,
} from "../lib/date.js";

function normalizedText(value) {
  return String(value || "").trim();
}

function stablePositiveId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

// accountId 是数据单的主身份。旧数据缺少 accountId 时，必须把直播间纳入
// 退回键，避免同名账号在不同直播间被错误合并。
export function accountKeyOf(sheet = {}) {
  const accountId = stablePositiveId(sheet.accountId ?? sheet.account_id);
  if (accountId !== null) return `account:${accountId}`;

  const roomId = stablePositiveId(sheet.roomId ?? sheet.room_id);
  const roomScope = roomId !== null
    ? `room:${roomId}`
    : `room-name:${normalizedText(sheet.roomName) || "unresolved"}`;
  return `legacy:${roomScope}\u0000${normalizedText(sheet.accountName) || "账号未确认"}`;
}

export function accountLabelOf(sheet = {}) {
  return normalizedText(sheet.accountName) || "账号未确认";
}

export function buildAccountTimelineRows(sheets = []) {
  const rows = new Map();
  for (const sheet of sheets) {
    const accountKey = accountKeyOf(sheet);
    const row = rows.get(accountKey) || {
      accountKey,
      accountId: stablePositiveId(sheet.accountId ?? sheet.account_id),
      accountName: accountLabelOf(sheet),
      sheets: [],
    };
    row.sheets.push(sheet);
    rows.set(accountKey, row);
  }

  return [...rows.values()]
    .map((row) => ({
      ...row,
      sheets: [...row.sheets].sort((left, right) => (
        Number(left.startMinute) - Number(right.startMinute)
        || Number(left.endMinute) - Number(right.endMinute)
        || Number(left.id) - Number(right.id)
      )),
    }))
    .sort((left, right) => (
      left.accountName.localeCompare(right.accountName, "zh-CN")
      || left.accountKey.localeCompare(right.accountKey)
    ));
}

export function filterAccountSheets(sheets = [], selectedAccountKey = "") {
  return selectedAccountKey
    ? sheets.filter((sheet) => accountKeyOf(sheet) === selectedAccountKey)
    : sheets;
}

function validMinute(value) {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && !value.trim()) return null;
  const minute = Number(value);
  // 与实际场次契约一致：当天与次日，2880 只可作为结束边界。
  return Number.isInteger(minute) && minute >= 0 && minute <= 2 * DAY_MINUTES ? minute : null;
}

function validRange(startValue, endValue) {
  const startMinute = validMinute(startValue);
  const endMinute = validMinute(endValue);
  return startMinute !== null && endMinute !== null && endMinute > startMinute
    ? { startMinute, endMinute } : null;
}

export function buildSheetTimelineAxis(sheets = []) {
  const ranges = sheets.flatMap((sheet) => {
    const actual = validRange(sheet.startMinute, sheet.endMinute);
    if (!actual) return [];
    const planned = validRange(sheet.plannedStartMinute, sheet.plannedEndMinute)
      || validRange(sheet.scheduleContext?.start_minute, sheet.scheduleContext?.end_minute);
    return planned ? [actual, planned] : [actual];
  });
  if (!ranges.length) return null;
  return {
    startMinute: Math.floor(Math.min(...ranges.map((range) => range.startMinute)) / 60) * 60,
    endMinute: Math.ceil(Math.max(...ranges.map((range) => range.endMinute)) / 60) * 60,
  };
}

export function buildSheetTimelineTicks(axis) {
  if (!validRange(axis?.startMinute, axis?.endMinute)) return { ticks: [], labelTicks: [] };
  const ticks = Array.from({ length: (axis.endMinute - axis.startMinute) / 15 + 1 },
    (_, index) => axis.startMinute + index * 15);
  const labelTicks = ticks.filter((minute) => (minute - axis.startMinute) % 120 === 0
    && minute <= axis.endMinute - 120);
  if (!labelTicks.includes(axis.startMinute)) labelTicks.unshift(axis.startMinute);
  labelTicks.push(axis.endMinute);
  return { ticks, labelTicks };
}

export function sheetTimelineMinWidth(axis) {
  // 旧布局最低 720px / 20 小时；延长时间轴时不再进一步压缩。
  return Math.max(720, ((axis?.endMinute || 0) - (axis?.startMinute || 0)) / 60 * 36);
}

export function timelinePosition(minute, axis) {
  const value = validMinute(minute);
  const start = validMinute(axis?.startMinute);
  const end = validMinute(axis?.endMinute);
  if (value === null || start === null || end === null) return null;
  if (!Number.isFinite(value) || !Number.isFinite(start) || !Number.isFinite(end)) {
    return null;
  }
  if (end <= start || value < start || value > end) return null;
  return ((value - start) / (end - start)) * 100;
}

export function buildSheetTimelinePlacement(sheet = {}, axis) {
  const range = validRange(sheet.startMinute, sheet.endMinute);
  if (!range) return { kind: "status", label: "时段待确认" };
  const { startMinute: start, endMinute: end } = range;
  const startPosition = timelinePosition(start, axis);
  const endPosition = timelinePosition(end, axis);
  if (startPosition === null || endPosition === null) {
    return { kind: "status", label: "超出展示范围" };
  }
  return {
    kind: "proportional",
    left: startPosition,
    width: endPosition - startPosition,
  };
}

export function currentTimelineMinute(
  businessDate,
  now = new Date(),
  axis
) {
  if (!businessDate) return null;
  const currentDate = shanghaiDate(now);
  const currentMinute = shanghaiMinuteOfDay(now);
  const minute = currentDate === businessDate
    ? currentMinute
    : currentDate === addDays(businessDate, 1)
      ? currentMinute + DAY_MINUTES
      : null;
  return timelinePosition(minute, axis) === null ? null : minute;
}
