import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dialog } from "@headlessui/react";
import { ArrowLeft, Check, ChevronDown, CircleAlert, PencilLine, RefreshCw, RotateCcw, X } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { api } from "@/api";
import DataTable from "@/comparison/components/DataTable";
import DateRangeFilter, { buildDateRangeParams } from "@/comparison/components/DateRangeFilter";
import { resolveDateRange } from "@/comparison/dateRange";
import { fetchStreamerComparisonOverview } from "./api";
import {
  comparisonDimension,
  comparisonMode,
  comparisonTable,
  historyTable,
  positiveInteger,
  roomIdOf,
  roomStreamerCandidates,
  selectedIdsFromSearch,
} from "./presentation";
import { useStreamerAvailability } from "./useStreamerAvailability";

const DATA_SOURCES = [
  { id: "live", label: "直播数据" },
  { id: "qianchuan", label: "千川数据" },
];
const MODES = [
  { id: "inter", label: "主播对比", hint: "同一直播间内，选择 2–4 位主播横向比较。" },
  { id: "self", label: "主播自比", hint: "选择 1 位主播，与紧邻的等长上一周期比较。" },
];
const DIMENSIONS = [
  { id: "overview", label: "主播总览", selfLabel: "个人总览" },
  { id: "account", label: "按账号" },
  { id: "session", label: "按场次" },
  { id: "slot", label: "按时段" },
];
const COMPARISON_RANGE_TYPE_IDS = ["last7", "last30", "custom"];
const COMPARISON_VISIBLE_RANGE_TYPE_IDS = ["last7", "last30"];

function sourceFromSearch(search) {
  return search.get("source") === "qianchuan" ? "qianchuan" : "live";
}

function rangeFromSearch(search) {
  const range = buildDateRangeParams(search);
  return search.has("dateRangeType") ? range : { ...range, dateRangeType: "last7" };
}

function draftFromSearch(search) {
  const mode = comparisonMode(search);
  const streamerIds = selectedIdsFromSearch(search);
  return {
    roomId: positiveInteger(search.get("roomId")),
    source: sourceFromSearch(search),
    mode,
    streamerIds: mode === "self" ? streamerIds.slice(0, 1) : streamerIds,
    range: rangeFromSearch(search),
  };
}

function selectionLimit(mode) {
  return mode === "self" ? 1 : 4;
}

function selectionMinimum(mode) {
  return mode === "self" ? 1 : 2;
}

function selectionIsValid(draft) {
  return draft.streamerIds.length >= selectionMinimum(draft.mode)
    && draft.streamerIds.length <= selectionLimit(draft.mode);
}

function resolveDraftRange(range) {
  try {
    return resolveDateRange(range);
  } catch {
    return { startDate: "", endDate: "" };
  }
}

function calendarDayCount(startDate, endDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(startDate || ""))
    || !/^\d{4}-\d{2}-\d{2}$/.test(String(endDate || ""))) return null;
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  return Math.floor((end - start) / 86_400_000) + 1;
}

function rangeError(draft, range) {
  if (!range.startDate || !range.endDate) return "请设置完整的日期范围。";
  if (draft.mode === "self" && calendarDayCount(range.startDate, range.endDate) > 31) {
    return "主播自比当前范围最多 31 个自然日。";
  }
  return "";
}

function availabilityKeyFor(draft, range) {
  return draft.roomId && range.startDate && range.endDate
    ? [draft.roomId, draft.source, draft.mode, range.startDate, range.endDate].join(":")
    : "";
}

function sameDraft(left, right) {
  return left.roomId === right.roomId
    && left.source === right.source
    && left.mode === right.mode
    && left.streamerIds.join(",") === right.streamerIds.join(",")
    && left.range.dateRangeType === right.range.dateRangeType
    && left.range.date === right.range.date
    && left.range.startDate === right.range.startDate
    && left.range.endDate === right.range.endDate;
}

function formatUpdatedAt(timestamp) {
  if (!timestamp) return "";
  return new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit" }).format(timestamp);
}

function selfComparisonNotice(comparison) {
  if (!comparison) return "";
  if (comparison.availability?.status === "available") return "两期均有已确认场次，可读取差值与相对变化。";
  if (comparison.availability?.reason === "current_empty") return "当前范围无已确认场次，已保留上一周期证据，不计算差值。";
  if (comparison.availability?.reason === "baseline_empty") return "上一周期无已确认场次，保留当前范围证据，不计算差值。";
  return "两期均无已确认场次，调整范围后再试。";
}

function timeRangeLabel(startMinute, endMinute) {
  if (!Number.isFinite(startMinute) || !Number.isFinite(endMinute)) return "时段待核查";
  const time = (minute) => `${String(Math.floor(minute / 60) % 24).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
  return `${time(startMinute)}–${time(endMinute)}${endMinute >= 1440 ? " 次日" : ""}`;
}

function unresolvedPeriodLabel(period) {
  return period === "baseline" ? "上一周期" : "当前范围";
}

function IdentityUnresolvedPanel({ summary, onResolve }) {
  const [expanded, setExpanded] = useState(false);
  if (!summary?.sessionCount) return null;
  const panelId = "streamer-comparison-identity-unresolved";
  const sessionText = `${summary.sessionCount} 场直播待确认归属`;
  const sheetText = `${summary.dataSheetCount} 张数据单`;
  return (
    <section
      tabIndex="-1"
      className="border border-ed-warning/40 bg-ed-warning-soft text-sm text-ed-warning focus:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus"
      aria-label="待确认主播归属"
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setExpanded((value) => !value)}
        className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-ed-warning/10"
      >
        <span className="flex min-w-0 items-center gap-2">
          <CircleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span><strong>{sessionText}</strong>，含 {sheetText}，暂不计入本次主播比较。</span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold underline">
          {expanded ? "收起" : "查看并处理"}
          <ChevronDown className={`h-3.5 w-3.5 transition-transform ${expanded ? "rotate-180" : ""}`} aria-hidden="true" />
        </span>
      </button>
      {expanded ? (
        <div id={panelId} className="border-t border-ed-warning/30 px-3 py-3">
          <p className="mb-2 text-xs text-ed-ink-soft">请为下列直播数据单补充实际主播。系统不会根据主播名称猜测归属。</p>
          <ol className="space-y-2" aria-label="待确认主播归属的直播场次">
            {(summary.items || []).map((item) => (
              <li key={item.key} className="border border-ed-warning/30 bg-ed-surface px-3 py-2 text-ed-ink">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <strong>{item.businessDate} · {unresolvedPeriodLabel(item.period)} · {timeRangeLabel(item.startMinute, item.endMinute)}</strong>
                  <span className="text-xs text-ed-muted">{item.accountName || "未标注账号"}</span>
                </div>
                <ul className="mt-2 divide-y divide-ed-border border-y border-ed-border text-xs">
                  {(item.sheets || []).map((sheet, index) => {
                    const targetSheetId = Number(sheet.identityTargetLiveSheetId);
                    const canResolve = Number.isInteger(targetSheetId) && targetSheetId > 0;
                    return (
                      <li key={`${sheet.sourceSheetId || "unknown"}:${index}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                        <span>数据单 #{canResolve ? targetSheetId : sheet.sourceSheetId || "待核查"}{sheet.source === "qianchuan" ? "（对应直播数据单）" : ""}</span>
                        <button
                          type="button"
                          disabled={!canResolve}
                          onClick={() => onResolve({ ...item, sheet })}
                          className="inline-flex min-h-9 items-center gap-1 rounded-md border border-ed-warning/50 px-2 text-xs font-semibold text-ed-warning hover:bg-ed-warning-soft disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <PencilLine className="h-3.5 w-3.5" aria-hidden="true" />
                          {canResolve ? "补充实际主播" : "等待数据单定位"}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </section>
  );
}

function LoadingState() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="正在读取主播对比">
      <div className="h-36 animate-pulse border border-ed-border bg-ed-surface" />
      <div className="h-80 animate-pulse border border-ed-border bg-ed-surface" />
    </div>
  );
}

function SegmentedRadio({ label, options, value, onChange, activeClassName = "bg-ed-ink text-ed-background" }) {
  const onKeyDown = (event) => {
    const index = options.findIndex((item) => item.id === value);
    if (index < 0 || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const direction = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
    const nextIndex = event.key === "Home" ? 0
      : event.key === "End" ? options.length - 1
        : (index + direction + options.length) % options.length;
    const next = options[nextIndex];
    onChange(next.id);
    requestAnimationFrame(() => event.currentTarget.parentElement
      ?.querySelector(`[data-segmented-radio="${next.id}"]`)?.focus());
  };
  return (
    <div className="inline-flex gap-1 rounded-md border border-ed-border bg-ed-surface p-1" role="radiogroup" aria-label={label}>
      {options.map((item) => {
        const active = value === item.id;
        return (
          <button
            key={item.id}
            type="button"
            role="radio"
            data-segmented-radio={item.id}
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(item.id)}
            onKeyDown={onKeyDown}
            className={active
              ? `rounded-sm px-3 py-1.5 text-sm font-semibold ${activeClassName}`
              : "rounded-sm px-3 py-1.5 text-sm font-semibold text-ed-ink-soft hover:bg-ed-surface-soft"}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

function availabilityForCandidate({ candidateId, mode, state, data, scopeReady }) {
  if (!scopeReady) return { tone: "muted", text: "待设置来源与范围" };
  if (state === "loading") return { tone: "muted", text: "正在核对已确认场次…" };
  if (state === "error") return { tone: "danger", text: "场次可用性读取失败" };
  if (state !== "success") return { tone: "muted", text: "等待核对场次" };
  const observed = data?.availabilityByStreamerId?.[candidateId];
  if (mode === "inter") {
    const value = observed?.inter || { status: "none", confirmedSessionCount: 0 };
    if (value.status === "confirmed") return { tone: "success", text: `已确认 ${value.confirmedSessionCount} 场` };
    if (value.status === "none") return { tone: "warning", text: "当前范围无已确认场次" };
    return { tone: "warning", text: `证据待补录：${value.reason || "暂不可比较"}` };
  }
  const value = observed?.self;
  if (!value) return { tone: "warning", text: "当前与上一周期均无已确认场次" };
  const currentAvailable = value.current?.status === "confirmed" && value.current.confirmedSessionCount > 0;
  const baselineAvailable = value.baseline?.status === "confirmed" && value.baseline.confirmedSessionCount > 0;
  if (value.comparisonEligible && currentAvailable && baselineAvailable) {
    return { tone: "success", text: `当前 ${value.current.confirmedSessionCount} 场 · 上期 ${value.baseline.confirmedSessionCount} 场` };
  }
  if (currentAvailable) return { tone: "success", text: `当前 ${value.current.confirmedSessionCount} 场 · 上期暂无已确认场次（可查看当前）` };
  const current = "当前无已确认场次";
  const baseline = baselineAvailable ? `上期 ${value.baseline.confirmedSessionCount} 场` : "上期无已确认场次";
  return { tone: "warning", text: `${current} · ${baseline}` };
}

function availabilityEligibility({ draft, rangeMessage, availability, expectedAvailabilityKey }) {
  if (!draft.roomId) return { eligible: false, reason: "请先选择直播间。" };
  if (rangeMessage) return { eligible: false, reason: rangeMessage };
  if (!selectionIsValid(draft)) {
    return {
      eligible: false,
      reason: draft.mode === "self" ? "主播自比需要选择 1 位主播。" : "主播对比需要选择 2–4 位主播。",
    };
  }
  if (availability.key !== expectedAvailabilityKey || availability.status === "loading") return { eligible: false, reason: "正在核对已确认场次…" };
  if (availability.status === "error") return { eligible: false, reason: "场次可用性读取失败，请重试。" };
  if (availability.status !== "success") return { eligible: false, reason: "待设置来源与范围。" };

  const observed = availability.data?.availabilityByStreamerId || {};
  if (draft.mode === "inter") {
    const invalid = draft.streamerIds.find((id) => {
      const item = observed[id]?.inter;
      return item?.status !== "confirmed" || !(item?.confirmedSessionCount > 0);
    });
    return invalid
      ? { eligible: false, reason: "所选主播需各有至少 1 场已确认数据，补齐后再开始对比。" }
      : { eligible: true, reason: "已确认场次齐全，可开始对比。" };
  }
  const item = observed[draft.streamerIds[0]]?.self;
  const currentAvailable = item?.current?.status === "confirmed" && item.current.confirmedSessionCount > 0;
  const baselineAvailable = item?.baseline?.status === "confirmed" && item.baseline.confirmedSessionCount > 0;
  if (!currentAvailable) {
    return { eligible: false, reason: "主播自比需要当前范围至少有 1 场已确认场次。" };
  }
  if (item?.comparisonEligible && baselineAvailable) {
    return { eligible: true, view: "comparison", reason: "当前范围与上一周期均有已确认场次。" };
  }
  return {
    eligible: true,
    view: "current-only",
    reason: "上一周期暂无已确认场次，将只展示当前范围数据。",
  };
}

function draftSelectionNames(candidates, streamerIds) {
  const byId = new Map(candidates.map((candidate) => [positiveInteger(candidate.id), candidate.name]));
  return streamerIds.map((streamerId) => ({ id: streamerId, name: byId.get(streamerId) || `主播 #${streamerId}` }));
}

function RosterPicker({ candidates, mode, selectedIds, availability, scopeReady, availabilityIsCurrent, onToggle, onRetry }) {
  const limit = selectionLimit(mode);
  const selection = draftSelectionNames(candidates, selectedIds);
  return (
    <section className="border border-ed-border bg-ed-surface" aria-labelledby="streamer-roster-heading">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-ed-border px-3 py-3">
        <div>
          <h2 id="streamer-roster-heading" className="font-semibold text-ed-ink">主播名册</h2>
          <p className="mt-0.5 text-xs text-ed-muted">完整名册独立显示；{mode === "self" ? "选择 1 位主播自比。" : "最多选择 4 位主播进行比较。"}</p>
        </div>
        <div className="flex items-center gap-2">
          {availability.status === "error" ? <button type="button" onClick={onRetry} className="text-xs font-semibold text-ed-primary hover:underline">重试可用性</button> : null}
          <span className="font-mono text-xs text-ed-muted">已选 {selectedIds.length} / {limit}</span>
        </div>
      </header>
      {selection.length ? (
        <div className="flex flex-wrap gap-2 border-b border-ed-border bg-ed-surface-soft px-3 py-2">
          {selection.map((item) => (
            <span key={item.id} className="inline-flex items-center gap-1 rounded-md border border-ed-primary/40 bg-ed-primary/10 px-2 py-1 text-xs font-semibold text-ed-primary">
              {item.name}
              <button type="button" onClick={() => onToggle(item.id)} aria-label={`移除 ${item.name}`} className="rounded-sm text-ed-primary hover:bg-ed-surface">
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      {!candidates.length ? (
        <p className="px-3 py-8 text-center text-sm text-ed-muted">先选择直播间以载入当前主播名册。</p>
      ) : (
        <ul className="grid divide-y divide-ed-border sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:grid-cols-4">
          {candidates.map((candidate) => {
            const id = positiveInteger(candidate.id);
            if (!id) return null;
            const selected = selectedIds.includes(id);
            const disabled = !selected && selectedIds.length >= limit;
            const availabilityText = availabilityForCandidate({
              candidateId: id,
              mode,
              state: availabilityIsCurrent ? availability.status : "loading",
              data: availabilityIsCurrent ? availability.data : null,
              scopeReady,
            });
            const toneClass = availabilityText.tone === "success"
              ? "text-ed-success"
              : availabilityText.tone === "danger"
                ? "text-ed-danger"
                : availabilityText.tone === "warning"
                  ? "text-ed-warning"
                  : "text-ed-muted";
            return (
              <li key={id} className="min-w-0">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onToggle(id)}
                  className={selected
                    ? "flex w-full items-center gap-2 bg-ed-primary/5 px-3 py-2.5 text-left"
                    : "flex w-full items-center gap-2 px-3 py-2.5 text-left hover:bg-ed-surface-soft disabled:cursor-not-allowed disabled:opacity-45"}
                >
                  <span className={selected
                    ? "grid h-5 w-5 shrink-0 place-items-center rounded border border-ed-primary bg-ed-primary text-ed-background"
                    : "h-5 w-5 shrink-0 rounded border border-ed-border bg-ed-surface"}
                  >
                    {selected ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : null}
                  </span>
                  <span className="min-w-0">
                    <strong className="block truncate text-sm text-ed-ink">{candidate.name}</strong>
                    <small className={`block truncate text-[11px] ${toneClass}`}>{availabilityText.text}</small>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function TableSection({
  title,
  description,
  rows,
  columns,
  tableId,
  emptyText,
  filters = [],
  defaultSort = {},
  getRowKey,
  onRowActivate,
  isRowActivatable,
}) {
  const [sort, setSort] = useState(() => ({
    key: defaultSort.key || "",
    direction: defaultSort.direction === "asc" ? "asc" : "desc",
  }));

  useEffect(() => {
    setSort({
      key: defaultSort.key || "",
      direction: defaultSort.direction === "asc" ? "asc" : "desc",
    });
  }, [tableId, defaultSort.direction, defaultSort.key]);

  const handleSort = (key) => {
    setSort((current) => ({
      key,
      direction: current.key === key && current.direction === "asc" ? "desc" : "asc",
    }));
  };

  return (
    <section className="border border-ed-border bg-ed-surface" aria-labelledby={`${tableId}-heading`}>
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-ed-border px-3 py-3">
        <div>
          <h2 id={`${tableId}-heading`} className="font-semibold text-ed-ink">{title}</h2>
          <p className="mt-0.5 text-xs text-ed-muted">{description}</p>
        </div>
        <span className="rounded-md bg-ed-surface-soft px-2 py-1 font-mono text-xs text-ed-muted">共 {rows.length} 行</span>
      </header>
      <DataTable
        tableId={tableId}
        columns={columns}
        rows={rows}
        sortKey={sort.key}
        sortDirection={sort.direction}
        onSort={handleSort}
        filterDefinitions={filters}
        getRowKey={getRowKey}
        onRowActivate={onRowActivate}
        isRowActivatable={isRowActivatable}
        emptyText={emptyText}
        maxHeight="620px"
      />
    </section>
  );
}

function rowKeyForDimension(dimension) {
  if (dimension === "account") return (row) => `${row.streamerId}:${row.accountKey}`;
  if (dimension === "slot") return (row) => `${row.streamerId}:${row.slotStartMinute}`;
  if (dimension === "session") return (row) => row.historyKey || row.hostSessionId;
  return (row) => row.streamerId;
}

function openableEvidenceSegments(row) {
  return (row?.evidenceSegments || []).filter((segment) =>
    segment?.coverageStatus === "included" && Number.isInteger(segment?.sourceSheetId)
  );
}

function canActivateHistory(row) {
  return openableEvidenceSegments(row).length > 0;
}

function evidenceLabel(segment) {
  const source = segment.source === "qianchuan" ? "千川数据" : "直播数据";
  const time = Number.isFinite(segment.startMinute) && Number.isFinite(segment.endMinute)
    ? ` · ${String(Math.floor(segment.startMinute / 60)).padStart(2, "0")}:${String(segment.startMinute % 60).padStart(2, "0")}–${String(Math.floor(segment.endMinute / 60)).padStart(2, "0")}:${String(segment.endMinute % 60).padStart(2, "0")}`
    : "";
  const sheet = Number.isInteger(segment.sourceSheetId) ? `数据单 #${segment.sourceSheetId}` : "无可打开数据单";
  return `${source} · ${segment.coverageStatus} · ${sheet}${segment.accountName ? ` · ${segment.accountName}` : ""}${time}`;
}

function sheetTarget(segment) {
  return segment.source === "qianchuan" ? "/qianchuan-data" : "/live-data";
}

function EvidenceChooser({ state, onClose, onNavigate }) {
  const row = state?.row;
  const segments = row?.evidenceSegments || [];
  return (
    <Dialog open={Boolean(row)} onClose={onClose} className="relative z-50">
      <div className="fixed inset-0 bg-ed-ink/45" aria-hidden="true" />
      <div className="fixed inset-0 overflow-y-auto p-4 sm:p-8">
        <div className="flex min-h-full items-center justify-center">
          <Dialog.Panel className="w-full max-w-2xl border border-ed-border bg-ed-surface shadow-xl">
            <header className="flex items-start justify-between gap-3 border-b border-ed-border px-4 py-3">
              <div>
                <Dialog.Title className="font-semibold text-ed-ink">选择要核查的数据单</Dialog.Title>
                <p className="mt-1 text-xs text-ed-muted">该历史场次包含多段或不完整证据；请选择一张已确认的数据单进入详情。</p>
              </div>
              <button type="button" onClick={onClose} aria-label="关闭数据单选择" className="rounded-md p-1 text-ed-ink-soft hover:bg-ed-surface-soft"><X className="h-4 w-4" /></button>
            </header>
            <ul className="divide-y divide-ed-border p-2">
              {segments.map((segment, index) => {
                const openable = segment.coverageStatus === "included" && Number.isInteger(segment.sourceSheetId);
                return (
                  <li key={`${segment.sourceSheetId || "none"}:${index}`}>
                    <button
                      type="button"
                      disabled={!openable}
                      onClick={() => onNavigate(segment)}
                      className="w-full px-3 py-3 text-left text-sm text-ed-ink hover:bg-ed-surface-soft disabled:cursor-not-allowed disabled:text-ed-muted"
                    >
                      <span className="block font-semibold">{evidenceLabel(segment)}</span>
                      <small className="mt-1 block text-xs text-ed-muted">{openable ? "打开此数据单核查" : "该段证据未完成，暂不能打开"}</small>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Dialog.Panel>
        </div>
      </div>
    </Dialog>
  );
}

export default function StreamerComparisonPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const requestIdRef = useRef(0);
  const resultSummaryRef = useRef(null);
  const identityFeedbackRef = useRef(null);
  const focusResultAfterApplyRef = useRef(false);
  const draftRevisionRef = useRef(0);
  const [evidenceChooser, setEvidenceChooser] = useState(null);
  const [roomUndo, setRoomUndo] = useState(null);
  const [identityResolutionFeedback, setIdentityResolutionFeedback] = useState("");
  const search = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const applied = useMemo(() => draftFromSearch(search), [search]);
  const appliedDimension = comparisonDimension(search);
  const identityResolvedSheetId = positiveInteger(search.get("identityResolvedSheetId"));
  const returnTo = String(search.get("returnTo") || "").startsWith("/streamers") ? String(search.get("returnTo")) : "";
  const appliedDateRange = useMemo(() => resolveDraftRange(applied.range), [applied.range]);
  const appliedKey = [applied.source, applied.roomId || "", applied.mode, appliedDateRange.startDate, appliedDateRange.endDate, applied.streamerIds.join(",")].join(":");
  // dimension 只改变展示 tab，不应让同一已应用条件重新读取 overview。
  const appliedSnapshot = useMemo(() => applied, [appliedKey]);
  const [draft, setDraft] = useState(applied);
  const [draftError, setDraftError] = useState("");
  const [rooms, setRooms] = useState([]);
  const [streamers, setStreamers] = useState([]);
  const [contextError, setContextError] = useState("");
  const [state, setState] = useState({ requestKey: "", dataKey: "", snapshot: null, data: null, loading: false, error: "", updatedAt: 0 });

  useEffect(() => {
    setDraft(applied);
    setDraftError("");
    setRoomUndo(null);
    setIdentityResolutionFeedback("");
  }, [appliedKey]);

  const updateSearch = useCallback((patch) => {
    const next = new URLSearchParams(location.search);
    Object.entries(patch).forEach(([key, value]) => {
      if (value === undefined || value === null || value === "") next.delete(key);
      else next.set(key, String(value));
    });
    navigate({ pathname: location.pathname, search: `?${next.toString()}` }, { replace: true });
  }, [location.pathname, location.search, navigate]);

  const loadContext = useCallback(async () => {
    setContextError("");
    try {
      const roomResponse = await api.get("/api/schedules/rooms");
      const streamerResponse = await api.get("/api/schedules/streamers");
      setRooms(roomResponse.data || []);
      setStreamers(streamerResponse.data || []);
    } catch (error) {
      setContextError(error.message || "读取直播间或主播名册失败");
    }
  }, []);

  useEffect(() => {
    loadContext();
  }, [loadContext]);

  const canLoadApplied = Boolean(applied.roomId && selectionIsValid(applied) && !rangeError(applied, appliedDateRange));
  const appliedRequest = useMemo(() => ({
    source: applied.source,
    mode: applied.mode,
    startDate: appliedDateRange.startDate,
    endDate: appliedDateRange.endDate,
    roomId: applied.roomId,
    focusStreamerId: applied.streamerIds[0],
    streamerIds: applied.streamerIds,
  }), [appliedKey]);
  const loadOverview = useCallback(async () => {
    if (!canLoadApplied) return;
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    setState((current) => ({ ...current, requestKey: appliedKey, loading: true, error: "" }));
    try {
      const response = await fetchStreamerComparisonOverview(appliedRequest);
      if (requestId !== requestIdRef.current) return;
      setState({ requestKey: appliedKey, dataKey: appliedKey, snapshot: appliedSnapshot, data: response.data || response, loading: false, error: "", updatedAt: Date.now() });
    } catch (error) {
      if (requestId !== requestIdRef.current) return;
      setState((current) => ({ ...current, requestKey: appliedKey, loading: false, error: error.message || "读取主播对比失败" }));
    }
  }, [appliedKey, appliedRequest, appliedSnapshot, canLoadApplied]);

  useEffect(() => {
    if (!canLoadApplied) {
      requestIdRef.current += 1;
      return;
    }
    loadOverview();
  }, [canLoadApplied, loadOverview]);

  useEffect(() => {
    if (!focusResultAfterApplyRef.current || state.loading || !state.data || !state.snapshot) return;
    focusResultAfterApplyRef.current = false;
    requestAnimationFrame(() => resultSummaryRef.current?.focus());
  }, [state.data, state.loading, state.snapshot]);

  const draftDateRange = useMemo(() => resolveDraftRange(draft.range), [draft.range]);
  const draftRangeError = rangeError(draft, draftDateRange);
  const scopeReady = Boolean(draft.roomId && !draftRangeError);
  const availability = useStreamerAvailability({
    roomId: scopeReady ? draft.roomId : null,
    source: draft.source,
    mode: draft.mode,
    startDate: scopeReady ? draftDateRange.startDate : "",
    endDate: scopeReady ? draftDateRange.endDate : "",
  });
  const expectedAvailabilityKey = availabilityKeyFor(draft, draftDateRange);
  const availabilityIsCurrent = availability.key === expectedAvailabilityKey;
  const eligibility = availabilityEligibility({ draft, rangeMessage: draftRangeError, availability, expectedAvailabilityKey });

  const draftRoom = rooms.find((room) => roomIdOf(room) === draft.roomId) || null;
  const draftCandidates = useMemo(() => roomStreamerCandidates(streamers, draftRoom), [draftRoom, streamers]);
  const draftChanged = !sameDraft(draft, applied);
  const resultDraft = state.snapshot || applied;
  const resultSource = resultDraft.source;
  const resultMode = resultDraft.mode;
  const resultRoom = rooms.find((room) => roomIdOf(room) === resultDraft.roomId) || null;
  const resultCandidates = useMemo(() => roomStreamerCandidates(streamers, resultRoom), [resultRoom, streamers]);
  const resultCandidateIds = new Set(resultCandidates.map((candidate) => positiveInteger(candidate.id)).filter(Boolean));
  const resultNotCurrentIds = resultDraft.streamerIds.filter((id) => !resultCandidateIds.has(id));
  const hasCurrentData = Boolean(state.data && state.dataKey === appliedKey);
  const hasResultData = Boolean(state.data && state.snapshot);
  const isFirstLoad = state.loading && !state.data;
  const missingSelectedIds = hasCurrentData ? state.data?.missingSelectedStreamerIds || [] : [];
  const currentEmptySelectedIds = hasCurrentData ? state.data?.currentEmptySelectedStreamerIds || [] : [];
  const resultSelfComparison = hasResultData && resultMode === "self" ? state.data?.comparison : null;
  const currentOnlySelfResult = resultSelfComparison?.availability?.status === "missing_baseline";
  const presentationMode = currentOnlySelfResult ? "current" : resultMode;
  const selfComparison = hasCurrentData ? resultSelfComparison : null;
  const table = useMemo(() => comparisonTable({ mode: presentationMode, dimension: appliedDimension, source: resultSource, data: state.data, candidates: resultCandidates, selectedIds: resultDraft.streamerIds }), [appliedDimension, presentationMode, resultCandidates, resultDraft.streamerIds, resultSource, state.data]);
  const history = useMemo(() => historyTable({ mode: presentationMode, source: resultSource, data: state.data }), [presentationMode, resultSource, state.data]);

  useEffect(() => {
    if (!identityResolvedSheetId || !hasCurrentData) return;
    const remainingCount = state.data?.identityUnresolved?.sessionCount || 0;
    setIdentityResolutionFeedback(remainingCount
      ? `数据单 #${identityResolvedSheetId} 的实际主播已保存；当前仍有 ${remainingCount} 场直播待确认归属。`
      : `数据单 #${identityResolvedSheetId} 的实际主播已保存；当前范围内已没有待确认归属的直播场次。`);
    updateSearch({ identityResolvedSheetId: null });
    requestAnimationFrame(() => identityFeedbackRef.current?.focus());
  }, [hasCurrentData, identityResolvedSheetId, state.data, updateSearch]);

  const replaceDraft = (next) => {
    draftRevisionRef.current += 1;
    setRoomUndo(null);
    setDraft(next);
    setDraftError("");
  };
  const handleModeChange = (mode) => replaceDraft({ ...draft, mode, streamerIds: mode === "self" ? draft.streamerIds.slice(0, 1) : draft.streamerIds });
  const handleRoomChange = (value) => {
    const roomId = positiveInteger(value);
    const nextRoom = rooms.find((room) => roomIdOf(room) === roomId) || null;
    const allowedIds = new Set(roomStreamerCandidates(streamers, nextRoom).map((candidate) => positiveInteger(candidate.id)).filter(Boolean));
    const nextIds = draft.streamerIds.filter((id) => allowedIds.has(id));
    const removedCount = draft.streamerIds.length - nextIds.length;
    const next = { ...draft, roomId, streamerIds: nextIds };
    draftRevisionRef.current += 1;
    setDraft(next);
    setDraftError("");
    setRoomUndo(removedCount ? { previousDraft: draft, revision: draftRevisionRef.current, removedCount } : null);
  };
  const undoRoomChange = () => {
    if (!roomUndo || roomUndo.revision !== draftRevisionRef.current) return;
    draftRevisionRef.current += 1;
    setDraft(roomUndo.previousDraft);
    setRoomUndo(null);
    setDraftError("");
  };
  const toggleStreamer = (streamerId) => {
    if (draft.streamerIds.includes(streamerId)) return replaceDraft({ ...draft, streamerIds: draft.streamerIds.filter((id) => id !== streamerId) });
    if (draft.mode === "self") return replaceDraft({ ...draft, streamerIds: [streamerId] });
    if (draft.streamerIds.length < selectionLimit(draft.mode)) replaceDraft({ ...draft, streamerIds: [...draft.streamerIds, streamerId] });
  };
  const applyComparison = () => {
    if (!eligibility.eligible) {
      setDraftError(eligibility.reason);
      return;
    }
    focusResultAfterApplyRef.current = true;
    updateSearch({ roomId: draft.roomId, source: draft.source, mode: draft.mode, streamerIds: draft.streamerIds.join(","), focusStreamerId: draft.streamerIds[0], accountName: null, dateRangeType: draft.range.dateRangeType, date: draft.range.date, startDate: draft.range.startDate, endDate: draft.range.endDate });
  };
  const navigateEvidence = (segment) => {
    if (!Number.isInteger(segment?.sourceSheetId)) return;
    setEvidenceChooser(null);
    navigate(`${sheetTarget(segment)}?date=${encodeURIComponent(segment.businessDate)}&sheetId=${segment.sourceSheetId}`);
  };
  const closeEvidenceChooser = () => {
    const trigger = evidenceChooser?.trigger;
    setEvidenceChooser(null);
    requestAnimationFrame(() => trigger?.focus?.());
  };
  const openHistorySheet = (row) => {
    const segments = row?.evidenceSegments || [];
    const openable = openableEvidenceSegments(row);
    if (!openable.length) return;
    if (segments.length === 1 && openable.length === 1) return navigateEvidence(openable[0]);
    setEvidenceChooser({ row, trigger: document.activeElement });
  };
  const openIdentityEditor = useCallback(({ businessDate, sheet }) => {
    const sheetId = positiveInteger(sheet?.identityTargetLiveSheetId);
    if (!sheetId) return;
    const returnTo = `${location.pathname}${location.search}`;
    const target = new URLSearchParams({
      date: businessDate,
      sheetId: String(sheetId),
      openContext: "actual-streamer",
      returnTo,
    });
    navigate(`/live-data?${target.toString()}`);
  }, [location.pathname, location.search, navigate]);

  const activeMode = MODES.find((item) => item.id === draft.mode) || MODES[0];
  const appliedDescription = hasResultData
    ? `${resultRoom?.name || `直播间 ${resultDraft.roomId}`} · ${resultMode === "self" ? (currentOnlySelfResult ? "1 位主播当前范围表现" : "1 位主播自比") : `${resultDraft.streamerIds.length} 位主播`} · ${resultSource === "live" ? "直播数据" : "千川数据"}`
    : "尚未开始对比";
  const showMobileCta = eligibility.eligible && (!hasResultData || draftChanged);
  const actionLabel = eligibility.view === "current-only"
    ? (hasResultData ? "更新当前数据" : "查看当前数据")
    : (hasResultData ? "更新对比" : "开始对比");

  return (
    <div className="mx-auto flex min-h-full max-w-[1800px] flex-col gap-4 pb-24 md:pb-8">
      <header className="flex flex-col justify-between gap-3 border-b border-ed-border pb-4 xl:flex-row xl:items-end">
        <div>
          <p className="text-xs font-semibold text-ed-muted">分析 · 主播表现</p>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold text-ed-ink">主播比较</h1>
            {returnTo ? <button type="button" onClick={() => navigate(returnTo)} className="inline-flex items-center gap-1 text-xs font-semibold text-ed-ink-soft hover:text-ed-ink"><ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />返回主播管理</button> : null}
          </div>
          <p className="mt-1 text-sm text-ed-ink-soft">直播间代表品；按主播进入比较，账号、场次和固定 2 小时时段均为结果分析维度。</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-ed-muted">{state.updatedAt ? `结果更新于 ${formatUpdatedAt(state.updatedAt)}` : ""}</span>
          <button type="button" onClick={loadOverview} disabled={state.loading || !canLoadApplied} className="inline-flex h-9 items-center gap-2 rounded-md border border-ed-border bg-ed-surface px-3 text-sm font-semibold text-ed-ink hover:bg-ed-surface-soft disabled:text-ed-muted">
            <RefreshCw className={`h-4 w-4 ${state.loading ? "animate-spin" : ""}`} aria-hidden="true" />刷新结果
          </button>
        </div>
      </header>

      <section className="border border-ed-border bg-ed-surface" aria-labelledby="comparison-setup-heading">
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-ed-border px-3 py-3">
          <div>
            <h2 id="comparison-setup-heading" className="font-semibold text-ed-ink">比较条件</h2>
            <ol className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ed-muted"><li>1. 直播间</li><li>2. 比较方式与主播</li><li>3. 来源与范围</li><li>4. 开始或更新</li></ol>
          </div>
          {draftChanged ? <span className="rounded-md border border-ed-warning/40 bg-ed-warning-soft px-2 py-1 text-xs text-ed-warning">条件待应用</span> : null}
        </header>
        <div className="grid gap-4 p-3 xl:grid-cols-[minmax(300px,0.9fr)_minmax(360px,1.1fr)]">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-sm font-semibold text-ed-ink" htmlFor="streamer-comparison-room">直播间（品）</label>
              <select id="streamer-comparison-room" value={draft.roomId || ""} onChange={(event) => handleRoomChange(event.target.value)} className="h-10 min-w-[180px] flex-1 rounded-md border border-ed-border bg-ed-surface px-3 text-sm font-semibold text-ed-ink outline-none focus:border-ed-primary" disabled={!rooms.length}>
                <option value="">选择直播间</option>
                {rooms.map((room) => { const id = roomIdOf(room); return id ? <option key={id} value={id}>{room.name || `直播间 ${id}`}</option> : null; })}
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-semibold text-ed-ink">比较方式</span><SegmentedRadio label="比较方式" options={MODES} value={draft.mode} onChange={handleModeChange} /></div>
            <p className="text-xs text-ed-muted">{activeMode.hint}</p>
          </div>
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-semibold text-ed-ink">数据来源</span><SegmentedRadio label="数据来源" options={DATA_SOURCES} value={draft.source} onChange={(source) => replaceDraft({ ...draft, source })} activeClassName="bg-ed-primary text-ed-background" /></div>
            <DateRangeFilter params={draft.range} onChange={(range) => replaceDraft({ ...draft, range })} allowedTypeIds={COMPARISON_RANGE_TYPE_IDS} visibleTypeIds={COMPARISON_VISIBLE_RANGE_TYPE_IDS} />
            {draftRangeError ? <p role="alert" className="text-xs font-semibold text-ed-danger">{draftRangeError}</p> : null}
          </div>
        </div>
      </section>

      {roomUndo ? <section className="flex flex-wrap items-center justify-between gap-3 border border-ed-info/40 bg-ed-info-soft px-3 py-2 text-sm text-ed-info"><span>已清空 {roomUndo.removedCount} 位不属于新直播间的主播。</span><button type="button" onClick={undoRoomChange} className="inline-flex items-center gap-1 font-semibold underline"><RotateCcw className="h-3.5 w-3.5" />撤销</button></section> : null}

      <RosterPicker candidates={draftCandidates} mode={draft.mode} selectedIds={draft.streamerIds} availability={availability} scopeReady={scopeReady} availabilityIsCurrent={availabilityIsCurrent} onToggle={toggleStreamer} onRetry={availability.retry} />

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ed-border pb-3">
        <p className="text-sm text-ed-ink-soft">{draftError || eligibility.reason || (draftChanged ? "条件已调整，点击按钮后重新计算。" : "效率与规模分别展示，不计算综合排名。")}</p>
        <button type="button" onClick={applyComparison} disabled={!eligibility.eligible || (!draftChanged && hasResultData)} className="hidden h-10 rounded-md bg-ed-primary px-4 text-sm font-semibold text-ed-background hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45 md:block">{actionLabel}</button>
      </div>

      {showMobileCta ? <div className="fixed inset-x-0 bottom-0 z-40 border-t border-ed-border bg-ed-surface/95 p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] backdrop-blur md:hidden"><button type="button" onClick={applyComparison} className="h-11 w-full rounded-md bg-ed-primary px-4 text-sm font-semibold text-ed-background">{actionLabel}</button></div> : null}

      {contextError ? <section role="alert" className="flex items-center justify-between gap-3 border border-ed-danger/40 bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger"><span>直播间或主播名册读取失败：{contextError}</span><button type="button" onClick={loadContext} className="font-semibold underline">重试</button></section> : null}
      {state.error ? <section role="alert" className="flex items-center justify-between gap-3 border border-ed-danger/40 bg-ed-danger-soft px-3 py-2 text-sm text-ed-danger"><span>{state.error}{hasResultData ? "，保留上次成功结果。" : ""}</span><button type="button" onClick={loadOverview} className="font-semibold underline">重试</button></section> : null}
      {state.loading && hasResultData ? <section className="border border-ed-info/40 bg-ed-info-soft px-3 py-2 text-sm text-ed-info">正在更新对比，表内暂保留上一版已成功结果。</section> : null}
      {hasCurrentData && missingSelectedIds.length ? <section className="border border-ed-warning/40 bg-ed-warning-soft px-3 py-2 text-sm text-ed-warning">已保留 {missingSelectedIds.length} 位已选主播；他们在当前范围无已确认场次，不以 0 值参与平均或排序。</section> : null}
      {hasCurrentData && !missingSelectedIds.length && currentEmptySelectedIds.length ? <section className="border border-ed-warning/40 bg-ed-warning-soft px-3 py-2 text-sm text-ed-warning">当前范围无已确认场次；已保留上一周期历史证据，所有差值均标记为不可计算。</section> : null}
      {selfComparison ? <section className="border border-ed-info/40 bg-ed-info-soft px-3 py-2 text-sm text-ed-info">{currentOnlySelfResult
        ? `当前范围 ${selfComparison.currentRange?.startDate} 至 ${selfComparison.currentRange?.endDate}（${selfComparison.currentRange?.dayCount} 天）。上一周期暂无已确认场次，以下仅展示当前范围数据。`
        : `当前范围 ${selfComparison.currentRange?.startDate} 至 ${selfComparison.currentRange?.endDate}（${selfComparison.currentRange?.dayCount} 天） · 对比上一周期 ${selfComparison.baselineRange?.startDate} 至 ${selfComparison.baselineRange?.endDate}。${selfComparisonNotice(selfComparison)}`}</section> : null}

      {isFirstLoad ? <LoadingState /> : !canLoadApplied && !hasResultData ? (
        <section className="border border-dashed border-ed-border bg-ed-surface px-4 py-12 text-center"><h2 className="font-semibold text-ed-ink">从直播间开始配置主播比较</h2><p className="mt-1 text-sm text-ed-muted">主播对比至少选择 2 位；主播自比选择 1 位。账号、场次和时段只在结果中切换。</p></section>
      ) : hasResultData ? (
        <div className="space-y-4">
          <section className="border border-ed-border bg-ed-surface" aria-label="分析维度" ref={resultSummaryRef} tabIndex="-1">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-ed-border px-3 py-3">
              <div><h2 className="font-semibold text-ed-ink">已应用：{appliedDescription}</h2><p className="mt-0.5 text-xs text-ed-muted">主表保留全部字段；使用“列设置”可固定、隐藏和调整字段顺序。</p></div>
              <span className="rounded-md bg-ed-surface-soft px-2 py-1 text-xs text-ed-muted">历史证据 {history.rows.length} 场</span>
            </header>
            {resultNotCurrentIds.length ? <p className="border-b border-ed-warning/30 bg-ed-warning-soft px-3 py-2 text-xs text-ed-warning">该结果按原直播间与原选择生成；其中 {resultNotCurrentIds.length} 位主播已不在当前可选名册，结果仍保留作历史核查。</p> : null}
            {identityResolutionFeedback ? <section ref={identityFeedbackRef} tabIndex="-1" role="status" aria-live="polite" className="border-b border-ed-success/30 bg-ed-success-soft px-3 py-2 text-sm text-ed-success focus:outline-none focus-visible:ring-2 focus-visible:ring-ed-focus">{identityResolutionFeedback}</section> : null}
            {hasCurrentData ? <IdentityUnresolvedPanel summary={state.data?.identityUnresolved} onResolve={openIdentityEditor} /> : null}
            <div className="flex flex-wrap gap-1 px-3 py-2" role="tablist" aria-label="分析维度">
              {DIMENSIONS.map((item) => {
                const active = appliedDimension === item.id;
                const label = resultMode === "self" && item.id === "overview" ? item.selfLabel : item.label;
                return <button key={item.id} type="button" role="tab" aria-selected={active} onClick={() => updateSearch({ dimension: item.id })} className={active ? "rounded-md bg-ed-ink px-3 py-1.5 text-sm font-semibold text-ed-background" : "rounded-md px-3 py-1.5 text-sm font-semibold text-ed-ink-soft hover:bg-ed-surface-soft"}>{label}</button>;
              })}
            </div>
          </section>
          <TableSection {...table} getRowKey={rowKeyForDimension(appliedDimension)} onRowActivate={appliedDimension === "session" ? openHistorySheet : undefined} isRowActivatable={appliedDimension === "session" ? canActivateHistory : undefined} />
          {appliedDimension !== "session" ? <TableSection title="历史场次数据" description={currentOnlySelfResult ? "当前范围的每一场历史证据均独立保留；只有已确认的数据单可打开核查。" : resultMode === "self" ? "当前范围与上一周期的每一场历史证据均独立保留；只有已确认的数据单可打开核查。" : "已选主播的历史场次保留直播链与数据单证据；不完整证据不会伪装为可打开数据。"} rows={history.rows} columns={history.columns} filters={history.filters} defaultSort={history.defaultSort} tableId={history.tableId} emptyText="当前选择在此范围没有历史场次" getRowKey={(row) => row.historyKey || row.hostSessionId} onRowActivate={openHistorySheet} isRowActivatable={canActivateHistory} /> : null}
        </div>
      ) : (
        <section className="border border-dashed border-ed-border bg-ed-surface px-4 py-12 text-center"><h2 className="font-semibold text-ed-ink">当前范围没有可比较数据</h2><p className="mt-1 text-sm text-ed-muted">千川来源缺失不会回退到直播数据；可调整来源或日期范围后再次开始对比。</p></section>
      )}
      <EvidenceChooser state={evidenceChooser} onClose={closeEvidenceChooser} onNavigate={navigateEvidence} />
    </div>
  );
}
