(function attachScheduleTimeline(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.ScheduleTimeline = api;
  }
})(typeof globalThis === "object" ? globalThis : this, function createTimelineApi() {
  const DAY_MINUTES = 24 * 60;
  const MIN_DURATION = 30;
  const SNAP_MINUTES = 5;

  function clamp(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, value));
  }

  function snapMinute(value, step = SNAP_MINUTES) {
    return clamp(Math.round(Number(value) / step) * step, 0, DAY_MINUTES);
  }

  function entryLayout(entry) {
    return {
      topPercent: (Number(entry.startMinute) / DAY_MINUTES) * 100,
      heightPercent:
        ((Number(entry.endMinute) - Number(entry.startMinute)) / DAY_MINUTES) *
        100,
    };
  }

  function pointerMinute(clientY, rect) {
    if (!rect?.height) return 0;
    return snapMinute(((clientY - rect.top) / rect.height) * DAY_MINUTES);
  }

  function moveEntry(entry, deltaMinutes) {
    const duration = entry.endMinute - entry.startMinute;
    const startMinute = clamp(
      snapMinute(entry.startMinute + deltaMinutes),
      0,
      DAY_MINUTES - duration
    );
    return {
      ...entry,
      startMinute,
      endMinute: startMinute + duration,
    };
  }

  function resizeEntry(entry, edge, minute) {
    const snapped = snapMinute(minute);
    if (edge === "start") {
      return {
        ...entry,
        startMinute: clamp(
          snapped,
          0,
          entry.endMinute - MIN_DURATION
        ),
      };
    }
    return {
      ...entry,
      endMinute: clamp(
        snapped,
        entry.startMinute + MIN_DURATION,
        DAY_MINUTES
      ),
    };
  }

  function snapMinuteInRange(value, minimum, maximum) {
    return clamp(
      Math.round(Number(value) / SNAP_MINUTES) * SNAP_MINUTES,
      minimum,
      maximum
    );
  }

  function moveEntryInWeek(entry, deltaMinutes) {
    const duration = Number(entry.endMinute) - Number(entry.startMinute);
    const startMinute = snapMinuteInRange(
      Number(entry.startMinute) + Number(deltaMinutes),
      0,
      DAY_MINUTES - SNAP_MINUTES
    );
    return {
      ...entry,
      startMinute,
      endMinute: startMinute + duration,
    };
  }

  function resizeEntryInWeek(entry, edge, minute) {
    if (edge === "start") {
      return {
        ...entry,
        startMinute: snapMinuteInRange(
          minute,
          0,
          Math.min(DAY_MINUTES - SNAP_MINUTES, entry.endMinute - MIN_DURATION)
        ),
      };
    }
    return {
      ...entry,
      endMinute: snapMinuteInRange(
        minute,
        entry.startMinute + MIN_DURATION,
        Math.min(DAY_MINUTES * 2, entry.startMinute + DAY_MINUTES)
      ),
    };
  }

  function dateOffset(dateText, weekStart) {
    const date = new Date(`${dateText}T12:00:00Z`);
    const start = new Date(`${weekStart}T12:00:00Z`);
    return Math.round((date - start) / 86_400_000);
  }

  function splitEntryForWeek(entry, weekStart) {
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
          isLastSegment:
            localEnd === remainingEnd - dayOffset * DAY_MINUTES,
          segmentKey: `${entry.id}-${dayIndex}-${dayOffset}`,
        });
      }
      dayOffset += 1;
      segmentStart = 0;
      if (dayOffset > 1) break;
    }
    return segments;
  }

  return {
    DAY_MINUTES,
    MIN_DURATION,
    SNAP_MINUTES,
    clamp,
    entryLayout,
    moveEntry,
    moveEntryInWeek,
    pointerMinute,
    resizeEntry,
    resizeEntryInWeek,
    snapMinute,
    splitEntryForWeek,
  };
});
