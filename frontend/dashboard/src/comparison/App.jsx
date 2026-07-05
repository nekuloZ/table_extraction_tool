import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@tremor/react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import {
  loadHostComparisonData,
  loadQianchuanComparisonData,
  loadSessionDetailData,
} from "./dataLoaders";
import DateRangeFilter, {
  buildDateRangeParams,
} from "./components/DateRangeFilter";
import CombinedComparisonView from "./views/CombinedComparisonView";
import QianchuanComparisonView from "./views/QianchuanComparisonView";
import SessionDetailView from "./views/SessionDetailView";

const DATA_SOURCES = [
  { id: "live", label: "直播数据" },
  { id: "qianchuan", label: "千川数据（实验）" },
];

export default function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const { sheetId = "" } = useParams();
  const url = new URL(window.location.href);
  const [params, setParams] = useState(buildDateRangeParams(url.searchParams));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [dataSource, setDataSource] = useState("live");
  const [cache, setCache] = useState(new Map());
  const cacheRef = useRef(cache);
  const [data, setData] = useState({
    host: null,
    qianchuan: null,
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
          const key = cacheKey("host", { source: dataSource, params: p });
          let comparison;
          if (cacheRef.current.has(key)) {
            comparison = cacheRef.current.get(key);
          } else {
            if (dataSource === "qianchuan") {
              const qianchuan = await loadQianchuanComparisonData(p);
              comparison = { qianchuan };
            } else {
              const host = await loadHostComparisonData(p);
              comparison = { host };
            }
            setCache((prev) => new Map(prev).set(key, comparison));
          }
          setData((prev) => ({
            ...prev,
            host: comparison.host ?? prev.host,
            qianchuan: comparison.qianchuan ?? prev.qianchuan,
          }));
        }
        setError("");
      } catch (err) {
        console.error(err);
        setError(err.message || "读取数据失败");
      } finally {
        setLoading(false);
      }
    },
    [params, sheetId, cacheKey, dataSource]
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

  const handleDataSourceChange = useCallback((nextSource) => {
    setDataSource(nextSource);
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
          <div className="space-y-3">
            <div className="flex flex-col gap-2 rounded-xl border border-ed-border bg-ed-surface p-2 shadow-sm sm:flex-row sm:items-center sm:justify-between">
              <div className="px-1">
                <div className="text-xs font-medium text-ed-muted">数据来源</div>
                <div className="text-[11px] text-ed-muted">
                  临时实验开关，只切换本页对比来源
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {DATA_SOURCES.map((source) => (
                  <button
                    key={source.id}
                    type="button"
                    onClick={() => handleDataSourceChange(source.id)}
                    className={[
                      "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                      dataSource === source.id
                        ? "bg-ed-ink text-white shadow-sm"
                        : "text-ed-ink-soft hover:bg-ed-surface-soft",
                    ].join(" ")}
                  >
                    {source.label}
                  </button>
                ))}
              </div>
            </div>
            <DateRangeFilter params={params} onChange={handleDateRangeChange} />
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
          {!isSessionDetail && dataSource === "live" && data.host ? (
            <CombinedComparisonView
              hostData={data.host}
              onOpenSession={handleOpenSession}
            />
          ) : null}
          {!isSessionDetail && dataSource === "qianchuan" && data.qianchuan ? (
            <QianchuanComparisonView
              data={data.qianchuan}
              onOpenSession={handleOpenSession}
            />
          ) : null}
        </>
      )}
    </div>
  );
}
