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
  const monthLabel = `${viewDate.getFullYear()}年 ${viewDate.getMonth() + 1}月`;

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

  return (
    <div className="space-y-2">
      <div className="text-xs font-medium text-ed-muted">自定义时间范围</div>
      <div className="inline-block p-3 rounded-xl border border-ed-border bg-ed-surface-soft">
        <div className="flex items-center justify-between mb-3 px-1">
          <button
            type="button"
            onClick={handlePrev}
            className="p-1 rounded-md hover:bg-ed-surface-soft text-ed-ink-soft"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-sm font-medium text-ed-ink">{monthLabel}</span>
          <button
            type="button"
            onClick={handleNext}
            className="p-1 rounded-md hover:bg-ed-surface-soft text-ed-ink-soft"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
        <div className="grid grid-cols-7 text-center mb-1">
          {WEEKDAYS.map((day) => (
            <div key={day} className="text-xs font-medium text-ed-muted py-1 w-8">
              {day}
            </div>
          ))}
        </div>
        <div className="space-y-0.5">
          {weeks.map((week, weekIndex) => (
            <div key={weekIndex} className="grid grid-cols-7 text-center">
              {week.map((date, dayIndex) => {
                if (!date) {
                  return <div key={dayIndex} className="h-8 w-8" />;
                }
                const isStart = isSameDay(date, start);
                const isEnd = isSameDay(date, end);
                const inRange =
                  isStart ||
                  isEnd ||
                  isBetween(date, start, end) ||
                  isBetween(date, start, hoverDate);
                const isHover = isSameDay(date, hoverDate);
                return (
                  <button
                    key={dayIndex}
                    type="button"
                    onClick={() => handleDayClick(date)}
                    onMouseEnter={() => handleDayEnter(date)}
                    onMouseLeave={handleDayLeave}
                    className={[
                      "h-8 w-8 text-xs rounded-full flex items-center justify-center transition-colors",
                      isStart || isEnd
                        ? "bg-ed-ink text-white"
                        : inRange
                        ? "bg-ed-ink/10 text-ed-ink"
                        : isHover
                        ? "bg-ed-surface-soft text-ed-ink"
                        : "text-ed-ink hover:bg-ed-surface-soft",
                    ].join(" ")}
                  >
                    {date.getDate()}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="text-xs text-ed-ink-soft">
        已选：
        <span className="ml-1 font-medium text-ed-ink">
          {startDate || "未选择"}
          {endDate ? ` ~ ${endDate}` : ""}
        </span>
      </div>
    </div>
  );
}
