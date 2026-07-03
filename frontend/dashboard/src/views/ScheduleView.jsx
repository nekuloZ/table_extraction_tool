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
  Download,
  Copy,
  Pencil,
  Trash2,
} from "lucide-react";

function saveBlob(blob, filename) {
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.URL.revokeObjectURL(url);
}

export function ScheduleView() {
  const [selectedDate, setSelectedDate] = useState(shanghaiDate());
  const [shareDate, setShareDate] = useState(addDays(selectedDate, 1));
  const [exportMode, setExportMode] = useState("month");
  const [exportMonth, setExportMonth] = useState(selectedDate.slice(0, 7));
  const [exportStartDate, setExportStartDate] = useState(selectedDate);
  const [exportEndDate, setExportEndDate] = useState(selectedDate);
  const [exportRoomScope, setExportRoomScope] = useState("active");
  const {
    rooms,
    streamers,
    operators,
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
  const [shareConfirmOpen, setShareConfirmOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportingSchedule, setExportingSchedule] = useState(false);
  const [exportError, setExportError] = useState(null);
  const [shareFeedback, setShareFeedback] = useState(null);
  const [larkSettingsOpen, setLarkSettingsOpen] = useState(false);
  const [savingLarkSettings, setSavingLarkSettings] = useState(false);
  const [larkScheduleChatIdDraft, setLarkScheduleChatIdDraft] =
    useState("");
  const [undoStack, setUndoStack] = useState([]);
  const [operationFeedback, setOperationFeedback] = useState(null);
  const [contextMenu, setContextMenu] = useState(null);

  const goPreviousWeek = () => setSelectedDate(addDays(selectedDate, -7));
  const goNextWeek = () => setSelectedDate(addDays(selectedDate, 7));
  const goCurrentWeek = () => setSelectedDate(shanghaiDate());

  const showOperationFeedback = (message, mode = "success") => {
    setOperationFeedback({ message, mode });
  };

  const openExportDialog = () => {
    setExportMode("month");
    setExportMonth(selectedDate.slice(0, 7));
    setExportStartDate(currentWeekStart);
    setExportEndDate(addDays(currentWeekStart, 6));
    setExportRoomScope(activeRoom ? "active" : "all");
    setExportError(null);
    setExportOpen(true);
  };

  const handleExportSchedule = async (event) => {
    event.preventDefault();
    if (exportingSchedule) return;
    if (exportMode === "range" && exportEndDate < exportStartDate) {
      setExportError("结束日期不能早于开始日期。");
      return;
    }
    const params = new URLSearchParams();
    params.set("mode", exportMode);
    if (exportMode === "month") {
      params.set("month", exportMonth);
    } else {
      params.set("startDate", exportStartDate);
      params.set("endDate", exportEndDate);
    }
    if (exportRoomScope === "active" && activeRoom) {
      params.set("roomName", activeRoom);
    }
    setExportingSchedule(true);
    setExportError(null);
    try {
      const result = await api.download(
        `/api/schedules/export?${params.toString()}`,
        "直播排班表.xlsx"
      );
      saveBlob(result.blob, result.filename);
      setExportOpen(false);
      showOperationFeedback(`已导出 ${result.filename}`);
    } catch (err) {
      setExportError(err.message || "导出失败，请稍后重试。");
    } finally {
      setExportingSchedule(false);
    }
  };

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
      showOperationFeedback(
        plan.shiftedEntries.length
          ? `已移动 ${ids.length} 条排班，顺延 ${plan.shiftedEntries.length} 条后续排班。`
          : `已移动 ${ids.length} 条排班。`
      );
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
      showOperationFeedback(
        plan.shiftedEntries.length
          ? `已调整时间，顺延 ${plan.shiftedEntries.length} 条后续排班。`
          : "已调整时间。"
      );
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
      if (contextMenu) {
        e.preventDefault();
        setContextMenu(null);
        return;
      }
      if (clipboardTemplate) {
        e.preventDefault();
        setClipboardTemplate(null);
        setPasteAnchor(null);
        return;
      }
      if (selectedIds.size > 0) {
        e.preventDefault();
        setSelectedIds(new Set());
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

  const copyEntriesByIds = (idsInput) => {
    const ids = new Set(Array.from(idsInput || []));
    if (ids.size === 0) return;
    const copied = entries.filter((e) => ids.has(e.id));
    const template = createClipboardTemplate(copied);
    if (!template) return;
    setClipboardTemplate(template);
    setPasteAnchor(null);
    setSelectedIds(new Set());
    showOperationFeedback(`已复制 ${template.count} 个时间块。`);
  };

  const handleCopy = () => {
    copyEntriesByIds(selectedIds);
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
      showOperationFeedback(
        plan.updateEntries.length
          ? `已粘贴 ${plan.createdEntries.length} 个时间块，顺延 ${plan.updateEntries.length} 条后续排班。`
          : `已粘贴 ${plan.createdEntries.length} 个时间块。`
      );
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
      showOperationFeedback("已撤销上一次操作。");
      refresh();
    } catch (err) {
      alert(err.message);
    }
  };

  const deleteEntriesByIds = async (idsInput) => {
    const selected = new Set(Array.from(idsInput || []));
    if (selected.size === 0) return;
    const visibleIds = new Set(entries.map((entry) => entry.id));
    const ids = Array.from(selected).filter((id) => visibleIds.has(id));
    if (!ids.length) {
      setSelectedIds(new Set());
      return;
    }
    if (!window.confirm(`确定删除选中的 ${ids.length} 条排班？`)) return;
    try {
      await Promise.all(ids.map((id) => api.delete(`/api/schedules/${id}`)));
      refresh();
      setSelectedIds(new Set());
      showOperationFeedback(`已删除 ${ids.length} 条排班。`);
    } catch (err) {
      alert(err.message);
    }
  };

  const handleDeleteSelected = async () => {
    await deleteEntriesByIds(selectedIds);
  };

  const contextMenuEntry = contextMenu
    ? entries.find((entry) => String(entry.id) === String(contextMenu.entryId))
    : null;
  const contextMenuIds = contextMenuEntry
    ? selectedIds.has(contextMenuEntry.id)
      ? Array.from(selectedIds)
      : [contextMenuEntry.id]
    : [];

  const handleSegmentContextMenu = (event, segment) => {
    const original = entries.find(
      (entry) => String(entry.id) === String(segment.id)
    );
    if (!original) return;
    const width = 176;
    const height = 132;
    const x = Math.min(event.clientX, window.innerWidth - width - 8);
    const y = Math.min(event.clientY, window.innerHeight - height - 8);
    if (!selectedIds.has(original.id)) {
      setSelectedIds(new Set([original.id]));
    }
    setContextMenu({
      x: Math.max(8, x),
      y: Math.max(8, y),
      entryId: original.id,
    });
  };

  const handleContextEdit = () => {
    if (!contextMenuEntry) return;
    handleEdit(contextMenuEntry);
    setContextMenu(null);
  };

  const handleContextCopy = () => {
    copyEntriesByIds(contextMenuIds);
    setContextMenu(null);
  };

  const handleContextDelete = async () => {
    await deleteEntriesByIds(contextMenuIds);
    setContextMenu(null);
  };

  const openShareConfirm = () => {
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
    setShareDate(addDays(selectedDate, 1));
    setShareFeedback(null);
    setShareConfirmOpen(true);
  };

  const handleShareDaySchedule = async (e) => {
    e.preventDefault();
    if (sharingSchedule) return;
    if (!activeRoom || !activeRoomRecord) {
      setShareFeedback({
        mode: "error",
        message: "请先选择一个直播间。",
      });
      setShareConfirmOpen(false);
      return;
    }
    const chatId = activeRoomChatId.trim();
    if (!chatId) {
      setShareFeedback({
        mode: "error",
        message: `请先配置 ${activeRoom} 的飞书群 chat_id。`,
      });
      setShareConfirmOpen(false);
      setLarkScheduleChatIdDraft("");
      setLarkSettingsOpen(true);
      return;
    }
    setSharingSchedule(true);
    setShareFeedback(null);
    const payload = {
      date: shareDate,
      roomName: activeRoom,
      target: { chatId },
    };
    try {
      const result = await api.post("/api/schedules/share-day", payload);
      setShareConfirmOpen(false);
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

  useEffect(() => {
    if (!operationFeedback) return undefined;
    const timer = window.setTimeout(() => setOperationFeedback(null), 2600);
    return () => window.clearTimeout(timer);
  }, [operationFeedback]);

  useEffect(() => {
    if (!contextMenu) return undefined;
    const close = () => setContextMenu(null);
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [contextMenu]);

  return (
    <Layout>
      <div className="flex min-h-[calc(100vh-7rem)] flex-col md:min-h-[calc(100vh-3.5rem)]">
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
              onClick={openExportDialog}
              disabled={exportingSchedule}
              icon={Download}
            >
              {exportingSchedule ? "导出中…" : "导出 Excel"}
            </Button>
            <Button
              variant="secondary"
              onClick={openShareConfirm}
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
        <div className="min-h-[1080px]">
          {loading ? (
            <div className="flex min-h-[420px] items-center justify-center text-ed-muted">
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
              onSegmentContextMenu={handleSegmentContextMenu}
            />
          )}
        </div>
      </div>

      {operationFeedback && (
        <div
          className={`fixed right-5 bottom-5 z-40 rounded-lg border px-4 py-2 text-sm shadow-lg ${
            operationFeedback.mode === "error"
              ? "border-red-200 bg-red-50 text-red-700"
              : "border-emerald-200 bg-emerald-50 text-emerald-700"
          }`}
        >
          {operationFeedback.message}
        </div>
      )}

      {contextMenu && contextMenuEntry && (
        <div
          className="fixed z-50 w-44 overflow-hidden rounded-lg border border-ed-border bg-ed-surface py-1 text-sm text-ed-ink shadow-xl"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={handleContextEdit}
            className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-ed-surface-soft"
          >
            <Pencil className="h-4 w-4 text-ed-muted" />
            编辑
          </button>
          <button
            type="button"
            onClick={handleContextCopy}
            className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-ed-surface-soft"
          >
            <Copy className="h-4 w-4 text-ed-muted" />
            复制{contextMenuIds.length > 1 ? ` ${contextMenuIds.length} 条` : ""}
          </button>
          <button
            type="button"
            onClick={handleContextDelete}
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-ed-danger hover:bg-red-50"
          >
            <Trash2 className="h-4 w-4" />
            删除{contextMenuIds.length > 1 ? ` ${contextMenuIds.length} 条` : ""}
          </button>
        </div>
      )}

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
        operators={operators}
        activeRoom={activeRoom}
        selectedDate={selectedDate}
        onSaved={refresh}
        onDeleted={refresh}
      />

      {exportOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 px-4">
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="export-schedule-title"
            onSubmit={handleExportSchedule}
            className="w-full max-w-lg rounded-xl border border-ed-border bg-ed-surface p-5 shadow-xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2
                  id="export-schedule-title"
                  className="text-base font-semibold text-ed-ink"
                >
                  导出排班 Excel
                </h2>
                <p className="mt-1 text-sm text-ed-muted">
                  生成包含总览和明细的企业排班表。
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExportOpen(false)}
                disabled={exportingSchedule}
                className="rounded-md px-2 py-1 text-sm text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink disabled:opacity-50"
              >
                关闭
              </button>
            </div>

            {exportError && (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {exportError}
              </div>
            )}

            <div className="mt-4 grid grid-cols-2 gap-2 rounded-lg border border-ed-border bg-ed-surface-soft p-1">
              <button
                type="button"
                onClick={() => setExportMode("month")}
                className={`rounded-md px-3 py-2 text-sm font-medium ${
                  exportMode === "month"
                    ? "bg-ed-primary text-white"
                    : "text-ed-ink-soft hover:bg-ed-surface hover:text-ed-ink"
                }`}
              >
                指定月份
              </button>
              <button
                type="button"
                onClick={() => setExportMode("range")}
                className={`rounded-md px-3 py-2 text-sm font-medium ${
                  exportMode === "range"
                    ? "bg-ed-primary text-white"
                    : "text-ed-ink-soft hover:bg-ed-surface hover:text-ed-ink"
                }`}
              >
                自定义范围
              </button>
            </div>

            {exportMode === "month" ? (
              <div className="mt-4">
                <label
                  htmlFor="schedule-export-month"
                  className="block text-sm font-medium text-ed-ink"
                >
                  导出月份
                </label>
                <input
                  id="schedule-export-month"
                  type="month"
                  value={exportMonth}
                  onChange={(event) => setExportMonth(event.target.value)}
                  className="mt-2 w-full rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
                />
              </div>
            ) : (
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="schedule-export-start"
                    className="block text-sm font-medium text-ed-ink"
                  >
                    开始日期
                  </label>
                  <input
                    id="schedule-export-start"
                    type="date"
                    value={exportStartDate}
                    onChange={(event) =>
                      setExportStartDate(event.target.value)
                    }
                    className="mt-2 w-full rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
                  />
                </div>
                <div>
                  <label
                    htmlFor="schedule-export-end"
                    className="block text-sm font-medium text-ed-ink"
                  >
                    结束日期
                  </label>
                  <input
                    id="schedule-export-end"
                    type="date"
                    value={exportEndDate}
                    onChange={(event) => setExportEndDate(event.target.value)}
                    className="mt-2 w-full rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
                  />
                </div>
              </div>
            )}

            <label
              htmlFor="schedule-export-room-scope"
              className="mt-4 block text-sm font-medium text-ed-ink"
            >
              直播间范围
            </label>
            <select
              id="schedule-export-room-scope"
              value={exportRoomScope}
              onChange={(event) => setExportRoomScope(event.target.value)}
              className="mt-2 w-full rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
            >
              <option value="active">
                当前直播间{activeRoom ? `：${activeRoom}` : ""}
              </option>
              <option value="all">全部直播间</option>
            </select>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setExportOpen(false)}
                disabled={exportingSchedule}
                className="rounded-lg border border-ed-border px-4 py-2 text-sm text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={exportingSchedule}
                className="rounded-lg bg-ed-primary px-4 py-2 text-sm font-medium text-white hover:bg-ed-primary/90 disabled:opacity-60"
              >
                {exportingSchedule ? "导出中…" : "下载 Excel"}
              </button>
            </div>
          </form>
        </div>
      )}

      {shareConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 px-4">
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="share-schedule-title"
            onSubmit={handleShareDaySchedule}
            className="w-full max-w-md rounded-xl border border-ed-border bg-ed-surface p-5 shadow-xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2
                  id="share-schedule-title"
                  className="text-base font-semibold text-ed-ink"
                >
                  发送排班到飞书
                </h2>
                <p className="mt-1 text-sm text-ed-muted">
                  确认日期后，只发送当前直播间对应日期的排班。
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShareConfirmOpen(false)}
                disabled={sharingSchedule}
                className="rounded-md px-2 py-1 text-sm text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink disabled:opacity-50"
              >
                关闭
              </button>
            </div>

            <div className="mt-4 rounded-lg border border-ed-border bg-ed-surface-soft px-3 py-2 text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="text-ed-muted">直播间</span>
                <span className="font-medium text-ed-ink">
                  {activeRoom || "-"}
                </span>
              </div>
              <div className="mt-2 flex items-center justify-between gap-3">
                <span className="text-ed-muted">飞书群</span>
                <span className="font-medium text-ed-ink">
                  {activeRoomChatId ? "已配置" : "未配置"}
                </span>
              </div>
            </div>

            <label
              htmlFor="share-schedule-date"
              className="mt-4 block text-sm font-medium text-ed-ink"
            >
              发送日期
            </label>
            <input
              id="share-schedule-date"
              type="date"
              value={shareDate}
              onChange={(event) => setShareDate(event.target.value)}
              className="mt-2 w-full rounded-lg border border-ed-border bg-ed-surface px-3 py-2 text-sm text-ed-ink outline-none focus:border-ed-primary focus:ring-2 focus:ring-ed-primary/10"
              aria-label="选择发送排班日期"
            />

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShareConfirmOpen(false)}
                disabled={sharingSchedule}
                className="rounded-lg border border-ed-border px-4 py-2 text-sm text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={sharingSchedule}
                className="rounded-lg bg-ed-primary px-4 py-2 text-sm font-medium text-white hover:bg-ed-primary/90 disabled:opacity-60"
              >
                {sharingSchedule ? "发送中…" : "确认发送"}
              </button>
            </div>
          </form>
        </div>
      )}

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
                  每个直播间单独配置一个群 ID；手动发送时会先确认日期，只发送当前直播间对应日期排班。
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
              <p>单击班次：选中时间块</p>
              <p>双击班次：打开编辑面板</p>
              <p>右键班次：编辑、复制或删除</p>
              <p>拖动班次：移动排班，上下边拖动可调整时长</p>
              <p>空白拖动：框选多选</p>
              <p>Ctrl/Cmd + 单击班次：追加或取消选择单个时间块</p>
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
