import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { api } from "@/api";
import { useRealtimeRefresh } from "@/hooks/useRealtimeRefresh";
import { ACCOUNT_PRODUCT_TOPICS } from "../lib/accountProductScope.js";
import { fetchComparisonChains } from "./chainsApi";
import { normalizeComparisonChains } from "./chainsModel";
import { resolveComparisonBaseline, resolveDateRange } from "./dateRange";
import { comparisonViewContextKey } from "./comparisonViewState";
import DateRangeFilter, { buildDateRangeParams } from "./components/DateRangeFilter";
import ProductComparisonSurface from "./components/ProductComparisonSurface";
import "./productComparison.css";
import "./comparisonFilters.css";

const DATA_SOURCES = [
  { id: "live", label: "直播数据", note: "按账号、日期和连续开播链核对直播来源。" },
  { id: "qianchuan", label: "千川数据", note: "独立读取千川数据单，不回填直播数据。" },
];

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
  const [accountsError, setAccountsError] = useState("");
  const [state, setState] = useState({ key: "", data: null, loading: true, error: "", updatedAt: 0 });

  const search = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const rangeParams = useMemo(() => buildDateRangeParams(search), [search]);
  const source = search.get("source") === "qianchuan" ? "qianchuan" : "live";
  const requestedProductId = search.get("productId") || "all";
  const productId = requestedProductId === "unclassified" ? "all" : requestedProductId;
  const accountId = search.get("accountId") || null;
  const dateRange = useMemo(() => resolveDateRange(rangeParams), [rangeParams]);
  const baselineRange = useMemo(() => resolveComparisonBaseline(dateRange), [dateRange]);
  const requestKey = comparisonViewContextKey({
    source,
    productId,
    startDate: dateRange.startDate,
    endDate: dateRange.endDate,
    baselineStartDate: baselineRange?.startDate, baselineEndDate: baselineRange?.endDate,
  });

  const updateSearch = useCallback((patch) => {
    const next = new URLSearchParams(location.search);
    Object.entries(patch).forEach(([key, value]) => {
      if (value === undefined || value === null || value === "") next.delete(key);
      else next.set(key, String(value));
    });
    navigate({ pathname: location.pathname, search: `?${next.toString()}` }, { replace: true });
  }, [location.pathname, location.search, navigate]);

  useEffect(() => {
    if (requestedProductId === "unclassified") updateSearch({ productId: "all" });
  }, [requestedProductId, updateSearch]);

  const loadAccounts = useCallback(async () => {
    const id = ++contextRequestRef.current;
    setAccountsError("");
    try {
      const response = await api.get("/api/schedules/accounts");
      if (id !== contextRequestRef.current) return;
      setAccounts(response.data || []);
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
    setState((current) => ({
      key: requestKey,
      data: refresh && current.key === requestKey ? current.data : null,
      loading: true,
      error: "",
      updatedAt: current.updatedAt,
    }));
    try {
      const request = {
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
      setState({
        key: requestKey,
        data: normalizeComparisonChains(response.data || response),
        loading: false,
        error: "",
        updatedAt: Date.now(),
      });
      return true;
    } catch (error) {
      if (requestId !== requestIdRef.current) return;
      setState((current) => ({
        key: requestKey,
        data: current.key === requestKey ? current.data : null,
        loading: false,
        error: error.message || "读取对比数据失败",
        updatedAt: current.updatedAt,
      }));
      return false;
    }
  }, [baselineRange, dateRange.endDate, dateRange.startDate, requestKey, productId, source]);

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

  const handleRangeChange = useCallback((nextParams) => updateSearch(nextParams), [updateSearch]);
  const handleSourceChange = useCallback((nextSource) => updateSearch({ source: nextSource }), [updateSearch]);

  const hasData = Boolean(state.data?.summary?.productTotals?.length || state.data?.baseline?.summary?.productTotals?.length);
  const isFirstLoad = state.loading && !state.data;

  return (
    <div className="comparison-page mx-auto flex min-h-full max-w-[1680px] flex-col gap-4 pb-8">
      <header className="comparison-page-head">
        <div className="flex flex-col justify-between gap-3 xl:flex-row xl:items-end">
          <div>
            <p className="comparison-eyebrow">分析模块 · 直播对比</p>
            <h1>直播对比</h1>
            <p>按经营品并列查看账号直播链，跨账号选场对比并核对来源证据。</p>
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

      <section className="comparison-filter-panel" aria-label="对比范围">
        <div className="comparison-filter-fields">
          <div className="comparison-filter-field">
            <span className="comparison-filter-label">数据来源</span>
        <div className="comparison-filter-segments" role="tablist" aria-label="数据来源">
          {DATA_SOURCES.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={source === item.id}
              onClick={() => handleSourceChange(item.id)}
              className={source === item.id ? "is-active" : ""}
            >
              {item.label}
            </button>
          ))}
        </div>
          </div>
        <label className="comparison-product-select comparison-filter-field comparison-filter-product">
          <span className="comparison-filter-label">经营品</span>
          <select value={productId} onChange={e => updateSearch({productId:e.target.value,roomId:null,room:null})}>
            <option value="all">全部</option>
            {(state.data?.products || []).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            {productId !== "all" && !(state.data?.products || []).some(p => String(p.id)===productId) ? <option value={productId}>经营品 #{productId}</option> : null}
          </select>
        </label>
        </div>
        <div className="comparison-filter-dates" role="group" aria-label="日期范围">
          <span className="comparison-filter-label">日期范围</span>
          <DateRangeFilter params={rangeParams} onChange={handleRangeChange} />
        </div>
        <p className="comparison-filter-note">按业务日期匹配经营品；下方账号和场次选择不改变顶部汇总。</p>
      </section>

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

      {state.data ? (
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

      {isFirstLoad ? <LoadingState /> : hasData ? <ProductComparisonSurface key={requestKey} data={state.data} range={dateRange} baselineRange={baselineRange} initialAccountId={accountId} /> : !state.loading && !state.error ? <EmptyState source={source} /> : null}
    </div>
  );
}
