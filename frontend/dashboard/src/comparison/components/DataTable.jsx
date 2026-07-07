import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, GripVertical, Pin, RotateCcw, Settings2 } from "lucide-react";

const DEFAULT_COLUMN_WIDTH = 124;
const STORAGE_PREFIX = "live-comparison.table";

function toSortableValue(value) {
  if (value === null || value === undefined || value === "") {
    return { type: "empty", value: null };
  }

  const number = Number(value);
  if (Number.isFinite(number)) {
    return { type: "number", value: number };
  }

  if (typeof value === "string") {
    const timestamp = Date.parse(value);
    if (Number.isFinite(timestamp) && /^\d{4}-\d{2}-\d{2}/.test(value)) {
      return { type: "number", value: timestamp };
    }
    return { type: "text", value: value.toLowerCase() };
  }

  return { type: "text", value: String(value).toLowerCase() };
}

function sortRows(rows, columns, sortKey, sortDirection) {
  if (!sortKey) return rows;
  const sortColumn = columns.find((col) => col.key === sortKey);
  const getSortValue =
    typeof sortColumn?.sortValue === "function"
      ? (row) => sortColumn.sortValue(row)
      : (row) => row[sortKey];
  return [...rows].sort((a, b) => {
    const av = toSortableValue(getSortValue(a));
    const bv = toSortableValue(getSortValue(b));
    if (av.type === "empty" && bv.type === "empty") return 0;
    if (av.type === "empty") return 1;
    if (bv.type === "empty") return -1;
    if (av.type === "number" && bv.type === "number") {
      return sortDirection === "asc" ? av.value - bv.value : bv.value - av.value;
    }
    const result = String(av.value).localeCompare(String(bv.value), "zh-CN");
    return sortDirection === "asc" ? result : -result;
  });
}

function isColumnFixedByDefault(col) {
  return col.fixed === true || col.fixed === "left";
}

function getColumnWidth(col) {
  if (Number.isFinite(col.width)) return Number(col.width);
  if (typeof col.width === "string") {
    const parsed = Number.parseInt(col.width, 10);
    if (Number.isFinite(parsed)) return parsed;
  }
  return DEFAULT_COLUMN_WIDTH;
}

function createDefaultState(columns) {
  return {
    order: columns.map((col) => col.key),
    hidden: columns.filter((col) => col.defaultHidden).map((col) => col.key),
    fixed: columns.filter(isColumnFixedByDefault).map((col) => col.key),
  };
}

function mergeColumnState(rawState, columns) {
  const defaults = createDefaultState(columns);
  const keys = new Set(columns.map((col) => col.key));
  const rawOrder = Array.isArray(rawState?.order) ? rawState.order : defaults.order;
  const rawHidden = Array.isArray(rawState?.hidden) ? rawState.hidden : defaults.hidden;
  const rawFixed = Array.isArray(rawState?.fixed) ? rawState.fixed : defaults.fixed;
  const ordered = rawOrder.filter((key) => keys.has(key));
  for (const key of defaults.order) {
    if (!ordered.includes(key)) ordered.push(key);
  }
  return {
    order: ordered,
    hidden: rawHidden.filter((key) => keys.has(key)),
    fixed: rawFixed.filter((key) => keys.has(key)),
  };
}

function readColumnState(storageKey, columns) {
  if (!storageKey || typeof window === "undefined") {
    return createDefaultState(columns);
  }
  try {
    const saved = window.localStorage.getItem(storageKey);
    return mergeColumnState(saved ? JSON.parse(saved) : null, columns);
  } catch {
    return createDefaultState(columns);
  }
}

function moveKey(order, sourceKey, targetKey) {
  if (!sourceKey || !targetKey || sourceKey === targetKey) return order;
  const next = order.filter((key) => key !== sourceKey);
  const targetIndex = next.indexOf(targetKey);
  if (targetIndex === -1) return order;
  next.splice(targetIndex, 0, sourceKey);
  return next;
}

function buildDisplayColumns(columns, columnState) {
  const map = new Map(columns.map((col) => [col.key, col]));
  const hidden = new Set(columnState.hidden);
  const fixed = new Set(columnState.fixed);
  const ordered = columnState.order
    .map((key) => map.get(key))
    .filter((col) => col && !hidden.has(col.key));
  return [
    ...ordered.filter((col) => fixed.has(col.key)),
    ...ordered.filter((col) => !fixed.has(col.key)),
  ];
}

function buildStickyOffsets(displayColumns, fixedKeys) {
  const offsets = new Map();
  let left = 0;
  for (const col of displayColumns) {
    if (!fixedKeys.has(col.key)) continue;
    offsets.set(col.key, left);
    left += getColumnWidth(col);
  }
  return offsets;
}

function alignmentClass(col) {
  if (col.align === "right") return "text-right";
  if (col.align === "center") return "text-center";
  return "text-left";
}

function cellClassName(col, value, row, entry) {
  if (typeof col.getCellClassName === "function") {
    return col.getCellClassName(value, row, entry) || "";
  }
  if (typeof col.cellClassName === "function") {
    return col.cellClassName(value, row, entry) || "";
  }
  return col.cellClassName || "";
}

function cellTitle(value, formatted) {
  if (
    typeof formatted === "string" ||
    typeof formatted === "number" ||
    typeof formatted === "boolean"
  ) {
    return String(formatted);
  }
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return String(value);
  }
  return undefined;
}

function anomalyReasonsFor(row) {
  if (Array.isArray(row?.anomalyReasons) && row.anomalyReasons.length) {
    return row.anomalyReasons.filter(Boolean);
  }
  const reason = row?.anomalyReasonsText;
  if (reason && reason !== "—") return [reason];
  return [];
}

function buildAnomalyMeta(row, subRows = []) {
  const anomalyRows = [row, ...subRows].filter((item) => item?.isAnomaly);
  const reasons = [];
  for (const item of anomalyRows) {
    for (const reason of anomalyReasonsFor(item)) {
      if (!reasons.includes(reason)) reasons.push(reason);
    }
  }
  return {
    hasAnomaly: anomalyRows.length > 0,
    anomalyCount: anomalyRows.length,
    anomalyReasonsText: reasons.length ? reasons.join("、") : "异常数据",
  };
}

function anomalyTitle(entry) {
  const countText =
    entry.anomalyCount > 1 ? `异常 ${entry.anomalyCount} 条` : "异常";
  return `${countText}：${entry.anomalyReasonsText || "异常数据"}`;
}

function anomalyAnchorLabel(entry) {
  if (entry.hasSubRows && entry.anomalyCount > 0) {
    return `异${entry.anomalyCount}`;
  }
  return "!";
}

function storageKeyFor(tableId) {
  return tableId ? `${STORAGE_PREFIX}.${tableId}` : "";
}

export default function DataTable({
  columns,
  rows,
  sortKey,
  sortDirection,
  onSort,
  emptyText = "暂无数据",
  tableId = "",
  enableColumnSettings,
  getSubRows,
  getRowClassName,
  maxHeight = "",
  expandedRowKeys,
  onExpandedRowKeysChange,
}) {
  const storageKey = storageKeyFor(tableId);
  const settingsEnabled = enableColumnSettings ?? Boolean(tableId);
  const columnsSignature = columns.map((col) => col.key).join("|");
  const expandedControlled = expandedRowKeys !== undefined;
  const dragKeyRef = useRef("");
  const ignoreSortClickRef = useRef(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dragOverKey, setDragOverKey] = useState("");
  const [internalExpandedKeys, setInternalExpandedKeys] = useState(() => new Set());
  const [columnState, setColumnState] = useState(() =>
    readColumnState(storageKey, columns)
  );
  const expandedKeys = useMemo(() => {
    if (!expandedControlled) return internalExpandedKeys;
    if (expandedRowKeys instanceof Set) {
      return new Set([...expandedRowKeys].map(String));
    }
    if (Array.isArray(expandedRowKeys)) {
      return new Set(expandedRowKeys.map(String));
    }
    return new Set();
  }, [expandedControlled, expandedRowKeys, internalExpandedKeys]);

  useEffect(() => {
    setColumnState((prev) => mergeColumnState(prev, columns));
  }, [columnsSignature]);

  useEffect(() => {
    if (!storageKey || typeof window === "undefined") return;
    window.localStorage.setItem(storageKey, JSON.stringify(columnState));
  }, [storageKey, columnState]);

  const sortedRows = useMemo(
    () => sortRows(rows, columns, sortKey, sortDirection),
    [rows, columns, sortKey, sortDirection]
  );
  const renderRows = useMemo(() => {
    if (!getSubRows) {
      return sortedRows.map((row, rowIndex) => ({
        row,
        rowIndex,
        depth: 0,
        hasSubRows: false,
        expanded: false,
        rowKey: row.key ?? row.id ?? rowIndex,
        ...buildAnomalyMeta(row),
      }));
    }

    return sortedRows.flatMap((row, rowIndex) => {
      const rowKey = row.key ?? row.id ?? rowIndex;
      const subRows = getSubRows(row) || [];
      const expanded = expandedKeys.has(String(rowKey));
      const parent = {
        row,
        rowIndex,
        depth: 0,
        hasSubRows: subRows.length > 0,
        expanded,
        rowKey,
        ...buildAnomalyMeta(row, subRows),
      };
      if (!expanded) return [parent];
      return [
        parent,
        ...subRows.map((subRow, subIndex) => ({
          row: subRow,
          rowIndex: `${rowIndex}-${subIndex}`,
          depth: 1,
          hasSubRows: false,
          expanded: false,
          rowKey: subRow.key ?? subRow.id ?? `${rowKey}-${subIndex}`,
          ...buildAnomalyMeta(subRow),
        })),
      ];
    });
  }, [expandedKeys, getSubRows, sortedRows]);

  const orderedColumns = useMemo(() => {
    const map = new Map(columns.map((col) => [col.key, col]));
    return columnState.order.map((key) => map.get(key)).filter(Boolean);
  }, [columns, columnState.order]);

  const displayColumns = useMemo(
    () => buildDisplayColumns(columns, columnState),
    [columns, columnState]
  );
  const fixedKeys = useMemo(() => new Set(columnState.fixed), [columnState.fixed]);
  const stickyOffsets = useMemo(
    () => buildStickyOffsets(displayColumns, fixedKeys),
    [displayColumns, fixedKeys]
  );
  const fixedDisplayColumns = displayColumns.filter((col) => fixedKeys.has(col.key));
  const lastFixedKey = fixedDisplayColumns[fixedDisplayColumns.length - 1]?.key;
  const tableMinWidth = Math.max(
    640,
    displayColumns.reduce((sum, col) => sum + getColumnWidth(col), 0)
  );

  function resetColumns() {
    setColumnState(createDefaultState(columns));
  }

  function reorderColumn(sourceKey, targetKey) {
    setColumnState((prev) => ({
      ...prev,
      order: moveKey(prev.order, sourceKey, targetKey),
    }));
  }

  function toggleHidden(key) {
    setColumnState((prev) => {
      const hidden = new Set(prev.hidden);
      if (hidden.has(key)) hidden.delete(key);
      else hidden.add(key);
      return { ...prev, hidden: [...hidden] };
    });
  }

  function toggleFixed(key) {
    setColumnState((prev) => {
      const fixed = new Set(prev.fixed);
      if (fixed.has(key)) fixed.delete(key);
      else fixed.add(key);
      return { ...prev, fixed: [...fixed] };
    });
  }

  function toggleExpanded(rowKey) {
    const next = new Set(expandedKeys);
      const key = String(rowKey);
      if (next.has(key)) next.delete(key);
      else next.add(key);
    if (expandedControlled) {
      onExpandedRowKeysChange?.(next);
      return;
    }
    setInternalExpandedKeys(next);
  }

  function handleDragStart(event, key) {
    dragKeyRef.current = key;
    ignoreSortClickRef.current = true;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", key);
  }

  function handleDragOver(event, key) {
    event.preventDefault();
    setDragOverKey(key);
  }

  function handleDrop(event, targetKey) {
    event.preventDefault();
    const sourceKey =
      event.dataTransfer.getData("text/plain") || dragKeyRef.current;
    reorderColumn(sourceKey, targetKey);
    setDragOverKey("");
    dragKeyRef.current = "";
    window.setTimeout(() => {
      ignoreSortClickRef.current = false;
    }, 0);
  }

  function handleDragEnd() {
    setDragOverKey("");
    dragKeyRef.current = "";
    window.setTimeout(() => {
      ignoreSortClickRef.current = false;
    }, 0);
  }

  function cellStyle(col, isFixed) {
    const width = getColumnWidth(col);
    const style = {
      minWidth: `${width}px`,
      width: `${width}px`,
      maxWidth: `${width}px`,
    };
    if (isFixed) {
      style.position = "sticky";
      style.left = `${stickyOffsets.get(col.key) || 0}px`;
    }
    return style;
  }

  function fixedCellClass(col, isHeader, depth = 0) {
    if (!fixedKeys.has(col.key)) return "";
    return [
      isHeader
        ? "z-20 bg-ed-surface-soft"
        : depth > 0
        ? "z-10 bg-ed-surface-soft"
        : "z-10 bg-ed-surface",
      col.key === lastFixedKey ? "shadow-[8px_0_12px_-12px_rgba(15,23,42,0.55)]" : "",
    ].join(" ");
  }

  if (!rows.length) {
    return (
      <div className="rounded-xl border border-ed-border bg-ed-surface p-8 text-center text-sm text-ed-muted">
        {emptyText}
      </div>
    );
  }

  return (
    <div className="relative rounded-xl border border-ed-border bg-ed-surface shadow-sm">
      {settingsEnabled ? (
        <div className="relative flex items-center justify-between gap-3 border-b border-ed-border px-3 py-2">
          <div className="text-xs text-ed-muted">
            已显示 {displayColumns.length} / {columns.length} 列
          </div>
          <button
            type="button"
            onClick={() => setSettingsOpen((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-ed-border bg-ed-surface px-2.5 py-1.5 text-xs font-medium text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink"
          >
            <Settings2 className="h-3.5 w-3.5" />
            列设置
          </button>
          {settingsOpen ? (
            <div className="absolute right-3 top-10 z-30 w-80 overflow-hidden rounded-xl border border-ed-border bg-ed-surface shadow-xl">
              <div className="flex items-center justify-between border-b border-ed-border px-3 py-2">
                <div>
                  <div className="text-sm font-semibold text-ed-ink">列设置</div>
                  <div className="text-xs text-ed-muted">拖拽字段调整顺序，图钉可固定左侧</div>
                </div>
                <button
                  type="button"
                  onClick={resetColumns}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  默认
                </button>
              </div>
              <div className="max-h-80 overflow-y-auto p-2">
                {orderedColumns.map((col) => {
                  const hidden = columnState.hidden.includes(col.key);
                  const fixed = columnState.fixed.includes(col.key);
                  const hideable = col.hideable !== false;
                  return (
                    <div
                      key={col.key}
                      draggable
                      onDragStart={(event) => handleDragStart(event, col.key)}
                      onDragOver={(event) => handleDragOver(event, col.key)}
                      onDragLeave={() => setDragOverKey("")}
                      onDrop={(event) => handleDrop(event, col.key)}
                      onDragEnd={handleDragEnd}
                      className={[
                        "flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm transition-colors",
                        dragOverKey === col.key
                          ? "bg-blue-50 text-blue-700"
                          : "hover:bg-ed-surface-soft",
                      ].join(" ")}
                    >
                      <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-ed-muted" />
                      <input
                        type="checkbox"
                        checked={!hidden}
                        disabled={!hideable}
                        onChange={() => {
                          if (hideable) toggleHidden(col.key);
                        }}
                        className="h-3.5 w-3.5 rounded border-ed-border"
                      />
                      <span
                        className={[
                          "min-w-0 flex-1 truncate",
                          hidden ? "text-ed-muted line-through" : "text-ed-ink-soft",
                        ].join(" ")}
                      >
                        {col.label}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleFixed(col.key)}
                        className={[
                          "rounded-md p-1 transition-colors",
                          fixed
                            ? "bg-ed-ink text-white"
                            : "text-ed-muted hover:bg-ed-surface hover:text-ed-ink",
                        ].join(" ")}
                        title={fixed ? "取消固定" : "固定在左侧"}
                      >
                        <Pin className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      <div
        className="overflow-auto"
        style={maxHeight ? { maxHeight } : undefined}
      >
        <table className="w-full table-fixed text-sm" style={{ minWidth: `${tableMinWidth}px` }}>
          <thead
            className={[
              "bg-ed-surface-soft",
              maxHeight ? "sticky top-0 z-20" : "",
            ].join(" ")}
          >
            <tr>
              {displayColumns.map((col) => {
                const isSorted = sortKey === col.key;
                const sortClass = isSorted
                  ? sortDirection === "asc"
                    ? "sort-asc"
                    : "sort-desc"
                  : "";
                const canSort = Boolean(onSort) && col.sortable !== false;
                const canDrag = settingsEnabled && col.draggable !== false;
                const isFixed = fixedKeys.has(col.key);
                return (
                  <th
                    key={col.key}
                    draggable={canDrag}
                    onDragStart={(event) => handleDragStart(event, col.key)}
                    onDragOver={(event) => handleDragOver(event, col.key)}
                    onDragLeave={() => setDragOverKey("")}
                    onDrop={(event) => handleDrop(event, col.key)}
                    onDragEnd={handleDragEnd}
                    onClick={() => {
                      if (ignoreSortClickRef.current) return;
                      if (canSort) onSort(col.key);
                    }}
                    className={[
                      "whitespace-nowrap border-b border-ed-border px-2 py-2 text-[11px] font-semibold leading-tight text-ed-ink-soft",
                      alignmentClass(col),
                      canSort ? "sortable cursor-pointer select-none" : "",
                      canDrag ? "cursor-grab" : "",
                      sortClass,
                      dragOverKey === col.key ? "bg-blue-50 text-blue-700" : "",
                      fixedCellClass(col, true),
                    ].join(" ")}
                    style={cellStyle(col, isFixed)}
                    title={col.title || col.label}
                  >
                    <span className="inline-flex items-center gap-1">
                      {canDrag ? (
                        <GripVertical className="h-3.5 w-3.5 text-ed-muted" />
                      ) : null}
                      {col.label}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {renderRows.map((entry) => {
              const row = entry.row;
              const rowIndex = entry.rowIndex;
              const rowClassName =
                typeof getRowClassName === "function"
                  ? getRowClassName(row, entry)
                  : "";
              return (
              <tr
                key={entry.rowKey}
                className={[
                  "group border-b border-ed-border last:border-b-0 hover:bg-ed-surface-soft/50",
                  entry.depth > 0 ? "bg-ed-surface-soft/35 text-sm" : "",
                  rowClassName,
                ].join(" ")}
              >
                {displayColumns.map((col, colIndex) => {
                  const value = row[col.key];
                  const formatted = col.format ? col.format(value, row) : value ?? "—";
                  const isFixed = fixedKeys.has(col.key);
                  const isFirstColumn = colIndex === 0;
                  const isAnomalyAnchor = isFirstColumn && entry.hasAnomaly;
                  const title = cellTitle(value, formatted);
                  const customCellClassName = cellClassName(col, value, row, entry);
                  return (
                    <td
                      key={col.key}
                      className={[
                        "px-2 py-1.5 text-[13px] leading-tight text-ed-ink",
                        col.truncate === false
                          ? "whitespace-normal align-top"
                          : "whitespace-nowrap",
                        col.mono === false ? "" : "font-mono",
                        alignmentClass(col),
                        isAnomalyAnchor ? "border-l-2 border-l-red-500" : "",
                        isFixed ? "group-hover:bg-ed-surface-soft" : "",
                        fixedCellClass(col, false, entry.depth),
                        customCellClassName,
                      ].join(" ")}
                      style={cellStyle(col, isFixed)}
                    >
                      <span
                        className={[
                          "inline-flex min-w-0 gap-1.5",
                          col.truncate === false ? "items-start" : "items-center",
                          alignmentClass(col) === "text-right"
                            ? "justify-end"
                            : alignmentClass(col) === "text-center"
                            ? "justify-center"
                            : "justify-start",
                          isFirstColumn ? "w-full" : "",
                        ].join(" ")}
                      >
                        {isFirstColumn && entry.hasSubRows ? (
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              toggleExpanded(entry.rowKey);
                            }}
                            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-ed-muted hover:bg-ed-surface hover:text-ed-ink"
                            title={entry.expanded ? "收起单场明细" : "展开单场明细"}
                          >
                            <ChevronRight
                              className={[
                                "h-3.5 w-3.5 transition-transform",
                                entry.expanded ? "rotate-90" : "",
                              ].join(" ")}
                            />
                          </button>
                        ) : null}
                        {isFirstColumn && entry.depth > 0 ? (
                          <span className="inline-block h-px w-5 shrink-0 bg-ed-border" />
                        ) : null}
                        {isAnomalyAnchor ? (
                          <span
                            aria-label={anomalyTitle(entry)}
                            className={[
                              "inline-flex h-5 shrink-0 items-center justify-center rounded-full border border-red-300 bg-red-50 px-1.5 text-[11px] font-bold leading-none text-red-700 shadow-sm",
                              entry.hasSubRows ? "min-w-8" : "w-5",
                            ].join(" ")}
                            title={anomalyTitle(entry)}
                          >
                            {anomalyAnchorLabel(entry)}
                          </span>
                        ) : null}
                        <span
                          className={
                            col.truncate === false
                              ? "min-w-0 flex-1"
                              : "min-w-0 truncate"
                          }
                          title={title}
                        >
                          {formatted}
                        </span>
                      </span>
                    </td>
                  );
                })}
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
