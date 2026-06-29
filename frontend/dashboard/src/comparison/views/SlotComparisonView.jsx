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
  return {
    key,
    label,
    align: "right",
    width: 136,
    format: (v) => formatMetric(v, kind),
  };
}

export default function SlotComparisonView({ data, roomFilter }) {
  const groups = useMemo(() => {
    let all = (data.groups || [])
      .map(adaptInterpretGroup)
      .sort((a, b) => (a.label || "").localeCompare(b.label || ""));
    if (roomFilter && roomFilter !== "全部") {
      all = all.filter((g) => g.roomName === roomFilter);
    }
    return all;
  }, [data, roomFilter]);

  const [sort, handleSort] = useSort("qianchuanPaymentRoi");

  const columns = [
    {
      key: "hostName",
      label: "主播",
      fixed: true,
      hideable: false,
      mono: false,
      width: 120,
    },
    {
      key: "accountName",
      label: "账号",
      fixed: true,
      mono: false,
      width: 92,
      format: (v) => v || "—",
    },
    {
      key: "timeRange",
      label: "时段",
      fixed: true,
      mono: false,
      width: 150,
    },
    {
      key: "label",
      label: "原分组",
      mono: false,
      defaultHidden: true,
      width: 180,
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
    metricColumn("qianchuanSpend", "千川消耗", "currency"),
    metricColumn("qianchuanPaymentRoi", "支付 ROI", "multiple"),
    metricColumn("qianchuanNetRevenueRoi", "净成交 ROI", "multiple"),
    metricColumn("gpm", "GPM", "currency"),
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
              时段对比分析
            </Title>
            <Text className="text-xs text-ed-muted mt-0.5">
              按主播 · 时间段聚合，对比不同时段表现
            </Text>
          </div>
          <Text className="text-xs text-ed-muted">{groups.length} 组</Text>
        </div>
        <DataTable
          tableId="slot-comparison"
          columns={columns}
          rows={groups}
          sortKey={sort.key}
          sortDirection={sort.direction}
          onSort={handleSort}
        />
      </Card>
    </div>
  );
}
