const {
  QIANCHUAN_METRIC_DEFINITIONS,
} = require("./qianchuan-metric-definitions");
const { createMetricRegistry } = require("./metric-registry");

// 千川派生指标由同一份 registry 驱动计算归类，不能作为插件/OCR 输入覆盖。
const QIANCHUAN_CALCULATED_METRIC_KEYS = [
  "qianchuanNetOrderCost",
  "qianchuanNetRevenueSettlementRate",
  "qianchuanNetOrderSettlementRate",
  "qianchuanRefundRate1h",
  "qianchuanGpm",
  "qianchuanViewConversionRate",
  "qianchuanTotalOrderCost",
  "qianchuanLiveRefundRate",
  "qianchuanExposureViewRate",
  "qianchuanProductClickRate",
  "qianchuanFanConversionRate",
  "qianchuanShareRate",
  "qianchuanPaymentRoi",
  "qianchuanNetRevenueRoi",
  "qianchuanAverageOrderValue",
  "qianchuanNetAverageOrderValue",
  "qianchuanCostPerThousandExposure",
  "qianchuanHourlyGmv",
  "qianchuanHourlyNetRevenue",
  "qianchuanHourlySpend",
  "qianchuanHourlyExposure",
  "qianchuanHourlyViewers",
  "qianchuanHourlyOrders",
  "qianchuanHourlyNetOrders",
];

const QIANCHUAN_CALCULATED_KEY_SET = new Set(
  QIANCHUAN_CALCULATED_METRIC_KEYS
);
const QIANCHUAN_INPUT_METRIC_KEYS = QIANCHUAN_METRIC_DEFINITIONS.filter(
  (definition) => !QIANCHUAN_CALCULATED_KEY_SET.has(definition.key)
).map((definition) => definition.key);

// 分组是领域契约的一部分：服务端只输出稳定 key/section/label/order，图标与色彩仍由前端决定。
const QIANCHUAN_METRIC_GROUPS = [
  {
    key: "commerce",
    section: "input",
    label: "成交与消耗",
    order: 10,
    fields: [
      "qianchuanSpend", "qianchuanGmv", "qianchuanNetRevenue",
      "qianchuanTotalDealOrders", "qianchuanNetDealOrders",
      "qianchuanTotalPaidAmount", "qianchuanNetPaidAmount",
    ],
  },
  {
    key: "refunds",
    section: "input",
    label: "退款与补贴",
    order: 20,
    fields: [
      "qianchuanRefundOrders1h", "qianchuanRefundAmount1h",
      "qianchuanLiveRefundAmount", "qianchuanCouponAmount",
      "qianchuanPlatformSubsidy", "qianchuanPreSaleEstimate",
    ],
  },
  {
    key: "traffic",
    section: "input",
    label: "流量与商品",
    order: 30,
    fields: [
      "qianchuanExposureCount", "qianchuanViewers", "qianchuanAvgStayDuration",
      "qianchuanOnlineViewers", "qianchuanProductExposure", "qianchuanProductClicks",
    ],
  },
  {
    key: "engagement",
    section: "input",
    label: "互动与粉丝",
    order: 40,
    fields: [
      "qianchuanComments", "qianchuanShares", "qianchuanTips",
      "qianchuanLikesRate", "qianchuanNewFans",
    ],
  },
  {
    key: "cost-roi",
    section: "calculated",
    label: "成本与 ROI",
    order: 110,
    fields: [
      "qianchuanTotalOrderCost", "qianchuanNetOrderCost",
      "qianchuanCostPerThousandExposure", "qianchuanPaymentRoi",
      "qianchuanNetRevenueRoi",
    ],
  },
  {
    key: "quality",
    section: "calculated",
    label: "成交质量",
    order: 120,
    fields: [
      "qianchuanNetRevenueSettlementRate", "qianchuanNetOrderSettlementRate",
      "qianchuanRefundRate1h", "qianchuanLiveRefundRate",
      "qianchuanAverageOrderValue", "qianchuanNetAverageOrderValue", "qianchuanGpm",
    ],
  },
  {
    key: "funnel",
    section: "calculated",
    label: "转化漏斗",
    order: 130,
    fields: [
      "qianchuanExposureViewRate", "qianchuanViewConversionRate",
      "qianchuanProductClickRate", "qianchuanFanConversionRate", "qianchuanShareRate",
    ],
  },
  {
    key: "hourly",
    section: "calculated",
    label: "每小时效率",
    order: 140,
    fields: [
      "qianchuanHourlyGmv", "qianchuanHourlyNetRevenue", "qianchuanHourlySpend",
      "qianchuanHourlyExposure", "qianchuanHourlyViewers", "qianchuanHourlyOrders",
      "qianchuanHourlyNetOrders",
    ],
  },
];

const QIANCHUAN_GROUP_BY_METRIC_KEY = Object.fromEntries(
  QIANCHUAN_METRIC_GROUPS.flatMap((group) =>
    group.fields.map((key) => [key, group.key])
  )
);

const QIANCHUAN_METRIC_REGISTRY = createMetricRegistry({
  domain: "qianchuan",
  schemaVersion: "qianchuan-v1",
  definitions: QIANCHUAN_METRIC_DEFINITIONS,
  inputMetricKeys: QIANCHUAN_INPUT_METRIC_KEYS,
  calculatedMetricKeys: QIANCHUAN_CALCULATED_METRIC_KEYS,
  completionRequiredKeys: QIANCHUAN_INPUT_METRIC_KEYS,
  groups: QIANCHUAN_METRIC_GROUPS,
  groupForDefinition: (definition) => QIANCHUAN_GROUP_BY_METRIC_KEY[definition.key],
});

module.exports = {
  QIANCHUAN_CALCULATED_METRIC_KEYS,
  QIANCHUAN_METRIC_GROUPS,
  QIANCHUAN_INPUT_METRIC_KEYS,
  QIANCHUAN_METRIC_REGISTRY,
};
