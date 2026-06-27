import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@tremor/react";
import { shanghaiDate, addDays } from "./utils";
import { loadScheduleOptions } from "./api";
import { loadModuleComparisonData } from "./dataLoaders";
import ParamForm from "./components/ParamForm";
import ModuleComparisonView from "./views/ModuleComparisonView";

const FILTER_FIELDS = [
  { id: "dateRangeType", type: "select", label: "时间范围", required: true },
  { id: "date", type: "date", label: "业务日期", required: true },
  { id: "startDate", type: "date", label: "开始日期", required: false },
  { id: "endDate", type: "date", label: "结束日期", required: false },
  { id: "roomName", type: "select", label: "直播间", required: false },
  { id: "hostName", type: "select", label: "主播", required: false },
];

function getDefaultParams() {
  const today = shanghaiDate();
  return {
    dateRangeType: "last7",
    date: today,
    startDate: "",
    endDate: "",
    roomName: "",
    hostName: "",
  };
}

function buildParams(raw = new URLSearchParams()) {
  const defaults = getDefaultParams();
  const params = {};
  for (const field of FILTER_FIELDS) {
    const value = raw.get?.(field.id);
    if (value !== undefined && value !== null && value !== "") {
      params[field.id] = String(value);
    } else {
      params[field.id] = defaults[field.id] ?? "";
    }
  }
  return params;
}

export default function App() {
  const url = new URL(window.location.href);
  const [params, setParams] = useState(buildParams(url.searchParams));
  const [scheduleOptions, setScheduleOptions] = useState({ rooms: [], streamers: [] });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [cache, setCache] = useState(new Map());
  const cacheRef = useRef(cache);
  const [data, setData] = useState(null);

  useEffect(() => {
    cacheRef.current = cache;
  }, [cache]);

  const cacheKey = (p) => JSON.stringify(p);

  const runAnalysis = useCallback(async () => {
    setLoading(true);
    setError("正在读取数据…");
    setData(null);

    try {
      const key = cacheKey(params);
      let result;
      if (cacheRef.current.has(key)) {
        result = cacheRef.current.get(key);
      } else {
        result = await loadModuleComparisonData(params);
        setCache((prev) => new Map(prev).set(key, result));
      }
      setData(result);
      setError("");
    } catch (err) {
      console.error(err);
      setError(err.message || "读取数据失败");
    } finally {
      setLoading(false);
    }
  }, [params]);

  const handleParamChange = useCallback(
    (fieldId, value) => {
      setParams((prev) => {
        const next = { ...prev, [fieldId]: value };
        return next;
      });
      setCache((prev) => {
        const next = new Map(prev);
        next.delete(cacheKey({ ...params, [fieldId]: value }));
        return next;
      });
    },
    [params]
  );

  const handleRefresh = useCallback(() => {
    setCache(new Map());
    runAnalysis();
  }, [runAnalysis]);

  // Initialize schedule options.
  useEffect(() => {
    let cancelled = false;
    async function init() {
      const options = await loadScheduleOptions();
      if (cancelled) return;
      setScheduleOptions(options);
    }
    init();
    return () => {
      cancelled = true;
    };
  }, []);

  // Run analysis when params change (after schedule options loaded).
  useEffect(() => {
    if (!scheduleOptions.rooms && !scheduleOptions.streamers) return;
    runAnalysis();
  }, [params, scheduleOptions, runAnalysis]);

  return (
    <div className="flex flex-col min-h-0 h-full">
      <header className="mb-4 md:mb-6 space-y-3 md:space-y-4">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-ed-muted">
              直播数据对比
            </p>
            <h1 className="mt-1 font-serif text-xl md:text-2xl font-semibold text-ed-ink">
              数据对比
            </h1>
          </div>
          <Button
            variant="secondary"
            loading={loading}
            onClick={handleRefresh}
            className="border-ed-border bg-ed-surface text-ed-ink hover:bg-ed-surface-soft w-full sm:w-auto"
          >
            刷新数据
          </Button>
        </div>

        <div className="rounded-xl border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
          <ParamForm
            fields={FILTER_FIELDS}
            params={params}
            scheduleOptions={scheduleOptions}
            onChange={handleParamChange}
          />
        </div>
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

      {loading && !data ? (
        <div className="space-y-5">
          <div className="h-40 animate-pulse rounded-xl border border-ed-border bg-ed-surface" />
          <div className="h-64 animate-pulse rounded-xl border border-ed-border bg-ed-surface" />
          <div className="h-64 animate-pulse rounded-xl border border-ed-border bg-ed-surface" />
        </div>
      ) : null}

      {data && !loading ? (
        <div className={loading ? "pointer-events-none opacity-70" : ""}>
          <ModuleComparisonView data={data} />
        </div>
      ) : null}
    </div>
  );
}
