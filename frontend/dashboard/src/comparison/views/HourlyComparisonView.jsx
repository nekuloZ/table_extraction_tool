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
    width: 144,
    format: (value) => formatMetric(value, kind),
    getCellClassName: (_value, row) =>
      anomalyKeys.some((fieldKey) => row?.anomalyFieldKeys?.includes(fieldKey))
        ? ANOMALY_CELL_CLASS_NAME
        : "",
    ...restOptions,
  };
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

export default function HourlyComparisonView({
  data,
  roomFilter,
  onOpenSession,
  onNavigationStateChange,
  source = "live",
  navigationState,
}) {
  const groups = useMemo(() => {
    let all = (data.groups || [])
      .map(adaptInterpretGroup)
      .sort((a, b) => (a.hostName || "").localeCompare(b.hostName || ""));
    if (roomFilter && roomFilter !== "全部") all = all.filter((group) => group.roomName === roomFilter);
    return all.map((group) => {
      const detailRows = buildDetailRows(group);
      return {
        ...group,
        accountCoverage: buildAccountCoverage(group.sheets || []),
        accountStructure: buildAccountStructure(group.sheets || []),
        businessDate: buildDateCoverage(group.sheets || []),
        roomName: buildSimpleCoverage((group.sheets || []).map((sheet) => sheet.roomName || sheet.room_name)),
        timeRange: buildSimpleCoverage(detailRows.map((row) => row.timeRange)),
        detailRows,
      };
    });
  }, [data, roomFilter]);

  const tableNavigationState = getComparisonTableNavigationState(navigationState, "hourly-comparison");
  const [sort, handleSort] = useSort(
    restoreComparisonTableSort(tableNavigationState, "hourly-comparison", "hourlyGmv")
  );
  const [expandedKeys, setExpandedKeys] = useState(
    () => new Set(tableNavigationState?.sort?.key?.startsWith("hourly-comparison::") ? tableNavigationState.expandedKeys || [] : [])
  );
  const navigationContext = buildComparisonNavigationContext({
    source,
    room: roomFilter === "全部" ? "" : roomFilter || "",
    sort,
    expandedKeys,
    tableId: "hourly-comparison",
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
        <SessionDetailLink
          row={row}
          value={value}
          onOpenSession={onOpenSession}
          navigationContext={navigationContext}
        />
      ),
    },
    { key: "accountStructure", label: "账号结构 / 直播账号", fixed: true, mono: false, sortable: false, width: 152 },
    { key: "businessDate", label: "日期范围 / 开播日期", mono: false, sortable: false, width: 164, format: (value) => <CoverageText coverage={value} maxWidth="13rem" /> },
    { key: "roomName", label: "直播间范围 / 直播间", mono: false, sortable: false, width: 144 },
    { key: "timeRange", label: "覆盖时段 / 开播时段", mono: false, sortable: false, width: 168 },
    { key: "sheetCount", label: "直播场次", align: "right", width: 84, format: (value) => formatMetric(value, "counter") },
    { key: "durationHours", label: "直播时长", align: "right", width: 96, format: (value) => `${Number(value || 0).toFixed(1)}h` },
    metricColumn("hourlyExposure", "每小时曝光次数", "counter", { width: 144 }),
    metricColumn("hourlyViewers", "每小时观看人数", "counter", { width: 144 }),
    metricColumn("exposureEntryRate", "曝光进入率（观看/曝光）", "ratio", { width: 168 }),
    metricColumn("hourlyOrderPeople", "每小时成交人数", "counter"),
    metricColumn("hourlyOrders", "每小时成交件数", "counter"),
    metricColumn("hourlyGmv", "每小时 GMV", "currency", { anomalyKeys: ["gmv"] }),
    metricColumn("hourlyNetRevenue", "每小时净成交金额", "currency", { width: 156, anomalyKeys: ["netRevenue"] }),
    metricColumn("hourlySpend", "每小时千川消耗", "currency", { width: 148, anomalyKeys: ["qianchuanSpend", "spend"] }),
  ];

  return (
    <div className="space-y-5">
      <Card className="border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <Title className="font-serif text-sm md:text-base text-ed-ink">每小时效率 · 单位时间产出判断</Title>
            <Text className="text-xs text-ed-muted mt-0.5">父行看主播单位时间产出，展开查看每场直播的每小时效率</Text>
          </div>
          <Text className="text-xs text-ed-muted">{groups.length} 位主播</Text>
        </div>
        <DataTable
          tableId="hourly-comparison"
          columns={columns}
          rows={groups}
          sortKey={sort.key}
          sortDirection={sort.direction}
          onSort={handleSort}
          getSubRows={(row) => row.detailRows || []}
          getRowClassName={(row) => (row.isDetailRow ? "text-ed-ink-soft" : "")}
          expandedRowKeys={expandedKeys}
          onExpandedRowKeysChange={setExpandedKeys}
          maxHeight="min(52vh, 420px)"
        />
      </Card>
    </div>
  );
}
