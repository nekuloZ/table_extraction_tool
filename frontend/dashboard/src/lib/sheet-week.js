import { addDays, weekStart } from "./date.js";
import { buildAccountTimelineRows, filterAccountSheets } from "../sheets/accountTimeline.js";

export function resolveWeekAccountNames(days = [], accounts = []) {
  const names = new Map(accounts.map((account) => [Number(account.id), String(account.displayName || "").trim()]));
  return days.map((day) => ({
    ...day,
    sheets: (day.sheets || []).map((sheet) => {
      const id = Number(sheet.accountId ?? sheet.account_id);
      if (!Number.isSafeInteger(id) || id <= 0) return sheet;
      return { ...sheet, accountName: names.get(id) || `账号 #${id}（名称未确认）` };
    }),
  }));
}

export function buildSheetWeekAccountTabs(days = []) {
  return buildAccountTimelineRows(days.flatMap((day) => day.sheets || [])).map((row) => ({
    key: row.accountKey,
    label: row.accountName,
    count: row.sheets.filter((sheet) => !sheet.isScheduleOrphaned).length,
  }));
}

export function filterSheetWeekByAccount(week, selectedAccountKey = "") {
  return {
    ...week,
    days: week.days.map((day) => ({
      ...day,
      // 空选择不是全部；首次加载/切换期间也不混排不同账号。
      sheets: selectedAccountKey ? [...filterAccountSheets(day.sheets || [], selectedAccountKey)]
        .sort((a, b) => Number(a.startMinute) - Number(b.startMinute) || Number(a.id) - Number(b.id)) : [],
    })),
  };
}

export function buildSheetWeekDates(value) {
  const startDate = weekStart(value);
  return Array.from({ length: 7 }, (_, index) => addDays(startDate, index));
}

export function summarizeSheetWeek(days = []) {
  const sheets = days.flatMap((day) => day.sheets || []);
  const activeSheets = sheets.filter((sheet) => !sheet.isScheduleOrphaned);
  const completedSheets = activeSheets.filter(
    (sheet) => sheet.status === "completed"
  );

  return {
    total: activeSheets.length,
    completed: completedSheets.length,
    pending: activeSheets.length - completedSheets.length,
  };
}

export function buildSheetWeekRoomTabs(days = [], selectedRoom = "") {
  const counts = new Map();
  for (const day of days) {
    for (const sheet of day.sheets || []) {
      if (!sheet.roomName) continue;
      counts.set(sheet.roomName, (counts.get(sheet.roomName) || 0) + 1);
    }
  }
  if (selectedRoom && !counts.has(selectedRoom)) {
    counts.set(selectedRoom, 0);
  }
  return [...counts.entries()].map(([roomName, count]) => ({ roomName, count }));
}

export function filterSheetWeekByRoom(days = [], roomName = "") {
  if (!roomName) return days;
  return days.map((day) => ({
    ...day,
    sheets: (day.sheets || []).filter((sheet) => sheet.roomName === roomName),
  }));
}
