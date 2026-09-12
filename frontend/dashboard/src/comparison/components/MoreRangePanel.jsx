import { useEffect, useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from "lucide-react";

const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"];
const MONTHS = [
  "1月",
  "2月",
  "3月",
  "4月",
  "5月",
  "6月",
  "7月",
  "8月",
  "9月",
  "10月",
  "11月",
  "12月",
];

function parseLocal(dateStr) {
  if (!dateStr) return null;
  const [year, month, day] = dateStr.split("-").map(Number);
  if (!year || !month || !day) return null;
  return new Date(year, month - 1, day);
}

function formatDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function startOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function endOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0);
}

function addDays(date, days) {
  const next = startOfDay(date);
  next.setDate(next.getDate() + days);
  return next;
}

function addMonths(date, months) {
  return new Date(date.getFullYear(), date.getMonth() + months, 1);
}

function addYears(date, years) {
  return new Date(date.getFullYear() + years, date.getMonth(), 1);
}

function startOfWeek(date) {
  const d = startOfDay(date);
  const day = d.getDay();
  const offset = day === 0 ? -6 : 1 - day;
  return addDays(d, offset);
}

function endOfWeek(date) {
  return addDays(startOfWeek(date), 6);
}

function isSameDay(a, b) {
  return (
    a &&
    b &&
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function isSameMonth(a, b) {
  return (
    a &&
    b &&
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth()
  );
}

function isSameWeek(a, b) {
  return isSameDay(startOfWeek(a), startOfWeek(b));
}

function getMonthMatrix(viewDate) {
  const first = startOfMonth(viewDate);
  const gridStart = startOfWeek(first);
  const days = [];
  for (let i = 0; i < 42; i += 1) {
    days.push(addDays(gridStart, i));
  }
  return Array.from({ length: 6 }, (_, index) =>
    days.slice(index * 7, index * 7 + 7)
  );
}

function getIsoWeekNumber(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
}

function buildNaturalRange(type, date) {
  if (type === "naturalWeek") {
    const start = startOfWeek(date);
    const end = endOfWeek(date);
    return {
      type,
      date: formatDate(start),
      startDate: formatDate(start),
      endDate: formatDate(end),
    };
  }

  if (type === "naturalMonth") {
    const start = startOfMonth(date);
    const end = endOfMonth(date);
    return {
      type,
      date: formatDate(start),
      startDate: formatDate(start),
      endDate: formatDate(end),
    };
  }

  return {
    type: "naturalDay",
    date: formatDate(date),
    startDate: formatDate(date),
    endDate: formatDate(date),
  };
}

function PickerHeader({ label, onPrev, onNext, onPrevLarge, onNextLarge }) {
  return (
    <div className="flex items-center justify-between border-b border-ed-border px-1 pb-2">
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={onPrevLarge}
          className="rounded-md p-1 text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink"
          aria-label="上一年"
        >
          <ChevronsLeft className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onPrev}
          className="rounded-md p-1 text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink"
          aria-label="上一月"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="text-sm font-semibold text-ed-ink">{label}</div>
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={onNext}
          className="rounded-md p-1 text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink"
          aria-label="下一月"
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onNextLarge}
          className="rounded-md p-1 text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink"
          aria-label="下一年"
        >
          <ChevronsRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

function DayPicker({ viewDate, selectedDate, onViewDateChange, onSelect }) {
  const weeks = useMemo(() => getMonthMatrix(viewDate), [viewDate]);
  const label = `${viewDate.getFullYear()}年 ${viewDate.getMonth() + 1}月`;

  return (
    <div className="w-[292px]">
      <PickerHeader
        label={label}
        onPrev={() => onViewDateChange(addMonths(viewDate, -1))}
        onNext={() => onViewDateChange(addMonths(viewDate, 1))}
        onPrevLarge={() => onViewDateChange(addYears(viewDate, -1))}
        onNextLarge={() => onViewDateChange(addYears(viewDate, 1))}
      />
      <div className="mt-2 grid grid-cols-7 text-center">
        {WEEKDAYS.map((day) => (
          <div key={day} className="py-1 text-xs text-ed-muted">
            {day}
          </div>
        ))}
      </div>
      <div className="space-y-0.5">
        {weeks.map((week) => (
          <div key={formatDate(week[0])} className="grid grid-cols-7 text-center">
            {week.map((date) => {
              const outsideMonth = !isSameMonth(date, viewDate);
              const selected = isSameDay(date, selectedDate);
              return (
                <button
                  key={formatDate(date)}
                  type="button"
                  aria-label={formatDate(date)}
                  onClick={() => onSelect(buildNaturalRange("naturalDay", date))}
                  className={[
                    "mx-auto flex h-8 w-8 items-center justify-center rounded-md text-sm transition-colors",
                    selected
                      ? "bg-ed-ink text-white"
                      : outsideMonth
                      ? "text-ed-muted/45 hover:bg-ed-surface-soft hover:text-ed-ink-soft"
                      : "text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink",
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
  );
}

function WeekPicker({ viewDate, selectedDate, onViewDateChange, onSelect }) {
  const weeks = useMemo(() => getMonthMatrix(viewDate), [viewDate]);
  const label = `${viewDate.getFullYear()}年 ${viewDate.getMonth() + 1}月`;

  return (
    <div className="w-[292px]">
      <PickerHeader
        label={label}
        onPrev={() => onViewDateChange(addMonths(viewDate, -1))}
        onNext={() => onViewDateChange(addMonths(viewDate, 1))}
        onPrevLarge={() => onViewDateChange(addYears(viewDate, -1))}
        onNextLarge={() => onViewDateChange(addYears(viewDate, 1))}
      />
      <div className="mt-2 grid grid-cols-[42px_repeat(7,1fr)] text-center">
        <div />
        {WEEKDAYS.map((day) => (
          <div key={day} className="py-1 text-xs text-ed-muted">
            {day}
          </div>
        ))}
      </div>
      <div className="space-y-0.5">
        {weeks.map((week) => {
          const selected = isSameWeek(week[0], selectedDate);
          return (
            <button
              key={formatDate(week[0])}
              type="button"
              aria-label={formatDate(week[0])+" 至 "+formatDate(week[6])}
              onClick={() => onSelect(buildNaturalRange("naturalWeek", week[0]))}
              className={[
                "grid w-full grid-cols-[42px_repeat(7,1fr)] rounded-md py-1 text-center text-sm transition-colors",
                selected
                  ? "bg-ed-ink/10 text-ed-ink"
                  : "text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink",
              ].join(" ")}
            >
              <span className="text-xs text-ed-muted">
                {getIsoWeekNumber(week[0])}周
              </span>
              {week.map((date) => (
                <span
                  key={formatDate(date)}
                  className={!isSameMonth(date, viewDate) ? "text-ed-muted/45" : ""}
                >
                  {date.getDate()}
                </span>
              ))}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function MonthPicker({ viewDate, selectedDate, onViewDateChange, onSelect }) {
  const year = viewDate.getFullYear();

  return (
    <div className="w-[292px]">
      <PickerHeader
        label={`${year}年`}
        onPrev={() => onViewDateChange(addYears(viewDate, -1))}
        onNext={() => onViewDateChange(addYears(viewDate, 1))}
        onPrevLarge={() => onViewDateChange(addYears(viewDate, -1))}
        onNextLarge={() => onViewDateChange(addYears(viewDate, 1))}
      />
      <div className="grid grid-cols-3 gap-x-4 gap-y-5 px-5 py-7">
        {MONTHS.map((month, index) => {
          const date = new Date(year, index, 1);
          const selected = isSameMonth(date, selectedDate);
          return (
            <button
              key={month}
              type="button"
              aria-label={year+"-"+String(index+1).padStart(2,"0")}
              onClick={() => onSelect(buildNaturalRange("naturalMonth", date))}
              className={[
                "rounded-md px-3 py-2 text-sm transition-colors",
                selected
                  ? "bg-ed-ink text-white"
                  : "text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink",
              ].join(" ")}
            >
              {month}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function MoreRangePanel({ type, selectedDate, onSelect }) {
  const selected = parseLocal(selectedDate) || new Date();
  const [viewDate, setViewDate] = useState(startOfMonth(selected));

  useEffect(() => {
    const nextSelected = parseLocal(selectedDate) || new Date();
    setViewDate(startOfMonth(nextSelected));
  }, [selectedDate, type]);

  if (type === "naturalWeek") {
    return (
      <WeekPicker
        viewDate={viewDate}
        selectedDate={selected}
        onViewDateChange={setViewDate}
        onSelect={onSelect}
      />
    );
  }

  if (type === "naturalMonth") {
    return (
      <MonthPicker
        viewDate={viewDate}
        selectedDate={selected}
        onViewDateChange={setViewDate}
        onSelect={onSelect}
      />
    );
  }

  return (
    <DayPicker
      viewDate={viewDate}
      selectedDate={selected}
      onViewDateChange={setViewDate}
      onSelect={onSelect}
    />
  );
}
