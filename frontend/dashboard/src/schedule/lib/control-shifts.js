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

export function controlShiftLabel(shift) {
  if (!shift) return "";
  return `早班 ${shift.earlyOperator} · ${minuteLabel(
    shift.startMinute,
    { compact: true }
  )}–${minuteLabel(shift.handoffMinute, { compact: true })}｜晚班 ${
    shift.lateOperator
  } · ${minuteLabel(shift.handoffMinute, { compact: true })}–${minuteLabel(
    shift.endMinute,
    { compact: true }
  )}`;
}
