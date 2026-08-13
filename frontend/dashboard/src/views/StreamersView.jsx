import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Layout } from "@/components/Layout";
import { PendingMessageBubble } from "@/components/PendingMessageBubble";
import { api } from "@/api";
import { streamerRecovery } from "@/lib/api-recovery";
import { Plus, RefreshCw, Search, X } from "lucide-react";
import { STREAMER_STATUS_OPTIONS } from "@/lib/streamer-status";
import {
  buildStreamerRosterStats,
  filterAndSortStreamers,
  hasStreamerRosterFilters,
  streamerId,
  streamerStage,
} from "@/streamers/lib/roster";
import {
  FilterButton,
  FilterGroup,
  FilterSelect,
} from "@/streamers/components/StreamerControls";
import {
  StreamerSelectionList,
} from "@/streamers/components/StreamerRosterList";
import { StreamerEditDrawer } from "@/streamers/components/StreamerEditDrawer";

function identityIssueSummary(issue, streamers) {
  const candidates = (issue.candidateStreamerIds || [])
    .map((id) => streamers.find((streamer) => Number(streamer.id) === Number(id)))
    .filter(Boolean)
    .map((streamer) => streamer.name);
  return candidates.length
    ? `候选：${candidates.join("、")}`
    : "没有可自动确认的候选档案";
}

export function StreamersView() {
  const location = useLocation();
  const navigate = useNavigate();
  const restoredContext = new URLSearchParams(location.search);
  const [rooms, setRooms] = useState([]);
  const [streamers, setStreamers] = useState([]);
  const [identityIssues, setIdentityIssues] = useState([]);
  const [identityIssuesOpen, setIdentityIssuesOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [dataMayBeStale, setDataMayBeStale] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const rosterHeadingRef = useRef(null);
  const [roomFilter, setRoomFilter] = useState(
    () => restoredContext.get("room") || ""
  );
  const [rosterFilter, setRosterFilter] = useState(
    () => restoredContext.get("scope") || "hired"
  );
  const [stageFilter, setStageFilter] = useState(
    () => restoredContext.get("stage") || ""
  );
  const [query, setQuery] = useState(() => restoredContext.get("query") || "");
  const [editingStreamerId, setEditingStreamerId] = useState(
    () => restoredContext.get("selected") || null
  );
  const [isWideScreen, setIsWideScreen] = useState(
    () => typeof window !== "undefined" && window.innerWidth >= 1280
  );
  const [draftIsDirty, setDraftIsDirty] = useState(false);
  const [pendingNavigation, setPendingNavigation] = useState(null);
  const [navigationPromptOpen, setNavigationPromptOpen] = useState(false);
  const [saveRequest, setSaveRequest] = useState(0);
  const [discardRequest, setDiscardRequest] = useState(0);
  const restoredScrollY = Number(restoredContext.get("scrollY")) || 0;

  const load = async ({ preserveFeedback = false } = {}) => {
    setLoading(true);
    try {
      const [roomsResult, streamersResult, identityIssuesResult] = await Promise.all([
        api.get("/api/schedules/rooms"),
        api.get("/api/schedules/streamers"),
        api.get("/api/schedules/streamers/identity-issues").catch((error) => ({
          data: [],
          error,
        })),
      ]);
      const nextRooms = roomsResult.data || [];
      setRooms(nextRooms);
      setStreamers(streamersResult.data || []);
      setIdentityIssues(identityIssuesResult.data || []);
      setHasLoaded(true);
      setDataMayBeStale(false);
      setRoomFilter((prev) =>
        prev && nextRooms.some((room) => room.name === prev) ? prev : ""
      );
      if (identityIssuesResult.error) {
        setFeedback(streamerRecovery(identityIssuesResult.error));
      } else if (!preserveFeedback) {
        setFeedback(null);
      }
      return { ok: true };
    } catch (err) {
      setFeedback(streamerRecovery(err));
      setDataMayBeStale(hasLoaded);
      return { ok: false };
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!hasLoaded || !restoredScrollY || typeof window === "undefined") return;
    const frame = window.requestAnimationFrame(() => window.scrollTo(0, restoredScrollY));
    return () => window.cancelAnimationFrame(frame);
  }, [hasLoaded, restoredScrollY]);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const syncWideScreen = () => setIsWideScreen(window.innerWidth >= 1280);
    syncWideScreen();
    window.addEventListener("resize", syncWideScreen);
    return () => window.removeEventListener("resize", syncWideScreen);
  }, []);

  const { hiredCount, attentionCount, archivedCount } = useMemo(
    () => buildStreamerRosterStats(streamers),
    [streamers]
  );
  const rosterFilterOptions = useMemo(
    () => [
      { value: "hired", label: `录用池 ${hiredCount}` },
      { value: "attention", label: `需处理 ${attentionCount}` },
      { value: "archived", label: `归档 ${archivedCount}` },
      { value: "all", label: `全部 ${streamers.length}` },
    ],
    [archivedCount, attentionCount, hiredCount, streamers.length]
  );
  const stageFilterOptions = useMemo(() => {
    const counts = new Map();
    streamers.forEach((streamer) => {
      const stage = streamerStage(streamer);
      counts.set(stage, (counts.get(stage) || 0) + 1);
    });
    return [
      { value: "", label: `全部阶段 ${streamers.length}` },
      ...STREAMER_STATUS_OPTIONS.map((option) => ({
        ...option,
        label: `${option.label} ${counts.get(option.value) || 0}`,
      })),
    ];
  }, [streamers]);
  const hasFilters = hasStreamerRosterFilters({
    roomFilter,
    query,
    rosterFilter,
    stageFilter,
  });

  const sortedStreamers = useMemo(() => {
    return filterAndSortStreamers(streamers, {
      roomFilter,
      rosterFilter,
      stageFilter,
      query,
    });
  }, [streamers, roomFilter, rosterFilter, stageFilter, query]);

  useEffect(() => {
    setEditingStreamerId((currentId) => {
      if (currentId === "new") return currentId;
      const currentVisible = sortedStreamers.some(
        (streamer) => streamerId(streamer) === String(currentId || "")
      );
      return currentVisible
        ? currentId
        : sortedStreamers[0]
          ? streamerId(sortedStreamers[0])
          : null;
    });
  }, [sortedStreamers]);

  const editingStreamer = useMemo(
    () =>
      streamers.find(
        (streamer) => streamerId(streamer) === String(editingStreamerId || "")
      ) || null,
    [streamers, editingStreamerId]
  );

  const isCreatingStreamer = editingStreamerId === "new";

  const detailHref = (streamer) => {
    const context = new URLSearchParams();
    if (roomFilter) context.set("room", roomFilter);
    if (rosterFilter) context.set("scope", rosterFilter);
    if (stageFilter) context.set("stage", stageFilter);
    if (query) context.set("query", query);
    context.set("selected", streamerId(streamer));
    if (typeof window !== "undefined" && window.scrollY > 0) {
      context.set("scrollY", String(Math.round(window.scrollY)));
    }
    const returnTo = `/streamers?${context.toString()}`;
    return `/streamers/${encodeURIComponent(streamer.name)}?returnTo=${encodeURIComponent(returnTo)}`;
  };

  const guardDraftNavigation = (next) => {
    if (!draftIsDirty) {
      next();
      return;
    }
    setPendingNavigation(() => next);
    setNavigationPromptOpen(true);
  };

  const completePendingNavigation = () => {
    const next = pendingNavigation;
    setDraftIsDirty(false);
    setNavigationPromptOpen(false);
    setPendingNavigation(null);
    next?.();
    return Boolean(next);
  };

  const discardAndContinue = () => {
    setDiscardRequest((current) => current + 1);
    completePendingNavigation();
  };

  const saveAndContinue = () => {
    setNavigationPromptOpen(false);
    setSaveRequest((current) => current + 1);
  };

  const applyClearFilters = () => {
    setRoomFilter("");
    setRosterFilter("hired");
    setStageFilter("");
    setQuery("");
  };

  const clearFilters = () => guardDraftNavigation(applyClearFilters);

  const handleCreate = async (payload) => {
    if (!payload?.name?.trim() || !payload?.roomIds?.length) return null;
    try {
      const result = await api.post("/api/schedules/streamers", {
        ...payload,
        name: payload.name.trim(),
      });
      setStreamers((prev) => [...prev, result.data]);
      setEditingStreamerId(streamerId(result.data));
      setRoomFilter("");
      setRosterFilter("hired");
      setStageFilter("");
      setQuery("");
      setFeedback({ message: `已新增主播“${result.data.name}”`, mode: "success" });
      return result.data;
    } catch (err) {
      const recovery = streamerRecovery(err);
      if (recovery.code !== "STREAMER_ROOM_IN_USE") {
        setFeedback(recovery);
      }
      throw err;
    }
  };

  const handleResolveRoomInUse = (affectedEntries) => {
    const firstEntry = Array.isArray(affectedEntries)
      ? affectedEntries[0]
      : null;
    if (!firstEntry?.roomId || !firstEntry?.scheduleDate || !firstEntry?.id) return;
    const context = new URLSearchParams({
      roomId: String(firstEntry.roomId),
      date: String(firstEntry.scheduleDate),
      entryId: String(firstEntry.id),
    });
    navigate(`/schedule?${context.toString()}`);
  };

  const handleUpdate = async (id, patch) => {
    try {
      const result = await api.put(`/api/schedules/streamers/${id}`, patch);
      setStreamers((prev) =>
        prev.map((item) => (item.id === id ? result.data : item))
      );
      setFeedback({
        message: `已更新主播“${result.data.name}”`,
        mode: "success",
      });
      return result.data;
    } catch (err) {
      setFeedback(streamerRecovery(err));
      throw err;
    }
  };

  const handleDelete = async (streamer) => {
    if (!window.confirm(`删除主播“${streamer.name}”？`)) return false;
    try {
      await api.delete(`/api/schedules/streamers/${streamer.id}`, {
        expectedRevision: streamer.revision,
      });
      setStreamers((prev) => prev.filter((item) => item.id !== streamer.id));
      setFeedback({ message: `已删除主播“${streamer.name}”`, mode: "success" });
      return { removed: true };
    } catch (err) {
      const recovery = streamerRecovery(err);
      setFeedback(recovery);
      return {
        removed: false,
        archiveSuggested: recovery.code === "STREAMER_IN_USE",
      };
    }
  };

  const handleArchive = async (streamer) => {
    try {
      const result = await api.post(`/api/schedules/streamers/${streamer.id}/archive`, {
        expectedRevision: streamer.revision,
      });
      const affectedEntries = Array.isArray(result.data?.affectedEntries)
        ? result.data.affectedEntries
        : [];
      setStreamers((prev) =>
        prev.map((item) => (item.id === streamer.id ? result.data.streamer : item))
      );
      setFeedback({
        mode: "success",
        message: affectedEntries.length
          ? `已归档“${streamer.name}”；${affectedEntries.length} 条未来排班已标记为“主播已归档”，等待恢复或重新排班。`
          : `已归档“${streamer.name}”，不会再进入新排班候选。`,
      });
      return true;
    } catch (err) {
      setFeedback(streamerRecovery(err));
      return false;
    }
  };

  const handleArchivePreview = async (streamer) => {
    try {
      const result = await api.get(
        `/api/schedules/streamers/${streamer.id}/archive-preview`
      );
      return result.data;
    } catch (err) {
      const recovery = streamerRecovery(err);
      setFeedback(recovery);
      throw new Error(recovery.message);
    }
  };

  const handleRestore = async (streamer) => {
    try {
      const result = await api.post(`/api/schedules/streamers/${streamer.id}/restore`, {
        expectedRevision: streamer.revision,
      });
      setStreamers((prev) =>
        prev.map((item) => (item.id === streamer.id ? result.data.streamer : item))
      );
      setFeedback({
        mode: "success",
        message: `已恢复“${streamer.name}”到录用池；历史排班保持不变。`,
      });
      return true;
    } catch (err) {
      setFeedback(streamerRecovery(err));
      return false;
    }
  };

  const handleRecoveryRefresh = async () => {
    const result = await load({ preserveFeedback: true });
    if (result.ok) {
      setFeedback({
        message: "已刷新主播列表；当前编辑草稿已保留，请核对后再次保存。",
        mode: "success",
      });
    }
    return result.ok;
  };

  const pendingMessages = feedback && hasLoaded
    ? [{
        id: "streamer-feedback",
        title: "主播管理",
        message: feedback.message,
        mode: feedback.mode,
        actionLabel: feedback.action === "refresh" ? "刷新并保留草稿" : null,
        onAction: feedback.action === "refresh" ? handleRecoveryRefresh : null,
        pending: loading,
        onDismiss: () => setFeedback(null),
      }]
    : [];

  return (
    <Layout>
    <div className="mx-auto max-w-screen-2xl space-y-4 xl:h-[calc(100dvh-2.5rem)] xl:space-y-0 xl:overflow-hidden xl:rounded-[0.75rem] xl:border xl:border-ed-border xl:bg-ed-surface">
        <header className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between xl:hidden">
          <div>
            <p className="text-xs font-semibold text-ed-muted">
              直播模块 · 人员字典
            </p>
            <h1 className="mt-1 text-2xl font-bold text-ed-ink">主播管理</h1>
            <p className="mt-1 text-sm text-ed-ink-soft">
              维护主播录用状态、合作阶段、可排班直播间和试播记录；归档主播不会进入排班候选。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => guardDraftNavigation(() => load())}
              disabled={loading}
              title={draftIsDirty ? "先保存或放弃当前草稿后刷新" : "刷新主播列表"}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-ed-border bg-ed-surface px-3 text-sm font-medium text-ed-ink shadow-sm transition hover:bg-ed-surface-soft disabled:cursor-not-allowed disabled:text-ed-muted"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              刷新
            </button>
            <button
              type="button"
              onClick={() => guardDraftNavigation(() => setEditingStreamerId("new"))}
              aria-expanded={isCreatingStreamer}
              disabled={!hasLoaded || dataMayBeStale}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-ed-primary px-3 text-sm font-semibold text-ed-surface shadow-sm transition hover:opacity-90"
            >
              <Plus className="h-4 w-4" />
              新增主播
            </button>
          </div>
        </header>

        <div className="grid gap-4 xl:h-full xl:grid-cols-[12rem_minmax(0,1fr)_21rem] xl:gap-0">
          <aside className="space-y-4 xl:h-full xl:space-y-0 xl:overflow-y-auto xl:border-r xl:border-ed-border xl:p-4">
          <section className="rounded-lg border border-ed-border bg-ed-surface p-3 shadow-sm md:p-4 xl:rounded-none xl:border-0 xl:bg-transparent xl:p-0 xl:shadow-none">
          <div className="space-y-4">
            <label className="relative block xl:hidden">
              <span className="sr-only">搜索主播、直播间、录用状态或备注</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ed-muted" />
              <input
                type="search"
                value={query}
                  onChange={(event) =>
                    guardDraftNavigation(() => setQuery(event.target.value))
                  }
                placeholder="搜索主播、直播间、状态或备注"
                className="h-10 w-full rounded-lg border border-ed-border bg-ed-surface pl-9 pr-3 text-sm text-ed-ink outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
              />
            </label>
            <div className="space-y-3">
              <FilterGroup label="管理视角" verticalAtWide>
                {rosterFilterOptions.map((option) => (
                  <FilterButton
                    key={option.value}
                    active={rosterFilter === option.value}
                        onClick={() =>
                          guardDraftNavigation(() => setRosterFilter(option.value))
                        }
                    label={option.label}
                  />
                ))}
              </FilterGroup>
              <FilterGroup label="合作阶段" verticalAtWide>
                <FilterSelect
                  value={stageFilter}
                      onChange={(value) =>
                        guardDraftNavigation(() => setStageFilter(value))
                      }
                  options={stageFilterOptions}
                  ariaLabel="按合作阶段筛选"
                />
              </FilterGroup>
              <FilterGroup label="直播间" verticalAtWide>
                <FilterButton
                  active={!roomFilter}
                      onClick={() => guardDraftNavigation(() => setRoomFilter(""))}
                  label="全部"
                />
                {rooms.map((room) => (
                  <FilterButton
                    key={room.slotIndex}
                    active={roomFilter === room.name}
                        onClick={() =>
                          guardDraftNavigation(() => setRoomFilter(room.name))
                        }
                    label={room.name}
                  />
                ))}
              </FilterGroup>
            </div>
          </div>
        </section>

        {identityIssues.length > 0 ? (
          <section aria-label="主播身份待确认" className="rounded-lg border border-ed-border bg-ed-surface p-3 text-sm md:p-4">
            <button
              type="button"
              aria-expanded={identityIssuesOpen}
              onClick={() => setIdentityIssuesOpen((open) => !open)}
              className="flex w-full items-start justify-between gap-3 text-left"
            >
              <span>
                <strong className="block text-ed-ink">身份检查 · {identityIssues.length} 条待人工确认</strong>
                <span className="mt-1 block text-xs text-ed-muted">只读展示历史快照与候选档案；系统不会自动合并或改写排班。</span>
              </span>
              <span className="shrink-0 text-sm text-ed-primary">{identityIssuesOpen ? "收起" : "展开检查"}</span>
            </button>
            {identityIssuesOpen && (
              <ul className="mt-3 divide-y divide-ed-border border-t border-ed-border text-xs">
                {identityIssues.map((issue) => (
                  <li key={issue.id} className="py-2 text-ed-ink-soft">
                    {issue.scheduleDate || "历史排班"} · {issue.roomName || "未命名直播间"} · {issue.hostNameSnapshot || "未命名主播"} · {identityIssueSummary(issue, streamers)}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}
          </aside>

        <section className="space-y-2 xl:flex xl:min-h-0 xl:flex-col xl:space-y-0">
          <div className="xl:border-b xl:border-ed-border xl:p-4">
          <div className="hidden xl:flex items-center gap-2">
            <label className="relative min-w-0 flex-1">
              <span className="sr-only">搜索主播、直播间、录用状态或备注</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ed-muted" />
              <input
                type="search"
                value={query}
                onChange={(event) =>
                  guardDraftNavigation(() => setQuery(event.target.value))
                }
                placeholder="搜索主播、直播间或备注"
                className="h-10 w-full rounded-lg border border-ed-border bg-ed-surface pl-9 pr-3 text-sm text-ed-ink outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
              />
            </label>
            <button
              type="button"
              onClick={() => guardDraftNavigation(() => load())}
              disabled={loading}
              title={draftIsDirty ? "先保存或放弃当前草稿后刷新" : "刷新主播列表"}
              aria-label="刷新主播列表"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-ed-border bg-ed-surface text-ed-ink shadow-sm transition hover:bg-ed-surface-soft disabled:cursor-not-allowed disabled:text-ed-muted"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={() => guardDraftNavigation(() => setEditingStreamerId("new"))}
              aria-label="新增主播"
              aria-expanded={isCreatingStreamer}
              disabled={!hasLoaded || dataMayBeStale}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-ed-primary text-ed-surface shadow-sm transition hover:opacity-90 disabled:cursor-not-allowed disabled:bg-ed-muted"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-3 hidden xl:flex flex-wrap gap-2">
            {stageFilterOptions.map((option) => (
              <FilterButton
                key={option.value}
                active={stageFilter === option.value}
                onClick={() =>
                  guardDraftNavigation(() => setStageFilter(option.value))
                }
                label={option.label}
              />
            ))}
          </div>
          <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between xl:mt-3">
            <div>
              <h2
                ref={rosterHeadingRef}
                tabIndex={-1}
                className="text-base font-bold text-ed-ink"
              >
                {rosterFilterOptions.find((option) => option.value === rosterFilter)?.label || "主播花名册"}
              </h2>
              <p className="text-xs text-ed-muted">
                显示 {sortedStreamers.length} / {streamers.length} 位
              </p>
            </div>
              <div className="flex flex-wrap gap-2">
                {hasFilters ? (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="inline-flex h-9 items-center gap-2 rounded-lg border border-ed-border bg-ed-surface px-3 text-sm font-medium text-ed-ink-soft transition hover:bg-ed-surface-soft hover:text-ed-ink"
                >
                  <X className="h-4 w-4" />
                    清除筛选
                  </button>
                ) : null}
              </div>
          </div>
          </div>

          <div className="xl:min-h-0 xl:flex-1 xl:overflow-y-auto">
          {loading && !hasLoaded ? (
            <div className="rounded-lg border border-ed-border bg-ed-surface p-8 text-center text-sm text-ed-muted">
              正在读取主播…
            </div>
          ) : !hasLoaded && feedback?.mode === "error" ? (
            <div
              role="alert"
              className="rounded-lg border border-ed-danger/35 bg-ed-danger-soft p-8 text-center text-sm"
            >
              <strong className="mb-1 block text-ed-danger">主播列表读取失败</strong>
              <span className="block text-ed-ink-soft">
                请重试，读取成功前不会把数据源异常显示成空花名册。
              </span>
              <button
                type="button"
                onClick={() => load()}
                className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg border border-ed-danger/35 bg-ed-surface px-3 font-medium text-ed-danger transition hover:bg-ed-surface-soft"
              >
                <RefreshCw className="h-4 w-4" />
                重新读取
              </button>
            </div>
          ) : streamers.length === 0 ? (
            <div className="rounded-lg border border-dashed border-ed-border bg-ed-surface p-8 text-center text-sm">
              <strong className="mb-1 block text-ed-ink">还没有主播档案</strong>
              <span className="block text-ed-muted">
                新建第一位主播后，即可维护合作阶段和可排班直播间。
              </span>
              <button
                type="button"
                  disabled={dataMayBeStale}
                  onClick={() =>
                    guardDraftNavigation(() => setEditingStreamerId("new"))
                    }
                className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg bg-ed-primary px-3 font-semibold text-ed-surface shadow-sm transition hover:opacity-90"
              >
                <Plus className="h-4 w-4" />
                新建主播
              </button>
            </div>
          ) : sortedStreamers.length === 0 ? (
            <div className="rounded-lg border border-dashed border-ed-border bg-ed-surface p-8 text-center text-sm">
              <strong className="mb-1 block text-ed-ink">暂无匹配主播</strong>
              <span className="block text-ed-muted">
                可以清除筛选，或点击右上角新增主播。
              </span>
              <button
                type="button"
                onClick={clearFilters}
                className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg border border-ed-border bg-ed-surface px-3 font-medium text-ed-ink-soft transition hover:bg-ed-surface-soft hover:text-ed-ink"
              >
                <X className="h-4 w-4" />
                清除筛选
              </button>
            </div>
              ) : (
                <StreamerSelectionList
                  streamers={sortedStreamers}
                  rooms={rooms}
                  selectedId={editingStreamerId}
                  workbench
                  onSelect={(streamer) =>
                    guardDraftNavigation(() => setEditingStreamerId(streamerId(streamer)))
                  }
                />
              )}
          </div>
            </section>
            <section className="hidden xl:min-h-0 xl:border-l xl:border-ed-border xl:block">
              {editingStreamer || isCreatingStreamer ? (
                <StreamerEditDrawer
                  streamer={editingStreamer}
                  rooms={rooms}
                  onClose={() => setEditingStreamerId(null)}
                  isNew={isCreatingStreamer}
                  onCreate={handleCreate}
                  onUpdate={handleUpdate}
                  onDelete={handleDelete}
                  onArchive={handleArchive}
                  onArchivePreview={handleArchivePreview}
                  onRestore={handleRestore}
                  onResolveRoomInUse={handleResolveRoomInUse}
                  onRefresh={handleRecoveryRefresh}
                  fallbackFocusRef={rosterHeadingRef}
                  embedded
                  detailHref={editingStreamer ? detailHref(editingStreamer) : ""}
                  onDirtyChange={setDraftIsDirty}
                  saveRequest={saveRequest}
                  discardRequest={discardRequest}
                  onSaveComplete={completePendingNavigation}
                  writesBlocked={dataMayBeStale}
                />
              ) : (
                <div className="flex h-full items-start p-6 text-sm text-ed-muted">
                  从人员清单选择一位主播，或新建一份完整档案。
                </div>
              )}
            </section>
            </div>
      </div>
          {!isWideScreen && (editingStreamer || isCreatingStreamer) ? (
        <StreamerEditDrawer
          streamer={editingStreamer}
          rooms={rooms}
          onClose={() => setEditingStreamerId(null)}
          isNew={isCreatingStreamer}
          onCreate={handleCreate}
          onUpdate={handleUpdate}
          onDelete={handleDelete}
          onArchive={handleArchive}
          onArchivePreview={handleArchivePreview}
          onRestore={handleRestore}
          onResolveRoomInUse={handleResolveRoomInUse}
              onRefresh={handleRecoveryRefresh}
              fallbackFocusRef={rosterHeadingRef}
              detailHref={editingStreamer ? detailHref(editingStreamer) : ""}
              onDirtyChange={setDraftIsDirty}
              saveRequest={saveRequest}
              discardRequest={discardRequest}
              onSaveComplete={completePendingNavigation}
              writesBlocked={dataMayBeStale}
            />
          ) : null}
          {navigationPromptOpen ? (
            <div className="fixed inset-0 z-[60] flex items-end bg-ed-ink/30 p-4 sm:items-center sm:justify-center">
              <section
                role="alertdialog"
                aria-modal="true"
                aria-label="未保存主播修改"
                className="w-full max-w-md rounded-lg border border-ed-border bg-ed-surface p-4 shadow-xl"
              >
                <h2 className="text-base font-semibold text-ed-ink">保留未保存修改？</h2>
                <p className="mt-2 text-sm text-ed-ink-soft">
                  切换主播或范围前，请保存当前配置，或明确放弃本次修改。
                </p>
                <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <button
                    type="button"
                    onClick={() => setNavigationPromptOpen(false)}
                    className="h-10 rounded-lg border border-ed-border bg-ed-surface px-3 text-sm font-medium text-ed-ink-soft hover:bg-ed-surface-soft"
                  >
                    继续编辑
                  </button>
                  <button
                    type="button"
                    onClick={discardAndContinue}
                    className="h-10 rounded-lg border border-ed-danger/35 bg-ed-surface px-3 text-sm font-medium text-ed-danger hover:bg-ed-danger-soft"
                  >
                    放弃修改
                  </button>
                  <button
                    type="button"
                    onClick={saveAndContinue}
                    className="h-10 rounded-lg bg-ed-primary px-3 text-sm font-semibold text-ed-surface hover:opacity-90"
                  >
                    保存并继续
                  </button>
                </div>
              </section>
            </div>
          ) : null}
      <PendingMessageBubble messages={pendingMessages} />
    </Layout>
  );
}
