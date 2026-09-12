import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { api } from "@/api";
import { useRealtimeRefresh } from "@/hooks/useRealtimeRefresh";
import { ACCOUNT_PRODUCT_TOPICS } from "../lib/accountProductScope.js";
import { fetchComparisonChains } from "./chainsApi";
import { normalizeComparisonChains } from "./chainsModel";
import { resolveComparisonBaseline } from "./dateRange";
import {readGlobalFilters,normalizeGlobalFilters,globalFiltersKey,globalFiltersSearch,namedScopeOptions} from "./globalFilters.js";
import {shanghaiDate} from "./utils.js";
import GlobalComparisonFilters from "./components/GlobalComparisonFilters";
import ProductComparisonSurface from "./components/ProductComparisonSurface";
import "./productComparison.css";
import "./comparisonFilters.css";
import "./globalFilters.css";

const COVERAGE_LABELS = {
  included: "已纳入",
  pending: "待补录",
  needs_review: "待核对",
  missing_source: "缺少来源",
  identity_unresolved: "身份待确认",
};

const COMPARISON_AVAILABILITY_LABELS = {
  available: "对比基准：前一等长周期",
  missing_baseline: "基准期无来源数据 · 展示本期值",
  partial: "基准期部分可用 · 变化仅显示可比账号",
  unavailable: "基准期不可用 · 展示本期值",
};



function formatUpdatedAt(timestamp) {
  if (!timestamp) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(timestamp);
}

function CoverageLine({ coverage }) {
  const items = Object.entries(coverage || {}).filter(([, count]) => Number(count) > 0);
  if (!items.length) return null;
  return (
    <p className="text-xs text-ed-muted" aria-live="polite">
      {items.map(([status, count]) => `${COVERAGE_LABELS[status] || status} ${count}`).join(" · ")}
    </p>
  );
}

function LoadingState() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="正在读取场次对比">
      {["h-12", "h-28", "h-48"].map((height) => (
        <div key={height} className={`${height} animate-pulse border border-ed-border bg-ed-surface`} />
      ))}
    </div>
  );
}

function EmptyState({ source }) {
  return (
    <section className="border border-dashed border-ed-border bg-ed-surface px-4 py-10 text-center">
      <h2 className="font-semibold text-ed-ink">当前范围没有可对比场次</h2>
      <p className="mt-1 text-sm text-ed-muted">
        {source === "qianchuan" ? "这个日期、品和账号范围还没有千川来源数据。" : "调整日期、经营品或账号后再查看。"}
      </p>
    </section>
  );
}

/**
 * 直播对比首页：先读取一个来源的范围/账号汇总，再按账号展开连续开播链。
 * 不保留前端指标缓存，也不混入解释、评分或跨来源补值。
 */
export default function ComparisonApp() {
  const location = useLocation();
  const navigate = useNavigate();
  const requestIdRef = useRef(0);
  const contextRequestRef = useRef(0);
  const [accounts, setAccounts] = useState([]);
  const [streamers,setStreamers] = useState([]);
  const [products,setProducts] = useState([]);
  const [accountsError, setAccountsError] = useState("");
  const [state, setState] = useState({ key: "", data: null, loading: true, error: "", updatedAt: 0 });

  const search = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const businessToday=shanghaiDate();
  const parsed = useMemo(()=>{
    try { return {filters:readGlobalFilters(search,businessToday),error:""}; }
    catch(error) { return {filters:normalizeGlobalFilters({},businessToday),error:error.message}; }
  },[search,businessToday]);
  const filters=parsed.filters;
  const {source,productId}=filters;
  const dateRange = useMemo(() => ({startDate:filters.startDate,endDate:filters.endDate}), [filters.startDate,filters.endDate]);
  const baselineRange = useMemo(() => resolveComparisonBaseline(dateRange), [dateRange]);
  const requestKey = globalFiltersKey(filters,baselineRange);

  const loadAccounts = useCallback(async () => {
    const id = ++contextRequestRef.current;
    setAccountsError("");
    try {
      const [response,hosts] = await Promise.all([api.get("/api/schedules/accounts"),api.get("/api/schedules/streamers")]);
      if (id !== contextRequestRef.current) return;
      setAccounts(response.data || []);
      setStreamers(hosts.data || []);
      return true;
    } catch (error) {
      if (id === contextRequestRef.current) setAccountsError(error.message || "读取账号失败");
      return false;
    }
  }, []);
  useEffect(() => { loadAccounts(); return () => { contextRequestRef.current += 1; }; }, [loadAccounts]);

  const loadChains = useCallback(async ({ refresh = false } = {}) => {
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    if(parsed.error) { setState(current=>({...current,loading:false,error:parsed.error}));return false; }
    setState((current) => ({
      key: current.key,
      data: current.data,
      loading: true,
      error: "",
      updatedAt: current.updatedAt,
    }));
    try {
      const request = {
        ...filters,
        source,
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
        productId,
        ...(baselineRange ? {
          baselineStartDate: baselineRange.startDate,
          baselineEndDate: baselineRange.endDate,
        } : {}),
      };
      const response = await fetchComparisonChains(request);
      if (requestId !== requestIdRef.current) return;
      const normalized=normalizeComparisonChains(response.data || response,{requireAnalysis:true});
      setProducts(normalized.products);
      setState({
        key: requestKey,
        data: normalized,
        loading: false,
        error: "",
        updatedAt: Date.now(),
      });
      return true;
    } catch (error) {
      if (requestId !== requestIdRef.current) return;
      setState((current) => ({
        key: current.key,
        data: current.data,
        loading: false,
        error: error.message || "读取对比数据失败",
        updatedAt: current.updatedAt,
      }));
      return false;
    }
  }, [baselineRange, filters, parsed.error, requestKey]);

  useEffect(() => {
    loadChains();
    return () => { requestIdRef.current += 1; };
  }, [loadChains]);

  const refreshAnalysis = useCallback(async () => {
    const results = await Promise.all([loadAccounts(), loadChains({ refresh: true })]);
    return results.every(result => result !== false);
  }, [loadAccounts, loadChains]);
  const { remotePending, applyPending: refreshNow } = useRealtimeRefresh({
    topics: ACCOUNT_PRODUCT_TOPICS, refresh: refreshAnalysis,
    recoverOnReconnect: true, refreshWhileEditing: true,
  });

  const applyFilters = useCallback((next)=>{
    if(!parsed.error && globalFiltersKey(next,resolveComparisonBaseline(next))===requestKey) loadChains({refresh:true});
    else navigate({pathname:location.pathname,search:`?${globalFiltersSearch(next)}`},{replace:true});
  },[location.pathname,navigate,requestKey,loadChains,parsed.error]);
  const matchingResult=state.key===requestKey && !parsed.error;
  const optionsReady=matchingResult && !state.loading && !state.error && Boolean(state.data?.filterOptions);
  const scopedAccounts=optionsReady ? namedScopeOptions(state.data.filterOptions.accounts,accounts) : [];
  const scopedStreamers=optionsReady ? namedScopeOptions(state.data.filterOptions.streamers,streamers) : [];
  const hasData = matchingResult && Boolean(state.data?.summary?.productTotals?.length || state.data?.baseline?.summary?.productTotals?.length);
  const isFirstLoad = state.loading && (!state.data || !matchingResult);

  return (
    <div className="comparison-page mx-auto flex min-h-full max-w-[1680px] flex-col gap-4 pb-8">
      <header className="comparison-page-head">
        <div className="flex flex-col justify-between gap-3 xl:flex-row xl:items-end">
          <div>
            <p className="comparison-eyebrow">分析模块 · 直播对比</p>
            <h1>直播对比</h1>
            <p>同一经营品内，按日期、时段、账号和主播查看经营表现与来源证据。</p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <button
              type="button"
              onClick={refreshNow}
              disabled={state.loading}
              className="inline-flex h-9 items-center gap-2 rounded-md border border-ed-border bg-ed-surface px-3 text-sm font-semibold text-ed-ink transition hover:bg-ed-surface-soft disabled:cursor-not-allowed disabled:text-ed-muted"
            >
              <RefreshCw className={`h-4 w-4 ${state.loading ? "animate-spin" : ""}`} />
              刷新
            </button>
          </div>
        </div>
      </header>

      <GlobalComparisonFilters applied={filters} products={products} accounts={scopedAccounts} streamers={scopedStreamers} optionsReady={optionsReady}
        onApply={applyFilters} loading={state.loading} externalError={parsed.error}/>

      {remotePending ? <p role="status" className="text-sm text-ed-muted">数据同步待确认，可点击刷新重读；当前筛选与选择保留。</p> : null}
      {accountsError ? (
        <section role="alert" className="flex flex-wrap items-center justify-between gap-2 border border-ed-danger/40 bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger">
          <span>账号读取失败：{accountsError}</span>
          <button type="button" className="font-semibold underline" onClick={loadAccounts}>重新读取</button>
        </section>
      ) : null}
      {state.error ? (
        <section role="alert" className="flex flex-wrap items-center justify-between gap-2 border border-ed-danger/40 bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger">
          <span>{state.error}{hasData ? "，数据可能已过期，保留上次成功数据。" : ""}</span>
          <button type="button" className="font-semibold underline" onClick={() => loadChains({ refresh: hasData })}>重试</button>
        </section>
      ) : null}

      {matchingResult && state.data ? (
        <section className="comparison-status-line">
          <CoverageLine coverage={state.data.coverage} />
          <span className="text-xs text-ed-muted" role="status">
            {COMPARISON_AVAILABILITY_LABELS[state.data.comparisonAvailability?.status] || COMPARISON_AVAILABILITY_LABELS.unavailable}
          </span>
          <span className="text-xs text-ed-muted">
            {state.loading ? "正在刷新…" : state.updatedAt ? `更新于 ${formatUpdatedAt(state.updatedAt)}` : ""}
          </span>
        </section>
      ) : null}

      {isFirstLoad ? <LoadingState /> : null}
      {/* Keep local choices mounted across pending requests; never display stale-scope totals. */}
      {state.data ? <div hidden={!hasData}><ProductComparisonSurface data={state.data}
        range={{startDate:state.data.startDate,endDate:state.data.endDate}}
        baselineRange={resolveComparisonBaseline(state.data)} /></div> : null}
      {!hasData && !state.loading && !state.error ? <EmptyState source={source} /> : null}
    </div>
  );
}
