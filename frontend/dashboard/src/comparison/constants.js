export const metricMeta = {
  liveRevenue: { label: "直播间成交金额", kind: "currency", group: "basic" },
  dealPeople: { label: "成交人数", kind: "counter", group: "basic" },
  dealItems: { label: "成交件数", kind: "counter", group: "basic" },
  cumulativeViewers: { label: "累计观看人数", kind: "counter", group: "basic" },
  exposureCount: { label: "曝光次数", kind: "counter", group: "basic" },
  refundAmount: { label: "退款金额", kind: "currency", group: "basic" },
  qianchuanSpend: { label: "千川消耗", kind: "currency", group: "basic" },
  netRevenue: { label: "净成交金额", kind: "currency", group: "basic" },
  revenuePerThousandViews: { label: "千次观看成交金额", kind: "currency", group: "performance" },
  gmvAverageOrderValue: { label: "GMV 客单价", kind: "currency", group: "performance" },
  averageOrderValue: { label: "净成交客单价", kind: "currency", group: "performance" },
  returnRate: { label: "退款率", kind: "ratio", group: "performance" },
  exposureEntryRate: { label: "曝光观看率（人数/次数）", kind: "ratio", group: "performance" },
  viewConversionRate: { label: "观看成交率（成交人数/累计观看）", kind: "ratio", group: "performance" },
  paymentRoi: { label: "支付 ROI（GMV/消耗）", kind: "multiple", group: "performance" },
  netRevenueRoi: { label: "净成交 ROI（净成交/消耗）", kind: "multiple", group: "performance" },
  hourlyExposure: { label: "每小时曝光", kind: "counter", group: "hourly" },
  hourlyViewers: { label: "每小时观看", kind: "counter", group: "hourly" },
  hourlyOrders: { label: "每小时订单", kind: "counter", group: "hourly" },
  hourlyOrderPeople: { label: "每小时订单人数", kind: "counter", group: "hourly" },
  hourlyGmv: { label: "每小时 GMV", kind: "currency", group: "hourly" },
  hourlyNetRevenue: { label: "每小时净成交", kind: "currency", group: "hourly" },
  hourlySpend: { label: "每小时消耗", kind: "currency", group: "hourly" },
  durationHours: { label: "直播时长", kind: "counter", group: "hourly" },
};

export const ABILITY_DIMENSIONS = [
  { key: "hourlyExposure", label: "流量", kind: "counter", higherBetter: true, description: "曝光次数 / 直播时长" },
  { key: "viewConversionRate", label: "成交率", kind: "ratio", higherBetter: true, description: "成交人数 / 累计观看人数" },
  { key: "averageOrderValue", label: "客单", kind: "currency", higherBetter: true, description: "净成交金额 / 成交人数" },
  { key: "netRevenueRoi", label: "ROI", kind: "multiple", higherBetter: true, description: "净成交金额 / 千川消耗" },
  { key: "durationHours", label: "时长", kind: "counter", higherBetter: true, description: "直播时长（小时）" },
];

export const SCATTER_QUADRANTS = [
  { key: "scale", label: "可放量", description: "高消耗 / 高 ROI", color: "#13795b" },
  { key: "potential", label: "潜力", description: "低消耗 / 高 ROI", color: "#b57509" },
  { key: "review", label: "复盘", description: "高消耗 / 低 ROI", color: "#b73a3a" },
  { key: "low", label: "观察", description: "低消耗 / 低 ROI", color: "#71807b" },
];

export const CHART_COLORS = [
  "#1857d8",
  "#f1683a",
  "#13795b",
  "#b57509",
  "#5b6b7b",
  "#7c3aed",
];

export const ROLES = [
  { id: "boss", label: "老板", description: "经营概览" },
  { id: "operator", label: "运营", description: "效率诊断" },
  { id: "host", label: "主播", description: "个人数据" },
];

export const ROLE_FILTERS = {
  boss: [
    { id: "dateRangeType", type: "select", label: "时间范围", required: true },
    { id: "date", type: "date", label: "业务日期", required: true },
    { id: "startDate", type: "date", label: "开始日期", required: false },
    { id: "endDate", type: "date", label: "结束日期", required: false },
    { id: "roomName", type: "select", label: "直播间", required: false },
  ],
  operator: [
    { id: "dateRangeType", type: "select", label: "时间范围", required: true },
    { id: "date", type: "date", label: "业务日期", required: true },
    { id: "startDate", type: "date", label: "开始日期", required: false },
    { id: "endDate", type: "date", label: "结束日期", required: false },
    { id: "roomName", type: "select", label: "直播间", required: false },
    { id: "hostName", type: "select", label: "主播", required: false },
  ],
  host: [
    { id: "hostName", type: "select", label: "主播", required: true },
    { id: "dateRangeType", type: "select", label: "时间范围", required: true },
    { id: "date", type: "date", label: "业务日期", required: true },
    { id: "startDate", type: "date", label: "开始日期", required: false },
    { id: "endDate", type: "date", label: "结束日期", required: false },
    { id: "accountName", type: "select", label: "账号", required: false },
  ],
};
