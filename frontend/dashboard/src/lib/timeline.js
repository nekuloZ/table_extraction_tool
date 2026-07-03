export const DAY_MINUTES = 24 * 60;
export const SNAP_MINUTES = 30;
export const MAGNET_MINUTES = 60;
export const MAGNET_THRESHOLD_MINUTES = 16;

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

function durationFor(entry) {
  return Number(entry.endMinute) - Number(entry.startMinute);
}

function rangeFromAbsoluteStart(entry, start) {
  return {
    start,
    end: start + durationFor(entry),
  };
}

function placementKey(entry) {
  return String(entry.id ?? entry.previewKey ?? entry.key);
}

function candidateRange(candidate) {
  return {
    entry: candidate,
    key: placementKey(candidate),
    roomName: candidate.roomName,
    range: rangeFor(candidate),
  };
}

function sortByAbsoluteStart(left, right) {
  return (
    absoluteMinute(left) - absoluteMinute(right) ||
    Number(left.id || 0) - Number(right.id || 0)
  );
}

export function moveEntriesInWeek(entries, deltaMinutes, deltaDays = 0) {
  if (!entries.length) return [];
  const starts = entries.map((entry) => Number(entry.startMinute));
  const snappedDelta =
    Math.round(Number(deltaMinutes) / SNAP_MINUTES) * SNAP_MINUTES;
  const maximumDelta = Math.max(
    0,
    DAY_MINUTES - SNAP_MINUTES - Math.max(...starts)
  );
  const sharedDelta = clamp(
    snappedDelta,
    -Math.min(...starts),
    maximumDelta
  );

  return entries.map((entry) => ({
    ...entry,
    scheduleDate: addDays(entry.scheduleDate, deltaDays),
    startMinute: Number(entry.startMinute) + sharedDelta,
    endMinute: Number(entry.endMinute) + sharedDelta,
  }));
}

function reflowAgainstPinnedEntries(existingEntries, pinnedEntries) {
  const pinnedKeys = new Set(pinnedEntries.map(placementKey));
  const pinnedRanges = pinnedEntries.map(candidateRange);
  const placedRanges = [];
  const shiftedEntries = [];

  const existingCandidates = existingEntries
    .filter((entry) => !pinnedKeys.has(placementKey(entry)))
    .filter((entry) =>
      pinnedEntries.some((pinned) => pinned.roomName === entry.roomName)
    )
    .sort(sortByAbsoluteStart);

  for (const entry of existingCandidates) {
    let start = absoluteMinute(entry);
    const blockers = [
      ...pinnedRanges.filter((item) => item.roomName === entry.roomName),
      ...placedRanges.filter((item) => item.roomName === entry.roomName),
    ];

    while (true) {
      const range = rangeFromAbsoluteStart(entry, start);
      const overlapping = blockers.filter((blocker) =>
        rangesOverlap(range, blocker.range)
      );
      if (!overlapping.length) break;
      start = Math.max(...overlapping.map((blocker) => blocker.range.end));
    }

    const placed = entryFromAbsoluteStart(entry, start);
    const placedRange = {
      entry: placed,
      key: placementKey(placed),
      roomName: placed.roomName,
      range: rangeFor(placed),
    };
    placedRanges.push(placedRange);
    blockers.push(placedRange);

    if (!samePlacement(entry, placed)) {
      shiftedEntries.push(placed);
    }
  }

  return {
    pinnedEntries,
    shiftedEntries,
    changedEntries: [...pinnedEntries, ...shiftedEntries],
    entries: [...shiftedEntries].sort(
      (left, right) => absoluteMinute(right) - absoluteMinute(left)
    ),
  };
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

export function anchorOverlapsEntry(anchor, existingEntries, { roomName } = {}) {
  if (!anchor) return false;
  const targetRoom = roomName || anchor.roomName;
  const anchorAbsolute = absoluteMinute({
    scheduleDate: anchor.date,
    startMinute: anchor.minute,
  });
  return existingEntries
    .filter((entry) => entry.roomName === targetRoom)
    .some((entry) => {
      const range = rangeFor(entry);
      return range.start <= anchorAbsolute && anchorAbsolute < range.end;
    });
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

export function reflowCopiedEntries(
  template,
  anchor,
  existingEntries,
  { roomName } = {}
) {
  if (!template || !anchor) {
    return {
      blockedReason: "missing_anchor",
      createdEntries: [],
      shiftedEntries: [],
      previewEntries: [],
      updateEntries: [],
    };
  }

  if (anchorOverlapsEntry(anchor, existingEntries, { roomName })) {
    return {
      blockedReason: "target_occupied",
      createdEntries: [],
      shiftedEntries: [],
      previewEntries: [],
      updateEntries: [],
    };
  }

  const createdEntries = placeTemplateAtAnchor(template, anchor, { roomName });
  const reflow = reflowAgainstPinnedEntries(existingEntries, createdEntries);
  return {
    blockedReason: null,
    createdEntries,
    shiftedEntries: reflow.shiftedEntries,
    previewEntries: [
      ...createdEntries.map((entry) => ({
        ...entry,
        previewKind: "copy",
      })),
      ...reflow.shiftedEntries.map((entry) => ({
        ...entry,
        previewKind: "shifted",
      })),
    ],
    updateEntries: reflow.entries,
  };
}

export function reflowResizedEntry(entries, targetId, resizedEntry) {
  const target = entries.find((entry) => String(entry.id) === String(targetId));
  if (!target || !resizedEntry) {
    return {
      entries: [],
      changedEntries: [],
      resizedEntry: null,
      shiftedEntries: [],
    };
  }

  const nextEntry = {
    ...target,
    ...resizedEntry,
    id: target.id,
    roomName: target.roomName,
  };
  const reflow = reflowAgainstPinnedEntries(entries, [nextEntry]);
  const changedTarget = !samePlacement(target, nextEntry);
  return {
    entries: [...reflow.entries, ...(changedTarget ? [nextEntry] : [])],
    changedEntries: [
      ...(changedTarget ? [nextEntry] : []),
      ...reflow.shiftedEntries,
    ],
    resizedEntry: nextEntry,
    shiftedEntries: reflow.shiftedEntries,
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
        originalStartMinute: Number(entry.startMinute),
        originalEndMinute: Number(entry.endMinute),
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
