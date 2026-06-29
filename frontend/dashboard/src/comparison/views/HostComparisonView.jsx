import { useMemo, useState } from "react";
import { Card, Title, Text } from "@tremor/react";
import { adaptInterpretGroup } from "../api";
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
      timeCoverage: buildTimeCoverage(g.sheets || []),
    }));
  }, [groups]);

  const [sort, handleSort] = useSort("qianchuanPaymentRoi");

  const columns = [
    {
      key: "hostName",
      label: "主播",
      fixed: true,
      hideable: false,
      mono: false,
      width: 120,
      format: (v, row) => (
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
      key: "accountCoverage",
      label: "账号",
      fixed: true,
      mono: false,
      sortable: false,
      width: 108,
    },
    {
      key: "timeCoverage",
      label: "覆盖时段",
      fixed: true,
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
    metricColumn("returnRate", "退款率", "ratio"),
    metricColumn("gpm", "千次观看成交", "currency", { defaultHidden: true }),
    metricColumn("cpm", "千次曝光成本", "currency", { defaultHidden: true }),
    metricColumn("dealItems", "成交件数", "counter", { defaultHidden: true }),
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
              按主播聚合多天多场数据，看同等资源下谁更会转化和产出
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
        />
      </Card>
    </div>
  );
}
