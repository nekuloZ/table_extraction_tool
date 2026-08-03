import { CalendarDays } from "lucide-react";
import { minuteLabel, shanghaiDate } from "@/lib/date";
import {
  buildMonthGridDays,
  groupEntriesByScheduleDate,
  isDateInMonth,
} from "@/schedule/lib/month-calendar";
import {
  controlShiftLabel,
  indexControlShifts,
} from "@/schedule/lib/control-shifts";

const WEEKDAY_LABELS = ["一", "二", "三", "四", "五", "六", "日"];
const MAX_VISIBLE_ENTRIES = 3;

export function ScheduleMonthGrid({
  month,
  entries = [],
  controlShifts = [],
  activeRoom,
  onSelectDate,
}) {
  const days = buildMonthGridDays(month);
  const entriesByDate = groupEntriesByScheduleDate(entries);
  const controlShiftByDate = indexControlShifts(controlShifts);
  const today = shanghaiDate();

  return (
    <section
      aria-label={`${month.slice(0, 7)} 月排班`}
      className="min-w-[880px] overflow-hidden rounded-lg border border-ed-border bg-ed-surface"
    >
      <div className="grid grid-cols-7 border-b border-ed-border bg-ed-surface-soft">
        {WEEKDAY_LABELS.map((label) => (
          <div key={label} className="px-3 py-2 text-center text-xs font-semibold text-ed-muted">
            周{label}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {days.map((date) => {
          const dayEntries = entriesByDate.get(date) || [];
          const controlShift = controlShiftByDate.get(date);
          const inMonth = isDateInMonth(date, month);
          const isToday = date === today;
          const visibleEntries = dayEntries.slice(0, MAX_VISIBLE_ENTRIES);
          const extraCount = dayEntries.length - visibleEntries.length;
          return (
            <button
              key={date}
              type="button"
              onClick={() => onSelectDate?.(date)}
              aria-label={`${date}，${activeRoom || "当前直播间"} ${dayEntries.length} 条排班，查看该周时间轴`}
              className={`min-h-36 border-b border-r border-ed-border p-2 text-left transition-colors focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ed-primary/35 hover:bg-ed-surface-soft ${
                inMonth ? "bg-ed-surface" : "bg-ed-surface-soft/50 text-ed-muted"
              }`}
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className={`inline-flex h-6 min-w-6 items-center justify-center rounded text-xs font-semibold ${
                  isToday ? "bg-ed-primary text-ed-surface" : "text-ed-ink"
                }`}>
                  {Number(date.slice(-2))}
                </span>
                {dayEntries.length > 0 && (
                  <span className="rounded bg-ed-primary/10 px-1.5 py-0.5 text-xs font-medium text-ed-primary">
                    {dayEntries.length} 场
                  </span>
                )}
              </div>
              {visibleEntries.length > 0 ? (
                <div className="space-y-1.5">
                  {visibleEntries.map((entry) => (
                    <div
                      key={entry.id}
                      className="rounded border border-ed-border bg-ed-surface-soft px-1.5 py-1 text-xs text-ed-ink"
                    >
                      <div className="truncate">
                        <span className="font-mono text-ed-primary">
                          {minuteLabel(entry.startMinute, { compact: true })}
                        </span>
                        <span className="ml-1">{entry.hostNames?.[0] || "主播未填写"}</span>
                      </div>
                    </div>
                  ))}
                  {extraCount > 0 && (
                    <p className="px-1 text-xs text-ed-muted">另有 {extraCount} 场</p>
                  )}
                </div>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs text-ed-muted">
                  <CalendarDays className="h-3.5 w-3.5" />
                  暂无排班
                </span>
              )}
              {controlShift && (
                <div
                  className="mt-2 truncate border-t border-ed-border pt-1 text-[10px] font-medium text-ed-ink-soft"
                  title={controlShiftLabel(controlShift)}
                >
                  {controlShift.earlyOperator} → {controlShift.lateOperator} · {minuteLabel(controlShift.handoffMinute, { compact: true })}
                </div>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}
