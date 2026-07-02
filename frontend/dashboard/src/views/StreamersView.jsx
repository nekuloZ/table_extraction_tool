import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Layout } from "@/components/Layout";
import { api } from "@/api";
import {
  CircleSlash,
  FileText,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { isStreamerInRoom, streamerRoomNames } from "@/lib/streamers";
import {
  STREAMER_STATUS_OPTIONS,
  isAbandonedStreamer,
  streamerStatusLabel,
  streamerStatusTone,
} from "@/lib/streamer-status";

function roomNamesFromRooms(rooms) {
  return rooms.map((room) => room.name).filter(Boolean);
}

function normalizeRoomSelection(streamer, rooms) {
  const allowedRooms = new Set(roomNamesFromRooms(rooms));
  const savedRooms = streamerRoomNames(streamer).filter((name) =>
    allowedRooms.has(name)
  );
  return savedRooms.length ? savedRooms : roomNamesFromRooms(rooms);
}

function compactDate(value) {
  return value || "未填";
}

function streamerSearchText(streamer) {
  return [
    streamer.name,
    streamerStatusLabel(streamer.cooperationStatus),
    streamer.notes,
    ...streamerRoomNames(streamer),
  ]
    .join(" ")
    .toLowerCase();
}

function statusButtonText(option, count) {
  return `${option.label} ${count || 0}`;
}

function streamerRoomsForSave(streamer, rooms) {
  const savedRooms = streamerRoomNames(streamer);
  return savedRooms.length ? savedRooms : normalizeRoomSelection(streamer, rooms);
}

function savedStreamerPayload(streamer, rooms, overrides = {}) {
  const cooperationStatus =
    overrides.cooperationStatus ?? streamer.cooperationStatus ?? "full_time";
  const requestedActive = overrides.isActive;

  return {
    name: overrides.name ?? streamer.name,
    roomNames: overrides.roomNames ?? streamerRoomsForSave(streamer, rooms),
    cooperationStatus,
    startedOn: overrides.startedOn ?? streamer.startedOn ?? "",
    trialStartedOn: overrides.trialStartedOn ?? streamer.trialStartedOn ?? "",
    notes: overrides.notes ?? streamer.notes ?? "",
    isActive:
      cooperationStatus === "trial_abandoned"
        ? false
        : requestedActive ?? streamer.isActive ?? true,
  };
}

export function StreamersView() {
  const [rooms, setRooms] = useState([]);
  const [streamers, setStreamers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [newName, setNewName] = useState("");
  const [newRoomName, setNewRoomName] = useState("");
  const [newStatus, setNewStatus] = useState("trialing");
  const [newStartedOn, setNewStartedOn] = useState("");
  const [newTrialStartedOn, setNewTrialStartedOn] = useState("");
  const [roomFilter, setRoomFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [query, setQuery] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);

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
      setNewRoomName((prev) =>
        nextRooms.some((room) => room.name === prev)
          ? prev
          : nextRooms[0]?.name || ""
      );
      setRoomFilter((prev) =>
        prev && nextRooms.some((room) => room.name === prev) ? prev : ""
      );
      setFeedback(null);
    } catch (err) {
      setFeedback({ message: err.message || "读取失败", mode: "error" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const statusCounts = useMemo(() => {
    const counts = new Map(
      STREAMER_STATUS_OPTIONS.map((option) => [option.value, 0])
    );
    streamers.forEach((streamer) => {
      const key = streamer.cooperationStatus || "full_time";
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    return counts;
  }, [streamers]);

  const activeCount = streamers.filter(
    (streamer) => streamer.isActive && !isAbandonedStreamer(streamer)
  ).length;
  const trialCount = statusCounts.get("trialing") || 0;
  const abandonedCount = statusCounts.get("trial_abandoned") || 0;
  const hasFilters = Boolean(roomFilter || statusFilter || query.trim());

  const sortedStreamers = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return [...streamers]
      .filter((streamer) => !roomFilter || isStreamerInRoom(streamer, roomFilter))
      .filter(
        (streamer) => !statusFilter || streamer.cooperationStatus === statusFilter
      )
      .filter((streamer) => !keyword || streamerSearchText(streamer).includes(keyword))
      .sort(
        (left, right) =>
          Number(right.isActive && !isAbandonedStreamer(right)) -
            Number(left.isActive && !isAbandonedStreamer(left)) ||
          String(left.cooperationStatus || "").localeCompare(
            String(right.cooperationStatus || "")
          ) ||
          left.name.localeCompare(right.name, "zh-CN")
      );
  }, [streamers, roomFilter, statusFilter, query]);

  const clearFilters = () => {
    setRoomFilter("");
    setStatusFilter("");
    setQuery("");
  };

  const handleCreate = async (e) => {
    e.preventDefault();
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
        startedOn: newStartedOn,
        trialStartedOn: newTrialStartedOn,
        isActive: newStatus !== "trial_abandoned",
      });
      setStreamers((prev) => [...prev, result.data]);
      setNewName("");
      setNewStatus("trialing");
      setNewStartedOn("");
      setNewTrialStartedOn("");
      setRoomFilter(newRoomName);
      setStatusFilter("");
      setQuery("");
      setCreateOpen(false);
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
    if (!window.confirm(`删除主播“${streamer.name}”？`)) return;
    try {
      await api.delete(`/api/schedules/streamers/${streamer.id}`);
      setStreamers((prev) => prev.filter((item) => item.id !== streamer.id));
      setFeedback({ message: `已删除主播“${streamer.name}”`, mode: "success" });
    } catch (err) {
      setFeedback({ message: err.message || "删除失败", mode: "error" });
    }
  };

  return (
    <Layout>
      <div className="mx-auto max-w-7xl space-y-4">
        <header className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-ed-muted">
              直播模块 · 人员字典
            </p>
            <h1 className="mt-1 text-2xl font-bold text-ed-ink">主播管理</h1>
            <p className="mt-1 text-sm text-ed-ink-soft">
              维护主播合作状态、可排班直播间和试播记录；排班只显示当前直播间可用主播。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={load}
              disabled={loading}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-ed-border bg-ed-surface px-3 text-sm font-medium text-ed-ink shadow-sm transition hover:bg-ed-surface-soft disabled:cursor-not-allowed disabled:text-ed-muted"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              刷新
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen((open) => !open)}
              aria-expanded={createOpen}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-ed-primary px-3 text-sm font-semibold text-white shadow-sm transition hover:bg-ed-primary/90"
            >
              {createOpen ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              {createOpen ? "收起新增" : "新增主播"}
            </button>
          </div>
        </header>

        <section className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <SummaryTile
            icon={Users}
            label="主播总数"
            value={streamers.length}
            detail={`${activeCount} 位可排班`}
          />
          <SummaryTile
            icon={UserCheck}
            label="启用主播"
            value={activeCount}
            detail="不含试播后放弃"
          />
          <SummaryTile
            icon={Pencil}
            label="试播中"
            value={trialCount}
            detail="需要后续转正或放弃"
          />
          <SummaryTile
            icon={CircleSlash}
            label="试播后放弃"
            value={abandonedCount}
            detail="不会进入排班候选"
          />
        </section>

        {createOpen ? (
          <form
            onSubmit={handleCreate}
            className="rounded-xl border border-ed-border bg-white p-3 shadow-sm md:p-4"
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-ed-ink">新增主播</h2>
                <p className="text-xs text-ed-muted">
                  先记录状态和直播间，后续可在列表里补充备注。
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-md p-2 text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink"
                aria-label="关闭新增表单"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(180px,1fr)_200px_200px_160px_160px_auto] xl:items-end">
              <label className="text-sm">
                <span className="mb-1 block text-xs text-ed-muted">主播姓名</span>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  maxLength={40}
                  autoComplete="off"
                  placeholder="输入主播姓名"
                  required
                  className="h-10 w-full rounded-lg border border-ed-border bg-white px-3 text-sm outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
                />
              </label>
              <label className="text-sm">
                <span className="mb-1 block text-xs text-ed-muted">所属直播间</span>
                <select
                  value={newRoomName}
                  onChange={(e) => setNewRoomName(e.target.value)}
                  required
                  className="h-10 w-full rounded-lg border border-ed-border bg-white px-3 text-sm outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
                >
                  {rooms.map((room) => (
                    <option key={room.slotIndex} value={room.name}>
                      {room.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm">
                <span className="mb-1 block text-xs text-ed-muted">合作状态</span>
                <select
                  value={newStatus}
                  onChange={(e) => setNewStatus(e.target.value)}
                  className="h-10 w-full rounded-lg border border-ed-border bg-white px-3 text-sm outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
                >
                  {STREAMER_STATUS_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm">
                <span className="mb-1 block text-xs text-ed-muted">合作开始</span>
                <input
                  type="date"
                  value={newStartedOn}
                  onChange={(e) => setNewStartedOn(e.target.value)}
                  className="h-10 w-full rounded-lg border border-ed-border bg-white px-3 text-sm outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
                />
              </label>
              <label className="text-sm">
                <span className="mb-1 block text-xs text-ed-muted">试播日期</span>
                <input
                  type="date"
                  value={newTrialStartedOn}
                  onChange={(e) => setNewTrialStartedOn(e.target.value)}
                  className="h-10 w-full rounded-lg border border-ed-border bg-white px-3 text-sm outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
                />
              </label>
              <button
                type="submit"
                disabled={creating}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-ed-primary px-3 text-sm font-semibold text-white transition hover:bg-ed-primary/90 disabled:cursor-not-allowed disabled:bg-ed-muted"
              >
                <Plus className="h-4 w-4" />
                {creating ? "新增中" : "新增主播"}
              </button>
            </div>
          </form>
        ) : null}

        <section className="rounded-xl border border-ed-border bg-ed-surface p-3 shadow-sm md:p-4">
          <div className="grid gap-3 xl:grid-cols-[minmax(260px,360px)_1fr] xl:items-start">
            <label className="relative block">
              <span className="sr-only">搜索主播、直播间或备注</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ed-muted" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索主播、直播间、状态或备注"
                className="h-10 w-full rounded-lg border border-ed-border bg-white pl-9 pr-3 text-sm outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
              />
            </label>
            <div className="space-y-3">
              <FilterGroup label="按直播间查看">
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
              <FilterGroup label="按状态查看">
                <FilterButton
                  active={!statusFilter}
                  onClick={() => setStatusFilter("")}
                  label="全部状态"
                />
                {STREAMER_STATUS_OPTIONS.map((option) => (
                  <FilterButton
                    key={option.value}
                    active={statusFilter === option.value}
                    onClick={() => setStatusFilter(option.value)}
                    label={statusButtonText(option, statusCounts.get(option.value))}
                  />
                ))}
              </FilterGroup>
            </div>
          </div>
        </section>

        {feedback && (
          <div
            className={`rounded-lg border px-3 py-2.5 text-sm md:px-4 md:py-3 ${
              feedback.mode === "error"
                ? "border-red-100 bg-red-50 text-red-700"
                : "border-green-100 bg-green-50 text-green-700"
            }`}
          >
            {feedback.message}
          </div>
        )}

        <section className="space-y-2">
          <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
            <div>
              <h2 className="text-base font-bold text-ed-ink">主播列表</h2>
              <p className="text-xs text-ed-muted">
                显示 {sortedStreamers.length} / {streamers.length} 位；已用于排班的主播不能删除，可停用或调整归属。
              </p>
            </div>
            {hasFilters ? (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex h-9 items-center gap-2 rounded-lg border border-ed-border bg-white px-3 text-sm font-medium text-ed-ink-soft transition hover:text-ed-ink"
              >
                <X className="h-4 w-4" />
                清除筛选
              </button>
            ) : null}
          </div>

          {loading ? (
            <div className="rounded-xl border border-ed-border bg-white p-8 text-center text-sm text-ed-muted">
              正在读取主播…
            </div>
          ) : sortedStreamers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-ed-border bg-white p-8 text-center text-sm">
              <strong className="mb-1 block text-ed-ink">暂无匹配主播</strong>
              <span className="text-ed-muted">
                可以清除筛选，或点击右上角新增主播。
              </span>
            </div>
          ) : (
            <div className="space-y-2">
              {sortedStreamers.map((streamer) => (
                <StreamerRow
                  key={streamer.id}
                  streamer={streamer}
                  rooms={rooms}
                  onUpdate={handleUpdate}
                  onDelete={handleDelete}
                />
              ))}
            </div>
          )}
        </section>
      </div>
    </Layout>
  );
}

function SummaryTile({ icon: Icon, label, value, detail }) {
  return (
    <div className="rounded-xl border border-ed-border bg-white p-3 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs text-ed-muted">{label}</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-ed-ink">
            {value}
          </p>
          <p className="mt-1 text-xs text-ed-ink-soft">{detail}</p>
        </div>
        <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-ed-surface-soft text-ed-primary">
          <Icon className="h-4 w-4" />
        </span>
      </div>
    </div>
  );
}

function FilterGroup({ label, children }) {
  return (
    <div className="flex flex-col gap-2 md:flex-row md:items-center">
      <span className="w-20 shrink-0 text-xs font-medium text-ed-muted">
        {label}
      </span>
      <div className="flex min-w-0 flex-wrap gap-2">{children}</div>
    </div>
  );
}

function FilterButton({ active, label, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`h-8 rounded-full border px-3 text-sm transition ${
        active
          ? "border-ed-ink bg-ed-ink text-white"
          : "border-ed-border bg-white text-ed-ink-soft hover:text-ed-ink"
      }`}
    >
      {label}
    </button>
  );
}

function StreamerRow({ streamer, rooms, onUpdate, onDelete }) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState(streamer.name);
  const [roomNames, setRoomNames] = useState(() =>
    normalizeRoomSelection(streamer, rooms)
  );
  const [cooperationStatus, setCooperationStatus] = useState(
    streamer.cooperationStatus || "full_time"
  );
  const [startedOn, setStartedOn] = useState(streamer.startedOn || "");
  const [trialStartedOn, setTrialStartedOn] = useState(
    streamer.trialStartedOn || ""
  );
  const [notes, setNotes] = useState(streamer.notes || "");

  useEffect(() => {
    setName(streamer.name);
    setRoomNames(normalizeRoomSelection(streamer, rooms));
    setCooperationStatus(streamer.cooperationStatus || "full_time");
    setStartedOn(streamer.startedOn || "");
    setTrialStartedOn(streamer.trialStartedOn || "");
    setNotes(streamer.notes || "");
  }, [streamer, rooms]);

  const savedRooms = streamerRoomNames(streamer);
  const quickRoomNames = streamerRoomsForSave(streamer, rooms);
  const savedStatus = streamer.cooperationStatus || "full_time";
  const effectiveIsActive =
    savedStatus === "trial_abandoned" ? false : streamer.isActive;
  const statusTone = streamerStatusTone(streamer.cooperationStatus);
  const defaultFormIsActive =
    cooperationStatus === "trial_abandoned"
      ? false
      : savedStatus === "trial_abandoned"
        ? true
        : streamer.isActive;

  const payload = (isActive = defaultFormIsActive) => ({
    name,
    roomNames,
    cooperationStatus,
    startedOn,
    trialStartedOn,
    notes,
    isActive: cooperationStatus === "trial_abandoned" ? false : isActive,
  });

  const resetDraft = () => {
    setName(streamer.name);
    setRoomNames(normalizeRoomSelection(streamer, rooms));
    setCooperationStatus(streamer.cooperationStatus || "full_time");
    setStartedOn(streamer.startedOn || "");
    setTrialStartedOn(streamer.trialStartedOn || "");
    setNotes(streamer.notes || "");
  };

  const toggleRoom = (roomName) => {
    setRoomNames((prev) =>
      prev.includes(roomName)
        ? prev.filter((item) => item !== roomName)
        : [...prev, roomName]
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!roomNames.length) return;
    setSaving(true);
    try {
      await onUpdate(streamer.id, payload());
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const handleQuickUpdate = async (overrides) => {
    setSaving(true);
    try {
      await onUpdate(streamer.id, savedStreamerPayload(streamer, rooms, overrides));
    } catch {
      // 父级 handleUpdate 已经展示错误反馈，这里只负责恢复行内状态。
    } finally {
      setSaving(false);
    }
  };

  const handleQuickStatusChange = async (value) => {
    if (value === savedStatus) return;
    await handleQuickUpdate({
      cooperationStatus: value,
      isActive: value !== "trial_abandoned",
    });
  };

  const handleQuickRoomToggle = async (roomName) => {
    const nextRoomNames = quickRoomNames.includes(roomName)
      ? quickRoomNames.filter((item) => item !== roomName)
      : [...quickRoomNames, roomName];

    if (!nextRoomNames.length) return;
    await handleQuickUpdate({ roomNames: nextRoomNames });
  };

  const handleActiveToggle = async (checked) => {
    await handleQuickUpdate({ isActive: checked });
  };

  return (
    <article className="rounded-xl border border-ed-border bg-white shadow-sm transition hover:border-ed-primary/30">
      <div className="grid gap-3 p-3 md:p-4 xl:grid-cols-[minmax(220px,1fr)_minmax(320px,1.3fr)_auto] xl:items-start">
        <div className="min-w-0">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h3 className="truncate text-base font-bold text-ed-ink" title={streamer.name}>
              {streamer.name}
            </h3>
            <span
              className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${statusTone}`}
            >
              {streamerStatusLabel(streamer.cooperationStatus)}
            </span>
            {!streamer.isActive || isAbandonedStreamer(streamer) ? (
              <span className="inline-flex rounded-full bg-ed-surface-soft px-2 py-0.5 text-xs font-medium text-ed-muted">
                已停用
              </span>
            ) : null}
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {(savedRooms.length ? savedRooms : ["未绑定直播间"]).map((roomName) => (
              <span
                key={roomName}
                className="rounded-full border border-ed-border bg-ed-surface px-2 py-0.5 text-xs text-ed-ink-soft"
              >
                {roomName}
              </span>
            ))}
          </div>
          {streamer.notes ? (
            <p className="mt-2 line-clamp-2 text-sm text-ed-ink-soft" title={streamer.notes}>
              {streamer.notes}
            </p>
          ) : null}
        </div>

        <div className="space-y-2">
          <div className="grid gap-2 lg:grid-cols-[minmax(170px,0.75fr)_minmax(220px,1fr)]">
            <label className="rounded-lg bg-ed-surface px-3 py-2 text-sm">
              <span className="mb-1 block text-xs text-ed-muted">合作状态</span>
              <select
                value={savedStatus}
                onChange={(e) => handleQuickStatusChange(e.target.value)}
                disabled={saving}
                aria-label={`${streamer.name} 合作状态`}
                className="h-8 w-full rounded-md border border-ed-border bg-white px-2 text-sm font-medium text-ed-ink outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10 disabled:cursor-not-allowed disabled:text-ed-muted"
              >
                {STREAMER_STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            <div className="rounded-lg bg-ed-surface px-3 py-2">
              <span className="mb-1 block text-xs text-ed-muted">可排班直播间</span>
              <div className="flex flex-wrap gap-1.5">
                {rooms.length ? (
                  rooms.map((room) => {
                    const selected = quickRoomNames.includes(room.name);
                    const lastSelectedRoom =
                      selected && quickRoomNames.length === 1;
                    return (
                      <button
                        key={room.slotIndex}
                        type="button"
                        aria-pressed={selected}
                        disabled={saving || lastSelectedRoom}
                        title={
                          lastSelectedRoom ? "至少保留一个直播间" : room.name
                        }
                        onClick={() => handleQuickRoomToggle(room.name)}
                        className={`h-8 rounded-full border px-2.5 text-xs font-medium transition ${
                          selected
                            ? "border-ed-primary bg-white text-ed-primary shadow-sm"
                            : "border-ed-border bg-ed-surface-soft text-ed-ink-soft hover:text-ed-ink"
                        } disabled:cursor-not-allowed disabled:opacity-60`}
                      >
                        {room.name}
                      </button>
                    );
                  })
                ) : (
                  <span className="text-sm text-ed-muted">暂无直播间</span>
                )}
              </div>
            </div>
          </div>

          <dl className="grid gap-2 text-sm sm:grid-cols-3">
            <MetaItem label="合作开始" value={compactDate(streamer.startedOn)} />
            <MetaItem label="试播日期" value={compactDate(streamer.trialStartedOn)} />
            <MetaItem label="可排班" value={effectiveIsActive ? "是" : "否"} />
          </dl>
        </div>

        <div className="flex flex-wrap items-center gap-2 xl:justify-end">
          <Link
            to={`/streamers/${encodeURIComponent(streamer.name)}`}
            className="inline-flex h-9 items-center gap-1 rounded-lg px-3 text-sm font-medium text-ed-ink-soft transition hover:bg-ed-surface-soft hover:text-ed-ink"
          >
            <FileText className="h-4 w-4" />
            详情
          </Link>
          <button
            type="button"
            onClick={() => {
              resetDraft();
              setEditing((value) => !value);
            }}
            className="inline-flex h-9 items-center gap-1 rounded-lg px-3 text-sm font-medium text-ed-primary transition hover:bg-ed-primary/10"
          >
            {editing ? <X className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
            {editing ? "收起" : "更多字段"}
          </button>
          <label className="inline-flex h-9 items-center gap-2 rounded-lg px-2 text-sm text-ed-ink-soft">
            <input
              type="checkbox"
              checked={effectiveIsActive}
              onChange={(e) => handleActiveToggle(e.target.checked)}
              disabled={saving || isAbandonedStreamer(streamer)}
              className="h-4 w-4 rounded border-ed-border text-ed-primary focus:ring-ed-primary"
            />
            启用
          </label>
          <button
            type="button"
            onClick={() => onDelete(streamer)}
            className="inline-flex h-9 items-center gap-1 rounded-lg px-3 text-sm font-medium text-ed-danger transition hover:bg-red-50"
          >
            <Trash2 className="h-4 w-4" />
            删除
          </button>
        </div>
      </div>

      {editing ? (
        <form onSubmit={handleSubmit} className="border-t border-ed-border p-3 md:p-4">
          <div className="grid gap-3 lg:grid-cols-[220px_minmax(220px,1fr)_minmax(320px,1.1fr)_auto] lg:items-start">
            <label className="text-sm">
              <span className="mb-1 block text-xs text-ed-muted">主播姓名</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={40}
                required
                className="h-10 w-full rounded-lg border border-ed-border bg-white px-3 text-sm outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
              />
            </label>

            <div>
              <span className="mb-1 block text-xs text-ed-muted">可排班直播间</span>
              <div className="flex flex-wrap gap-2">
                {rooms.map((room) => {
                  const selected = roomNames.includes(room.name);
                  return (
                    <button
                      key={room.slotIndex}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleRoom(room.name)}
                      className={`h-9 rounded-full border px-3 text-sm transition ${
                        selected
                          ? "border-ed-primary bg-ed-primary text-white"
                          : "border-ed-border bg-ed-surface text-ed-ink-soft hover:text-ed-ink"
                      }`}
                    >
                      {room.name}
                    </button>
                  );
                })}
              </div>
              {!roomNames.length && (
                <p className="mt-1 text-xs text-red-600">至少选择一个直播间。</p>
              )}
            </div>

            <div className="grid gap-2 sm:grid-cols-3">
              <label className="text-sm">
                <span className="mb-1 block text-xs text-ed-muted">合作状态</span>
                <select
                  value={cooperationStatus}
                  onChange={(e) => setCooperationStatus(e.target.value)}
                  className="h-10 w-full rounded-lg border border-ed-border bg-white px-3 text-sm outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
                >
                  {STREAMER_STATUS_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm">
                <span className="mb-1 block text-xs text-ed-muted">合作开始</span>
                <input
                  type="date"
                  value={startedOn}
                  onChange={(e) => setStartedOn(e.target.value)}
                  className="h-10 w-full rounded-lg border border-ed-border bg-white px-3 text-sm outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
                />
              </label>
              <label className="text-sm">
                <span className="mb-1 block text-xs text-ed-muted">试播日期</span>
                <input
                  type="date"
                  value={trialStartedOn}
                  onChange={(e) => setTrialStartedOn(e.target.value)}
                  className="h-10 w-full rounded-lg border border-ed-border bg-white px-3 text-sm outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
                />
              </label>
              <label className="text-sm sm:col-span-3">
                <span className="mb-1 block text-xs text-ed-muted">人员备注</span>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={200}
                  placeholder="可记录来源、试播结论或跟进事项"
                  className="h-10 w-full rounded-lg border border-ed-border bg-white px-3 text-sm outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
                />
              </label>
            </div>

            <div className="flex flex-wrap gap-2 lg:justify-end">
              <button
                type="button"
                onClick={() => {
                  resetDraft();
                  setEditing(false);
                }}
                className="inline-flex h-10 items-center gap-1 rounded-lg border border-ed-border bg-white px-3 text-sm font-medium text-ed-ink-soft transition hover:text-ed-ink"
              >
                <X className="h-4 w-4" />
                取消
              </button>
              <button
                type="submit"
                disabled={!roomNames.length || saving}
                className="inline-flex h-10 items-center gap-1 rounded-lg bg-ed-primary px-3 text-sm font-semibold text-white transition hover:bg-ed-primary/90 disabled:cursor-not-allowed disabled:bg-ed-muted"
              >
                <Save className="h-4 w-4" />
                {saving ? "保存中" : "保存"}
              </button>
            </div>
          </div>
        </form>
      ) : null}
    </article>
  );
}

function MetaItem({ label, value }) {
  return (
    <div className="rounded-lg bg-ed-surface px-3 py-2">
      <dt className="text-xs text-ed-muted">{label}</dt>
      <dd className="mt-1 truncate font-medium text-ed-ink" title={value}>
        {value}
      </dd>
    </div>
  );
}
