import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Layout } from "@/components/Layout";
import { api } from "@/api";
import { Button } from "@tremor/react";
import { FileText, Plus, Trash2, Save } from "lucide-react";
import { isStreamerInRoom, streamerRoomNames } from "@/lib/streamers";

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

export function StreamersView() {
  const [rooms, setRooms] = useState([]);
  const [streamers, setStreamers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [newName, setNewName] = useState("");
  const [newRoomName, setNewRoomName] = useState("");
  const [roomFilter, setRoomFilter] = useState("");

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

  const sortedStreamers = useMemo(
    () =>
      [...streamers]
        .filter((streamer) => !roomFilter || isStreamerInRoom(streamer, roomFilter))
        .sort(
          (left, right) =>
            Number(right.isActive) - Number(left.isActive) ||
            left.name.localeCompare(right.name, "zh-CN")
        ),
    [streamers, roomFilter]
  );

  const activeCount = streamers.filter((streamer) => streamer.isActive).length;

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!newName.trim()) return;
    if (!newRoomName) {
      setFeedback({ message: "请先选择主播所属直播间", mode: "error" });
      return;
    }
    try {
      const result = await api.post("/api/schedules/streamers", {
        name: newName.trim(),
        roomNames: [newRoomName],
      });
      setStreamers((prev) => [...prev, result.data]);
      setNewName("");
      setRoomFilter(newRoomName);
      setFeedback({ message: `已新增主播“${result.data.name}”`, mode: "success" });
    } catch (err) {
      setFeedback({ message: err.message || "新增失败", mode: "error" });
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
    } catch (err) {
      setFeedback({ message: err.message || "更新失败", mode: "error" });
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
      <div className="max-w-5xl mx-auto">
        <header className="mb-4 md:mb-6">
          <p className="text-xs font-semibold tracking-wide text-ed-muted uppercase">
            直播模块 · 人员字典
          </p>
          <h1 className="text-2xl font-bold text-ed-ink mt-1">主播管理</h1>
          <p className="text-sm text-ed-ink-soft mt-1">
            先给主播分配可排班直播间，排班和数据单修正时只显示当前直播间可用主播。
          </p>
        </header>

        <form
          onSubmit={handleCreate}
          className="mb-4 rounded-xl border border-ed-border bg-white p-3 md:p-4"
        >
          <div className="grid gap-3 md:grid-cols-[1fr_220px_auto] md:items-end">
            <label className="text-sm">
              <span className="block text-xs text-ed-muted mb-1">主播姓名</span>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                maxLength={40}
                autoComplete="off"
                placeholder="输入主播姓名"
                required
                className="w-full rounded-md border border-ed-border bg-white px-3 py-2 text-sm outline-none focus:border-ed-primary"
              />
            </label>
            <label className="text-sm">
              <span className="block text-xs text-ed-muted mb-1">所属直播间</span>
              <select
                value={newRoomName}
                onChange={(e) => setNewRoomName(e.target.value)}
                required
                className="w-full rounded-md border border-ed-border bg-white px-3 py-2 text-sm outline-none focus:border-ed-primary"
              >
                {rooms.map((room) => (
                  <option key={room.slotIndex} value={room.name}>
                    {room.name}
                  </option>
                ))}
              </select>
            </label>
            <Button type="submit" icon={Plus} className="w-full md:w-auto">
              新增主播
            </Button>
          </div>
        </form>

        <section className="mb-4 rounded-xl border border-ed-border bg-ed-surface p-3 md:p-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 className="text-base font-bold text-ed-ink">按直播间查看</h2>
              <p className="text-xs text-ed-muted mt-1">
                {streamers.length} 位主播 · {activeCount} 位启用
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setRoomFilter("")}
                className={`px-3 py-1.5 rounded-full border text-sm ${
                  !roomFilter
                    ? "bg-ed-primary text-white border-ed-primary"
                    : "bg-white text-ed-ink-soft border-ed-border hover:text-ed-ink"
                }`}
              >
                全部
              </button>
              {rooms.map((room) => (
                <button
                  key={room.slotIndex}
                  type="button"
                  onClick={() => setRoomFilter(room.name)}
                  className={`px-3 py-1.5 rounded-full border text-sm ${
                    roomFilter === room.name
                      ? "bg-ed-primary text-white border-ed-primary"
                      : "bg-white text-ed-ink-soft border-ed-border hover:text-ed-ink"
                  }`}
                >
                  {room.name}
                </button>
              ))}
            </div>
          </div>
        </section>

        {feedback && (
          <div
            className={`mb-3 md:mb-4 rounded-lg px-3 md:px-4 py-2.5 md:py-3 text-sm ${
              feedback.mode === "error"
                ? "bg-red-50 text-red-700 border border-red-100"
                : "bg-green-50 text-green-700 border border-green-100"
            }`}
          >
            {feedback.message}
          </div>
        )}

        <section className="rounded-xl border border-ed-border bg-ed-surface overflow-hidden">
          <div className="px-3 md:px-4 py-3 border-b border-ed-border flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-ed-ink">主播列表</h2>
              <p className="text-xs text-ed-muted">
                已用于排班的主播不能删除，可改为停用或调整直播间归属。
              </p>
            </div>
            <span className="inline-flex items-center justify-center min-w-8 h-8 rounded-full bg-ed-primary/10 px-2 text-sm font-semibold text-ed-primary">
              {sortedStreamers.length}
            </span>
          </div>

          {loading ? (
            <div className="p-8 text-center text-sm text-ed-muted">
              正在读取主播…
            </div>
          ) : sortedStreamers.length === 0 ? (
            <div className="p-8 text-center text-sm">
              <strong className="block text-ed-ink mb-1">暂无匹配主播</strong>
              <span className="text-ed-muted">
                可以切换直播间筛选，或在上方新增主播。
              </span>
            </div>
          ) : (
            <div className="divide-y divide-ed-border">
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

function StreamerRow({ streamer, rooms, onUpdate, onDelete }) {
  const [name, setName] = useState(streamer.name);
  const [roomNames, setRoomNames] = useState(() =>
    normalizeRoomSelection(streamer, rooms)
  );

  useEffect(() => {
    setName(streamer.name);
    setRoomNames(normalizeRoomSelection(streamer, rooms));
  }, [streamer, rooms]);

  const toggleRoom = (roomName) => {
    setRoomNames((prev) =>
      prev.includes(roomName)
        ? prev.filter((item) => item !== roomName)
        : [...prev, roomName]
    );
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!roomNames.length) return;
    onUpdate(streamer.id, {
      name,
      roomNames,
      isActive: streamer.isActive,
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="grid gap-3 px-3 md:px-4 py-3 bg-white lg:grid-cols-[220px_1fr_auto] lg:items-center"
    >
      <label className="text-sm">
        <span className="block text-xs text-ed-muted mb-1">主播姓名</span>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={40}
          required
          className="w-full rounded-md border border-ed-border bg-white px-3 py-2 text-sm outline-none focus:border-ed-primary"
        />
      </label>

      <div>
        <span className="block text-xs text-ed-muted mb-1">可排班直播间</span>
        <div className="flex flex-wrap gap-2">
          {rooms.map((room) => {
            const selected = roomNames.includes(room.name);
            return (
              <button
                key={room.slotIndex}
                type="button"
                aria-pressed={selected}
                onClick={() => toggleRoom(room.name)}
                className={`px-3 py-1.5 rounded-full border text-sm transition-colors ${
                  selected
                    ? "bg-ed-primary text-white border-ed-primary"
                    : "bg-ed-surface border-ed-border text-ed-ink-soft hover:text-ed-ink"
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

      <div className="flex flex-wrap items-center gap-2 lg:justify-end">
        <Link
          to={`/streamers/${encodeURIComponent(streamer.name)}`}
          className="inline-flex items-center gap-1 rounded-md px-3 py-2 text-sm font-medium text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink"
        >
          <FileText className="w-4 h-4" />
          详情
        </Link>
        <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={streamer.isActive}
            onChange={(e) =>
              onUpdate(streamer.id, {
                name,
                roomNames,
                isActive: e.target.checked,
              })
            }
            className="w-4 h-4 rounded border-ed-border text-ed-primary focus:ring-ed-primary"
          />
          <span className={streamer.isActive ? "text-ed-ink" : "text-ed-muted"}>
            {streamer.isActive ? "已启用" : "已停用"}
          </span>
        </label>
        <button
          type="submit"
          disabled={!roomNames.length}
          className="inline-flex items-center gap-1 px-3 py-2 rounded-md text-sm font-medium text-ed-primary hover:bg-ed-primary/10 disabled:cursor-not-allowed disabled:text-ed-muted disabled:hover:bg-transparent"
        >
          <Save className="w-4 h-4" />
          保存
        </button>
        <button
          type="button"
          onClick={() => onDelete(streamer)}
          className="inline-flex items-center gap-1 px-3 py-2 rounded-md text-sm font-medium text-ed-danger hover:bg-red-50"
        >
          <Trash2 className="w-4 h-4" />
          删除
        </button>
      </div>
    </form>
  );
}
