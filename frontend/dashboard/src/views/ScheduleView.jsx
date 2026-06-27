import { useState, useEffect, useRef } from "react";
import { Layout } from "@/components/Layout";
import { useSchedules } from "@/schedule/hooks/useSchedules";
import { TimelineGrid } from "@/schedule/components/TimelineGrid";
import { ShiftEditor } from "@/schedule/components/ShiftEditor";
import {
  shanghaiDate,
  addDays,
  weekStart,
  minuteToInput,
  inputToMinute,
} from "@/lib/date";
import {
  moveEntriesInWeek,
  copyEntriesToDayOffset,
  copyEntriesToDate,
} from "@/lib/timeline";
import { api } from "@/api";
import { Button } from "@tremor/react";
import { ChevronLeft, ChevronRight, Calendar, Plus, Copy } from "lucide-react";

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
  const [copyingWeek, setCopyingWeek] = useState(false);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [clipboard, setClipboard] = useState([]);
  const [undoStack, setUndoStack] = useState([]);
  const keyboardTargetRef = useRef(null);
  const pasteTargetRef = useRef({ dayIndex: null });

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
    setEditingShift({
      ...original,
      startMinute: segment.isFirstSegment
        ? original.startMinute
        : segment.startMinute,
      endMinute: segment.isLastSegment
        ? original.endMinute
        : segment.endMinute,
    });
    setEditorOpen(true);
  };

  const handleCopyPreviousWeek = async () => {
    const previousStart = addDays(currentWeekStart, -7);
    setCopyingWeek(true);
    try {
      await api.post("/api/schedules/copy-week", {
        sourceStart: previousStart,
        targetStart: currentWeekStart,
      });
      refresh();
    } catch (err) {
      alert(err.message);
    } finally {
      setCopyingWeek(false);
    }
  };

  const handleMove = async (ids, deltaMinutes, deltaDays) => {
    const targets = entries.filter((e) => ids.includes(e.id));
    if (!targets.length) return;
    const before = JSON.parse(JSON.stringify(targets));
    const moved = moveEntriesInWeek(targets, deltaMinutes, deltaDays);
    try {
      await Promise.all(
        moved.map((entry) => api.put(`/api/schedules/${entry.id}`, entry))
      );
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
    setClipboard(copied);
  };

  const handlePaste = async () => {
    if (clipboard.length === 0) return;
    const targetDayIndex = pasteTargetRef.current.dayIndex;
    if (targetDayIndex == null) {
      alert("请把鼠标移到目标列再按 Ctrl+V");
      return;
    }
    const targetDate = addDays(currentWeekStart, targetDayIndex);
    const pasted = copyEntriesToDate(clipboard, targetDate);
    try {
      const created = await Promise.all(
        pasted.map((entry) => api.post("/api/schedules", entry))
      );
      setUndoStack((prev) => [
        ...prev,
        { type: "paste", ids: created.map((c) => c.data.id) },
      ]);
      refresh();
      setSelectedIds(new Set());
    } catch (err) {
      alert(err.message);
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
    if (!window.confirm(`确定删除选中的 ${selectedIds.size} 条排班？`)) return;
    try {
      await Promise.all(
        Array.from(selectedIds).map((id) => api.delete(`/api/schedules/${id}`))
      );
      refresh();
      setSelectedIds(new Set());
    } catch (err) {
      alert(err.message);
    }
  };

  useEffect(() => {
    const listener = (e) => handleKeyDown(e);
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, [handleKeyDown]);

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
              onClick={handleCopyPreviousWeek}
              icon={Copy}
              loading={copyingWeek}
            >
              复制上周
            </Button>
            <Button onClick={() => handleOpenNew()} icon={Plus}>
              新增
            </Button>
          </div>
        </header>

        {error && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {selectedIds.size > 0 && (
          <div className="mb-3 md:mb-4 flex flex-wrap items-center gap-2 md:gap-3 px-3 md:px-4 py-2 rounded-lg bg-ed-primary/10 text-sm text-ed-primary">
            <span>已选中 {selectedIds.size} 条排班</span>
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

        <div className="mb-3 md:mb-4 text-xs text-ed-muted leading-relaxed">
          双击空白新建 · Shift+拖动自定义时长 · 拖动班次 · 框选多选 · ↑↓ 微调 · Ctrl+C 复制、移入目标列后 Ctrl+V 粘贴、Ctrl+Z 撤销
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
              clipboard={clipboard}
              pasteTargetRef={pasteTargetRef}
            />
          )}
        </div>
      </div>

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
