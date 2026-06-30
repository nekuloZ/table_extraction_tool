import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@tremor/react";
import { ChevronDown } from "lucide-react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { shanghaiDate } from "./utils";
import {
  loadHostDetailData,
  loadHostComparisonData,
  loadSessionDetailData,
  resolveDateRange,
} from "./dataLoaders";
import SingleMonthCalendar from "./components/SingleMonthCalendar";
import MoreRangePanel from "./components/MoreRangePanel";
import CombinedComparisonView from "./views/CombinedComparisonView";
import HostDetailView from "./views/HostDetailView";
import SessionDetailView from "./views/SessionDetailView";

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
  const navigate = useNavigate();
  const location = useLocation();
  const { hostName = "", sheetId = "" } = useParams();
  const url = new URL(window.location.href);
  const [params, setParams] = useState(buildParams(url.searchParams));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [cache, setCache] = useState(new Map());
  const cacheRef = useRef(cache);
  const [data, setData] = useState({
    host: null,
    hostDetail: null,
    session: null,
  });
  const [moreOpen, setMoreOpen] = useState(false);
  const [morePanelType, setMorePanelType] = useState(
    MORE_TYPE_IDS.includes(params.dateRangeType) ? params.dateRangeType : "naturalDay"
  );
  const moreRef = useRef(null);

  useOutsideClick(moreRef, () => setMoreOpen(false));

  useEffect(() => {
    cacheRef.current = cache;
  }, [cache]);

  useEffect(() => {
    if (!moreOpen) return;
    setMorePanelType(
      MORE_TYPE_IDS.includes(params.dateRangeType)
        ? params.dateRangeType
        : "naturalDay"
    );
  }, [moreOpen, params.dateRangeType]);

  const cacheKey = useCallback(
    (scope, payload = {}) => JSON.stringify({ scope, ...payload }),
    []
  );

  const runAnalysis = useCallback(
    async (p = params, currentSheetId = sheetId, currentHostName = hostName) => {
      setLoading(true);
      setError("正在读取数据…");

      try {
        if (currentSheetId) {
          const key = cacheKey("session", { sheetId: String(currentSheetId) });
          let session;
          if (cacheRef.current.has(key)) {
            session = cacheRef.current.get(key);
          } else {
            session = await loadSessionDetailData(currentSheetId);
            setCache((prev) => new Map(prev).set(key, session));
          }
          setData((prev) => ({ ...prev, session }));
        } else if (currentHostName) {
          const key = cacheKey("host-detail", {
            hostName: String(currentHostName),
          });
          let hostDetail;
          if (cacheRef.current.has(key)) {
            hostDetail = cacheRef.current.get(key);
          } else {
            hostDetail = await loadHostDetailData(currentHostName);
            setCache((prev) => new Map(prev).set(key, hostDetail));
          }
          setData((prev) => ({ ...prev, hostDetail }));
        } else {
          const key = cacheKey("host", { params: p });
          let comparison;
          if (cacheRef.current.has(key)) {
            comparison = cacheRef.current.get(key);
          } else {
            const host = await loadHostComparisonData(p);
            comparison = { host };
            setCache((prev) => new Map(prev).set(key, comparison));
          }
          setData((prev) => ({ ...prev, host: comparison.host }));
        }
        setError("");
      } catch (err) {
        console.error(err);
        setError(err.message || "读取数据失败");
      } finally {
        setLoading(false);
      }
    },
    [params, sheetId, hostName, cacheKey]
  );

  useEffect(() => {
    async function refresh() {
      await runAnalysis(params, sheetId, hostName);
    }
    refresh();
  }, [params, sheetId, hostName, runAnalysis]);

  const handleParamChange = useCallback(
    (key, value) => {
      setParams((prev) => ({ ...prev, [key]: value }));
      setCache(new Map());
    },
    []
  );

  const handleTypeChange = useCallback(
    (type) => {
      setParams((prev) => ({ ...prev, dateRangeType: type }));
      setCache(new Map());
      setMoreOpen(false);
    },
    []
  );

  const handleMoreTypeClick = useCallback(
    (type) => {
      if (NATURAL_TYPE_IDS.includes(type)) {
        setMorePanelType(type);
        return;
      }
      handleTypeChange(type);
    },
    [handleTypeChange]
  );

  const handleNaturalRangeSelect = useCallback((range) => {
    setParams((prev) => ({
      ...prev,
      dateRangeType: range.type,
      date: range.date,
      startDate: range.startDate,
      endDate: range.endDate,
    }));
    setCache(new Map());
    setMoreOpen(false);
  }, []);

  const handleRefresh = useCallback(() => {
    const emptyCache = new Map();
    cacheRef.current = emptyCache;
    setCache(emptyCache);
    runAnalysis(params, sheetId, hostName);
  }, [params, sheetId, hostName, runAnalysis]);

  const handleOpenHost = useCallback(
    (nextHostName) => {
      if (!nextHostName) return;
      navigate({
        pathname: `/live-comparison/host/${encodeURIComponent(nextHostName)}`,
      });
    },
    [navigate]
  );

  const handleOpenSession = useCallback(
    (nextSheetId) => {
      if (!nextSheetId) return;
      navigate({
        pathname: `/live-comparison/session/${nextSheetId}`,
        search: location.search,
      });
    },
    [location.search, navigate]
  );

  const handleBack = useCallback(() => {
    navigate({ pathname: "/live-comparison", search: location.search });
  }, [location.search, navigate]);

  const isSessionDetail = Boolean(sheetId);
  const isHostDetail = Boolean(hostName);
  const isCustom = params.dateRangeType === "custom";
  const visibleTypes = ALL_RANGE_TYPES.filter((t) =>
    VISIBLE_TYPE_IDS.includes(t.id)
  );
  const moreTypes = ALL_RANGE_TYPES.filter(
    (t) => MORE_TYPE_IDS.includes(t.id)
  );
  const morePanelLabel =
    ALL_RANGE_TYPES.find((type) => type.id === morePanelType)?.label || "自然日";

  return (
    <div className="flex flex-col min-h-0 h-full">
      <header className="mb-4 md:mb-6 space-y-3 md:space-y-4">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-ed-muted">
              直播数据对比
            </p>
            <h1 className="mt-1 font-serif text-xl md:text-2xl font-semibold text-ed-ink">
              {isSessionDetail
                ? "单场直播详情"
                : isHostDetail
                ? "主播详情"
                : "数据对比"}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            {isSessionDetail || isHostDetail ? (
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

        {!isSessionDetail && !isHostDetail && (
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
                    <div className="absolute top-full left-0 mt-1.5 z-20 w-[420px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-ed-border bg-ed-surface shadow-xl">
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
                                    ? "bg-blue-50 text-blue-700 font-medium"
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
          {isSessionDetail && data.session ? (
            <SessionDetailView data={data.session} />
          ) : null}
          {isHostDetail && data.hostDetail ? (
            <HostDetailView
              data={data.hostDetail}
              onOpenSession={handleOpenSession}
            />
          ) : null}
          {!isSessionDetail && !isHostDetail && data.host ? (
            <CombinedComparisonView
              hostData={data.host}
              onOpenHost={handleOpenHost}
              onOpenSession={handleOpenSession}
            />
          ) : null}
        </>
      )}
    </div>
  );
}
