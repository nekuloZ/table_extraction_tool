import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@tremor/react";
import { shanghaiDate } from "./utils";
import {
  loadHostComparisonData,
  loadSlotComparisonData,
  loadHostDetailData,
  resolveDateRange,
} from "./dataLoaders";
import CombinedComparisonView from "./views/CombinedComparisonView";
import HostDetailView from "./views/HostDetailView";

const DATE_RANGE_TYPES = [
  { id: "yesterday", label: "昨日" },
  { id: "last7", label: "近7天" },
  { id: "last30", label: "近30天" },
  { id: "lastWeek", label: "上周" },
  { id: "lastMonth", label: "上月" },
  { id: "custom", label: "自定义" },
];

function getDefaultParams() {
  const today = shanghaiDate();
  return {
    dateRangeType: "yesterday",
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

function formatRange(params) {
  const { startDate, endDate } = resolveDateRange(params);
  if (params.dateRangeType === "yesterday") {
    return startDate;
  }
  return startDate === endDate ? startDate : `${startDate} ~ ${endDate}`;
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
            <div>
              <label className="text-xs font-medium text-ed-muted">时间范围</label>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {DATE_RANGE_TYPES.map((type) => (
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
              </div>
            </div>

            <div className="flex flex-wrap items-end gap-4">
              {isCustom ? (
                <>
                  <div className="flex flex-col gap-1.5 min-w-0 lg:min-w-[200px]">
                    <label
                      htmlFor="param-startDate"
                      className="text-xs font-medium text-ed-muted"
                    >
                      开始日期
                    </label>
                    <input
                      id="param-startDate"
                      type="date"
                      value={params.startDate}
                      onChange={(e) => handleParamChange("startDate", e.target.value)}
                      className="w-full rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-sm shadow-sm outline-none focus:border-ed-primary focus:ring-1 focus:ring-ed-primary"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5 min-w-0 lg:min-w-[200px]">
                    <label
                      htmlFor="param-endDate"
                      className="text-xs font-medium text-ed-muted"
                    >
                      结束日期
                    </label>
                    <input
                      id="param-endDate"
                      type="date"
                      value={params.endDate}
                      onChange={(e) => handleParamChange("endDate", e.target.value)}
                      className="w-full rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-sm shadow-sm outline-none focus:border-ed-primary focus:ring-1 focus:ring-ed-primary"
                    />
                  </div>
                </>
              ) : (
                <div className="text-sm text-ed-ink-soft">
                  当前范围：
                  <span className="ml-1 font-medium text-ed-ink">{formatRange(params)}</span>
                </div>
              )}
            </div>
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
