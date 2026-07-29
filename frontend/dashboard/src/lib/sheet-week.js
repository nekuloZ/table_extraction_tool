import { addDays, weekStart } from "./date.js";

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
