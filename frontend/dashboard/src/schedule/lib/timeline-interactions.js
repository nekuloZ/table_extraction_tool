import {
  DAY_MINUTES,
  MAGNET_MINUTES,
  MAGNET_THRESHOLD_MINUTES,
  SNAP_MINUTES,
} from "../../lib/timeline.js";

export function pointDistance(first, second) {
  return Math.hypot(Number(second.x) - Number(first.x), Number(second.y) - Number(first.y));
}

export function rectFromPoints(first, second) {
  return {
    left: Math.min(first.x, second.x),
    top: Math.min(first.y, second.y),
    right: Math.max(first.x, second.x),
    bottom: Math.max(first.y, second.y),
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

function normalizeZero(value) {
  return Object.is(value, -0) ? 0 : value;
}

export function magnetDeltaMinute(value) {
  const minute = Number(value);
  const snapped = Math.round(minute / SNAP_MINUTES) * SNAP_MINUTES;
  const magnet = Math.round(minute / MAGNET_MINUTES) * MAGNET_MINUTES;
  return Math.abs(minute - magnet) <= MAGNET_THRESHOLD_MINUTES
    ? normalizeZero(magnet)
    : normalizeZero(snapped);
}

export function dragOffsetFromPointer({
  deltaX,
  deltaY,
  dayWidth,
  columnHeight,
}) {
  return {
    deltaDays: normalizeZero(Math.round(Number(deltaX) / Number(dayWidth))),
    deltaMinutes: magnetDeltaMinute(
      (Number(deltaY) / Number(columnHeight)) * DAY_MINUTES
    ),
  };
}

export function resizeEntryFromPointer({
  original,
  edge,
  currentMinute,
  previousBoundary = 0,
  minShiftMinutes = 30,
}) {
  const originalStart = Number(original.startMinute);
  const originalEnd = Number(original.endMinute);
  const nextEntry = { ...original };

  if (edge === "start") {
    nextEntry.startMinute = Math.min(
      Math.max(Number(currentMinute), Number(previousBoundary)),
      originalEnd - minShiftMinutes
    );
  } else {
    nextEntry.endMinute = Math.max(
      Number(currentMinute),
      originalStart + minShiftMinutes
    );
  }

  return nextEntry;
}

export function createPreviewFromPointer({
  dayIndex,
  startMinute,
  currentMinute,
  startPoint,
  currentPoint,
  activationDistance = 10,
}) {
  const isActive = pointDistance(startPoint, currentPoint) >= activationDistance;
  return {
    dayIndex,
    startMinute: Math.min(Number(startMinute), Number(currentMinute)),
    endMinute: Math.max(Number(startMinute), Number(currentMinute)),
    isActive,
  };
}

export function marqueePreviewFromPointer({
  startPoint,
  currentPoint,
  activationDistance = 5,
}) {
  if (pointDistance(startPoint, currentPoint) <= activationDistance) {
    return null;
  }
  return {
    rect: rectFromPoints(startPoint, currentPoint),
  };
}

export function findPreviousResizeBoundary(entries, entry) {
  const start = Number(entry.startMinute);
  const previous = entries
    .filter((item) => item.roomName === entry.roomName)
    .filter((item) => String(item.id) !== String(entry.id))
    .filter((item) => item.scheduleDate === entry.scheduleDate)
    .filter((item) => Number(item.endMinute) <= start)
    .sort((left, right) => Number(right.endMinute) - Number(left.endMinute));

  return Number(previous[0]?.endMinute || 0);
}

export function collectIntersectingSegmentIds({
  segments,
  marqueeRect,
  getSegmentRect,
}) {
  if (!marqueeRect || typeof getSegmentRect !== "function") {
    return new Set();
  }

  const selected = new Set();
  segments.forEach((segment) => {
    const rect = getSegmentRect(segment);
    if (rect && rectanglesIntersect(marqueeRect, rect)) {
      selected.add(segment.id);
    }
  });
  return selected;
}
