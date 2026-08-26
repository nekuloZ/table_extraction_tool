import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, RefreshCw, X } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { api } from "@/api";
import DataTable from "@/comparison/components/DataTable";
import DateRangeFilter, { buildDateRangeParams } from "@/comparison/components/DateRangeFilter";
import { resolveDateRange } from "@/comparison/dateRange";
import { fetchStreamerComparisonOverview } from "./api";
import {
  comparisonDimension,
  comparisonMode,
  comparisonTable,
  historyTable,
  positiveInteger,
  roomIdOf,
  roomStreamerCandidates,
  selectedIdsFromSearch,
} from "./presentation";

const DATA_SOURCES = [
  { id: "live", label: "直播数据" },
  { id: "qianchuan", label: "千川数据" },
];
const MODES = [
  { id: "inter", label: "主播对比", hint: "同一直播间内，选择 2–4 位主播横向比较。" },
  { id: "self", label: "主播自比", hint: "选择 1 位主播，按账号、场次、时段回看个人表现。" },
];
const DIMENSIONS = [
  { id: "overview", label: "主播总览", selfLabel: "个人总览" },
  { id: "account", label: "按账号" },
  { id: "session", label: "按场次" },
  { id: "slot", label: "按时段" },
];
const COMPARISON_RANGE_TYPE_IDS = ["last7", "last30", "custom"];
const COMPARISON_VISIBLE_RANGE_TYPE_IDS = ["last7", "last30"];

function sourceFromSearch(search) {
  return search.get("source") === "qianchuan" ? "qianchuan" : "live";
}

function rangeFromSearch(search) {
  const range = buildDateRangeParams(search);
  return search.has("dateRangeType") ? range : { ...range, dateRangeType: "last7" };
}

function draftFromSearch(search) {
  const mode = comparisonMode(search);
  const streamerIds = selectedIdsFromSearch(search);
  return {
    roomId: positiveInteger(search.get("roomId")),
    source: sourceFromSearch(search),
    mode,
    streamerIds: mode === "self" ? streamerIds.slice(0, 1) : streamerIds,
    range: rangeFromSearch(search),
  };
}

function selectionLimit(mode) {
  return mode === "self" ? 1 : 4;
}

function selectionMinimum(mode) {
  return mode === "self" ? 1 : 2;
}

function isUsableDraft(draft) {
  return Boolean(
    draft.roomId
      && draft.streamerIds.length >= selectionMinimum(draft.mode)
      && draft.streamerIds.length <= selectionLimit(draft.mode)
  );
}

function sameDraft(left, right) {
  return left.roomId === right.roomId
    && left.source === right.source
    && left.mode === right.mode
    && left.streamerIds.join(",") === right.streamerIds.join(",")
    && left.range.dateRangeType === right.range.dateRangeType
    && left.range.date === right.range.date
    && left.range.startDate === right.range.startDate
    && left.range.endDate === right.range.endDate;
}

function formatUpdatedAt(timestamp) {
  if (!timestamp) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(timestamp);
}

function selfComparisonNotice(comparison) {
  if (!comparison) return "";
  const status = comparison.availability?.status;
  if (status === "available") return "两期均有已确认场次，可读取差值与相对变化。";
  if (comparison.availability?.reason === "current_empty") return "当前范围无已确认场次，已保留上一周期证据，不计算差值。";
  if (comparison.availability?.reason === "baseline_empty") return "上一周期无已确认场次，保留当前范围证据，不计算差值。";
  return "两期均无已确认场次，调整范围后再试。";
}

function LoadingState() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="正在读取主播对比">
      <div className="h-36 animate-pulse border border-ed-border bg-ed-surface" />
      <div className="h-80 animate-pulse border border-ed-border bg-ed-surface" />
    </div>
  );
}

function draftSelectionNames(candidates, streamerIds) {
  const byId = new Map(
    candidates.map((candidate) => [positiveInteger(candidate.id), candidate.name])
  );
  return streamerIds.map((streamerId) => ({
    id: streamerId,
    name: byId.get(streamerId) || `主播 #${streamerId}`,
  }));
}

function ModeSwitch({ mode, onChange }) {
  return (
    <div className="inline-flex shrink-0 gap-1 rounded-md border border-ed-border bg-ed-surface p-1" role="tablist" aria-label="比较方式">
      {MODES.map((item) => (
        <button
          key={item.id}
          type="button"
          role="tab"
          aria-selected={mode === item.id}
          onClick={() => onChange(item.id)}
          className={mode === item.id
            ? "rounded-sm bg-ed-ink px-3 py-1.5 text-sm font-semibold text-ed-background"
            : "rounded-sm px-3 py-1.5 text-sm font-semibold text-ed-ink-soft hover:bg-ed-surface-soft"}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

function RosterPicker({ candidates, mode, selectedIds, missingSelectedIds, onToggle }) {
  const limit = selectionLimit(mode);
  const selection = draftSelectionNames(candidates, selectedIds);
  return (
    <section className="border border-ed-border bg-ed-surface" aria-labelledby="streamer-roster-heading">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-ed-border px-3 py-3">
        <div>
          <h2 id="streamer-roster-heading" className="font-semibold text-ed-ink">主播名册</h2>
          <p className="mt-0.5 text-xs text-ed-muted">
            {mode === "self" ? "从当前直播间选择 1 位主播。" : "从当前直播间选择 2–4 位主播。"}
          </p>
        </div>
        <span className="font-mono text-xs text-ed-muted">已选 {selectedIds.length} / {limit}</span>
      </header>
      {selection.length ? (
        <div className="flex flex-wrap gap-2 border-b border-ed-border bg-ed-surface-soft px-3 py-2">
          {selection.map((item) => (
            <span key={item.id} className="inline-flex items-center gap-1 rounded-md border border-ed-primary/40 bg-ed-primary/10 px-2 py-1 text-xs font-semibold text-ed-primary">
              {item.name}
              <button type="button" onClick={() => onToggle(item.id)} aria-label={`移除 ${item.name}`} className="rounded-sm text-ed-primary hover:bg-ed-surface">
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      {!candidates.length ? (
        <p className="px-3 py-8 text-center text-sm text-ed-muted">先选择直播间以载入主播名册。</p>
      ) : (
        <ul className="grid divide-y divide-ed-border sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:grid-cols-4">
          {candidates.map((candidate) => {
            const id = positiveInteger(candidate.id);
            if (!id) return null;
            const selected = selectedIds.includes(id);
            const disabled = !selected && selectedIds.length >= limit;
            const noData = selected && missingSelectedIds.includes(id);
            return (
              <li key={id} className="min-w-0">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onToggle(id)}
                  className={selected
                    ? "flex w-full items-center gap-2 bg-ed-primary/5 px-3 py-2.5 text-left"
                    : "flex w-full items-center gap-2 px-3 py-2.5 text-left hover:bg-ed-surface-soft disabled:cursor-not-allowed disabled:opacity-45"}
                >
                  <span className={selected
                    ? "grid h-5 w-5 shrink-0 place-items-center rounded border border-ed-primary bg-ed-primary text-ed-background"
                    : "h-5 w-5 shrink-0 rounded border border-ed-border bg-ed-surface"}
                  >
                    {selected ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : null}
                  </span>
                  <span className="min-w-0">
                    <strong className="block truncate text-sm text-ed-ink">{candidate.name}</strong>
                    {noData ? <small className="block text-[11px] text-ed-warning">当前范围无场次</small> : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function TableSection({ title, description, rows, columns, tableId, emptyText, getRowKey, onRowActivate }) {
  return (
    <section className="border border-ed-border bg-ed-surface" aria-labelledby={`${tableId}-heading`}>
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-ed-border px-3 py-3">
        <div>
          <h2 id={`${tableId}-heading`} className="font-semibold text-ed-ink">{title}</h2>
          <p className="mt-0.5 text-xs text-ed-muted">{description}</p>
        </div>
        <span className="rounded-md bg-ed-surface-soft px-2 py-1 font-mono text-xs text-ed-muted">{rows.length} 行</span>
      </header>
      <DataTable tableId={tableId} columns={columns} rows={rows} getRowKey={getRowKey} onRowActivate={onRowActivate} emptyText={emptyText} maxHeight="620px" />
    </section>
  );
}

function rowKeyForDimension(dimension) {
  if (dimension === "account") return (row) => `${row.streamerId}:${row.accountKey}`;
  if (dimension === "slot") return (row) => `${row.streamerId}:${row.slotStartMinute}`;
  if (dimension === "session") return (row) => row.historyKey || row.hostSessionId;
  return (row) => row.streamerId;
}

export default function StreamerComparisonPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const requestIdRef = useRef(0);
  const search = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const applied = useMemo(() => draftFromSearch(search), [search]);
  const appliedDimension = comparisonDimension(search);
  const returnTo = String(search.get("returnTo") || "").startsWith("/streamers") ? String(search.get("returnTo")) : "";
  const appliedDateRange = useMemo(() => resolveDateRange(applied.range), [applied.range]);
  const appliedKey = [applied.source, applied.roomId || "", applied.mode, appliedDateRange.startDate, appliedDateRange.endDate, applied.streamerIds.join(",")].join(":");
  const [draft, setDraft] = useState(applied);
  const [draftError, setDraftError] = useState("");
  const [rooms, setRooms] = useState([]);
  const [streamers, setStreamers] = useState([]);
  const [contextError, setContextError] = useState("");
  const [state, setState] = useState({ requestKey: "", dataKey: "", snapshot: null, data: null, loading: false, error: "", updatedAt: 0 });

  useEffect(() => {
    setDraft(applied);
    setDraftError("");
  }, [applied]);

  const updateSearch = useCallback((patch) => {
    const next = new URLSearchParams(location.search);
    Object.entries(patch).forEach(([key, value]) => {
      if (value === undefined || value === null || value === "") next.delete(key);
      else next.set(key, String(value));
    });
    navigate({ pathname: location.pathname, search: `?${next.toString()}` }, { replace: true });
  }, [location.pathname, location.search, navigate]);

  const loadContext = useCallback(async () => {
    setContextError("");
    try {
      const roomResponse = await api.get("/api/schedules/rooms");
      const streamerResponse = await api.get("/api/schedules/streamers");
      setRooms(roomResponse.data || []);
      setStreamers(streamerResponse.data || []);
    } catch (error) {
      setContextError(error.message || "读取直播间或主播名册失败");
    }
  }, []);

  useEffect(() => {
    loadContext();
  }, [loadContext]);

  const canLoadApplied = isUsableDraft(applied);
  const appliedRequest = useMemo(() => ({
    source: applied.source,
    mode: applied.mode,
    startDate: appliedDateRange.startDate,
    endDate: appliedDateRange.endDate,
    roomId: applied.roomId,
    focusStreamerId: applied.streamerIds[0],
    streamerIds: applied.streamerIds,
  }), [appliedKey]);
  const loadOverview = useCallback(async () => {
    if (!canLoadApplied) return;
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    setState((current) => ({ ...current, requestKey: appliedKey, loading: true, error: "" }));
    try {
      const response = await fetchStreamerComparisonOverview({
        ...appliedRequest,
      });
      if (requestId !== requestIdRef.current) return;
      setState({ requestKey: appliedKey, dataKey: appliedKey, snapshot: applied, data: response.data || response, loading: false, error: "", updatedAt: Date.now() });
    } catch (error) {
      if (requestId !== requestIdRef.current) return;
      setState((current) => ({ ...current, requestKey: appliedKey, loading: false, error: error.message || "读取主播对比失败" }));
    }
  }, [appliedKey, appliedRequest, canLoadApplied]);

  useEffect(() => {
    if (!canLoadApplied) {
      requestIdRef.current += 1;
      return;
    }
    loadOverview();
  }, [canLoadApplied, loadOverview]);

  const draftRoom = rooms.find((room) => roomIdOf(room) === draft.roomId) || null;
  const draftCandidates = useMemo(() => roomStreamerCandidates(streamers, draftRoom), [draftRoom, streamers]);
  const draftChanged = !sameDraft(draft, applied);
  const resultDraft = state.snapshot || applied;
  const resultSource = resultDraft.source;
  const resultMode = resultDraft.mode;
  const resultRoom = rooms.find((room) => roomIdOf(room) === resultDraft.roomId) || null;
  const resultCandidates = useMemo(() => roomStreamerCandidates(streamers, resultRoom), [resultRoom, streamers]);
  const hasCurrentData = Boolean(state.data && state.dataKey === appliedKey);
  const isFirstLoad = state.loading && !state.data;
  const missingSelectedIds = hasCurrentData ? state.data?.missingSelectedStreamerIds || [] : [];
  const currentEmptySelectedIds = hasCurrentData ? state.data?.currentEmptySelectedStreamerIds || [] : [];
  const selfComparison = hasCurrentData && resultMode === "self" ? state.data?.comparison : null;
  const table = useMemo(() => comparisonTable({
    mode: resultMode,
    dimension: appliedDimension,
    source: resultSource,
    data: state.data,
    candidates: resultCandidates,
    selectedIds: resultDraft.streamerIds,
  }), [appliedDimension, resultCandidates, resultDraft.streamerIds, resultMode, resultSource, state.data]);
  const history = useMemo(() => historyTable({ mode: resultMode, source: resultSource, data: state.data }), [resultMode, resultSource, state.data]);

  const handleModeChange = (mode) => {
    setDraft((current) => ({ ...current, mode, streamerIds: mode === "self" ? current.streamerIds.slice(0, 1) : current.streamerIds }));
    setDraftError("");
  };
  const handleRoomChange = (value) => {
    setDraft((current) => ({ ...current, roomId: positiveInteger(value), streamerIds: [] }));
    setDraftError("");
  };
  const toggleStreamer = (streamerId) => {
    setDraft((current) => {
      if (current.streamerIds.includes(streamerId)) return { ...current, streamerIds: current.streamerIds.filter((id) => id !== streamerId) };
      if (current.mode === "self") return { ...current, streamerIds: [streamerId] };
      if (current.streamerIds.length >= selectionLimit(current.mode)) return current;
      return { ...current, streamerIds: [...current.streamerIds, streamerId] };
    });
    setDraftError("");
  };
  const applyComparison = () => {
    if (!isUsableDraft(draft)) {
      setDraftError(draft.mode === "self" ? "主播自比需要先选择直播间和 1 位主播。" : "主播对比需要先选择直播间和 2–4 位主播。");
      return;
    }
    updateSearch({
      roomId: draft.roomId,
      source: draft.source,
      mode: draft.mode,
      streamerIds: draft.streamerIds.join(","),
      focusStreamerId: draft.streamerIds[0],
      accountName: null,
      dateRangeType: draft.range.dateRangeType,
      date: draft.range.date,
      startDate: draft.range.startDate,
      endDate: draft.range.endDate,
    });
  };
  const openHistorySheet = (row) => {
    const sheetId = row.sourceSheetIds?.[0];
    if (!Number.isInteger(sheetId)) return;
    const target = resultSource === "qianchuan" ? "/qianchuan-data" : "/live-data";
    navigate(`${target}?date=${encodeURIComponent(row.businessDate)}&sheetId=${sheetId}`);
  };

  const activeMode = MODES.find((item) => item.id === draft.mode) || MODES[0];
  const appliedDescription = canLoadApplied
    ? `${resultRoom?.name || `直播间 ${resultDraft.roomId}`} · ${resultMode === "self" ? "1 位主播自比" : `${resultDraft.streamerIds.length} 位主播`} · ${resultSource === "live" ? "直播数据" : "千川数据"}`
    : "尚未开始对比";

  return (
    <div className="mx-auto flex min-h-full max-w-[1800px] flex-col gap-4 pb-8">
      <header className="flex flex-col justify-between gap-3 border-b border-ed-border pb-4 xl:flex-row xl:items-end">
        <div>
          <p className="text-xs font-semibold text-ed-muted">分析 · 主播表现</p>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold text-ed-ink">主播比较</h1>
            {returnTo ? <button type="button" onClick={() => navigate(returnTo)} className="inline-flex items-center gap-1 text-xs font-semibold text-ed-ink-soft hover:text-ed-ink"><ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />返回主播管理</button> : null}
          </div>
          <p className="mt-1 text-sm text-ed-ink-soft">直播间代表品；先选择主播，再按账号、场次或固定 2 小时时段查看历史证据。</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-ed-muted">{state.updatedAt ? `更新于 ${formatUpdatedAt(state.updatedAt)}` : ""}</span>
          <button type="button" onClick={loadOverview} disabled={state.loading || !canLoadApplied} className="inline-flex h-9 items-center gap-2 rounded-md border border-ed-border bg-ed-surface px-3 text-sm font-semibold text-ed-ink hover:bg-ed-surface-soft disabled:text-ed-muted">
            <RefreshCw className={`h-4 w-4 ${state.loading ? "animate-spin" : ""}`} aria-hidden="true" />刷新
          </button>
        </div>
      </header>

      <section className="border border-ed-border bg-ed-surface" aria-labelledby="comparison-setup-heading">
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-ed-border px-3 py-3">
          <div>
            <h2 id="comparison-setup-heading" className="font-semibold text-ed-ink">比较条件</h2>
            <p className="mt-0.5 text-xs text-ed-muted">调整条件不会自动查询；确认后才更新结果和链接。</p>
          </div>
          {draftChanged ? <span className="rounded-md border border-ed-warning/40 bg-ed-warning-soft px-2 py-1 text-xs text-ed-warning">条件待应用</span> : null}
        </header>
        <div className="grid gap-4 p-3 xl:grid-cols-[minmax(300px,0.9fr)_minmax(360px,1.1fr)]">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-sm font-semibold text-ed-ink" htmlFor="streamer-comparison-room">直播间（品）</label>
              <select id="streamer-comparison-room" value={draft.roomId || ""} onChange={(event) => handleRoomChange(event.target.value)} className="h-10 min-w-[180px] flex-1 rounded-md border border-ed-border bg-ed-surface px-3 text-sm font-semibold text-ed-ink outline-none focus:border-ed-primary" disabled={!rooms.length}>
                <option value="">选择直播间</option>
                {rooms.map((room) => {
                  const id = roomIdOf(room);
                  return id ? <option key={id} value={id}>{room.name || `直播间 ${id}`}</option> : null;
                })}
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-semibold text-ed-ink">比较方式</span><ModeSwitch mode={draft.mode} onChange={handleModeChange} /></div>
            <p className="text-xs text-ed-muted">{activeMode.hint}</p>
          </div>
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-ed-ink">数据来源</span>
              <div className="inline-flex gap-1 rounded-md border border-ed-border bg-ed-surface p-1" role="tablist" aria-label="数据来源">
                {DATA_SOURCES.map((item) => <button key={item.id} type="button" role="tab" aria-selected={draft.source === item.id} onClick={() => setDraft((current) => ({ ...current, source: item.id }))} className={draft.source === item.id ? "rounded-sm bg-ed-primary px-3 py-1.5 text-sm font-semibold text-ed-background" : "rounded-sm px-3 py-1.5 text-sm font-semibold text-ed-ink-soft hover:bg-ed-surface-soft"}>{item.label}</button>)}
              </div>
            </div>
            <DateRangeFilter params={draft.range} onChange={(range) => setDraft((current) => ({ ...current, range }))} allowedTypeIds={COMPARISON_RANGE_TYPE_IDS} visibleTypeIds={COMPARISON_VISIBLE_RANGE_TYPE_IDS} />
          </div>
        </div>
      </section>

      <RosterPicker candidates={draftCandidates} mode={draft.mode} selectedIds={draft.streamerIds} missingSelectedIds={missingSelectedIds} onToggle={toggleStreamer} />

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ed-border pb-3">
        <p className="text-sm text-ed-ink-soft">{draftError || (draftChanged ? "条件已调整，点击按钮后重新计算。" : "效率与规模分别展示，不计算综合排名。")}</p>
        <button type="button" onClick={applyComparison} disabled={!isUsableDraft(draft) || (!draftChanged && canLoadApplied)} className="h-10 rounded-md bg-ed-primary px-4 text-sm font-semibold text-ed-background hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45">
          {canLoadApplied ? "更新对比" : "开始对比"}
        </button>
      </div>

      {contextError ? <section role="alert" className="flex items-center justify-between gap-3 border border-ed-danger/40 bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger"><span>直播间或主播名册读取失败：{contextError}</span><button type="button" onClick={loadContext} className="font-semibold underline">重试</button></section> : null}
      {state.error ? <section role="alert" className="flex items-center justify-between gap-3 border border-ed-danger/40 bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger"><span>{state.error}{state.data ? "，保留上次成功数据。" : ""}</span><button type="button" onClick={loadOverview} className="font-semibold underline">重试</button></section> : null}
      {state.loading && state.data ? <section className="border border-ed-info/40 bg-ed-info-soft px-3 py-2 text-sm text-ed-info">正在更新对比，表内暂保留上一版已成功结果。</section> : null}
      {hasCurrentData && state.data?.identityUnresolvedCount ? <section className="border border-ed-warning/40 bg-ed-warning-soft px-3 py-2 text-sm text-ed-warning">身份未确认 {state.data.identityUnresolvedCount} 场：不参与主播比较，可到直播对比核查完整链证据。</section> : null}
      {hasCurrentData && missingSelectedIds.length ? <section className="border border-ed-warning/40 bg-ed-warning-soft px-3 py-2 text-sm text-ed-warning">已保留 {missingSelectedIds.length} 位已选主播；他们在当前范围无已确认场次，不以 0 值参与平均或排序。</section> : null}
      {hasCurrentData && !missingSelectedIds.length && currentEmptySelectedIds.length ? <section className="border border-ed-warning/40 bg-ed-warning-soft px-3 py-2 text-sm text-ed-warning">当前范围无已确认场次；已保留上一周期历史证据，所有差值均标记为不可计算。</section> : null}
      {selfComparison ? <section className="border border-ed-info/40 bg-ed-info-soft px-3 py-2 text-sm text-ed-info">当前范围 {selfComparison.currentRange?.startDate} 至 {selfComparison.currentRange?.endDate}（{selfComparison.currentRange?.dayCount} 天） · 对比上一周期 {selfComparison.baselineRange?.startDate} 至 {selfComparison.baselineRange?.endDate}。{selfComparisonNotice(selfComparison)}</section> : null}

      {isFirstLoad ? <LoadingState /> : !canLoadApplied && !state.data ? (
        <section className="border border-dashed border-ed-border bg-ed-surface px-4 py-12 text-center"><h2 className="font-semibold text-ed-ink">先选直播间，再开始主播比较</h2><p className="mt-1 text-sm text-ed-muted">主播对比至少选择 2 位；主播自比选择 1 位。账号、场次和时段都是分析维度，不是前置筛选。</p></section>
      ) : state.data ? (
        <div className="space-y-4">
          <section className="border border-ed-border bg-ed-surface" aria-label="分析维度">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-ed-border px-3 py-3">
              <div><h2 className="font-semibold text-ed-ink">已应用：{appliedDescription}</h2><p className="mt-0.5 text-xs text-ed-muted">主表保留全部字段；使用“列设置”可固定、隐藏和调整字段顺序。</p></div>
              <span className="rounded-md bg-ed-surface-soft px-2 py-1 text-xs text-ed-muted">历史证据 {history.rows.length} 场</span>
            </header>
            <div className="flex flex-wrap gap-1 px-3 py-2" role="tablist" aria-label="分析维度">
              {DIMENSIONS.map((item) => {
                const active = appliedDimension === item.id;
                const label = resultMode === "self" && item.id === "overview" ? item.selfLabel : item.label;
                return <button key={item.id} type="button" role="tab" aria-selected={active} onClick={() => updateSearch({ dimension: item.id })} className={active ? "rounded-md bg-ed-ink px-3 py-1.5 text-sm font-semibold text-ed-background" : "rounded-md px-3 py-1.5 text-sm font-semibold text-ed-ink-soft hover:bg-ed-surface-soft"}>{label}</button>;
              })}
            </div>
          </section>
          <TableSection {...table} getRowKey={rowKeyForDimension(appliedDimension)} onRowActivate={appliedDimension === "session" ? openHistorySheet : undefined} />
          {appliedDimension !== "session" ? <TableSection title="历史场次数据" description={resultMode === "self" ? "当前范围与上一周期的每一场已确认直播均保留为独立证据；可点击进入数据单复核。" : "已选主播的每一场已确认直播；保留完整直播链、数据单来源和全部指标，可点击进入数据单复核。"} rows={history.rows} columns={history.columns} tableId={history.tableId} emptyText="当前选择在此范围没有已确认历史场次" getRowKey={(row) => row.historyKey || row.hostSessionId} onRowActivate={openHistorySheet} /> : null}
        </div>
      ) : (
        <section className="border border-dashed border-ed-border bg-ed-surface px-4 py-12 text-center"><h2 className="font-semibold text-ed-ink">当前范围没有可比较数据</h2><p className="mt-1 text-sm text-ed-muted">千川来源缺失不会回退到直播数据；可调整来源或日期范围后再次开始对比。</p></section>
      )}
    </div>
  );
}
