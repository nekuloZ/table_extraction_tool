import {
  addDays,
  DAY_MINUTES,
  shanghaiDate,
  shanghaiMinuteOfDay,
} from "../lib/date.js";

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
