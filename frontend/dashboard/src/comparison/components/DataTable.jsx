import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronRight,
  GripVertical,
  Pin,
  RotateCcw,
  Settings2,
  X,
} from "lucide-react";
import {
  assertUniqueComparisonRowKeys,
  comparisonAriaSort,
  comparisonDomToken,
  comparisonRowDomId,
  comparisonRowGroupId,
  createComparisonRowKeyResolver,
  completeComparisonAnomalyActivation,
  focusComparisonSettingsDialog,
  handleComparisonSettingsKeyDown,
  handleComparisonSortKeyDown,
  isComparisonSettingsOutsidePointer,
  resolveComparisonAnomalyActivation,
} from "../navigationState";
import { calculateViewportFitMaxHeight, normalizeViewportFit } from "../tableViewportFit";
import { resolveDataTablePresentation } from "../dataTablePresentation";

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

function TableSortIcon({ direction, className = "" }) {
  const state = direction === "asc" || direction === "desc" ? direction : "none";
  return (
    <svg
      className={`data-table-sort-icon h-3 w-3 shrink-0 ${className}`}
      data-sort-state={state}
      viewBox="0 0 12 12"
      aria-hidden="true"
    >
      <path
        className={state === "asc" ? "fill-ed-primary" : "fill-ed-muted/55"}
        d="M6 1.5 2.75 5h6.5L6 1.5Z"
      />
      <path
        className={state === "desc" ? "fill-ed-primary" : "fill-ed-muted/55"}
        d="m6 10.5 3.25-3.5h-6.5L6 10.5Z"
      />
    </svg>
  );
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

function createDefaultState(columns, orderVersion) {
  return {
    ...(orderVersion ? { orderVersion } : {}),
    order: columns.map((col) => col.key),
    hidden: columns.filter((col) => col.defaultHidden).map((col) => col.key),
    fixed: columns.filter(isColumnFixedByDefault).map((col) => col.key),
  };
}

function mergeColumnState(rawState, columns, orderVersion) {
  const defaults = createDefaultState(columns, orderVersion);
  const keys = new Set(columns.map((col) => col.key));
  // Opt-in one-time default order migration; preserve visibility and pinning.
  const resetOrder = orderVersion && rawState?.orderVersion !== orderVersion;
  const rawOrder = !resetOrder && Array.isArray(rawState?.order) ? rawState.order : defaults.order;
  const rawHidden = Array.isArray(rawState?.hidden) ? rawState.hidden : defaults.hidden;
  const rawFixed = Array.isArray(rawState?.fixed) ? rawState.fixed : defaults.fixed;
  const lockedFixed = columns
    .filter((col) => col.fixedLocked === true)
    .map((col) => col.key);
  const mergedFixed = rawFixed.filter((key) => keys.has(key) && !columns.find(col=>col.key===key)?.pinDisabled);
  const ordered = rawOrder.filter((key) => keys.has(key));
  for (const key of defaults.order) {
    if (!ordered.includes(key)) ordered.push(key);
  }
  return {
    ...(orderVersion ? { orderVersion } : {}),
    order: ordered,
    hidden: rawHidden.filter((key) => keys.has(key) && !columns.find(col=>col.key===key)?.visibilityLocked),
    fixed: [...new Set([...lockedFixed, ...mergedFixed])],
  };
}

function readColumnState(storageKey, columns, orderVersion) {
  if (!storageKey || typeof window === "undefined") {
    return createDefaultState(columns, orderVersion);
  }
  try {
    const saved = window.localStorage.getItem(storageKey);
    return mergeColumnState(saved ? JSON.parse(saved) : null, columns, orderVersion);
  } catch {
    return createDefaultState(columns, orderVersion);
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
  const fixedLocked = ordered
    .map((col, index) => ({ col, index }))
    .filter(({ col }) => fixed.has(col.key) && col.fixedLocked === true)
    .sort((left, right) =>
      Number(left.col.fixedOrder ?? Number.MAX_SAFE_INTEGER) -
      Number(right.col.fixedOrder ?? Number.MAX_SAFE_INTEGER) ||
      left.index - right.index
    )
    .map(({ col }) => col);
  return [
    ...fixedLocked,
    ...ordered.filter((col) => fixed.has(col.key) && col.fixedLocked !== true),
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

function buildColumnGroups(displayColumns) {
  const groups = [];
  for (const column of displayColumns) {
    const label = String(column.group || "比较字段");
    const previous = groups[groups.length - 1];
    if (previous?.label === label) {
      previous.columns.push(column);
    } else {
      groups.push({ label, columns: [column] });
    }
  }
  return groups;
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
  if (formatted?.type === "comparison") {
    return [
      `当前 ${formatted.current || "无场次"}`,
      `前期 ${formatted.baseline || "无场次"}`,
      `变化 ${formatted.delta || "不可计算"}`,
      `环比 ${formatted.relative || "不可计算"}`,
    ].join(" · ");
  }
  if (formatted?.type === "pair") {
    return [`当前 ${formatted.current || "无场次"}`, `前期 ${formatted.baseline || "无场次"}`].join(" · ");
  }
  if (formatted?.type === "context") {
    return [formatted.primary, formatted.secondary].filter(Boolean).join(" · ");
  }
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

function isStructuredCell(value) {
  return value?.type === "comparison" || value?.type === "context" || value?.type === "pair";
}

function structuredCell(value) {
  if (value?.type === "comparison") {
    return (
      <span className="grid w-full min-w-0 grid-cols-2 gap-x-2 gap-y-1 font-mono text-xs leading-5 tabular-nums">
        <span className="min-w-0 text-ed-ink"><span className="mr-1 text-ed-muted">当前</span>{value.current}</span>
        <span className="min-w-0 text-ed-ink"><span className="mr-1 text-ed-muted">前期</span>{value.baseline}</span>
        <span className="min-w-0 text-ed-ink"><span className="mr-1 text-ed-muted">变化</span>{value.delta}</span>
        <span className="min-w-0 text-ed-ink"><span className="mr-1 text-ed-muted">环比</span>{value.relative}</span>
      </span>
    );
  }
  if (value?.type === "context") {
    return (
      <span className="flex min-w-0 flex-col gap-1 text-left leading-5">
        <strong className="truncate font-semibold text-ed-ink">{value.primary}</strong>
        <span className="truncate text-xs text-ed-muted">{value.secondary}</span>
      </span>
    );
  }
  if (value?.type === "pair") {
    return (
      <span className="grid w-full min-w-0 grid-cols-2 gap-x-2 font-mono text-xs leading-5 tabular-nums">
        <span className="min-w-0 text-ed-ink"><span className="mr-1 text-ed-muted">当前</span>{value.current}</span>
        <span className="min-w-0 text-ed-ink"><span className="mr-1 text-ed-muted">前期</span>{value.baseline}</span>
      </span>
    );
  }
  return null;
}

function comparisonHeaderLabels(layout) {
  if (layout === "comparison") return ["当前", "前期", "变化", "环比"];
  if (layout === "pair") return ["当前", "前期"];
  return [];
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

function normalizeFilterOptions(definition) {
  const seen = new Set();
  return (definition?.options || []).flatMap((option) => {
    const value = String(option?.value ?? "");
    if (!value || seen.has(value)) return [];
    seen.add(value);
    return [{ value, label: String(option?.label ?? value) }];
  });
}

function rowMatchesFilters(row, definitions, values) {
  return definitions.every((definition) => {
    const selected = values[definition.key];
    if (!selected) return true;
    const value = typeof definition.getValue === "function"
      ? definition.getValue(row)
      : row?.[definition.key];
    return String(value ?? "") === selected;
  });
}

export default function DataTable({
  columns,
  rows,
  sortKey,
  sortDirection,
  onSort,
  filterDefinitions = [],
  emptyText = "暂无数据",
  tableId = "",
  columnOrderVersion,
  enableColumnSettings,
  getSubRows,
  renderExpandedContent,
  expandedViewportFit = false,
  getExpandLabel,
  accessibleColumnControls = false,
  showExpandToggle = true,
  getRowClassName,
  getRowKey,
  isRowPinned,
  maxHeight = "",
  viewportFit,
  expandedRowKeys,
  onExpandedRowKeysChange,
  onAnomalyActivate,
  onRowActivate,
  isRowActivatable,
  presentation,
}) {
  const presentationTokens = resolveDataTablePresentation(presentation);
  const storageKey = storageKeyFor(tableId);
  const settingsEnabled = enableColumnSettings ?? Boolean(tableId);
  const settingsDialogId =
    "comparison-column-settings-" + comparisonDomToken(tableId || "table");
  const scrollHintId =
    "comparison-table-scroll-hint-" + comparisonDomToken(tableId || "table");
  const columnsSignature = columns.map((col) => col.key).join("|");
  const expandedControlled = expandedRowKeys !== undefined;
  const rowKeyResolverRef = useRef(null);
  if (rowKeyResolverRef.current === null) {
    rowKeyResolverRef.current = createComparisonRowKeyResolver();
  }
  const anomalyFocusRequestCounterRef = useRef(0);
  const dragKeyRef = useRef("");
  const ignoreSortClickRef = useRef(false);
  const settingsButtonRef = useRef(null);
  const settingsContainerRef = useRef(null);
  const settingsDialogRef = useRef(null);
  const scrollAreaRef = useRef(null);
  const [expandedWidth,setExpandedWidth] = useState(null);
  useEffect(()=>{
    if(!expandedViewportFit || !scrollAreaRef.current) return;
    const area=scrollAreaRef.current;
    const measure=()=>setExpandedWidth(area.clientWidth);
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(area);
    return ()=>observer.disconnect();
  },[expandedViewportFit,rows?.length]);
  const rowRefs = useRef(new Map());
  const pendingAnomalyFocusRef = useRef(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [filterValues, setFilterValues] = useState({});
  const [dragOverKey, setDragOverKey] = useState("");
  const [anomalyFocusRequest, setAnomalyFocusRequest] = useState(null);
  const [internalExpandedKeys, setInternalExpandedKeys] = useState(() => new Set());
  const [columnState, setColumnState] = useState(() =>
    readColumnState(storageKey, columns, columnOrderVersion)
  );
  const [viewportFitMaxHeight, setViewportFitMaxHeight] = useState(null);
  const viewportFitEnabled = viewportFit === true || Boolean(
    viewportFit && typeof viewportFit === "object"
  );
  const viewportFitMinHeight =
    viewportFit && typeof viewportFit === "object" ? viewportFit.minHeight : undefined;
  const viewportFitBottomInset =
    viewportFit && typeof viewportFit === "object" ? viewportFit.bottomInset : undefined;
  const viewportFitOptions = useMemo(
    () => normalizeViewportFit(viewportFit),
    [viewportFitEnabled, viewportFitMinHeight, viewportFitBottomInset]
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
    setColumnState((prev) => mergeColumnState(prev, columns, columnOrderVersion));
  }, [columnsSignature, columnOrderVersion]);

  const availableFilters = useMemo(
    () => (filterDefinitions || [])
      .map((definition) => ({ ...definition, options: normalizeFilterOptions(definition) }))
      .filter((definition) => definition.key && definition.options.length > 1),
    [filterDefinitions]
  );
  const filterSignature = availableFilters
    .map((definition) => `${definition.key}:${definition.options.map((option) => option.value).join(",")}`)
    .join("|");

  useEffect(() => {
    setFilterValues({});
  }, [tableId]);

  useEffect(() => {
    setFilterValues((current) => {
      const next = Object.fromEntries(
        Object.entries(current).filter(([key, value]) =>
          availableFilters.some((definition) =>
            definition.key === key && definition.options.some((option) => option.value === value)
          )
        )
      );
      return Object.keys(next).length === Object.keys(current).length ? current : next;
    });
  }, [availableFilters, filterSignature]);

  useEffect(() => {
    if (!storageKey || typeof window === "undefined") return;
    window.localStorage.setItem(storageKey, JSON.stringify(columnState));
  }, [storageKey, columnState]);

  useEffect(() => {
    const scrollArea = scrollAreaRef.current;
    if (!viewportFitOptions || !scrollArea || typeof window === "undefined") {
      setViewportFitMaxHeight(null);
      return undefined;
    }

    let frame = 0;
    const visualViewport = window.visualViewport;
    const update = () => {
      frame = 0;
      const viewportWidth = visualViewport?.width ?? window.innerWidth;
      const viewportHeight = visualViewport?.height ?? window.innerHeight;
      const nextHeight = calculateViewportFitMaxHeight({
        viewportFit: viewportFitOptions,
        viewportWidth,
        viewportHeight,
        scrollAreaTop: scrollArea.getBoundingClientRect().top,
      });
      setViewportFitMaxHeight((current) => (current === nextHeight ? current : nextHeight));
    };
    const scheduleUpdate = () => {
      if (frame) window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(update);
    };
    const resizeObserver = typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(scheduleUpdate);

    update();
    resizeObserver?.observe(scrollArea.parentElement || scrollArea);
    window.addEventListener("resize", scheduleUpdate);
    window.addEventListener("orientationchange", scheduleUpdate);
    window.addEventListener("scroll", scheduleUpdate, true);
    visualViewport?.addEventListener("resize", scheduleUpdate);
    visualViewport?.addEventListener("scroll", scheduleUpdate);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      resizeObserver?.disconnect();
      window.removeEventListener("resize", scheduleUpdate);
      window.removeEventListener("orientationchange", scheduleUpdate);
      window.removeEventListener("scroll", scheduleUpdate, true);
      visualViewport?.removeEventListener("resize", scheduleUpdate);
      visualViewport?.removeEventListener("scroll", scheduleUpdate);
    };
  }, [viewportFitOptions]);

  useEffect(() => {
    if (settingsOpen) focusComparisonSettingsDialog(settingsDialogRef);
  }, [settingsOpen]);

  useEffect(() => {
    if (!settingsOpen || typeof document === "undefined") return undefined;
    function handlePointerDown(event) {
      if (
        isComparisonSettingsOutsidePointer(
          settingsContainerRef.current,
          event.target
        )
      ) {
        setSettingsOpen(false);
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [settingsOpen]);

  function resolveRowKey(row, context) {
    return rowKeyResolverRef.current(row, {
      ...context,
      rowKey: getRowKey?.(row, context),
    });
  }

  const sourceRows = Array.isArray(rows) ? rows : [];
  const filteredRows = useMemo(
    () => sourceRows.filter((row) => rowMatchesFilters(row, availableFilters, filterValues)),
    [availableFilters, filterValues, sourceRows]
  );
  const sortedRows = useMemo(
    () => typeof isRowPinned === "function"
      ? [...filteredRows.filter(isRowPinned),
         ...sortRows(filteredRows.filter(row => !isRowPinned(row)), columns, sortKey, sortDirection)]
      : sortRows(filteredRows, columns, sortKey, sortDirection),
    [filteredRows, columns, sortKey, sortDirection, isRowPinned]
  );
  const activeFilterCount = Object.values(filterValues).filter(Boolean).length;
  const hasTableTools = settingsEnabled || availableFilters.length > 0;
  const renderRows = useMemo(() => {
    const entries = !getSubRows
      ? sortedRows.map((row, rowIndex) => ({
          row,
          rowIndex,
          depth: 0,
          hasSubRows: false,
          expanded: false,
          subRows: [],
          rowKey: resolveRowKey(row, {
            depth: 0,
            rowIndex,
            subIndex: null,
            parentRow: null,
            parentKey: null,
          }),
          ...buildAnomalyMeta(row),
        }))
      : sortedRows.flatMap((row, rowIndex) => {
          const rowKey = resolveRowKey(row, {
            depth: 0,
            rowIndex,
            subIndex: null,
            parentRow: null,
            parentKey: null,
          });
          const subRows = getSubRows(row) || [];
          const expanded = expandedKeys.has(String(rowKey));
          const parent = {
            row,
            rowIndex,
            depth: 0,
            hasSubRows: subRows.length > 0,
            expanded,
            subRows,
            rowKey,
            ...buildAnomalyMeta(row, subRows),
          };
          if (!expanded || typeof renderExpandedContent === "function") return [parent];
          return [
            parent,
            ...subRows.map((subRow, subIndex) => ({
              row: subRow,
              rowIndex: `${rowIndex}-${subIndex}`,
              depth: 1,
              hasSubRows: false,
              expanded: false,
              subRows: [],
              rowKey: resolveRowKey(subRow, {
                depth: 1,
                rowIndex,
                subIndex,
                parentRow: row,
                parentKey: rowKey,
              }),
              ...buildAnomalyMeta(subRow),
            })),
          ];
        });

    return assertUniqueComparisonRowKeys(entries);
  }, [expandedKeys, getRowKey, getSubRows, renderExpandedContent, sortedRows]);

  const renderGroups = useMemo(() => {
    const groups = [];
    let currentGroup = null;
    for (const entry of renderRows) {
      if (entry.depth === 0) {
        currentGroup = {
          groupId: comparisonRowGroupId(entry.rowKey),
          parentEntry: entry,
          childEntries: [],
        };
        groups.push(currentGroup);
      } else if (currentGroup) {
        currentGroup.childEntries.push(entry);
      }
    }
    return groups;
  }, [renderRows]);

  useEffect(() => {
    const request = pendingAnomalyFocusRef.current;
    if (!request) return;
    if (
      !completeComparisonAnomalyActivation(
        request,
        rowRefs.current,
        onAnomalyActivate
      )
    ) {
      return;
    }
    pendingAnomalyFocusRef.current = null;
  }, [anomalyFocusRequest, expandedKeys, onAnomalyActivate, renderRows]);

  const orderedColumns = useMemo(() => {
    const map = new Map(columns.map((col) => [col.key, col]));
    return columnState.order.map((key) => map.get(key)).filter(Boolean);
  }, [columns, columnState.order]);

  const displayColumns = useMemo(
    () => buildDisplayColumns(columns, columnState),
    [columns, columnState]
  );
  const columnGroups = useMemo(
    () => buildColumnGroups(displayColumns),
    [displayColumns]
  );
  const showColumnGroups = columnGroups.length > 1;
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
  const resolvedMaxHeight = viewportFitOptions
    ? viewportFitMaxHeight ? `${viewportFitMaxHeight}px` : ""
    : maxHeight;
  const hasVerticalScroll = Boolean(resolvedMaxHeight);

  function resetColumns() {
    setColumnState(createDefaultState(columns, columnOrderVersion));
  }

  function reorderColumn(sourceKey, targetKey) {
    setColumnState((prev) => ({
      ...prev,
      order: moveKey(prev.order, sourceKey, targetKey),
    }));
  }

  function toggleHidden(key) {
    if(columns.find(col=>col.key===key)?.visibilityLocked) return;
    setColumnState((prev) => {
      const hidden = new Set(prev.hidden);
      if (hidden.has(key)) hidden.delete(key);
      else hidden.add(key);
      return { ...prev, hidden: [...hidden] };
    });
  }

  function toggleFixed(key) {
    const column = columns.find((col) => col.key === key);
    if (column?.fixedLocked || column?.pinDisabled) return;
    setColumnState((prev) => {
      const fixed = new Set(prev.fixed);
      if (fixed.has(key)) fixed.delete(key);
      else fixed.add(key);
      return { ...prev, fixed: [...fixed] };
    });
  }

  function closeSettings() {
    setSettingsOpen(false);
    settingsButtonRef.current?.focus();
  }

  function moveColumnBy(key,offset) {
    setColumnState(previous=>{
      const order=[...previous.order],index=order.indexOf(key),target=index+offset;
      if(index<0 || target<0 || target>=order.length) return previous;
      [order[index],order[target]]=[order[target],order[index]];
      return {...previous,order};
    });
  }

  function handleSettingsKeyDown(event) {
    handleComparisonSettingsKeyDown(event, closeSettings);
  }

  function handleAnomalyClick(event, entry) {
    event.stopPropagation();
    const subRows = entry.depth === 0 ? entry.subRows || [] : [];
    const request = resolveComparisonAnomalyActivation({
      entry,
      subRows,
      getRowKey: resolveRowKey,
    });
    if (!request) return;
    pendingAnomalyFocusRef.current = request;
    setAnomalyFocusRequest(++anomalyFocusRequestCounterRef.current);
    if (request.requiresExpansion) toggleExpanded(entry.rowKey);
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
    const style = {};
    if (isFixed) {
      style.position = "sticky";
      style.left = `${stickyOffsets.get(col.key) || 0}px`;
    }
    return style;
  }

  function groupHeaderStyle(group) {
    const allFixed = group.columns.every((col) => fixedKeys.has(col.key));
    const style = {};
    if (allFixed) {
      style.position = "sticky";
      style.left = `${stickyOffsets.get(group.columns[0]?.key) || 0}px`;
    }
    return { style, allFixed };
  }

  function fixedCellClass(col, isHeader, depth = 0) {
    if (!fixedKeys.has(col.key)) return "";
    return [
      isHeader
        ? "z-20 bg-ed-surface-soft"
        : depth > 0
        ? "z-10 bg-ed-surface-soft"
        : "z-10 bg-ed-surface",
      col.key === lastFixedKey ? "shadow-[8px_0_12px_-12px_rgb(var(--ed-ink)/0.45)]" : "",
    ].join(" ");
  }

  function renderTableRow(entry) {
    const row = entry.row;
    const canActivate = Boolean(onRowActivate)
      && (typeof isRowActivatable !== "function" || isRowActivatable(row, entry));
    const rowClassName =
      typeof getRowClassName === "function" ? getRowClassName(row, entry) : "";
    return (
      <tr
        key={entry.rowKey}
        ref={(node) => {
          const key = String(entry.rowKey);
          if (node) rowRefs.current.set(key, node);
          else rowRefs.current.delete(key);
        }}
        id={comparisonRowDomId(entry.rowKey)}
        data-row-key={String(entry.rowKey)}
        data-row-target={entry.depth > 0 ? "child" : "parent"}
        tabIndex={canActivate ? 0 : -1}
        onClick={() => {
          if (canActivate) onRowActivate(row, entry);
        }}
        onKeyDown={(event) => {
          if (!canActivate || (event.key !== "Enter" && event.key !== " ")) return;
          event.preventDefault();
          onRowActivate(row, entry);
        }}
        className={[
          presentationTokens?.row || "group border-b border-ed-border last:border-b-0 hover:bg-ed-surface-soft/50",
          canActivate ? "cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus" : "",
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
          const structured = isStructuredCell(formatted);
          return (
            <td
              key={col.key}
              data-comparison-layout={col.comparisonLayout || undefined}
              className={[
                presentationTokens?.cell || "border-r border-ed-border px-3 py-2 text-[13px] leading-tight text-ed-ink last:border-r-0",
                structured || col.truncate === false
                  ? "whitespace-normal align-top"
                  : "whitespace-nowrap",
                col.mono === false ? "" : "font-mono",
                alignmentClass(col),
                isAnomalyAnchor ? "border-l-2 border-l-ed-danger" : "",
                isFixed ? "group-hover:bg-ed-surface-soft" : "",
                fixedCellClass(col, false, entry.depth),
                customCellClassName,
              ].join(" ")}
              style={cellStyle(col, isFixed)}
            >
              <span
                className={[
                  structured ? "flex w-full min-w-0 gap-1.5" : "inline-flex min-w-0 gap-1.5",
                  structured || col.truncate === false ? "items-start" : "items-center",
                  alignmentClass(col) === "text-right"
                    ? "justify-end"
                    : alignmentClass(col) === "text-center"
                    ? "justify-center"
                    : "justify-start",
                  isFirstColumn ? "w-full" : "",
                ].join(" ")}
              >
                {isFirstColumn && entry.hasSubRows && showExpandToggle ? (
                  <button
                    type="button"
                    aria-expanded={entry.expanded}
                    aria-controls={comparisonRowGroupId(entry.rowKey)}
                    aria-label={getExpandLabel ? getExpandLabel(row,entry.expanded) : entry.expanded ? "收起单场明细" : "展开单场明细"}
                    style={getExpandLabel ? {minWidth:44,minHeight:44} : undefined}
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
                  <button
                    type="button"
                    aria-label={anomalyTitle(entry)}
                    onClick={(event) => handleAnomalyClick(event, entry)}
                    className={[
                      "inline-flex h-5 shrink-0 items-center justify-center rounded-full border border-ed-danger bg-ed-danger-soft px-1.5 text-[11px] font-bold leading-none text-ed-danger shadow-sm",
                      entry.hasSubRows ? "min-w-8" : "w-5",
                    ].join(" ")}
                    title={anomalyTitle(entry)}
                  >
                    {anomalyAnchorLabel(entry)}
                  </button>
                ) : null}
                {structured ? structuredCell(formatted) : (
                  <span
                    className={
                      col.truncate === false ? "min-w-0 flex-1" : "min-w-0 truncate"
                    }
                    title={title}
                  >
                    {formatted}
                  </span>
                )}
              </span>
            </td>
          );
        })}
      </tr>
    );
  }

  if (!sourceRows.length) {
    return (
      <div className="rounded-lg border border-ed-border bg-ed-surface p-8 text-center text-sm text-ed-muted">
        {emptyText}
      </div>
    );
  }

  return (
    <div
      data-table-presentation={presentationTokens?.id || undefined}
      data-table-scope="root"
      className={presentationTokens?.container || "relative rounded-lg border border-ed-border bg-ed-surface shadow-sm"}
    >
      {hasTableTools ? (
        <div
          ref={settingsContainerRef}
          className="relative flex flex-wrap items-center justify-between gap-3 border-b border-ed-border px-3 py-2"
        >
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            {availableFilters.length ? (
              <div className="flex min-w-0 flex-wrap items-center gap-2" aria-label="表格筛选">
                <span className="text-xs font-semibold text-ed-ink-soft">筛选</span>
                {availableFilters.map((definition) => (
                  <label key={definition.key} className="inline-flex items-center gap-1.5 text-xs text-ed-muted">
                    <span>{definition.label}</span>
                    <select
                      value={filterValues[definition.key] || ""}
                      onChange={(event) => setFilterValues((current) => ({
                        ...current,
                        [definition.key]: event.target.value,
                      }))}
                      aria-label={`筛选${definition.label}`}
                      className="h-8 max-w-[148px] rounded-md border border-ed-border bg-ed-surface px-2 text-xs font-medium text-ed-ink outline-none focus-visible:ring-2 focus-visible:ring-ed-focus"
                    >
                      <option value="">全部</option>
                      {definition.options.map((option) => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                      ))}
                    </select>
                  </label>
                ))}
                {activeFilterCount ? (
                  <button
                    type="button"
                    onClick={() => setFilterValues({})}
                    className="rounded-md px-1.5 py-1 text-xs font-semibold text-ed-primary hover:bg-ed-info-soft"
                  >
                    清空筛选
                  </button>
                ) : null}
                <span aria-live="polite" className="font-mono text-xs text-ed-muted">
                  已显示 {filteredRows.length} / {sourceRows.length} 行
                </span>
              </div>
            ) : (
              <span className="text-xs text-ed-muted">点击列标题切换升序或降序。</span>
            )}
            {settingsEnabled ? <span className="text-xs text-ed-muted">已显示 {displayColumns.length} / {columns.length} 列</span> : null}
          </div>
          {settingsEnabled ? (
            <button
              type="button"
              ref={settingsButtonRef}
              aria-expanded={settingsOpen}
              aria-controls={settingsDialogId}
              onClick={() => {
                if (settingsOpen) closeSettings();
                else setSettingsOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-ed-border bg-ed-surface px-2.5 py-1.5 text-xs font-medium text-ed-ink-soft hover:bg-ed-surface-soft hover:text-ed-ink"
            >
              <Settings2 className="h-3.5 w-3.5" />
              列设置
            </button>
          ) : null}
          {settingsOpen ? (
            <div
              id={settingsDialogId}
              ref={settingsDialogRef}
              role="dialog"
              aria-modal="false"
              aria-labelledby={settingsDialogId + "-title"}
              tabIndex={-1}
              onKeyDown={handleSettingsKeyDown}
              className="absolute right-3 top-10 z-30 w-80 max-w-[calc(100%-1.5rem)] overflow-hidden rounded-lg border border-ed-border bg-ed-surface shadow-xl"
            >
              <div className="flex items-center justify-between border-b border-ed-border px-3 py-2">
                <div>
                  <div
                    id={settingsDialogId + "-title"}
                    className="text-sm font-semibold text-ed-ink"
                  >
                    列设置
                  </div>
                  <div className="text-xs text-ed-muted">拖拽字段调整顺序，图钉可固定左侧</div>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={resetColumns}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    默认
                  </button>
                  <button
                    type="button"
                    onClick={closeSettings}
                    aria-label="关闭列设置"
                    title="关闭列设置"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ed-muted hover:bg-ed-surface-soft hover:text-ed-ink"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div className="max-h-80 overflow-y-auto p-2">
                {orderedColumns.map((col) => {
                  const hidden = columnState.hidden.includes(col.key);
                  const fixed = columnState.fixed.includes(col.key);
                  const hideable = col.hideable !== false;
                  const fixedLocked = col.fixedLocked === true;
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
                          ? "bg-ed-info-soft text-ed-info"
                          : "hover:bg-ed-surface-soft",
                      ].join(" ")}
                    >
                      <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-ed-muted" />
                      <input
                        type="checkbox"
                        aria-label={accessibleColumnControls ? "显示"+col.label : undefined}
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
                        disabled={fixedLocked || col.pinDisabled}
                        className={[
                          "rounded-md p-1 transition-colors",
                          fixed
                            ? "bg-ed-ink text-ed-background"
                            : "text-ed-muted hover:bg-ed-surface hover:text-ed-ink",
                          fixedLocked ? "cursor-not-allowed opacity-60" : "",
                        ].join(" ")}
                        title={fixedLocked ? "此列固定在左侧" : fixed ? "取消固定" : "固定在左侧"}
                        aria-label={fixedLocked ? `${col.label}固定在左侧` : undefined}
                      >
                        <Pin className="h-3.5 w-3.5" />
                      </button>
                      {accessibleColumnControls && <span className="flex">
                        <button type="button" aria-label={"向前移动"+col.label} disabled={columnState.order[0]===col.key} onClick={()=>moveColumnBy(col.key,-1)} className="min-h-11 min-w-8">↑</button>
                        <button type="button" aria-label={"向后移动"+col.label} disabled={columnState.order.at(-1)===col.key} onClick={()=>moveColumnBy(col.key,1)} className="min-h-11 min-w-8">↓</button>
                      </span>}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      <p id={scrollHintId} className="border-b border-ed-border px-3 py-1.5 text-[11px] text-ed-muted sm:hidden">
        左右滑动查看完整字段；已固定的比较对象始终保留在左侧。
      </p>
      <div
        ref={scrollAreaRef}
        data-table-scroll-area="root"
        tabIndex={0}
        aria-label={hasVerticalScroll ? "数据对比表滚动区域" : "数据对比表横向滚动区域"}
        aria-describedby={scrollHintId}
        className={[
          presentationTokens?.scrollArea || "border border-ed-border",
          hasVerticalScroll ? "overflow-x-auto overflow-y-auto" : "overflow-x-auto",
        ].join(" ")}
        style={resolvedMaxHeight ? { maxHeight: resolvedMaxHeight } : undefined}
      >
        <table className={presentationTokens?.table || "w-full table-fixed text-sm"} style={{ minWidth: `${tableMinWidth}px` }}>
          <colgroup>
            {displayColumns.map((column) => (
              <col key={column.key} style={{ width: `${getColumnWidth(column)}px` }} />
            ))}
          </colgroup>
          <thead
            className={[
              presentationTokens?.header || "bg-ed-surface-soft",
              hasVerticalScroll ? "sticky top-0 z-20" : "",
            ].join(" ")}
          >
            {showColumnGroups ? (
              <tr>
                {columnGroups.map((group) => {
                  const { style, allFixed } = groupHeaderStyle(group);
                  return (
                    <th
                      key={`${group.label}:${group.columns[0]?.key || "group"}`}
                      colSpan={group.columns.length}
                      scope="colgroup"
                      className={[
                        presentationTokens?.headerCell || "border-b border-r border-ed-border px-3 py-2 text-left text-[11px] font-semibold text-ed-muted",
                        allFixed ? "z-20 bg-ed-surface-soft" : "",
                      ].join(" ")}
                      style={style}
                    >
                      {group.label}
                    </th>
                  );
                })}
              </tr>
            ) : null}
            <tr>
              {displayColumns.map((col) => {
                const isSorted = sortKey === col.key && (sortDirection === "asc" || sortDirection === "desc");
                const canSort = Boolean(onSort) && col.sortable !== false;
                const canDrag = settingsEnabled && col.draggable !== false;
                const isFixed = fixedKeys.has(col.key);
                const ariaSort = comparisonAriaSort(canSort, isSorted, sortDirection);
                const subheaders = comparisonHeaderLabels(col.comparisonLayout);
                const headerJustifyClass =
                  alignmentClass(col) === "text-right"
                    ? "justify-end"
                    : alignmentClass(col) === "text-center"
                    ? "justify-center"
                    : "justify-start";
                return (
                    <th
                      key={col.key}
                      data-comparison-layout={col.comparisonLayout || undefined}
                      data-table-header-cell="true"
                      aria-sort={ariaSort}
                      scope="col"
                    tabIndex={canSort ? 0 : undefined}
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
                    onKeyDown={(event) =>
                      handleComparisonSortKeyDown(event, canSort, onSort, col.key)
                    }
                    className={[
                      presentationTokens?.headerCell || "h-9 py-0 align-middle whitespace-nowrap border-b border-r border-ed-border px-3 text-[11px] font-semibold leading-tight text-ed-ink-soft last:border-r-0",
                      alignmentClass(col),
                      canSort ? "sortable cursor-pointer select-none" : "",
                      canDrag ? "cursor-grab" : "",
                      dragOverKey === col.key ? "bg-ed-info-soft text-ed-info" : "",
                      fixedCellClass(col, true),
                    ].join(" ")}
                    style={cellStyle(col, isFixed)}
                    title={col.title || col.label}
                  >
                    <span
                      className={[
                        subheaders.length
                          ? "grid w-full grid-cols-2 gap-x-2 gap-y-1"
                          : `${presentationTokens?.headerContent || "flex h-9 w-full items-center gap-1 whitespace-nowrap leading-none"} ${headerJustifyClass}`,
                      ].join(" ")}
                    >
                      <span className={subheaders.length ? `col-span-2 inline-flex items-center gap-1 ${headerJustifyClass}` : "inline-flex items-center gap-1 leading-none"}>
                        {col.label}
                        {canSort ? (
                          <TableSortIcon direction={isSorted ? sortDirection : "none"} className={presentationTokens?.sortIcon} />
                        ) : null}
                      </span>
                      {subheaders.map((label) => (
                        <span key={label} data-comparison-subheader className="text-[10px] font-medium text-ed-muted">
                          {label}
                        </span>
                      ))}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          {renderGroups.length ? renderGroups.map((group) => (
            <Fragment key={group.groupId}>
              <tbody>{renderTableRow(group.parentEntry)}</tbody>
              <tbody id={group.groupId}>
                {typeof renderExpandedContent === "function" && group.parentEntry.expanded ? (
                  <tr className={presentationTokens?.expandedRow || "border-b border-ed-border bg-ed-surface-soft/40 last:border-b-0"}>
                    <td colSpan={Math.max(displayColumns.length, 1)} className="p-0">
                      <div data-expanded-viewport={expandedViewportFit || undefined} style={expandedViewportFit ? {position:"sticky",left:0,width:expandedWidth || "100%",maxWidth:"100%"} : undefined}>
                      {renderExpandedContent(group.parentEntry.row, {
                        entry: group.parentEntry,
                        subRows: group.parentEntry.subRows || [],
                      })}
                      </div>
                    </td>
                  </tr>
                ) : group.childEntries.length ? (
                  group.childEntries.map(renderTableRow)
                ) : null}
              </tbody>
            </Fragment>
          )) : (
            <tbody>
              <tr>
                <td colSpan={Math.max(displayColumns.length, 1)} className="px-3 py-10 text-center text-sm text-ed-muted">
                  没有符合当前筛选条件的记录。
                  {activeFilterCount ? (
                    <button type="button" onClick={() => setFilterValues({})} className="ml-2 font-semibold text-ed-primary hover:underline">
                      清空筛选
                    </button>
                  ) : null}
                </td>
              </tr>
            </tbody>
          )}
        </table>
      </div>
    </div>
  );
}
