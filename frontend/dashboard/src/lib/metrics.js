// 指标元数据：与 metric-definitions.js 保持一致，前端按 group 分组展示
export const METRIC_META = {
  liveRevenue: { label: "直播间成交金额", kind: "currency", group: "basic" },
  dealPeople: { label: "成交人数", kind: "counter", group: "basic" },
  dealItems: { label: "成交件数", kind: "counter", group: "basic" },
  cumulativeViewers: { label: "累计观看人数", kind: "counter", group: "basic" },
  exposureCount: { label: "曝光次数", kind: "counter", group: "basic" },
  onlineViewers: { label: "下播/接播前在线人数", kind: "counter", group: "basic" },
  refundAmount: { label: "退款金额", kind: "currency", group: "basic" },
  qianchuanSpend: { label: "千川消耗", kind: "currency", group: "basic" },
  netRevenue: {
    label: "净成交金额",
    kind: "currency",
    group: "basic",
    computed: true,
  },
  revenuePerThousandViews: {
    label: "千次观看成交金额",
    kind: "currency",
    group: "performance",
  },
  gmvAverageOrderValue: { label: "GMV 客单价", kind: "currency", group: "performance" },
  averageOrderValue: { label: "净成交客单价", kind: "currency", group: "performance" },
  returnRate: { label: "退款率", kind: "ratio", group: "performance" },
  exposureEntryRate: {
    label: "曝光观看率（人数/次数）",
    kind: "ratio",
    group: "performance",
  },
  viewConversionRate: {
    label: "观看-成交率（人数）",
    kind: "ratio",
    group: "performance",
  },
  paymentRoi: { label: "整体支付 ROI", kind: "multiple", group: "performance" },
  netRevenueRoi: { label: "净成交 ROI", kind: "multiple", group: "performance" },
  hourlyExposure: { label: "每小时曝光", kind: "counter", group: "hourly" },
  hourlyViewers: { label: "每小时观看", kind: "counter", group: "hourly" },
  hourlyOrders: { label: "每小时订单", kind: "counter", group: "hourly" },
  hourlyOrderPeople: { label: "每小时订单人数", kind: "counter", group: "hourly" },
  hourlyGmv: { label: "每小时 GMV", kind: "currency", group: "hourly" },
  hourlyNetRevenue: { label: "每小时净成交", kind: "currency", group: "hourly" },
  hourlySpend: { label: "每小时消耗", kind: "currency", group: "hourly" },
};

export const STATUS_META = {
  pending: { label: "等待插件输入", tone: "neutral" },
  processing: { label: "识别中", tone: "info" },
  failed: { label: "识别失败", tone: "danger" },
  waiting_predecessor: { label: "等待前序", tone: "warning" },
  needs_review: { label: "待确认", tone: "warning" },
  completed: { label: "已完成", tone: "success" },
  not_started: { label: "未开播", tone: "muted" },
};

export function formatMetric(value, kind) {
  if (!Number.isFinite(Number(value))) return "—";
  const number = Number(value);
  if (kind === "currency") {
    return new Intl.NumberFormat("zh-CN", {
      style: "currency",
      currency: "CNY",
      minimumFractionDigits: Number.isInteger(number) ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(number);
  }
  if (kind === "ratio") {
    return `${number.toLocaleString("zh-CN", { maximumFractionDigits: 2 })}%`;
  }
  if (kind === "multiple") {
    return number.toLocaleString("zh-CN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  return number.toLocaleString("zh-CN", { maximumFractionDigits: 0 });
}

export function formatMetricInputValue(value, kind) {
  if (value === null || value === undefined || value === "") return "";
  const number = Number(value);
  if (!Number.isFinite(number)) return "";
  if (kind === "counter") return String(Math.round(number));
  const maxFraction =
    kind === "currency" || kind === "ratio" || kind === "multiple" ? 2 : 4;
  return String(Number(number.toFixed(maxFraction)));
}

export function activeMetrics(sheet) {
  return {
    ...(sheet.normalizedMetrics || {}),
    ...(sheet.calculatedMetrics || {}),
    ...(sheet.finalMetrics || {}),
  };
}

export function metricEntries(sheet, group) {
  const source = activeMetrics(sheet);
  return Object.entries(METRIC_META)
    .filter(([, meta]) => meta.group === group)
    .filter(([key]) => group === "basic" || source[key])
    .map(([key, meta]) => [key, meta, source[key] || null]);
}
