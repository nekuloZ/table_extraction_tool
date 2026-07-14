import { numericValue } from "./metrics.js";
import { QIANCHUAN_METRIC_META } from "../qianchuan-data/lib/metrics.js";
import { DATA_COMPARISON_ANOMALY_THRESHOLDS } from "./anomalyThresholds.js";
import { orderComparisonAccountNames } from "./accountScope.js";

export const QIANCHUAN_AMOUNT_SOURCE_PRIORITY = {
  grossAmount: ["qianchuanGmv", "qianchuanTotalPaidAmount"],
  netAmount: ["qianchuanNetRevenue", "qianchuanNetPaidAmount"],
};

function qianchuanMetricField(key, overrides = {}) {
  const meta = QIANCHUAN_METRIC_META[key] || {};
  return {
    key,
    label: meta.label || key,
    kind: meta.kind || "counter",
    width: 136,
    ...overrides,
  };
}

export const QIANCHUAN_COMPARISON_FIELD_GROUPS = [
  {
    id: "commerce",
    label: "投放成交",
    fields: [
      qianchuanMetricField("qianchuanSpend", { label: "千川消耗", width: 136 }),
      qianchuanMetricField("qianchuanGmv", {
        key: "qianchuanGrossAmount",
        label: "整体成交金额",
        width: 148,
      }),
      qianchuanMetricField("qianchuanNetRevenue", {
        key: "qianchuanNetAmount",
        label: "净成交金额",
        width: 132,
      }),
      qianchuanMetricField("qianchuanPaymentRoi", { label: "支付 ROI", width: 112 }),
      qianchuanMetricField("qianchuanNetRevenueRoi", { label: "净成交 ROI", width: 120 }),
    ],
  },
  {
    id: "orders",
    label: "订单售后",
    fields: [
      qianchuanMetricField("qianchuanTotalDealOrders", { label: "整体成交订单", width: 132 }),
      qianchuanMetricField("qianchuanNetDealOrders", { label: "净成交订单", width: 120 }),
      qianchuanMetricField("qianchuanAverageOrderValue", { label: "整体客单价", width: 120 }),
      qianchuanMetricField("qianchuanNetAverageOrderValue", { label: "净成交客单价", width: 132 }),
      qianchuanMetricField("qianchuanRefundRate1h", { label: "1小时退款率", width: 124 }),
      qianchuanMetricField("qianchuanLiveRefundRate", { label: "直播间退款率", width: 132 }),
    ],
  },
  {
    id: "audience",
    label: "流量转化",
    fields: [
      qianchuanMetricField("qianchuanExposureCount", { label: "曝光次数", width: 120 }),
      qianchuanMetricField("qianchuanViewers", { label: "观看人数", width: 120 }),
      qianchuanMetricField("qianchuanOnlineViewers", {
        label: "下播在线人数",
        width: 124,
      }),
      qianchuanMetricField("qianchuanExposureViewRate", { label: "曝光进入率", width: 120 }),
      qianchuanMetricField("qianchuanViewConversionRate", { label: "观看成交率", width: 120 }),
      qianchuanMetricField("qianchuanGpm", { label: "GPM", width: 112 }),
    ],
  },
  {
    id: "product",
    label: "商品互动",
    fields: [
      qianchuanMetricField("qianchuanProductExposure", { label: "商品曝光", width: 120 }),
      qianchuanMetricField("qianchuanProductClicks", { label: "商品点击", width: 120 }),
      qianchuanMetricField("qianchuanProductClickRate", { label: "商品点击率", width: 120 }),
      qianchuanMetricField("qianchuanFanConversionRate", { label: "粉丝转化率", width: 120 }),
      qianchuanMetricField("qianchuanShareRate", { label: "分享率", width: 100 }),
    ],
  },
];

export const QIANCHUAN_COMPARISON_TABLE_FIELDS =
  QIANCHUAN_COMPARISON_FIELD_GROUPS.flatMap((group) => group.fields);

export const QIANCHUAN_HOURLY_TABLE_FIELDS = [
  {
    key: "qianchuanHourlySpend",
    label: "每小时消耗",
    kind: "currency",
    width: 124,
    anomalyKeys: ["qianchuanSpend"],
  },
  {
    key: "qianchuanHourlyGrossAmount",
    label: "每小时成交金额",
    kind: "currency",
    width: 148,
    anomalyKeys: ["qianchuanGrossAmount"],
  },
  {
    key: "qianchuanHourlyNetAmount",
    label: "每小时净成交",
    kind: "currency",
    width: 136,
    anomalyKeys: ["qianchuanNetAmount"],
  },
  {
    key: "qianchuanHourlyTotalOrders",
    label: "每小时整体订单",
    kind: "counter",
    width: 144,
  },
  {
    key: "qianchuanHourlyNetOrders",
    label: "每小时净成交订单",
    kind: "counter",
    width: 156,
  },
  {
    key: "qianchuanHourlyExposure",
    label: "每小时曝光",
    kind: "counter",
    width: 124,
  },
  {
    key: "qianchuanHourlyViewers",
    label: "每小时观看",
    kind: "counter",
    width: 124,
  },
  {
    key: "qianchuanPaymentRoi",
    label: "支付 ROI",
    kind: "multiple",
    width: 112,
    anomalyKeys: ["qianchuanPaymentRoi"],
  },
  {
    key: "qianchuanNetRevenueRoi",
    label: "净成交 ROI",
    kind: "multiple",
    width: 120,
  },
];

export const QIANCHUAN_PRIMARY_SUMMARY_FIELDS = [
  { key: "spend", label: "千川消耗", kind: "currency" },
  { key: "grossAmount", label: "整体成交金额", kind: "currency" },
  { key: "netAmount", label: "净成交金额", kind: "currency" },
  { key: "paymentRoi", label: "支付 ROI", kind: "multiple" },
  { key: "netRevenueRoi", label: "净成交 ROI", kind: "multiple" },
  { key: "exposureViewRate", label: "曝光进入率", kind: "ratio" },
  { key: "viewConversionRate", label: "观看成交率", kind: "ratio" },
];

function firstNumber(...values) {
  for (const value of values) {
    const number = numericValue(value);
    if (Number.isFinite(number)) return number;
  }
  return null;
}

function firstNumberByKeys(row, keys) {
  return firstNumber(...keys.map((key) => row[key]));
}

function safeSum(rows, key) {
  let hasValue = false;
  const value = rows.reduce((sum, row) => {
    const value = numericValue(row[key]);
    if (!Number.isFinite(value)) return sum;
    hasValue = true;
    return sum + value;
  }, 0);
  return hasValue ? value : null;
}

function latestRowMetric(rows, key) {
  return [...(rows || [])]
    .sort((a, b) => {
      const dateCompare = String(a.businessDate || "").localeCompare(
        String(b.businessDate || "")
      );
      if (dateCompare !== 0) return dateCompare;
      return Number(a.endMinute || 0) - Number(b.endMinute || 0);
    })
    .map((row) => numericValue(row[key]))
    .filter(Number.isFinite)
    .at(-1) ?? null;
}

function sumPairRatio(rows, numeratorKey, denominatorKey) {
  if (!rows.length) return null;
  let numerator = 0;
  let denominator = 0;
  let hasPair = false;

  for (const row of rows) {
    const n = numericValue(row[numeratorKey]);
    const d = numericValue(row[denominatorKey]);
    if (!Number.isFinite(n) || !Number.isFinite(d)) continue;
    hasPair = true;
    numerator += n;
    denominator += d;
  }

  return hasPair ? percentRatio(numerator, denominator) : null;
}

function divide(numerator, denominator) {
  if (
    !Number.isFinite(numerator) ||
    !Number.isFinite(denominator) ||
    denominator === 0
  ) {
    return null;
  }
  return numerator / denominator;
}

function percentRatio(numerator, denominator) {
  const value = divide(numerator, denominator);
  return value === null ? null : value * 100;
}

export function normalizeQianchuanComparisonRow(row) {
  const qianchuanGrossAmount = firstNumberByKeys(
    row,
    QIANCHUAN_AMOUNT_SOURCE_PRIORITY.grossAmount
  );
  const qianchuanNetAmount = firstNumberByKeys(
    row,
    QIANCHUAN_AMOUNT_SOURCE_PRIORITY.netAmount
  );
  const spend = firstNumber(row.qianchuanSpend);
  const qianchuanPaymentRoi = firstNumber(
    row.qianchuanPaymentRoi,
    divide(qianchuanGrossAmount, spend)
  );
  const qianchuanNetRevenueRoi = firstNumber(
    row.qianchuanNetRevenueRoi,
    divide(qianchuanNetAmount, spend)
  );
  const qianchuanAverageOrderValue = firstNumber(
    row.qianchuanAverageOrderValue,
    divide(qianchuanGrossAmount, firstNumber(row.qianchuanTotalDealOrders))
  );
  const qianchuanNetAverageOrderValue = firstNumber(
    row.qianchuanNetAverageOrderValue,
    divide(qianchuanNetAmount, firstNumber(row.qianchuanNetDealOrders))
  );
  const qianchuanViewers = firstNumber(row.qianchuanViewers);
  const qianchuanExposureCount = firstNumber(row.qianchuanExposureCount);
  const qianchuanTotalDealOrders = firstNumber(row.qianchuanTotalDealOrders);
  const qianchuanProductExposure = firstNumber(row.qianchuanProductExposure);
  const qianchuanProductClicks = firstNumber(row.qianchuanProductClicks);
  const qianchuanNewFans = firstNumber(row.qianchuanNewFans);
  const qianchuanShares = firstNumber(row.qianchuanShares);
  const qianchuanRefundAmount1h = firstNumber(row.qianchuanRefundAmount1h);
  const qianchuanLiveRefundAmount = firstNumber(row.qianchuanLiveRefundAmount);
  const grossPerQianchuanViewer = divide(qianchuanGrossAmount, qianchuanViewers);
  const durationHours = firstNumber(row.durationHours);

  return enrichQianchuanAnomalyFields({
    ...row,
    qianchuanGrossAmount,
    qianchuanNetAmount,
    qianchuanPaymentRoi,
    qianchuanNetRevenueRoi,
    qianchuanAverageOrderValue,
    qianchuanNetAverageOrderValue,
    qianchuanGpm: firstNumber(
      row.qianchuanGpm,
      grossPerQianchuanViewer === null ? null : grossPerQianchuanViewer * 1000
    ),
    qianchuanRefundRate1h: firstNumber(
      row.qianchuanRefundRate1h,
      percentRatio(qianchuanRefundAmount1h, qianchuanGrossAmount)
    ),
    qianchuanLiveRefundRate: firstNumber(
      row.qianchuanLiveRefundRate,
      percentRatio(qianchuanLiveRefundAmount, qianchuanGrossAmount)
    ),
    qianchuanExposureViewRate: firstNumber(
      row.qianchuanExposureViewRate,
      percentRatio(qianchuanViewers, qianchuanExposureCount)
    ),
    qianchuanViewConversionRate: firstNumber(
      row.qianchuanViewConversionRate,
      percentRatio(qianchuanTotalDealOrders, qianchuanViewers)
    ),
    qianchuanProductClickRate: firstNumber(
      row.qianchuanProductClickRate,
      percentRatio(qianchuanProductClicks, qianchuanProductExposure)
    ),
    qianchuanFanConversionRate: firstNumber(
      row.qianchuanFanConversionRate,
      percentRatio(qianchuanNewFans, qianchuanViewers)
    ),
    qianchuanShareRate: firstNumber(
      row.qianchuanShareRate,
      percentRatio(qianchuanShares, qianchuanViewers)
    ),
    qianchuanHourlySpend: divide(spend, durationHours),
    qianchuanHourlyGrossAmount: divide(qianchuanGrossAmount, durationHours),
    qianchuanHourlyNetAmount: divide(qianchuanNetAmount, durationHours),
    qianchuanHourlyTotalOrders: divide(
      firstNumber(row.qianchuanTotalDealOrders),
      durationHours
    ),
    qianchuanHourlyNetOrders: divide(
      firstNumber(row.qianchuanNetDealOrders),
      durationHours
    ),
    qianchuanHourlyExposure: divide(
      firstNumber(row.qianchuanExposureCount),
      durationHours
    ),
    qianchuanHourlyViewers: divide(firstNumber(row.qianchuanViewers), durationHours),
  });
}

export function buildQianchuanComparisonSummary(rows) {
  const spend = safeSum(rows, "qianchuanSpend");
  const grossAmount = safeSum(rows, "qianchuanGrossAmount");
  const netAmount = safeSum(rows, "qianchuanNetAmount");
  const totalOrders = safeSum(rows, "qianchuanTotalDealOrders");
  const netOrders = safeSum(rows, "qianchuanNetDealOrders");
  const exposure = safeSum(rows, "qianchuanExposureCount");
  const viewers = safeSum(rows, "qianchuanViewers");
  const onlineViewers = latestRowMetric(rows, "qianchuanOnlineViewers");
  const productExposure = safeSum(rows, "qianchuanProductExposure");
  const productClicks = safeSum(rows, "qianchuanProductClicks");
  const refundAmount1h = safeSum(rows, "qianchuanRefundAmount1h");
  const liveRefundAmount = safeSum(rows, "qianchuanLiveRefundAmount");
  const grossPerViewer = divide(grossAmount, viewers);

  return {
    spend,
    grossAmount,
    netAmount,
    totalOrders,
    netOrders,
    exposure,
    viewers,
    onlineViewers,
    productExposure,
    productClicks,
    paymentRoi: divide(grossAmount, spend),
    netRevenueRoi: divide(netAmount, spend),
    gpm: grossPerViewer === null ? null : grossPerViewer * 1000,
    averageOrderValue: divide(grossAmount, totalOrders),
    netAverageOrderValue: divide(netAmount, netOrders),
    exposureViewRate: sumPairRatio(
      rows,
      "qianchuanViewers",
      "qianchuanExposureCount"
    ),
    viewConversionRate: sumPairRatio(
      rows,
      "qianchuanTotalDealOrders",
      "qianchuanViewers"
    ),
    productClickRate: sumPairRatio(
      rows,
      "qianchuanProductClicks",
      "qianchuanProductExposure"
    ),
    refundRate1h: sumPairRatio(
      rows,
      "qianchuanRefundAmount1h",
      "qianchuanGrossAmount"
    ),
    liveRefundRate: sumPairRatio(
      rows,
      "qianchuanLiveRefundAmount",
      "qianchuanGrossAmount"
    ),
  };
}

export function buildQianchuanAccountSummaries(rows, availableAccountNames = []) {
  if (!rows.length && !availableAccountNames.length) return [];

  const accountNames = orderComparisonAccountNames([
    ...availableAccountNames,
    ...rows.map((row) => row.accountName),
  ]);
  return [
    buildQianchuanAccountSummary("整个直播间", rows, {
      caption: `${accountNames.length} 个账号 · ${rows.length} 场`,
    }),
    ...accountNames.map((accountName) =>
      buildQianchuanAccountSummary(
        accountName,
        rows.filter((row) => row.accountName?.trim() === accountName),
        {
          caption: `${
            rows.filter((row) => row.accountName?.trim() === accountName).length
          } 场`,
        }
      )
    ),
  ];
}

function buildQianchuanAccountSummary(accountName, rows, options = {}) {
  const summary = buildQianchuanComparisonSummary(rows);
  const anomalyCount = rows.filter((row) => row.isAnomaly).length;
  return {
    accountName,
    caption: options.caption || `${rows.length} 场`,
    anomalyCount,
    includedCount: rows.length - anomalyCount,
    ...summary,
  };
}

export function buildQianchuanAnomalyReasons(row) {
  const reasons = [];
  const fields = new Set();
  const spend = numericValue(row.qianchuanSpend);
  const grossAmount = numericValue(row.qianchuanGrossAmount);
  const netAmount = numericValue(row.qianchuanNetAmount);
  const paymentRoi = numericValue(row.qianchuanPaymentRoi);
  const refundRate1h = numericValue(row.qianchuanRefundRate1h);
  const liveRefundRate = numericValue(row.qianchuanLiveRefundRate);

  const add = (reason, ...keys) => {
    reasons.push(reason);
    keys.forEach((key) => fields.add(key));
  };

  if (spend === null) add("缺千川消耗", "qianchuanSpend");
  if (grossAmount === null) add("缺整体成交金额", "qianchuanGrossAmount");
  if (netAmount === null) add("缺净成交金额", "qianchuanNetAmount");
  if (spend !== null && spend < 0) add("千川消耗为负", "qianchuanSpend");
  if (grossAmount !== null && grossAmount < 0) {
    add("整体成交金额为负", "qianchuanGrossAmount");
  }
  if (netAmount !== null && netAmount < 0) add("净成交金额为负", "qianchuanNetAmount");
  if (
    refundRate1h !== null &&
    refundRate1h >= DATA_COMPARISON_ANOMALY_THRESHOLDS.refundRateHigh
  ) {
    add("1小时退款率偏高", "qianchuanRefundRate1h");
  }
  if (
    liveRefundRate !== null &&
    liveRefundRate >= DATA_COMPARISON_ANOMALY_THRESHOLDS.refundRateHigh
  ) {
    add("直播间退款率偏高", "qianchuanLiveRefundRate");
  }
  if (spend !== null && spend > 0 && paymentRoi !== null && paymentRoi < 1) {
    add("支付 ROI < 1", "qianchuanPaymentRoi");
  }
  if (spend !== null && spend > 0 && grossAmount !== null && grossAmount === 0) {
    add("有消耗无成交", "qianchuanSpend", "qianchuanGrossAmount");
  }

  return {
    reasons,
    fieldKeys: [...fields],
  };
}

export function enrichQianchuanAnomalyFields(row) {
  const { reasons, fieldKeys } = buildQianchuanAnomalyReasons(row);
  return {
    ...row,
    anomalyReasons: reasons,
    anomalyReasonsText: reasons.length ? reasons.join("、") : "—",
    anomalyFieldKeys: fieldKeys,
    isAnomaly: reasons.length > 0,
  };
}
