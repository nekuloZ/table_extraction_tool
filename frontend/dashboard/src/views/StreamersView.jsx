import { useEffect, useMemo, useState } from "react";
import { Layout } from "@/components/Layout";
import { api } from "@/api";
import { Button } from "@tremor/react";
import { Plus, Trash2, Save } from "lucide-react";

export function StreamersView() {
  const [streamers, setStreamers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [newName, setNewName] = useState("");

  const load = async () => {
    setLoading(true);
    try {
      const result = await api.get("/api/schedules/streamers");
      setStreamers(result.data || []);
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
      [...streamers].sort(
        (left, right) =>
          Number(right.isActive) - Number(left.isActive) ||
          left.name.localeCompare(right.name, "zh-CN")
      ),
    [streamers]
  );

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!newName.trim()) return;
    try {
      const result = await api.post("/api/schedules/streamers", {
        name: newName.trim(),
      });
      setStreamers((prev) => [...prev, result.data]);
      setNewName("");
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
      <div className="max-w-3xl mx-auto">
        <header className="mb-4 md:mb-6">
          <p className="text-xs font-semibold tracking-wide text-ed-muted uppercase">
            直播模块 · 人员字典
          </p>
          <h1 className="text-2xl font-bold text-ed-ink mt-1">主播管理</h1>
          <p className="text-sm text-ed-ink-soft mt-1">
            排班与导入统一使用已启用的主播，避免同名和错字。
          </p>
        </header>

        <form
          onSubmit={handleCreate}
          className="mb-4 md:mb-6 flex flex-col sm:flex-row items-start sm:items-end gap-3"
        >
          <label className="flex-1 w-full text-sm">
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
          <Button type="submit" icon={Plus} className="w-full sm:w-auto">
            新增主播
          </Button>
        </form>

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
                已用于排班的主播不能删除，可改为停用。
              </p>
            </div>
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-ed-primary/10 text-sm font-semibold text-ed-primary">
              {sortedStreamers.length}
            </span>
          </div>

          {loading ? (
            <div className="p-8 text-center text-sm text-ed-muted">
              正在读取主播…
            </div>
          ) : sortedStreamers.length === 0 ? (
            <div className="p-8 text-center text-sm">
              <strong className="block text-ed-ink mb-1">还没有主播</strong>
              <span className="text-ed-muted">在上方输入姓名后新增。</span>
            </div>
          ) : (
            <div className="divide-y divide-ed-border">
              {sortedStreamers.map((streamer) => (
                <StreamerRow
                  key={streamer.id}
                  streamer={streamer}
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

function StreamerRow({ streamer, onUpdate, onDelete }) {
  const [name, setName] = useState(streamer.name);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onUpdate(streamer.id, { name, isActive: streamer.isActive });
      }}
      className="flex flex-col sm:flex-row sm:items-center gap-3 px-3 md:px-4 py-3 bg-white"
    >
      <label className="flex-1 text-sm">
        <span className="sr-only">主播姓名</span>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={40}
          required
          className="w-full rounded-md border border-ed-border bg-white px-3 py-2 text-sm outline-none focus:border-ed-primary"
        />
      </label>
      <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
        <input
          type="checkbox"
          checked={streamer.isActive}
          onChange={(e) =>
            onUpdate(streamer.id, { name, isActive: e.target.checked })
          }
          className="w-4 h-4 rounded border-ed-border text-ed-primary focus:ring-ed-primary"
        />
        <span className={streamer.isActive ? "text-ed-ink" : "text-ed-muted"}>
          {streamer.isActive ? "已启用" : "已停用"}
        </span>
      </label>
      <div className="flex items-center gap-2">
        <button
          type="submit"
          className="inline-flex items-center gap-1 px-3 py-2 rounded-md text-sm font-medium text-ed-primary hover:bg-ed-primary/10"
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
