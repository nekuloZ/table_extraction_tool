const { METRIC_DEFINITION_MAP } = require("./metric-definitions");
const {
  QIANCHUAN_METRIC_DEFINITION_MAP,
} = require("./qianchuan-metric-definitions");

const ADDITIVE_METRIC_KEYS = new Set([
  "liveRevenue",
  "qianchuanSpend",
  "dealPeople",
  "dealItems",
  "refundAmount",
  "cumulativeViewers",
  "exposureCount",
  "netRevenue",
  "qianchuanNetRevenue",
  "qianchuanNetDealOrders",
  "qianchuanRefundAmount1h",
  "qianchuanRefundOrders1h",
  "qianchuanViewers",
  "qianchuanExposureCount",
  "qianchuanGmv",
  "qianchuanTotalDealOrders",
  "qianchuanTotalPaidAmount",
  "qianchuanNetPaidAmount",
  "qianchuanLiveRefundAmount",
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

const HIGHER_IS_BETTER_MAP = {
  liveRevenue: true,
  qianchuanSpend: null, // spend is neither good nor bad by itself
  dealPeople: true,
  dealItems: true,
  refundAmount: false,
  cumulativeViewers: true,
  onlineViewers: true,
  exposureCount: true,
  revenuePerThousandViews: true,
  gmvAverageOrderValue: true,
  averageOrderValue: true,
  returnRate: false,
  viewConversionRate: true,
  exposureEntryRate: true,
  paymentRoi: true,
  netRevenueRoi: true,
  hourlyExposure: true,
  hourlyViewers: true,
  hourlyOrders: true,
  hourlyOrderPeople: true,
  hourlyGmv: true,
  hourlyNetRevenue: true,
  hourlySpend: null,
  qianchuanNetRevenue: true,
  qianchuanNetDealOrders: true,
  qianchuanRefundAmount1h: false,
  qianchuanViewers: true,
  qianchuanExposureCount: true,
  qianchuanGmv: true,
  qianchuanTotalDealOrders: true,
  qianchuanPaymentRoi: true,
  qianchuanNetRevenueRoi: true,
  qianchuanGpm: true,
  qianchuanRefundRate1h: false,
  qianchuanLiveRefundRate: false,
  qianchuanExposureViewRate: true,
  qianchuanViewConversionRate: true,
  qianchuanProductClickRate: true,
  qianchuanFanConversionRate: true,
  qianchuanShareRate: true,
  qianchuanNetOrderAverageValue: true,
  qianchuanAverageOrderValue: true,
  qianchuanNetAverageOrderValue: true,
  qianchuanOnlineViewers: true,
  qianchuanAvgStayDuration: true,
  qianchuanLikesRate: null,
  qianchuanNetRevenueSettlementRate: true,
  qianchuanNetOrderSettlementRate: true,
  revenuePerThousandViews: true,
  hourlyExposure: true,
  hourlyViewers: true,
  hourlyOrders: true,
  hourlyOrderPeople: true,
  hourlyGmv: true,
  hourlySpend: null,
};

const FORMULA_MAP = {
  revenuePerThousandViews: "直播间成交金额 / 累计观看人数 × 1000",
  gmvAverageOrderValue: "直播间成交金额 / 成交人数",
  averageOrderValue: "净成交金额 / 成交人数",
  returnRate: "退款金额 / 直播间成交金额 × 100%",
  viewConversionRate: "成交人数 / 累计观看人数 × 100%",
  exposureEntryRate: "累计观看人数 / 曝光次数 × 100%",
  onlineViewers: "下播/接播前实时在线人数",
  paymentRoi: "直播间成交金额 / 千川消耗",
  netRevenueRoi: "净成交金额 / 千川消耗",
  hourlyExposure: "曝光次数 / 直播时长（小时）",
  hourlyViewers: "累计观看人数 / 直播时长（小时）",
  hourlyOrders: "成交件数 / 直播时长（小时）",
  hourlyOrderPeople: "成交人数 / 直播时长（小时）",
  hourlyGmv: "直播间成交金额 / 直播时长（小时）",
  hourlyNetRevenue: "净成交金额 / 直播时长（小时）",
  hourlySpend: "千川消耗 / 直播时长（小时）",
  qianchuanPaymentRoi: "整体成交金额 / 千川消耗",
  qianchuanNetRevenueRoi: "净成交金额 / 千川消耗",
  qianchuanGpm: "整体成交金额 / 直播间整体观看人数 × 1000",
  qianchuanRefundRate1h: "1小时内退款金额 / 整体成交金额 × 100%",
  qianchuanLiveRefundRate: "直播间退款金额 / 整体成交金额 × 100%",
  qianchuanExposureViewRate: "直播间整体观看人数 / 直播间整体曝光次数 × 100%",
  qianchuanViewConversionRate: "成交人数 / 直播间整体观看人数 × 100%",
  qianchuanProductClickRate: "直播间商品点击次数 / 直播间商品曝光次数 × 100%",
  qianchuanFanConversionRate: "直播间整体新增粉丝数 / 直播间整体观看人数 × 100%",
  qianchuanShareRate: "分享次数 / 直播间整体观看人数 × 100%",
  qianchuanNetOrderAverageValue: "净成交金额 / 净成交订单数",
  qianchuanAverageOrderValue: "整体成交金额 / 整体成交订单数",
  qianchuanNetAverageOrderValue: "净成交金额 / 净成交订单数",
  qianchuanOnlineViewers: "实时在线人数峰值",
  qianchuanAvgStayDuration: "直播间平均停留时长（秒）",
  qianchuanLikesRate: "点赞次数 / 直播间整体观看人数 × 100%",
  qianchuanNetRevenueSettlementRate: "净成交金额结算率",
  qianchuanNetOrderSettlementRate: "净成交订单结算率",
  revenuePerThousandViews: "直播间成交金额 / 累计观看人数 × 1000",
  hourlyExposure: "曝光次数 / 直播时长（小时）",
  hourlyViewers: "累计观看人数 / 直播时长（小时）",
  hourlyOrders: "成交件数 / 直播时长（小时）",
  hourlyOrderPeople: "成交人数 / 直播时长（小时）",
  hourlyGmv: "直播间成交金额 / 直播时长（小时）",
  hourlySpend: "千川消耗 / 直播时长（小时）",
};

const DESCRIPTION_MAP = {
  liveRevenue: "直播间成交金额，即 GMV",
  qianchuanSpend: "千川广告投放消耗金额",
  dealPeople: "成交人数",
  dealItems: "成交件数",
  refundAmount: "退款金额",
  cumulativeViewers: "累计观看人数",
  onlineViewers: "下播或接播前的实时在线人数",
  exposureCount: "曝光次数",
  revenuePerThousandViews: "每 1000 次观看带来的成交金额",
  gmvAverageOrderValue: "GMV 口径客单价",
  averageOrderValue: "净成交金额口径客单价",
  returnRate: "退款金额占 GMV 的比例",
  viewConversionRate: "观看用户转化为成交用户的比例",
  exposureEntryRate: "曝光用户进入直播间的比例",
  paymentRoi: "直播间成交金额与千川消耗的比值",
  netRevenueRoi: "净成交金额与千川消耗的比值",
  hourlyExposure: "平均每小时曝光次数",
  hourlyViewers: "平均每小时观看人数",
  hourlyOrders: "平均每小时成交件数",
  hourlyOrderPeople: "平均每小时成交人数",
  hourlyGmv: "平均每小时 GMV",
  hourlyNetRevenue: "平均每小时净成交金额",
  hourlySpend: "平均每小时千川消耗",
  netRevenue: "净成交金额",
  qianchuanNetRevenue: "千川净成交金额",
  qianchuanNetDealOrders: "千川净成交订单数",
  qianchuanRefundAmount1h: "1小时内退款金额",
  qianchuanViewers: "直播间整体观看人数",
  qianchuanExposureCount: "直播间整体曝光次数",
  qianchuanGmv: "千川整体成交金额",
  qianchuanTotalDealOrders: "千川整体成交订单数",
  qianchuanPaymentRoi: "整体成交金额与千川消耗的比值",
  qianchuanNetRevenueRoi: "净成交金额与千川消耗的比值",
  qianchuanGpm: "每 1000 次观看带来的整体成交金额",
  qianchuanRefundRate1h: "1小时内退款金额占整体成交金额的比例",
  qianchuanLiveRefundRate: "直播间退款金额占整体成交金额的比例",
  qianchuanExposureViewRate: "直播间曝光用户进入直播间的比例",
  qianchuanViewConversionRate: "直播间观看用户转化为成交用户的比例",
  qianchuanProductClickRate: "直播间商品曝光用户点击商品的比例",
  qianchuanFanConversionRate: "直播间观看用户转化为粉丝的比例",
  qianchuanShareRate: "直播间观看用户分享的比例",
  qianchuanNetOrderAverageValue: "净成交金额口径客单价",
  qianchuanAverageOrderValue: "整体成交金额口径客单价",
  qianchuanNetAverageOrderValue: "净成交金额口径客单价",
  qianchuanOnlineViewers: "直播间实时在线人数峰值",
  qianchuanAvgStayDuration: "直播间平均停留时长",
  qianchuanLikesRate: "直播间观看用户点赞的比例",
  qianchuanNetRevenueSettlementRate: "净成交金额结算比例",
  qianchuanNetOrderSettlementRate: "净成交订单结算比例",
  revenuePerThousandViews: "每 1000 次观看带来的成交金额",
  hourlyExposure: "平均每小时曝光次数",
  hourlyViewers: "平均每小时观看人数",
  hourlyOrders: "平均每小时成交件数",
  hourlyOrderPeople: "平均每小时成交人数",
  hourlyGmv: "平均每小时 GMV",
  hourlySpend: "平均每小时千川消耗",
};

function isAdditiveMetric(key) {
  return ADDITIVE_METRIC_KEYS.has(key);
}

function inferDerivedUnit(key) {
  // 派生指标 unit 推断：保证 buildMetricsSchema 能覆盖所有 interpret-service 输出的 key
  if (["qianchuanNetOrderAverageValue", "qianchuanAverageOrderValue", "qianchuanNetAverageOrderValue"].includes(key)) return "currency";
  if (["qianchuanLikesRate", "qianchuanNetRevenueSettlementRate", "qianchuanNetOrderSettlementRate"].includes(key)) return "ratio";
  if (key === "qianchuanAvgStayDuration") return "duration";
  return "counter";
}

function metricUnit(key) {
  const definition =
    METRIC_DEFINITION_MAP[key] || QIANCHUAN_METRIC_DEFINITION_MAP[key];
  return definition?.kind || inferDerivedUnit(key);
}

function metricSchema(key) {
  const definition =
    METRIC_DEFINITION_MAP[key] || QIANCHUAN_METRIC_DEFINITION_MAP[key];
  if (!definition) {
    // 仅对已知派生指标生成兜底 schema；否则视为未定义指标
    if (!(key in FORMULA_MAP || key in DESCRIPTION_MAP || key in HIGHER_IS_BETTER_MAP)) {
      return null;
    }
    return {
      key,
      label: key,
      formula: FORMULA_MAP[key] || "派生计算",
      unit: inferDerivedUnit(key),
      higherIsBetter: HIGHER_IS_BETTER_MAP[key] ?? null,
      additive: isAdditiveMetric(key),
      module: "derived",
      description: DESCRIPTION_MAP[key] || key,
    };
  }

  return {
    key,
    label: definition.label || key,
    formula: FORMULA_MAP[key] || "直接取值",
    unit: definition.kind || "counter",
    higherIsBetter: HIGHER_IS_BETTER_MAP[key] ?? null,
    additive: isAdditiveMetric(key),
    module: definition.module || "qianchuan",
    description: DESCRIPTION_MAP[key] || definition.label || key,
  };
}

function buildMetricsSchema(keys) {
  const result = {};
  for (const key of keys) {
    const schema = metricSchema(key);
    if (schema) result[key] = schema;
  }
  return result;
}

function getAllComparisonMetricKeys() {
  const liveKeys = Object.keys(METRIC_DEFINITION_MAP).filter(
    (key) => !["clickConversionRate", "exposureViewRate", "viewInteractionRate"].includes(key)
  );
  const qianchuanKeys = Object.keys(QIANCHUAN_METRIC_DEFINITION_MAP);
  const derivedKeys = Object.keys(FORMULA_MAP);
  return [...new Set([...liveKeys, ...qianchuanKeys, ...derivedKeys])];
}

module.exports = {
  ADDITIVE_METRIC_KEYS,
  isAdditiveMetric,
  metricSchema,
  buildMetricsSchema,
  getAllComparisonMetricKeys,
  metricUnit,
};
