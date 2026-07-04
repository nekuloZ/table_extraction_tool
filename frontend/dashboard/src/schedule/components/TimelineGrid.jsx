import { useRef, useState, useEffect, useCallback } from "react";
import {
  splitEntryForWeek,
  entryLayout,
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
  formatDuration,
  formatTimelineGuideLabel,
} from "@/schedule/lib/timeline-rendering";
import { useTimelinePointerSession } from "@/schedule/hooks/useTimelinePointerSession";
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

function formatOperatorSummary(segment) {
  const operatorName = String(segment.operatorName || "").trim();
  const handoffOperatorName = String(segment.handoffOperatorName || "").trim();
  const handoffMinute = Number(segment.operatorHandoffMinute);
  if (
    operatorName &&
    handoffOperatorName &&
    Number.isFinite(handoffMinute) &&
    handoffMinute > Number(segment.originalStartMinute ?? segment.startMinute) &&
    handoffMinute < Number(segment.originalEndMinute ?? segment.endMinute)
  ) {
    return `${operatorName} -> ${handoffOperatorName}`;
  }
  return operatorName;
}

function elementRect(el) {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
}

function ShiftCard({
  segment,
  isSelected,
  onPointerDown,
  onResizePointerDown,
  onDoubleClick,
  onContextMenu,
  ...rest
}) {
  const { topPercent, heightPercent } = entryLayout(segment);
  const durationMinutes = segment.endMinute - segment.startMinute;
  const originalDurationMinutes =
    Number(segment.originalEndMinute ?? segment.endMinute) -
    Number(segment.originalStartMinute ?? segment.startMinute);
  const isCompact = durationMinutes < 60;
  const showMeta = durationMinutes >= 90;
  const timeText = `${minuteLabel(segment.startMinute, {
    compact: true,
  })}-${minuteLabel(segment.endMinute, { compact: true })}`;
  const originalTimeText = `${minuteLabel(
    segment.originalStartMinute ?? segment.startMinute,
    { compact: true }
  )}-${minuteLabel(segment.originalEndMinute ?? segment.endMinute, {
    compact: true,
  })}`;
  const displayTimeText = segment.continuation ? originalTimeText : timeText;
  const hostText = segment.hostNames?.join(", ") || "未选主播";
  const metaText = [segment.accountName, formatOperatorSummary(segment)]
    .filter(Boolean)
    .join(" · ");

  return (
    <div
      {...rest}
      className={`absolute inset-x-1 rounded-md border px-1.5 py-0.5 text-xs leading-tight overflow-hidden cursor-pointer transition-colors select-none shadow-sm ${
        isSelected
          ? "bg-ed-accent/30 border-ed-accent ring-2 ring-ed-accent/60 shadow-md pl-2.5"
          : "bg-ed-primary/15 border-ed-primary/35 hover:bg-ed-primary/25"
      }`}
      style={{
        top: `${topPercent}%`,
        height: `${Math.max(heightPercent, 1.8)}%`,
      }}
      title={`${hostText} ${displayTimeText} · ${formatDuration(
        segment.continuation ? originalDurationMinutes : durationMinutes
      )}${
        metaText ? ` · ${metaText}` : ""
      }`}
      onPointerDown={(e) => onPointerDown(e, segment)}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onContextMenu?.(e, segment);
      }}
      onDoubleClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onDoubleClick(segment);
      }}
    >
      {isSelected && (
        <span className="absolute left-0 top-1 bottom-1 w-1 rounded-r bg-ed-accent" />
      )}
      {segment.isFirstSegment && (
        <div
          data-resize-handle="start"
          className="absolute inset-x-1 top-0 z-10 h-2 cursor-ns-resize rounded-t-md"
          title="拖动调整开始时间"
          onPointerDown={(e) => onResizePointerDown(e, segment, "start")}
        />
      )}
      {segment.isLastSegment && (
        <div
          data-resize-handle="end"
          className="absolute inset-x-1 bottom-0 z-10 h-2 cursor-ns-resize rounded-b-md"
          title="拖动调整结束时间"
          onPointerDown={(e) => onResizePointerDown(e, segment, "end")}
        />
      )}
      <div className="text-[11px] font-semibold text-ed-ink truncate">
        {isCompact ? timeText : hostText}
      </div>
      {!isCompact && (
        <div className="text-[10px] font-medium text-ed-ink-soft truncate">
          {segment.continuation && (
            <span className="text-ed-muted">接上日 · </span>
          )}
          {displayTimeText}
        </div>
      )}
      {isCompact && !segment.continuation && (
        <div className="text-[10px] leading-tight text-ed-ink-soft truncate">
          {hostText}
        </div>
      )}
      {isCompact && segment.continuation && (
        <div className="text-[10px] leading-tight text-ed-muted truncate">
          接上日 · {displayTimeText}
        </div>
      )}
      {showMeta && metaText && (
        <div className="text-[10px] leading-tight text-ed-muted truncate">
          {metaText}
        </div>
      )}
    </div>
  );
}

function TimeGuideLine({ minute, tone = "anchor", label }) {
  const isNow = tone === "now";
  const isHover = tone === "hover";
  return (
    <div
      className={`absolute left-0 right-0 z-30 pointer-events-none border-t-2 border-dashed ${
        isNow
          ? "border-red-500"
          : isHover
            ? "border-ed-accent/50"
            : "border-ed-accent"
      }`}
      style={{ top: `${(Number(minute) / DAY_MINUTES) * 100}%` }}
    >
      {label && (
        <span
          className={`absolute left-2 -translate-y-1/2 rounded-full px-2 py-0.5 text-[10px] font-medium shadow-sm ${
            isNow
              ? "bg-red-500 text-white"
              : isHover
                ? "bg-ed-accent/80 text-white"
                : "bg-ed-accent text-white"
          }`}
        >
          {label}
        </span>
      )}
    </div>
  );
}

function PreviewCard({ segment }) {
  const { topPercent, heightPercent } = entryLayout(segment);
  const timeText = `${minuteLabel(segment.startMinute, {
    compact: true,
  })}-${minuteLabel(segment.endMinute, { compact: true })}`;
  const isShifted = segment.previewKind === "shifted";
  return (
    <div
      className={`absolute inset-x-1 z-20 rounded-md border border-dashed px-1 py-0.5 text-xs pointer-events-none ${
        segment.hasConflict || segment.previewKind === "blocked"
          ? "border-red-500 bg-red-500/15 text-red-700"
          : isShifted
            ? "border-amber-500 bg-amber-500/15 text-amber-800"
          : "border-ed-accent bg-ed-accent/15 text-ed-ink"
      }`}
      style={{
        top: `${topPercent}%`,
        height: `${Math.max(heightPercent, 1.5)}%`,
      }}
    >
      <div className="font-medium truncate">
        {isShifted ? "顺延 · " : ""}
        {segment.hostNames?.join(", ") || "未选主播"}
      </div>
      <div className="text-[10px] leading-tight truncate">{timeText}</div>
      {(segment.hasConflict || segment.previewKind === "blocked") && (
        <div className="text-[10px] leading-tight truncate">
          这里已有排班
        </div>
      )}
    </div>
  );
}

function CreatePreviewCard({ preview }) {
  const start = Math.min(preview.startMinute, preview.endMinute);
  const end = Math.max(preview.startMinute, preview.endMinute);
  const duration = end - start;
  const topPercent = (start / DAY_MINUTES) * 100;
  const heightPercent =
    (Math.max(duration, MIN_SHIFT_MINUTES) / DAY_MINUTES) * 100;
  const ready = preview.isActive && duration >= MIN_SHIFT_MINUTES;
  const label = ready
    ? `${minuteLabel(start, { compact: true })}-${minuteLabel(end, {
        compact: true,
      })} · ${formatDuration(duration)}`
    : `对齐到 ${minuteLabel(preview.startMinute, { compact: true })} · 至少拖满 30 分钟`;

  return (
    <div
      className={`absolute inset-x-2 z-20 rounded-md border border-dashed px-2 py-1 text-xs pointer-events-none ${
        ready
          ? "border-ed-accent bg-ed-accent/20 text-ed-ink"
          : "border-ed-border bg-ed-surface/90 text-ed-ink-soft"
      }`}
      style={{
        top: `${topPercent}%`,
        height: `${Math.max(heightPercent, 2.2)}%`,
      }}
    >
      <div className="font-semibold truncate">{label}</div>
      {ready && (
        <div className="text-[10px] leading-tight text-ed-muted truncate">
          松开创建，时间已吸附到刻度
        </div>
      )}
    </div>
  );
}

export function TimelineGrid({
  weekStart,
  weekDays,
  entries,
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
  }, [clipboardTemplate, hoverAnchor, onPasteAnchorChange]);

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
    setHoverAnchor(anchorFromPointer(e.clientY, e.currentTarget, dayIndex));
  };

  const handleDayPointerLeave = (dayIndex) => {
    setHoverAnchor((current) =>
      current?.dayIndex === dayIndex ? null : current
    );
  };

  const handleDayDoubleClick = (e, dayIndex) => {
    if (e.shiftKey) return;
    const columnEl = e.currentTarget;
    const start = startMinuteAtPointer(e.clientY, columnEl);
    const date = addDays(weekStart, dayIndex);
    onCreate({
      scheduleDate: date,
      startMinute: start,
      endMinute: start + 120,
      roomName: activeRoom,
    });
  };

  const handleDayPointerDown = (e, dayIndex) => {
    if (!e.shiftKey) {
      // marquee or clear selection; handled by window pointermove/up
      if (e.button !== 0) return;
      e.preventDefault();
      const columnEl = e.currentTarget;
      const startPoint = { x: e.clientX, y: e.clientY };
      const startMinute = startMinuteAtPointer(e.clientY, columnEl);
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
    e.preventDefault();
    e.stopPropagation();

    const original = entries.find((entry) => entry.id === segment.id);
    if (!original) return;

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

  return (
    <div
      ref={gridRef}
      className="flex flex-col border border-ed-border rounded-xl bg-ed-surface overflow-x-auto overflow-y-visible overscroll-x-contain select-none [touch-action:none]"
      role="region"
      aria-label="周排班时间轴"
    >
      {/* Header */}
      <div className="flex border-b border-ed-border sticky top-0 z-10 bg-ed-surface-soft min-w-[960px]">
        <div className="w-14 shrink-0 border-r border-ed-border bg-ed-surface-soft" />
        {weekDays.map((date, idx) => (
            <div
              key={date}
              className="flex-1 px-2 py-2 text-center border-r border-ed-border last:border-r-0 bg-ed-surface-soft"
            >
              <div className="text-xs text-ed-muted">
                {["周一", "周二", "周三", "周四", "周五", "周六", "周日"][idx]}
              </div>
              <div className="text-sm font-semibold">{date.slice(5)}</div>
            </div>
        ))}
      </div>

      {/* Timeline body */}
      <div className="flex-1 relative min-w-[960px]">
        {entries.length === 0 && (
          <div className="pointer-events-none absolute left-20 right-6 top-10 z-20 rounded-lg border border-dashed border-ed-border bg-ed-surface/85 px-4 py-3 text-sm text-ed-muted shadow-sm">
            本周暂无排班，双击空白时间点可新增默认 2 小时班次。
          </div>
        )}
        <div className="flex min-h-[1080px]">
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
              {hoverAnchor?.dayIndex === dayIndex &&
                clipboardTemplate &&
                pastePlan?.blockedReason !== "target_occupied" && (
                  <TimeGuideLine
                    minute={hoverAnchor.minute}
                    tone="hover"
                    label={`粘贴到 ${minuteLabel(
                      hoverAnchor.minute
                    )} · 已吸附 · Ctrl+V`}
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
                <CreatePreviewCard preview={createPreview} />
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
                    onPointerDown={handleSegmentPointerDown}
                    onResizePointerDown={handleResizePointerDown}
                    onDoubleClick={onEdit}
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
