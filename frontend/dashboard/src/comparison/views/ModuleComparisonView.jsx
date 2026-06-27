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

function metricColumn(key, label, kind) {
  return { key, label, format: (v) => formatMetric(v, kind) };
}

export default function ModuleComparisonView({ data }) {
  const groups = useMemo(
    () =>
      (data.groups || [])
        .map(adaptInterpretGroup)
        .sort((a, b) => (a.roomName || "").localeCompare(b.roomName || "")),
    [data]
  );

  const rooms = useMemo(
    () => [...new Set(groups.map((g) => g.roomName).filter(Boolean))],
    [groups]
  );

  const [activeRoom, setActiveRoom] = useState(rooms[0] || "全部");

  const filteredGroups = useMemo(() => {
    if (!rooms.length || activeRoom === "全部") return groups;
    return groups.filter((g) => g.roomName === activeRoom);
  }, [groups, activeRoom, rooms.length]);

  const [baseSort, handleBaseSort] = useSort("hostName");
  const [revenueSort, handleRevenueSort] = useSort("liveRevenue");
  const [trafficSort, handleTrafficSort] = useSort("cumulativeViewers");
  const [spendSort, handleSpendSort] = useSort("qianchuanSpend");

  const commonColumns = [
    { key: "hostName", label: "主播" },
    { key: "accountName", label: "账号" },
    { key: "sheetCount", label: "场次", format: (v) => formatMetric(v, "counter") },
    { key: "timeRange", label: "时间段" },
    {
      key: "durationHours",
      label: "时长",
      format: (v) => `${formatMetric(v, "counter")}h`,
    },
  ];

  const revenueColumns = [
    ...commonColumns,
    metricColumn("liveRevenue", "GMV", "currency"),
    metricColumn("qianchuanGmv", "整体成交金额", "currency"),
    metricColumn("qianchuanNetRevenue", "净成交金额", "currency"),
    metricColumn("dealPeople", "成交人数", "counter"),
    metricColumn("dealItems", "成交件数", "counter"),
    metricColumn("qianchuanTotalDealOrders", "整体成交订单", "counter"),
    metricColumn("qianchuanNetDealOrders", "净成交订单", "counter"),
    metricColumn("gmvAverageOrderValue", "客单价", "currency"),
    metricColumn("qianchuanAverageOrderValue", "整体客单价", "currency"),
    metricColumn("qianchuanNetAverageOrderValue", "净客单价", "currency"),
    metricColumn("qianchuanNetOrderAverageValue", "净成交客单价", "currency"),
    metricColumn("refundAmount", "退款金额", "currency"),
    metricColumn("qianchuanRefundAmount1h", "1h 退款金额", "currency"),
    metricColumn("qianchuanLiveRefundAmount", "直播间退款金额", "currency"),
    metricColumn("qianchuanRefundOrders1h", "1h 退款订单", "counter"),
    metricColumn("returnRate", "退款率", "ratio"),
    metricColumn("qianchuanRefundRate1h", "1h 退款率", "ratio"),
    metricColumn("qianchuanLiveRefundRate", "直播间退款率", "ratio"),
    metricColumn("paymentRoi", "支付 ROI", "multiple"),
    metricColumn("qianchuanPaymentRoi", "整体支付 ROI", "multiple"),
    metricColumn("qianchuanNetRevenueRoi", "净成交 ROI", "multiple"),
    metricColumn("qianchuanGpm", "GPM", "currency"),
    metricColumn("revenuePerThousandViews", "千次观看成交", "currency"),
  ];

  const trafficColumns = [
    ...commonColumns,
    metricColumn("exposureCount", "曝光次数", "counter"),
    metricColumn("qianchuanExposureCount", "整体曝光次数", "counter"),
    metricColumn("cumulativeViewers", "累计观看人数", "counter"),
    metricColumn("qianchuanViewers", "整体观看人数", "counter"),
    metricColumn("qianchuanOnlineViewers", "实时在线人数", "counter"),
    metricColumn("exposureEntryRate", "进入率", "ratio"),
    metricColumn("qianchuanExposureViewRate", "曝光观看率", "ratio"),
    metricColumn("viewConversionRate", "成交转化率", "ratio"),
    metricColumn("qianchuanViewConversionRate", "整体观看成交转化率", "ratio"),
    metricColumn("qianchuanProductExposure", "商品曝光次数", "counter"),
    metricColumn("qianchuanProductClicks", "商品点击次数", "counter"),
    metricColumn("qianchuanProductClickRate", "商品点击率", "ratio"),
    metricColumn("qianchuanNewFans", "新增粉丝", "counter"),
    metricColumn("qianchuanFanConversionRate", "粉丝新增率", "ratio"),
    metricColumn("qianchuanComments", "评论次数", "counter"),
    metricColumn("qianchuanShares", "分享次数", "counter"),
    metricColumn("qianchuanShareRate", "分享率", "ratio"),
    metricColumn("qianchuanTips", "打赏次数", "counter"),
    metricColumn("qianchuanLikesRate", "点赞率", "ratio"),
    metricColumn("qianchuanAvgStayDuration", "平均停留时长", "counter"),
    metricColumn("hourlyExposure", "每小时曝光", "counter"),
    metricColumn("hourlyViewers", "每小时观看", "counter"),
  ];

  const spendColumns = [
    ...commonColumns,
    metricColumn("qianchuanSpend", "千川消耗", "currency"),
    metricColumn("qianchuanTotalOrderCost", "整体订单成本", "currency"),
    metricColumn("qianchuanNetOrderCost", "净订单成本", "currency"),
    metricColumn("qianchuanCouponAmount", "优惠券金额", "currency"),
    metricColumn("qianchuanPlatformSubsidy", "平台补贴", "currency"),
    metricColumn("qianchuanPreSaleEstimate", "预售预估金额", "currency"),
    metricColumn("qianchuanTotalPaidAmount", "用户实付金额", "currency"),
    metricColumn("qianchuanNetPaidAmount", "用户实付净金额", "currency"),
    metricColumn("qianchuanNetRevenueSettlementRate", "净金额结算率", "ratio"),
    metricColumn("qianchuanNetOrderSettlementRate", "净订单结算率", "ratio"),
    metricColumn("hourlyGmv", "每小时 GMV", "currency"),
    metricColumn("hourlySpend", "每小时消耗", "currency"),
  ];

  return (
    <div className="space-y-5">
      {rooms.length > 0 && (
        <div className="rounded-xl border border-ed-border bg-ed-surface p-1.5 shadow-sm">
          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => setActiveRoom("全部")}
              className={[
                "px-3 py-1.5 text-sm font-medium rounded-lg transition-colors",
                activeRoom === "全部"
                  ? "bg-ed-ink text-white"
                  : "text-ed-ink-soft hover:bg-ed-surface-soft",
              ].join(" ")}
            >
              全部
            </button>
            {rooms.map((room) => (
              <button
                key={room}
                type="button"
                onClick={() => setActiveRoom(room)}
                className={[
                  "px-3 py-1.5 text-sm font-medium rounded-lg transition-colors",
                  activeRoom === room
                    ? "bg-ed-ink text-white"
                    : "text-ed-ink-soft hover:bg-ed-surface-soft",
                ].join(" ")}
              >
                {room}
              </button>
            ))}
          </div>
        </div>
      )}

      <Section
        title="基础信息"
        subtitle="主播、账号、场次与排班时间段"
        columns={commonColumns}
        rows={filteredGroups}
        sortKey={baseSort.key}
        sortDirection={baseSort.direction}
        onSort={handleBaseSort}
      />

      <Section
        title="成交与收入"
        subtitle="GMV、成交、退款、客单价、ROI、GPM 等核心经营指标"
        columns={revenueColumns}
        rows={filteredGroups}
        sortKey={revenueSort.key}
        sortDirection={revenueSort.direction}
        onSort={handleRevenueSort}
      />

      <Section
        title="流量与互动"
        subtitle="曝光、观看、转化、商品点击、粉丝、互动等行为指标"
        columns={trafficColumns}
        rows={filteredGroups}
        sortKey={trafficSort.key}
        sortDirection={trafficSort.direction}
        onSort={handleTrafficSort}
      />

      <Section
        title="投放与成本"
        subtitle="千川消耗、订单成本、补贴、结算等投放侧指标"
        columns={spendColumns}
        rows={filteredGroups}
        sortKey={spendSort.key}
        sortDirection={spendSort.direction}
        onSort={handleSpendSort}
      />
    </div>
  );
}
