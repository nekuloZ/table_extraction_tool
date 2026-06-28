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

function metricColumn(key, label, kind) {
  return { key, label, format: (v) => formatMetric(v, kind) };
}

function formatMinutes(minutes) {
  if (!Number.isFinite(minutes)) return "—";
  const h = Math.floor(minutes / 60) % 24;
  const m = Math.floor(minutes) % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function timeRangeFromSheets(sheets) {
  const ranges = sheets
    .map((s) => ({
      start: Number(s.startMinute ?? s.start_minute),
      end: Number(s.endMinute ?? s.end_minute),
    }))
    .filter((r) => Number.isFinite(r.start) && Number.isFinite(r.end))
    .sort((a, b) => a.start - b.start);
  if (!ranges.length) return "—";
  return ranges.map((r) => `${formatMinutes(r.start)}-${formatMinutes(r.end)}`).join(", ");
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
      timeRange: timeRangeFromSheets(g.sheets || []),
    }));
  }, [groups]);

  const [sort, handleSort] = useSort("qianchuanPaymentRoi");

  const columns = [
    {
      key: "hostName",
      label: "主播",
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
    { key: "sheetCount", label: "场次", format: (v) => formatMetric(v, "counter") },
    { key: "timeRange", label: "覆盖时段" },
    {
      key: "durationHours",
      label: "总时长",
      format: (v) => `${Number(v || 0).toFixed(1)}h`,
    },
    metricColumn("gmv", "成交金额", "currency"),
    metricColumn("qianchuanSpend", "千川消耗", "currency"),
    metricColumn("qianchuanPaymentRoi", "支付 ROI", "multiple"),
    metricColumn("qianchuanNetRevenueRoi", "净成交 ROI", "multiple"),
    metricColumn("gpm", "GPM", "currency"),
    metricColumn("cpm", "千次曝光成本", "currency"),
    metricColumn("returnRate", "退款率", "ratio"),
    metricColumn("dealPeople", "成交人数", "counter"),
    metricColumn("dealItems", "成交件数", "counter"),
    metricColumn("cumulativeViewers", "累计观看", "counter"),
    metricColumn("exposureCount", "曝光次数", "counter"),
    metricColumn("viewConversionRate", "观看成交率", "ratio"),
    metricColumn("gmvAverageOrderValue", "客单价", "currency"),
  ];

  return (
    <div className="space-y-5">
      <Card className="border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <Title className="font-serif text-sm md:text-base text-ed-ink">
              主播综合能力
            </Title>
            <Text className="text-xs text-ed-muted mt-0.5">
              按主播聚合多天多场数据，分布指标反映场次间波动
            </Text>
          </div>
          <Text className="text-xs text-ed-muted">{rows.length} 位主播</Text>
        </div>
        <DataTable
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
