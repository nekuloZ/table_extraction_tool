import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { shanghaiDate } from "../utils";
import { resolveDateRange } from "../dateRange";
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
const ALL_RANGE_TYPE_IDS = ALL_RANGE_TYPES.map((type) => type.id);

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
  return `${formatSlashDate(startDate)} — ${formatSlashDate(endDate)}`;
}

function isDateValue(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ""));
}

function dateRangeDraft(params) {
  const { startDate, endDate } = resolveDateRange(params);
  return {
    startDate: isDateValue(startDate) ? startDate : "",
    endDate: isDateValue(endDate) ? endDate : "",
  };
}

function normalizeRangeDraft(draft) {
  const startDate = String(draft?.startDate || "");
  const endDate = String(draft?.endDate || "");
  if (!isDateValue(startDate) || !isDateValue(endDate)) {
    return { error: "请同时选择起始日期和结束日期。" };
  }
  if (startDate > endDate) {
    return { error: "结束日期不能早于起始日期。" };
  }
  return { startDate, endDate, error: "" };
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

export default function DateRangeFilter({
  params,
  onChange,
  allowedTypeIds = ALL_RANGE_TYPE_IDS,
  visibleTypeIds = VISIBLE_TYPE_IDS,
  rangeTypeLabels = {},
}) {
  const allowedTypeIdSet = useMemo(() => new Set(allowedTypeIds), [allowedTypeIds]);
  const [moreOpen, setMoreOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [customDraft, setCustomDraft] = useState(() => dateRangeDraft(params));
  const [customError, setCustomError] = useState("");
  const [morePanelType, setMorePanelType] = useState(
    MORE_TYPE_IDS.includes(params.dateRangeType) && allowedTypeIdSet.has(params.dateRangeType)
      ? params.dateRangeType
      : MORE_TYPE_IDS.find((type) => allowedTypeIdSet.has(type)) || "naturalDay"
  );
  const moreRef = useRef(null);
  const customRef = useRef(null);
  const isCustom = params.dateRangeType === "custom";
  const visibleTypes = ALL_RANGE_TYPES.filter((t) =>
    allowedTypeIdSet.has(t.id) && visibleTypeIds.includes(t.id) && t.id !== "custom"
  );
  const moreTypes = ALL_RANGE_TYPES.filter((t) =>
    allowedTypeIdSet.has(t.id) && MORE_TYPE_IDS.includes(t.id) && !visibleTypeIds.includes(t.id)
  );
  const customEnabled = allowedTypeIdSet.has("custom");
  const morePanelLabel =
    moreTypes.find((t) => t.id === morePanelType)?.label || "自然日";

  useOutsideClick(moreRef, () => setMoreOpen(false));
  useOutsideClick(customRef, () => setCustomOpen(false));

  useEffect(() => {
    if (!moreOpen) return;
    setMorePanelType(
      MORE_TYPE_IDS.includes(params.dateRangeType) && allowedTypeIdSet.has(params.dateRangeType)
        ? params.dateRangeType
        : MORE_TYPE_IDS.find((type) =>
          allowedTypeIdSet.has(type) && !visibleTypeIds.includes(type)
        ) || "naturalDay"
    );
  }, [allowedTypeIdSet, moreOpen, params.dateRangeType, visibleTypeIds]);

  useEffect(() => {
    if (customOpen) return;
    setCustomDraft(dateRangeDraft(params));
    setCustomError("");
  }, [customOpen, params]);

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
    const nextOpen = !customOpen;
    if (nextOpen) {
      setCustomDraft(dateRangeDraft(params));
      setCustomError("");
    }
    setCustomOpen(nextOpen);
    setMoreOpen(false);
  };

  const handleCustomApply = () => {
    const next = normalizeRangeDraft(customDraft);
    if (next.error) {
      setCustomError(next.error);
      return;
    }
    onChange({
      ...params,
      dateRangeType: "custom",
      startDate: next.startDate,
      endDate: next.endDate,
    });
    setCustomOpen(false);
    setCustomError("");
  };

  const customPanel = customOpen ? (
    <div className="p-3">
      <div className="grid grid-cols-2 gap-2">
        <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-ed-ink-soft">
          起始日期
          <input
            type="date"
            value={customDraft.startDate}
            onChange={(event) => {
              setCustomDraft((current) => ({ ...current, startDate: event.target.value }));
              setCustomError("");
            }}
            className="h-9 min-w-0 rounded-md border border-ed-border bg-ed-background px-2 text-sm text-ed-ink outline-none focus:border-ed-primary"
          />
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-ed-ink-soft">
          结束日期
          <input
            type="date"
            value={customDraft.endDate}
            min={customDraft.startDate || undefined}
            onChange={(event) => {
              setCustomDraft((current) => ({ ...current, endDate: event.target.value }));
              setCustomError("");
            }}
            className="h-9 min-w-0 rounded-md border border-ed-border bg-ed-background px-2 text-sm text-ed-ink outline-none focus:border-ed-primary"
          />
        </label>
      </div>
      <div className="mt-3 border-t border-ed-border pt-3">
        <p className="mb-2 text-xs text-ed-muted">也可以在日历中依次点选起始日和结束日。</p>
        <SingleMonthCalendar
          startDate={customDraft.startDate}
          endDate={customDraft.endDate}
          onChange={(next) => {
            setCustomDraft(next);
            setCustomError("");
          }}
        />
      </div>
      <div className="mt-2 flex items-center justify-between gap-3 border-t border-ed-border pt-3">
        <p className="min-h-4 text-xs text-ed-danger" role="alert">{customError}</p>
        <button
          type="button"
          onClick={handleCustomApply}
          className="h-8 shrink-0 rounded-md bg-ed-primary px-3 text-xs font-semibold text-ed-background hover:opacity-90"
        >
          应用范围
        </button>
      </div>
    </div>
  ) : null;

  return (
    <div className="date-range-filter rounded-xl border border-ed-border bg-ed-surface p-3 shadow-sm md:p-4">
      <div className="date-range-layout flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
        <div className="date-range-options flex flex-wrap items-center gap-2">
          {visibleTypes.map((type) => (
            <button
              key={type.id}
              type="button"
              onClick={() => handleTypeChange(type.id)}
              aria-pressed={params.dateRangeType === type.id}
              className={[
                "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                params.dateRangeType === type.id
                  ? "bg-ed-ink text-white"
                  : "border border-ed-border text-ed-ink-soft hover:bg-ed-surface-soft",
              ].join(" ")}
            >
              {rangeTypeLabels[type.id] || type.label}
            </button>
          ))}

          {customEnabled ? <div className="relative" ref={customRef}>
            <button
              type="button"
              onClick={handleCustomClick}
              aria-expanded={customOpen}
              aria-pressed={isCustom}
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
              <div className="date-range-popover absolute left-0 top-full z-20 mt-1.5 w-[360px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-ed-border bg-ed-surface shadow-xl">
                {customPanel}
              </div>
            ) : null}
          </div> : null}

          {moreTypes.length ? <div className="relative" ref={moreRef}>
            <button
              type="button"
              aria-expanded={moreOpen}
              onClick={() => {
                setMoreOpen((prev) => !prev);
                setCustomOpen(false);
              }}
              className={[
                "inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                moreOpen || !visibleTypeIds.includes(params.dateRangeType)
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
              <div className="date-range-popover absolute left-0 top-full z-20 mt-1.5 w-[420px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-ed-border bg-ed-surface shadow-xl">
                <div className="date-range-more-layout grid grid-cols-[112px_1fr]">
                  <div className="date-range-more-navigation border-r border-ed-border bg-ed-surface-soft py-2">
                    {moreTypes.map((type) => {
                      const active = morePanelType === type.id;
                      return (
                        <button
                          key={type.id}
                          type="button"
                          onClick={() => handleMoreTypeClick(type.id)}
                          aria-pressed={active}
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
                  <div className="date-range-more-content min-w-0 p-3">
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
          </div> : null}
        </div>

        <div className="date-range-summary text-sm text-ed-ink-soft">
          统计时间：
          <span className="ml-1 font-medium text-ed-ink">{formatRange(params)}</span>
        </div>
      </div>
    </div>
  );
}
