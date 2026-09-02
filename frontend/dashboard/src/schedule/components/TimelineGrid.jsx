import { useRef, useState, useEffect, useCallback } from "react";
import { Plus } from "lucide-react";
import {
  splitEntryForWeek,
  DAY_MINUTES,
  magnetMinute,
  reflowMovedEntries,
  reflowCopiedEntries,
  reflowResizedEntry,
} from "@/lib/timeline";
import {
  collectIntersectingSegmentIds,
  createPreviewFromPointer,
  dragOffsetFromPointer,
  findPreviousResizeBoundary,
  marqueePreviewFromPointer,
  resizeEntryFromPointer,
} from "@/schedule/lib/timeline-interactions";
import {
  buildCurrentTimeGuide,
  buildDisplayedSegments,
  buildPastePreviewSegments,
  findDragGuideSegment,
  findResizeGuideSegment,
  formatTimelineGuideLabel,
} from "@/schedule/lib/timeline-rendering";
import { useTimelinePointerSession } from "@/schedule/hooks/useTimelinePointerSession";
import {
  CreatePreviewCard,
  PreviewCard,
  ShiftCard,
  TimeGuideLine,
} from "@/schedule/components/TimelineCards";
import {
  controlShiftLabel,
  controlShiftMinuteLabel,
  indexControlShifts,
} from "@/schedule/lib/control-shifts";
import {
  minuteLabel,
  addDays,
} from "@/lib/date";

const HOUR_MARKS = Array.from({ length: 25 }, (_, i) => i);
const HALF_HOUR_MARKS = Array.from({ length: 24 }, (_, i) => i * 60 + 30);
const DRAG_THRESHOLD_PX = 5;
const CREATE_DRAG_THRESHOLD_PX = 10;
const MIN_SHIFT_MINUTES = 30;

function formatHour(hour) {
  return `${String(hour).padStart(2, "0")}:00`;
}

function markStyle(hour) {
  if (hour === 0) return { top: "0.25rem" };
  if (hour === 24) return { bottom: "0.25rem" };
  return { top: `${(hour / 24) * 100}%` };
}

function markClass(hour) {
  return [
    "absolute right-1 text-xs text-ed-muted",
    hour === 0 || hour === 24 ? "" : "-translate-y-1/2",
  ]
    .filter(Boolean)
    .join(" ");
}

function weekdayLabel(date) {
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  return ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][weekday];
}

function elementRect(el) {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
}

export function TimelineGrid({
  weekStart,
  weekDays,
  entries,
  controlShifts = [],
  activeRoom,
  onEdit,
  onCreate,
  onMove,
  onResize,
  selectedIds,
  onSelect,
  clipboardTemplate = null,
  onPasteAnchorChange,
  onSegmentContextMenu,
  onDayContextMenu,
  onControlShiftEdit,
  conflictEntryIds = new Set(),
}) {
  const gridRef = useRef(null);
  const {
    interactionRef,
    beginPointerSession,
    clearPointerSession,
  } = useTimelinePointerSession();
  const selectedIdsRef = useRef(selectedIds);

  useEffect(() => {
    selectedIdsRef.current = selectedIds;
  }, [selectedIds]);

  const [dragPreview, setDragPreview] = useState(null);
  const [resizePreview, setResizePreview] = useState(null);
  const [createPreview, setCreatePreview] = useState(null);
  const [marquee, setMarquee] = useState(null);
  const [hoverAnchor, setHoverAnchor] = useState(null);
  const [now, setNow] = useState(() => new Date());
  const dragPreviewRef = useRef(null);
  const resizePreviewRef = useRef(null);
  const createPreviewRef = useRef(null);
  const marqueeRef = useRef(null);

  useEffect(() => {
    setHoverAnchor(null);
  }, [activeRoom, weekStart]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const setDragPreviewSynced = useCallback((value) => {
    dragPreviewRef.current = value;
    setDragPreview(value);
  }, []);
  const setResizePreviewSynced = useCallback((value) => {
    resizePreviewRef.current = value;
    setResizePreview(value);
  }, []);
  const setCreatePreviewSynced = useCallback((value) => {
    createPreviewRef.current = value;
    setCreatePreview(value);
  }, []);
  const setMarqueeSynced = useCallback((value) => {
    marqueeRef.current = value;
    setMarquee(value);
  }, []);

  const segments = entries.flatMap((entry) =>
    splitEntryForWeek(entry, weekStart)
  );
  const controlShiftByDate = indexControlShifts(controlShifts);
  const positionedScopesRef = useRef(new Set());

  const clearInteraction = useCallback(() => {
    clearPointerSession();
    setDragPreviewSynced(null);
    setResizePreviewSynced(null);
    setCreatePreviewSynced(null);
    setMarqueeSynced(null);
  }, [
    clearPointerSession,
    setDragPreviewSynced,
    setResizePreviewSynced,
    setCreatePreviewSynced,
    setMarqueeSynced,
  ]);

  useEffect(() => {
    onPasteAnchorChange?.(clipboardTemplate ? hoverAnchor : null);
  }, [clipboardTemplate, onPasteAnchorChange]);

  const minuteAtPointer = (clientY, columnEl) => {
    const rect = columnEl.getBoundingClientRect();
    const ratio = (clientY - rect.top) / rect.height;
    return magnetMinute(ratio * DAY_MINUTES);
  };

  const startMinuteAtPointer = (clientY, columnEl) =>
    Math.min(
      minuteAtPointer(clientY, columnEl),
      DAY_MINUTES - MIN_SHIFT_MINUTES
    );

  const anchorFromPointer = (clientY, columnEl, dayIndex) => ({
    dayIndex,
    date: addDays(weekStart, dayIndex),
    minute: startMinuteAtPointer(clientY, columnEl),
    roomName: activeRoom,
  });

  const handleDayPointerMove = (e, dayIndex) => {
    if (interactionRef.current) return;
    const anchor = anchorFromPointer(e.clientY, e.currentTarget, dayIndex);
    setHoverAnchor(anchor);
    // Ctrl/Cmd + V 会紧接鼠标移动触发；不能等待 useEffect 再把锚点回传，
    // 否则快捷键会误判为尚未选择粘贴位置。
    if (clipboardTemplate) onPasteAnchorChange?.(anchor);
  };

  const handleDayPointerLeave = (dayIndex) => {
    if (hoverAnchor?.dayIndex !== dayIndex) return;
    setHoverAnchor(null);
    if (clipboardTemplate) onPasteAnchorChange?.(null);
  };

  const handleDayContextMenu = (e, dayIndex) => {
    if (!clipboardTemplate || !onDayContextMenu) return;
    e.preventDefault();
    e.stopPropagation();
    const anchor = anchorFromPointer(e.clientY, e.currentTarget, dayIndex);
    setHoverAnchor(anchor);
    onPasteAnchorChange?.(anchor);
    onDayContextMenu(e, anchor);
  };

  const handleDayDoubleClick = (e, dayIndex) => {
    if (e.shiftKey) return;
    const date = addDays(weekStart, dayIndex);
    const startMinute = startMinuteAtPointer(e.clientY, e.currentTarget);
    onCreate({
      scheduleDate: date,
      startMinute,
      endMinute: startMinute + 120,
      roomName: activeRoom,
    });
  };

  const handleDayPointerDown = (e, dayIndex) => {
    if (!e.shiftKey) {
      if (e.button !== 0) return;
      e.preventDefault();
      const columnEl = e.currentTarget;
      const startPoint = { x: e.clientX, y: e.clientY };
      const startMinute = startMinuteAtPointer(e.clientY, columnEl);

      if (isSingleDay && e.pointerType === "touch") {
        beginPointerSession(
          {
            type: "tap-create",
            dayIndex,
            startPoint,
            startMinute,
          },
          {
            onMove: handleWindowPointerMove,
            onUp: handleWindowPointerUp,
            onCancel: clearInteraction,
          }
        );
        return;
      }

      // Desktop pointer down starts marquee selection; handled by window pointermove/up.
      beginPointerSession(
        {
          type: "marquee",
          dayIndex,
          startPoint,
          startMinute,
          columnEl,
        },
        {
          onMove: handleWindowPointerMove,
          onUp: handleWindowPointerUp,
          onCancel: clearInteraction,
        }
      );
      onSelect(new Set());
      return;
    }

    // Shift + drag = create custom shift
    if (e.button !== 0) return;
    e.preventDefault();
    const columnEl = e.currentTarget;
    const startMinute = startMinuteAtPointer(e.clientY, columnEl);
    beginPointerSession(
      {
        type: "create",
        dayIndex,
        columnEl,
        startMinute,
        currentMinute: startMinute,
        startPoint: { x: e.clientX, y: e.clientY },
        isActive: false,
      },
      {
        onMove: handleWindowPointerMove,
        onUp: handleWindowPointerUp,
        onCancel: clearInteraction,
      }
    );
    setCreatePreviewSynced({
      dayIndex,
      startMinute,
      endMinute: startMinute,
      isActive: false,
    });
  };

  const handleSegmentPointerDown = (e, segment) => {
    if (e.button !== 0) return;

    const original = entries.find((entry) => entry.id === segment.id);
    if (!original) return;
    if (original.isLocked) {
      e.stopPropagation();
      return;
    }
    e.preventDefault();
    e.stopPropagation();

    const startPoint = { x: e.clientX, y: e.clientY };
    beginPointerSession(
      {
        type: "press",
        segment,
        original,
        startPoint,
        toggleSelection: e.ctrlKey || e.metaKey,
        moved: false,
        dragging: false,
      },
      {
        onMove: handleWindowPointerMove,
        onUp: handleWindowPointerUp,
        onCancel: clearInteraction,
      }
    );
  };

  const handleResizePointerDown = (e, segment, edge) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const original = entries.find((entry) => entry.id === segment.id);
    const columnEl = e.currentTarget.closest("[data-timeline-day]");
    if (!original || !columnEl) return;
    if (original.isLocked) return;

    beginPointerSession(
      {
        type: "resize",
        edge,
        segment,
        original,
        columnEl,
        previousBoundary: findPreviousResizeBoundary(entries, original),
      },
      {
        onMove: handleWindowPointerMove,
        onUp: handleWindowPointerUp,
        onCancel: clearInteraction,
      }
    );
  };

  const handleWindowPointerMove = (e, activeInteraction) => {
    const interaction = activeInteraction || interactionRef.current;
    if (!interaction) return;

    if (interaction.type === "press") {
      const dx = e.clientX - interaction.startPoint.x;
      const dy = e.clientY - interaction.startPoint.y;
      const distance = Math.hypot(dx, dy);
      if (distance > DRAG_THRESHOLD_PX) {
        interaction.moved = true;
        if (!interaction.dragging) {
          interaction.dragging = true;
          const ids = selectedIdsRef.current.has(interaction.segment.id)
            ? Array.from(selectedIdsRef.current)
            : [interaction.segment.id];
          if (!selectedIdsRef.current.has(interaction.segment.id)) {
            onSelect(new Set([interaction.segment.id]));
          }
          setDragPreviewSynced({
            ids,
            deltaMinutes: 0,
            deltaDays: 0,
          });
        }
      }

      if (interaction.dragging) {
        const columnEl = interaction.segment.columnEl || gridRef.current;
        const dayWidth = columnEl.clientWidth / 7;
        const { deltaDays, deltaMinutes } = dragOffsetFromPointer({
          deltaX: dx,
          deltaY: dy,
          dayWidth,
          columnHeight: columnEl.clientHeight,
        });
        setDragPreviewSynced({
          ids: selectedIdsRef.current.has(interaction.segment.id)
            ? Array.from(selectedIdsRef.current)
            : [interaction.segment.id],
          deltaMinutes,
          deltaDays,
        });
      }
      return;
    }

    if (interaction.type === "resize") {
      const currentMinute = minuteAtPointer(e.clientY, interaction.columnEl);
      const nextEntry = resizeEntryFromPointer({
        original: interaction.original,
        edge: interaction.edge,
        currentMinute,
        previousBoundary: interaction.previousBoundary,
        minShiftMinutes: MIN_SHIFT_MINUTES,
      });

      setResizePreviewSynced({
        id: interaction.original.id,
        entry: nextEntry,
        edge: interaction.edge,
      });
      return;
    }

    if (interaction.type === "create") {
      const currentMinute = minuteAtPointer(e.clientY, interaction.columnEl);
      const preview = createPreviewFromPointer({
        dayIndex: interaction.dayIndex,
        startMinute: interaction.startMinute,
        currentMinute,
        startPoint: interaction.startPoint,
        currentPoint: { x: e.clientX, y: e.clientY },
        activationDistance: CREATE_DRAG_THRESHOLD_PX,
      });
      interaction.currentMinute = currentMinute;
      interaction.isActive = preview.isActive;
      setCreatePreviewSynced(preview);
      return;
    }

    if (interaction.type === "marquee") {
      const currentPoint = { x: e.clientX, y: e.clientY };
      const preview = marqueePreviewFromPointer({
        startPoint: interaction.startPoint,
        currentPoint,
        activationDistance: DRAG_THRESHOLD_PX,
      });
      if (preview) setMarqueeSynced(preview);
      return;
    }

    if (interaction.type === "tap-create") return;
  };

  const handleWindowPointerUp = (e, activeInteraction) => {
    const interaction = activeInteraction || interactionRef.current;
    if (!interaction) return;

    if (interaction.type === "press") {
      if (!interaction.moved && !interaction.dragging) {
        if (interaction.toggleSelection) {
          const nextSelected = new Set(selectedIdsRef.current);
          if (nextSelected.has(interaction.segment.id)) {
            nextSelected.delete(interaction.segment.id);
          } else {
            nextSelected.add(interaction.segment.id);
          }
          onSelect(nextSelected);
        } else {
          onSelect(new Set([interaction.segment.id]));
        }
      } else if (interaction.dragging && dragPreviewRef.current) {
        onMove(
          dragPreviewRef.current.ids,
          dragPreviewRef.current.deltaMinutes,
          dragPreviewRef.current.deltaDays
        );
      }
    }

    if (
      interaction.type === "resize" &&
      resizePreviewRef.current &&
      onResize
    ) {
      onResize(resizePreviewRef.current.id, resizePreviewRef.current.entry);
    }

    if (
      interaction.type === "create" &&
      interaction.isActive &&
      createPreviewRef.current
    ) {
      const preview = createPreviewRef.current;
      const start = Math.min(preview.startMinute, preview.endMinute);
      const end = Math.max(preview.startMinute, preview.endMinute);
      if (end - start >= MIN_SHIFT_MINUTES) {
        onCreate({
          scheduleDate: addDays(weekStart, preview.dayIndex),
          startMinute: start,
          endMinute: end,
          roomName: activeRoom,
        });
      }
    }

    if (interaction.type === "tap-create") {
      const distance = Math.hypot(
        e.clientX - interaction.startPoint.x,
        e.clientY - interaction.startPoint.y
      );
      if (distance <= DRAG_THRESHOLD_PX) {
        onCreate({
          scheduleDate: addDays(weekStart, interaction.dayIndex),
          startMinute: interaction.startMinute,
          endMinute: interaction.startMinute + 120,
          roomName: activeRoom,
        });
      }
    }

    if (interaction.type === "marquee") {
      if (marqueeRef.current) {
        const selected = collectIntersectingSegmentIds({
          segments,
          marqueeRect: marqueeRef.current.rect,
          getSegmentRect: (segment) => {
            const cardEl = document.querySelector(
              `[data-segment-key="${segment.segmentKey}"]`
            );
            return cardEl ? elementRect(cardEl) : null;
          },
        });
        onSelect(selected);
      }
    }

    clearInteraction();
  };

  const dragPlan = dragPreview
    ? reflowMovedEntries(
        entries,
        dragPreview.ids,
        dragPreview.deltaMinutes,
        dragPreview.deltaDays
      )
    : null;
  const resizePlan = resizePreview
    ? reflowResizedEntry(entries, resizePreview.id, resizePreview.entry)
    : null;
  const pastePlan =
    clipboardTemplate && hoverAnchor
      ? reflowCopiedEntries(clipboardTemplate, hoverAnchor, entries, {
          roomName: activeRoom,
        })
      : null;

  const displayedSegments = buildDisplayedSegments({
    segments,
    dragPlan,
    resizePlan,
    weekStart,
  });

  const { currentMinute, currentDayIndex, currentTimeLabel } =
    buildCurrentTimeGuide({ now, weekDays, segments });

  const { allPreviewSegments } = buildPastePreviewSegments({
    pastePlan,
    hoverAnchor,
    activeRoom,
    weekStart,
    minShiftMinutes: MIN_SHIFT_MINUTES,
  });
  const dragGuideSegment = findDragGuideSegment(
    displayedSegments,
    dragPreview
  );
  const resizeGuideSegment = findResizeGuideSegment(
    displayedSegments,
    resizePreview
  );
  const dragGuideLabel = formatTimelineGuideLabel({
    action: "move",
    segment: dragGuideSegment,
    shiftedCount: dragPlan?.shiftedEntries?.length || 0,
  });
  const resizeGuideLabel = formatTimelineGuideLabel({
    action: "resize",
    segment: resizeGuideSegment,
    shiftedCount: resizePlan?.shiftedEntries?.length || 0,
  });

  const isSingleDay = weekDays.length === 1;
  const initialFocusMinute = displayedSegments.length
    ? Math.max(
        0,
        Math.min(
          ...displayedSegments.map((segment) => segment.displayStartMinute)
        ) - 60
      )
    : 8 * 60;
  const scopeKey = `${weekStart}:${weekDays.join(",")}:${activeRoom}`;

  const scrollToTimelineMinute = useCallback((minute, behavior = "smooth") => {
    const timelineBody = gridRef.current?.querySelector("[data-timeline-body]");
    if (!timelineBody || !gridRef.current) return;
    const target = Math.max(
      0,
      timelineBody.offsetTop +
        (Math.max(0, minute) / DAY_MINUTES) * timelineBody.offsetHeight -
        72
    );
    gridRef.current.scrollTo({ top: target, behavior });
  }, []);

  useEffect(() => {
    if (positionedScopesRef.current.has(scopeKey)) return undefined;
    positionedScopesRef.current.add(scopeKey);
    const frame = window.requestAnimationFrame(() => {
      scrollToTimelineMinute(initialFocusMinute, "auto");
    });
    return () => window.cancelAnimationFrame(frame);
  }, [initialFocusMinute, scopeKey, scrollToTimelineMinute]);

  return (
    <div
        ref={gridRef}
        className={`flex ${isSingleDay ? "min-w-full" : "min-w-[960px]"} max-h-[calc(100dvh-13rem)] min-h-[420px] flex-col overflow-y-auto rounded-xl border border-ed-border bg-ed-surface select-none [touch-action:pan-x_pan-y] lg:h-full lg:max-h-none`}
      role="region"
      aria-label={isSingleDay ? "日排班时间轴" : "周排班时间轴"}
      >
        {/* Header */}
        <div className="flex border-b border-ed-border sticky top-0 z-10 bg-ed-surface-soft">
          <div className="flex w-14 shrink-0 flex-col items-center justify-center gap-1 border-r border-ed-border bg-ed-surface-soft px-1 py-1">
            <button
              type="button"
              onClick={() => scrollToTimelineMinute(0)}
              className="rounded px-1 text-[10px] font-medium text-ed-muted hover:bg-ed-surface hover:text-ed-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-ed-primary/60"
            >
              全天
            </button>
            <button
              type="button"
              onClick={() => scrollToTimelineMinute(currentMinute)}
              className="rounded px-1 text-[10px] font-medium text-ed-primary hover:bg-ed-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-ed-primary/60"
            >
              现在
            </button>
          </div>
        {weekDays.map((date) => {
          const controlShift = controlShiftByDate.get(date);
          return (
            <div
              key={date}
              className="flex-1 px-2 py-2 text-center border-r border-ed-border last:border-r-0 bg-ed-surface-soft"
            >
              <div className="text-xs text-ed-muted">
                {weekdayLabel(date)}
              </div>
              <div className="text-sm font-semibold">{date.slice(5)}</div>
              {controlShift && (
                <button
                  type="button"
                  onClick={() => onControlShiftEdit?.({ date, ...controlShift })}
                  className="mt-1 block w-full border-t border-ed-border pt-1 text-left text-[10px] font-medium leading-4 text-ed-ink-soft transition-colors hover:text-ed-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-ed-primary/60"
                  title={`${controlShiftLabel(controlShift)}；点击调整`}
                  aria-label={`调整 ${date} 的中控班次`}
                >
                  <div className="truncate">
                    早班 {controlShift.earlyOperator} · {controlShiftMinuteLabel(controlShift.startMinute)}–{controlShiftMinuteLabel(controlShift.handoffMinute)}
                  </div>
                  <div className="truncate">
                    晚班 {controlShift.lateOperator} · {controlShiftMinuteLabel(controlShift.handoffMinute)}–{controlShiftMinuteLabel(controlShift.endMinute)}
                  </div>
                  {controlShift.isManual && (
                    <div className="mt-0.5 text-[9px] text-ed-warning">人工调整</div>
                  )}
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Timeline body */}
      <div className="flex-1 relative">
        {entries.length === 0 && (
          <div className="pointer-events-none absolute left-20 right-6 top-10 z-20 flex items-center justify-between gap-4 rounded-lg border border-dashed border-ed-border bg-ed-surface/90 px-4 py-3 text-sm shadow-sm">
            <span className="text-ed-muted">
              当前范围还没有班次。点击“新增班次”后填写时间，或 Shift 拖动明确创建时段。
            </span>
            <button
              type="button"
              className="pointer-events-auto inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-ed-primary px-3 font-semibold text-ed-surface shadow-sm transition hover:opacity-90"
              onClick={() =>
                onCreate({
                  scheduleDate: weekStart,
                  roomName: activeRoom,
                })
              }
            >
              <Plus className="h-4 w-4" />
              创建班次
            </button>
          </div>
        )}
            <div data-timeline-body className="flex min-h-[1080px]">
          {/* Hour labels */}
          <div className="w-14 shrink-0 relative border-r border-ed-border bg-ed-surface-soft">
            {HOUR_MARKS.map((hour) => (
              <div
                key={hour}
                className={markClass(hour)}
                style={markStyle(hour)}
              >
                {formatHour(hour)}
              </div>
            ))}
          </div>

          {/* Days */}
          {weekDays.map((date, dayIndex) => {
            const controlShift = controlShiftByDate.get(date);
            const dayPreviewSegments = allPreviewSegments.filter(
              (segment) => segment.dayIndex === dayIndex,
            );
            return (
            <div
              key={date}
              className="flex-1 relative border-r border-ed-border last:border-r-0 transition-colors"
              data-timeline-day={dayIndex}
              onDoubleClick={(e) => handleDayDoubleClick(e, dayIndex)}
              onPointerDown={(e) => handleDayPointerDown(e, dayIndex)}
              onPointerMove={(e) => handleDayPointerMove(e, dayIndex)}
              onPointerLeave={() => handleDayPointerLeave(dayIndex)}
              onContextMenu={(e) => handleDayContextMenu(e, dayIndex)}
            >
              {/* Hour grid lines */}
              {HOUR_MARKS.map((hour) => (
                <div
                  key={hour}
                  className="absolute left-0 right-0 border-t border-ed-border/50"
                  style={{ top: `${(hour / 24) * 100}%` }}
                />
              ))}
              {HALF_HOUR_MARKS.map((minute) => (
                <div
                  key={minute}
                  className="absolute left-0 right-0 border-t border-dashed border-ed-border/30"
                  style={{ top: `${(minute / DAY_MINUTES) * 100}%` }}
                />
              ))}

              {/* Current time / paste anchor guides */}
              {currentDayIndex === dayIndex && (
                <TimeGuideLine
                  minute={currentMinute}
                  tone="now"
                  label={currentTimeLabel}
                />
              )}
              {controlShift &&
                controlShift.handoffMinute >= 0 &&
                controlShift.handoffMinute < DAY_MINUTES && (
                  <TimeGuideLine
                    minute={controlShift.handoffMinute}
                    label={`中控交接 ${minuteLabel(controlShift.handoffMinute, {
                      compact: true,
                    })}`}
                  />
                )}
              {hoverAnchor?.dayIndex === dayIndex &&
                clipboardTemplate &&
                pastePlan?.blockedReason !== "target_occupied" && (
                  <TimeGuideLine
                    minute={hoverAnchor.minute}
                    tone="hover"
                    label={`粘贴到 ${minuteLabel(
                      hoverAnchor.minute
                    )} · 右键粘贴 / Ctrl+V`}
                  />
                )}
              {hoverAnchor?.dayIndex === dayIndex &&
                clipboardTemplate &&
                pastePlan?.blockedReason === "target_occupied" && (
                  <TimeGuideLine
                    minute={hoverAnchor.minute}
                    tone="hover"
                    label="已有排班，不能粘贴"
                  />
                )}
              {hoverAnchor?.dayIndex === dayIndex &&
                !clipboardTemplate &&
                !dragPreview &&
                !resizePreview &&
                !createPreview && (
                  <TimeGuideLine
                    minute={hoverAnchor.minute}
                    tone="hover"
                    label={`吸附到 ${minuteLabel(hoverAnchor.minute)}`}
                  />
                )}
              {dragGuideSegment?.displayDayIndex === dayIndex && (
                <TimeGuideLine
                  minute={dragGuideSegment.displayStartMinute}
                  tone="hover"
                  label={dragGuideLabel}
                />
              )}
              {resizeGuideSegment?.displayDayIndex === dayIndex && (
                <TimeGuideLine
                  minute={
                    resizePreview?.edge === "start"
                      ? resizeGuideSegment.displayStartMinute
                      : resizeGuideSegment.displayEndMinute
                  }
                  tone="hover"
                  label={resizeGuideLabel}
                />
              )}
              {/* Create preview */}
              {createPreview && createPreview.dayIndex === dayIndex && (
                <CreatePreviewCard
                  preview={createPreview}
                  minShiftMinutes={MIN_SHIFT_MINUTES}
                />
              )}

              {/* Paste preview */}
              {dayPreviewSegments.map((segment) => (
                <PreviewCard key={segment.segmentKey} segment={segment} />
              ))}

              {/* Segments */}
              {displayedSegments
                .filter((s) => s.displayDayIndex === dayIndex)
                .map((segment) => (
                  <ShiftCard
                    key={segment.segmentKey}
                    data-segment-key={segment.segmentKey}
                    segment={{
                      ...segment,
                      startMinute: segment.displayStartMinute,
                      endMinute: segment.displayEndMinute,
                      scheduleDate: segment.displayDate,
                    }}
                    isSelected={selectedIds.has(segment.id)}
                    isTimeConflict={conflictEntryIds.has(segment.id)}
                    onPointerDown={handleSegmentPointerDown}
                    onResizePointerDown={handleResizePointerDown}
                    onDoubleClick={onEdit}
                    onKeyboardSelect={(nextSegment) =>
                      onSelect(new Set([nextSegment.id]))
                    }
                    onContextMenu={(event, nextSegment) =>
                      onSegmentContextMenu?.(event, nextSegment)
                    }
                  />
                ))}
            </div>
          );
        })}
        </div>
      </div>

      {/* Marquee overlay */}
      {marquee && (
        <div
          className="fixed border border-ed-accent bg-ed-accent/10 pointer-events-none z-50"
          style={{
            left: marquee.rect.left,
            top: marquee.rect.top,
            width: marquee.rect.right - marquee.rect.left,
            height: marquee.rect.bottom - marquee.rect.top,
          }}
        />
      )}
    </div>
  );
}
