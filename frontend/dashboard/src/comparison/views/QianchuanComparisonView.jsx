import { useEffect, useMemo, useRef, useState } from "react";
import { Card, Text, Title } from "@tremor/react";
import { adaptInterpretGroup, adaptSheetToComparisonRow } from "../api";
import AccountSummary from "../components/AccountSummary";
import SummaryBoard from "../components/SummaryBoard";
import CoverageText from "../components/CoverageText";
import DataTable from "../components/DataTable";
import SessionDetailLink from "../components/SessionDetailLink";
import { formatMetric } from "../metrics";
import { resolveComparisonAccountNames } from "../accountScope";
import { ANOMALY_CELL_CLASS_NAME } from "../anomalyThresholds";
import {
  buildQianchuanAccountSummaries,
  normalizeQianchuanComparisonRow,
  QIANCHUAN_HOURLY_TABLE_FIELDS,
  QIANCHUAN_COMPARISON_TABLE_FIELDS,
} from "../qianchuanComparisonModel";
import { buildDateCoverage } from "../utils";
import {
  buildComparisonNavigationContext,
  getComparisonTableNavigationState,
  resolveComparisonRoom,
  restoreComparisonTableSort,
} from "../comparisonState";

function useSort(initial) {
  const [sort, setSort] = useState(initial);
  const handleSort = (key) => {
    setSort((prev) =>
      prev.key === key
        ? { key, direction: prev.direction === "asc" ? "desc" : "asc" }
        : { key, direction: "desc" }
    );
  };
  return [sort, handleSort];
}

function metricColumn(field) {
  return {
    key: field.key,
    label: field.label,
    align: "right",
    width: field.width || 136,
    format: (value) => formatMetric(value, field.kind),
    getCellClassName: (_value, row) => {
      const anomalyKeys = field.anomalyKeys || [field.key];
      return anomalyKeys.some((key) => row?.anomalyFieldKeys?.includes(key))
        ? ANOMALY_CELL_CLASS_NAME
        : "";
    },
  };
}

function formatQianchuanCaption(summary) {
  if (summary.anomalyCount > 0) return `${summary.caption} · 异常 ${summary.anomalyCount}`;
  return summary.caption;
}

function buildQianchuanMetrics(summary) {
  const hasAnomaly = summary.anomalyCount > 0;
  return [
    {
      label: "消耗 / 支付ROI",
      value: (
        <>
          <span>{formatMetric(summary.spend, "currency")}</span>
          <span className="text-ed-muted">/</span>
          <span>{formatMetric(summary.paymentRoi, "multiple")}</span>
        </>
      ),
    },
    {
      label: "净成交 / 净成交ROI",
      value: (
        <>
          <span>{formatMetric(summary.netAmount, "currency")}</span>
          <span className="text-ed-muted">/</span>
          <span>{formatMetric(summary.netRevenueRoi, "multiple")}</span>
        </>
      ),
    },
    {
      label: "订单 / 客单价",
      value: (
        <>
          <span>{formatMetric(summary.totalOrders, "counter")}</span>
          <span className="text-ed-muted">/</span>
          <span>{formatMetric(summary.averageOrderValue, "currency")}</span>
        </>
      ),
    },
    {
      label: "曝光进入 / 观看成交",
      value: (
        <>
          <span>{formatMetric(summary.exposureViewRate, "ratio")}</span>
          <span className="text-ed-muted">/</span>
          <span>{formatMetric(summary.viewConversionRate, "ratio")}</span>
        </>
      ),
    },
    {
      label: "观看 / 下播人数",
      value: (
        <>
          <span>{formatMetric(summary.viewers, "counter")}</span>
          <span className="text-ed-muted">/</span>
          <span>{formatMetric(summary.onlineViewers, "counter")}</span>
        </>
      ),
    },
    {
      label: "GPM / 商品点击率",
      value: (
        <>
          <span>{formatMetric(summary.gpm, "currency")}</span>
          <span className="text-ed-muted">/</span>
          <span>{formatMetric(summary.productClickRate, "ratio")}</span>
        </>
      ),
    },
    {
      label: "1小时退款率 / 异常",
      tone: hasAnomaly ? "danger" : undefined,
      value: (
        <>
          <span>{formatMetric(summary.refundRate1h, "ratio")}</span>
          <span className="text-ed-muted">/</span>
          <span>{formatMetric(summary.anomalyCount, "counter")}</span>
        </>
      ),
    },
  ];
}

function formatMinutes(minutes) {
  if (!Number.isFinite(minutes)) return "—";
  const dayOffset = Math.floor(minutes / 1440);
  const minuteOfDay = minutes % 1440;
  const h = Math.floor(minuteOfDay / 60);
  const m = Math.floor(minuteOfDay) % 60;
  const label = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  return dayOffset > 0 ? `次日${label}` : label;
}

function buildTimeCoverage(sheets) {
  const ranges = [
    ...new Map(
      (sheets || [])
        .map((sheet) => ({
          start: Number(sheet.startMinute ?? sheet.start_minute),
          end: Number(sheet.endMinute ?? sheet.end_minute),
        }))
        .filter((range) => Number.isFinite(range.start) && Number.isFinite(range.end))
        .map((range) => [`${range.start}-${range.end}`, range])
    ).values(),
  ].sort((a, b) => a.start - b.start);
  if (!ranges.length) return "—";
  if (ranges.length <= 2) {
    return ranges
      .map((range) => `${formatMinutes(range.start)}-${formatMinutes(range.end)}`)
      .join("、");
  }
  return `${formatMinutes(ranges[0].start)}-${formatMinutes(ranges[ranges.length - 1].end)} · ${ranges.length}段`;
}

function buildAccountStructure(sheets) {
  const counts = new Map();
  for (const sheet of sheets || []) {
    const account = sheet.accountName || sheet.account_name || "未填写";
    counts.set(account, (counts.get(account) || 0) + 1);
  }
  const preferred = ["大号", "小号"];
  return [...counts.entries()]
    .sort((a, b) => {
      const ai = preferred.indexOf(a[0]);
      const bi = preferred.indexOf(b[0]);
      if (ai !== -1 || bi !== -1) return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
      return a[0].localeCompare(b[0], "zh-CN");
    })
    .map(([account, count]) => `${account} ${count}场`)
    .join(" · ") || "—";
}

function buildSimpleCoverage(values) {
  const items = [...new Set(values.filter(Boolean))];
  if (!items.length) return "—";
  if (items.length <= 2) return items.join("、");
  return `${items[0]}等 ${items.length}项`;
}

function compareDetailRows(a, b) {
  const dateCompare = String(b.businessDate || "").localeCompare(String(a.businessDate || ""));
  if (dateCompare !== 0) return dateCompare;
  return Number(a.startMinute || 0) - Number(b.startMinute || 0);
}

function buildDetailRows(group) {
  return (group.sheets || [])
    .map((sheet) => normalizeQianchuanComparisonRow(adaptSheetToComparisonRow(sheet, group.key)))
    .sort(compareDetailRows);
}

function HostCell({ row, value, onOpenSession, navigationContext }) {
  if (row?.isDetailRow) {
    return (
      <span className="inline-flex min-w-0 items-center gap-2">
        <SessionDetailLink
          row={row}
          value={value}
          onOpenSession={onOpenSession}
          navigationContext={navigationContext}
        />
      </span>
    );
  }
  return <span className="font-semibold text-ed-ink">{row?.hostName || value || "—"}</span>;
}

function renderSummary(summary, variant = "segment") {
  return (
    <AccountSummary
      account={summary.accountName}
      caption={formatQianchuanCaption(summary)}
      variant={variant}
      primaryLabel="整体成交金额 / 净成交金额"
      primaryValue={
        <>
          <span className="whitespace-nowrap">{formatMetric(summary.grossAmount, "currency")}</span>
          <span className="text-ed-muted">/</span>
          <span className="whitespace-nowrap">{formatMetric(summary.netAmount, "currency")}</span>
        </>
      }
      metrics={buildQianchuanMetrics(summary)}
    />
  );
}

export default function QianchuanComparisonView({
  data,
  onOpenSession,
  onNavigationStateChange,
  source = "qianchuan",
  navigationState,
}) {
  const [activeRoom, setActiveRoom] = useState(() => navigationState?.room || "");
  const groups = useMemo(
    () => (data?.groups || []).map((group) => normalizeQianchuanComparisonRow(adaptInterpretGroup(group))),
    [data]
  );
  const rooms = useMemo(() => [...new Set(groups.map((group) => group.roomName).filter(Boolean))].sort(), [groups]);
  const safeActiveRoom = resolveComparisonRoom(activeRoom, rooms);
  const filteredGroups = useMemo(
    () => (safeActiveRoom ? groups.filter((group) => group.roomName === safeActiveRoom) : groups),
    [groups, safeActiveRoom]
  );
  const rows = useMemo(
    () =>
      filteredGroups.map((group) => ({
        ...group,
        accountStructure: buildAccountStructure(group.sheets || []),
        businessDate: buildDateCoverage(group.sheets || []),
        roomName: buildSimpleCoverage((group.sheets || []).map((sheet) => sheet.roomName || sheet.room_name)),
        timeRange: buildTimeCoverage(group.sheets || []),
        detailRows: buildDetailRows(group),
      })),
    [filteredGroups]
  );
  const detailRows = useMemo(() => rows.flatMap((row) => row.detailRows || []), [rows]);
  const accountNames = useMemo(
    () => resolveComparisonAccountNames(data?.metadata, safeActiveRoom, detailRows),
    [data?.metadata, detailRows, safeActiveRoom]
  );
  const accountSummaries = useMemo(
    () => buildQianchuanAccountSummaries(detailRows, accountNames),
    [accountNames, detailRows]
  );
  const overallSummary = accountSummaries[0] || null;
  const accountSummaryCards = accountSummaries.slice(1);
  const totalSessions = filteredGroups.reduce((sum, group) => sum + (group.sheets || []).length, 0);

  const comparisonTableNavigationState = getComparisonTableNavigationState(navigationState, "qianchuan-comparison");
  const hourlyTableNavigationState = getComparisonTableNavigationState(navigationState, "qianchuan-hourly-comparison");
  const [sort, handleSort] = useSort(
    restoreComparisonTableSort(comparisonTableNavigationState, "qianchuan-comparison", "qianchuanPaymentRoi")
  );
  const [hourlySort, handleHourlySort] = useSort(
    restoreComparisonTableSort(hourlyTableNavigationState, "qianchuan-hourly-comparison", "qianchuanHourlyGmv")
  );
  const [expandedKeys, setExpandedKeys] = useState(
    () => new Set(comparisonTableNavigationState?.sort?.key?.startsWith("qianchuan-comparison::") ? comparisonTableNavigationState.expandedKeys || [] : [])
  );
  const [hourlyExpandedKeys, setHourlyExpandedKeys] = useState(
    () => new Set(hourlyTableNavigationState?.sort?.key?.startsWith("qianchuan-hourly-comparison::") ? hourlyTableNavigationState.expandedKeys || [] : [])
  );
  const comparisonNavigationContext = buildComparisonNavigationContext({
    source,
    room: safeActiveRoom,
    sort,
    expandedKeys,
    tableId: "qianchuan-comparison",
  });
  const hourlyNavigationContext = buildComparisonNavigationContext({
    source,
    room: safeActiveRoom,
    sort: hourlySort,
    expandedKeys: hourlyExpandedKeys,
    tableId: "qianchuan-hourly-comparison",
  });

  const comparisonNavigationInitializedRef = useRef(false);
  const hourlyNavigationInitializedRef = useRef(false);
  useEffect(() => {
    if (!comparisonNavigationInitializedRef.current) {
      comparisonNavigationInitializedRef.current = true;
      return;
    }
    onNavigationStateChange?.(comparisonNavigationContext);
  }, [source, safeActiveRoom, sort, expandedKeys, onNavigationStateChange]);
  useEffect(() => {
    if (!hourlyNavigationInitializedRef.current) {
      hourlyNavigationInitializedRef.current = true;
      return;
    }
    onNavigationStateChange?.(hourlyNavigationContext);
  }, [source, safeActiveRoom, hourlySort, hourlyExpandedKeys, onNavigationStateChange]);

  const baseColumns = (navigationContext) => [
    {
      key: "hostName",
      label: "主播汇总 / 单场详情",
      fixed: true,
      hideable: false,
      mono: false,
      width: 144,
      format: (value, row) => <HostCell row={row} value={value} onOpenSession={onOpenSession} navigationContext={navigationContext} />,
    },
    { key: "accountStructure", label: "账号结构 / 直播账号", fixed: true, mono: false, sortable: false, width: 152 },
    { key: "businessDate", label: "日期范围 / 开播日期", mono: false, sortable: false, width: 148, format: (value) => <CoverageText coverage={value} maxWidth="12rem" /> },
    { key: "roomName", label: "直播间范围 / 直播间", mono: false, sortable: false, width: 144 },
    { key: "timeRange", label: "覆盖时段 / 开播时段", mono: false, sortable: false, width: 164 },
    { key: "sheetCount", label: "场次", align: "right", width: 84, format: (value) => formatMetric(value, "counter") },
  ];
  const columns = [...baseColumns(comparisonNavigationContext), ...QIANCHUAN_COMPARISON_TABLE_FIELDS.map(metricColumn)];
  const hourlyColumns = [...baseColumns(hourlyNavigationContext), ...QIANCHUAN_HOURLY_TABLE_FIELDS.map(metricColumn)];
  const rowClassName = (row) => (row.isDetailRow ? "text-ed-ink-soft" : "");

  return (
    <div className="space-y-4 md:space-y-5">
      {rooms.length > 0 ? (
        <section className="rounded-xl border border-ed-border bg-ed-surface p-2" aria-label="直播间范围">
          <div className="mb-2 flex items-center justify-between px-1">
            <div className="text-xs font-medium text-ed-muted">直播间范围</div>
            <div className="text-xs text-ed-muted">{safeActiveRoom || "全部直播间"} · {totalSessions} 场</div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" aria-pressed={!safeActiveRoom} onClick={() => { setActiveRoom(""); onNavigationStateChange?.(buildComparisonNavigationContext({ source, room: "" })); }} className={["inline-flex items-center rounded-lg px-3 py-1.5 text-sm font-medium transition-colors", !safeActiveRoom ? "bg-ed-ink text-white" : "text-ed-ink-soft hover:bg-ed-surface-soft"].join(" ")}>全部直播间</button>
            {rooms.map((room) => {
              const roomSessionCount = groups.filter((group) => group.roomName === room).reduce((sum, group) => sum + (group.sheets || []).length, 0);
              return <button key={room} type="button" aria-pressed={safeActiveRoom === room} onClick={() => { setActiveRoom(room); onNavigationStateChange?.(buildComparisonNavigationContext({ source, room })); }} className={["inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors", safeActiveRoom === room ? "bg-ed-ink text-white shadow-sm" : "text-ed-ink-soft hover:bg-ed-surface-soft"].join(" ")}><span>{room}</span><span className={safeActiveRoom === room ? "text-white/80" : "text-ed-muted"}>{roomSessionCount}</span></button>;
            })}
          </div>
        </section>
      ) : null}

      <SummaryBoard
        title="整体汇总"
        description="当前时间范围与直播间范围下，先看整个直播间，再按当前范围内的账号拆分。"
        context={`${safeActiveRoom || "全部直播间"} · ${totalSessions} 场 · 异常 ${formatMetric(detailRows.filter((row) => row.isAnomaly).length, "counter")} 场`}
        overall={overallSummary ? renderSummary(overallSummary, "overall") : <div className="text-sm text-ed-muted">暂无汇总数据</div>}
        segments={accountSummaryCards.map((summary) => renderSummary(summary))}
      />

      <Card className="border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <Title className="font-serif text-sm md:text-base text-ed-ink">千川主播表现 / 单场详情</Title>
            <Text className="text-xs text-ed-muted mt-0.5">父行是主播在当前直播间与时间范围内的累计结果，展开后看每场千川数据单。</Text>
          </div>
          <Text className="text-xs text-ed-muted">{rows.length} 位主播</Text>
        </div>
        <DataTable
          tableId="qianchuan-comparison"
          columns={columns}
          rows={rows}
          sortKey={sort.key}
          sortDirection={sort.direction}
          onSort={handleSort}
          getSubRows={(row) => row.detailRows || []}
          getRowClassName={rowClassName}
          expandedRowKeys={expandedKeys}
          onExpandedRowKeysChange={setExpandedKeys}
          maxHeight="min(58vh, 520px)"
        />
      </Card>

      <Card className="border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <Title className="font-serif text-sm md:text-base text-ed-ink">千川每小时效率</Title>
            <Text className="text-xs text-ed-muted mt-0.5">父行看主播单位时间投放产出，展开查看每场直播的每小时效率</Text>
          </div>
          <Text className="text-xs text-ed-muted">{rows.length} 位主播</Text>
        </div>
        <DataTable
          tableId="qianchuan-hourly-comparison"
          columns={hourlyColumns}
          rows={rows}
          sortKey={hourlySort.key}
          sortDirection={hourlySort.direction}
          onSort={handleHourlySort}
          getSubRows={(row) => row.detailRows || []}
          getRowClassName={rowClassName}
          expandedRowKeys={hourlyExpandedKeys}
          onExpandedRowKeysChange={setHourlyExpandedKeys}
          maxHeight="min(52vh, 420px)"
        />
      </Card>
    </div>
  );
}
