import { useRef, useState, useEffect, useCallback } from "react";
import { splitEntryForWeek, entryLayout, DAY_MINUTES } from "@/lib/timeline";
import { minuteLabel, snapMinute, addDays } from "@/lib/date";

const HOUR_MARKS = Array.from({ length: 25 }, (_, i) => i);
const SNAP = 5;
const DRAG_THRESHOLD_PX = 5;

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

function formatDuration(minutes) {
  const value = Number(minutes);
  if (!Number.isFinite(value) || value <= 0) return "0 分钟";
  const hours = Math.floor(value / 60);
  const rest = value % 60;
  if (!hours) return `${rest} 分钟`;
  if (!rest) return `${hours} 小时`;
  return `${hours} 小时 ${rest} 分钟`;
}

function rectFromPointer(a, b) {
  return {
    left: Math.min(a.x, b.x),
    top: Math.min(a.y, b.y),
    right: Math.max(a.x, b.x),
    bottom: Math.max(a.y, b.y),
  };
}

function elementRect(el) {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
}

function ShiftCard({ segment, isSelected, onPointerDown, onClick, ...rest }) {
  const { topPercent, heightPercent } = entryLayout(segment);
  const durationMinutes = segment.endMinute - segment.startMinute;
  const showMeta = durationMinutes >= 45;
  const timeText = `${minuteLabel(segment.startMinute, {
    compact: true,
  })}-${minuteLabel(segment.endMinute, { compact: true })}`;
  const metaText = [segment.accountName, segment.operatorName]
    .filter(Boolean)
    .join(" · ");

  return (
    <div
      {...rest}
      className={`absolute inset-x-1 rounded-md border px-1 py-0.5 text-xs overflow-hidden cursor-pointer transition-colors select-none ${
        isSelected
          ? "bg-ed-accent/20 border-ed-accent ring-1 ring-ed-accent"
          : "bg-ed-primary/10 border-ed-primary/20 hover:bg-ed-primary/20"
      }`}
      style={{
        top: `${topPercent}%`,
        height: `${Math.max(heightPercent, 1.5)}%`,
      }}
      title={`${segment.hostNames?.join(", ")} ${minuteLabel(
        segment.startMinute
      )}-${minuteLabel(segment.endMinute)} · ${formatDuration(durationMinutes)}${
        metaText ? ` · ${metaText}` : ""
      }`}
      onPointerDown={(e) => onPointerDown(e, segment)}
      onClick={() => onClick(segment)}
    >
      <div className="font-medium text-ed-ink truncate">
        {segment.continuation && <span className="text-ed-muted">接上日 · </span>}
        {segment.hostNames?.join(", ")}
      </div>
      <div className="text-[10px] leading-tight text-ed-ink-soft truncate">
        {timeText} · {formatDuration(durationMinutes)}
      </div>
      {showMeta && metaText && (
        <>
          <div className="text-[10px] leading-tight text-ed-muted truncate">
            {metaText}
          </div>
        </>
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
  selectedIds,
  onSelect,
  clipboard = [],
  pasteTargetRef,
}) {
  const gridRef = useRef(null);
  const interactionRef = useRef(null);
  const selectedIdsRef = useRef(selectedIds);

  useEffect(() => {
    selectedIdsRef.current = selectedIds;
  }, [selectedIds]);

  const [dragPreview, setDragPreview] = useState(null);
  const [createPreview, setCreatePreview] = useState(null);
  const [marquee, setMarquee] = useState(null);
  const [hoverDayIndex, setHoverDayIndex] = useState(null);
  const [fixedPasteDayIndex, setFixedPasteDayIndex] = useState(null);
  const dragPreviewRef = useRef(null);
  const createPreviewRef = useRef(null);
  const marqueeRef = useRef(null);

  useEffect(() => {
    setHoverDayIndex(null);
    setFixedPasteDayIndex(null);
    if (pasteTargetRef) {
      pasteTargetRef.current.dayIndex = null;
    }
  }, [activeRoom, weekStart, pasteTargetRef]);

  const setDragPreviewSynced = useCallback((value) => {
    dragPreviewRef.current = value;
    setDragPreview(value);
  }, []);
  const setCreatePreviewSynced = useCallback((value) => {
    createPreviewRef.current = value;
    setCreatePreview(value);
  }, []);
  const setMarqueeSynced = useCallback((value) => {
    marqueeRef.current = value;
    setMarquee(value);
  }, []);

  const setPasteTarget = useCallback(
    (dayIndex, { fixed = false } = {}) => {
      if (fixed) setFixedPasteDayIndex(dayIndex);
      if (pasteTargetRef) {
        pasteTargetRef.current.dayIndex = dayIndex;
      }
    },
    [pasteTargetRef]
  );

  const clearHoverPasteTarget = useCallback(
    (dayIndex) => {
      setHoverDayIndex((current) => (current === dayIndex ? null : current));
      if (pasteTargetRef) {
        pasteTargetRef.current.dayIndex = fixedPasteDayIndex;
      }
    },
    [fixedPasteDayIndex, pasteTargetRef]
  );

  const segments = entries.flatMap((entry) =>
    splitEntryForWeek(entry, weekStart)
  );

  const clearInteraction = useCallback(() => {
    interactionRef.current = null;
    setDragPreviewSynced(null);
    setCreatePreviewSynced(null);
    setMarqueeSynced(null);
  }, [setDragPreviewSynced, setCreatePreviewSynced, setMarqueeSynced]);

  const minuteAtPointer = (clientY, columnEl) => {
    const rect = columnEl.getBoundingClientRect();
    const ratio = (clientY - rect.top) / rect.height;
    return snapMinute(ratio * DAY_MINUTES, SNAP);
  };

  const handleDayDoubleClick = (e, dayIndex) => {
    if (e.shiftKey) return;
    const columnEl = e.currentTarget;
    const start = minuteAtPointer(e.clientY, columnEl);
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
      const startMinute = minuteAtPointer(e.clientY, columnEl);
      interactionRef.current = {
        type: "marquee",
        dayIndex,
        startPoint,
        startMinute,
        columnEl,
      };
      onSelect(new Set());
      window.addEventListener("pointermove", handleWindowPointerMove);
      window.addEventListener("pointerup", handleWindowPointerUp, { once: true });
      return;
    }

    // Shift + drag = create custom shift
    if (e.button !== 0) return;
    e.preventDefault();
    const columnEl = e.currentTarget;
    const startMinute = minuteAtPointer(e.clientY, columnEl);
    interactionRef.current = {
      type: "create",
      dayIndex,
      columnEl,
      startMinute,
      currentMinute: startMinute,
    };
    setCreatePreviewSynced({
      dayIndex,
      startMinute,
      endMinute: startMinute,
    });
    window.addEventListener("pointermove", handleWindowPointerMove);
    window.addEventListener("pointerup", handleWindowPointerUp, { once: true });
  };

  const handleSegmentPointerDown = (e, segment) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const original = entries.find((entry) => entry.id === segment.id);
    if (!original) return;

    const isSelected = selectedIdsRef.current.has(segment.id);
    if (!isSelected) {
      onSelect(new Set([segment.id]));
    }

    const startPoint = { x: e.clientX, y: e.clientY };
    interactionRef.current = {
      type: "press",
      segment,
      original,
      startPoint,
      moved: false,
      dragging: false,
    };

    window.addEventListener("pointermove", handleWindowPointerMove);
    window.addEventListener("pointerup", handleWindowPointerUp, { once: true });
  };

  const handleWindowPointerMove = (e) => {
    const interaction = interactionRef.current;
    if (!interaction) return;

    if (interaction.type === "press") {
      const dx = e.clientX - interaction.startPoint.x;
      const dy = e.clientY - interaction.startPoint.y;
      const distance = Math.hypot(dx, dy);
      if (distance > DRAG_THRESHOLD_PX) {
        interaction.moved = true;
        if (!interaction.dragging) {
          interaction.dragging = true;
          setDragPreviewSynced({
            ids: selectedIdsRef.current.has(interaction.segment.id)
              ? Array.from(selectedIdsRef.current)
              : [interaction.segment.id],
            deltaMinutes: 0,
            deltaDays: 0,
          });
        }
      }

      if (interaction.dragging) {
        const columnEl = interaction.segment.columnEl || gridRef.current;
        const dayWidth = columnEl.clientWidth / 7;
        const deltaDays = Math.round(dx / dayWidth);
        const deltaMinutes = Math.round((dy / columnEl.clientHeight) * DAY_MINUTES / SNAP) * SNAP;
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

    if (interaction.type === "create") {
      const currentMinute = minuteAtPointer(e.clientY, interaction.columnEl);
      interaction.currentMinute = currentMinute;
      setCreatePreviewSynced({
        dayIndex: interaction.dayIndex,
        startMinute: Math.min(interaction.startMinute, currentMinute),
        endMinute: Math.max(interaction.startMinute, currentMinute),
      });
      return;
    }

    if (interaction.type === "marquee") {
      const currentPoint = { x: e.clientX, y: e.clientY };
      setMarqueeSynced({
        rect: rectFromPointer(interaction.startPoint, currentPoint),
      });
      return;
    }
  };

  const handleWindowPointerUp = (e) => {
    window.removeEventListener("pointermove", handleWindowPointerMove);
    const interaction = interactionRef.current;
    if (!interaction) return;

    if (interaction.type === "press") {
      if (!interaction.moved && !interaction.dragging) {
        onEdit(interaction.segment);
      } else if (interaction.dragging && dragPreviewRef.current) {
        onMove(
          dragPreviewRef.current.ids,
          dragPreviewRef.current.deltaMinutes,
          dragPreviewRef.current.deltaDays
        );
      }
    }

    if (interaction.type === "create" && createPreviewRef.current) {
      const preview = createPreviewRef.current;
      const start = Math.min(preview.startMinute, preview.endMinute);
      const end = Math.max(preview.startMinute, preview.endMinute);
      if (end - start >= 30) {
        onCreate({
          scheduleDate: addDays(weekStart, preview.dayIndex),
          startMinute: start,
          endMinute: end,
          roomName: activeRoom,
        });
      }
    }

    if (interaction.type === "marquee" && marqueeRef.current) {
      const selected = new Set();
      segments.forEach((segment) => {
        const cardEl = document.querySelector(`[data-segment-key="${segment.segmentKey}"]`);
        if (cardEl) {
          const rect = elementRect(cardEl);
          if (rectanglesIntersect(marqueeRef.current.rect, rect)) {
            selected.add(segment.id);
          }
        }
      });
      onSelect(selected);
    }

    clearInteraction();
  };

  const displayedSegments = segments.map((segment) => {
    let previewStart = segment.startMinute;
    let previewEnd = segment.endMinute;
    let previewDay = segment.dayIndex;
    let previewDate = segment.scheduleDate;

    if (
      dragPreview &&
      dragPreview.ids.includes(segment.id)
    ) {
      previewStart += dragPreview.deltaMinutes;
      previewEnd += dragPreview.deltaMinutes;
      previewDay += dragPreview.deltaDays;
      previewDate = addDays(segment.scheduleDate, dragPreview.deltaDays);
    }

    return {
      ...segment,
      displayStartMinute: previewStart,
      displayEndMinute: previewEnd,
      displayDayIndex: previewDay,
      displayDate: previewDate,
    };
  });

  return (
    <div
      ref={gridRef}
      className="flex flex-col h-full border border-ed-border rounded-xl bg-ed-surface overflow-auto select-none [touch-action:none]"
    >
      {/* Header */}
      <div className="flex border-b border-ed-border sticky top-0 z-10 bg-ed-surface-soft min-w-[800px]">
        <div className="w-14 shrink-0 border-r border-ed-border bg-ed-surface-soft" />
        {weekDays.map((date, idx) => {
          const isPasteTarget =
            (hoverDayIndex === idx || fixedPasteDayIndex === idx) &&
            clipboard.length > 0;
          return (
            <div
              key={date}
              className={`flex-1 px-2 py-2 text-center border-r border-ed-border last:border-r-0 transition-colors ${
                isPasteTarget
                  ? "bg-ed-accent/15 text-ed-accent"
                  : "bg-ed-surface-soft"
              }`}
              onClick={() => setPasteTarget(idx, { fixed: true })}
              onPointerEnter={() => {
                setHoverDayIndex(idx);
                setPasteTarget(idx);
              }}
              onPointerLeave={() => clearHoverPasteTarget(idx)}
              title="点击固定为粘贴目标日期"
            >
              <div className={`text-xs ${isPasteTarget ? "font-medium" : "text-ed-muted"}`}>
                {["周一", "周二", "周三", "周四", "周五", "周六", "周日"][idx]}
              </div>
              <div className="text-sm font-semibold">{date.slice(5)}</div>
              {isPasteTarget && (
                <div className="mt-1 text-[10px] font-medium uppercase tracking-wider">
                  {fixedPasteDayIndex === idx ? "已固定粘贴目标" : "粘贴目标"}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Timeline body */}
      <div className="flex-1 relative min-w-[800px]">
        <div className="flex h-full min-h-[720px]">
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
            const isPasteTarget =
              (hoverDayIndex === dayIndex || fixedPasteDayIndex === dayIndex) &&
              clipboard.length > 0;
            return (
            <div
              key={date}
              className={`flex-1 relative border-r border-ed-border last:border-r-0 transition-colors ${
                isPasteTarget
                  ? "bg-ed-accent/10 ring-1 ring-inset ring-ed-accent/30"
                  : ""
              }`}
              onDoubleClick={(e) => handleDayDoubleClick(e, dayIndex)}
              onPointerDown={(e) => handleDayPointerDown(e, dayIndex)}
              onPointerEnter={() => {
                setHoverDayIndex(dayIndex);
                setPasteTarget(dayIndex);
              }}
              onPointerLeave={() => clearHoverPasteTarget(dayIndex)}
            >
              {/* Paste target badge */}
              {isPasteTarget && (
                <div className="absolute top-2 left-1/2 -translate-x-1/2 z-20 px-2 py-1 rounded-full bg-ed-accent text-white text-[10px] font-medium shadow-sm pointer-events-none whitespace-nowrap">
                  按 Ctrl+V 粘贴到 {date.slice(5)}
                </div>
              )}

              {/* Hour grid lines */}
              {HOUR_MARKS.map((hour) => (
                <div
                  key={hour}
                  className="absolute left-0 right-0 border-t border-ed-border/50"
                  style={{ top: `${(hour / 24) * 100}%` }}
                />
              ))}

              {/* Create preview */}
              {createPreview && createPreview.dayIndex === dayIndex && (
                <div
                  className="absolute inset-x-2 rounded-md bg-ed-accent/20 border border-ed-accent/40"
                  style={{
                    top: `${(Math.min(createPreview.startMinute, createPreview.endMinute) / DAY_MINUTES) * 100}%`,
                    height: `${(Math.abs(createPreview.endMinute - createPreview.startMinute) / DAY_MINUTES) * 100}%`,
                  }}
                />
              )}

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
                    onClick={() => {}}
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

function rectanglesIntersect(first, second) {
  return !(
    first.right < second.left ||
    first.left > second.right ||
    first.bottom < second.top ||
    first.top > second.bottom
  );
}
