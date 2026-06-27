import { useState } from "react";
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

function Section({ title, subtitle, columns, rows, sortKey, sortDirection, onSort }) {
  return (
    <Card className="border border-ed-border bg-ed-surface p-3 md:p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <Title className="font-serif text-sm md:text-base text-ed-ink">{title}</Title>
          {subtitle ? <Text className="text-xs text-ed-muted mt-0.5">{subtitle}</Text> : null}
        </div>
        <Text className="text-xs text-ed-muted">{rows.length} 组</Text>
      </div>
      <DataTable
        columns={columns}
        rows={rows}
        sortKey={sortKey}
        sortDirection={sortDirection}
        onSort={onSort}
      />
    </Card>
  );
}

export default function ModuleComparisonView({ data }) {
  const groups = (data.groups || []).map(adaptInterpretGroup);

  const [liveSort, handleLiveSort] = useSort("liveRevenue");
  const [qianSort, handleQianSort] = useSort("qianchuanSpend");
  const [effSort, handleEffSort] = useSort("qianchuanPaymentRoi");

  const liveColumns = [
    { key: "label", label: "主播 / 直播间" },
    { key: "sheetCount", label: "场次数", format: (v) => formatMetric(v, "counter") },
    { key: "durationHours", label: "直播时长", format: (v) => `${formatMetric(v, "counter")}h` },
    { key: "liveRevenue", label: "GMV", format: (v) => formatMetric(v, "currency") },
    { key: "dealPeople", label: "成交人数", format: (v) => formatMetric(v, "counter") },
    { key: "dealItems", label: "成交件数", format: (v) => formatMetric(v, "counter") },
    { key: "refundAmount", label: "退款金额", format: (v) => formatMetric(v, "currency") },
    { key: "cumulativeViewers", label: "累计观看人数", format: (v) => formatMetric(v, "counter") },
    { key: "exposureCount", label: "曝光次数", format: (v) => formatMetric(v, "counter") },
    { key: "exposureEntryRate", label: "进入率", format: (v) => formatMetric(v, "ratio") },
    { key: "viewConversionRate", label: "成交转化率", format: (v) => formatMetric(v, "ratio") },
    { key: "gmvAverageOrderValue", label: "客单价", format: (v) => formatMetric(v, "currency") },
  ];

  const qianchuanColumns = [
    { key: "label", label: "主播 / 直播间" },
    { key: "sheetCount", label: "场次数", format: (v) => formatMetric(v, "counter") },
    { key: "durationHours", label: "直播时长", format: (v) => `${formatMetric(v, "counter")}h` },
    { key: "qianchuanSpend", label: "千川消耗", format: (v) => formatMetric(v, "currency") },
    { key: "qianchuanGmv", label: "整体成交金额", format: (v) => formatMetric(v, "currency") },
    { key: "qianchuanNetRevenue", label: "净成交金额", format: (v) => formatMetric(v, "currency") },
    { key: "qianchuanTotalDealOrders", label: "整体成交订单", format: (v) => formatMetric(v, "counter") },
    { key: "qianchuanNetDealOrders", label: "净成交订单", format: (v) => formatMetric(v, "counter") },
    { key: "qianchuanViewers", label: "观看人数", format: (v) => formatMetric(v, "counter") },
    { key: "qianchuanExposureCount", label: "曝光次数", format: (v) => formatMetric(v, "counter") },
    { key: "qianchuanExposureViewRate", label: "曝光观看率", format: (v) => formatMetric(v, "ratio") },
    { key: "qianchuanRefundAmount1h", label: "1h 退款金额", format: (v) => formatMetric(v, "currency") },
    { key: "qianchuanLiveRefundAmount", label: "直播间退款金额", format: (v) => formatMetric(v, "currency") },
  ];

  const efficiencyColumns = [
    { key: "label", label: "主播 / 直播间" },
    { key: "qianchuanPaymentRoi", label: "整体支付 ROI", format: (v) => formatMetric(v, "multiple") },
    { key: "qianchuanNetRevenueRoi", label: "净成交 ROI", format: (v) => formatMetric(v, "multiple") },
    { key: "qianchuanGpm", label: "GPM", format: (v) => formatMetric(v, "currency") },
    { key: "qianchuanViewConversionRate", label: "观看成交转化率", format: (v) => formatMetric(v, "ratio") },
    { key: "qianchuanProductClickRate", label: "商品点击率", format: (v) => formatMetric(v, "ratio") },
    { key: "qianchuanFanConversionRate", label: "粉丝新增率", format: (v) => formatMetric(v, "ratio") },
    { key: "qianchuanShareRate", label: "分享率", format: (v) => formatMetric(v, "ratio") },
    { key: "qianchuanRefundRate1h", label: "1h 退款率", format: (v) => formatMetric(v, "ratio") },
    { key: "qianchuanLiveRefundRate", label: "直播间退款率", format: (v) => formatMetric(v, "ratio") },
    { key: "gmvAverageOrderValue", label: "客单价", format: (v) => formatMetric(v, "currency") },
    { key: "qianchuanNetOrderAverageValue", label: "净成交客单价", format: (v) => formatMetric(v, "currency") },
  ];

  return (
    <div className="space-y-5">
      <Section
        title="直播数据模块"
        subtitle="直播大屏口径的核心成交与流量指标"
        columns={liveColumns}
        rows={groups}
        sortKey={liveSort.key}
        sortDirection={liveSort.direction}
        onSort={handleLiveSort}
      />

      <Section
        title="千川数据模块"
        subtitle="千川后台口径的广告消耗、成交与售后指标"
        columns={qianchuanColumns}
        rows={groups}
        sortKey={qianSort.key}
        sortDirection={qianSort.direction}
        onSort={handleQianSort}
      />

      <Section
        title="效率对比模块"
        subtitle="直播与千川合并计算的效率、转化与风险指标"
        columns={efficiencyColumns}
        rows={groups}
        sortKey={effSort.key}
        sortDirection={effSort.direction}
        onSort={handleEffSort}
      />
    </div>
  );
}
