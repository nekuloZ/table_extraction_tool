const DEFAULT_NAVIGATION_STATE = Object.freeze({
  source: "",
  room: "",
  sort: Object.freeze({ key: "", direction: "asc" }),
  expandedKeys: Object.freeze([]),
  scrollTop: 0,
});

function normalizeString(value) {
  return typeof value === "string" ? value : "";
}

function normalizeSort(value) {
  const sort = value && typeof value === "object" ? value : {};
  return {
    key: normalizeString(sort.key),
    direction: sort.direction === "desc" ? "desc" : "asc",
  };
}

function normalizeExpandedKeys(value) {
  const values = value instanceof Set ? [...value] : Array.isArray(value) ? value : [];
  return [...new Set(values.filter((item) => typeof item === "string" || typeof item === "number").map(String))].sort();
}

function normalizeScrollTop(value) {
  const scrollTop = Number(value);
  return Number.isFinite(scrollTop) && scrollTop >= 0 ? scrollTop : 0;
}

function normalizeState(value) {
  const state = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return {
    source: normalizeString(state.source),
    room: normalizeString(state.room),
    sort: normalizeSort(state.sort),
    expandedKeys: normalizeExpandedKeys(state.expandedKeys ?? state.expandedRowKeys),
    scrollTop: normalizeScrollTop(state.scrollTop),
  };
}

export function serializeComparisonNavigationState(value) {
  return JSON.stringify(normalizeState(restoreComparisonNavigationState(value)));
}

export function restoreComparisonNavigationState(value) {
  let parsed = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      parsed = null;
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      source: DEFAULT_NAVIGATION_STATE.source,
      room: DEFAULT_NAVIGATION_STATE.room,
      sort: { ...DEFAULT_NAVIGATION_STATE.sort },
      expandedKeys: [...DEFAULT_NAVIGATION_STATE.expandedKeys],
      scrollTop: DEFAULT_NAVIGATION_STATE.scrollTop,
    };
  }
  return normalizeState(parsed);
}

export function comparisonDomToken(value) {
  return encodeURIComponent(String(value));
}

export function comparisonRowDomId(rowKey) {
  return "comparison-row-" + comparisonDomToken(rowKey);
}

export function comparisonRowGroupId(rowKey) {
  return "comparison-row-group-" + comparisonDomToken(rowKey);
}

function hasUsableRowKey(value) {
  return value !== undefined && value !== null && value !== "";
}

export function resolveComparisonRowKey(row, customKey) {
  if (hasUsableRowKey(customKey)) return String(customKey);
  const rowKey =
    row !== null && (typeof row === "object" || typeof row === "function")
      ? hasUsableRowKey(row.key)
        ? row.key
        : row.id
      : undefined;
  if (hasUsableRowKey(rowKey)) return String(rowKey);
  throw new TypeError(
    "Comparison DataTable primitive or keyless rows without a non-empty key/id require getRowKey(row, context)"
  );
}

export function createComparisonRowKeyResolver() {
  return (row, context = {}) => {
    const customKey =
      context && Object.prototype.hasOwnProperty.call(context, "rowKey")
        ? context.rowKey
        : context && typeof context.getRowKey === "function"
        ? context.getRowKey(row, context)
        : undefined;
    return resolveComparisonRowKey(row, customKey);
  };
}

export function assertUniqueComparisonRowKeys(entries) {
  const seenKeys = new Set();
  for (const entry of entries || []) {
    const rowKey = String(entry?.rowKey);
    if (seenKeys.has(rowKey)) {
      throw new TypeError(
        `duplicate key "${rowKey}": key/id/getRowKey must be unique`
      );
    }
    seenKeys.add(rowKey);
  }
  return entries;
}

export function comparisonAriaSort(canSort, isSorted, sortDirection) {
  if (!canSort) return undefined;
  if (!isSorted) return "none";
  return sortDirection === "asc" ? "ascending" : "descending";
}

export function resolveComparisonAnomalyActivation({
  entry,
  subRows = [],
  getRowKey,
}) {
  const safeSubRows = Array.isArray(subRows) ? subRows : [];
  const firstAnomalyRow =
    entry.depth > 0
      ? entry.row
      : safeSubRows.find((row) => row?.isAnomaly) ||
        (entry.row?.isAnomaly ? entry.row : null);
  if (!firstAnomalyRow) return null;

  const anomalyIndex = safeSubRows.indexOf(firstAnomalyRow);
  const isChildTarget = entry.depth === 0 && firstAnomalyRow !== entry.row;
  const fallbackKey = String(entry.rowKey) + "-" + anomalyIndex;
  const resolvedChildKey =
    typeof getRowKey === "function"
      ? getRowKey(firstAnomalyRow, {
          depth: 1,
          rowIndex: entry.rowIndex,
          subIndex: anomalyIndex,
          parentRow: entry.row,
          parentKey: entry.rowKey,
        })
      : firstAnomalyRow?.key ?? firstAnomalyRow?.id ?? fallbackKey;

  return {
    row: entry.row,
    firstAnomalyRow,
    rowKey: entry.rowKey,
    targetRowKey: String(
      isChildTarget ? resolvedChildKey ?? fallbackKey : entry.rowKey
    ),
    requiresExpansion: isChildTarget && !entry.expanded,
  };
}

export function completeComparisonAnomalyActivation(
  request,
  rowRefs,
  onAnomalyActivate
) {
  const target = rowRefs?.get?.(String(request?.targetRowKey));
  if (!target) return false;
  target.focus();
  onAnomalyActivate?.({
    row: request.row,
    firstAnomalyRow: request.firstAnomalyRow,
    rowKey: request.rowKey,
  });
  return true;
}

export function handleComparisonSortKeyDown(event, canSort, onSort, sortKey) {
  if (!canSort || (event?.key !== "Enter" && event?.key !== " ")) return false;
  event.preventDefault?.();
  onSort?.(sortKey);
  return true;
}

export function focusComparisonSettingsDialog(dialogRef) {
  const dialog = dialogRef?.current;
  if (!dialog) return false;
  dialog.focus();
  return true;
}

export function isComparisonSettingsOutsidePointer(container, target) {
  if (!container || !target || typeof container.contains !== "function") {
    return false;
  }
  return !container.contains(target);
}

export function handleComparisonSettingsKeyDown(event, closeSettings) {
  if (event?.key !== "Escape") return false;
  event.stopPropagation?.();
  closeSettings?.();
  return true;
}
