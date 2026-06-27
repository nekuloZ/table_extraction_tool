import { useState } from "react";
import { Card, Title, Text } from "@tremor/react";
import { adaptInterpretGroup } from "../api";
import { formatMetric } from "../metrics";
import KpiCards from "../components/KpiCards";
import DataTable from "../components/DataTable";
import LineChart from "../components/charts/LineChart";

function buildTrendData(dailyTrends) {
  if (!dailyTrends || !dailyTrends.length) return [];
  return dailyTrends.map((item) => ({
    date: item.date,
    gmv: item.gmv || 0,
    qianchuanSpend: item.qianchuanSpend || 0,
    qianchuanPaymentRoi: item.qianchuanPaymentRoi || 0,
  }));
}

export default function OperatorView({ data }) {
  const [sort, setSort] = useState({ key: "qianchuanPaymentRoi", direction: "desc" });

  const groups = (data.groups || []).map(adaptInterpretGroup);
  const summary = data.summary || {};
  const trendData = buildTrendData(data.dailyTrends || []);

  const handleSort = (key) => {
    setSort((prev) =>
      prev.key === key
        ? { key, direction: prev.direction === "asc" ? "desc" : "asc" }
        : { key, direction: "desc" }
    );
  };

  const columns = [
    { key: "label", label: "主播" },
    { key: "sheetCount", label: "场次数", format: (v) => formatMetric(v, "counter") },
    { key: "liveRevenue", label: "GMV", format: (v) => formatMetric(v, "currency") },
    { key: "qianchuanSpend", label: "千川消耗", format: (v) => formatMetric(v, "currency") },
    { key: "qianchuanPaymentRoi", label: "整体支付 ROI", format: (v) => formatMetric(v, "multiple") },
    { key: "qianchuanNetRevenueRoi", label: "净成交 ROI", format: (v) => formatMetric(v, "multiple") },
    { key: "qianchuanGpm", label: "GPM", format: (v) => formatMetric(v, "currency") },
    { key: "qianchuanRefundRate1h", label: "1h 退款率", format: (v) => formatMetric(v, "ratio") },
    { key: "qianchuanViewers", label: "观看人数", format: (v) => formatMetric(v, "counter") },
  ];

  return (
    <div className="space-y-5">
      <Card className="border border-ed-border bg-ed-surface p-4 md:p-5 shadow-sm">
        <Title className="font-serif text-base md:text-lg text-ed-ink">
          运营效率概览
        </Title>
        <div className="mt-3 md:mt-4">
          <KpiCards
            items={[
              { label: "总 GMV", value: formatMetric(summary.liveRevenue, "currency") },
              { label: "总千川消耗", value: formatMetric(summary.qianchuanSpend, "currency") },
              { label: "整体支付 ROI", value: formatMetric(summary.qianchuanPaymentRoi, "multiple") },
              { label: "平均 1h 退款率", value: formatMetric(summary.qianchuanRefundRate1h, "ratio") },
            ]}
          />
        </div>
      </Card>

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

      {trendData.length > 0 && (
        <Card className="border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
          <Title className="font-serif text-sm md:text-base text-ed-ink mb-3">
            GMV / 消耗 / ROI 趋势
          </Title>
          <LineChart
            categories={trendData.map((d) => d.date)}
            series={[
              { name: "GMV", data: trendData.map((d) => d.gmv), yAxisIndex: 0 },
              { name: "千川消耗", data: trendData.map((d) => d.qianchuanSpend), yAxisIndex: 0 },
              { name: "整体支付 ROI", data: trendData.map((d) => d.qianchuanPaymentRoi), yAxisIndex: 1 },
            ]}
            leftFormatter={(v) => formatMetric(v, "currency")}
            rightFormatter={(v) => formatMetric(v, "multiple")}
            emptyText="暂无趋势数据"
          />
        </Card>
      )}
    </div>
  );
}
