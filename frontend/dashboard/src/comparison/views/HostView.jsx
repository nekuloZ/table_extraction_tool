import { useState } from "react";
import { Card, Title, Text } from "@tremor/react";
import { adaptInterpretGroup } from "../api";
import { formatMetric } from "../metrics";
import KpiCards from "../components/KpiCards";
import DataTable from "../components/DataTable";
import PieChart from "../components/charts/PieChart";
import LineChart from "../components/charts/LineChart";

export default function HostView({ data, params }) {
  const [sort, setSort] = useState({ key: "businessDate", direction: "desc" });

  const accountGroups = (data.accountGroups || []).map(adaptInterpretGroup);
  const hostGroup = data.hostGroup ? adaptInterpretGroup(data.hostGroup) : null;
  const trend = data.trend || [];
  const sessions = data.sessions || [];
  const avg = data.peerAverage || {};

  const accountData = accountGroups.map((g) => ({ label: g.label, value: g.liveRevenue }));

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
    { key: "paymentRoi", label: "支付 ROI", format: (v) => formatMetric(v, "multiple") },
    { key: "durationHours", label: "时长", format: (v) => `${Number(v || 0).toFixed(1)}h` },
  ];

  return (
    <div className="space-y-5">
      <Card className="border border-ed-border bg-ed-surface p-4 md:p-5 shadow-sm">
        <Title className="font-serif text-base md:text-lg text-ed-ink">{params.hostName || "—"}</Title>
        <div className="mt-3 md:mt-4">
          <KpiCards
            items={[
              { label: "GMV", value: formatMetric(hostGroup?.liveRevenue, "currency"), sub: `组均 ${formatMetric(avg.liveRevenue, "currency")}` },
              { label: "支付 ROI", value: formatMetric(hostGroup?.paymentRoi, "multiple"), sub: `组均 ${formatMetric(avg.paymentRoi, "multiple")}` },
              { label: "退款率", value: formatMetric(hostGroup?.returnRate, "ratio"), sub: `组均 ${formatMetric(avg.returnRate, "ratio")}` },
              { label: "GMV 客单价", value: formatMetric(hostGroup?.gmvAverageOrderValue, "currency"), sub: `组均 ${formatMetric(avg.gmvAverageOrderValue, "currency")}` },
            ]}
          />
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <PieChart
          data={accountData}
          title="账号 GMV 占比"
          valueFormatter={(v) => formatMetric(v, "currency")}
          emptyText="暂无账号数据"
        />
        <LineChart
          series={[
            { name: "GMV", data: trend.map((t) => t.liveRevenue), yAxisIndex: 0 },
            { name: "支付 ROI", data: trend.map((t) => t.paymentRoi), yAxisIndex: 1 },
            { name: "退款率", data: trend.map((t) => t.returnRate), yAxisIndex: 1 },
          ]}
          categories={trend.map((t) => t.date)}
          leftAxisName="GMV"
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
