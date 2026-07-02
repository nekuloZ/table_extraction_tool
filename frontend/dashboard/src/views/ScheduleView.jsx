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
  createClipboardTemplate,
  createPastePreview,
  reflowMovedEntries,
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

const LARK_SCHEDULE_CHAT_ID_STORAGE_KEY =
  "table-extraction:lark-schedule-chat-id";

function readStoredLarkScheduleChatId() {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(LARK_SCHEDULE_CHAT_ID_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

function saveStoredLarkScheduleChatId(value) {
  if (typeof window === "undefined") return;
  try {
    const nextValue = String(value || "").trim();
    if (nextValue) {
      window.localStorage.setItem(LARK_SCHEDULE_CHAT_ID_STORAGE_KEY, nextValue);
    } else {
      window.localStorage.removeItem(LARK_SCHEDULE_CHAT_ID_STORAGE_KEY);
    }
  } catch {
    // localStorage 可能被浏览器策略禁用；不阻断发送动作。
  }
}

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
  } = useSchedules(selectedDate);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingShift, setEditingShift] = useState(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [clipboardTemplate, setClipboardTemplate] = useState(null);
  const [lockedAnchor, setLockedAnchor] = useState(null);
  const [pastePreview, setPastePreview] = useState(null);
  const [pasteError, setPasteError] = useState(null);
  const [savingPaste, setSavingPaste] = useState(false);
  const [sharingSchedule, setSharingSchedule] = useState(false);
  const [shareFeedback, setShareFeedback] = useState(null);
  const [larkSettingsOpen, setLarkSettingsOpen] = useState(false);
  const [larkScheduleChatId, setLarkScheduleChatId] = useState(
    readStoredLarkScheduleChatId
  );
  const [larkScheduleChatIdDraft, setLarkScheduleChatIdDraft] = useState(
    larkScheduleChatId
  );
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
      if (pastePreview) {
        e.preventDefault();
        handleCancelPastePreview();
        return;
      }
      if (lockedAnchor) {
        e.preventDefault();
        setLockedAnchor(null);
        return;
      }
    }
    if (e.key === "Enter" && pastePreview) {
      e.preventDefault();
      handleConfirmPaste();
      return;
    }

    if (selectedIds.size === 0) return;
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      handleDeleteSelected();
      return;
    }
    const step = e.shiftKey ? 60 : 5;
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
    setClipboardTemplate(createClipboardTemplate(copied));
    setPastePreview(null);
    setPasteError(null);
  };

  const handlePaste = () => {
    if (!clipboardTemplate) return;
    if (!lockedAnchor) {
      alert("请先单击空白时间点锁定蓝色粘贴起点");
      return;
    }
    const preview = createPastePreview(clipboardTemplate, lockedAnchor, {
      roomName: activeRoom,
      existingEntries: entries,
    });
    setPastePreview(preview);
    setPasteError(
      preview.hasConflict ? "预览与已有排班重叠，请重新选择锚点。" : null
    );
  };

  const handleCancelPastePreview = () => {
    setPastePreview(null);
    setPasteError(null);
  };

  const handleConfirmPaste = async () => {
    if (!pastePreview || pastePreview.hasConflict || savingPaste) return;
    const created = [];
    setSavingPaste(true);
    setPasteError(null);
    try {
      for (const entry of pastePreview.entries) {
        const { previewKey, conflicts, hasConflict, ...payload } = entry;
        const result = await api.post("/api/schedules", payload);
        created.push(result);
      }
      setUndoStack((prev) => [
        ...prev,
        { type: "paste", ids: created.map((c) => c.data.id) },
      ]);
      await refresh();
      setSelectedIds(new Set(created.map((c) => c.data.id)));
      setPastePreview(null);
    } catch (err) {
      await Promise.allSettled(
        created.map((item) => api.delete(`/api/schedules/${item.data.id}`))
      );
      setPasteError(err.message || "粘贴失败，已回滚已创建排班。");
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
    setSharingSchedule(true);
    setShareFeedback(null);
    const chatId = larkScheduleChatId.trim();
    const payload = { date: selectedDate };
    if (chatId) {
      payload.target = { chatId };
    }
    try {
      const result = await api.post("/api/schedules/share-day", payload);
      setShareFeedback({
        mode: "success",
        message: `已发送 ${result.data.date} 排班到飞书，共 ${result.data.count} 条。`,
      });
    } catch (err) {
      setShareFeedback({
        mode: "error",
        message:
          err.message ||
          "发送飞书失败，请检查页面群 chat_id，以及服务端 LARK_APP_ID / LARK_APP_SECRET。",
      });
    } finally {
      setSharingSchedule(false);
    }
  };

  const openLarkSettings = () => {
    setLarkScheduleChatIdDraft(larkScheduleChatId);
    setLarkSettingsOpen(true);
  };

  const handleSaveLarkSettings = (e) => {
    e.preventDefault();
    const nextChatId = larkScheduleChatIdDraft.trim();
    setLarkScheduleChatId(nextChatId);
    saveStoredLarkScheduleChatId(nextChatId);
    setLarkSettingsOpen(false);
    setShareFeedback({
      mode: "success",
      message: nextChatId
        ? "飞书群 chat_id 已保存到当前浏览器。"
        : "已清空页面群 chat_id，将使用服务端默认配置。",
    });
  };

  useEffect(() => {
    const listener = (e) => handleKeyDown(e);
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, [handleKeyDown]);

  useEffect(() => {
    setSelectedIds(new Set());
    setLockedAnchor(null);
    setPastePreview(null);
    setPasteError(null);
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
                ? `${currentWeekStart} 起 · ${activeRoom} · 共 ${entries.length} 条排班`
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
              {sharingSchedule ? "发送中…" : "发送当天排班"}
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
              selectedIds={selectedIds}
              onSelect={setSelectedIds}
              clipboardTemplate={clipboardTemplate}
              lockedAnchor={lockedAnchor}
              pastePreview={pastePreview}
              onAnchorChange={(anchor) => {
                setLockedAnchor(anchor);
                setPastePreview(null);
                setPasteError(null);
              }}
            />
          )}
        </div>
      </div>

      {clipboardTemplate && !pastePreview && (
        <div className="fixed bottom-5 left-1/2 z-40 flex -translate-x-1/2 flex-wrap items-center gap-3 rounded-full border border-ed-border bg-ed-surface px-4 py-2 text-sm text-ed-ink shadow-lg">
          <span>
            已复制 {clipboardTemplate.count} 个时间块
            {lockedAnchor
              ? ` · 粘贴起点 ${lockedAnchor.date.slice(5)} ${minuteLabel(
                  lockedAnchor.minute
                )}`
              : " · 单击空白时间点锁定粘贴起点"}
          </span>
          <button
            type="button"
            onClick={() => {
              setClipboardTemplate(null);
              setLockedAnchor(null);
              setPastePreview(null);
              setPasteError(null);
            }}
            className="text-ed-muted hover:text-ed-ink"
          >
            取消复制
          </button>
        </div>
      )}

      {pastePreview && (
        <div
          className={`fixed bottom-5 left-1/2 z-40 flex -translate-x-1/2 flex-wrap items-center gap-3 rounded-xl border px-4 py-3 text-sm shadow-lg ${
            pastePreview.hasConflict
              ? "border-red-200 bg-red-50 text-red-700"
              : "border-ed-accent/30 bg-ed-surface text-ed-ink"
          }`}
        >
          <span>
            将粘贴 {pastePreview.count} 个时间块到{" "}
            {pastePreview.anchor.date.slice(5)}{" "}
            {minuteLabel(pastePreview.anchor.minute)}
          </span>
          {pasteError && <span className="text-xs">{pasteError}</span>}
          <button
            type="button"
            onClick={handleConfirmPaste}
            disabled={pastePreview.hasConflict || savingPaste}
            className="rounded-md bg-ed-primary px-3 py-1.5 font-medium text-white disabled:cursor-not-allowed disabled:bg-ed-muted"
          >
            {savingPaste ? "保存中…" : "确认粘贴"}
          </button>
          <button
            type="button"
            onClick={handleCancelPastePreview}
            className="text-ed-muted hover:text-ed-ink"
          >
            取消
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
                  飞书发送设置
                </h2>
                <p className="mt-1 text-sm text-ed-muted">
                  这里只保存排班消息的接收群，App ID/Secret 仍由服务端环境变量管理。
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
              飞书群 chat_id
            </label>
            <input
              type="text"
              value={larkScheduleChatIdDraft}
              onChange={(e) => setLarkScheduleChatIdDraft(e.target.value)}
              placeholder="例如：oc_xxx"
              className="mt-2 w-full rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
            />
            <p className="mt-2 text-xs text-ed-muted">
              留空时使用服务端默认的 LARK_SCHEDULE_CHAT_ID；填写后当前浏览器会优先使用这个群。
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
                className="rounded-lg bg-ed-primary px-4 py-2 text-sm font-medium text-white hover:bg-ed-primary/90"
              >
                保存设置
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
              <p>拖动班次：移动排班</p>
              <p>空白拖动：框选多选</p>
              <p>↑ / ↓：上下微调 5 分钟，Shift + ↑ / ↓：微调 60 分钟</p>
              <p>Ctrl/Cmd + C：复制选中时间块</p>
              <p>单击空白时间点：锁定蓝色粘贴起点</p>
              <p>Ctrl/Cmd + V：生成粘贴预览，Enter 确认，Esc 取消</p>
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
