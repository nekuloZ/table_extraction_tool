import { useEffect } from "react";
import { resolveScheduleKeyboardAction } from "@/schedule/lib/keyboard-shortcuts";

export function useScheduleKeyboardShortcuts({
  selectedIds,
  hasContextMenu,
  hasClipboardTemplate,
  stepMinutes,
  onCopy,
  onPaste,
  onUndo,
  onDeleteSelected,
  onMoveSelected,
  onCloseContextMenu,
  onClearClipboard,
  onClearSelection,
}) {
  useEffect(() => {
    const handleKeyDown = (event) => {
      const action = resolveScheduleKeyboardAction(event, {
        selectedCount: selectedIds.size,
        hasContextMenu,
        hasClipboardTemplate,
        stepMinutes,
      });
      if (!action) return;
      event.preventDefault();

      if (action.type === "copy") {
        onCopy();
      } else if (action.type === "paste") {
        onPaste();
      } else if (action.type === "undo") {
        onUndo();
      } else if (action.type === "closeContextMenu") {
        onCloseContextMenu();
      } else if (action.type === "clearClipboard") {
        onClearClipboard();
      } else if (action.type === "clearSelection") {
        onClearSelection();
      } else if (action.type === "deleteSelected") {
        onDeleteSelected();
      } else if (action.type === "moveSelected") {
        onMoveSelected(action.deltaMinutes);
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [
    selectedIds,
    hasContextMenu,
    hasClipboardTemplate,
    stepMinutes,
    onCopy,
    onPaste,
    onUndo,
    onDeleteSelected,
    onMoveSelected,
    onCloseContextMenu,
    onClearClipboard,
    onClearSelection,
  ]);
}
