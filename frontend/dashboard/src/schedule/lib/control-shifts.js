import { minuteLabel } from "@/lib/date";

export function controlShiftDetails(report) {
  return report?.status === "scheduled" && report.shift ? report.shift : null;
}

export function indexControlShifts(reports = []) {
  return reports.reduce((index, report) => {
    const shift = controlShiftDetails(report);
    if (shift && report?.date) index.set(report.date, shift);
    return index;
  }, new Map());
}

export function controlShiftMinuteLabel(minute) {
  const value = Number(minute);
  if (!Number.isFinite(value)) return "";
  const dayOffset = Math.floor(value / 1440);
  const label = minuteLabel(value % 1440, { compact: true });
  return dayOffset > 0 ? `次日 ${label}` : label;
}

export function controlShiftLabel(shift) {
  if (!shift) return "";
  return `早班 ${shift.earlyOperator} · ${controlShiftMinuteLabel(
    shift.startMinute
  )}–${controlShiftMinuteLabel(shift.handoffMinute)}｜晚班 ${
    shift.lateOperator
  } · ${controlShiftMinuteLabel(shift.handoffMinute)}–${controlShiftMinuteLabel(
    shift.endMinute
  )}`;
}
