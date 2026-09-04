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

export const DATA_SHEET_TIMELINE_AXIS = Object.freeze({
  startMinute: 6 * 60,
  endMinute: 26 * 60,
});

export const DATA_SHEET_TIMELINE_TICKS = Object.freeze(
  Array.from(
    {
      length:
        (DATA_SHEET_TIMELINE_AXIS.endMinute - DATA_SHEET_TIMELINE_AXIS.startMinute) / 15 + 1,
    },
    (_, index) => DATA_SHEET_TIMELINE_AXIS.startMinute + index * 15
  )
);

export const DATA_SHEET_TIMELINE_LABEL_TICKS = Object.freeze(
  DATA_SHEET_TIMELINE_TICKS.filter((minute) => (minute - DATA_SHEET_TIMELINE_AXIS.startMinute) % 120 === 0)
);

export function timelinePosition(minute, axis = DATA_SHEET_TIMELINE_AXIS) {
  const value = Number(minute);
  const start = Number(axis?.startMinute);
  const end = Number(axis?.endMinute);
  if (!Number.isFinite(value) || !Number.isFinite(start) || !Number.isFinite(end)) {
    return null;
  }
  if (end <= start || value < start || value > end) return null;
  return ((value - start) / (end - start)) * 100;
}

export function buildSheetTimelinePlacement(sheet = {}, axis = DATA_SHEET_TIMELINE_AXIS) {
  const start = Number(sheet.startMinute);
  const end = Number(sheet.endMinute);
  const startPosition = timelinePosition(start, axis);
  const endPosition = timelinePosition(end, axis);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return { kind: "status", label: "时段无效" };
  }
  if (startPosition === null || endPosition === null) {
    return { kind: "status", label: "超出展示范围" };
  }
  return {
    kind: "proportional",
    left: startPosition,
    width: Math.max(0.75, endPosition - startPosition),
  };
}

export function currentTimelineMinute(
  businessDate,
  now = new Date(),
  axis = DATA_SHEET_TIMELINE_AXIS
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
