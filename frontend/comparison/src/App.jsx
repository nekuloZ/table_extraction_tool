import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@tremor/react";
import { ROLES, ROLE_FILTERS } from "./constants";
import { buildRoleParams, getDefaultParams } from "./utils";
import { loadScheduleOptions } from "./api";
import { loadBossData, loadOperatorData, loadHostData } from "./dataLoaders";
import Sidebar from "./components/Sidebar";
import RoleTabs from "./components/RoleTabs";
import ParamForm from "./components/ParamForm";
import BossView from "./views/BossView";
import OperatorView from "./views/OperatorView";
import HostView from "./views/HostView";

function cacheKey(role, params) {
  return `${role}:${JSON.stringify(params)}`;
}

export default function App() {
  const url = useMemo(() => new URL(window.location.href), []);
  const initialRole = useMemo(() => {
    const roleParam = url.searchParams.get("role");
    return ROLES.some((r) => r.id === roleParam) ? roleParam : "boss";
  }, [url]);

  const [role, setRole] = useState(initialRole);
  const [params, setParams] = useState({
    boss: buildRoleParams("boss", url.searchParams),
    operator: buildRoleParams("operator", url.searchParams),
    host: buildRoleParams("host", url.searchParams),
  });
  const [scheduleOptions, setScheduleOptions] = useState({ rooms: [], streamers: [] });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [cache, setCache] = useState(new Map());
  const cacheRef = useRef(cache);
  const [data, setData] = useState(null);

  const currentParams = params[role];

  useEffect(() => {
    cacheRef.current = cache;
  }, [cache]);

  const ensureParamsExist = useCallback(
    (targetRole) => {
      setParams((prev) => {
        if (prev[targetRole] && Object.keys(prev[targetRole]).length > 0) {
          return prev;
        }
        return { ...prev, [targetRole]: getDefaultParams(targetRole) };
      });
    },
    []
  );

  const runAnalysis = useCallback(
    async (targetRole = role, targetParams = currentParams) => {
      const filters = ROLE_FILTERS[targetRole] || [];
      const missing = filters.filter((f) => f.required && !targetParams[f.id]);
      if (missing.length) {
        setError(`请填写 ${missing.map((f) => f.label).join("、")}`);
        return;
      }

      setLoading(true);
      setError("正在读取数据…");
      setData(null);

      try {
        const key = cacheKey(targetRole, targetParams);
        let result;
        if (cacheRef.current.has(key)) {
          result = cacheRef.current.get(key);
        } else {
          if (targetRole === "boss") {
            result = await loadBossData(targetParams);
          } else if (targetRole === "operator") {
            result = await loadOperatorData(targetParams);
          } else {
            result = await loadHostData(targetParams);
          }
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
    },
    [role, currentParams]
  );

  const handleRoleChange = useCallback(
    (newRole) => {
      setRole(newRole);
      ensureParamsExist(newRole);
      setData(null);
      setError("");
    },
    [ensureParamsExist]
  );

  const handleParamChange = useCallback(
    (fieldId, value) => {
      setParams((prev) => {
        const next = { ...prev[role], [fieldId]: value };
        return { ...prev, [role]: next };
      });
      setCache((prev) => {
        const next = new Map(prev);
        next.delete(cacheKey(role, { ...currentParams, [fieldId]: value }));
        return next;
      });
    },
    [role, currentParams]
  );

  const handleRefresh = useCallback(() => {
    setCache(new Map());
    runAnalysis(role, currentParams);
  }, [role, currentParams, runAnalysis]);

  // Initialize schedule options and run first analysis.
  useEffect(() => {
    let cancelled = false;

    async function init() {
      const options = await loadScheduleOptions();
      if (cancelled) return;
      setScheduleOptions(options);

      setParams((prev) => {
        const hostParams = prev.host || getDefaultParams("host");
        if (!hostParams.hostName && options.streamers.length) {
          return { ...prev, host: { ...hostParams, hostName: options.streamers[0] } };
        }
        return prev;
      });
    }

    init();
    return () => {
      cancelled = true;
    };
  }, []);

  // Run analysis when role or params change (after schedule options loaded).
  useEffect(() => {
    if (!scheduleOptions.rooms && !scheduleOptions.streamers) return;
    runAnalysis(role, currentParams);
  }, [role, currentParams, scheduleOptions, runAnalysis]);

  const activeRoleLabel = ROLES.find((r) => r.id === role)?.label || "";

  return (
    <div className="flex min-h-screen">
      <Sidebar />

      <main className="ml-[220px] flex-1 p-6">
        <header className="mb-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-ed-muted">
                直播数据对比
              </p>
              <h1 className="mt-1 font-serif text-2xl font-semibold text-ed-ink">
                {activeRoleLabel}视角
              </h1>
            </div>
            <Button
              variant="secondary"
              loading={loading}
              onClick={handleRefresh}
              className="border-ed-border bg-ed-surface text-ed-ink hover:bg-ed-surface-soft"
            >
              刷新数据
            </Button>
          </div>

          <RoleTabs currentRole={role} onSelect={handleRoleChange} />

          <div className="rounded-xl border border-ed-border bg-ed-surface p-4 shadow-sm">
            <ParamForm
              role={role}
              params={currentParams}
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
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="h-28 animate-pulse rounded-xl border border-ed-border bg-ed-surface"
                />
              ))}
            </div>
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <div className="h-64 animate-pulse rounded-xl border border-ed-border bg-ed-surface" />
              <div className="h-64 animate-pulse rounded-xl border border-ed-border bg-ed-surface" />
            </div>
          </div>
        ) : null}

        {data && !loading ? (
          <div className={loading ? "pointer-events-none opacity-70" : ""}>
            {role === "boss" ? (
              <BossView data={data} params={currentParams} />
            ) : role === "operator" ? (
              <OperatorView data={data} />
            ) : (
              <HostView data={data} params={currentParams} />
            )}
          </div>
        ) : null}
      </main>
    </div>
  );
}
