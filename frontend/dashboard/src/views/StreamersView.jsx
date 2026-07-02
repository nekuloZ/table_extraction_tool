import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Layout } from "@/components/Layout";
import { api } from "@/api";
import {
  AlertTriangle,
  CircleSlash,
  FileText,
  LayoutGrid,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  Table2,
  Trash2,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { isStreamerInRoom, streamerRoomNames } from "@/lib/streamers";
import {
  STREAMER_STATUS_OPTIONS,
  isAbandonedStreamer,
  normalizeStreamerStatus,
  streamerStatusLabel,
  streamerStatusTone,
} from "@/lib/streamer-status";

const ROSTER_FILTER_OPTIONS = [
  { value: "hired", label: "录用池" },
  { value: "attention", label: "需处理" },
  { value: "archived", label: "归档" },
  { value: "all", label: "全部" },
];

const STAGE_FILTER_OPTIONS = [
  { value: "", label: "全部阶段" },
  ...STREAMER_STATUS_OPTIONS,
];

function isHiredStreamer(streamer) {
  return Boolean(streamer?.isActive && !isAbandonedStreamer(streamer));
}

function isArchivedStreamer(streamer) {
  return !isHiredStreamer(streamer);
}

function rosterStateLabel(streamer) {
  return isHiredStreamer(streamer) ? "已录用" : "已归档";
}

function streamerStage(streamer) {
  return normalizeStreamerStatus(streamer?.cooperationStatus);
}

function attentionReasons(streamer) {
  const reasons = [];
  const stage = streamerStage(streamer);
  const hired = isHiredStreamer(streamer);

  if (hired && stage === "trialing") {
    reasons.push("试播待处理");
  }
  if (!streamerRoomNames(streamer).length) {
    reasons.push("默认全直播间");
  }
  if (hired && stage === "trialing" && !streamer.trialStartedOn) {
    reasons.push("缺试播日期");
  }
  if (hired && stage !== "trialing" && !streamer.startedOn) {
    reasons.push("缺合作开始");
  }

  return reasons;
}

function roomSummary(streamer, rooms) {
  const names = streamerRoomNames(streamer);
  if (!names.length) return "全部直播间";
  if (rooms.length && names.length === rooms.length) return `全部 ${names.length} 个`;
  if (names.length === 1) return names[0];
  return `${names[0]} +${names.length - 1}`;
}

function selectedStatusSummary(streamers) {
  const counts = new Map();
  streamers.forEach((streamer) => {
    const value = normalizeStreamerStatus(streamer.cooperationStatus);
    counts.set(value, (counts.get(value) || 0) + 1);
  });

  return STREAMER_STATUS_OPTIONS.map((option) => {
    const count = counts.get(option.value) || 0;
    return count ? `${option.label} ${count}` : "";
  })
    .filter(Boolean)
    .join("、");
}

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
    rosterStateLabel(streamer),
    streamer.notes,
    ...streamerRoomNames(streamer),
  ]
    .join(" ")
    .toLowerCase();
}

function streamerId(streamer) {
  return String(streamer.id);
}

function streamerRoomsForSave(streamer, rooms) {
  const savedRooms = streamerRoomNames(streamer);
  return savedRooms.length ? savedRooms : normalizeRoomSelection(streamer, rooms);
}

function savedStreamerPayload(streamer, rooms, overrides = {}) {
  const cooperationStatus =
    normalizeStreamerStatus(
      overrides.cooperationStatus ?? streamer.cooperationStatus ?? "full_time"
    );
  const requestedActive = overrides.isActive;
  const defaultActive = isAbandonedStreamer(streamer)
    ? false
    : streamer.isActive ?? true;

  return {
    name: overrides.name ?? streamer.name,
    roomNames: overrides.roomNames ?? streamerRoomsForSave(streamer, rooms),
    cooperationStatus,
    startedOn: overrides.startedOn ?? streamer.startedOn ?? "",
    trialStartedOn: overrides.trialStartedOn ?? streamer.trialStartedOn ?? "",
    notes: overrides.notes ?? streamer.notes ?? "",
    isActive: requestedActive ?? defaultActive,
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
  const [rosterFilter, setRosterFilter] = useState("hired");
  const [stageFilter, setStageFilter] = useState("");
  const [query, setQuery] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [viewMode, setViewMode] = useState("gallery");
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkStatus, setBulkStatus] = useState("");
  const [bulkRoomName, setBulkRoomName] = useState("");
  const [bulkSaving, setBulkSaving] = useState(false);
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
      setNewRoomName((prev) =>
        nextRooms.some((room) => room.name === prev)
          ? prev
          : nextRooms[0]?.name || ""
      );
      setBulkRoomName((prev) =>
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

  useEffect(() => {
    const validIds = new Set(streamers.map((streamer) => streamerId(streamer)));
    setSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
    setEditingStreamerId((prev) => (prev && !validIds.has(prev) ? null : prev));
  }, [streamers]);

  const hiredCount = streamers.filter(isHiredStreamer).length;
  const attentionCount = streamers.filter(
    (streamer) => attentionReasons(streamer).length > 0
  ).length;
  const trialCount = streamers.filter(
    (streamer) =>
      isHiredStreamer(streamer) && streamerStage(streamer) === "trialing"
  ).length;
  const formalCount = streamers.filter(
    (streamer) =>
      isHiredStreamer(streamer) &&
      ["full_time", "part_time"].includes(streamerStage(streamer))
  ).length;
  const archivedCount = streamers.filter(isArchivedStreamer).length;
  const hasFilters = Boolean(
    roomFilter || query.trim() || rosterFilter !== "hired" || stageFilter
  );

  const sortedStreamers = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return [...streamers]
      .filter((streamer) => !roomFilter || isStreamerInRoom(streamer, roomFilter))
      .filter((streamer) => {
        if (rosterFilter === "all") return true;
        if (rosterFilter === "attention") {
          return attentionReasons(streamer).length > 0;
        }
        return rosterFilter === "hired"
          ? isHiredStreamer(streamer)
          : isArchivedStreamer(streamer);
      })
      .filter((streamer) => !stageFilter || streamerStage(streamer) === stageFilter)
      .filter((streamer) => !keyword || streamerSearchText(streamer).includes(keyword))
      .sort(
        (left, right) =>
          Number(isHiredStreamer(right)) - Number(isHiredStreamer(left)) ||
          String(left.cooperationStatus || "").localeCompare(
            String(right.cooperationStatus || "")
          ) ||
          left.name.localeCompare(right.name, "zh-CN")
      );
  }, [streamers, roomFilter, rosterFilter, stageFilter, query]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const visibleIds = useMemo(
    () => sortedStreamers.map((streamer) => streamerId(streamer)),
    [sortedStreamers]
  );
  const selectedStreamers = useMemo(
    () => streamers.filter((streamer) => selectedSet.has(streamerId(streamer))),
    [streamers, selectedSet]
  );
  const editingStreamer = useMemo(
    () =>
      streamers.find(
        (streamer) => streamerId(streamer) === String(editingStreamerId || "")
      ) || null,
    [streamers, editingStreamerId]
  );
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedSet.has(id));

  const clearFilters = () => {
    setRoomFilter("");
    setRosterFilter("hired");
    setStageFilter("");
    setQuery("");
  };

  const clearSelection = () => {
    setSelectedIds([]);
  };

  const toggleSelection = (id) => {
    const key = String(id);
    setSelectedIds((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  };

  const toggleVisibleSelection = () => {
    if (allVisibleSelected) {
      const visibleSet = new Set(visibleIds);
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
      return;
    }
    setSelectedIds((prev) => [...new Set([...prev, ...visibleIds])]);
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
        isActive: true,
      });
      setStreamers((prev) => [...prev, result.data]);
      setNewName("");
      setNewStatus("trialing");
      setNewStartedOn("");
      setNewTrialStartedOn("");
      setRoomFilter(newRoomName);
      setRosterFilter("hired");
      setStageFilter("");
      setQuery("");
      setCreateOpen(false);
      setViewMode("gallery");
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

  const handleBulkPatch = async (makeOverrides, label) => {
    const targets = selectedStreamers
      .map((streamer) => ({
        streamer,
        overrides: makeOverrides(streamer),
      }))
      .filter((target) => target.overrides);

    if (!targets.length) {
      setFeedback({ message: "当前选择没有可应用的变更", mode: "error" });
      return;
    }

    setBulkSaving(true);
    try {
      const updated = [];
      for (const target of targets) {
        const patch = savedStreamerPayload(target.streamer, rooms, target.overrides);
        const result = await api.put(
          `/api/schedules/streamers/${target.streamer.id}`,
          patch
        );
        updated.push(result.data);
      }
      const updatedById = new Map(
        updated.map((streamer) => [streamerId(streamer), streamer])
      );
      setStreamers((prev) =>
        prev.map((streamer) => updatedById.get(streamerId(streamer)) || streamer)
      );
      setFeedback({
        message: `${label}：已处理 ${updated.length} 位主播`,
        mode: "success",
      });
    } catch (err) {
      setFeedback({ message: err.message || "批量操作失败", mode: "error" });
    } finally {
      setBulkSaving(false);
    }
  };

  const handleBulkStatus = () => {
    if (!bulkStatus) {
      setFeedback({ message: "请先选择批量合作阶段", mode: "error" });
      return;
    }
    handleBulkPatch(
      () => ({
        cooperationStatus: bulkStatus,
      }),
      `批量改为${streamerStatusLabel(bulkStatus)}`
    );
  };

  const handleBulkActive = (isActive) => {
    handleBulkPatch(
      () => ({
        isActive,
      }),
      isActive ? "批量录用" : "批量归档"
    );
  };

  const handleBulkRoom = (mode) => {
    if (!bulkRoomName) {
      setFeedback({ message: "请先选择直播间", mode: "error" });
      return;
    }
    handleBulkPatch((streamer) => {
      const currentRooms = streamerRoomsForSave(streamer, rooms);
      if (mode === "add") {
        if (currentRooms.includes(bulkRoomName)) return null;
        return { roomNames: [...currentRooms, bulkRoomName] };
      }
      if (!currentRooms.includes(bulkRoomName)) return null;
      const nextRooms = currentRooms.filter((roomName) => roomName !== bulkRoomName);
      if (!nextRooms.length) return null;
      return { roomNames: nextRooms };
    }, mode === "add" ? `批量加入${bulkRoomName}` : `批量移出${bulkRoomName}`);
  };

  const handleDelete = async (streamer) => {
    if (!window.confirm(`删除主播“${streamer.name}”？`)) return false;
    try {
      await api.delete(`/api/schedules/streamers/${streamer.id}`);
      setStreamers((prev) => prev.filter((item) => item.id !== streamer.id));
      setSelectedIds((prev) => prev.filter((id) => id !== streamerId(streamer)));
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
            <p className="text-xs font-semibold uppercase tracking-wide text-ed-muted">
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
            icon={UserCheck}
            label="录用池"
            value={hiredCount}
            detail={`${streamers.length} 位总档案`}
          />
          <SummaryTile
            icon={AlertTriangle}
            label="需处理"
            value={attentionCount}
            detail={`${trialCount} 位试播中`}
          />
          <SummaryTile
            icon={Users}
            label="全职/兼职"
            value={formalCount}
            detail="可排班的正式主播"
          />
          <SummaryTile
            icon={CircleSlash}
            label="归档"
            value={archivedCount}
            detail="不进入排班候选"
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
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(180px,1fr)_200px_minmax(360px,1.1fr)_160px_160px_auto] xl:items-end">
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
              <CooperationStatusSelect
                value={newStatus}
                onChange={setNewStatus}
                label="合作阶段"
              />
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
          <div className="grid gap-3 2xl:grid-cols-[minmax(260px,340px)_1fr_auto] 2xl:items-start">
            <label className="relative block">
              <span className="sr-only">搜索主播、直播间、录用状态或备注</span>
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
              <FilterGroup label="管理视角">
                {ROSTER_FILTER_OPTIONS.map((option) => (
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
                  options={STAGE_FILTER_OPTIONS}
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
            <ViewModeToggle viewMode={viewMode} onChange={setViewMode} />
          </div>
        </section>

        <BatchActionBar
          selectedCount={selectedStreamers.length}
          selectedStreamers={selectedStreamers}
          rooms={rooms}
          bulkStatus={bulkStatus}
          bulkRoomName={bulkRoomName}
          bulkSaving={bulkSaving}
          onBulkStatusChange={setBulkStatus}
          onBulkRoomChange={setBulkRoomName}
          onApplyStatus={handleBulkStatus}
          onSetActive={handleBulkActive}
          onApplyRoom={handleBulkRoom}
          onClear={clearSelection}
        />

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
              <h2 className="text-base font-bold text-ed-ink">主播花名册</h2>
              <p className="text-xs text-ed-muted">
                显示 {sortedStreamers.length} / {streamers.length} 位；已选 {selectedStreamers.length} 位。
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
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
              {sortedStreamers.length ? (
                <button
                  type="button"
                  onClick={toggleVisibleSelection}
                  className="inline-flex h-9 items-center rounded-lg border border-ed-border bg-white px-3 text-sm font-medium text-ed-ink-soft transition hover:text-ed-ink"
                >
                  {allVisibleSelected ? "取消当前选择" : "选择当前结果"}
                </button>
              ) : null}
            </div>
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
          ) : viewMode === "table" ? (
            <StreamersTable
              streamers={sortedStreamers}
              rooms={rooms}
              selectedSet={selectedSet}
              onToggleSelect={toggleSelection}
              onEdit={(streamer) => setEditingStreamerId(streamerId(streamer))}
            />
          ) : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {sortedStreamers.map((streamer) => (
                <StreamerRosterCard
                  key={streamer.id}
                  streamer={streamer}
                  rooms={rooms}
                  selected={selectedSet.has(streamerId(streamer))}
                  onToggleSelect={toggleSelection}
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
        />
      ) : null}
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

function FilterSelect({ value, onChange, options, ariaLabel }) {
  return (
    <select
      value={value}
      onChange={(event) => onChange(event.target.value)}
      aria-label={ariaLabel}
      className="h-8 min-w-36 rounded-full border border-ed-border bg-white px-3 text-sm text-ed-ink-soft outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

function ViewModeToggle({ viewMode, onChange }) {
  return (
    <div className="flex w-full items-center gap-1 rounded-lg border border-ed-border bg-white p-1 2xl:w-auto">
      <ViewModeButton
        active={viewMode === "gallery"}
        icon={LayoutGrid}
        label="花名册"
        onClick={() => onChange("gallery")}
      />
      <ViewModeButton
        active={viewMode === "table"}
        icon={Table2}
        label="表格"
        onClick={() => onChange("table")}
      />
    </div>
  );
}

function ViewModeButton({ active, icon: Icon, label, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md px-3 text-sm font-medium transition 2xl:flex-none ${
        active
          ? "bg-ed-ink text-white shadow-sm"
          : "text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink"
      }`}
    >
      <Icon className="h-4 w-4" />
      {label}
    </button>
  );
}

function BatchActionBar({
  selectedCount,
  selectedStreamers,
  rooms,
  bulkStatus,
  bulkRoomName,
  bulkSaving,
  onBulkStatusChange,
  onBulkRoomChange,
  onApplyStatus,
  onSetActive,
  onApplyRoom,
  onClear,
}) {
  if (!selectedCount) return null;

  const currentSummary = selectedStatusSummary(selectedStreamers) || "暂无阶段";

  return (
    <section className="sticky top-3 z-20 rounded-xl border border-ed-primary/30 bg-white p-3 shadow-sm">
      <div className="flex flex-col gap-3">
        <div>
          <p className="text-sm font-semibold text-ed-ink">
            已选 {selectedCount} 位主播
          </p>
          <p className="text-xs text-ed-muted">
            当前阶段：{currentSummary}。批量调整只改选中的主播。
          </p>
        </div>
        <div className="grid gap-3 xl:grid-cols-[minmax(280px,1fr)_auto_minmax(320px,auto)_auto] xl:items-end">
          <div className="rounded-lg border border-ed-border bg-ed-surface p-2">
            <div className="grid gap-2 sm:grid-cols-[minmax(180px,1fr)_auto] sm:items-end">
              <CooperationStatusSelect
                value={bulkStatus}
                onChange={onBulkStatusChange}
                label="批量合作阶段"
                emptyLabel="选择阶段"
              />
              <button
                type="button"
                onClick={onApplyStatus}
                disabled={bulkSaving || !bulkStatus}
                className="h-10 rounded-lg bg-ed-primary px-3 text-sm font-semibold text-white transition hover:bg-ed-primary/90 disabled:cursor-not-allowed disabled:bg-ed-muted"
              >
                应用阶段
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-ed-border bg-ed-surface p-2">
            <span className="mb-1 block text-xs text-ed-muted">录用状态</span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => onSetActive(true)}
                disabled={bulkSaving}
                className="h-8 rounded-full border border-ed-border bg-white px-3 text-sm font-medium text-ed-ink-soft transition hover:border-ed-primary/50 hover:text-ed-ink disabled:cursor-not-allowed disabled:text-ed-muted"
              >
                录用
              </button>
              <button
                type="button"
                onClick={() => onSetActive(false)}
                disabled={bulkSaving}
                className="h-8 rounded-full border border-red-100 bg-red-50 px-3 text-sm font-medium text-red-700 transition hover:border-red-200 disabled:cursor-not-allowed disabled:opacity-60"
              >
                归档
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-ed-border bg-ed-surface p-2">
            <div className="grid gap-2 sm:grid-cols-[minmax(160px,1fr)_auto_auto] sm:items-end">
              <label className="text-sm">
                <span className="mb-1 block text-xs text-ed-muted">直播间归属</span>
                <select
                  value={bulkRoomName}
                  onChange={(e) => onBulkRoomChange(e.target.value)}
                  aria-label="批量直播间"
                  className="h-10 w-full rounded-lg border border-ed-border bg-white px-2 text-sm outline-none focus:border-ed-primary"
                >
                  {rooms.map((room) => (
                    <option key={room.slotIndex} value={room.name}>
                      {room.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                onClick={() => onApplyRoom("add")}
                disabled={bulkSaving || !bulkRoomName}
                className="h-10 rounded-lg border border-ed-border bg-white px-3 text-sm font-medium text-ed-ink-soft transition hover:text-ed-ink disabled:cursor-not-allowed disabled:text-ed-muted"
              >
                加入
              </button>
              <button
                type="button"
                onClick={() => onApplyRoom("remove")}
                disabled={bulkSaving || !bulkRoomName}
                className="h-10 rounded-lg border border-ed-border bg-white px-3 text-sm font-medium text-ed-ink-soft transition hover:text-ed-ink disabled:cursor-not-allowed disabled:text-ed-muted"
              >
                移出
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onClear}
            disabled={bulkSaving}
            className="h-10 rounded-lg px-3 text-sm font-medium text-ed-muted transition hover:bg-ed-surface-soft hover:text-ed-ink disabled:cursor-not-allowed"
          >
            清空选择
          </button>
        </div>
      </div>
    </section>
  );
}

function useStreamerDraft(streamer, rooms) {
  const [name, setName] = useState(streamer.name);
  const [roomNames, setRoomNames] = useState(() =>
    normalizeRoomSelection(streamer, rooms)
  );
  const [cooperationStatus, setCooperationStatus] = useState(
    normalizeStreamerStatus(streamer.cooperationStatus)
  );
  const [startedOn, setStartedOn] = useState(streamer.startedOn || "");
  const [trialStartedOn, setTrialStartedOn] = useState(
    streamer.trialStartedOn || ""
  );
  const [notes, setNotes] = useState(streamer.notes || "");
  const [isActive, setIsActive] = useState(() => isHiredStreamer(streamer));

  useEffect(() => {
    setName(streamer.name);
    setRoomNames(normalizeRoomSelection(streamer, rooms));
    setCooperationStatus(normalizeStreamerStatus(streamer.cooperationStatus));
    setStartedOn(streamer.startedOn || "");
    setTrialStartedOn(streamer.trialStartedOn || "");
    setNotes(streamer.notes || "");
    setIsActive(isHiredStreamer(streamer));
  }, [streamer, rooms]);

  const payload = () => ({
    name,
    roomNames,
    cooperationStatus,
    startedOn,
    trialStartedOn,
    notes,
    isActive,
  });

  const resetDraft = () => {
    setName(streamer.name);
    setRoomNames(normalizeRoomSelection(streamer, rooms));
    setCooperationStatus(normalizeStreamerStatus(streamer.cooperationStatus));
    setStartedOn(streamer.startedOn || "");
    setTrialStartedOn(streamer.trialStartedOn || "");
    setNotes(streamer.notes || "");
    setIsActive(isHiredStreamer(streamer));
  };

  const toggleRoom = (roomName) => {
    setRoomNames((prev) =>
      prev.includes(roomName)
        ? prev.filter((item) => item !== roomName)
        : [...prev, roomName]
    );
  };

  return {
    name,
    setName,
    roomNames,
    cooperationStatus,
    setCooperationStatus,
    startedOn,
    setStartedOn,
    trialStartedOn,
    setTrialStartedOn,
    notes,
    setNotes,
    isActive,
    setIsActive,
    payload,
    resetDraft,
    toggleRoom,
  };
}

function StreamerRosterCard({
  streamer,
  rooms,
  selected,
  onToggleSelect,
  onEdit,
}) {
  const reasons = attentionReasons(streamer);

  return (
    <article
      className={`rounded-xl border bg-white p-3 shadow-sm transition hover:border-ed-primary/30 ${
        selected ? "border-ed-primary ring-2 ring-ed-primary/10" : "border-ed-border"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <label className="flex min-w-0 items-start gap-2">
          <input
            type="checkbox"
            checked={selected}
            onChange={() => onToggleSelect(streamer.id)}
            className="mt-1 h-4 w-4 rounded border-ed-border text-ed-primary focus:ring-ed-primary"
            aria-label={`选择${streamer.name}`}
          />
          <span className="min-w-0">
            <span className="flex min-w-0 flex-wrap items-center gap-1.5">
              <strong className="truncate text-base text-ed-ink" title={streamer.name}>
                {streamer.name}
              </strong>
              <StatusBadge streamer={streamer} />
            </span>
            {streamer.notes ? (
              <span className="mt-1 line-clamp-2 block text-xs text-ed-ink-soft" title={streamer.notes}>
                {streamer.notes}
              </span>
            ) : null}
          </span>
        </label>
      </div>

      <div className="mt-3 grid gap-2 text-sm">
        <div className="rounded-lg bg-ed-surface px-2.5 py-2">
          <div className="text-[11px] leading-4 text-ed-muted">可排班直播间</div>
          <div className="mt-0.5 truncate font-medium text-ed-ink" title={streamerRoomNames(streamer).join("、") || "全部直播间"}>
            {roomSummary(streamer, rooms)}
          </div>
        </div>
        <dl className="grid grid-cols-3 gap-1.5">
          <MetaItem label="合作开始" value={compactDate(streamer.startedOn)} />
          <MetaItem label="试播日期" value={compactDate(streamer.trialStartedOn)} />
          <MetaItem label="录用状态" value={rosterStateLabel(streamer)} />
        </dl>
        <AttentionBadges reasons={reasons} />
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-ed-border pt-2">
        <div className="flex flex-wrap gap-1">
          <Link
            to={`/streamers/${encodeURIComponent(streamer.name)}`}
            className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-sm font-medium text-ed-ink-soft transition hover:bg-ed-surface-soft hover:text-ed-ink"
          >
            <FileText className="h-4 w-4" />
            详情
          </Link>
          <button
            type="button"
            onClick={() => onEdit(streamer)}
            className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-sm font-medium text-ed-primary transition hover:bg-ed-primary/10"
          >
            <Pencil className="h-4 w-4" />
            编辑
          </button>
        </div>
      </div>
    </article>
  );
}

function StreamersTable({
  streamers,
  rooms,
  selectedSet,
  onToggleSelect,
  onEdit,
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-ed-border bg-white shadow-sm">
      <div className="overflow-x-auto">
        <table className="min-w-[980px] w-full text-left text-sm">
          <thead className="bg-ed-surface-soft text-xs text-ed-muted">
            <tr>
              <th className="w-10 px-3 py-2 font-medium">选</th>
              <th className="px-3 py-2 font-medium">主播</th>
              <th className="w-32 px-3 py-2 font-medium">合作阶段</th>
              <th className="w-44 px-3 py-2 font-medium">可排班直播间</th>
              <th className="w-28 px-3 py-2 font-medium">合作开始</th>
              <th className="w-28 px-3 py-2 font-medium">试播日期</th>
              <th className="w-36 whitespace-nowrap px-3 py-2 font-medium">
                录用状态
              </th>
              <th className="w-40 px-3 py-2 font-medium">需处理</th>
              <th className="w-24 px-3 py-2 font-medium">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ed-border">
            {streamers.map((streamer) => (
              <StreamerTableRow
                key={streamer.id}
                streamer={streamer}
                rooms={rooms}
                selected={selectedSet.has(streamerId(streamer))}
                onToggleSelect={onToggleSelect}
                onEdit={onEdit}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function StreamerTableRow({
  streamer,
  rooms,
  selected,
  onToggleSelect,
  onEdit,
}) {
  const savedStatus = normalizeStreamerStatus(streamer.cooperationStatus);
  const reasons = attentionReasons(streamer);

  return (
    <tr className={selected ? "bg-ed-primary/5" : "bg-white hover:bg-ed-surface"}>
      <td className="px-3 py-2 align-top">
        <input
          type="checkbox"
          checked={selected}
          onChange={() => onToggleSelect(streamer.id)}
          className="h-4 w-4 rounded border-ed-border text-ed-primary focus:ring-ed-primary"
          aria-label={`选择${streamer.name}`}
        />
      </td>
      <td className="px-3 py-2 align-top">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <strong className="text-ed-ink" title={streamer.name}>
            {streamer.name}
          </strong>
          {isArchivedStreamer(streamer) ? (
            <span className="rounded-full bg-ed-surface-soft px-2 py-0.5 text-xs font-medium text-ed-muted">
              已归档
            </span>
          ) : null}
        </div>
        {streamer.notes ? (
          <div className="mt-1 max-w-[18rem] truncate text-xs text-ed-muted" title={streamer.notes}>
            {streamer.notes}
          </div>
        ) : null}
      </td>
      <td className="px-3 py-2 align-top">
        <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${streamerStatusTone(savedStatus)}`}>
          {streamerStatusLabel(savedStatus)}
        </span>
      </td>
      <td className="px-3 py-2 align-top font-medium text-ed-ink" title={streamerRoomNames(streamer).join("、") || "全部直播间"}>
        {roomSummary(streamer, rooms)}
      </td>
      <td className="whitespace-nowrap px-3 py-2 align-top font-medium text-ed-ink">
        {compactDate(streamer.startedOn)}
      </td>
      <td className="whitespace-nowrap px-3 py-2 align-top font-medium text-ed-ink">
        {compactDate(streamer.trialStartedOn)}
      </td>
      <td className="whitespace-nowrap px-3 py-2 align-top">
        <RosterStatePill streamer={streamer} />
      </td>
      <td className="px-3 py-2 align-top">
        <AttentionBadges reasons={reasons} compact />
      </td>
      <td className="px-3 py-2 align-top">
        <div className="flex flex-nowrap gap-1.5 whitespace-nowrap">
          <Link
            to={`/streamers/${encodeURIComponent(streamer.name)}`}
            title="查看详情"
            aria-label={`查看${streamer.name}详情`}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ed-ink-soft transition hover:bg-ed-surface-soft hover:text-ed-ink"
          >
            <FileText className="h-4 w-4" />
            <span className="sr-only">详情</span>
          </Link>
          <button
            type="button"
            onClick={() => onEdit(streamer)}
            title="编辑档案"
            aria-label={`编辑${streamer.name}档案`}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ed-primary transition hover:bg-ed-primary/10"
          >
            <Pencil className="h-4 w-4" />
            <span className="sr-only">编辑</span>
          </button>
        </div>
      </td>
    </tr>
  );
}

function StreamerEditDrawer({ streamer, rooms, onClose, onUpdate, onDelete }) {
  const [saving, setSaving] = useState(false);
  const draft = useStreamerDraft(streamer, rooms);
  const draftStreamer = {
    ...streamer,
    roomNames: draft.roomNames,
    cooperationStatus: draft.cooperationStatus,
    startedOn: draft.startedOn,
    trialStartedOn: draft.trialStartedOn,
    isActive: draft.isActive,
  };
  const reasons = attentionReasons(draftStreamer);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!draft.roomNames.length) return;
    setSaving(true);
    try {
      await onUpdate(streamer.id, draft.payload());
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    setSaving(true);
    try {
      const deleted = await onDelete(streamer);
      if (deleted) onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        className="absolute inset-0 bg-black/25"
        aria-label="关闭主播编辑"
        onClick={onClose}
      />
      <aside className="relative z-10 flex h-full w-full max-w-xl flex-col border-l border-ed-border bg-white shadow-xl">
        <header className="border-b border-ed-border px-4 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-ed-muted">主播档案</p>
              <h2 className="mt-1 truncate text-xl font-bold text-ed-ink">
                {streamer.name}
              </h2>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <StatusBadge streamer={draftStreamer} showRoster={false} />
                <RosterStatePill streamer={draftStreamer} />
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-2 text-ed-muted transition hover:bg-ed-surface-soft hover:text-ed-ink"
              aria-label="关闭编辑抽屉"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-3">
            <AttentionBadges reasons={reasons} />
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <StreamerEditorForm
            draft={draft}
            rooms={rooms}
            saving={saving}
            onSubmit={handleSubmit}
            onCancel={onClose}
            onDelete={handleDelete}
            drawer
          />
        </div>
      </aside>
    </div>
  );
}

function RosterStatePill({ streamer }) {
  const hired = isHiredStreamer(streamer);
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
        hired ? "bg-emerald-50 text-emerald-700" : "bg-ed-surface-soft text-ed-muted"
      }`}
    >
      {rosterStateLabel(streamer)}
    </span>
  );
}

function AttentionBadges({ reasons, compact = false }) {
  if (!reasons.length) {
    return compact ? (
      <span className="text-xs text-ed-muted">-</span>
    ) : (
      <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
        无待处理
      </span>
    );
  }

  return (
    <div className={`flex flex-wrap gap-1 ${compact ? "max-w-40" : ""}`}>
      {reasons.map((reason) => (
        <span
          key={reason}
          className="inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800"
        >
          {reason}
        </span>
      ))}
    </div>
  );
}

function StatusBadge({ streamer, showRoster = true }) {
  const statusTone = streamerStatusTone(streamer.cooperationStatus);
  return (
    <>
      <span
        className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${statusTone}`}
      >
        {streamerStatusLabel(streamer.cooperationStatus)}
      </span>
      {showRoster && isArchivedStreamer(streamer) ? (
        <span className="inline-flex rounded-full bg-ed-surface-soft px-2 py-0.5 text-xs font-medium text-ed-muted">
          已归档
        </span>
      ) : null}
    </>
  );
}

function CooperationStatusSelect({
  value,
  onChange,
  label = "合作阶段",
  emptyLabel = "",
  disabled = false,
}) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-xs text-ed-muted">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        className="h-10 w-full rounded-lg border border-ed-border bg-white px-3 text-sm font-medium text-ed-ink outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10 disabled:cursor-not-allowed disabled:bg-ed-surface-soft disabled:text-ed-muted"
      >
        {emptyLabel ? <option value="">{emptyLabel}</option> : null}
        {STREAMER_STATUS_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function StreamerEditorForm({
  draft,
  rooms,
  saving,
  onSubmit,
  onCancel,
  onDelete,
  dense = false,
  drawer = false,
}) {
  return (
    <form
      onSubmit={onSubmit}
      className={
        drawer
          ? "space-y-4"
          : `mt-3 border-t border-ed-border pt-3 ${
              dense ? "mt-0 border-t-0 pt-0" : ""
            }`
      }
    >
      <div
        className={
          drawer
            ? "grid gap-4"
            : "grid gap-3 lg:grid-cols-[200px_minmax(220px,1fr)_minmax(320px,1.1fr)_auto] lg:items-start"
        }
      >
        <label className="text-sm">
          <span className="mb-1 block text-xs text-ed-muted">主播姓名</span>
          <input
            type="text"
            value={draft.name}
            onChange={(e) => draft.setName(e.target.value)}
            maxLength={40}
            required
            className="h-10 w-full rounded-lg border border-ed-border bg-white px-3 text-sm outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
          />
        </label>

        <div>
          <span className="mb-1 block text-xs text-ed-muted">可排班直播间</span>
          <div className="flex flex-wrap gap-2">
            {rooms.map((room) => {
              const selected = draft.roomNames.includes(room.name);
              return (
                <button
                  key={room.slotIndex}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => draft.toggleRoom(room.name)}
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
          {!draft.roomNames.length && (
            <p className="mt-1 text-xs text-red-600">至少选择一个直播间。</p>
          )}
        </div>

        <div className={drawer ? "grid gap-3" : "grid gap-2 sm:grid-cols-3"}>
          <div className={drawer ? "" : "sm:col-span-3"}>
            <CooperationStatusSelect
              value={draft.cooperationStatus}
              onChange={draft.setCooperationStatus}
              label="合作阶段"
            />
          </div>
          <div>
            <span className="mb-1 block text-xs text-ed-muted">录用状态</span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                aria-pressed={draft.isActive}
                onClick={() => draft.setIsActive(true)}
                className={`h-10 rounded-lg border text-sm font-medium transition ${
                  draft.isActive
                    ? "border-ed-primary bg-ed-primary text-white"
                    : "border-ed-border bg-white text-ed-ink-soft hover:text-ed-ink"
                }`}
              >
                录用池
              </button>
              <button
                type="button"
                aria-pressed={!draft.isActive}
                onClick={() => draft.setIsActive(false)}
                className={`h-10 rounded-lg border text-sm font-medium transition ${
                  !draft.isActive
                    ? "border-red-200 bg-red-50 text-red-700"
                    : "border-ed-border bg-white text-ed-ink-soft hover:text-ed-ink"
                }`}
              >
                归档
              </button>
            </div>
          </div>
          <label className="text-sm">
            <span className="mb-1 block text-xs text-ed-muted">合作开始</span>
            <input
              type="date"
              value={draft.startedOn}
              onChange={(e) => draft.setStartedOn(e.target.value)}
              className="h-10 w-full rounded-lg border border-ed-border bg-white px-3 text-sm outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
            />
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-xs text-ed-muted">试播日期</span>
            <input
              type="date"
              value={draft.trialStartedOn}
              onChange={(e) => draft.setTrialStartedOn(e.target.value)}
              className="h-10 w-full rounded-lg border border-ed-border bg-white px-3 text-sm outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
            />
          </label>
          <label className={`text-sm ${drawer ? "" : "sm:col-span-3"}`}>
            <span className="mb-1 block text-xs text-ed-muted">人员备注</span>
            <input
              type="text"
              value={draft.notes}
              onChange={(e) => draft.setNotes(e.target.value)}
              maxLength={200}
              placeholder="可记录来源、试播结论或跟进事项"
              className="h-10 w-full rounded-lg border border-ed-border bg-white px-3 text-sm outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
            />
          </label>
        </div>

        <div
          className={
            drawer
              ? "flex flex-wrap gap-2 border-t border-ed-border pt-4"
              : "flex flex-wrap gap-2 lg:justify-end"
          }
        >
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex h-10 items-center gap-1 rounded-lg border border-ed-border bg-white px-3 text-sm font-medium text-ed-ink-soft transition hover:text-ed-ink"
          >
            <X className="h-4 w-4" />
            取消
          </button>
          <button
            type="submit"
            disabled={!draft.roomNames.length || saving}
            className="inline-flex h-10 items-center gap-1 rounded-lg bg-ed-primary px-3 text-sm font-semibold text-white transition hover:bg-ed-primary/90 disabled:cursor-not-allowed disabled:bg-ed-muted"
          >
            <Save className="h-4 w-4" />
            {saving ? "保存中" : "保存"}
          </button>
          {onDelete ? (
            <button
              type="button"
              onClick={onDelete}
              className="inline-flex h-10 items-center gap-1 rounded-lg px-3 text-sm font-medium text-ed-danger transition hover:bg-red-50"
            >
              <Trash2 className="h-4 w-4" />
              删除
            </button>
          ) : null}
        </div>
      </div>
    </form>
  );
}

function MetaItem({ label, value }) {
  return (
    <div className="rounded-lg bg-ed-surface px-2.5 py-2">
      <dt className="text-[11px] leading-4 text-ed-muted">{label}</dt>
      <dd className="mt-0.5 truncate font-medium text-ed-ink" title={value}>
        {value}
      </dd>
    </div>
  );
}
