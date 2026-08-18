import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { api } from "@/api";
import { fetchComparisonChains, fetchStreamerComparisonSessions } from "./chainsApi";
import { normalizeComparisonChains } from "./chainsModel";
import { resolveDateRange } from "./dateRange";
import DateRangeFilter, { buildDateRangeParams } from "./components/DateRangeFilter";
import { LiveChainTreeTable } from "./components/LiveChainTreeTable";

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
 * 数据对比首页：只读取一个来源的账号→日期→连续开播链。
 * 不保留前端指标缓存，也不混入解释、评分或跨来源补值。
 */
export default function ComparisonApp({
  streamerId = null,
  pageTitle = "",
  eyebrow = "",
  description = "",
  onBack = null,
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const requestIdRef = useRef(0);
  const [rooms, setRooms] = useState([]);
  const [roomsError, setRoomsError] = useState("");
  const [state, setState] = useState({ key: "", data: null, loading: true, error: "", updatedAt: 0 });

  const search = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const rangeParams = useMemo(() => buildDateRangeParams(search), [search]);
  const source = search.get("source") === "qianchuan" ? "qianchuan" : "live";
  const stableStreamerId = Number(streamerId);
  const isStreamerDetail = Number.isInteger(stableStreamerId) && stableStreamerId > 0;
  const selectedRoomId = Number(search.get("roomId"));
  const dateRange = useMemo(() => resolveDateRange(rangeParams), [rangeParams]);
  const currentRoom = rooms.find((room) => roomIdOf(room) === selectedRoomId) || null;
  const requestKey = `${source}:${selectedRoomId}:${dateRange.startDate}:${dateRange.endDate}:${isStreamerDetail ? stableStreamerId : "all"}`;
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
      };
      const response = isStreamerDetail
        ? await fetchStreamerComparisonSessions(stableStreamerId, request)
        : await fetchComparisonChains(request);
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
  }, [dateRange.endDate, dateRange.startDate, isStreamerDetail, requestKey, selectedRoomId, source, stableStreamerId]);

  useEffect(() => {
    loadChains();
  }, [loadChains]);

  const handleRangeChange = useCallback((nextParams) => updateSearch(nextParams), [updateSearch]);
  const handleSourceChange = useCallback((nextSource) => updateSearch({ source: nextSource }), [updateSearch]);
  const handleRoomChange = useCallback((event) => updateSearch({ roomId: event.target.value }), [updateSearch]);
  const hasData = Boolean(state.data?.accounts?.length);
  const isFirstLoad = state.loading && !state.data;

  return (
    <div className="mx-auto flex min-h-full max-w-[1680px] flex-col gap-4 pb-8">
      <header className="border-b border-ed-border pb-4">
        <div className="flex flex-col justify-between gap-3 xl:flex-row xl:items-end">
          <div>
            <p className="text-xs font-semibold text-ed-muted">{eyebrow || "数据中心 · 场次对比"}</p>
            <h1 className="mt-1 text-2xl font-bold text-ed-ink">{pageTitle || `${activeSource.label}对比`}</h1>
            <p className="mt-1 text-sm text-ed-muted">{description || activeSource.note}</p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            {onBack ? (
              <button
                type="button"
                onClick={onBack}
                className="inline-flex h-9 items-center rounded-md border border-ed-border bg-ed-surface px-3 text-sm font-semibold text-ed-ink transition hover:bg-ed-surface-soft"
              >
                返回主播列表
              </button>
            ) : null}
            <label className="grid gap-1 text-xs font-medium text-ed-muted">
              直播间
              <select
                value={Number.isInteger(selectedRoomId) ? selectedRoomId : ""}
                onChange={handleRoomChange}
                disabled={!rooms.length}
                className="h-9 min-w-44 rounded-md border border-ed-border bg-ed-surface px-2 text-sm font-medium text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/15 disabled:cursor-not-allowed disabled:text-ed-muted"
              >
                {!currentRoom ? <option value="">选择直播间</option> : null}
                {rooms.map((room) => {
                  const roomId = roomIdOf(room);
                  return roomId ? <option key={roomId} value={roomId}>{room.name || `直播间 ${roomId}`}</option> : null;
                })}
              </select>
            </label>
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

      <section className="space-y-3" aria-label="对比范围">
        <div className="flex flex-wrap gap-1 border border-ed-border bg-ed-surface p-1" role="tablist" aria-label="数据来源">
          {DATA_SOURCES.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={source === item.id}
              onClick={() => handleSourceChange(item.id)}
              className={[
                "rounded px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus",
                source === item.id ? "bg-ed-ink text-ed-surface" : "text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink",
              ].join(" ")}
            >
              {item.label}
            </button>
          ))}
        </div>
        <DateRangeFilter params={rangeParams} onChange={handleRangeChange} />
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
        <section className="flex flex-wrap items-center justify-between gap-2 border border-ed-border bg-ed-surface px-3 py-2">
          <CoverageLine coverage={state.data.coverage} />
          <span className="text-xs text-ed-muted">
            {state.loading ? "正在刷新…" : state.updatedAt ? `更新于 ${formatUpdatedAt(state.updatedAt)}` : ""}
          </span>
        </section>
      ) : null}

      {isFirstLoad ? <LoadingState /> : hasData ? <LiveChainTreeTable data={state.data} /> : !state.loading ? <EmptyState source={source} /> : null}
    </div>
  );
}
