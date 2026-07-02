export const DAY_MINUTES = 24 * 60;
export const SNAP_MINUTES = 5;
export const MAGNET_MINUTES = 15;
export const MAGNET_THRESHOLD_MINUTES = 4;

export function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

export function snapMinute(value, step = SNAP_MINUTES) {
  return clamp(Math.round(Number(value) / step) * step, 0, DAY_MINUTES);
}

export function magnetMinute(
  value,
  {
    step = SNAP_MINUTES,
    magnetStep = MAGNET_MINUTES,
    threshold = MAGNET_THRESHOLD_MINUTES,
  } = {}
) {
  const minute = Number(value);
  const snapped = snapMinute(minute, step);
  const magnet = snapMinute(minute, magnetStep);
  if (Math.abs(minute - magnet) <= threshold) {
    return magnet;
  }
  return snapped;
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

function dateFromAbsoluteMinute(value) {
  const dayNumber = Math.floor(Number(value) / DAY_MINUTES);
  return new Date(dayNumber * 86_400_000).toISOString().slice(0, 10);
}

function localMinuteFromAbsolute(value) {
  return ((Number(value) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
}

function entryFromAbsoluteStart(entry, absoluteStart) {
  const duration = Number(entry.endMinute) - Number(entry.startMinute);
  const startMinute = localMinuteFromAbsolute(absoluteStart);
  return {
    ...entry,
    scheduleDate: dateFromAbsoluteMinute(absoluteStart),
    startMinute,
    endMinute: startMinute + duration,
  };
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

function samePlacement(first, second) {
  return (
    first.scheduleDate === second.scheduleDate &&
    Number(first.startMinute) === Number(second.startMinute) &&
    Number(first.endMinute) === Number(second.endMinute) &&
    first.roomName === second.roomName
  );
}

function sortForReflow(left, right, direction, targetIds) {
  const byStart = absoluteMinute(left) - absoluteMinute(right);
  if (byStart !== 0) return direction >= 0 ? byStart : -byStart;
  const leftIsTarget = targetIds.has(String(left.id));
  const rightIsTarget = targetIds.has(String(right.id));
  if (leftIsTarget !== rightIsTarget) return leftIsTarget ? -1 : 1;
  return Number(left.id || 0) - Number(right.id || 0);
}

function reflowRoomEntries(roomEntries, movedById, targetIds, direction) {
  const candidates = roomEntries.map((entry) => {
    const moved = movedById.get(String(entry.id));
    return moved || entry;
  });
  const ordered = [...candidates].sort((left, right) =>
    sortForReflow(left, right, direction, targetIds)
  );

  const result = new Map();
  if (direction >= 0) {
    let cursorEnd = Number.NEGATIVE_INFINITY;
    for (const entry of ordered) {
      const duration = Number(entry.endMinute) - Number(entry.startMinute);
      const isTarget = targetIds.has(String(entry.id));
      let start = absoluteMinute(entry);
      if (!isTarget && start < cursorEnd) {
        start = cursorEnd;
      }
      const placed = entryFromAbsoluteStart(entry, start);
      result.set(String(entry.id), placed);
      cursorEnd = start + duration;
    }
    return result;
  }

  let cursorStart = Number.POSITIVE_INFINITY;
  for (const entry of ordered) {
    const duration = Number(entry.endMinute) - Number(entry.startMinute);
    const isTarget = targetIds.has(String(entry.id));
    let start = absoluteMinute(entry);
    let end = start + duration;
    if (!isTarget && end > cursorStart) {
      end = cursorStart;
      start = end - duration;
    }
    const placed = entryFromAbsoluteStart(entry, start);
    result.set(String(entry.id), placed);
    cursorStart = start;
  }
  return result;
}

export function reflowMovedEntries(
  entries,
  targetIdsInput,
  deltaMinutes,
  deltaDays = 0
) {
  const targetIds = new Set(Array.from(targetIdsInput || []).map(String));
  const targets = entries.filter((entry) => targetIds.has(String(entry.id)));
  if (!targets.length) {
    return {
      entries: [],
      changedEntries: [],
      movedEntries: [],
      shiftedEntries: [],
      direction: 0,
    };
  }

  const movedEntries = moveEntriesInWeek(targets, deltaMinutes, deltaDays);
  const firstDelta =
    absoluteMinute(movedEntries[0]) - absoluteMinute(targets[0]);
  if (firstDelta === 0) {
    return {
      entries: [],
      changedEntries: [],
      movedEntries: [],
      shiftedEntries: [],
      direction: 0,
    };
  }

  const direction = firstDelta >= 0 ? 1 : -1;
  const movedById = new Map(
    movedEntries.map((entry) => [String(entry.id), entry])
  );
  const targetRooms = new Set(targets.map((entry) => entry.roomName));
  const placedById = new Map(entries.map((entry) => [String(entry.id), entry]));

  for (const roomName of targetRooms) {
    const roomEntries = entries.filter((entry) => entry.roomName === roomName);
    const roomPlaced = reflowRoomEntries(
      roomEntries,
      movedById,
      targetIds,
      direction
    );
    roomPlaced.forEach((entry, id) => {
      placedById.set(id, entry);
    });
  }

  const originalById = new Map(
    entries.map((entry) => [String(entry.id), entry])
  );
  const changedEntries = entries
    .map((entry) => placedById.get(String(entry.id)) || entry)
    .filter((entry) => {
      const original = originalById.get(String(entry.id));
      return original && !samePlacement(original, entry);
    });
  const shiftedEntries = changedEntries.filter(
    (entry) => !targetIds.has(String(entry.id))
  );
  const saveEntries = [...changedEntries].sort((left, right) => {
    const byStart = absoluteMinute(left) - absoluteMinute(right);
    return direction >= 0 ? -byStart : byStart;
  });

  return {
    entries: saveEntries,
    changedEntries,
    movedEntries: changedEntries.filter((entry) =>
      targetIds.has(String(entry.id))
    ),
    shiftedEntries,
    direction,
  };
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
