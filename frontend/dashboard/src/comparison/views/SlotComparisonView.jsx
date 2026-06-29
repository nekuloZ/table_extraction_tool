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
    metricColumn("netRevenue", "净成交", "currency"),
    metricColumn("qianchuanSpend", "千川消耗", "currency"),
    metricColumn("qianchuanPaymentRoi", "支付 ROI", "multiple"),
    metricColumn("qianchuanNetRevenueRoi", "净成交 ROI", "multiple", {
      defaultHidden: true,
    }),
    metricColumn("exposureCount", "曝光次数", "counter"),
    metricColumn("cumulativeViewers", "累计观看", "counter"),
    metricColumn("exposureEntryRate", "曝光进入率", "ratio"),
    metricColumn("viewConversionRate", "观看成交率", "ratio"),
    metricColumn("dealPeople", "成交人数", "counter"),
    metricColumn("gmvAverageOrderValue", "客单价", "currency"),
    metricColumn("returnRate", "退款率", "ratio", { defaultHidden: true }),
    metricColumn("gpm", "千次观看成交", "currency", { defaultHidden: true }),
    metricColumn("dealItems", "成交件数", "counter", { defaultHidden: true }),
  ];

  return (
    <div className="space-y-5">
      <Card className="border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <Title className="font-serif text-sm md:text-base text-ed-ink">
              时段对比 · 排班判断
            </Title>
            <Text className="text-xs text-ed-muted mt-0.5">
              按主播 · 账号 · 时段聚合，看哪些时段更值得安排强主播或加直播间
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
