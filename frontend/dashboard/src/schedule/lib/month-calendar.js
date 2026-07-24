import { addDays, monthStart, weekStart } from "../../lib/date.js";

export function buildMonthGridDays(value) {
  const start = weekStart(monthStart(value));
  return Array.from({ length: 42 }, (_, index) => addDays(start, index));
}

export function isDateInMonth(date, value) {
  return date.slice(0, 7) === monthStart(value).slice(0, 7);
}

export function groupEntriesByScheduleDate(entries = []) {
  return entries.reduce((groups, entry) => {
    const date = String(entry.scheduleDate || "");
    if (!date) return groups;
    const current = groups.get(date) || [];
    current.push(entry);
    groups.set(date, current);
    return groups;
  }, new Map());
}
