import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Plus, RefreshCw, Users, X } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { api } from "@/api";
import DataTable from "@/comparison/components/DataTable";
import DateRangeFilter, {
  buildDateRangeParams,
} from "@/comparison/components/DateRangeFilter";
import { resolveDateRange } from "@/comparison/dateRange";
import {
  METRIC_META,
  formatMetric,
  metricFieldsForSource,
  metricGroupsForSource,
} from "@/comparison/comparisonMetricSchema";
import { fetchStreamerComparisonOverview } from "./api";

const DATA_SOURCES = [
  { id: "live", label: "直播数据", note: "只读取直播数据单的来源字段与系统计算值。" },
  { id: "qianchuan", label: "千川数据", note: "只读取千川数据单；缺失会明确显示待补录。" },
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

function positiveInteger(value) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : null;
}

function selectedIdsFromSearch(search) {
  return [...new Set(
    String(search.get("streamerIds") || "")
      .split(",")
      .map(positiveInteger)
      .filter(Boolean)
  )].slice(0, 4);
}

function minuteLabel(value) {
  if (!Number.isFinite(Number(value))) return "--:--";
  const normalized = ((Number(value) % 1440) + 1440) % 1440;
  return `${String(Math.floor(normalized / 60)).padStart(2, "0")}:${String(normalized % 60).padStart(2, "0")}`;
}

function timeRange(startMinute, endMinute) {
  return `${minuteLabel(startMinute)}–${minuteLabel(endMinute)}${Number(endMinute) >= 1440 ? " 次日" : ""}`;
}

function formatUpdatedAt(timestamp) {
  if (!timestamp) return "";
  return new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit" }).format(timestamp);
}

function coverageText(coverage = {}) {
  return Object.entries(coverage)
    .filter(([, count]) => Number(count) > 0)
    .map(([key, count]) => `${COVERAGE_LABELS[key] || key} ${count}`)
    .join(" · ");
}

function metricColumns(source) {
  return metricFieldsForSource(source).map((key) => {
    const [label, kind, origin] = METRIC_META[key] || [key, "counter", ""];
    return {
      key,
      label,
      width: 150,
      align: "right",
      title: `${label} · ${origin}`,
      sortValue: (row) => row.metrics?.[key]?.value,
      format: (value, row) => formatMetric(row.metrics?.[key], key),
      getCellClassName: () => "font-mono text-sm font-semibold",
      mono: false,
      kind,
    };
  });
}

function chainLabel(chain = {}) {
  const names = (chain.hostSessions || [])
    .map((session) => session.hostName || "身份待确认")
    .filter(Boolean);
  const display = [...new Set(names)].join(" → ") || "直播链待确认";
  return `${display} · ${timeRange(chain.startMinute, chain.endMinute)}`;
}

function MetricGroup({ group, metrics }) {
  return (
    <section className="border border-ed-border bg-ed-surface" aria-labelledby={`streamer-metric-${group.id}`}>
      <div className="flex items-center justify-between border-b border-ed-border bg-ed-surface-soft px-3 py-2">
        <h3 id={`streamer-metric-${group.id}`} className="text-sm font-semibold text-ed-ink">{group.label}</h3>
        <span className="text-[11px] text-ed-muted">{group.fields.length} 项</span>
      </div>
      <dl className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5">
        {group.fields.map((key) => {
          const [label, , origin] = METRIC_META[key] || [key, "", ""];
          const value = metrics?.[key];
          return (
            <div key={key} className="min-w-0 border-b border-r border-ed-border px-3 py-2.5 last:border-r-0">
              <dt className="truncate text-[11px] text-ed-muted" title={`${label} · ${origin}`}>{label}</dt>
              <dd className="mt-1 font-mono text-base font-semibold tabular-nums text-ed-ink">{formatMetric(value, key)}</dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}

function ProfilePanel({ profile, source }) {
  if (!profile) {
    return (
      <section className="border border-dashed border-ed-border bg-ed-surface px-4 py-10 text-center">
        <h2 className="font-semibold text-ed-ink">当前范围没有已确认主播场次</h2>
        <p className="mt-1 text-sm text-ed-muted">调整日期、直播间或账号范围后再查看。</p>
      </section>
    );
  }
  return (
    <section className="space-y-3" aria-labelledby="streamer-profile-heading">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-ed-border pb-3">
        <div>
          <p className="text-xs font-semibold text-ed-muted">主播档案 · 当前范围</p>
          <h2 id="streamer-profile-heading" className="mt-1 text-2xl font-semibold text-ed-ink">{profile.name}</h2>
          <p className="mt-1 text-sm text-ed-ink-soft">{profile.sessionCount} 场接班 · 已确认来源 {profile.coverage?.included || 0} 张 · 数据来源：{source === "live" ? "直播" : "千川"}</p>
        </div>
        <span className="rounded-md border border-ed-border bg-ed-surface-soft px-2.5 py-1 text-xs font-medium text-ed-ink-soft">{coverageText(profile.coverage) || "暂无来源数据"}</span>
      </header>
      {metricGroupsForSource(source).map((group) => <MetricGroup key={group.id} group={group} metrics={profile.metrics} />)}
    </section>
  );
}

function ComparisonMatrix({ profiles, source, groupId, onGroupChange }) {
  const groups = metricGroupsForSource(source);
  const activeGroup = groups.find((group) => group.id === groupId) || groups[0];
  if (!profiles.length) return null;
  return (
    <section className="border border-ed-border bg-ed-surface" aria-labelledby="streamer-matrix-heading">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-ed-border px-3 py-3">
        <div>
          <h2 id="streamer-matrix-heading" className="font-semibold text-ed-ink">主播维度对比</h2>
          <p className="mt-0.5 text-xs text-ed-muted">单人时用于完整扫描；增加主播后按相同指标并列比较。</p>
        </div>
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="指标分组">
          {groups.map((group) => <button key={group.id} type="button" role="tab" aria-selected={activeGroup.id === group.id} onClick={() => onGroupChange(group.id)} className={activeGroup.id === group.id ? "rounded-md bg-ed-primary px-2.5 py-1.5 text-xs font-semibold text-ed-background" : "rounded-md border border-ed-border px-2.5 py-1.5 text-xs font-semibold text-ed-ink-soft hover:bg-ed-surface-soft"}>{group.label}</button>)}
        </div>
      </header>
      <div className="overflow-x-auto" tabIndex="0" aria-label="主播指标比较表">
        <table className="min-w-[760px] w-full border-collapse text-sm">
          <thead className="bg-ed-surface-soft text-left text-xs text-ed-muted">
            <tr><th className="min-w-44 border-b border-ed-border px-3 py-2.5 font-medium">指标</th>{profiles.map((profile) => <th key={profile.streamerId} className="min-w-44 border-b border-l border-ed-border px-3 py-2.5 text-right font-semibold text-ed-ink">{profile.name}</th>)}</tr>
          </thead>
          <tbody>
            {activeGroup.fields.map((key) => {
              const [label, , origin] = METRIC_META[key] || [key, "", ""];
              return <tr key={key} className="border-b border-ed-border last:border-b-0"><th className="px-3 py-2 text-left font-medium text-ed-ink"><span>{label}</span><span className="ml-1 text-[11px] font-normal text-ed-muted">{origin}</span></th>{profiles.map((profile) => <td key={profile.streamerId} className="border-l border-ed-border px-3 py-2 text-right font-mono font-semibold tabular-nums text-ed-ink">{formatMetric(profile.metrics?.[key], key)}</td>)}</tr>;
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function LoadingState() {
  return <div className="space-y-3" aria-busy="true" aria-label="正在读取主播对比"><div className="h-24 animate-pulse border border-ed-border bg-ed-surface" /><div className="h-80 animate-pulse border border-ed-border bg-ed-surface" /></div>;
}

export default function StreamerComparisonPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const requestIdRef = useRef(0);
  const [rooms, setRooms] = useState([]);
  const [roomsError, setRoomsError] = useState("");
  const [state, setState] = useState({ key: "", data: null, loading: true, error: "", updatedAt: 0 });
  const [groupId, setGroupId] = useState("business");
  const search = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const rangeParams = useMemo(() => buildDateRangeParams(search), [search]);
  const dateRange = useMemo(() => resolveDateRange(rangeParams), [rangeParams]);
  const source = search.get("source") === "qianchuan" ? "qianchuan" : "live";
  const selectedRoomId = positiveInteger(search.get("roomId"));
  const accountName = search.get("accountName") || "";
  const focusStreamerId = positiveInteger(search.get("focusStreamerId"));
  const returnTo = String(search.get("returnTo") || "").startsWith("/streamers")
    ? String(search.get("returnTo"))
    : "";
  const selectedIds = useMemo(() => selectedIdsFromSearch(search), [search]);
  const activeSource = DATA_SOURCES.find((item) => item.id === source) || DATA_SOURCES[0];
  const currentRoom = rooms.find((room) => roomIdOf(room) === selectedRoomId) || null;
  const requestKey = `${source}:${selectedRoomId || ""}:${dateRange.startDate}:${dateRange.endDate}:${accountName}:${focusStreamerId || ""}:${selectedIds.join(",")}`;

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

  useEffect(() => { loadRooms(); }, [loadRooms]);
  useEffect(() => {
    if (selectedRoomId || !rooms.length) return;
    const fallbackRoomId = rooms.map(roomIdOf).find(Boolean);
    if (fallbackRoomId) updateSearch({ roomId: fallbackRoomId });
  }, [rooms, selectedRoomId, updateSearch]);

  const loadOverview = useCallback(async ({ refresh = false } = {}) => {
    if (!selectedRoomId) return;
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    setState((current) => ({ key: requestKey, data: refresh && current.key === requestKey ? current.data : null, loading: true, error: "", updatedAt: current.updatedAt }));
    try {
      const response = await fetchStreamerComparisonOverview({ source, startDate: dateRange.startDate, endDate: dateRange.endDate, roomId: selectedRoomId, accountName, focusStreamerId, streamerIds: selectedIds });
      if (requestId !== requestIdRef.current) return;
      setState({ key: requestKey, data: response.data || response, loading: false, error: "", updatedAt: Date.now() });
    } catch (error) {
      if (requestId !== requestIdRef.current) return;
      setState((current) => ({ key: requestKey, data: current.key === requestKey ? current.data : null, loading: false, error: error.message || "读取主播对比失败", updatedAt: current.updatedAt }));
    }
  }, [accountName, dateRange.endDate, dateRange.startDate, focusStreamerId, requestKey, selectedIds, selectedRoomId, source]);

  useEffect(() => { loadOverview(); }, [loadOverview]);

  const activeSelectedIds = selectedIds.length ? selectedIds : (state.data?.selectedProfiles || []).map((profile) => profile.streamerId);
  const selectedProfiles = state.data?.selectedProfiles || [];
  const tableRows = (state.data?.history || []).map((item) => ({ ...item, chainLabel: chainLabel(item.chain), sheetCount: item.sourceSheetIds.length }));
  const columns = useMemo(() => [
    { key: "businessDate", label: "日期", width: 104, fixed: true, fixedLocked: true },
    { key: "time", label: "时段", width: 136, fixed: true, fixedLocked: true, format: (_, row) => timeRange(row.startMinute, row.endMinute), sortValue: (row) => `${row.businessDate}:${row.startMinute}` },
    { key: "accountName", label: "账号", width: 112, fixed: true },
    { key: "chainLabel", label: "完整直播链", width: 260, truncate: false },
    { key: "sheetCount", label: "数据单", width: 90, align: "right", format: (value) => `${value || 0} 张` },
    ...metricColumns(source),
  ], [source]);
  const hasData = Boolean(state.data);
  const hasComparableProfiles = Boolean(state.data?.roster?.length);
  const isFirstLoad = state.loading && !state.data;

  const handleFocus = (streamerId) => {
    const nextIds = activeSelectedIds.includes(streamerId) ? activeSelectedIds : [streamerId, ...activeSelectedIds].slice(0, 4);
    updateSearch({ focusStreamerId: streamerId, streamerIds: nextIds.join(",") });
  };
  const toggleComparison = (streamerId) => {
    const nextIds = activeSelectedIds.includes(streamerId)
      ? activeSelectedIds.filter((id) => id !== streamerId)
      : [...activeSelectedIds, streamerId].slice(0, 4);
    const nextFocusId = streamerId === focusStreamerId && !nextIds.includes(streamerId) ? nextIds[0] || "" : focusStreamerId || streamerId;
    updateSearch({ focusStreamerId: nextFocusId, streamerIds: nextIds.join(",") });
  };
  const openHistorySheet = (row) => {
    const sheetId = row.sourceSheetIds?.[0];
    if (!Number.isInteger(sheetId)) return;
    const target = source === "qianchuan" ? "/qianchuan-data" : "/live-data";
    navigate(`${target}?date=${encodeURIComponent(row.businessDate)}&sheetId=${sheetId}`);
  };

  return (
    <div className="mx-auto flex min-h-full max-w-[1680px] flex-col gap-4 pb-8">
      <header className="flex flex-col justify-between gap-3 border-b border-ed-border pb-4 xl:flex-row xl:items-end">
        <div><p className="text-xs font-semibold text-ed-muted">分析模块 · 主播对比</p><div className="mt-1 flex flex-wrap items-center gap-3"><h1 className="text-2xl font-semibold text-ed-ink">主播对比</h1>{returnTo ? <button type="button" onClick={() => navigate(returnTo)} className="inline-flex items-center gap-1 text-xs font-semibold text-ed-ink-soft hover:text-ed-ink"><ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />返回主播管理</button> : null}</div><p className="mt-1 text-sm text-ed-ink-soft">先查看主播档案，再按同一来源和范围比较最多四位主播的经营表现。</p></div>
        <div className="flex items-center gap-2"><span className="text-xs text-ed-muted">{state.updatedAt ? `更新于 ${formatUpdatedAt(state.updatedAt)}` : ""}</span><button type="button" onClick={() => loadOverview({ refresh: true })} disabled={state.loading || !selectedRoomId} className="inline-flex h-9 items-center gap-2 rounded-md border border-ed-border bg-ed-surface px-3 text-sm font-semibold text-ed-ink hover:bg-ed-surface-soft disabled:text-ed-muted"><RefreshCw className={`h-4 w-4 ${state.loading ? "animate-spin" : ""}`} />刷新</button></div>
      </header>

      <section className="space-y-3" aria-label="主播对比范围">
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="数据来源">
          {DATA_SOURCES.map((item) => <button key={item.id} type="button" role="tab" aria-selected={source === item.id} onClick={() => updateSearch({ source: item.id })} className={source === item.id ? "rounded-md bg-ed-primary px-3 py-2 text-sm font-semibold text-ed-background" : "rounded-md border border-ed-border bg-ed-surface px-3 py-2 text-sm font-semibold text-ed-ink-soft hover:bg-ed-surface-soft"}>{item.label}</button>)}
          <span className="text-xs text-ed-muted">{activeSource.note}</span>
        </div>
        <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_220px_220px]"><DateRangeFilter params={rangeParams} onChange={(next) => updateSearch(next)} /><label className="flex flex-col gap-1 rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-sm text-ed-ink-soft"><span className="text-xs font-semibold text-ed-muted">直播间</span><select value={selectedRoomId || ""} onChange={(event) => updateSearch({ roomId: event.target.value })} className="bg-transparent font-semibold text-ed-ink outline-none" disabled={!rooms.length}>{!currentRoom ? <option value="">选择直播间</option> : null}{rooms.map((room) => { const id = roomIdOf(room); return id ? <option key={id} value={id}>{room.name || `直播间 ${id}`}</option> : null; })}</select></label><label className="flex flex-col gap-1 rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-sm text-ed-ink-soft"><span className="text-xs font-semibold text-ed-muted">账号（可选）</span><select value={accountName} onChange={(event) => updateSearch({ accountName: event.target.value })} className="bg-transparent font-semibold text-ed-ink outline-none"><option value="">全部账号</option>{(state.data?.accounts || []).map((name) => <option key={name} value={name}>{name}</option>)}</select></label></div>
      </section>

      {roomsError ? <section role="alert" className="flex items-center justify-between gap-3 border border-ed-danger/40 bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger"><span>直播间读取失败：{roomsError}</span><button type="button" onClick={loadRooms} className="font-semibold underline">重试</button></section> : null}
      {state.error ? <section role="alert" className="flex items-center justify-between gap-3 border border-ed-danger/40 bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger"><span>{state.error}{hasData ? "，保留上次成功数据。" : ""}</span><button type="button" onClick={() => loadOverview({ refresh: hasData })} className="font-semibold underline">重试</button></section> : null}
      {state.data?.identityUnresolvedCount ? <section className="border border-ed-warning/40 bg-ed-warning-soft px-3 py-2 text-sm text-ed-warning">身份未确认 {state.data.identityUnresolvedCount} 场：未参与主播档案与比较，可到直播对比核查完整链证据。</section> : null}

      {isFirstLoad ? <LoadingState /> : hasData && hasComparableProfiles ? <div className="grid gap-4 xl:grid-cols-[248px_minmax(0,1fr)]">
        <aside className="h-fit border border-ed-border bg-ed-surface" aria-label="主播名册">
          <header className="flex items-center justify-between border-b border-ed-border px-3 py-3"><div><h2 className="font-semibold text-ed-ink">主播名册</h2><p className="text-xs text-ed-muted">选择档案，勾选后加入对比</p></div><Users className="h-4 w-4 text-ed-muted" aria-hidden="true" /></header>
          <ul className="max-h-[560px] divide-y divide-ed-border overflow-y-auto">
            {(state.data.roster || []).map((profile) => {
              const selected = activeSelectedIds.includes(profile.streamerId);
              const focused = state.data.focusedProfile?.streamerId === profile.streamerId;
              const selectionDisabled = !selected && activeSelectedIds.length >= 4;
              return <li key={profile.streamerId} className={focused ? "bg-ed-surface-soft" : ""}><div className="flex gap-2 p-3"><button type="button" onClick={() => handleFocus(profile.streamerId)} className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus"><strong className="block truncate text-sm text-ed-ink">{profile.name}</strong><span className="mt-1 block text-xs text-ed-muted">{profile.sessionCount} 场 · {coverageText(profile.coverage) || "暂无来源"}</span></button><button type="button" aria-label={selected ? `移除 ${profile.name} 对比` : `将 ${profile.name} 加入对比`} title={selected ? "移出对比" : "加入对比"} disabled={selectionDisabled} onClick={() => toggleComparison(profile.streamerId)} className={selected ? "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-ed-primary text-ed-background" : "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-ed-border text-ed-ink-soft hover:bg-ed-surface-soft disabled:text-ed-muted"}>{selected ? <X className="h-4 w-4" aria-hidden="true" /> : <Plus className="h-4 w-4" aria-hidden="true" />}</button></div></li>;
            })}
          </ul>
        </aside>
        <div className="min-w-0 space-y-4"><ProfilePanel profile={state.data.focusedProfile} source={source} /><ComparisonMatrix profiles={selectedProfiles} source={source} groupId={groupId} onGroupChange={setGroupId} /><section className="border border-ed-border bg-ed-surface" aria-labelledby="streamer-history-heading"><header className="flex flex-wrap items-center justify-between gap-3 border-b border-ed-border px-3 py-3"><div><h2 id="streamer-history-heading" className="font-semibold text-ed-ink">{state.data.focusedProfile?.name || "主播"} · 历史接班场次</h2><p className="mt-0.5 text-xs text-ed-muted">每行保留完整直播链与数据单来源；点击行进入对应数据单复核。</p></div><span className="rounded-md bg-ed-surface-soft px-2 py-1 text-xs text-ed-muted">{tableRows.length} 场</span></header><DataTable tableId={`streamer-comparison.history.${source}`} columns={columns} rows={tableRows} getRowKey={(row) => row.hostSessionId} onRowActivate={openHistorySheet} emptyText="当前主播在此范围暂无接班场次" maxHeight="620px" /></section></div>
      </div> : <section className="border border-dashed border-ed-border bg-ed-surface px-4 py-12 text-center"><h2 className="font-semibold text-ed-ink">当前范围没有可比较主播</h2><p className="mt-1 text-sm text-ed-muted">先确认直播间、日期和来源；千川来源缺失不会回退到直播数据。</p></section>}
    </div>
  );
}
