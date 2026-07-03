export function isEditableKeyboardTarget(target) {
  if (!target) return false;
  return (
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    target.isContentEditable
  );
}

export function resolveScheduleKeyboardAction(
  event,
  {
    selectedCount = 0,
    hasContextMenu = false,
    hasClipboardTemplate = false,
    stepMinutes = 30,
  } = {}
) {
  if (event.repeat || isEditableKeyboardTarget(event.target)) return null;

  const key = String(event.key || "");
  const isCtrl = event.ctrlKey || event.metaKey;

  if (isCtrl && key.toLowerCase() === "c") {
    return { type: "copy" };
  }
  if (isCtrl && key.toLowerCase() === "v") {
    return { type: "paste" };
  }
  if (isCtrl && key.toLowerCase() === "z") {
    return { type: "undo" };
  }
  if (key === "Escape") {
    if (hasContextMenu) return { type: "closeContextMenu" };
    if (hasClipboardTemplate) return { type: "clearClipboard" };
    if (selectedCount > 0) return { type: "clearSelection" };
    return null;
  }

  if (selectedCount <= 0) return null;
  if (key === "Delete" || key === "Backspace") {
    return { type: "deleteSelected" };
  }

  const step = event.shiftKey ? 60 : stepMinutes;
  if (key === "ArrowUp") {
    return { type: "moveSelected", deltaMinutes: -step };
  }
  if (key === "ArrowDown") {
    return { type: "moveSelected", deltaMinutes: step };
  }

  return null;
}
