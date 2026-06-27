import { useState } from "react";
import { Card, Title, Text } from "@tremor/react";
import { adaptInterpretGroup } from "../api";
import { formatMetric } from "../metrics";
import DataTable from "../components/DataTable";
import ScatterChart from "../components/charts/ScatterChart";
import RadarChart from "../components/charts/RadarChart";
import FunnelChart from "../components/charts/FunnelChart";

export default function OperatorView({ data }) {
  const [sort, setSort] = useState({ key: "liveRevenue", direction: "desc" });

  const groups = (data.groups || []).map(adaptInterpretGroup).sort((a, b) => b.liveRevenue - a.liveRevenue);

  const handleSort = (key) => {
    setSort((prev) =>
      prev.key === key
        ? { key, direction: prev.direction === "asc" ? "desc" : "asc" }
        : { key, direction: "desc" }
    );
  };

  const columns = [
    { key: "label", label: "主播" },
    { key: "liveRevenue", label: "GMV", format: (v) => formatMetric(v, "currency") },
    { key: "qianchuanSpend", label: "消耗", format: (v) => formatMetric(v, "currency") },
    { key: "paymentRoi", label: "支付 ROI", format: (v) => formatMetric(v, "multiple") },
    { key: "returnRate", label: "退款率", format: (v) => formatMetric(v, "ratio") },
    { key: "revenuePerThousandViews", label: "千次观看成交", format: (v) => formatMetric(v, "currency") },
    { key: "exposureEntryRate", label: "曝光进入率", format: (v) => formatMetric(v, "ratio") },
    { key: "gmvAverageOrderValue", label: "客单价", format: (v) => formatMetric(v, "currency") },
  ];

  return (
    <div className="space-y-5">
      <Card className="border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <Title className="font-serif text-sm md:text-base text-ed-ink">主播效率明细</Title>
          <Text className="text-xs text-ed-muted">{groups.length} 组</Text>
        </div>
        <DataTable
          columns={columns}
          rows={groups}
          sortKey={sort.key}
          sortDirection={sort.direction}
          onSort={handleSort}
        />
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ScatterChart groups={groups} />
        <RadarChart groups={groups} />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <FunnelChart groups={groups} />
        </div>
      </div>
    </div>
  );
}
