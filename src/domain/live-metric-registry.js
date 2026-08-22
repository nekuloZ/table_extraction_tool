const { METRIC_DEFINITIONS } = require("./metric-definitions");
const { createMetricRegistry } = require("./metric-registry");

// OCR 仍可保留完整原文指标，但数据单只公开真实插件来源和可复算的字段。
const LIVE_SHEET_METRIC_DEFINITIONS = METRIC_DEFINITIONS.filter(
  (definition) =>
    definition.module !== "raw-only" && definition.sheetVisible !== false
);
const LIVE_INPUT_MODULES = new Set(["core", "realtime"]);

const LIVE_METRIC_GROUPS = [
  {
    key: "deal-refund",
    section: "input",
    label: "成交与退款",
    order: 10,
    fields: ["liveRevenue", "dealItems", "dealPeople", "refundAmount"],
  },
  {
    key: "traffic-spend",
    section: "input",
    label: "投放与流量",
    order: 20,
    fields: ["qianchuanSpend", "cumulativeViewers", "exposureCount", "onlineViewers"],
  },
  {
    key: "business",
    section: "calculated",
    label: "经营结果",
    order: 110,
    fields: [
      "netRevenue", "viewConversionRate", "revenuePerThousandViews",
      "gmvAverageOrderValue", "averageOrderValue", "returnRate", "paymentRoi",
      "netRevenueRoi", "costPerThousandExposure", "exposureEntryRate",
    ],
  },
  {
    key: "hourly",
    section: "calculated",
    label: "每小时效率",
    order: 120,
    fields: [
      "hourlyExposure", "hourlyViewers", "hourlyOrders", "hourlyOrderPeople",
      "hourlyGmv", "hourlyNetRevenue", "hourlySpend",
    ],
  },
];

const LIVE_GROUP_BY_METRIC_KEY = Object.fromEntries(
  LIVE_METRIC_GROUPS.flatMap((group) => group.fields.map((key) => [key, group.key]))
);

const LIVE_METRIC_REGISTRY = createMetricRegistry({
  domain: "live",
  schemaVersion: "live-v1",
  definitions: LIVE_SHEET_METRIC_DEFINITIONS,
  inputMetricKeys: LIVE_SHEET_METRIC_DEFINITIONS.filter((definition) =>
    LIVE_INPUT_MODULES.has(definition.module)
  ).map((definition) => definition.key),
  calculatedMetricKeys: LIVE_SHEET_METRIC_DEFINITIONS.filter((definition) =>
    ["derived", "performance", "hourly"].includes(definition.module)
  ).map((definition) => definition.key),
  completionRequiredKeys: LIVE_SHEET_METRIC_DEFINITIONS.filter(
    (definition) => definition.module === "core"
  ).map((definition) => definition.key),
  groups: LIVE_METRIC_GROUPS,
  groupForDefinition: (definition) => LIVE_GROUP_BY_METRIC_KEY[definition.key],
});

module.exports = {
  LIVE_METRIC_GROUPS,
  LIVE_SHEET_METRIC_DEFINITIONS,
  LIVE_METRIC_REGISTRY,
};
