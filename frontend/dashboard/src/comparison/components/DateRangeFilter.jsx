import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { shanghaiDate } from "../utils";
import { resolveDateRange } from "../dataLoaders";
import SingleMonthCalendar from "./SingleMonthCalendar";
import MoreRangePanel from "./MoreRangePanel";

const ALL_RANGE_TYPES = [
  { id: "realtime", label: "实时" },
  { id: "last1Day", label: "近1天" },
  { id: "last7", label: "近7天" },
  { id: "last30", label: "近30天" },
  { id: "last90", label: "近90天" },
  { id: "naturalDay", label: "自然日" },
  { id: "naturalWeek", label: "自然周" },
  { id: "naturalMonth", label: "自然月" },
  { id: "custom", label: "自定义" },
];

const VISIBLE_TYPE_IDS = ["realtime", "last1Day", "last7", "custom"];
const MORE_TYPE_IDS = [
  "last30",
  "last90",
  "naturalDay",
  "naturalWeek",
  "naturalMonth",
];
const NATURAL_TYPE_IDS = ["naturalDay", "naturalWeek", "naturalMonth"];

export function getDefaultDateRangeParams() {
  const today = shanghaiDate();
  return {
    dateRangeType: "realtime",
    date: today,
    startDate: today,
    endDate: today,
  };
}

export function buildDateRangeParams(raw = new URLSearchParams()) {
  const defaults = getDefaultDateRangeParams();
  const params = {};
  for (const key of ["dateRangeType", "date", "startDate", "endDate"]) {
    const value = raw.get?.(key);
    params[key] =
      value !== undefined && value !== null
        ? String(value)
        : defaults[key];
  }
  return params;
}

function formatSlashDate(dateStr) {
  if (!dateStr) return "";
  return dateStr.replace(/-/g, "/");
}

function formatRange(params) {
  const { startDate, endDate } = resolveDateRange(params);
  if (startDate === endDate) {
    return formatSlashDate(startDate);
  }
  return `${formatSlashDate(startDate)} - ${formatSlashDate(endDate)}`;
}

function useOutsideClick(ref, onOutside) {
  useEffect(() => {
    function handler(event) {
      if (ref.current && !ref.current.contains(event.target)) {
        onOutside();
      }
    }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [ref, onOutside]);
}

export default function DateRangeFilter({ params, onChange }) {
  const [moreOpen, setMoreOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [morePanelType, setMorePanelType] = useState(
    MORE_TYPE_IDS.includes(params.dateRangeType)
      ? params.dateRangeType
      : "naturalDay"
  );
  const moreRef = useRef(null);
  const customRef = useRef(null);
  const isCustom = params.dateRangeType === "custom";
  const visibleTypes = ALL_RANGE_TYPES.filter((t) =>
    VISIBLE_TYPE_IDS.includes(t.id) && t.id !== "custom"
  );
  const moreTypes = ALL_RANGE_TYPES.filter((t) => MORE_TYPE_IDS.includes(t.id));
  const morePanelLabel =
    moreTypes.find((t) => t.id === morePanelType)?.label || "自然日";

  useOutsideClick(moreRef, () => setMoreOpen(false));
  useOutsideClick(customRef, () => setCustomOpen(false));

  useEffect(() => {
    if (!moreOpen) return;
    setMorePanelType(
      MORE_TYPE_IDS.includes(params.dateRangeType)
        ? params.dateRangeType
        : "naturalDay"
    );
  }, [moreOpen, params.dateRangeType]);

  const handleTypeChange = (type) => {
    onChange({ ...params, dateRangeType: type });
    setMoreOpen(false);
    setCustomOpen(false);
  };

  const handleMoreTypeClick = (type) => {
    if (NATURAL_TYPE_IDS.includes(type)) {
      setMorePanelType(type);
    } else {
      handleTypeChange(type);
    }
  };

  const handleNaturalRangeSelect = (range) => {
    onChange({
      ...params,
      dateRangeType: range.type,
      date: range.date,
      startDate: range.startDate,
      endDate: range.endDate,
    });
    setMoreOpen(false);
  };

  const handleCustomClick = () => {
    if (!isCustom) {
      onChange({ ...params, dateRangeType: "custom" });
    }
    setCustomOpen((prev) => !prev);
    setMoreOpen(false);
  };

  return (
    <div className="rounded-xl border border-ed-border bg-ed-surface p-3 shadow-sm md:p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {visibleTypes.map((type) => (
            <button
              key={type.id}
              type="button"
              onClick={() => handleTypeChange(type.id)}
              className={[
                "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                params.dateRangeType === type.id
                  ? "bg-ed-ink text-white"
                  : "border border-ed-border text-ed-ink-soft hover:bg-ed-surface-soft",
              ].join(" ")}
            >
              {type.label}
            </button>
          ))}

          <div className="relative" ref={customRef}>
            <button
              type="button"
              onClick={handleCustomClick}
              className={[
                "inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                isCustom || customOpen
                  ? "bg-ed-ink text-white"
                  : "border border-ed-border text-ed-ink-soft hover:bg-ed-surface-soft",
              ].join(" ")}
            >
              自定义
              <ChevronDown
                className={[
                  "h-3.5 w-3.5 transition-transform",
                  customOpen ? "rotate-180" : "",
                ].join(" ")}
              />
            </button>
            {customOpen ? (
              <div className="absolute left-0 top-full z-20 mt-1.5 w-[300px] overflow-hidden rounded-xl border border-ed-border bg-ed-surface shadow-xl">
                <SingleMonthCalendar
                  startDate={params.startDate}
                  endDate={params.endDate}
                  onChange={({ startDate, endDate }) => {
                    onChange({ ...params, startDate, endDate });
                  }}
                />
              </div>
            ) : null}
          </div>

          <div className="relative" ref={moreRef}>
            <button
              type="button"
              onClick={() => {
                setMoreOpen((prev) => !prev);
                setCustomOpen(false);
              }}
              className={[
                "inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                moreOpen || !VISIBLE_TYPE_IDS.includes(params.dateRangeType)
                  ? "bg-ed-ink text-white"
                  : "border border-ed-border text-ed-ink-soft hover:bg-ed-surface-soft",
              ].join(" ")}
            >
              更多
              <ChevronDown
                className={[
                  "h-3.5 w-3.5 transition-transform",
                  moreOpen ? "rotate-180" : "",
                ].join(" ")}
              />
            </button>
            {moreOpen ? (
              <div className="absolute left-0 top-full z-20 mt-1.5 w-[420px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-ed-border bg-ed-surface shadow-xl">
                <div className="grid grid-cols-[112px_1fr]">
                  <div className="border-r border-ed-border bg-ed-surface-soft py-2">
                    {moreTypes.map((type) => {
                      const active = morePanelType === type.id;
                      return (
                        <button
                          key={type.id}
                          type="button"
                          onClick={() => handleMoreTypeClick(type.id)}
                          className={[
                            "relative w-full px-3 py-2 text-left text-sm transition-colors",
                            active
                              ? "bg-blue-50 font-medium text-blue-700"
                              : "text-ed-ink-soft hover:bg-ed-surface hover:text-ed-ink",
                          ].join(" ")}
                        >
                          {active ? (
                            <span className="absolute left-0 top-1/2 h-5 -translate-y-1/2 rounded-r-full border-l-4 border-emerald-300" />
                          ) : null}
                          {type.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="min-w-0 p-3">
                    {NATURAL_TYPE_IDS.includes(morePanelType) ? (
                      <MoreRangePanel
                        type={morePanelType}
                        selectedDate={params.date}
                        onSelect={handleNaturalRangeSelect}
                      />
                    ) : (
                      <div className="flex h-full min-h-[220px] w-[292px] items-center justify-center rounded-lg bg-ed-surface-soft px-6 text-center text-sm text-ed-muted">
                        {morePanelLabel} 已选中；如果要选自然日、自然周或自然月，请点击左侧对应项。
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>

        <div className="text-sm text-ed-ink-soft">
          {isCustom ? (
            <span className="text-ed-muted">自定义范围</span>
          ) : (
            <>
              统计时间：
              <span className="ml-1 font-medium text-ed-ink">
                {formatRange(params)}
              </span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
