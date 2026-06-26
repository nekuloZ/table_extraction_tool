import { splitEntryForWeek, entryLayout, DAY_MINUTES } from "@/lib/timeline";
import { minuteLabel } from "@/lib/date";

const HOUR_LABELS = Array.from({ length: 24 }, (_, i) => i);

function formatHour(hour) {
  return `${String(hour).padStart(2, "0")}:00`;
}

function ShiftCard({ segment, onClick }) {
  const { topPercent, heightPercent } = entryLayout(segment);
  const durationHours = (segment.endMinute - segment.startMinute) / 60;

  return (
    <div
      className="absolute inset-x-1 rounded-md border border-ed-primary/20 bg-ed-primary/10 px-1 py-0.5 text-xs overflow-hidden cursor-pointer hover:bg-ed-primary/20 transition-colors"
      style={{
        top: `${topPercent}%`,
        height: `${Math.max(heightPercent, 1.5)}%`,
      }}
      title={`${segment.hostNames?.join(", ")} ${minuteLabel(
        segment.startMinute
      )}-${minuteLabel(segment.endMinute)}`}
      onClick={() => onClick(segment)}
    >
      <div className="font-medium text-ed-ink truncate">
        {segment.continuation && <span className="text-ed-muted">接上日 · </span>}
        {segment.hostNames?.join(", ")}
      </div>
      {durationHours >= 1 && (
        <>
          <div className="text-ed-ink-soft truncate">{segment.accountName}</div>
          <div className="text-ed-muted truncate">{segment.operatorName}</div>
        </>
      )}
    </div>
  );
}

export function TimelineGrid({ weekStart, weekDays, entries, onEdit }) {
  const segments = entries.flatMap((entry) =>
    splitEntryForWeek(entry, weekStart)
  );

  return (
    <div className="flex flex-col h-full border border-ed-border rounded-xl bg-ed-surface overflow-hidden">
      {/* Header */}
      <div className="flex border-b border-ed-border">
        <div className="w-14 shrink-0 border-r border-ed-border bg-ed-surface-soft" />
        {weekDays.map((date, idx) => (
          <div
            key={date}
            className="flex-1 px-2 py-2 text-center border-r border-ed-border last:border-r-0 bg-ed-surface-soft"
          >
            <div className="text-xs text-ed-muted">
              {["周一", "周二", "周三", "周四", "周五", "周六", "周日"][idx]}
            </div>
            <div className="text-sm font-semibold text-ed-ink">{date.slice(5)}</div>
          </div>
        ))}
      </div>

      {/* Timeline body */}
      <div className="flex-1 overflow-y-auto relative">
        <div className="flex min-h-[720px]">
          {/* Hour labels */}
          <div className="w-14 shrink-0 relative border-r border-ed-border bg-ed-surface-soft">
            {HOUR_LABELS.map((hour) => (
              <div
                key={hour}
                className="absolute right-1 text-xs text-ed-muted -translate-y-1/2"
                style={{ top: `${(hour / 24) * 100}%` }}
              >
                {formatHour(hour)}
              </div>
            ))}
          </div>

          {/* Days */}
          {weekDays.map((date, dayIndex) => (
            <div
              key={date}
              className="flex-1 relative border-r border-ed-border last:border-r-0"
            >
              {/* Hour grid lines */}
              {HOUR_LABELS.map((hour) => (
                <div
                  key={hour}
                  className="absolute left-0 right-0 border-b border-ed-border/50"
                  style={{ top: `${(hour / 24) * 100}%` }}
                />
              ))}

              {/* Segments */}
              {segments
                .filter((s) => s.dayIndex === dayIndex)
                .map((segment) => (
                  <ShiftCard
                    key={segment.segmentKey}
                    segment={segment}
                    onClick={onEdit}
                  />
                ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
