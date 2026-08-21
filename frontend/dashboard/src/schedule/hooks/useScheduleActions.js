import { useEffect, useState } from "react";
import { api } from "@/api";
import { scheduleRecovery } from "@/lib/api-recovery";
import { useScheduleKeyboardShortcuts } from "@/schedule/hooks/useScheduleKeyboardShortcuts";
import {
  SNAP_MINUTES as SCHEDULE_TIME_STEP_MINUTES,
  createClipboardTemplate,
  reflowMovedEntries,
  reflowCopiedEntries,
  reflowResizedEntry,
} from "@/lib/timeline";

function cloneEntries(entries) {
  return JSON.parse(JSON.stringify(entries));
}

async function saveScheduleOperation(payload) {
  const result = await api.post("/api/schedules/operations", payload);
  return result.data;
}

async function saveChangedEntries(plan) {
  return saveScheduleOperation({ updates: plan.entries || [] });
}

function beforeWithSavedRevisions(before, updated) {
  const revisions = new Map((updated || []).map((entry) => [entry.id, entry.revision]));
  return before.map((entry) => ({
    ...entry,
    revision: revisions.get(entry.id) ?? entry.revision,
  }));
}

function stripPreviewFields(entry) {
  const { previewKey, previewKind, conflicts, hasConflict, ...payload } = entry;
  return payload;
}

export function useScheduleActions({
  entries,
  activeRoom,
  currentWeekStart,
  refresh,
}) {
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingShift, setEditingShift] = useState(null);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [clipboardTemplate, setClipboardTemplate] = useState(null);
  const [pasteAnchor, setPasteAnchor] = useState(null);
  const [savingPaste, setSavingPaste] = useState(false);
  const [undoStack, setUndoStack] = useState([]);
  const [operationFeedback, setOperationFeedback] = useState(null);
  const [contextMenu, setContextMenu] = useState(null);

  const showOperationFeedback = (message, mode = "success") => {
    setOperationFeedback({ message, mode });
  };

  const recoverScheduleOperation = async (error) => {
    const recovery = scheduleRecovery(error);
    showOperationFeedback(recovery.message, "error");
    if (recovery.action === "refresh") {
      await refresh({ silent: true });
    }
    return recovery;
  };

  const hasLockedEntry = (idsInput) => {
    const ids = new Set(Array.from(idsInput || []).map(String));
    const locked = entries.filter(
      (entry) => ids.has(String(entry.id)) && entry.isLocked
    );
    if (!locked.length) return false;
    showOperationFeedback("已开播的场次不能修改排班；请在直播数据单调整实际时间。", "error");
    return true;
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
        notes: preset.notes || "",
      });
    } else {
      setEditingShift(null);
    }
    setEditorOpen(true);
  };

  const handleEdit = (segment) => {
    const original = entries.find((entry) => entry.id === segment.id);
    if (!original) return;
    setEditingShift(original);
    setEditorOpen(true);
  };

  const handleMove = async (ids, deltaMinutes, deltaDays) => {
    if (hasLockedEntry(ids)) return;
    const plan = reflowMovedEntries(entries, ids, deltaMinutes, deltaDays);
    if (!plan.entries.length) return;
    if (hasLockedEntry(plan.entries.map((entry) => entry.id))) return;
    const affectedIds = new Set(plan.entries.map((entry) => entry.id));
    const before = cloneEntries(
      entries.filter((entry) => affectedIds.has(entry.id))
    );
    try {
      const result = await saveChangedEntries(plan);
      setUndoStack((prev) => [
        ...prev,
        {
          type: "move",
          before: beforeWithSavedRevisions(before, result.updated),
        },
      ]);
      showOperationFeedback(
        plan.shiftedEntries.length
          ? `已移动 ${ids.length} 条排班，顺延 ${plan.shiftedEntries.length} 条后续排班。`
          : `已移动 ${ids.length} 条排班。`
      );
      refresh();
      setSelectedIds(new Set());
    } catch (err) {
      const recovery = await recoverScheduleOperation(err);
      if (plan.shiftedEntries.length && recovery.code === "UNKNOWN") {
        showOperationFeedback(
          `${recovery.message} 自动顺延未保存，请核对周边排班。`,
          "error"
        );
      }
    }
  };

  const handleResize = async (id, resizedEntry) => {
    if (hasLockedEntry([id])) return;
    const plan = reflowResizedEntry(entries, id, resizedEntry);
    if (!plan.entries.length) return;
    if (hasLockedEntry(plan.entries.map((entry) => entry.id))) return;
    const affectedIds = new Set(plan.entries.map((entry) => entry.id));
    const before = cloneEntries(
      entries.filter((entry) => affectedIds.has(entry.id))
    );
    try {
      const result = await saveChangedEntries(plan);
      setUndoStack((prev) => [
        ...prev,
        {
          type: "resize",
          before: beforeWithSavedRevisions(before, result.updated),
        },
      ]);
      showOperationFeedback(
        plan.shiftedEntries.length
          ? `已调整时间，顺延 ${plan.shiftedEntries.length} 条后续排班。`
          : "已调整时间。"
      );
      refresh();
      setSelectedIds(new Set());
    } catch (err) {
      await recoverScheduleOperation(err);
    }
  };
  const copyEntriesByIds = (idsInput) => {
    const ids = new Set(Array.from(idsInput || []));
    if (ids.size === 0) return;
    const copied = entries.filter((entry) => ids.has(entry.id));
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

  const handlePaste = async (anchorOverride = null) => {
    if (!clipboardTemplate) return;
    const targetAnchor = anchorOverride || pasteAnchor;
    if (!targetAnchor) {
      showOperationFeedback("请先把鼠标移到要粘贴的空白时间点。", "error");
      return;
    }
    const plan = reflowCopiedEntries(clipboardTemplate, targetAnchor, entries, {
      roomName: activeRoom,
    });
    if (plan.blockedReason === "target_occupied") {
      showOperationFeedback("鼠标位置已有排班，不能粘贴到时间块内部。", "error");
      return;
    }
    if (plan.blockedReason || savingPaste) return;
    if (hasLockedEntry(plan.updateEntries.map((entry) => entry.id))) return;
    setSavingPaste(true);
    const before = cloneEntries(
      entries.filter((entry) =>
        plan.updateEntries.some(
          (updated) => String(updated.id) === String(entry.id)
        )
      )
    );
    try {
      const result = await saveScheduleOperation({
        updates: plan.updateEntries,
        creates: plan.createdEntries.map(stripPreviewFields),
      });
      setUndoStack((prev) => [
        ...prev,
        {
          type: "paste",
          created: result.created,
          before: beforeWithSavedRevisions(before, result.updated),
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
      await recoverScheduleOperation(err);
    } finally {
      setSavingPaste(false);
    }
  };

  const handleUndo = async () => {
    if (undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1];
    if (hasLockedEntry((last.before || []).map((entry) => entry.id))) return;
    try {
      if (last.type === "paste") {
        await saveScheduleOperation({
          deletes: (last.created || []).map(({ id, revision }) => ({ id, revision })),
          updates: last.before || [],
        });
      } else if (["move", "resize"].includes(last.type) && last.before) {
        await saveScheduleOperation({ updates: last.before });
      }
      setUndoStack((prev) => prev.slice(0, -1));
      showOperationFeedback("已撤销上一次操作。");
      refresh();
    } catch (err) {
      await recoverScheduleOperation(err);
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
    if (hasLockedEntry(ids)) return;
    if (!window.confirm(`确定删除选中的 ${ids.length} 条排班？`)) return;
    try {
      await saveScheduleOperation({
        deletes: entries
          .filter((entry) => ids.includes(entry.id))
          .map(({ id, revision }) => ({ id, revision })),
      });
      refresh();
      setSelectedIds(new Set());
      showOperationFeedback(`已删除 ${ids.length} 条排班。`);
    } catch (err) {
      await recoverScheduleOperation(err);
    }
  };

  const handleDeleteSelected = async () => {
    await deleteEntriesByIds(selectedIds);
  };

  useScheduleKeyboardShortcuts({
    selectedIds,
    hasContextMenu: Boolean(contextMenu),
    hasClipboardTemplate: Boolean(clipboardTemplate),
    stepMinutes: SCHEDULE_TIME_STEP_MINUTES,
    onCopy: handleCopy,
    onPaste: handlePaste,
    onUndo: handleUndo,
    onDeleteSelected: handleDeleteSelected,
    onMoveSelected: (deltaMinutes) =>
      handleMove(Array.from(selectedIds), deltaMinutes, 0),
    onCloseContextMenu: () => setContextMenu(null),
    onClearClipboard: () => {
      setClipboardTemplate(null);
      setPasteAnchor(null);
    },
    onClearSelection: () => setSelectedIds(new Set()),
  });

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
    const width = original.isLocked ? 208 : 176;
    const height = 132;
    const x = Math.min(event.clientX, window.innerWidth - width - 8);
    const y = Math.min(event.clientY, window.innerHeight - height - 8);
    if (!selectedIds.has(original.id)) {
      setSelectedIds(new Set([original.id]));
    }
    setContextMenu({
      type: "entry",
      x: Math.max(8, x),
      y: Math.max(8, y),
      entryId: original.id,
    });
  };

  const handleDayContextMenu = (event, anchor) => {
    if (!clipboardTemplate || !anchor) return;
    const width = 176;
    const height = 52;
    const x = Math.min(event.clientX, window.innerWidth - width - 8);
    const y = Math.min(event.clientY, window.innerHeight - height - 8);
    setPasteAnchor(anchor);
    setContextMenu({
      type: "paste",
      x: Math.max(8, x),
      y: Math.max(8, y),
      anchor,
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

  const handleContextCancel = async () => {
    const entry = contextMenuEntry;
    setContextMenu(null);
    if (!entry?.isLocked) return;
    const confirmed = window.confirm(
      "确定取消本场（请假）吗？排班会从当前排班和中控计算中移除；关联直播数据单及其千川子数据单会统一冻结为未开播，仅保留后端审计，不能再上传、修改或恢复。"
    );
    if (!confirmed) return;
    try {
      await api.post(`/api/schedules/${entry.id}/cancel`, {
        revision: entry.revision,
      });
      await refresh();
      setSelectedIds(new Set());
      showOperationFeedback("已取消本场；关联直播数据单及其千川子数据单已冻结为未开播。");
    } catch (error) {
      await recoverScheduleOperation(error);
    }
  };

  const handleContextPaste = async () => {
    if (!contextMenu?.anchor) return;
    const anchor = contextMenu.anchor;
    setContextMenu(null);
    await handlePaste(anchor);
  };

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
    if (!contextMenu) return undefined;
    const close = () => setContextMenu(null);
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [contextMenu]);

  return {
    editorOpen,
    setEditorOpen,
    editingShift,
    selectedIds,
    setSelectedIds,
    clipboardTemplate,
    setClipboardTemplate,
    pasteAnchor,
    setPasteAnchor,
    savingPaste,
    operationFeedback,
    showOperationFeedback,
    clearOperationFeedback: () => setOperationFeedback(null),
    contextMenu,
    contextMenuEntry,
    contextMenuIds,
    handleOpenNew,
    handleEdit,
    handleMove,
    handleResize,
    handleSegmentContextMenu,
    handleDayContextMenu,
    handleContextEdit,
    handleContextCopy,
    handleContextDelete,
    handleContextCancel,
    handleContextPaste,
  };
}
