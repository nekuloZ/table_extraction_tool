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
