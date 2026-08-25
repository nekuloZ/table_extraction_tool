export const METRICS = Object.freeze({
  live: [
    { id: "business", label: "经营结果", fields: ["liveRevenue", "netRevenue", "dealItems", "dealPeople", "refundAmount"] },
    { id: "traffic", label: "流量与转化", fields: ["cumulativeViewers", "exposureCount", "onlineViewers", "viewConversionRate", "exposureEntryRate"] },
    { id: "efficiency", label: "效率与成本", fields: ["qianchuanSpend", "paymentRoi", "netRevenueRoi", "costPerThousandExposure", "revenuePerThousandViews", "gmvAverageOrderValue", "averageOrderValue", "returnRate"] },
    { id: "hourly", label: "每小时效率", fields: ["hourlyExposure", "hourlyViewers", "hourlyOrders", "hourlyOrderPeople", "hourlyGmv", "hourlyNetRevenue", "hourlySpend"] },
  ],
  qianchuan: [
    { id: "business", label: "投放概览", fields: ["qianchuanGmv", "qianchuanTotalPaidAmount", "qianchuanNetRevenue", "qianchuanNetPaidAmount", "qianchuanTotalDealOrders", "qianchuanNetDealOrders", "qianchuanRefundAmount1h", "qianchuanLiveRefundAmount", "qianchuanCouponAmount", "qianchuanPlatformSubsidy", "qianchuanPreSaleEstimate"] },
    { id: "traffic", label: "流量与互动", fields: ["qianchuanViewers", "qianchuanExposureCount", "qianchuanOnlineViewers", "qianchuanProductExposure", "qianchuanProductClicks", "qianchuanNewFans", "qianchuanComments", "qianchuanShares", "qianchuanTips", "qianchuanExposureViewRate", "qianchuanViewConversionRate", "qianchuanProductClickRate", "qianchuanFanConversionRate", "qianchuanShareRate"] },
    { id: "efficiency", label: "效率与成本", fields: ["qianchuanSpend", "qianchuanPaymentRoi", "qianchuanNetRevenueRoi", "qianchuanGpm", "qianchuanCostPerThousandExposure", "qianchuanAverageOrderValue", "qianchuanNetAverageOrderValue", "qianchuanTotalOrderCost", "qianchuanNetOrderCost", "qianchuanRefundRate1h", "qianchuanLiveRefundRate"] },
    { id: "hourly", label: "每小时效率", fields: ["qianchuanHourlyGmv", "qianchuanHourlyNetRevenue", "qianchuanHourlySpend", "qianchuanHourlyExposure", "qianchuanHourlyViewers", "qianchuanHourlyOrders", "qianchuanHourlyNetOrders"] },
  ],
});

export const METRIC_META = Object.freeze({
  liveRevenue: ["直播间成交金额", "currency", "来源值"], netRevenue: ["净成交金额", "currency", "系统计算"], dealItems: ["成交件数", "counter", "来源值"], dealPeople: ["成交人数", "counter", "来源值"], refundAmount: ["退款金额", "currency", "来源值"], cumulativeViewers: ["累计观看人数", "counter", "来源值"], exposureCount: ["曝光次数", "counter", "来源值"], onlineViewers: ["下播/接播前在线", "counter", "实时数据"], qianchuanSpend: ["投放消耗", "currency", "直播数据单"], paymentRoi: ["整体支付 ROI", "ratio", "直播数据单"], netRevenueRoi: ["净成交 ROI", "ratio", "直播数据单"], costPerThousandExposure: ["千次曝光成本", "currency", "直播数据单"], viewConversionRate: ["观看成交率", "percent", "系统计算"], exposureEntryRate: ["曝光进入率", "percent", "系统计算"], revenuePerThousandViews: ["千次观看成交金额", "currency", "系统计算"], gmvAverageOrderValue: ["GMV 客单价", "currency", "系统计算"], averageOrderValue: ["净成交客单价", "currency", "系统计算"], returnRate: ["退款率", "percent", "系统计算"], hourlyExposure: ["每小时曝光", "counter", "系统计算"], hourlyViewers: ["每小时观看", "counter", "系统计算"], hourlyOrders: ["每小时订单", "counter", "系统计算"], hourlyOrderPeople: ["每小时订单人数", "counter", "系统计算"], hourlyGmv: ["每小时 GMV", "currency", "系统计算"], hourlyNetRevenue: ["每小时净成交", "currency", "系统计算"], hourlySpend: ["每小时消耗", "currency", "直播数据单"],
  qianchuanGmv: ["整体成交金额", "currency", "来源值"], qianchuanTotalPaidAmount: ["用户实际支付金额", "currency", "来源值"], qianchuanNetRevenue: ["净成交金额", "currency", "来源值"], qianchuanNetPaidAmount: ["用户实际支付净成交金额", "currency", "来源值"], qianchuanSpend: ["整体消耗", "currency", "来源值"], qianchuanTotalDealOrders: ["整体成交订单数", "counter", "来源值"], qianchuanNetDealOrders: ["净成交订单数", "counter", "来源值"], qianchuanRefundAmount1h: ["1 小时内退款金额", "currency", "来源值"], qianchuanRefundOrders1h: ["1 小时内退款订单数", "counter", "来源值"], qianchuanLiveRefundAmount: ["直播间退款金额", "currency", "来源值"], qianchuanViewers: ["观看人数", "counter", "来源值"], qianchuanExposureCount: ["曝光次数", "counter", "来源值"], qianchuanOnlineViewers: ["下播/接播前在线", "counter", "实时数据"], qianchuanProductExposure: ["商品曝光次数", "counter", "来源值"], qianchuanProductClicks: ["商品点击次数", "counter", "来源值"], qianchuanNewFans: ["新增粉丝数", "counter", "来源值"], qianchuanComments: ["评论次数", "counter", "来源值"], qianchuanShares: ["分享次数", "counter", "来源值"], qianchuanTips: ["打赏次数", "counter", "来源值"], qianchuanCouponAmount: ["券补贴", "currency", "来源值"], qianchuanPlatformSubsidy: ["平台补贴", "currency", "来源值"], qianchuanPreSaleEstimate: ["预售预估", "currency", "来源值"],
  qianchuanExposureViewRate: ["曝光观看率", "percent", "系统计算"], qianchuanViewConversionRate: ["观看成交转化率", "percent", "系统计算"], qianchuanProductClickRate: ["商品点击率", "percent", "系统计算"], qianchuanFanConversionRate: ["粉丝转化率", "percent", "系统计算"], qianchuanShareRate: ["分享率", "percent", "系统计算"], qianchuanPaymentRoi: ["整体支付 ROI", "ratio", "系统计算"], qianchuanNetRevenueRoi: ["净成交 ROI", "ratio", "系统计算"], qianchuanGpm: ["千次观看成交金额", "currency", "系统计算"], qianchuanCostPerThousandExposure: ["千次曝光成本", "currency", "系统计算"], qianchuanAverageOrderValue: ["整体成交客单价", "currency", "系统计算"], qianchuanNetAverageOrderValue: ["净成交客单价", "currency", "系统计算"], qianchuanRefundRate1h: ["1 小时内退款率", "percent", "系统计算"], qianchuanLiveRefundRate: ["直播间退款率", "percent", "系统计算"], qianchuanTotalOrderCost: ["整体成交订单成本", "currency", "系统计算"], qianchuanNetOrderCost: ["净成交订单成本", "currency", "系统计算"], qianchuanHourlyGmv: ["每小时整体成交金额", "currency", "系统计算"], qianchuanHourlyNetRevenue: ["每小时净成交金额", "currency", "系统计算"], qianchuanHourlySpend: ["每小时消耗", "currency", "系统计算"], qianchuanHourlyExposure: ["每小时曝光", "counter", "系统计算"], qianchuanHourlyViewers: ["每小时观看", "counter", "系统计算"], qianchuanHourlyOrders: ["每小时整体成交订单数", "counter", "系统计算"], qianchuanHourlyNetOrders: ["每小时净成交订单数", "counter", "系统计算"],
});

function number(value, digits = 0) {
  return new Intl.NumberFormat("zh-CN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function formatMetric(metric, fallbackKey) {
  const value = metric?.value;
  if (!Number.isFinite(value)) return "待补录";
  const kind = metric?.kind || METRIC_META[fallbackKey]?.[1] || "counter";
  if (kind === "currency") return `¥${number(value, Math.abs(value) % 1 ? 2 : 0)}`;
  if (kind === "percent") return `${number(value, 2)}%`;
  if (kind === "ratio") return number(value, 2);
  return number(value, Math.abs(value) % 1 ? 2 : 0);
}

export function metricGroupsForSource(source) {
  return METRICS[source] || METRICS.live;
}

export function metricFieldsForSource(source) {
  return metricGroupsForSource(source).flatMap((group) => group.fields);
}
