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

  function copyEntryAt(entry, target) {
    const duration = Number(entry.endMinute) - Number(entry.startMinute);
    const startMinute = clamp(
      snapMinute(target.startMinute),
      0,
      DAY_MINUTES - duration
    );
    return {
      scheduleDate: target.scheduleDate,
      roomName: target.roomName,
      startMinute,
      endMinute: startMinute + duration,
      hostNames: [...(entry.hostNames || [])],
      accountName: entry.accountName || "",
      operatorName: entry.operatorName || "",
      notes: entry.notes || "",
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

  return {
    DAY_MINUTES,
    MIN_DURATION,
    SNAP_MINUTES,
    clamp,
    copyEntryAt,
    entryLayout,
    moveEntry,
    pointerMinute,
    resizeEntry,
    snapMinute,
  };
});
