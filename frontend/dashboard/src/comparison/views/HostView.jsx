import { useState } from "react";
import { Card, Title, Text } from "@tremor/react";
import { adaptInterpretGroup } from "../api";
import { formatMetric } from "../metrics";
import { CHART_COLORS } from "../constants";
import KpiCards from "../components/KpiCards";
import DataTable from "../components/DataTable";
import BarChart from "../components/charts/BarChart";
import LineChart from "../components/charts/LineChart";

export default function HostView({ data, params }) {
  const [sort, setSort] = useState({ key: "businessDate", direction: "desc" });

  const accountGroups = (data.accountGroups || []).map(adaptInterpretGroup);
  const hostGroup = data.hostGroup ? adaptInterpretGroup(data.hostGroup) : null;
  const trend = data.trend || [];
  const sessions = data.sessions || [];
  const avg = data.peerAverage || {};

  const accountData = accountGroups.map((g) => ({ label: g.label, value: g.netRevenue }));

  const handleSort = (key) => {
    setSort((prev) =>
      prev.key === key
        ? { key, direction: prev.direction === "asc" ? "desc" : "asc" }
        : { key, direction: "desc" }
    );
  };

  const sessionColumns = [
    { key: "businessDate", label: "日期" },
    { key: "roomName", label: "直播间" },
    { key: "accountName", label: "账号" },
    { key: "liveRevenue", label: "GMV", format: (v) => formatMetric(v, "currency") },
    { key: "netRevenue", label: "净成交", format: (v) => formatMetric(v, "currency") },
    { key: "netRevenueRoi", label: "ROI", format: (v) => formatMetric(v, "multiple") },
    { key: "durationHours", label: "时长", format: (v) => `${Number(v || 0).toFixed(1)}h` },
  ];

  return (
    <div className="space-y-5">
      <Card className="border border-ed-border bg-ed-surface p-4 md:p-5 shadow-sm">
        <Title className="font-serif text-base md:text-lg text-ed-ink">{params.hostName || "—"}</Title>
        <div className="mt-3 md:mt-4">
          <KpiCards
            items={[
              { label: "净成交", value: formatMetric(hostGroup?.netRevenue, "currency"), sub: `组均 ${formatMetric(avg.netRevenue, "currency")}` },
              { label: "净成交 ROI", value: formatMetric(hostGroup?.netRevenueRoi, "multiple"), sub: `组均 ${formatMetric(avg.netRevenueRoi, "multiple")}` },
              { label: "退款率", value: formatMetric(hostGroup?.returnRate, "ratio"), sub: `组均 ${formatMetric(avg.returnRate, "ratio")}` },
              { label: "客单价", value: formatMetric(hostGroup?.averageOrderValue, "currency"), sub: `组均 ${formatMetric(avg.averageOrderValue, "currency")}` },
            ]}
          />
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <BarChart
          data={accountData}
          title="账号净成交"
          color={CHART_COLORS[2]}
          valueFormatter={(v) => formatMetric(v, "currency")}
          yFormatter={(v) => `¥${(v / 1000).toFixed(1)}k`}
          emptyText="暂无账号数据"
        />
        <LineChart
          series={[
            { name: "净成交", data: trend.map((t) => t.netRevenue), yAxisIndex: 0 },
            { name: "ROI", data: trend.map((t) => t.netRevenueRoi), yAxisIndex: 1 },
            { name: "退款率", data: trend.map((t) => t.returnRate), yAxisIndex: 1 },
          ]}
          categories={trend.map((t) => t.date)}
          leftAxisName="净成交"
          leftFormatter={(v) => `¥${(v / 1000).toFixed(1)}k`}
          rightAxisName="倍数 / %"
          rightFormatter={(v) => v.toFixed(2)}
          emptyText="暂无趋势数据"
        />
      </div>

      <Card className="border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <Title className="font-serif text-sm md:text-base text-ed-ink">直播场次明细</Title>
          <Text className="text-xs text-ed-muted">{sessions.length} 场</Text>
        </div>
        <DataTable
          columns={sessionColumns}
          rows={sessions}
          sortKey={sort.key}
          sortDirection={sort.direction}
          onSort={handleSort}
        />
      </Card>
    </div>
  );
}
