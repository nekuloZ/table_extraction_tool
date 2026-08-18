const QIANCHUAN_METRIC_DEFINITIONS = [
  // 第一行
  {
    key: "qianchuanNetDealOrders",
    label: "净成交订单数",
    aliases: ["净成交订单数"],
    kind: "counter",
  },
  {
    key: "qianchuanNetOrderCost",
    label: "净成交订单成本",
    aliases: ["净成交订单成本(元)", "净成交订单成本"],
    kind: "currency",
  },
  {
    key: "qianchuanNetPaidAmount",
    label: "用户实际支付净成交金额",
    aliases: ["用户实际支付净成交金额(元)", "用户实际支付净成交金额"],
    kind: "currency",
  },
  {
    key: "qianchuanNetRevenueSettlementRate",
    label: "净成交金额结算率",
    aliases: ["净成交金额结算率"],
    kind: "ratio",
  },
  {
    key: "qianchuanNetOrderSettlementRate",
    label: "净成交订单结算率",
    aliases: ["净成交订单结算率"],
    kind: "ratio",
  },
  {
    key: "qianchuanRefundOrders1h",
    label: "1小时内退款订单数",
    aliases: ["1小时内退款订单数"],
    kind: "counter",
  },

  // 第二行
  {
    key: "qianchuanRefundAmount1h",
    label: "1小时内退款金额",
    aliases: ["1小时内退款金额(元)", "1小时内退款金额"],
    kind: "currency",
  },
  {
    key: "qianchuanRefundRate1h",
    label: "1小时内退款率",
    aliases: ["1小时内退款率"],
    kind: "ratio",
  },
  {
    key: "qianchuanTotalDealOrders",
    label: "整体成交订单数",
    aliases: ["整体成交订单数"],
    kind: "counter",
  },
  {
    key: "qianchuanGpm",
    label: "GPM",
    aliases: ["GPM(元)", "GPM"],
    kind: "currency",
  },
  {
    key: "qianchuanViewConversionRate",
    label: "观看成交转化率",
    aliases: ["观看成交转化率"],
    kind: "ratio",
  },
  {
    key: "qianchuanTotalOrderCost",
    label: "整体成交订单成本",
    aliases: ["整体成交订单成本(元)", "整体成交订单成本"],
    kind: "currency",
  },

  // 第三行
  {
    key: "qianchuanTotalPaidAmount",
    label: "用户实际支付金额",
    aliases: ["用户实际支付金额(元)", "用户实际支付金额"],
    kind: "currency",
  },
  {
    key: "qianchuanCouponAmount",
    label: "整体成交智能优惠券金额",
    aliases: ["整体成交智能优惠券金额(元)", "整体成交智能优惠券金额"],
    kind: "currency",
  },
  {
    key: "qianchuanPlatformSubsidy",
    label: "电商平台补贴金额",
    aliases: ["电商平台补贴金额(元)", "电商平台补贴金额"],
    kind: "currency",
  },
  {
    key: "qianchuanPreSaleEstimate",
    label: "整体未完结预售订单预估金额",
    aliases: ["整体未完结预售订单预估金额(元)", "整体未完结预售订单预估金额"],
    kind: "currency",
  },
  {
    key: "qianchuanLiveRefundAmount",
    label: "直播间退款金额",
    aliases: ["直播间退款金额(元)", "直播间退款金额"],
    kind: "currency",
  },
  {
    key: "qianchuanLiveRefundRate",
    label: "直播间退款率",
    aliases: ["直播间退款率"],
    kind: "ratio",
  },

  // 第四行
  {
    key: "qianchuanOnlineViewers",
    label: "下播/接播前在线人数",
    aliases: ["实时在线人数", "在线人数", "下播前在线人数", "接播前在线人数"],
    kind: "counter",
  },
  {
    key: "qianchuanExposureCount",
    label: "直播间整体曝光次数",
    aliases: ["直播间整体曝光次数"],
    kind: "counter",
  },
  {
    key: "qianchuanExposureViewRate",
    label: "曝光观看率",
    aliases: ["曝光观看率(次数)", "曝光观看率"],
    kind: "ratio",
  },
  {
    key: "qianchuanViewers",
    label: "直播间整体观看人数",
    aliases: ["直播间整体观看人数"],
    kind: "counter",
  },
  {
    key: "qianchuanAvgStayDuration",
    label: "直播间平均停留时长",
    aliases: ["直播间平均停留时长(整场)", "直播间平均停留时长"],
    kind: "duration",
  },
  {
    key: "qianchuanNewFans",
    label: "直播间整体新增粉丝数",
    aliases: ["直播间整体新增粉丝数"],
    kind: "counter",
  },

  // 第五行
  {
    key: "qianchuanComments",
    label: "直播间评论次数",
    aliases: ["直播间评论次数"],
    kind: "counter",
  },
  {
    key: "qianchuanProductExposure",
    label: "直播间商品曝光次数",
    aliases: ["直播间商品曝光次数"],
    kind: "counter",
  },
  {
    key: "qianchuanProductClicks",
    label: "直播间商品点击次数",
    aliases: ["直播间商品点击次数"],
    kind: "counter",
  },
  {
    key: "qianchuanProductClickRate",
    label: "商品点击率",
    aliases: ["商品点击率", "直播间商品点击率"],
    kind: "ratio",
  },
  {
    key: "qianchuanShares",
    label: "分享次数",
    aliases: ["分享次数"],
    kind: "counter",
  },
  {
    key: "qianchuanShareRate",
    label: "分享率",
    aliases: ["分享率"],
    kind: "ratio",
  },
  {
    key: "qianchuanTips",
    label: "打赏次数",
    aliases: ["打赏次数"],
    kind: "counter",
  },

  // 第六行
  {
    key: "qianchuanLikesRate",
    label: "点赞率",
    aliases: ["点赞率"],
    kind: "ratio",
  },
  {
    key: "qianchuanFanConversionRate",
    label: "粉丝转化率",
    aliases: ["粉丝转化率", "新增粉丝率"],
    kind: "ratio",
  },
  {
    key: "qianchuanSpend",
    label: "整体消耗",
    aliases: ["整体消耗(元)", "整体消耗"],
    kind: "currency",
  },
  {
    key: "qianchuanPaymentRoi",
    label: "整体支付 ROI",
    aliases: ["整体支付ROI", "整体支付 ROI"],
    kind: "multiple",
  },
  {
    key: "qianchuanGmv",
    label: "整体成交金额",
    aliases: ["整体成交金额(元)", "整体成交金额"],
    kind: "currency",
  },
  {
    key: "qianchuanNetRevenueRoi",
    label: "净成交 ROI",
    aliases: ["净成交ROI", "净成交 ROI"],
    kind: "multiple",
  },
  {
    key: "qianchuanCostPerThousandExposure",
    label: "千次曝光成本",
    aliases: [],
    kind: "currency",
  },
  {
    key: "qianchuanNetRevenue",
    label: "净成交金额",
    aliases: ["净成交金额(元)", "净成交金额"],
    kind: "currency",
  },
  {
    key: "qianchuanAverageOrderValue",
    label: "整体成交客单价",
    aliases: [],
    kind: "currency",
  },
  {
    key: "qianchuanNetAverageOrderValue",
    label: "净成交客单价",
    aliases: [],
    kind: "currency",
  },

  // 对比页范围聚合后派生；没有 OCR/插件别名，不能被录入流程当作来源字段。
  {
    key: "qianchuanHourlyGmv",
    label: "每小时整体成交金额",
    aliases: [],
    kind: "currency",
  },
  {
    key: "qianchuanHourlyNetRevenue",
    label: "每小时净成交金额",
    aliases: [],
    kind: "currency",
  },
  {
    key: "qianchuanHourlySpend",
    label: "每小时消耗",
    aliases: [],
    kind: "currency",
  },
  {
    key: "qianchuanHourlyExposure",
    label: "每小时曝光",
    aliases: [],
    kind: "counter",
  },
  {
    key: "qianchuanHourlyViewers",
    label: "每小时观看",
    aliases: [],
    kind: "counter",
  },
  {
    key: "qianchuanHourlyOrders",
    label: "每小时整体成交订单数",
    aliases: [],
    kind: "counter",
  },
  {
    key: "qianchuanHourlyNetOrders",
    label: "每小时净成交订单数",
    aliases: [],
    kind: "counter",
  },
];

const QIANCHUAN_METRIC_DEFINITION_MAP = Object.fromEntries(
  QIANCHUAN_METRIC_DEFINITIONS.map((definition) => [definition.key, definition])
);

module.exports = {
  QIANCHUAN_METRIC_DEFINITIONS,
  QIANCHUAN_METRIC_DEFINITION_MAP,
};
