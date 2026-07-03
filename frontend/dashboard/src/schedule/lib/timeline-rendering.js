import {
  minuteLabel,
  shanghaiDate,
  shanghaiMinuteOfDay,
} from "../../lib/date.js";
import {
  DAY_MINUTES,
  dateOffset,
  splitEntryForWeek,
} from "../../lib/timeline.js";

export function formatDuration(minutes) {
  const value = Number(minutes);
  if (!Number.isFinite(value) || value <= 0) return "0 分钟";
  const hours = Math.floor(value / 60);
  const rest = value % 60;
  if (!hours) return `${rest} 分钟`;
  if (!rest) return `${hours} 小时`;
  return `${hours} 小时 ${rest} 分钟`;
}

function placementMap(plan) {
  return plan
    ? new Map(plan.changedEntries.map((entry) => [String(entry.id), entry]))
    : null;
}

export function buildDisplayedSegments({
  segments,
  dragPlan = null,
  resizePlan = null,
  weekStart,
}) {
  const dragPlacementById = placementMap(dragPlan);
  const resizePlacementById = placementMap(resizePlan);

  return segments.map((segment) => {
    let previewStart = segment.startMinute;
    let previewEnd = segment.endMinute;
    let previewDay = segment.dayIndex;
    let previewDate = segment.scheduleDate;
    const dragPlacement = dragPlacementById?.get(String(segment.id));
    const resizePlacement = resizePlacementById?.get(String(segment.id));
    const operationPlacement = resizePlacement || dragPlacement;

    if (operationPlacement) {
      previewStart = Number(operationPlacement.startMinute);
      previewEnd = Number(operationPlacement.endMinute);
      previewDate = operationPlacement.scheduleDate;
      previewDay = dateOffset(operationPlacement.scheduleDate, weekStart);
    }

    return {
      ...segment,
      displayStartMinute: previewStart,
      displayEndMinute: previewEnd,
      displayDayIndex: previewDay,
      displayDate: previewDate,
    };
  });
}

export function buildPastePreviewSegments({
  pastePlan = null,
  hoverAnchor = null,
  activeRoom,
  weekStart,
  minShiftMinutes = 30,
}) {
  const previewSegments = (pastePlan?.previewEntries || []).flatMap((entry) =>
    splitEntryForWeek(
      {
        ...entry,
        id: entry.previewKey || entry.id,
      },
      weekStart
    ).map((segment) => ({
      ...segment,
      hasConflict: entry.hasConflict,
      previewKind: entry.previewKind,
    }))
  );

  const blockedPasteSegment =
    pastePlan?.blockedReason === "target_occupied" && hoverAnchor
      ? {
          previewKey: "blocked-paste-target",
          scheduleDate: hoverAnchor.date,
          roomName: activeRoom,
          startMinute: hoverAnchor.minute,
          endMinute: Math.min(hoverAnchor.minute + minShiftMinutes, DAY_MINUTES),
          hostNames: ["不能粘贴"],
          previewKind: "blocked",
        }
      : null;

  const blockedPasteSegments = blockedPasteSegment
    ? splitEntryForWeek(
        { ...blockedPasteSegment, id: blockedPasteSegment.previewKey },
        weekStart
      ).map((segment) => ({
        ...segment,
        previewKind: "blocked",
      }))
    : [];

  return {
    previewSegments,
    blockedPasteSegments,
    allPreviewSegments: [...previewSegments, ...blockedPasteSegments],
  };
}

export function findDragGuideSegment(displayedSegments, dragPreview) {
  if (!dragPreview) return null;
  return displayedSegments
    .filter((segment) => dragPreview.ids.includes(segment.id))
    .sort(
      (left, right) =>
        left.displayDayIndex - right.displayDayIndex ||
        left.displayStartMinute - right.displayStartMinute
    )[0] || null;
}

export function findResizeGuideSegment(displayedSegments, resizePreview) {
  if (!resizePreview) return null;
  return (
    displayedSegments.find(
      (segment) => String(segment.id) === String(resizePreview.id)
    ) || null
  );
}

export function formatTimelineGuideLabel({
  action,
  segment,
  shiftedCount = 0,
}) {
  if (!segment) return "";
  const prefix = action === "resize" ? "调整到" : "移动到";
  const start = Number(segment.displayStartMinute);
  const end = Number(segment.displayEndMinute);
  return `${prefix} ${minuteLabel(start)}-${minuteLabel(end)} · ${formatDuration(
    end - start
  )}${shiftedCount ? ` · 顺延 ${shiftedCount} 条` : ""}`;
}

export function buildCurrentTimeGuide({ now, weekDays, segments }) {
  const today = shanghaiDate(now);
  const currentMinute = shanghaiMinuteOfDay(now);
  const currentDayIndex = weekDays.indexOf(today);
  const currentSegment =
    segments.find(
      (segment) =>
        segment.dayIndex === currentDayIndex &&
        Number(segment.startMinute) <= currentMinute &&
        Number(segment.endMinute) > currentMinute
    ) || null;
  const currentTimeLabel = currentSegment
    ? `正在直播 · ${currentSegment.hostNames?.join("、") || "未选主播"} · ${minuteLabel(currentMinute)}`
    : `当前无排班 · ${minuteLabel(currentMinute)}`;

  return {
    today,
    currentMinute,
    currentDayIndex,
    currentSegment,
    currentTimeLabel,
  };
}
