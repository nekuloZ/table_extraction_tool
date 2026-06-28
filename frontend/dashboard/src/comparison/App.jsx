import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@tremor/react";
import { ChevronDown } from "lucide-react";
import { shanghaiDate } from "./utils";
import {
  loadHostComparisonData,
  loadSlotComparisonData,
  loadHostDetailData,
  resolveDateRange,
} from "./dataLoaders";
import SingleMonthCalendar from "./components/SingleMonthCalendar";
import CombinedComparisonView from "./views/CombinedComparisonView";
import HostDetailView from "./views/HostDetailView";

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

const VISIBLE_TYPE_IDS = ["realtime", "last7", "custom"];

function getDefaultParams() {
  const today = shanghaiDate();
  return {
    dateRangeType: "realtime",
    date: today,
    startDate: today,
    endDate: today,
  };
}

function buildParams(raw = new URLSearchParams()) {
  const defaults = getDefaultParams();
  const params = {};
  for (const key of ["dateRangeType", "date", "startDate", "endDate"]) {
    const value = raw.get?.(key);
    params[key] =
      value !== undefined && value !== null && value !== ""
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

export default function App() {
  const url = new URL(window.location.href);
  const [params, setParams] = useState(buildParams(url.searchParams));
  const [detailHost, setDetailHost] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [cache, setCache] = useState(new Map());
  const cacheRef = useRef(cache);
  const [data, setData] = useState({ host: null, slot: null, detail: null });
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef(null);

  useOutsideClick(moreRef, () => setMoreOpen(false));

  useEffect(() => {
    cacheRef.current = cache;
  }, [cache]);

  const cacheKey = useCallback((p, host = null) => JSON.stringify({ params: p, host }), []);

  const runAnalysis = useCallback(
    async (p = params, host = detailHost) => {
      setLoading(true);
      setError("正在读取数据…");

      try {
        if (host) {
          const key = cacheKey(p, host);
          let detail;
          if (cacheRef.current.has(key)) {
            detail = cacheRef.current.get(key);
          } else {
            detail = await loadHostDetailData(host, p);
            setCache((prev) => new Map(prev).set(key, detail));
          }
          setData((prev) => ({ ...prev, detail }));
        } else {
          const key = cacheKey(p);
          let comparison;
          if (cacheRef.current.has(key)) {
            comparison = cacheRef.current.get(key);
          } else {
            const [host, slot] = await Promise.all([
              loadHostComparisonData(p),
              loadSlotComparisonData(p),
            ]);
            comparison = { host, slot };
            setCache((prev) => new Map(prev).set(key, comparison));
          }
          setData((prev) => ({ ...prev, host: comparison.host, slot: comparison.slot }));
        }
        setError("");
      } catch (err) {
        console.error(err);
        setError(err.message || "读取数据失败");
      } finally {
        setLoading(false);
      }
    },
    [params, detailHost, cacheKey]
  );

  useEffect(() => {
    let cancelled = false;
    async function refresh() {
      await runAnalysis(params, detailHost);
    }
    refresh();
    return () => {
      cancelled = true;
    };
  }, [params, detailHost, runAnalysis]);

  const handleParamChange = useCallback(
    (key, value) => {
      setParams((prev) => ({ ...prev, [key]: value }));
      setCache((prev) => {
        const next = new Map(prev);
        next.delete(cacheKey({ ...params, [key]: value }, detailHost));
        return next;
      });
    },
    [params, detailHost, cacheKey]
  );

  const handleTypeChange = useCallback(
    (type) => {
      setParams((prev) => ({ ...prev, dateRangeType: type }));
      setCache(new Map());
      setMoreOpen(false);
    },
    []
  );

  const handleRefresh = useCallback(() => {
    setCache(new Map());
    runAnalysis(params, detailHost);
  }, [params, detailHost, runAnalysis]);

  const handleSelectHost = useCallback((hostName) => {
    setDetailHost(hostName);
  }, []);

  const handleBack = useCallback(() => {
    setDetailHost(null);
  }, []);

  const isCustom = params.dateRangeType === "custom";
  const currentType =
    ALL_RANGE_TYPES.find((t) => t.id === params.dateRangeType) ||
    ALL_RANGE_TYPES[0];
  const visibleTypes = ALL_RANGE_TYPES.filter((t) =>
    VISIBLE_TYPE_IDS.includes(t.id)
  );
  const moreTypes = ALL_RANGE_TYPES.filter(
    (t) => !VISIBLE_TYPE_IDS.includes(t.id)
  );

  return (
    <div className="flex flex-col min-h-0 h-full">
      <header className="mb-4 md:mb-6 space-y-3 md:space-y-4">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-ed-muted">
              直播数据对比
            </p>
            <h1 className="mt-1 font-serif text-xl md:text-2xl font-semibold text-ed-ink">
              {detailHost ? `${detailHost} 详情` : "数据对比"}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            {detailHost ? (
              <Button
                variant="secondary"
                onClick={handleBack}
                className="border-ed-border bg-ed-surface text-ed-ink hover:bg-ed-surface-soft w-full sm:w-auto"
              >
                返回
              </Button>
            ) : null}
            <Button
              variant="secondary"
              loading={loading}
              onClick={handleRefresh}
              className="border-ed-border bg-ed-surface text-ed-ink hover:bg-ed-surface-soft w-full sm:w-auto"
            >
              刷新数据
            </Button>
          </div>
        </div>

        {!detailHost && (
          <div className="rounded-xl border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4">
              <div className="flex items-center gap-2">
                {visibleTypes.map((type) => (
                  <button
                    key={type.id}
                    type="button"
                    onClick={() => handleTypeChange(type.id)}
                    className={[
                      "px-3 py-1.5 text-sm font-medium rounded-lg transition-colors",
                      params.dateRangeType === type.id
                        ? "bg-ed-ink text-white"
                        : "text-ed-ink-soft hover:bg-ed-surface-soft border border-ed-border",
                    ].join(" ")}
                  >
                    {type.label}
                  </button>
                ))}
                <div className="relative" ref={moreRef}>
                  <button
                    type="button"
                    onClick={() => setMoreOpen((prev) => !prev)}
                    className={[
                      "px-3 py-1.5 text-sm font-medium rounded-lg transition-colors inline-flex items-center gap-1",
                      moreOpen || !VISIBLE_TYPE_IDS.includes(params.dateRangeType)
                        ? "bg-ed-ink text-white"
                        : "text-ed-ink-soft hover:bg-ed-surface-soft border border-ed-border",
                    ].join(" ")}
                  >
                    更多
                    <ChevronDown
                      className={[
                        "w-3.5 h-3.5 transition-transform",
                        moreOpen ? "rotate-180" : "",
                      ].join(" ")}
                    />
                  </button>
                  {moreOpen && (
                    <div className="absolute top-full left-0 mt-1.5 z-20 min-w-[120px] rounded-lg border border-ed-border bg-ed-surface shadow-lg py-1">
                      {moreTypes.map((type) => (
                        <button
                          key={type.id}
                          type="button"
                          onClick={() => handleTypeChange(type.id)}
                          className={[
                            "w-full text-left px-3 py-1.5 text-sm transition-colors",
                            params.dateRangeType === type.id
                              ? "bg-ed-ink/10 text-ed-ink font-medium"
                              : "text-ed-ink-soft hover:bg-ed-surface-soft",
                          ].join(" ")}
                        >
                          {type.label}
                        </button>
                      ))}
                    </div>
                  )}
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

            {isCustom && (
              <SingleMonthCalendar
                startDate={params.startDate}
                endDate={params.endDate}
                onChange={({ startDate, endDate }) => {
                  handleParamChange("startDate", startDate);
                  handleParamChange("endDate", endDate);
                }}
              />
            )}
          </div>
        )}
      </header>

      {error ? (
        <div
          className={[
            "mb-5 rounded-lg border px-4 py-3 text-sm",
            error === "正在读取数据…"
              ? "border-ed-border bg-ed-surface-soft text-ed-ink-soft"
              : "border-red-200 bg-red-50 text-red-700",
          ].join(" ")}
        >
          {error}
        </div>
      ) : null}

      {loading ? (
        <div className="space-y-5">
          <div className="h-40 animate-pulse rounded-xl border border-ed-border bg-ed-surface" />
          <div className="h-64 animate-pulse rounded-xl border border-ed-border bg-ed-surface" />
          <div className="h-64 animate-pulse rounded-xl border border-ed-border bg-ed-surface" />
        </div>
      ) : (
        <>
          {detailHost && data.detail ? (
            <HostDetailView hostName={detailHost} data={data.detail} params={params} />
          ) : null}
          {!detailHost && data.host && data.slot ? (
            <CombinedComparisonView
              hostData={data.host}
              slotData={data.slot}
              onSelectHost={handleSelectHost}
            />
          ) : null}
        </>
      )}
    </div>
  );
}
