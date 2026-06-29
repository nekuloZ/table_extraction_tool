export const DAY_MINUTES = 24 * 60;
export const SNAP_MINUTES = 5;

export function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

export function snapMinute(value, step = SNAP_MINUTES) {
  return clamp(Math.round(Number(value) / step) * step, 0, DAY_MINUTES);
}

export function entryLayout(entry) {
  return {
    topPercent: (Number(entry.startMinute) / DAY_MINUTES) * 100,
    heightPercent:
      ((Number(entry.endMinute) - Number(entry.startMinute)) / DAY_MINUTES) *
      100,
  };
}

export function pointerMinute(clientY, rect) {
  if (!rect?.height) return 0;
  return snapMinute(((clientY - rect.top) / rect.height) * DAY_MINUTES);
}

export function addDays(dateText, days) {
  const date = new Date(`${dateText}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + Number(days));
  return date.toISOString().slice(0, 10);
}

export function moveEntriesInWeek(entries, deltaMinutes, deltaDays = 0) {
  if (!entries.length) return [];
  const starts = entries.map((entry) => Number(entry.startMinute));
  const snappedDelta =
    Math.round(Number(deltaMinutes) / SNAP_MINUTES) * SNAP_MINUTES;
  const sharedDelta = clamp(
    snappedDelta,
    -Math.min(...starts),
    DAY_MINUTES - SNAP_MINUTES - Math.max(...starts)
  );

  return entries.map((entry) => ({
    ...entry,
    scheduleDate: addDays(entry.scheduleDate, deltaDays),
    startMinute: Number(entry.startMinute) + sharedDelta,
    endMinute: Number(entry.endMinute) + sharedDelta,
  }));
}

export function copyEntriesToDayOffset(entries, dayOffset) {
  return entries.map((entry) => {
    const { id, createdAt, updatedAt, ...copy } = entry;
    return {
      ...copy,
      scheduleDate: addDays(entry.scheduleDate, dayOffset),
      hostNames: [...(entry.hostNames || [])],
    };
  });
}

export function copyEntriesToDate(
  entries,
  targetDate,
  { roomName, preserveDayOffset = true } = {}
) {
  if (!entries.length) return [];
  const anchorDate = entries
    .map((entry) => entry.scheduleDate)
    .sort((left, right) => left.localeCompare(right))[0];

  return entries.map((entry) => {
    const { id, createdAt, updatedAt, ...copy } = entry;
    const offset = preserveDayOffset
      ? dateOffset(entry.scheduleDate, anchorDate)
      : 0;
    return {
      ...copy,
      scheduleDate: addDays(targetDate, offset),
      roomName: roomName || copy.roomName,
      hostNames: [...(entry.hostNames || [])],
    };
  });
}

export function rectanglesIntersect(first, second) {
  return !(
    first.right < second.left ||
    first.left > second.right ||
    first.bottom < second.top ||
    first.top > second.bottom
  );
}

export function dateOffset(dateText, weekStart) {
  const date = new Date(`${dateText}T12:00:00Z`);
  const start = new Date(`${weekStart}T12:00:00Z`);
  return Math.round((date - start) / 86_400_000);
}

export function splitEntryForWeek(entry, weekStart) {
  const startDay = dateOffset(entry.scheduleDate, weekStart);
  const segments = [];
  let remainingEnd = Number(entry.endMinute);
  let dayOffset = 0;
  let segmentStart = Number(entry.startMinute);

  while (remainingEnd > dayOffset * DAY_MINUTES) {
    const dayIndex = startDay + dayOffset;
    const localEnd = Math.min(
      DAY_MINUTES,
      remainingEnd - dayOffset * DAY_MINUTES
    );
    if (dayIndex >= 0 && dayIndex < 7 && localEnd > segmentStart) {
      segments.push({
        ...entry,
        dayIndex,
        startMinute: segmentStart,
        endMinute: localEnd,
        continuation: dayOffset > 0,
        segmentOffset: dayOffset,
        isFirstSegment: dayOffset === 0,
        isLastSegment: localEnd === remainingEnd - dayOffset * DAY_MINUTES,
        segmentKey: `${entry.id}-${dayIndex}-${dayOffset}`,
      });
    }
    dayOffset += 1;
    segmentStart = 0;
    if (dayOffset > 1) break;
  }
  return segments;
}
