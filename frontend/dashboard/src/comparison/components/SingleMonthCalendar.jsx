import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"];

function parseLocal(dateStr) {
  if (!dateStr) return null;
  const [year, month, day] = dateStr.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function formatDate(date) {
  if (!date) return "";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function isSameDay(a, b) {
  if (!a || !b) return false;
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function isBetween(date, start, end) {
  if (!start || !end) return false;
  const d = date.getTime();
  const s = start.getTime();
  const e = end.getTime();
  return d > Math.min(s, e) && d < Math.max(s, e);
}

function startOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function addMonths(date, months) {
  return new Date(date.getFullYear(), date.getMonth() + months, 1);
}

function getMonthWeeks(date) {
  const firstDay = startOfMonth(date);
  let dayOfWeek = firstDay.getDay() - 1;
  if (dayOfWeek < 0) dayOfWeek = 6;
  const daysInMonth = new Date(
    date.getFullYear(),
    date.getMonth() + 1,
    0
  ).getDate();

  const weeks = [];
  let week = new Array(dayOfWeek).fill(null);
  for (let day = 1; day <= daysInMonth; day += 1) {
    week.push(new Date(date.getFullYear(), date.getMonth(), day));
    if (week.length === 7) {
      weeks.push(week);
      week = [];
    }
  }
  if (week.length > 0) {
    while (week.length < 7) {
      week.push(null);
    }
    weeks.push(week);
  }
  return weeks;
}

export default function SingleMonthCalendar({ startDate, endDate, onChange }) {
  const today = parseLocal(startDate) || new Date();
  const [viewDate, setViewDate] = useState(startOfMonth(today));
  const [hoverDate, setHoverDate] = useState(null);

  const start = parseLocal(startDate);
  const end = parseLocal(endDate);

  const weeks = useMemo(() => getMonthWeeks(viewDate), [viewDate]);
  const monthLabel = `${viewDate.getFullYear()}年${viewDate.getMonth() + 1}月`;

  function handlePrev() {
    setViewDate((prev) => addMonths(prev, -1));
  }

  function handleNext() {
    setViewDate((prev) => addMonths(prev, 1));
  }

  function handleDayClick(date) {
    if (!start || (start && end)) {
      onChange({ startDate: formatDate(date), endDate: "" });
      setHoverDate(null);
    } else if (start && !end) {
      if (date.getTime() >= start.getTime()) {
        onChange({ startDate: formatDate(start), endDate: formatDate(date) });
      } else {
        onChange({ startDate: formatDate(date), endDate: formatDate(start) });
      }
      setHoverDate(null);
    }
  }

  function handleDayEnter(date) {
    if (start && !end) {
      setHoverDate(date);
    }
  }

  function handleDayLeave() {
    setHoverDate(null);
  }

  const hasRange = start && end;
  const previewEnd = hoverDate && start && !end ? hoverDate : end;

  return (
    <div className="p-3">
      <div className="mb-2 flex items-center justify-between px-1">
        <button
          type="button"
          onClick={handlePrev}
          className="rounded-md p-1 text-ed-muted transition-colors hover:bg-ed-surface-soft hover:text-ed-ink"
          aria-label="上一月"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="text-sm font-semibold text-ed-ink">{monthLabel}</span>
        <button
          type="button"
          onClick={handleNext}
          className="rounded-md p-1 text-ed-muted transition-colors hover:bg-ed-surface-soft hover:text-ed-ink"
          aria-label="下一月"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      <div className="mb-1 grid grid-cols-7 text-center">
        {WEEKDAYS.map((day) => (
          <div key={day} className="py-1 text-[11px] font-medium text-ed-muted">
            {day}
          </div>
        ))}
      </div>

      <div className="space-y-0.5">
        {weeks.map((week, weekIndex) => (
          <div key={weekIndex} className="grid grid-cols-7 text-center">
            {week.map((date, dayIndex) => {
              if (!date) {
                return <div key={dayIndex} className="h-7 w-7" />;
              }
              const isStart = isSameDay(date, start);
              const isEnd = isSameDay(date, end);
              const isPreviewEnd = isSameDay(date, previewEnd) && !isEnd;
              const inRange =
                isStart ||
                isEnd ||
                isBetween(date, start, end) ||
                isBetween(date, start, hoverDate);
              const isHoverPreview =
                hoverDate && !isStart && !isEnd && isBetween(date, start, hoverDate);
              const isToday = isSameDay(date, new Date());

              let cellClass =
                "h-7 w-7 text-xs rounded-full flex items-center justify-center transition-all duration-150 ";

              if (isStart || isEnd) {
                cellClass += "bg-ed-ink text-white font-semibold shadow-sm";
              } else if (isPreviewEnd) {
                cellClass += "bg-ed-ink/80 text-white font-medium";
              } else if (inRange) {
                cellClass += "bg-ed-ink/10 text-ed-ink font-medium";
              } else if (isHoverPreview) {
                cellClass += "bg-ed-ink/5 text-ed-ink";
              } else {
                cellClass += "text-ed-ink hover:bg-ed-surface-soft";
              }

              if (isToday && !isStart && !isEnd) {
                cellClass += " ring-1 ring-ed-primary/40";
              }

              return (
                <button
                  key={dayIndex}
                  type="button"
                  onClick={() => handleDayClick(date)}
                  onMouseEnter={() => handleDayEnter(date)}
                  onMouseLeave={handleDayLeave}
                  className={cellClass}
                >
                  {date.getDate()}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      <div className="mt-3 border-t border-ed-border pt-2 text-center">
        <span className="text-xs text-ed-muted">已选 </span>
        <span className="text-xs font-medium text-ed-ink">
          {startDate || "—"}
          {endDate ? ` ~ ${endDate}` : startDate ? " ~ 点选结束日" : ""}
        </span>
      </div>
    </div>
  );
}
