import { useCallback, useEffect, useMemo } from "react";

function orderedSheets(sheets = []) {
  return [...sheets].sort(
    (left, right) =>
      Number(left.startMinute || 0) - Number(right.startMinute || 0) ||
      String(left.roomName || "").localeCompare(String(right.roomName || ""), "zh-CN") ||
      Number(left.id || 0) - Number(right.id || 0)
  );
}

export function findNextActionableSheet(sheets = [], selectedId) {
  const items = orderedSheets(sheets);
  const selectedIndex = items.findIndex(
    (sheet) => Number(sheet.id) === Number(selectedId)
  );
  return (
    items.slice(selectedIndex >= 0 ? selectedIndex + 1 : 0).find((sheet) =>
      !sheet.isScheduleOrphaned &&
      !["completed", "not_started", "waiting_predecessor"].includes(sheet.status)
    ) || null
  );
}

function isTypingTarget(target) {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      "input, textarea, select, [contenteditable='true'], [role='dialog'], [data-sheet-navigation-disabled='true']"
    )
  );
}

export function useSheetNavigation({ sheets = [], selectedId, onSelect, disabled = false }) {
  const items = useMemo(() => orderedSheets(sheets), [sheets]);
  const index = items.findIndex((sheet) => Number(sheet.id) === Number(selectedId));

  const goTo = useCallback(
    (nextIndex) => {
      if (disabled || nextIndex < 0 || nextIndex >= items.length) return;
      onSelect?.(items[nextIndex].id);
    },
    [disabled, items, onSelect]
  );

  const previous = useCallback(() => goTo(index - 1), [goTo, index]);
  const next = useCallback(() => goTo(index + 1), [goTo, index]);
  const nextActionable = useMemo(
    () => findNextActionableSheet(items, selectedId),
    [items, selectedId]
  );
  const goNextActionable = useCallback(() => {
    if (disabled || !nextActionable) return false;
    onSelect?.(nextActionable.id);
    return true;
  }, [disabled, nextActionable, onSelect]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (
        disabled ||
        event.defaultPrevented ||
        !event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        isTypingTarget(event.target)
      ) {
        return;
      }
      if (event.key === "ArrowUp" && index > 0) {
        event.preventDefault();
        previous();
      }
      if (event.key === "ArrowDown" && index >= 0 && index < items.length - 1) {
        event.preventDefault();
        next();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [disabled, index, items.length, next, previous]);

  return {
    index,
    total: items.length,
    canGoPrevious: !disabled && index > 0,
    canGoNext: !disabled && index >= 0 && index < items.length - 1,
    goPrevious: previous,
    goNext: next,
    nextActionable,
    canGoNextActionable: !disabled && Boolean(nextActionable),
    goNextActionable,
  };
}
