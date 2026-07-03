import { useState, useEffect } from "react";
import { Layout } from "@/components/Layout";
import { useSchedules } from "@/schedule/hooks/useSchedules";
import { TimelineGrid } from "@/schedule/components/TimelineGrid";
import { ShiftEditor } from "@/schedule/components/ShiftEditor";
import {
  shanghaiDate,
  addDays,
  minuteLabel,
} from "@/lib/date";
import {
  SNAP_MINUTES as SCHEDULE_TIME_STEP_MINUTES,
  createClipboardTemplate,
  reflowMovedEntries,
  reflowCopiedEntries,
  reflowResizedEntry,
} from "@/lib/timeline";
import { api } from "@/api";
import { Button } from "@tremor/react";
import {
  ChevronLeft,
  ChevronRight,
  Calendar,
  HelpCircle,
  Send,
  Settings,
} from "lucide-react";

export function ScheduleView() {
  const [selectedDate, setSelectedDate] = useState(shanghaiDate());
  const {
    rooms,
    streamers,
    activeRoom,
    setActiveRoom,
    entries,
    loading,
    error,
    currentWeekStart,
    weekDays,
    refresh,
    refreshDictionaries,
  } = useSchedules(selectedDate);
  const activeRoomRecord =
    rooms.find((room) => room.name === activeRoom) || null;
  const activeRoomChatId = activeRoomRecord?.larkChatId || "";

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingShift, setEditingShift] = useState(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [clipboardTemplate, setClipboardTemplate] = useState(null);
  const [pasteAnchor, setPasteAnchor] = useState(null);
  const [savingPaste, setSavingPaste] = useState(false);
  const [sharingSchedule, setSharingSchedule] = useState(false);
  const [shareFeedback, setShareFeedback] = useState(null);
  const [larkSettingsOpen, setLarkSettingsOpen] = useState(false);
  const [savingLarkSettings, setSavingLarkSettings] = useState(false);
  const [larkScheduleChatIdDraft, setLarkScheduleChatIdDraft] =
    useState("");
  const [undoStack, setUndoStack] = useState([]);

  const goPreviousWeek = () => setSelectedDate(addDays(selectedDate, -7));
  const goNextWeek = () => setSelectedDate(addDays(selectedDate, 7));
  const goCurrentWeek = () => setSelectedDate(shanghaiDate());

  const handleOpenNew = (preset = null) => {
    if (preset) {
      setEditingShift({
        scheduleDate: preset.scheduleDate,
        roomName: preset.roomName || activeRoom,
        startMinute: preset.startMinute,
        endMinute: preset.endMinute,
        hostNames: preset.hostNames || [],
        accountName: preset.accountName || "",
        operatorName: preset.operatorName || "",
        notes: preset.notes || "",
      });
    } else {
      setEditingShift(null);
    }
    setEditorOpen(true);
  };

  const handleEdit = (segment) => {
    const original = entries.find((e) => e.id === segment.id);
    if (!original) return;
    setEditingShift(original);
    setEditorOpen(true);
  };

  const handleMove = async (ids, deltaMinutes, deltaDays) => {
    const plan = reflowMovedEntries(entries, ids, deltaMinutes, deltaDays);
    if (!plan.entries.length) return;
    const affectedIds = new Set(plan.entries.map((entry) => entry.id));
    const before = JSON.parse(
      JSON.stringify(entries.filter((entry) => affectedIds.has(entry.id)))
    );
    try {
      for (const entry of plan.entries) {
        await api.put(`/api/schedules/${entry.id}`, entry);
      }
      setUndoStack((prev) => [
        ...prev,
        { type: "move", before },
      ]);
      refresh();
      setSelectedIds(new Set());
    } catch (err) {
      alert(
        plan.shiftedEntries.length
          ? `${err.message}；已尝试自动顺延，请检查周边排班。`
          : err.message
      );
      refresh();
    }
  };

  const saveChangedEntries = async (plan) => {
    for (const entry of plan.entries) {
      await api.put(`/api/schedules/${entry.id}`, entry);
    }
  };

  const handleResize = async (id, resizedEntry) => {
    const plan = reflowResizedEntry(entries, id, resizedEntry);
    if (!plan.entries.length) return;
    const affectedIds = new Set(plan.entries.map((entry) => entry.id));
    const before = JSON.parse(
      JSON.stringify(entries.filter((entry) => affectedIds.has(entry.id)))
    );
    try {
      await saveChangedEntries(plan);
      setUndoStack((prev) => [
        ...prev,
        { type: "move", before },
      ]);
      refresh();
      setSelectedIds(new Set());
    } catch (err) {
      alert(err.message);
      refresh();
    }
  };

  const handleKeyDown = (e) => {
    if (e.repeat) return;
    const target = e.target;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable)
    ) {
      return;
    }

    const isCtrl = e.ctrlKey || e.metaKey;

    if (isCtrl && e.key.toLowerCase() === "c") {
      e.preventDefault();
      handleCopy();
      return;
    }
    if (isCtrl && e.key.toLowerCase() === "v") {
      e.preventDefault();
      handlePaste();
      return;
    }
    if (isCtrl && e.key.toLowerCase() === "z") {
      e.preventDefault();
      handleUndo();
      return;
    }
    if (e.key === "Escape") {
      if (clipboardTemplate) {
        e.preventDefault();
        setClipboardTemplate(null);
        setPasteAnchor(null);
        return;
      }
    }

    if (selectedIds.size === 0) return;
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      handleDeleteSelected();
      return;
    }
    const step = e.shiftKey ? 60 : SCHEDULE_TIME_STEP_MINUTES;
    if (e.key === "ArrowUp") {
      e.preventDefault();
      handleMove(Array.from(selectedIds), -step, 0);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      handleMove(Array.from(selectedIds), step, 0);
    }
  };

  const handleCopy = () => {
    if (selectedIds.size === 0) return;
    const copied = entries.filter((e) => selectedIds.has(e.id));
    const template = createClipboardTemplate(copied);
    if (!template) return;
    setClipboardTemplate(template);
    setPasteAnchor(null);
    setSelectedIds(new Set());
  };

  const handlePaste = async () => {
    if (!clipboardTemplate) return;
    if (!pasteAnchor) {
      alert("请先把鼠标移到要粘贴的空白时间点");
      return;
    }
    const plan = reflowCopiedEntries(clipboardTemplate, pasteAnchor, entries, {
      roomName: activeRoom,
    });
    if (plan.blockedReason === "target_occupied") {
      alert("鼠标位置已有排班，不能粘贴到时间块内部");
      return;
    }
    if (plan.blockedReason || savingPaste) return;
    const created = [];
    setSavingPaste(true);
    const before = JSON.parse(
      JSON.stringify(
        entries.filter((entry) =>
          plan.updateEntries.some(
            (updated) => String(updated.id) === String(entry.id)
          )
        )
      )
    );
    try {
      await saveChangedEntries({ entries: plan.updateEntries });
      for (const entry of plan.createdEntries) {
        const { previewKey, previewKind, conflicts, hasConflict, ...payload } =
          entry;
        const result = await api.post("/api/schedules", payload);
        created.push(result);
      }
      setUndoStack((prev) => [
        ...prev,
        {
          type: "paste",
          ids: created.map((c) => c.data.id),
          before,
        },
      ]);
      await refresh();
      setClipboardTemplate(null);
      setPasteAnchor(null);
      setSelectedIds(new Set());
    } catch (err) {
      await Promise.allSettled(
        created.map((item) => api.delete(`/api/schedules/${item.data.id}`))
      );
      await Promise.allSettled(
        before.map((entry) => api.put(`/api/schedules/${entry.id}`, entry))
      );
      alert(err.message);
    } finally {
      setSavingPaste(false);
    }
  };

  const handleUndo = async () => {
    if (undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    try {
      if (last.type === "paste") {
        await Promise.all(
          last.ids.map((id) => api.delete(`/api/schedules/${id}`))
        );
        if (last.before) {
          await Promise.all(
            last.before.map((entry) =>
              api.put(`/api/schedules/${entry.id}`, entry)
            )
          );
        }
      } else if (last.type === "move" && last.before) {
        await Promise.all(
          last.before.map((entry) =>
            api.put(`/api/schedules/${entry.id}`, entry)
          )
        );
      }
      refresh();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleDeleteSelected = async () => {
    if (selectedIds.size === 0) return;
    const visibleIds = new Set(entries.map((entry) => entry.id));
    const ids = Array.from(selectedIds).filter((id) => visibleIds.has(id));
    if (!ids.length) {
      setSelectedIds(new Set());
      return;
    }
    if (!window.confirm(`确定删除选中的 ${ids.length} 条排班？`)) return;
    try {
      await Promise.all(ids.map((id) => api.delete(`/api/schedules/${id}`)));
      refresh();
      setSelectedIds(new Set());
    } catch (err) {
      alert(err.message);
    }
  };

  const handleShareDaySchedule = async () => {
    if (sharingSchedule) return;
    if (!activeRoom || !activeRoomRecord) {
      setShareFeedback({
        mode: "error",
        message: "请先选择一个直播间。",
      });
      return;
    }
    const chatId = activeRoomChatId.trim();
    if (!chatId) {
      setShareFeedback({
        mode: "error",
        message: `请先配置 ${activeRoom} 的飞书群 chat_id。`,
      });
      setLarkScheduleChatIdDraft("");
      setLarkSettingsOpen(true);
      return;
    }
    setSharingSchedule(true);
    setShareFeedback(null);
    const payload = {
      date: selectedDate,
      roomName: activeRoom,
      target: { chatId },
    };
    try {
      const result = await api.post("/api/schedules/share-day", payload);
      setShareFeedback({
        mode: "success",
        message: `已发送 ${result.data.date} ${activeRoom} 排班到飞书群，共 ${result.data.count} 条。`,
      });
    } catch (err) {
      setShareFeedback({
        mode: "error",
        message:
          err.message ||
          "发送飞书失败，请检查当前直播间群 chat_id，以及服务端飞书机器人配置。",
      });
    } finally {
      setSharingSchedule(false);
    }
  };

  const openLarkSettings = () => {
    setLarkScheduleChatIdDraft(activeRoomChatId);
    setLarkSettingsOpen(true);
  };

  const handleSaveLarkSettings = async (e) => {
    e.preventDefault();
    if (!activeRoomRecord || savingLarkSettings) return;
    const nextChatId = larkScheduleChatIdDraft.trim();
    setSavingLarkSettings(true);
    try {
      await api.put(`/api/schedules/rooms/${activeRoomRecord.slotIndex}`, {
        larkChatId: nextChatId,
      });
      await refreshDictionaries();
      setLarkSettingsOpen(false);
      setShareFeedback({
        mode: "success",
        message: nextChatId
          ? `${activeRoom} 的飞书群 chat_id 已保存。`
          : `${activeRoom} 的飞书群 chat_id 已清空。`,
      });
    } catch (err) {
      setShareFeedback({
        mode: "error",
        message: err.message || "保存飞书群 chat_id 失败。",
      });
    } finally {
      setSavingLarkSettings(false);
    }
  };

  useEffect(() => {
    const listener = (e) => handleKeyDown(e);
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, [handleKeyDown]);

  useEffect(() => {
    setSelectedIds(new Set());
    setPasteAnchor(null);
  }, [activeRoom, currentWeekStart]);

  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const visibleIds = new Set(entries.map((entry) => entry.id));
      const next = new Set(Array.from(prev).filter((id) => visibleIds.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [entries]);

  return (
    <Layout>
      <div className="h-[calc(100vh-7rem)] md:h-[calc(100vh-3.5rem)] flex flex-col">
        <header className="mb-3 md:mb-4 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3 md:gap-4">
          <div>
            <p className="text-xs font-semibold tracking-wide text-ed-muted uppercase">
              直播模块 · 周排班
            </p>
            <h1 className="text-xl md:text-2xl font-bold text-ed-ink mt-1">直播排班</h1>
            <p className="text-sm text-ed-ink-soft mt-1">
              {activeRoom
                ? `${currentWeekStart} 起 · ${activeRoom} · 共 ${entries.length} 条排班 · 飞书群${
                    activeRoomChatId ? "已配置" : "未配置"
                  }`
                : "正在读取排班信息…"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={goPreviousWeek}
              className="p-2 rounded-md hover:bg-ed-surface-soft text-ed-ink-soft"
              aria-label="上一周"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 px-3 py-2 rounded-md border border-ed-border bg-ed-surface">
              <Calendar className="w-4 h-4 text-ed-muted" />
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="bg-transparent text-sm text-ed-ink outline-none"
              />
            </div>
            <button
              onClick={goNextWeek}
              className="p-2 rounded-md hover:bg-ed-surface-soft text-ed-ink-soft"
              aria-label="下一周"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
            <Button variant="secondary" onClick={goCurrentWeek}>
              本周
            </Button>
            <Button
              variant="secondary"
              onClick={() => setHelpOpen(true)}
              icon={HelpCircle}
            >
              快捷操作
            </Button>
            <Button
              variant="secondary"
              onClick={openLarkSettings}
              icon={Settings}
            >
              飞书群
            </Button>
            <Button
              variant="secondary"
              onClick={handleShareDaySchedule}
              disabled={sharingSchedule}
              icon={Send}
            >
              {sharingSchedule ? "发送中…" : "发送当前直播间"}
            </Button>
          </div>
        </header>

        {shareFeedback && (
          <div
            className={`mb-3 md:mb-4 rounded-lg border px-4 py-3 text-sm ${
              shareFeedback.mode === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-red-200 bg-red-50 text-red-700"
            }`}
          >
            {shareFeedback.message}
          </div>
        )}

        {error && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {selectedIds.size > 0 && (
          <div className="mb-3 md:mb-4 flex flex-wrap items-center gap-2 md:gap-3 px-3 md:px-4 py-2 rounded-lg bg-ed-primary/10 text-sm text-ed-primary">
            <span>已选中 {selectedIds.size} 条排班</span>
            <button
              onClick={handleCopy}
              className="text-ed-primary hover:underline"
            >
              复制
            </button>
            <button
              onClick={handleDeleteSelected}
              className="text-ed-danger hover:underline"
            >
              删除
            </button>
            <button
              onClick={() => setSelectedIds(new Set())}
              className="text-ed-ink-soft hover:text-ed-ink"
            >
              清除选择
            </button>
          </div>
        )}

        {/* Room tabs */}
        <div className="mb-2 flex flex-wrap items-center gap-2">
          {rooms.map((room) => (
            <RoomTab
              key={room.slotIndex}
              room={room}
              isActive={activeRoom === room.name}
              onClick={() => setActiveRoom(room.name)}
              onRename={(newName) => {
                setActiveRoom(newName);
                refresh();
              }}
            />
          ))}
        </div>

        {/* Timeline */}
        <div className="flex-1 min-h-0">
          {loading ? (
            <div className="h-full flex items-center justify-center text-ed-muted">
              正在读取排班…
            </div>
          ) : (
            <TimelineGrid
              weekStart={currentWeekStart}
              weekDays={weekDays}
              entries={entries}
              activeRoom={activeRoom}
              onEdit={handleEdit}
              onCreate={handleOpenNew}
              onMove={handleMove}
              onResize={handleResize}
              selectedIds={selectedIds}
              onSelect={setSelectedIds}
              clipboardTemplate={clipboardTemplate}
              onPasteAnchorChange={setPasteAnchor}
            />
          )}
        </div>
      </div>

      {clipboardTemplate && (
        <div className="fixed bottom-5 left-1/2 z-40 flex -translate-x-1/2 flex-wrap items-center gap-3 rounded-full border border-ed-border bg-ed-surface px-4 py-2 text-sm text-ed-ink shadow-lg">
          <span>
            已复制 {clipboardTemplate.count} 个时间块
            {pasteAnchor
              ? ` · 当前吸附 ${pasteAnchor.date.slice(5)} ${minuteLabel(
                  pasteAnchor.minute
                )}`
              : " · 移到空白时间点后按 Ctrl/Cmd + V"}
          </span>
          <button
            type="button"
            onClick={() => {
              setClipboardTemplate(null);
              setPasteAnchor(null);
            }}
            className="text-ed-muted hover:text-ed-ink"
          >
            取消复制
          </button>
        </div>
      )}

      <ShiftEditor
        isOpen={editorOpen}
        onClose={() => setEditorOpen(false)}
        shift={editingShift}
        rooms={rooms}
        streamers={streamers}
        activeRoom={activeRoom}
        selectedDate={selectedDate}
        onSaved={refresh}
        onDeleted={refresh}
      />

      {larkSettingsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 px-4">
          <form
            onSubmit={handleSaveLarkSettings}
            className="w-full max-w-lg rounded-xl border border-ed-border bg-ed-surface p-5 shadow-xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-ed-ink">
                  {activeRoom || "当前直播间"}飞书群
                </h2>
                <p className="mt-1 text-sm text-ed-muted">
                  每个直播间单独配置一个群 ID；手动发送时只会发送当前直播间当天排班。
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLarkSettingsOpen(false)}
                className="rounded-md px-2 py-1 text-sm text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink"
              >
                关闭
              </button>
            </div>

            <label className="mt-4 block text-sm font-medium text-ed-ink">
              群 chat_id
            </label>
            <input
              type="text"
              value={larkScheduleChatIdDraft}
              onChange={(e) => setLarkScheduleChatIdDraft(e.target.value)}
              placeholder="例如：oc_xxx"
              className="mt-2 w-full rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
            />
            <p className="mt-2 text-xs text-ed-muted">
              例如 oc_xxx。留空后不能直接发送当前直播间排班，避免误发到默认群。
            </p>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setLarkSettingsOpen(false)}
                className="rounded-lg border border-ed-border px-4 py-2 text-sm text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={savingLarkSettings}
                className="rounded-lg bg-ed-primary px-4 py-2 text-sm font-medium text-white hover:bg-ed-primary/90"
              >
                {savingLarkSettings ? "保存中…" : "保存设置"}
              </button>
            </div>
          </form>
        </div>
      )}

      {helpOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 px-4">
          <div className="w-full max-w-md rounded-xl border border-ed-border bg-ed-surface p-5 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-ed-ink">
                  排班快捷操作
                </h2>
                <p className="mt-1 text-sm text-ed-muted">
                  鼠标优先，键盘只做微调和批量操作。
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                className="rounded-md px-2 py-1 text-sm text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink"
              >
                关闭
              </button>
            </div>
            <div className="mt-4 space-y-2 text-sm text-ed-ink-soft">
              <p>双击空白：新增默认 2 小时班次</p>
              <p>Shift + 拖动空白：新增自定义时长班次</p>
              <p>单击班次：打开编辑面板</p>
              <p>拖动班次：移动排班，上下边拖动可调整时长</p>
              <p>空白拖动：框选多选</p>
              <p>Ctrl/Cmd + 单击班次：选择或取消选择单个时间块</p>
              <p>↑ / ↓：上下移动 30 分钟，Shift + ↑ / ↓：移动 60 分钟</p>
              <p>Ctrl/Cmd + C：复制选中时间块</p>
              <p>Ctrl/Cmd + V：粘贴到当前鼠标位置，后续时间块自动顺延</p>
              <p>Delete / Backspace：删除选中班次</p>
              <p>Ctrl/Cmd + Z：撤销上一次移动或粘贴</p>
            </div>
          </div>
        </div>
      )}
    </Layout>
  );
}

function RoomTab({ room, isActive, onClick, onRename }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(room.name);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim() || name === room.name) {
      setName(room.name);
      setEditing(false);
      return;
    }
    try {
      await api.put(`/api/schedules/rooms/${room.slotIndex}`, { name });
      onRename(name);
      setEditing(false);
    } catch (err) {
      alert(err.message);
      setName(room.name);
      setEditing(false);
    }
  };

  if (editing) {
    return (
      <form onSubmit={handleSubmit} className="inline-block">
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={handleSubmit}
          autoFocus
          className="px-3 py-2 rounded-md text-sm font-medium border border-ed-primary outline-none w-28"
        />
      </form>
    );
  }

  return (
    <button
      onClick={onClick}
      onDoubleClick={() => setEditing(true)}
      className={`px-4 py-2 rounded-md text-sm font-medium transition-colors border ${
        isActive
          ? "bg-ed-primary text-white border-ed-primary"
          : "bg-ed-surface border-ed-border text-ed-ink-soft hover:text-ed-ink"
      }`}
      title="双击改名"
    >
      {room.name}
    </button>
  );
}
