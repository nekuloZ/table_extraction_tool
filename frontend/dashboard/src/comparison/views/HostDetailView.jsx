import { useState } from "react";
import { Card, Title, Text } from "@tremor/react";
import { useMemo } from "react";
import { formatMetric, distribution } from "../metrics";
import KpiCards from "../components/KpiCards";
import DataTable from "../components/DataTable";
import FunnelChart from "../components/charts/FunnelChart";

export default function HostDetailView({ hostName, data }) {
  const [sort, setSort] = useState({ key: "businessDate", direction: "desc" });
  const hostGroup = data.hostGroup || {};
  const sessions = data.sessions || [];

  const distRows = useMemo(() => {
    const configs = [
      { key: "paymentRoi", label: "支付 ROI", kind: "multiple" },
      { key: "liveRevenue", label: "GMV", kind: "currency" },
      { key: "qianchuanSpend", label: "千川消耗", kind: "currency" },
      { key: "cumulativeViewers", label: "累计观看", kind: "counter" },
      { key: "dealPeople", label: "成交人数", kind: "counter" },
      { key: "gmvAverageOrderValue", label: "客单价", kind: "currency" },
    ];
    return configs.map((cfg) => {
      const values = sessions.map((s) => s[cfg.key]).filter(Number.isFinite);
      const d = distribution(values) || {};
      return {
        ...cfg,
        max: formatMetric(d.max, cfg.kind),
        min: formatMetric(d.min, cfg.kind),
        std: formatMetric(d.std, cfg.kind),
        p50: formatMetric(d.p50, cfg.kind),
        p90: formatMetric(d.p90, cfg.kind),
      };
    });
  }, [sessions]);

  const distColumns = [
    { key: "label", label: "指标", mono: false },
    { key: "max", label: "最高", align: "right" },
    { key: "min", label: "最低", align: "right" },
    { key: "std", label: "标准差", align: "right" },
    { key: "p50", label: "P50", align: "right" },
    { key: "p90", label: "P90", align: "right" },
  ];

  const handleSort = (key) => {
    setSort((prev) =>
      prev.key === key
        ? { key, direction: prev.direction === "asc" ? "desc" : "asc" }
        : { key, direction: "desc" }
    );
  };

  const sessionColumns = [
    {
      key: "businessDate",
      label: "日期",
      fixed: true,
      hideable: false,
      width: 116,
    },
    {
      key: "roomName",
      label: "直播间",
      fixed: true,
      mono: false,
      width: 140,
    },
    {
      key: "accountName",
      label: "账号",
      fixed: true,
      mono: false,
      width: 92,
    },
    {
      key: "timeRange",
      label: "时段",
      fixed: true,
      mono: false,
      width: 150,
    },
    {
      key: "durationHours",
      label: "时长",
      align: "right",
      width: 88,
      format: (v) => `${Number(v || 0).toFixed(1)}h`,
    },
    {
      key: "liveRevenue",
      label: "GMV",
      align: "right",
      width: 132,
      format: (v) => formatMetric(v, "currency"),
    },
    {
      key: "qianchuanSpend",
      label: "千川消耗",
      align: "right",
      width: 132,
      format: (v) => formatMetric(v, "currency"),
    },
    {
      key: "paymentRoi",
      label: "支付 ROI",
      align: "right",
      width: 116,
      format: (v) => formatMetric(v, "multiple"),
    },
    {
      key: "returnRate",
      label: "退款率",
      align: "right",
      width: 108,
      format: (v) => formatMetric(v, "ratio"),
    },
    {
      key: "cumulativeViewers",
      label: "累计观看",
      align: "right",
      width: 120,
      format: (v) => formatMetric(v, "counter"),
    },
    {
      key: "dealPeople",
      label: "成交人数",
      align: "right",
      width: 112,
      format: (v) => formatMetric(v, "counter"),
    },
    {
      key: "gmvAverageOrderValue",
      label: "客单价",
      align: "right",
      width: 112,
      format: (v) => formatMetric(v, "currency"),
    },
  ];

  return (
    <div className="space-y-5">
      <Card className="border border-ed-border bg-ed-surface p-4 md:p-5 shadow-sm">
        <Title className="font-serif text-base md:text-lg text-ed-ink">
          {hostName || "—"}
        </Title>
        <div className="mt-3 md:mt-4">
          <KpiCards
            items={[
              {
                label: "GMV",
                value: formatMetric(hostGroup.gmv, "currency"),
              },
              {
                label: "千川消耗",
                value: formatMetric(hostGroup.qianchuanSpend, "currency"),
              },
              {
                label: "支付 ROI",
                value: formatMetric(hostGroup.qianchuanPaymentRoi, "multiple"),
              },
              {
                label: "净成交 ROI",
                value: formatMetric(hostGroup.qianchuanNetRevenueRoi, "multiple"),
              },
              {
                label: "成交人数",
                value: formatMetric(hostGroup.dealPeople, "counter"),
              },
              {
                label: "累计观看",
                value: formatMetric(hostGroup.cumulativeViewers, "counter"),
              },
              {
                label: "退款率",
                value: formatMetric(hostGroup.returnRate, "ratio"),
              },
              {
                label: "GPM",
                value: formatMetric(hostGroup.gpm, "currency"),
              },
            ]}
          />
        </div>
      </Card>

      <Card className="border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <Title className="font-serif text-sm md:text-base text-ed-ink">
              场次分布指标
            </Title>
            <Text className="text-xs text-ed-muted mt-0.5">
              基于该主播最近场次的最高 / 最低 / 标准差 / P50 / P90
            </Text>
          </div>
        </div>
        <DataTable columns={distColumns} rows={distRows} />
      </Card>

      <FunnelChart groups={[hostGroup || {}]} title="转化漏斗" />

      <Card className="border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <Title className="font-serif text-sm md:text-base text-ed-ink">
            直播场次明细
          </Title>
          <Text className="text-xs text-ed-muted">{sessions.length} 场</Text>
        </div>
        <DataTable
          tableId={`host-detail-sessions-${hostName || "unknown"}`}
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
