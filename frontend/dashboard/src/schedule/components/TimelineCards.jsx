import { entryLayout, DAY_MINUTES } from "@/lib/timeline";
import { minuteLabel } from "@/lib/date";
import { formatDuration } from "@/schedule/lib/timeline-rendering";
import { Lock } from "lucide-react";

export function ShiftCard({
  segment,
  isSelected,
  isTimeConflict = false,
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
  const accountText = String(segment.accountName || "").trim();
  const accountDisplayText = accountText || "账号待指定";
  const compactTitle = isLocked
    ? `${hostText} · ${displayTimeText}`
    : `${displayTimeText} · ${hostText}`;
  const cardLabel = `${hostText}，${displayTimeText}${
    `，${accountDisplayText}`
  }${
    isLocked
      ? `，已开播${
          segment.isCorrected ? `，已修正 v${segment.correctionCount}` : ""
        }；可修正原排班，实际时间请到直播数据单调整`
      : ""
  }`;

  return (
    <div
      {...rest}
      role="button"
       tabIndex={0}
       aria-pressed={isSelected}
       className={`absolute inset-x-1 rounded-md border px-1.5 py-0.5 text-xs leading-tight overflow-hidden transition-colors select-none shadow-sm ${
         isTimeConflict
           ? "cursor-pointer border-ed-danger bg-ed-danger-soft ring-2 ring-ed-danger/55 shadow-md"
           : isSelected
           ? "bg-ed-accent/30 border-ed-accent ring-2 ring-ed-accent/60 shadow-md pl-2.5"
           : isLocked
             ? "cursor-pointer bg-ed-surface-soft border-ed-warning/45 hover:bg-ed-warning-soft"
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
        if (event.key === "Enter") {
          event.preventDefault();
          event.stopPropagation();
          onDoubleClick?.(segment);
        }
      }}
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
      <div className="flex min-w-0 items-center gap-1 text-[13px] font-semibold leading-tight text-ed-ink">
        {isLocked && (
          <Lock
            className="h-3.5 w-3.5 shrink-0 text-ed-warning"
            aria-label="已锁定排班"
          />
        )}
        <span className="truncate">{isCompact ? compactTitle : hostText}</span>
      </div>
      {!isCompact && (
        <div className="text-[11px] font-medium text-ed-ink-soft truncate">
          {segment.continuation && (
            <span className="text-ed-muted">接上日 · </span>
          )}
          {displayTimeText}
        </div>
      )}
      {(showMeta || !accountText) && (
        <div className="text-[11px] leading-tight text-ed-muted truncate">
          {accountDisplayText}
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
