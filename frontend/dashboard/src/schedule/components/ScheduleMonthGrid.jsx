import { CalendarDays } from "lucide-react";
import { shanghaiDate } from "@/lib/date";
import {
  buildMonthGridDays,
  groupEntriesByScheduleDate,
  groupShareRecordsByScheduleDate,
  isDateInMonth,
  shareStatusLabel,
} from "@/schedule/lib/month-calendar";

const WEEKDAY_LABELS = ["一", "二", "三", "四", "五", "六", "日"];

function shareStatusClass(status) {
  if (status === "sent") return "text-ed-success";
  if (["failed", "unknown"].includes(status)) return "text-ed-danger";
  if (status === "partial") return "text-ed-warning";
  return "text-ed-ink-soft";
}

export function ScheduleMonthGrid({
  month,
  entries = [],
  shareRecords = [],
  shareRecordsLoading = false,
  shareRecordsError = false,
  activeRoom,
  onSelectDate,
}) {
  const days = buildMonthGridDays(month);
  const entriesByDate = groupEntriesByScheduleDate(entries);
  const shareRecordsByDate = groupShareRecordsByScheduleDate(shareRecords);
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
          const inMonth = isDateInMonth(date, month);
          const isToday = date === today;
          const shareSummary = shareRecordsByDate.get(date);
          const outboundLabel = shareRecordsLoading
            ? "外发状态加载中"
            : shareRecordsError
              ? "外发状态未确认"
              : shareStatusLabel(shareSummary);
          return (
            <button
              key={date}
              type="button"
              onClick={() => onSelectDate?.(date)}
              aria-label={`${date}，${activeRoom || "当前直播间"} ${dayEntries.length} 条排班，${outboundLabel}，查看该周时间轴`}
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
              {dayEntries.length > 0 ? (
                <div className="rounded border border-ed-primary/20 bg-ed-primary/5 px-2 py-2 text-xs text-ed-ink">
                  <span className="font-medium text-ed-primary">
                    排班密度 · {dayEntries.length} 场
                  </span>
                  <span className="mt-1 block text-[11px] text-ed-muted">
                    点击进入时间线处理
                  </span>
                </div>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs text-ed-muted">
                  <CalendarDays className="h-3.5 w-3.5" />
                  暂无排班
                </span>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-ed-border pt-1 text-[10px]">
                <span
                  className={
                    shareRecordsLoading || shareRecordsError
                      ? "text-ed-muted"
                      : shareStatusClass(shareSummary?.status)
                  }
                >
                  外发 · {outboundLabel}
                </span>
                {!shareRecordsLoading &&
                  !shareRecordsError &&
                  shareSummary?.pendingCount > 0 && (
                    <span className="font-medium text-ed-warning">
                      待处理 {shareSummary.pendingCount}
                    </span>
                  )}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
