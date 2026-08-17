import { CalendarDays } from "lucide-react";
import { SheetStatusPresentation } from "@/components/SheetStatusPresentation";
import { timeRange } from "@/lib/date";

const WEEKDAY_LABELS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

function visibleDaySheets(day, selectedRoom) {
  return selectedRoom
    ? day.sheets.filter((sheet) => sheet.roomName === selectedRoom)
    : day.sheets;
}

function SheetCards({ day, statusMeta, selectedRoom, onSelectSheet }) {
  const sheets = visibleDaySheets(day, selectedRoom);
  if (day.failed) {
    return (
      <p className="rounded border border-ed-danger/35 bg-ed-danger-soft px-2 py-2 text-xs text-ed-danger">
        当天读取失败
      </p>
    );
  }
  if (!sheets.length) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-ed-muted">
        <CalendarDays className="h-3.5 w-3.5" />暂无数据单
      </span>
    );
  }
  return (
    <div className="space-y-2">
      {sheets.map((sheet) => (
        <button
          key={`${day.businessDate}-${sheet.id}`}
          type="button"
          onClick={() => onSelectSheet?.(day.businessDate, sheet.id)}
          aria-label={`${day.businessDate} ${sheet.hostName || "未填写主播"} ${timeRange(sheet)}，查看数据单详情`}
          className="block w-full rounded-md border border-ed-border bg-ed-surface-soft p-2 text-left transition-colors hover:border-ed-primary hover:bg-ed-surface focus:outline-none focus:ring-2 focus:ring-ed-primary/30"
        >
          <div className="flex items-start justify-between gap-1.5">
            <span className="font-mono text-xs font-semibold text-ed-primary">{timeRange(sheet)}</span>
            <SheetStatusPresentation status={sheet.status} statusMeta={statusMeta} />
          </div>
          <strong className="mt-1 block truncate text-sm text-ed-ink">{sheet.hostName || "主播未填写"}</strong>
          <span className="mt-0.5 block truncate text-xs text-ed-muted">
            {sheet.roomName || "直播间未填写"} · {sheet.accountName || "账号未填写"}
          </span>
          {sheet.isScheduleOrphaned ? (
            <span className="mt-1 inline-block text-xs text-ed-warning">排班已删除 · 仅历史查看</span>
          ) : null}
        </button>
      ))}
    </div>
  );
}

function DayHeading({ day, label, selectedRoom }) {
  const sheets = visibleDaySheets(day, selectedRoom);
  const activeCount = sheets.filter((sheet) => !sheet.isScheduleOrphaned).length;
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <strong className="text-sm text-ed-ink">
        <span className="mr-2 text-xs font-semibold text-ed-muted">{label}</span>
        <span className="font-mono">{day.businessDate.slice(5).replace("-", "/")}</span>
      </strong>
      <span className="rounded bg-ed-primary/10 px-1.5 py-0.5 text-xs font-semibold text-ed-primary">{activeCount} 单</span>
    </div>
  );
}

export function SheetWeekGrid({
  week,
  statusMeta,
  title,
  initialLoading,
  selectedRoom,
  onSelectSheet,
}) {
  if (initialLoading && !week.days.length) {
    return (
      <div className="flex min-h-[420px] items-center justify-center rounded-lg border border-ed-border bg-ed-surface text-sm text-ed-muted">
        正在读取本周数据单…
      </div>
    );
  }

  const days = week.days.map((day) => ({
    ...day,
    failed: week.failedDates.includes(day.businessDate),
  }));

  return (
    <section aria-label={`${week.startDate} 起 ${title}周视图`} className="overflow-hidden rounded-lg border border-ed-border bg-ed-surface">
      <div className="hidden md:block">
        <div className="grid grid-cols-7 border-b border-ed-border bg-ed-surface-soft">
          {WEEKDAY_LABELS.map((label) => (
            <div key={label} className="px-3 py-2 text-center text-xs font-semibold text-ed-muted">{label}</div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {days.map((day, index) => (
            <div key={day.businessDate} className="min-h-[420px] border-b border-r border-ed-border p-2 last:border-r-0">
              <DayHeading day={day} label={WEEKDAY_LABELS[index]} selectedRoom={selectedRoom} />
              <SheetCards day={day} statusMeta={statusMeta} selectedRoom={selectedRoom} onSelectSheet={onSelectSheet} />
            </div>
          ))}
        </div>
      </div>

      <div className="divide-y divide-ed-border md:hidden">
        {days.map((day, index) => (
          <section key={day.businessDate} className="p-3">
            <DayHeading day={day} label={WEEKDAY_LABELS[index]} selectedRoom={selectedRoom} />
            <SheetCards day={day} statusMeta={statusMeta} selectedRoom={selectedRoom} onSelectSheet={onSelectSheet} />
          </section>
        ))}
      </div>
    </section>
  );
}
