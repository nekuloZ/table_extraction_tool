import { useMemo, useState } from "react";
import { Card, Title, Text } from "@tremor/react";
import { adaptInterpretGroup, adaptSheetToComparisonRow } from "../api";
import { formatMetric } from "../metrics";
import DataTable from "../components/DataTable";

function useSort(initialKey) {
  const [sort, setSort] = useState({ key: initialKey, direction: "desc" });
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
  return {
    key,
    label,
    align: "right",
    width: 136,
    format: (v) => formatMetric(v, kind),
    ...options,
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
  sheets
    .map((s) => ({
      start: Number(s.startMinute ?? s.start_minute),
      end: Number(s.endMinute ?? s.end_minute),
    }))
    .filter(
      (r) =>
        Number.isFinite(r.start) &&
        Number.isFinite(r.end) &&
        r.end > r.start
    )
    .forEach((range) => {
      rangeMap.set(`${range.start}-${range.end}`, range);
    });
  return [...rangeMap.values()]
    .sort((a, b) => a.start - b.start);
}

function formatTimeRange(range) {
  return `${formatMinutes(range.start)}-${formatMinutes(range.end)}`;
}

function buildTimeCoverage(sheets) {
  const ranges = uniqueTimeRanges(sheets);
  if (!ranges.length) return "—";
  const labels = ranges.map(formatTimeRange);
  if (ranges.length <= 2) {
    return {
      summary: labels.join("、"),
      detail: labels.join("、"),
      count: ranges.length,
    };
  }
  return {
    summary: `${formatMinutes(ranges[0].start)}-${formatMinutes(
      ranges[ranges.length - 1].end
    )} · ${ranges.length}段`,
    detail: labels.join("、"),
    count: ranges.length,
  };
}

function TimeCoverage({ coverage }) {
  if (!coverage || coverage === "—") return "—";
  if (typeof coverage === "string") return coverage;
  return (
    <span
      className="inline-block max-w-[14rem] truncate align-bottom"
      title={coverage.detail}
    >
      {coverage.summary}
    </span>
  );
}

function buildAccountCoverage(sheets) {
  const accounts = [
    ...new Set(
      sheets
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
      if (ai !== -1 || bi !== -1) {
        return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
      }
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

function buildDateCoverage(sheets) {
  const dates = [
    ...new Set(
      (sheets || [])
        .map((sheet) => sheet.businessDate || sheet.business_date)
        .filter(Boolean)
    ),
  ].sort();
  if (!dates.length) return "—";
  if (dates.length === 1) return dates[0];
  return `${dates[0]} 至 ${dates[dates.length - 1]} · ${dates.length}天`;
}

function compareDetailRows(a, b) {
  const dateCompare = String(b.businessDate || "").localeCompare(
    String(a.businessDate || "")
  );
  if (dateCompare !== 0) return dateCompare;
  return Number(a.startMinute || 0) - Number(b.startMinute || 0);
}

function buildDetailRows(group) {
  return (group.sheets || [])
    .map((sheet) => adaptSheetToComparisonRow(sheet, group.key))
    .sort(compareDetailRows);
}

export default function HostComparisonView({ data, onSelectHost, roomFilter }) {
  const groups = useMemo(() => {
    let all = (data.groups || [])
      .map(adaptInterpretGroup)
      .sort((a, b) => (a.hostName || "").localeCompare(b.hostName || ""));
    if (roomFilter && roomFilter !== "全部") {
      all = all.filter((g) => g.roomName === roomFilter);
    }
    return all;
  }, [data, roomFilter]);

  const rows = useMemo(() => {
    return groups.map((g) => ({
      ...g,
      key: g.key,
      accountCoverage: buildAccountCoverage(g.sheets || []),
      accountStructure: buildAccountStructure(g.sheets || []),
      businessDate: buildDateCoverage(g.sheets || []),
      roomName: buildSimpleCoverage(
        (g.sheets || []).map((sheet) => sheet.roomName || sheet.room_name)
      ),
      timeRange: buildTimeCoverage(g.sheets || []),
      detailRows: buildDetailRows(g),
    }));
  }, [groups]);

  const [sort, handleSort] = useSort("qianchuanPaymentRoi");

  const columns = [
    {
      key: "hostName",
      label: "主播 / 单场",
      fixed: true,
      hideable: false,
      mono: false,
      width: 120,
      format: (v, row) =>
        row.isDetailRow ? (
          <span className="text-ed-ink-soft">{v || "—"}</span>
        ) : (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelectHost?.(v);
            }}
            className="font-medium text-ed-primary hover:underline"
          >
            {v || "—"}
          </button>
        ),
    },
    {
      key: "accountStructure",
      label: "账号结构 / 账号",
      fixed: true,
      mono: false,
      sortable: false,
      width: 148,
    },
    {
      key: "businessDate",
      label: "日期",
      mono: false,
      width: 176,
      sortable: false,
    },
    {
      key: "roomName",
      label: "直播间",
      mono: false,
      width: 132,
      sortable: false,
    },
    {
      key: "timeRange",
      label: "覆盖时段 / 时段",
      mono: false,
      width: 188,
      sortable: false,
      format: (v) => <TimeCoverage coverage={v} />,
    },
    {
      key: "sheetCount",
      label: "场次",
      align: "right",
      width: 80,
      format: (v) => formatMetric(v, "counter"),
    },
    {
      key: "durationHours",
      label: "总时长",
      align: "right",
      width: 96,
      format: (v) => `${Number(v || 0).toFixed(1)}h`,
    },
    metricColumn("gmv", "成交金额", "currency"),
    metricColumn("netRevenue", "净成交", "currency"),
    metricColumn("qianchuanSpend", "千川消耗", "currency"),
    metricColumn("qianchuanPaymentRoi", "支付 ROI", "multiple"),
    metricColumn("qianchuanNetRevenueRoi", "净成交 ROI", "multiple"),
    metricColumn("exposureEntryRate", "曝光进入率", "ratio"),
    metricColumn("viewConversionRate", "观看成交率", "ratio"),
    metricColumn("gmvAverageOrderValue", "客单价", "currency"),
    metricColumn("dealPeople", "成交人数", "counter"),
    metricColumn("cumulativeViewers", "累计观看", "counter"),
    metricColumn("exposureCount", "曝光次数", "counter"),
    metricColumn("refundAmount", "退款金额", "currency"),
    metricColumn("returnRate", "退款率", "ratio"),
    metricColumn("gpm", "千次观看成交", "currency"),
    metricColumn("cpm", "千次曝光成本", "currency"),
    metricColumn("dealItems", "成交件数", "counter"),
  ];

  return (
    <div className="space-y-5">
      <Card className="border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <Title className="font-serif text-sm md:text-base text-ed-ink">
              主播对比 · 人效判断
            </Title>
            <Text className="text-xs text-ed-muted mt-0.5">
              父行看主播综合人效，展开查看单场账号、时段和直播间明细
            </Text>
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
        />
      </Card>
    </div>
  );
}
