import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@tremor/react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import {
  loadHostComparisonData,
  loadSessionDetailData,
} from "./dataLoaders";
import DateRangeFilter, {
  buildDateRangeParams,
} from "./components/DateRangeFilter";
import CombinedComparisonView from "./views/CombinedComparisonView";
import SessionDetailView from "./views/SessionDetailView";

export default function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const { sheetId = "" } = useParams();
  const url = new URL(window.location.href);
  const [params, setParams] = useState(buildDateRangeParams(url.searchParams));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [cache, setCache] = useState(new Map());
  const cacheRef = useRef(cache);
  const [data, setData] = useState({
    host: null,
    session: null,
  });
  useEffect(() => {
    cacheRef.current = cache;
  }, [cache]);

  const cacheKey = useCallback(
    (scope, payload = {}) => JSON.stringify({ scope, ...payload }),
    []
  );

  const runAnalysis = useCallback(
    async (p = params, currentSheetId = sheetId) => {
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
    [params, sheetId, cacheKey]
  );

  useEffect(() => {
    async function refresh() {
      await runAnalysis(params, sheetId);
    }
    refresh();
  }, [params, sheetId, runAnalysis]);

  const handleDateRangeChange = useCallback((nextParams) => {
    setParams(nextParams);
    setCache(new Map());
  }, []);

  const handleRefresh = useCallback(() => {
    const emptyCache = new Map();
    cacheRef.current = emptyCache;
    setCache(emptyCache);
    runAnalysis(params, sheetId);
  }, [params, sheetId, runAnalysis]);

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
                : "数据对比"}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            {isSessionDetail ? (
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

        {!isSessionDetail && (
          <DateRangeFilter params={params} onChange={handleDateRangeChange} />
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
          {!isSessionDetail && data.host ? (
            <CombinedComparisonView
              hostData={data.host}
              onOpenSession={handleOpenSession}
            />
          ) : null}
        </>
      )}
    </div>
  );
}
