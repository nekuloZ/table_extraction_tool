import { useState } from "react";
import { Card, Title, Text } from "@tremor/react";
import { adaptInterpretGroup } from "../api";
import { formatMetric, activeMetrics, metricValue } from "../metrics";
import { CHART_COLORS } from "../constants";
import KpiCards from "../components/KpiCards";
import DataTable from "../components/DataTable";
import BarChart from "../components/charts/BarChart";
import FunnelChart from "../components/charts/FunnelChart";

function aggregateByRoom(rawSheets) {
  const map = new Map();
  for (const sheet of rawSheets || []) {
    const roomName = sheet.roomName || "未填写";
    const metrics = activeMetrics(sheet);
    const netRevenue = metricValue(metrics, "netRevenue");
    if (!Number.isFinite(netRevenue)) continue;
    const current = map.get(roomName) || 0;
    map.set(roomName, current + netRevenue);
  }
  return Array.from(map.entries())
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value);
}

export default function BossView({ data, params }) {
  const [sort, setSort] = useState({ key: "netRevenue", direction: "desc" });

  const groups = (data.groups || []).map(adaptInterpretGroup);
  const summary = data.summary || {};
  const dateText = params.date || "";
  const roomText = params.roomName || "全部直播间";

  const roomData = aggregateByRoom(data.rawSheets || []);
  const hostData = [...groups]
    .sort((a, b) => b.netRevenue - a.netRevenue)
    .map((g) => ({ label: g.label, value: g.netRevenue }));

  const handleSort = (key) => {
    setSort((prev) =>
      prev.key === key
        ? { key, direction: prev.direction === "asc" ? "desc" : "asc" }
        : { key, direction: "desc" }
    );
  };

  const columns = [
    { key: "label", label: "主播" },
    { key: "netRevenue", label: "净成交", format: (v) => formatMetric(v, "currency") },
    { key: "netRevenueRoi", label: "净成交 ROI", format: (v) => formatMetric(v, "multiple") },
    { key: "returnRate", label: "退款率", format: (v) => formatMetric(v, "ratio") },
    { key: "dealPeople", label: "成交人数", format: (v) => formatMetric(v, "counter") },
    { key: "averageOrderValue", label: "客单价", format: (v) => formatMetric(v, "currency") },
  ];

  return (
    <div className="space-y-5">
      <Card className="border border-ed-border bg-ed-surface p-5 shadow-sm">
        <Title className="font-serif text-lg text-ed-ink">
          {dateText} {roomText} 当日合计
        </Title>
        <div className="mt-4 space-y-4">
          <KpiCards
            items={[
              { label: "当日总 GMV", value: formatMetric(summary.liveRevenue, "currency") },
              { label: "当日净成交", value: formatMetric(summary.netRevenue, "currency") },
              { label: "当日消耗", value: formatMetric(summary.qianchuanSpend, "currency") },
              { label: "整体支付 ROI（GMV/消耗）", value: formatMetric(summary.paymentRoi, "multiple") },
            ]}
          />
          <KpiCards
            items={[
              { label: "净成交客单价（净成交/人数）", value: formatMetric(summary.averageOrderValue, "currency") },
              { label: "净成交 ROI（净成交/消耗）", value: formatMetric(summary.netRevenueRoi, "multiple") },
              { label: "退款率", value: formatMetric(summary.returnRate, "ratio") },
              { label: "总成交人数", value: formatMetric(summary.dealPeople, "counter") },
            ]}
          />
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <BarChart
          data={roomData}
          title="直播间净成交"
          valueFormatter={(v) => formatMetric(v, "currency")}
          yFormatter={(v) => `¥${(v / 1000).toFixed(1)}k`}
          emptyText="暂无直播间数据"
        />
        <BarChart
          data={hostData}
          title="主播净成交"
          color={CHART_COLORS[1]}
          valueFormatter={(v) => formatMetric(v, "currency")}
          yFormatter={(v) => `¥${(v / 1000).toFixed(1)}k`}
          emptyText="暂无主播数据"
        />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card className="border border-ed-border bg-ed-surface p-4 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <Title className="font-serif text-base text-ed-ink">主播明细</Title>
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
        </div>
        <div>
          <FunnelChart groups={groups} />
        </div>
      </div>
    </div>
  );
}
