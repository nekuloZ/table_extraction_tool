import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Layout } from "@/components/Layout";
import { api } from "@/api";
import {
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
  streamerStatusLabel,
  streamerStatusTone,
} from "@/lib/streamer-status";

const COOPERATION_STATUS_GROUPS = [
  {
    label: "正式合作",
    hint: "直接进入可排班主播池",
    options: ["full_time", "part_time"],
  },
  {
    label: "试播流转",
    hint: "先试播，再记录转全职、转兼职或放弃",
    options: [
      "trialing",
      "trial_converted_full_time",
      "trial_converted_part_time",
      "trial_abandoned",
    ],
  },
];

const STATUS_OPTIONS_BY_VALUE = new Map(
  STREAMER_STATUS_OPTIONS.map((option) => [option.value, option])
);

const STATUS_FLOW_ACTIONS = {
  trialing: [
    { value: "trial_converted_full_time", label: "转全职" },
    { value: "trial_converted_part_time", label: "转兼职" },
    { value: "trial_abandoned", label: "放弃试播" },
  ],
  full_time: [
    { value: "part_time", label: "改兼职" },
    { value: "trialing", label: "转试播" },
  ],
  part_time: [
    { value: "full_time", label: "改全职" },
    { value: "trialing", label: "转试播" },
  ],
  trial_converted_full_time: [
    { value: "part_time", label: "改兼职" },
    { value: "trial_abandoned", label: "放弃合作" },
  ],
  trial_converted_part_time: [
    { value: "full_time", label: "改全职" },
    { value: "trial_abandoned", label: "放弃合作" },
  ],
  trial_abandoned: [
    { value: "trialing", label: "重新试播" },
    { value: "full_time", label: "恢复全职" },
    { value: "part_time", label: "恢复兼职" },
  ],
};

const ROSTER_FILTER_OPTIONS = [
  { value: "hired", label: "录用池" },
  { value: "archived", label: "归档" },
  { value: "all", label: "全部" },
];

const STAGE_FILTER_OPTIONS = [
  { value: "", label: "全部阶段" },
  { value: "formal", label: "正式合作" },
  { value: "trial", label: "试播待定" },
  { value: "converted", label: "试播后录用" },
  { value: "abandoned", label: "试播后放弃" },
];

function statusTransitionHint(value) {
  return value === "trial_abandoned" ? "会归档并移出排班候选" : "";
}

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
  const status = streamer?.cooperationStatus || "full_time";
  if (status === "trialing") return "trial";
  if (status === "trial_abandoned") return "abandoned";
  if (status.startsWith("trial_converted_")) return "converted";
  return "formal";
}

function selectedStatusSummary(streamers) {
  const counts = new Map();
  streamers.forEach((streamer) => {
    const value = streamer.cooperationStatus || "full_time";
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
  }, [streamers]);

  const hiredCount = streamers.filter(isHiredStreamer).length;
  const trialCount = streamers.filter(
    (streamer) => isHiredStreamer(streamer) && streamerStage(streamer) === "trial"
  ).length;
  const formalCount = streamers.filter(
    (streamer) =>
      isHiredStreamer(streamer) &&
      ["formal", "converted"].includes(streamerStage(streamer))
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
        isActive: newStatus !== "trial_abandoned",
      });
      setStreamers((prev) => [...prev, result.data]);
      setNewName("");
      setNewStatus("trialing");
      setNewStartedOn("");
      setNewTrialStartedOn("");
      setRoomFilter(newRoomName);
      setRosterFilter(newStatus === "trial_abandoned" ? "archived" : "hired");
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
      setFeedback({ message: "请先选择批量流转目标", mode: "error" });
      return;
    }
    handleBulkPatch(
      () => ({
        cooperationStatus: bulkStatus,
        isActive: bulkStatus !== "trial_abandoned",
      }),
      `批量流转为${streamerStatusLabel(bulkStatus)}`
    );
  };

  const handleBulkActive = (isActive) => {
    handleBulkPatch(
      (streamer) =>
        isAbandonedStreamer(streamer)
          ? null
          : {
              isActive,
            },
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
    if (!window.confirm(`删除主播“${streamer.name}”？`)) return;
    try {
      await api.delete(`/api/schedules/streamers/${streamer.id}`);
      setStreamers((prev) => prev.filter((item) => item.id !== streamer.id));
      setSelectedIds((prev) => prev.filter((id) => id !== streamerId(streamer)));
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
            icon={Pencil}
            label="试播待定"
            value={trialCount}
            detail="需要转全职、兼职或归档"
          />
          <SummaryTile
            icon={Users}
            label="正式合作"
            value={formalCount}
            detail="全职、兼职和试播后录用"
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
                label="合作状态"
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
              <FilterGroup label="录用范围">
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
              onUpdate={handleUpdate}
              onDelete={handleDelete}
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

  const currentSummary = selectedStatusSummary(selectedStreamers) || "暂无状态";
  const statusHint = statusTransitionHint(bulkStatus);

  return (
    <section className="rounded-xl border border-ed-primary/30 bg-white p-3 shadow-sm">
      <div className="flex flex-col gap-3">
        <div>
          <p className="text-sm font-semibold text-ed-ink">
            已选 {selectedCount} 位主播
          </p>
          <p className="text-xs text-ed-muted">
            当前状态：{currentSummary}。批量调整只改选中的主播。
          </p>
        </div>
        <div className="grid gap-3 xl:grid-cols-[minmax(280px,1fr)_auto_minmax(320px,auto)_auto] xl:items-end">
          <div className="rounded-lg border border-ed-border bg-ed-surface p-2">
            <div className="grid gap-2 sm:grid-cols-[minmax(180px,1fr)_auto] sm:items-end">
              <CooperationStatusSelect
                value={bulkStatus}
                onChange={onBulkStatusChange}
                label="批量流转目标"
                emptyLabel="选择目标"
              />
              <button
                type="button"
                onClick={onApplyStatus}
                disabled={bulkSaving || !bulkStatus}
                className="h-10 rounded-lg bg-ed-primary px-3 text-sm font-semibold text-white transition hover:bg-ed-primary/90 disabled:cursor-not-allowed disabled:bg-ed-muted"
              >
                应用流转
              </button>
            </div>
            {statusHint ? (
              <p className="mt-1 text-xs font-medium text-red-600">{statusHint}</p>
            ) : null}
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

  const savedStatus = streamer.cooperationStatus || "full_time";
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
  onUpdate,
  onDelete,
}) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const draft = useStreamerDraft(streamer, rooms);
  const quickRoomNames = streamerRoomsForSave(streamer, rooms);
  const savedStatus = streamer.cooperationStatus || "full_time";

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!draft.roomNames.length) return;
    setSaving(true);
    try {
      await onUpdate(streamer.id, draft.payload());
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

      <div className="mt-3 grid gap-2">
        <StatusFlowEditor
          value={savedStatus}
          onChange={handleQuickStatusChange}
          label="合作状态"
          disabled={saving}
          showBadge={false}
        />
        <div>
          <span className="mb-1 block text-xs text-ed-muted">可排班直播间</span>
          <QuickRoomButtons
            rooms={rooms}
            selectedRooms={quickRoomNames}
            saving={saving}
            onToggle={handleQuickRoomToggle}
          />
        </div>
        <dl className="grid grid-cols-3 gap-1.5 text-sm">
          <MetaItem label="合作开始" value={compactDate(streamer.startedOn)} />
          <MetaItem label="试播日期" value={compactDate(streamer.trialStartedOn)} />
          <MetaItem label="录用状态" value={rosterStateLabel(streamer)} />
        </dl>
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
            onClick={() => {
              draft.resetDraft();
              setEditing((value) => !value);
            }}
            className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-sm font-medium text-ed-primary transition hover:bg-ed-primary/10"
          >
            {editing ? <X className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
            {editing ? "收起" : "更多字段"}
          </button>
        </div>
        <RosterStateControl
          streamer={streamer}
          saving={saving}
          onChange={(nextActive) => handleQuickUpdate({ isActive: nextActive })}
        />
      </div>

      {editing ? (
        <StreamerEditorForm
          draft={draft}
          rooms={rooms}
          saving={saving}
          onSubmit={handleSubmit}
          onCancel={() => {
            draft.resetDraft();
            setEditing(false);
          }}
          onDelete={() => onDelete(streamer)}
        />
      ) : null}
    </article>
  );
}

function StreamersTable({
  streamers,
  rooms,
  selectedSet,
  onToggleSelect,
  onUpdate,
  onDelete,
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-ed-border bg-white shadow-sm">
      <div className="overflow-x-auto">
        <table className="min-w-[980px] w-full text-left text-sm">
          <thead className="bg-ed-surface-soft text-xs text-ed-muted">
            <tr>
              <th className="w-10 px-3 py-2 font-medium">选</th>
              <th className="px-3 py-2 font-medium">主播</th>
              <th className="w-44 px-3 py-2 font-medium">合作状态</th>
              <th className="w-52 px-3 py-2 font-medium">可排班直播间</th>
              <th className="w-28 px-3 py-2 font-medium">合作开始</th>
              <th className="w-28 px-3 py-2 font-medium">试播日期</th>
              <th className="w-36 whitespace-nowrap px-3 py-2 font-medium">
                录用状态
              </th>
              <th className="w-32 px-3 py-2 font-medium">操作</th>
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
                onUpdate={onUpdate}
                onDelete={onDelete}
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
  onUpdate,
  onDelete,
}) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const draft = useStreamerDraft(streamer, rooms);
  const quickRoomNames = streamerRoomsForSave(streamer, rooms);
  const savedStatus = streamer.cooperationStatus || "full_time";

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!draft.roomNames.length) return;
    setSaving(true);
    try {
      await onUpdate(streamer.id, draft.payload());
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

  return (
    <>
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
          </div>
          {streamer.notes ? (
            <div className="mt-1 max-w-[18rem] truncate text-xs text-ed-muted" title={streamer.notes}>
              {streamer.notes}
            </div>
          ) : null}
        </td>
        <td className="px-3 py-2 align-top">
          <StatusFlowEditor
            value={savedStatus}
            onChange={handleQuickStatusChange}
            label={`${streamer.name} 合作状态`}
            disabled={saving}
          />
        </td>
        <td className="px-3 py-2 align-top">
          <CompactRoomSelect
            rooms={rooms}
            selectedRooms={quickRoomNames}
            saving={saving}
            onToggle={handleQuickRoomToggle}
            label={`${streamer.name} 可排班直播间`}
          />
        </td>
        <td className="whitespace-nowrap px-3 py-2 align-top font-medium text-ed-ink">
          {compactDate(streamer.startedOn)}
        </td>
        <td className="whitespace-nowrap px-3 py-2 align-top font-medium text-ed-ink">
          {compactDate(streamer.trialStartedOn)}
        </td>
        <td className="whitespace-nowrap px-3 py-2 align-top">
          <RosterStateControl
            streamer={streamer}
            saving={saving}
            onChange={(nextActive) => handleQuickUpdate({ isActive: nextActive })}
            compact
          />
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
              onClick={() => {
                draft.resetDraft();
                setEditing((value) => !value);
              }}
              title={editing ? "收起字段" : "编辑更多字段"}
              aria-label={editing ? `收起${streamer.name}更多字段` : `编辑${streamer.name}更多字段`}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ed-primary transition hover:bg-ed-primary/10"
            >
              {editing ? <X className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
              <span className="sr-only">{editing ? "收起" : "更多字段"}</span>
            </button>
            <button
              type="button"
              onClick={() => onDelete(streamer)}
              title="删除"
              aria-label={`删除${streamer.name}`}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ed-danger transition hover:bg-red-50"
            >
              <Trash2 className="h-4 w-4" />
              <span className="sr-only">删除</span>
            </button>
          </div>
        </td>
      </tr>
      {editing ? (
        <tr className="bg-ed-surface">
          <td colSpan={8} className="px-3 py-3">
            <StreamerEditorForm
              draft={draft}
              rooms={rooms}
              saving={saving}
              onSubmit={handleSubmit}
              onCancel={() => {
                draft.resetDraft();
                setEditing(false);
              }}
              onDelete={() => onDelete(streamer)}
              dense
            />
          </td>
        </tr>
      ) : null}
    </>
  );
}

function RosterStateControl({ streamer, saving, onChange, compact = false }) {
  const hired = isHiredStreamer(streamer);
  const abandoned = isAbandonedStreamer(streamer);
  const nextActive = !hired;
  const actionLabel = hired ? "归档" : "录用";
  const disabled = saving || abandoned;
  const title = abandoned
    ? "试播后放弃需要先流转合作状态，再恢复录用"
    : actionLabel;

  return (
    <div
      className={`inline-flex items-center gap-1.5 ${
        compact ? "flex-nowrap" : "flex-wrap justify-end"
      }`}
    >
      <span
        className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
          hired
            ? "bg-emerald-50 text-emerald-700"
            : "bg-ed-surface-soft text-ed-muted"
        }`}
      >
        {rosterStateLabel(streamer)}
      </span>
      <button
        type="button"
        onClick={() => onChange(nextActive)}
        disabled={disabled}
        title={title}
        className={`${compact ? "h-7 px-2" : "h-8 px-2.5"} rounded-lg border text-xs font-medium transition ${
          hired
            ? "border-red-100 bg-red-50 text-red-700 hover:border-red-200"
            : "border-ed-border bg-white text-ed-primary hover:border-ed-primary/50"
        } disabled:cursor-not-allowed disabled:opacity-60`}
      >
        {actionLabel}
      </button>
    </div>
  );
}

function StatusBadge({ streamer }) {
  const statusTone = streamerStatusTone(streamer.cooperationStatus);
  return (
    <>
      <span
        className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${statusTone}`}
      >
        {streamerStatusLabel(streamer.cooperationStatus)}
      </span>
      {isArchivedStreamer(streamer) ? (
        <span className="inline-flex rounded-full bg-ed-surface-soft px-2 py-0.5 text-xs font-medium text-ed-muted">
          已归档
        </span>
      ) : null}
    </>
  );
}

function StatusFlowEditor({
  value,
  onChange,
  label,
  disabled = false,
  showBadge = true,
}) {
  const [open, setOpen] = useState(false);
  const actions = STATUS_FLOW_ACTIONS[value || "full_time"] || [];

  const handleChange = async (nextValue) => {
    await onChange(nextValue);
    setOpen(false);
  };

  return (
    <div className="space-y-1">
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="sr-only">{label}</span>
        {showBadge ? (
          <span
            className={`inline-flex shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium ${streamerStatusTone(value)}`}
          >
            {streamerStatusLabel(value)}
          </span>
        ) : (
          <span className="text-xs font-medium text-ed-muted">合作流转</span>
        )}
        <button
          type="button"
          onClick={() => setOpen((next) => !next)}
          disabled={disabled}
          aria-expanded={open}
          className="inline-flex h-7 shrink-0 items-center rounded-lg px-2 text-xs font-medium text-ed-primary transition hover:bg-ed-primary/10 disabled:cursor-not-allowed disabled:text-ed-muted"
        >
          {open ? "收起" : "流转"}
        </button>
      </div>
      {open ? (
        <StatusTransitionActions
          value={value}
          actions={actions}
          onChange={handleChange}
          label={label}
          disabled={disabled}
        />
      ) : null}
    </div>
  );
}

function StatusTransitionActions({
  value,
  actions,
  onChange,
  label,
  disabled = false,
}) {
  return (
    <div className="max-w-full overflow-x-auto rounded-lg border border-ed-border bg-ed-surface p-2">
      <p className="mb-1 text-[11px] font-medium text-ed-muted">
        下一步动作
        <span className="sr-only">{streamerStatusLabel(value)} 可流转为</span>
      </p>
      <div className="flex w-max max-w-full gap-1.5">
        {actions.map((action) => {
          const option = STATUS_OPTIONS_BY_VALUE.get(action.value);
          if (!option) return null;
          const warning = statusTransitionHint(option.value);
          return (
            <button
              key={action.value}
              type="button"
              disabled={disabled}
              title={warning || option.label}
              aria-label={`${label}流转为${option.label}`}
              onClick={() => onChange(option.value)}
              className={`h-7 rounded-full border px-2 text-xs font-medium transition ${
                action.value === "trial_abandoned"
                  ? "border-red-200 bg-red-50 text-red-700 hover:border-red-300"
                  : "border-ed-border bg-white text-ed-ink-soft hover:border-ed-primary/50 hover:text-ed-ink"
              } disabled:cursor-not-allowed disabled:opacity-60`}
            >
              {action.label}
            </button>
          );
        })}
      </div>
      {actions.some((action) => statusTransitionHint(action.value)) ? (
        <p className="mt-1 text-[11px] text-red-600">
          放弃后会归档并移出排班候选。
        </p>
      ) : null}
    </div>
  );
}

function CooperationStatusSelect({
  value,
  onChange,
  label = "合作状态",
  emptyLabel = "",
  disabled = false,
}) {
  const hint = statusTransitionHint(value);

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
        {COOPERATION_STATUS_GROUPS.map((group) => (
          <optgroup key={group.label} label={group.label}>
            {group.options.map((optionValue) => {
              const option = STATUS_OPTIONS_BY_VALUE.get(optionValue);
              if (!option) return null;
              return (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              );
            })}
          </optgroup>
        ))}
      </select>
      {hint ? <span className="mt-1 block text-xs text-red-600">{hint}</span> : null}
    </label>
  );
}

function QuickRoomButtons({ rooms, selectedRooms, saving, onToggle, compact = false }) {
  return (
    <div
      className={
        compact
          ? "flex max-w-[24rem] flex-nowrap gap-1.5 overflow-x-auto pb-1"
          : "flex flex-wrap gap-1.5"
      }
    >
      {rooms.length ? (
        rooms.map((room) => {
          const selected = selectedRooms.includes(room.name);
          const lastSelectedRoom = selected && selectedRooms.length === 1;
          return (
            <button
              key={room.slotIndex}
              type="button"
              aria-pressed={selected}
              disabled={saving || lastSelectedRoom}
              title={lastSelectedRoom ? "至少保留一个直播间" : room.name}
              onClick={() => onToggle(room.name)}
              className={`${compact ? "h-7 shrink-0 whitespace-nowrap px-2" : "h-8 px-2.5"} rounded-full border text-xs font-medium transition ${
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
  );
}

function roomSelectionSummary(rooms, selectedRooms) {
  if (!selectedRooms.length) return "未选择";
  if (rooms.length && selectedRooms.length === rooms.length) {
    return `全部 ${selectedRooms.length} 个`;
  }
  if (selectedRooms.length === 1) return selectedRooms[0];
  return `${selectedRooms[0]} +${selectedRooms.length - 1}`;
}

function CompactRoomSelect({ rooms, selectedRooms, saving, onToggle, label }) {
  const summary = roomSelectionSummary(rooms, selectedRooms);

  return (
    <label className="block max-w-52">
      <span className="sr-only">{label}</span>
      <select
        value=""
        onChange={(event) => {
          if (event.target.value) onToggle(event.target.value);
        }}
        disabled={saving || !rooms.length}
        title={selectedRooms.join("、") || "暂无直播间"}
        aria-label={label}
        className="h-8 w-full rounded-lg border border-ed-border bg-white px-2 text-xs font-medium text-ed-ink outline-none transition focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10 disabled:cursor-not-allowed disabled:bg-ed-surface-soft disabled:text-ed-muted"
      >
        <option value="">{summary}</option>
        {rooms.map((room) => {
          const selected = selectedRooms.includes(room.name);
          const lastSelectedRoom = selected && selectedRooms.length === 1;
          const action = lastSelectedRoom
            ? "保留"
            : selected
              ? "移出"
              : "加入";
          return (
            <option
              key={room.slotIndex}
              value={room.name}
              disabled={lastSelectedRoom}
            >
              {action}：{room.name}
            </option>
          );
        })}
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
}) {
  return (
    <form
      onSubmit={onSubmit}
      className={`mt-3 border-t border-ed-border pt-3 ${dense ? "mt-0 border-t-0 pt-0" : ""}`}
    >
      <div className="grid gap-3 lg:grid-cols-[200px_minmax(220px,1fr)_minmax(320px,1.1fr)_auto] lg:items-start">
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

        <div className="grid gap-2 sm:grid-cols-3">
          <div className="sm:col-span-3">
            <CooperationStatusSelect
              value={draft.cooperationStatus}
              onChange={draft.setCooperationStatus}
              label="合作状态"
            />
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
          <label className="text-sm sm:col-span-3">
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

        <div className="flex flex-wrap gap-2 lg:justify-end">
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
