import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { api } from "@/api";
import { fetchComparisonChains } from "./chainsApi";
import { normalizeComparisonChains } from "./chainsModel";
import { resolveComparisonBaseline, resolveDateRange } from "./dateRange";
import {
  comparisonViewContextKey,
  createComparisonViewState,
  rememberComparisonViewState,
  restoreComparisonViewState,
} from "./comparisonViewState";
import DateRangeFilter, { buildDateRangeParams } from "./components/DateRangeFilter";
import ComparisonAnalysisSurface from "./components/ComparisonAnalysisSurface";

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

function roomIdOf(room) {
  const value = Number(room?.slotIndex ?? room?.slot_index);
  return Number.isInteger(value) && value > 0 ? value : null;
}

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
        {source === "qianchuan" ? "这个日期和直播间还没有千川来源数据。" : "调整日期或直播间后再查看。"}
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
  const viewStateCacheRef = useRef(new Map());
  const lastAccountIdRef = useRef(null);
  const [rooms, setRooms] = useState([]);
  const [roomsError, setRoomsError] = useState("");
  const [state, setState] = useState({ key: "", data: null, loading: true, error: "", updatedAt: 0 });
  const [viewState, setViewState] = useState(() => createComparisonViewState());

  const search = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const rangeParams = useMemo(() => buildDateRangeParams(search), [search]);
  const source = search.get("source") === "qianchuan" ? "qianchuan" : "live";
  const selectedRoomId = Number(search.get("roomId"));
  const dateRange = useMemo(() => resolveDateRange(rangeParams), [rangeParams]);
  const baselineRange = useMemo(() => resolveComparisonBaseline(dateRange), [dateRange]);
  const currentRoom = rooms.find((room) => roomIdOf(room) === selectedRoomId) || null;
  const requestKey = comparisonViewContextKey({
    source,
    roomId: selectedRoomId,
    startDate: dateRange.startDate,
    endDate: dateRange.endDate,
  });
  const activeSource = DATA_SOURCES.find((item) => item.id === source) || DATA_SOURCES[0];

  const updateSearch = useCallback((patch) => {
    const next = new URLSearchParams(location.search);
    Object.entries(patch).forEach(([key, value]) => {
      if (value === undefined || value === null || value === "") next.delete(key);
      else next.set(key, String(value));
    });
    navigate({ pathname: location.pathname, search: `?${next.toString()}` }, { replace: true });
  }, [location.pathname, location.search, navigate]);

  const loadRooms = useCallback(async () => {
    setRoomsError("");
    try {
      const response = await api.get("/api/schedules/rooms");
      setRooms(response.data || []);
    } catch (error) {
      setRoomsError(error.message || "读取直播间失败");
    }
  }, []);

  useEffect(() => {
    loadRooms();
  }, [loadRooms]);

  useEffect(() => {
    if (selectedRoomId || !rooms.length) return;
    const fallbackRoomId = rooms.map(roomIdOf).find((roomId) => roomId !== null);
    if (fallbackRoomId) updateSearch({ roomId: fallbackRoomId });
  }, [rooms, selectedRoomId, updateSearch]);

  const loadChains = useCallback(async ({ refresh = false } = {}) => {
    if (!Number.isInteger(selectedRoomId) || selectedRoomId < 1) return;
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
        roomId: selectedRoomId,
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
    } catch (error) {
      if (requestId !== requestIdRef.current) return;
      setState((current) => ({
        key: requestKey,
        data: current.key === requestKey ? current.data : null,
        loading: false,
        error: error.message || "读取对比数据失败",
        updatedAt: current.updatedAt,
      }));
    }
  }, [baselineRange, dateRange.endDate, dateRange.startDate, requestKey, selectedRoomId, source]);

  useEffect(() => {
    loadChains();
  }, [loadChains]);

  useEffect(() => {
    if (!state.data || state.key !== requestKey) return;
    const cached = viewStateCacheRef.current.get(requestKey);
    const candidate = cached || (lastAccountIdRef.current === null
      ? undefined
      : { accountId: lastAccountIdRef.current });
    const restored = restoreComparisonViewState(candidate, state.data);
    rememberComparisonViewState(viewStateCacheRef.current, requestKey, restored);
    setViewState(restored);
  }, [requestKey, state.data, state.key]);

  const handleViewStateChange = useCallback((next) => {
    const normalized = createComparisonViewState(next);
    if (normalized.accountId !== null) lastAccountIdRef.current = normalized.accountId;
    rememberComparisonViewState(viewStateCacheRef.current, requestKey, normalized);
    setViewState(normalized);
  }, [requestKey]);

  const handleRangeChange = useCallback((nextParams) => updateSearch(nextParams), [updateSearch]);
  const handleSourceChange = useCallback((nextSource) => updateSearch({ source: nextSource }), [updateSearch]);
  const handleRoomChange = useCallback((event) => updateSearch({ roomId: event.target.value }), [updateSearch]);
  const hasData = Boolean(state.data?.accounts?.length);
  const isFirstLoad = state.loading && !state.data;

  return (
    <div className="comparison-page mx-auto flex min-h-full max-w-[1680px] flex-col gap-4 pb-8">
      <header className="comparison-page-head">
        <div className="flex flex-col justify-between gap-3 xl:flex-row xl:items-end">
          <div>
            <p className="comparison-eyebrow">分析模块 · 直播对比</p>
            <h1>直播对比</h1>
            <p>先比较直播间与账号总计，再按需展开场次链核对证据。</p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <button
              type="button"
              onClick={() => loadChains({ refresh: true })}
              disabled={state.loading || !Number.isInteger(selectedRoomId)}
              className="inline-flex h-9 items-center gap-2 rounded-md border border-ed-border bg-ed-surface px-3 text-sm font-semibold text-ed-ink transition hover:bg-ed-surface-soft disabled:cursor-not-allowed disabled:text-ed-muted"
            >
              <RefreshCw className={`h-4 w-4 ${state.loading ? "animate-spin" : ""}`} />
              刷新
            </button>
          </div>
        </div>
      </header>

      <section className="comparison-controls" aria-label="对比范围">
        <div className="comparison-source-tabs" role="tablist" aria-label="数据来源">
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
        <div className="comparison-range-filter"><DateRangeFilter params={rangeParams} onChange={handleRangeChange} /></div>
        <label className="comparison-room-select">
          <span>直播间</span>
          <select
            value={Number.isInteger(selectedRoomId) ? selectedRoomId : ""}
            onChange={handleRoomChange}
            disabled={!rooms.length}
          >
            {!currentRoom ? <option value="">选择直播间</option> : null}
            {rooms.map((room) => {
              const roomId = roomIdOf(room);
              return roomId ? <option key={roomId} value={roomId}>{room.name || `直播间 ${roomId}`}</option> : null;
            })}
          </select>
        </label>
        <span className="comparison-range-hint">先看范围总计与账号总计；场次对比按需选择</span>
      </section>

      {roomsError ? (
        <section role="alert" className="flex flex-wrap items-center justify-between gap-2 border border-ed-danger/40 bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger">
          <span>直播间读取失败：{roomsError}</span>
          <button type="button" className="font-semibold underline" onClick={loadRooms}>重新读取</button>
        </section>
      ) : null}
      {state.error ? (
        <section role="alert" className="flex flex-wrap items-center justify-between gap-2 border border-ed-danger/40 bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger">
          <span>{state.error}{hasData ? "，保留上次成功数据。" : ""}</span>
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

      {isFirstLoad ? <LoadingState /> : hasData ? <ComparisonAnalysisSurface data={state.data} range={dateRange} baselineRange={baselineRange} viewState={viewState} onViewStateChange={handleViewStateChange} /> : !state.loading ? <EmptyState source={source} /> : null}
    </div>
  );
}
