// 千川指标元数据：与后端 qianchuan-metric-definitions.js 保持一致
export const QIANCHUAN_METRIC_META = {
  // 成交与消耗
  qianchuanSpend: { label: "整体消耗", kind: "currency", group: "performance" },
  qianchuanPaymentRoi: { label: "整体支付 ROI", kind: "multiple", group: "performance" },
  qianchuanGmv: { label: "整体成交金额", kind: "currency", group: "performance" },
  qianchuanNetRevenueRoi: { label: "净成交 ROI", kind: "multiple", group: "performance" },
  qianchuanNetRevenue: { label: "净成交金额", kind: "currency", group: "performance" },
  qianchuanTotalPaidAmount: { label: "用户实际支付金额", kind: "currency", group: "performance" },
  qianchuanNetPaidAmount: { label: "用户实际支付净成交金额", kind: "currency", group: "performance" },
  qianchuanCouponAmount: { label: "整体成交智能优惠券金额", kind: "currency", group: "performance" },
  qianchuanPlatformSubsidy: { label: "电商平台补贴金额", kind: "currency", group: "performance" },
  qianchuanPreSaleEstimate: { label: "整体未完结预售订单预估金额", kind: "currency", group: "performance" },

  // 订单
  qianchuanNetDealOrders: { label: "净成交订单数", kind: "counter", group: "orders" },
  qianchuanNetOrderCost: { label: "净成交订单成本", kind: "currency", group: "orders" },
  qianchuanTotalDealOrders: { label: "整体成交订单数", kind: "counter", group: "orders" },
  qianchuanTotalOrderCost: { label: "整体成交订单成本", kind: "currency", group: "orders" },
  qianchuanRefundOrders1h: { label: "1小时内退款订单数", kind: "counter", group: "orders" },
  qianchuanRefundAmount1h: { label: "1小时内退款金额", kind: "currency", group: "orders" },
  qianchuanRefundRate1h: { label: "1小时内退款率", kind: "ratio", group: "orders" },
  qianchuanLiveRefundAmount: { label: "直播间退款金额", kind: "currency", group: "orders" },
  qianchuanLiveRefundRate: { label: "直播间退款率", kind: "ratio", group: "orders" },
  qianchuanNetOrderSettlementRate: { label: "净成交订单结算率", kind: "ratio", group: "orders" },
  qianchuanNetRevenueSettlementRate: { label: "净成交金额结算率", kind: "ratio", group: "orders" },

  // 流量
  qianchuanExposureCount: { label: "直播间整体曝光次数", kind: "counter", group: "audience" },
  qianchuanExposureViewRate: { label: "曝光观看率", kind: "ratio", group: "audience" },
  qianchuanViewers: { label: "直播间整体观看人数", kind: "counter", group: "audience" },
  qianchuanOnlineViewers: { label: "实时在线人数", kind: "counter", group: "audience" },
  qianchuanAvgStayDuration: { label: "直播间平均停留时长", kind: "duration", group: "audience" },
  qianchuanNewFans: { label: "直播间整体新增粉丝数", kind: "counter", group: "audience" },

  // 互动
  qianchuanComments: { label: "直播间评论次数", kind: "counter", group: "engagement" },
  qianchuanProductExposure: { label: "直播间商品曝光次数", kind: "counter", group: "engagement" },
  qianchuanProductClicks: { label: "直播间商品点击次数", kind: "counter", group: "engagement" },
  qianchuanProductClickRate: { label: "商品点击率", kind: "ratio", group: "engagement" },
  qianchuanShares: { label: "分享次数", kind: "counter", group: "engagement" },
  qianchuanShareRate: { label: "分享率", kind: "ratio", group: "engagement" },
  qianchuanTips: { label: "打赏次数", kind: "counter", group: "engagement" },
  qianchuanLikesRate: { label: "点赞率", kind: "ratio", group: "engagement" },
  qianchuanFanConversionRate: { label: "粉丝转化率", kind: "ratio", group: "engagement" },

  // 效率
  qianchuanGpm: { label: "GPM", kind: "currency", group: "efficiency" },
  qianchuanViewConversionRate: { label: "观看成交转化率", kind: "ratio", group: "efficiency" },
  qianchuanAverageOrderValue: { label: "整体成交客单价", kind: "currency", group: "efficiency" },
  qianchuanNetAverageOrderValue: { label: "净成交客单价", kind: "currency", group: "efficiency" },
};

export const QIANCHUAN_CUMULATIVE_METRIC_KEYS = new Set([
  "qianchuanGmv",
  "qianchuanSpend",
  "qianchuanTotalDealOrders",
  "qianchuanTotalPaidAmount",
  "qianchuanNetRevenue",
  "qianchuanNetPaidAmount",
  "qianchuanNetDealOrders",
  "qianchuanRefundAmount1h",
  "qianchuanRefundOrders1h",
  "qianchuanLiveRefundAmount",
  "qianchuanViewers",
  "qianchuanExposureCount",
  "qianchuanProductExposure",
  "qianchuanProductClicks",
  "qianchuanNewFans",
  "qianchuanComments",
  "qianchuanShares",
  "qianchuanTips",
  "qianchuanCouponAmount",
  "qianchuanPlatformSubsidy",
  "qianchuanPreSaleEstimate",
]);

export const QIANCHUAN_STATUS_META = {
  pending: { label: "待上传", tone: "neutral" },
  processing: { label: "识别中", tone: "info" },
  failed: { label: "识别失败", tone: "danger" },
  needs_review: { label: "待确认", tone: "warning" },
  completed: { label: "已完成", tone: "success" },
};

export function qianchuanActiveMetrics(sheet) {
  return {
    ...(sheet.normalizedMetrics || {}),
    ...(sheet.finalMetrics || {}),
  };
}

export function qianchuanMetricEntries(sheet, group) {
  const source = qianchuanActiveMetrics(sheet);
  return Object.entries(QIANCHUAN_METRIC_META)
    .filter(([, meta]) => meta.group === group)
    .filter(([key]) => source[key])
    .map(([key, meta]) => [key, meta, source[key] || null]);
}

export function qianchuanAllMetricEntries(sheet) {
  const source = qianchuanActiveMetrics(sheet);
  return Object.entries(QIANCHUAN_METRIC_META)
    .filter(([key]) => source[key])
    .map(([key, meta]) => [key, meta, source[key] || null]);
}

export function formatDurationSeconds(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "—";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}小时${m}分${s}秒`;
  if (m > 0) return `${m}分${s}秒`;
  return `${s}秒`;
}
