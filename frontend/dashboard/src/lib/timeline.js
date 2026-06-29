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

function absoluteMinute(entry) {
  const date = new Date(`${entry.scheduleDate}T12:00:00Z`);
  return Math.floor(date.getTime() / 86_400_000) * DAY_MINUTES + Number(entry.startMinute);
}

function rangeFor(entry) {
  const start = absoluteMinute(entry);
  return {
    start,
    end: start + Number(entry.endMinute) - Number(entry.startMinute),
  };
}

function rangesOverlap(first, second) {
  return first.start < second.end && second.start < first.end;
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

export function createClipboardTemplate(entries) {
  if (!entries.length) return null;
  const sorted = [...entries].sort((left, right) => {
    const byTime = absoluteMinute(left) - absoluteMinute(right);
    if (byTime !== 0) return byTime;
    return Number(left.id || 0) - Number(right.id || 0);
  });
  const anchor = sorted[0];
  const anchorStart = absoluteMinute(anchor);

  return {
    anchor: {
      scheduleDate: anchor.scheduleDate,
      startMinute: Number(anchor.startMinute),
      roomName: anchor.roomName,
    },
    count: sorted.length,
    blocks: sorted.map((entry, index) => ({
      key: `${entry.id || "copy"}-${index}`,
      startOffset: absoluteMinute(entry) - anchorStart,
      duration: Number(entry.endMinute) - Number(entry.startMinute),
      roomName: entry.roomName,
      hostNames: [...(entry.hostNames || [])],
      accountName: entry.accountName || "",
      operatorName: entry.operatorName || "",
      notes: entry.notes || "",
      source: entry.source || "manual",
    })),
  };
}

export function placeTemplateAtAnchor(template, anchor, { roomName } = {}) {
  if (!template || !anchor) return [];
  return template.blocks.map((block, index) => {
    const absoluteStart = Number(anchor.minute) + Number(block.startOffset);
    const dayOffset = Math.floor(absoluteStart / DAY_MINUTES);
    const startMinute =
      ((absoluteStart % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
    return {
      previewKey: `preview-${index}`,
      scheduleDate: addDays(anchor.date, dayOffset),
      roomName: roomName || anchor.roomName || block.roomName,
      startMinute,
      endMinute: startMinute + Number(block.duration),
      hostNames: [...(block.hostNames || [])],
      accountName: block.accountName || "",
      operatorName: block.operatorName || "",
      notes: block.notes || "",
      source: "manual",
    };
  });
}

export function detectEntryConflicts(candidates, existingEntries) {
  return candidates.map((candidate) => {
    const candidateRange = rangeFor(candidate);
    const conflicts = existingEntries
      .filter((entry) => entry.roomName === candidate.roomName)
      .filter((entry) => rangesOverlap(candidateRange, rangeFor(entry)))
      .map((entry) => entry.id);
    return {
      ...candidate,
      conflicts,
      hasConflict: conflicts.length > 0,
    };
  });
}

export function createPastePreview(
  template,
  anchor,
  { roomName, existingEntries = [] } = {}
) {
  const entries = detectEntryConflicts(
    placeTemplateAtAnchor(template, anchor, { roomName }),
    existingEntries
  );
  return {
    anchor,
    entries,
    count: entries.length,
    hasConflict: entries.some((entry) => entry.hasConflict),
  };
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
