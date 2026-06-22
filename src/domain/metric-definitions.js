const METRIC_DEFINITIONS = [
  {
    key: "liveRevenue",
    label: "直播间成交金额",
    aliases: ["直播间成交金额"],
    kind: "currency",
    module: "core",
  },
  {
    key: "dealItems",
    label: "成交件数",
    aliases: ["成交件数"],
    kind: "counter",
    module: "core",
  },
  {
    key: "dealPeople",
    label: "成交人数",
    aliases: ["成交人数"],
    kind: "counter",
    module: "core",
  },
  {
    key: "clickConversionRate",
    label: "商品点击-成交率（人数）",
    aliases: [
      "商品点击-成交率(人数)",
      "商品点击-成交率（人数）",
      "商品点击成交率(人数)",
      "商品点击成交率（人数）",
    ],
    kind: "ratio",
    module: "core",
  },
  {
    key: "refundAmount",
    label: "退款金额",
    aliases: ["退款金额"],
    kind: "currency",
    module: "core",
  },
  {
    key: "qianchuanSpend",
    label: "千川消耗",
    aliases: ["千川消耗"],
    kind: "currency",
    module: "core",
  },
  {
    key: "cumulativeViewers",
    label: "累计观看人数",
    aliases: ["累计观看人数"],
    kind: "counter",
    module: "core",
  },
  {
    key: "exposureCount",
    label: "曝光次数",
    aliases: ["曝光次数", "商品曝光次数"],
    kind: "counter",
    module: "core",
  },
  {
    key: "viewConversionRate",
    label: "观看-成交率（人数）",
    aliases: ["观看-成交率(人数)", "观看-成交率（人数）"],
    kind: "ratio",
    module: "core",
  },
  {
    key: "exposureViewRate",
    label: "曝光-观看率（次数）",
    aliases: [
      "曝光-观看率(次数)",
      "曝光-观看率（次数）",
      "曝光观看率(次数)",
      "曝光观看率（次数）",
    ],
    kind: "ratio",
    module: "core",
  },
  {
    key: "viewInteractionRate",
    label: "观看-互动率（人数）",
    aliases: ["观看-互动率(人数)", "观看-互动率（人数）"],
    kind: "ratio",
    module: "core",
  },
  {
    key: "realtimeRevenue",
    label: "近5分钟成交金额",
    aliases: ["近5分钟成交金额", "成交金额"],
    kind: "currency",
    module: "realtime",
  },
  {
    key: "onlineViewers",
    label: "在线人数",
    aliases: ["在线人数"],
    kind: "counter",
    module: "realtime",
  },
  {
    key: "enteredViewers",
    label: "进入人数",
    aliases: ["进入人数"],
    kind: "counter",
    module: "realtime",
  },
  {
    key: "leftViewers",
    label: "离开人数",
    aliases: ["离开人数"],
    kind: "counter",
    module: "realtime",
  },
];

const METRIC_DEFINITION_MAP = Object.fromEntries(
  METRIC_DEFINITIONS.map((definition) => [definition.key, definition])
);

module.exports = {
  METRIC_DEFINITIONS,
  METRIC_DEFINITION_MAP,
};
