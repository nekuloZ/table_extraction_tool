function metric(key, label, kind, options = {}) {
  return { key, label, kind, ...options };
}

// 仅允许修正来自截图/OCR 的原始字段；ROI、结算率、成本等派生值由系统重算。
export const QIANCHUAN_RAW_EDITABLE_METRIC_KEYS = new Set([
  "qianchuanNetDealOrders",
  "qianchuanNetPaidAmount",
  "qianchuanRefundOrders1h",
  "qianchuanRefundAmount1h",
  "qianchuanTotalDealOrders",
  "qianchuanTotalPaidAmount",
  "qianchuanCouponAmount",
  "qianchuanPlatformSubsidy",
  "qianchuanPreSaleEstimate",
  "qianchuanLiveRefundAmount",
  "qianchuanOnlineViewers",
  "qianchuanExposureCount",
  "qianchuanViewers",
  "qianchuanAvgStayDuration",
  "qianchuanNewFans",
  "qianchuanComments",
  "qianchuanProductExposure",
  "qianchuanProductClicks",
  "qianchuanShares",
  "qianchuanTips",
  "qianchuanLikesRate",
  "qianchuanSpend",
  "qianchuanGmv",
  "qianchuanNetRevenue",
]);

export function isQianchuanMetricEditable(_groupKey, fieldKey) {
  return QIANCHUAN_RAW_EDITABLE_METRIC_KEYS.has(fieldKey);
}

export const QIANCHUAN_FIELD_GROUPS = [
  {
    key: "commerce",
    title: "成交与消耗",
    description: "千川后台的核心成交、订单和消耗原始字段。",
    emptyText: "上传截图后显示成交与消耗字段",
    editable: true,
    fields: [
      metric("qianchuanSpend", "整体消耗", "currency"),
      metric("qianchuanGmv", "整体成交金额", "currency"),
      metric("qianchuanNetRevenue", "净成交金额", "currency"),
      metric("qianchuanTotalPaidAmount", "用户实际支付金额", "currency"),
      metric("qianchuanNetPaidAmount", "用户实际支付净成交金额", "currency"),
      metric("qianchuanTotalDealOrders", "整体成交订单数", "counter"),
      metric("qianchuanNetDealOrders", "净成交订单数", "counter"),
    ],
  },
  {
    key: "efficiency",
    title: "ROI 与客单",
    description: "由成交、订单、观看和消耗重算出的效率指标。",
    emptyText: "数据完整后自动计算 ROI 与客单",
    fields: [
      metric("qianchuanPaymentRoi", "整体支付 ROI", "multiple"),
      metric("qianchuanNetRevenueRoi", "净成交 ROI", "multiple"),
      metric("qianchuanTotalOrderCost", "整体成交订单成本", "currency"),
      metric("qianchuanNetOrderCost", "净成交订单成本", "currency"),
      metric("qianchuanAverageOrderValue", "整体成交客单价", "currency"),
      metric("qianchuanNetAverageOrderValue", "净成交客单价", "currency"),
      metric("qianchuanGpm", "GPM", "currency"),
    ],
  },
  {
    key: "audience",
    title: "流量转化",
    description: "曝光、观看和观看成交转化链路。",
    emptyText: "上传截图后显示流量转化字段",
    fields: [
      metric("qianchuanExposureCount", "直播间整体曝光次数", "counter"),
      metric("qianchuanViewers", "直播间整体观看人数", "counter"),
      metric("qianchuanExposureViewRate", "曝光观看率", "ratio"),
      metric("qianchuanViewConversionRate", "观看成交转化率", "ratio"),
      metric("qianchuanOnlineViewers", "下播/接播前在线人数", "counter"),
      metric("qianchuanAvgStayDuration", "直播间平均停留时长", "duration"),
    ],
  },
  {
    key: "product",
    title: "商品与互动",
    description: "商品点击、粉丝和直播间互动表现。",
    emptyText: "上传截图后显示商品与互动字段",
    fields: [
      metric("qianchuanProductExposure", "直播间商品曝光次数", "counter"),
      metric("qianchuanProductClicks", "直播间商品点击次数", "counter"),
      metric("qianchuanProductClickRate", "商品点击率", "ratio"),
      metric("qianchuanNewFans", "直播间整体新增粉丝数", "counter"),
      metric("qianchuanFanConversionRate", "粉丝转化率", "ratio"),
      metric("qianchuanComments", "直播间评论次数", "counter"),
      metric("qianchuanShares", "分享次数", "counter"),
      metric("qianchuanShareRate", "分享率", "ratio"),
      metric("qianchuanTips", "打赏次数", "counter"),
      metric("qianchuanLikesRate", "点赞率", "ratio"),
    ],
  },
  {
    key: "settlement",
    title: "退款与结算",
    description: "退款、结算率、补贴和未完结预售金额。",
    emptyText: "上传截图后显示退款与结算字段",
    editable: true,
    fields: [
      metric("qianchuanRefundOrders1h", "1小时内退款订单数", "counter"),
      metric("qianchuanRefundAmount1h", "1小时内退款金额", "currency"),
      metric("qianchuanRefundRate1h", "1小时内退款率", "ratio"),
      metric("qianchuanLiveRefundAmount", "直播间退款金额", "currency"),
      metric("qianchuanLiveRefundRate", "直播间退款率", "ratio"),
      metric("qianchuanNetRevenueSettlementRate", "净成交金额结算率", "ratio"),
      metric("qianchuanNetOrderSettlementRate", "净成交订单结算率", "ratio"),
      metric("qianchuanCouponAmount", "整体成交智能优惠券金额", "currency"),
      metric("qianchuanPlatformSubsidy", "电商平台补贴金额", "currency"),
      metric("qianchuanPreSaleEstimate", "整体未完结预售订单预估金额", "currency"),
    ],
  },
];

export const QIANCHUAN_SHEET_DETAIL_GROUPS = QIANCHUAN_FIELD_GROUPS.map(
  ({ key, title, description, emptyText, fields }) => {
    const groupEditable = fields.every((field) =>
      isQianchuanMetricEditable(key, field.key)
    );
    const hasEditableField = fields.some((field) =>
      isQianchuanMetricEditable(key, field.key)
    );
    return {
      key,
      title,
      description,
      emptyText,
      editable: hasEditableField,
      partialEditable: hasEditableField && !groupEditable,
    };
  }
);

export const QIANCHUAN_METRIC_META = Object.fromEntries(
  QIANCHUAN_FIELD_GROUPS.flatMap((group) =>
    group.fields.map((field) => [
      field.key,
      {
        label: field.label,
        kind: field.kind,
        group: group.key,
        groupTitle: group.title,
        editable: isQianchuanMetricEditable(group.key, field.key),
      },
    ])
  )
);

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
  pending: { label: "等待插件输入", tone: "neutral" },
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
  const fieldGroup = QIANCHUAN_FIELD_GROUPS.find((item) => item.key === group);
  const keys = fieldGroup?.fields.map((field) => field.key) || [];
  const includeMissing = keys.some((key) =>
    isQianchuanMetricEditable(group, key)
  );
  return keys
    .filter(
      (key) =>
        includeMissing ||
        source[key] !== undefined ||
        QIANCHUAN_METRIC_META[key]?.editable
    )
    .map((key) => [key, QIANCHUAN_METRIC_META[key] || {}, source[key] || null]);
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
