import { useEffect, useMemo, useRef, useState } from "react";
import { Card, Title, Text } from "@tremor/react";
import { adaptInterpretGroup, adaptSheetToComparisonRow } from "../api";
import { formatMetric } from "../metrics";
import { enrichAnomalyFields } from "../anomalyRules";
import { ANOMALY_CELL_CLASS_NAME } from "../anomalyThresholds";
import DataTable from "../components/DataTable";
import SessionDetailLink from "../components/SessionDetailLink";
import CoverageText from "../components/CoverageText";
import { buildDateCoverage } from "../utils";
import {
  buildComparisonNavigationContext,
  getComparisonTableNavigationState,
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

function metricColumn(key, label, kind, options = {}) {
  const { anomalyKeys = [key], ...restOptions } = options;
  return {
    key,
    label,
    align: "right",
    width: 132,
    format: (value) => formatMetric(value, kind),
    getCellClassName: (_value, row) =>
      anomalyKeys.some((fieldKey) => row?.anomalyFieldKeys?.includes(fieldKey))
        ? ANOMALY_CELL_CLASS_NAME
        : "",
    ...restOptions,
  };
}

function formatMinutes(minutes) {
  if (!Number.isFinite(minutes)) return "—";
  if (minutes === 1440) return "24:00";
  const dayOffset = Math.floor(minutes / 1440);
  const minuteOfDay = minutes % 1440;
  const h = Math.floor(minuteOfDay / 60);
  const m = Math.floor(minuteOfDay) % 60;
  const label = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  return dayOffset > 0 ? `次日${label}` : label;
}

function uniqueTimeRanges(sheets) {
  const rangeMap = new Map();
  (sheets || [])
    .map((sheet) => ({
      start: Number(sheet.startMinute ?? sheet.start_minute),
      end: Number(sheet.endMinute ?? sheet.end_minute),
    }))
    .filter(
      (range) =>
        Number.isFinite(range.start) &&
        Number.isFinite(range.end) &&
        range.end > range.start
    )
    .forEach((range) => rangeMap.set(`${range.start}-${range.end}`, range));
  return [...rangeMap.values()].sort((a, b) => a.start - b.start);
}

function formatTimeRange(range) {
  return `${formatMinutes(range.start)}-${formatMinutes(range.end)}`;
}

function buildTimeCoverage(sheets) {
  const ranges = uniqueTimeRanges(sheets);
  if (!ranges.length) return "—";
  const labels = ranges.map(formatTimeRange);
  if (ranges.length <= 2) {
    return { summary: labels.join("、"), detail: labels.join("、"), count: ranges.length };
  }
  return {
    summary: `${formatMinutes(ranges[0].start)}-${formatMinutes(ranges[ranges.length - 1].end)} · ${ranges.length}段`,
    detail: labels.join("、"),
    count: ranges.length,
  };
}

function TimeCoverage({ coverage }) {
  return <CoverageText coverage={coverage} maxWidth="15rem" />;
}

function buildAccountCoverage(sheets) {
  const accounts = [
    ...new Set(
      (sheets || [])
        .map((sheet) => sheet.accountName || sheet.account_name)
        .filter(Boolean)
    ),
  ];
  return accounts.length ? accounts.join("、") : "—";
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
    .map((sheet) => enrichAnomalyFields(adaptSheetToComparisonRow(sheet, group.key)))
    .sort(compareDetailRows);
}

function HostNameCell({ row, value, onOpenSession, navigationContext }) {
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

export default function HostComparisonView({
  data,
  onOpenSession,
  onNavigationStateChange,
  roomFilter,
  source = "live",
  navigationState,
}) {
  const groups = useMemo(() => {
    let all = (data.groups || [])
      .map(adaptInterpretGroup)
      .sort((a, b) => (a.hostName || "").localeCompare(b.hostName || ""));
    if (roomFilter && roomFilter !== "全部") all = all.filter((group) => group.roomName === roomFilter);
    return all;
  }, [data, roomFilter]);

  const rows = useMemo(
    () =>
      groups.map((group) => ({
        ...group,
        key: group.key,
        accountCoverage: buildAccountCoverage(group.sheets || []),
        accountStructure: buildAccountStructure(group.sheets || []),
        businessDate: buildDateCoverage(group.sheets || []),
        roomName: buildSimpleCoverage((group.sheets || []).map((sheet) => sheet.roomName || sheet.room_name)),
        timeRange: buildTimeCoverage(group.sheets || []),
        detailRows: buildDetailRows(group),
      })),
    [groups]
  );

  const tableNavigationState = getComparisonTableNavigationState(navigationState, "host-comparison");
  const [sort, handleSort] = useSort(
    restoreComparisonTableSort(tableNavigationState, "host-comparison", "qianchuanPaymentRoi")
  );
  const [expandedKeys, setExpandedKeys] = useState(
    () => new Set(tableNavigationState?.sort?.key?.startsWith("host-comparison::") ? tableNavigationState.expandedKeys || [] : [])
  );
  const navigationContext = buildComparisonNavigationContext({
    source,
    room: roomFilter === "全部" ? "" : roomFilter || "",
    sort,
    expandedKeys,
    tableId: "host-comparison",
  });
  const navigationInitializedRef = useRef(false);
  useEffect(() => {
    if (!navigationInitializedRef.current) {
      navigationInitializedRef.current = true;
      return;
    }
    onNavigationStateChange?.(navigationContext);
  }, [source, roomFilter, sort, expandedKeys, onNavigationStateChange]);



  const columns = [
    {
      key: "hostName",
      label: "主播汇总 / 单场详情",
      fixed: true,
      hideable: false,
      mono: false,
      width: 144,
      format: (value, row) => (
        <HostNameCell
          row={row}
          value={value}
          onOpenSession={onOpenSession}
          navigationContext={navigationContext}
        />
      ),
    },
    { key: "accountStructure", label: "账号结构 / 直播账号", fixed: true, mono: false, sortable: false, width: 152 },
    { key: "businessDate", label: "日期范围 / 开播日期", mono: false, width: 164, sortable: false, format: (value) => <CoverageText coverage={value} maxWidth="13rem" /> },
    { key: "roomName", label: "直播间范围 / 直播间", mono: false, width: 144, sortable: false },
    { key: "timeRange", label: "覆盖时段 / 开播时段", mono: false, width: 168, sortable: false, format: (value) => <TimeCoverage coverage={value} /> },
    { key: "sheetCount", label: "直播场次", align: "right", width: 84, format: (value) => formatMetric(value, "counter") },
    { key: "durationHours", label: "直播时长", align: "right", width: 96, format: (value) => `${Number(value || 0).toFixed(1)}h` },
    metricColumn("gmv", "GMV（成交金额）", "currency", { width: 136 }),
    metricColumn("netRevenue", "净成交金额", "currency", { width: 132 }),
    metricColumn("qianchuanSpend", "千川消耗金额", "currency", { width: 140 }),
    metricColumn("qianchuanPaymentRoi", "支付ROI（GMV/消耗）", "multiple", { width: 152 }),
    metricColumn("qianchuanNetRevenueRoi", "净成交ROI（净成交/消耗）", "multiple", { width: 172 }),
    metricColumn("exposureEntryRate", "曝光进入率（观看/曝光）", "ratio", { width: 168 }),
    metricColumn("viewConversionRate", "观看成交率（人数）", "ratio", { width: 148 }),
    metricColumn("gmvAverageOrderValue", "客单价（GMV/人数）", "currency", { width: 156 }),
    metricColumn("dealPeople", "成交人数", "counter"),
    metricColumn("cumulativeViewers", "累计观看人数", "counter", { width: 136 }),
    metricColumn("onlineViewers", "下播在线人数", "counter", { width: 124 }),
    metricColumn("exposureCount", "曝光次数", "counter"),
    metricColumn("refundAmount", "退款金额", "currency"),
    metricColumn("returnRate", "退款率（退款/GMV）", "ratio", { width: 148 }),
    metricColumn("gpm", "千次观看成交金额", "currency", { width: 156 }),
    metricColumn("cpm", "千次曝光成本", "currency", { width: 144 }),
    metricColumn("dealItems", "成交件数", "counter"),
  ];

  return (
    <div className="space-y-5">
      <Card className="border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <Title className="font-serif text-sm md:text-base text-ed-ink">主播对比 · 人效判断</Title>
            <Text className="text-xs text-ed-muted mt-0.5">父行看主播综合人效，展开查看单场账号、时段和直播间明细</Text>
          </div>
          <Text className="text-xs text-ed-muted">{rows.length} 位主播</Text>
        </div>
        <DataTable
          tableId="host-comparison"
          columns={columns}
          rows={rows}
          sortKey={sort.key}
          sortDirection={sort.direction}
          onSort={handleSort}
          getSubRows={(row) => row.detailRows || []}
          getRowClassName={(row) => (row.isDetailRow ? "text-ed-ink-soft" : "")}
          expandedRowKeys={expandedKeys}
          onExpandedRowKeysChange={setExpandedKeys}
          maxHeight="min(52vh, 460px)"
        />
      </Card>
    </div>
  );
}
