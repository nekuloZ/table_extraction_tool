import { useEffect, useMemo, useRef, useState } from "react";
import { Layout } from "@/components/Layout";
import { api } from "@/api";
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
  ViewModeToggle,
} from "@/streamers/components/StreamerControls";
import { StreamerCreateForm } from "@/streamers/components/StreamerCreateForm";
import {
  StreamerRosterCard,
  StreamersTable,
} from "@/streamers/components/StreamerRosterList";
import { StreamerEditDrawer } from "@/streamers/components/StreamerEditDrawer";
import {
  getBrowserStorage,
  getStreamerViewport,
  readStreamerViewPreference,
  saveStreamerViewPreference,
} from "@/streamers/lib/viewPreference";

function currentStreamerViewport() {
  return getStreamerViewport(
    typeof window === "undefined" ? 1024 : window.innerWidth
  );
}

function focusOnNextFrame(ref) {
  if (typeof window === "undefined") return;
  window.requestAnimationFrame(() => ref.current?.focus());
}

export function StreamersView() {
  const [rooms, setRooms] = useState([]);
  const [streamers, setStreamers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const rosterHeadingRef = useRef(null);
  const createButtonRef = useRef(null);
  const viewportRef = useRef(currentStreamerViewport());
  const [newName, setNewName] = useState("");
  const [newRoomName, setNewRoomName] = useState("");
  const [newStatus, setNewStatus] = useState("trialing");
  const [roomFilter, setRoomFilter] = useState("");
  const [rosterFilter, setRosterFilter] = useState("hired");
  const [stageFilter, setStageFilter] = useState("");
  const [query, setQuery] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [viewMode, setViewMode] = useState(() =>
    readStreamerViewPreference(
      getBrowserStorage(typeof window === "undefined" ? undefined : window),
      currentStreamerViewport()
    )
  );
  const [editingStreamerId, setEditingStreamerId] = useState(null);

  const load = async () => {
    setLoading(true);
    try {
      const [roomsResult, streamersResult] = await Promise.all([
        api.get("/api/schedules/rooms"),
        api.get("/api/schedules/streamers"),
      ]);
      const nextRooms = roomsResult.data || [];
      setRooms(nextRooms);
      setStreamers(streamersResult.data || []);
      setHasLoaded(true);
      setNewRoomName((prev) =>
        nextRooms.some((room) => room.name === prev)
          ? prev
          : nextRooms[0]?.name || ""
      );
      setRoomFilter((prev) =>
        prev && nextRooms.some((room) => room.name === prev) ? prev : ""
      );
      setFeedback({ message: "已刷新主播列表", mode: "success" });
    } catch (err) {
      setFeedback({ message: err.message || "读取失败", mode: "error" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const handleResize = () => {
      const nextViewport = getStreamerViewport(window.innerWidth);
      if (nextViewport === viewportRef.current) return;
      viewportRef.current = nextViewport;
      setViewMode(
        readStreamerViewPreference(getBrowserStorage(window), nextViewport)
      );
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    const validIds = new Set(streamers.map((streamer) => streamerId(streamer)));
    setEditingStreamerId((prev) => (prev && !validIds.has(prev) ? null : prev));
  }, [streamers]);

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

  const editingStreamer = useMemo(
    () =>
      streamers.find(
        (streamer) => streamerId(streamer) === String(editingStreamerId || "")
      ) || null,
    [streamers, editingStreamerId]
  );

  const handleViewModeChange = (nextViewMode) => {
    setViewMode(nextViewMode);
    saveStreamerViewPreference(
      getBrowserStorage(typeof window === "undefined" ? undefined : window),
      viewportRef.current,
      nextViewMode
    );
  };

  const closeCreateForm = () => {
    setCreateOpen(false);
    focusOnNextFrame(createButtonRef);
  };

  const clearFilters = () => {
    setRoomFilter("");
    setRosterFilter("hired");
    setStageFilter("");
    setQuery("");
  };

  const handleCreate = async (event) => {
    event.preventDefault();
    if (!newName.trim()) return;
    if (!newRoomName) {
      setFeedback({ message: "请先选择主播所属直播间", mode: "error" });
      return;
    }
    setCreating(true);
    try {
      const result = await api.post("/api/schedules/streamers", {
        name: newName.trim(),
        roomNames: [newRoomName],
        cooperationStatus: newStatus,
        isActive: true,
      });
      setStreamers((prev) => [...prev, result.data]);
      setNewName("");
      setNewStatus("trialing");
      setRoomFilter(newRoomName);
      setRosterFilter("hired");
      setStageFilter("");
      setQuery("");
      setCreateOpen(false);
      focusOnNextFrame(rosterHeadingRef);
      setFeedback({ message: `已新增主播“${result.data.name}”`, mode: "success" });
    } catch (err) {
      setFeedback({ message: err.message || "新增失败", mode: "error" });
    } finally {
      setCreating(false);
    }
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
      setFeedback({ message: err.message || "更新失败", mode: "error" });
      throw err;
    }
  };

  const handleDelete = async (streamer) => {
    if (!window.confirm(`删除主播“${streamer.name}”？`)) return false;
    try {
      await api.delete(`/api/schedules/streamers/${streamer.id}`);
      setStreamers((prev) => prev.filter((item) => item.id !== streamer.id));
      setFeedback({ message: `已删除主播“${streamer.name}”`, mode: "success" });
      return true;
    } catch (err) {
      setFeedback({ message: err.message || "删除失败", mode: "error" });
      return false;
    }
  };

  return (
    <Layout>
      <div className="mx-auto max-w-7xl space-y-4">
        <header className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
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
              onClick={load}
              disabled={loading || Boolean(editingStreamer)}
              title={editingStreamer ? "请先关闭编辑抽屉" : "刷新主播列表"}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-ed-border bg-ed-surface px-3 text-sm font-medium text-ed-ink shadow-sm transition hover:bg-ed-surface-soft disabled:cursor-not-allowed disabled:text-ed-muted"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              刷新
            </button>
            <button
              ref={createButtonRef}
              type="button"
              onClick={() => setCreateOpen((open) => !open)}
              aria-expanded={createOpen}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-ed-primary px-3 text-sm font-semibold text-ed-surface shadow-sm transition hover:opacity-90"
            >
              {createOpen ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              {createOpen ? "收起新增" : "新增主播"}
            </button>
          </div>
        </header>


        {createOpen ? (
          <StreamerCreateForm
            rooms={rooms}
            name={newName}
            roomName={newRoomName}
            status={newStatus}
            creating={creating}
            onNameChange={setNewName}
            onRoomNameChange={setNewRoomName}
            onStatusChange={setNewStatus}
            onSubmit={handleCreate}
            onClose={closeCreateForm}
          />
        ) : null}

        <section className="rounded-lg border border-ed-border bg-ed-surface p-3 shadow-sm md:p-4">
          <div className="grid gap-3 2xl:grid-cols-[minmax(260px,340px)_1fr_auto] 2xl:items-start">
            <label className="relative block">
              <span className="sr-only">搜索主播、直播间、录用状态或备注</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ed-muted" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索主播、直播间、状态或备注"
                className="h-10 w-full rounded-lg border border-ed-border bg-ed-surface pl-9 pr-3 text-sm text-ed-ink outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
              />
            </label>
            <div className="space-y-3">
              <FilterGroup label="管理视角">
                {rosterFilterOptions.map((option) => (
                  <FilterButton
                    key={option.value}
                    active={rosterFilter === option.value}
                    onClick={() => setRosterFilter(option.value)}
                    label={option.label}
                  />
                ))}
              </FilterGroup>
              <FilterGroup label="合作阶段">
                <FilterSelect
                  value={stageFilter}
                  onChange={setStageFilter}
                  options={stageFilterOptions}
                  ariaLabel="按合作阶段筛选"
                />
              </FilterGroup>
              <FilterGroup label="直播间">
                <FilterButton
                  active={!roomFilter}
                  onClick={() => setRoomFilter("")}
                  label="全部"
                />
                {rooms.map((room) => (
                  <FilterButton
                    key={room.slotIndex}
                    active={roomFilter === room.name}
                    onClick={() => setRoomFilter(room.name)}
                    label={room.name}
                  />
                ))}
              </FilterGroup>
            </div>
            <ViewModeToggle viewMode={viewMode} onChange={handleViewModeChange} />
          </div>
        </section>

        {feedback && (
          <div
            role={feedback.mode === "error" ? "alert" : "status"}
            className={`rounded-lg border px-3 py-2.5 text-sm md:px-4 md:py-3 ${
              feedback.mode === "error"
                ? "border-ed-danger/35 bg-ed-danger-soft text-ed-danger"
                : "border-ed-success/35 bg-ed-success-soft text-ed-success"
            }`}
          >
            {feedback.message}
          </div>
        )}

        <section className="space-y-2">
          <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
            <div>
              <h2
                ref={rosterHeadingRef}
                tabIndex={-1}
                className="text-base font-bold text-ed-ink"
              >
                主播花名册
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
                onClick={load}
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
                onClick={() => setCreateOpen(true)}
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
          ) : viewMode === "table" ? (
            <StreamersTable
              streamers={sortedStreamers}
              rooms={rooms}
              onEdit={(streamer) => setEditingStreamerId(streamerId(streamer))}
            />
          ) : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {sortedStreamers.map((streamer) => (
                <StreamerRosterCard
                  key={streamer.id}
                  streamer={streamer}
                  rooms={rooms}
                  onEdit={(nextStreamer) =>
                    setEditingStreamerId(streamerId(nextStreamer))
                  }
                />
              ))}
            </div>
          )}
        </section>
      </div>
      {editingStreamer ? (
        <StreamerEditDrawer
          streamer={editingStreamer}
          rooms={rooms}
          onClose={() => setEditingStreamerId(null)}
          onUpdate={handleUpdate}
          onDelete={handleDelete}
          fallbackFocusRef={rosterHeadingRef}
        />
      ) : null}
    </Layout>
  );
}
