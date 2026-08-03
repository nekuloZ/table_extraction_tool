import { entryLayout, DAY_MINUTES } from "@/lib/timeline";
import { minuteLabel } from "@/lib/date";
import { formatDuration } from "@/schedule/lib/timeline-rendering";
import { Lock } from "lucide-react";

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

export function ShiftCard({
  segment,
  isSelected,
  onPointerDown,
  onResizePointerDown,
  onDoubleClick,
  onKeyboardSelect,
  onContextMenu,
  ...rest
}) {
  const { topPercent, heightPercent } = entryLayout(segment);
  const durationMinutes = segment.endMinute - segment.startMinute;
  const originalDurationMinutes =
    Number(segment.originalEndMinute ?? segment.endMinute) -
    Number(segment.originalStartMinute ?? segment.startMinute);
  const isCompact = durationMinutes < 60;
  const isLocked = Boolean(segment.isLocked);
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
  const cardLabel = `${hostText}，${displayTimeText}${
    metaText ? `，${metaText}` : ""
  }${isLocked ? "，已开播，排班不可修改" : ""}`;

  return (
    <div
      {...rest}
      role="button"
       tabIndex={0}
       aria-pressed={isSelected}
       aria-disabled={isLocked}
       className={`absolute inset-x-1 rounded-md border px-1.5 py-0.5 text-xs leading-tight overflow-hidden transition-colors select-none shadow-sm ${
         isSelected
           ? "bg-ed-accent/30 border-ed-accent ring-2 ring-ed-accent/60 shadow-md pl-2.5"
           : isLocked
             ? "cursor-not-allowed bg-ed-surface-soft border-ed-warning/45"
             : "cursor-pointer bg-ed-primary/15 border-ed-primary/35 hover:bg-ed-primary/25"
      }`}
      style={{
        top: `${topPercent}%`,
        height: `${Math.max(heightPercent, 1.8)}%`,
      }}
      title={cardLabel}
      aria-label={cardLabel}
      onPointerDown={(e) => onPointerDown(e, segment)}
      onKeyDown={(event) => {
         if (event.key === " " && !isLocked) {
          event.preventDefault();
          event.stopPropagation();
          onKeyboardSelect?.(segment);
          return;
        }
        if (event.key === "Enter" && !isLocked) {
          event.preventDefault();
          event.stopPropagation();
          onDoubleClick?.(segment);
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
         if (!isLocked) onContextMenu?.(e, segment);
      }}
      onDoubleClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
         if (!isLocked) onDoubleClick(segment);
      }}
    >
      {isSelected && (
        <span className="absolute left-0 top-1 bottom-1 w-1 rounded-r bg-ed-accent" />
      )}
      {segment.isFirstSegment && !isLocked && (
        <div
          data-resize-handle="start"
          className="absolute inset-x-1 top-0 z-10 h-2 cursor-ns-resize rounded-t-md"
          title="拖动调整开始时间"
          onPointerDown={(e) => onResizePointerDown(e, segment, "start")}
        />
      )}
      {segment.isLastSegment && !isLocked && (
        <div
          data-resize-handle="end"
          className="absolute inset-x-1 bottom-0 z-10 h-2 cursor-ns-resize rounded-b-md"
          title="拖动调整结束时间"
          onPointerDown={(e) => onResizePointerDown(e, segment, "end")}
        />
      )}
      <div className="text-[11px] font-semibold text-ed-ink truncate">
        {isLocked ? <span className="inline-flex items-center gap-1"><Lock className="h-3 w-3" />已开播</span> : isCompact ? timeText : hostText}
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

export function TimeGuideLine({ minute, tone = "anchor", label }) {
  const isNow = tone === "now";
  const isHover = tone === "hover";
  return (
    <div
      className={`absolute left-0 right-0 z-30 pointer-events-none border-t-2 border-dashed ${
        isNow
          ? "border-ed-info"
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
              ? "bg-ed-info text-ed-surface"
              : isHover
                ? "bg-ed-accent/80 text-ed-surface"
                : "bg-ed-accent text-ed-surface"
          }`}
        >
          {label}
        </span>
      )}
    </div>
  );
}

export function PreviewCard({ segment }) {
  const { topPercent, heightPercent } = entryLayout(segment);
  const timeText = `${minuteLabel(segment.startMinute, {
    compact: true,
  })}-${minuteLabel(segment.endMinute, { compact: true })}`;
  const isShifted = segment.previewKind === "shifted";
  return (
    <div
      className={`absolute inset-x-1 z-20 rounded-md border border-dashed px-1 py-0.5 text-xs pointer-events-none ${
        segment.hasConflict || segment.previewKind === "blocked"
          ? "border-ed-danger bg-ed-danger-soft text-ed-danger"
          : isShifted
            ? "border-ed-warning bg-ed-warning-soft text-ed-warning"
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

export function CreatePreviewCard({ preview, minShiftMinutes = 30 }) {
  const start = Math.min(preview.startMinute, preview.endMinute);
  const end = Math.max(preview.startMinute, preview.endMinute);
  const duration = end - start;
  const topPercent = (start / DAY_MINUTES) * 100;
  const heightPercent =
    (Math.max(duration, minShiftMinutes) / DAY_MINUTES) * 100;
  const ready = preview.isActive && duration >= minShiftMinutes;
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
