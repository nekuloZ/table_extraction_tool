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

const QIANCHUAN_METRIC_REGISTRY = createMetricRegistry({
  domain: "qianchuan",
  schemaVersion: "qianchuan-v1",
  definitions: QIANCHUAN_METRIC_DEFINITIONS,
  inputMetricKeys: QIANCHUAN_INPUT_METRIC_KEYS,
  calculatedMetricKeys: QIANCHUAN_CALCULATED_METRIC_KEYS,
  completionRequiredKeys: QIANCHUAN_INPUT_METRIC_KEYS,
  groupForDefinition: (definition) =>
    QIANCHUAN_CALCULATED_KEY_SET.has(definition.key) ? "calculated" : "base",
});

module.exports = {
  QIANCHUAN_CALCULATED_METRIC_KEYS,
  QIANCHUAN_INPUT_METRIC_KEYS,
  QIANCHUAN_METRIC_REGISTRY,
};
