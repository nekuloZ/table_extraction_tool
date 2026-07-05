import { numericValue } from "./metrics.js";

export const QIANCHUAN_AMOUNT_SOURCE_PRIORITY = {
  // 千川对比页沿用 qianchuanOperator 聚合口径：成交额优先使用扣减后的直播成交。
  grossAmount: [
    "liveRevenue",
    "gmv",
    "totalPaidAmount",
    "qianchuanGmv",
    "qianchuanTotalPaidAmount",
  ],
  netAmount: [
    "qianchuanNetRevenue",
    "qianchuanNetPaidAmount",
    "netRevenue",
  ],
};

export const QIANCHUAN_COMPARISON_FIELD_GROUPS = [
  {
    id: "performance",
    label: "成交与消耗",
    fields: [
      { key: "qianchuanSpend", label: "千川消耗", kind: "currency", width: 136 },
      { key: "qianchuanGrossAmount", label: "整体成交金额", kind: "currency", width: 148 },
      { key: "qianchuanNetAmount", label: "净成交金额", kind: "currency", width: 132 },
      { key: "qianchuanPaymentRoi", label: "支付 ROI", kind: "multiple", width: 112 },
      { key: "qianchuanNetRevenueRoi", label: "净成交 ROI", kind: "multiple", width: 120 },
    ],
  },
  {
    id: "orders",
    label: "订单与客单",
    fields: [
      { key: "qianchuanTotalDealOrders", label: "整体成交订单", kind: "counter", width: 132 },
      { key: "qianchuanNetDealOrders", label: "净成交订单", kind: "counter", width: 120 },
      { key: "qianchuanAverageOrderValue", label: "整体客单价", kind: "currency", width: 120 },
      { key: "qianchuanNetAverageOrderValue", label: "净成交客单价", kind: "currency", width: 132 },
    ],
  },
  {
    id: "audience",
    label: "流量转化",
    fields: [
      { key: "qianchuanExposureCount", label: "曝光次数", kind: "counter", width: 120 },
      { key: "qianchuanViewers", label: "观看人数", kind: "counter", width: 120 },
      { key: "qianchuanExposureViewRate", label: "曝光进入率", kind: "ratio", width: 120 },
      { key: "qianchuanViewConversionRate", label: "观看成交率", kind: "ratio", width: 120 },
    ],
  },
  {
    id: "productAndRefund",
    label: "商品与售后",
    fields: [
      { key: "qianchuanProductExposure", label: "商品曝光", kind: "counter", width: 120 },
      { key: "qianchuanProductClicks", label: "商品点击", kind: "counter", width: 120 },
      { key: "qianchuanProductClickRate", label: "商品点击率", kind: "ratio", width: 120 },
      { key: "qianchuanRefundRate1h", label: "1小时退款率", kind: "ratio", width: 124 },
      { key: "qianchuanLiveRefundRate", label: "直播间退款率", kind: "ratio", width: 132 },
    ],
  },
];

export const QIANCHUAN_COMPARISON_TABLE_FIELDS =
  QIANCHUAN_COMPARISON_FIELD_GROUPS.flatMap((group) => group.fields);

export const QIANCHUAN_PRIMARY_SUMMARY_FIELDS = [
  { key: "spend", label: "千川消耗", kind: "currency" },
  { key: "grossAmount", label: "整体成交金额", kind: "currency" },
  { key: "netAmount", label: "净成交金额", kind: "currency" },
  { key: "paymentRoi", label: "支付 ROI", kind: "multiple" },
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
  return rows.reduce((sum, row) => {
    const value = numericValue(row[key]);
    return Number.isFinite(value) ? sum + value : sum;
  }, 0);
}

function divide(numerator, denominator) {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) {
    return null;
  }
  return numerator / denominator;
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
    divide(qianchuanGrossAmount, row.qianchuanTotalDealOrders)
  );
  const qianchuanNetAverageOrderValue = firstNumber(
    row.qianchuanNetAverageOrderValue,
    divide(qianchuanNetAmount, row.qianchuanNetDealOrders)
  );

  return {
    ...row,
    qianchuanGrossAmount,
    qianchuanNetAmount,
    qianchuanPaymentRoi,
    qianchuanNetRevenueRoi,
    qianchuanAverageOrderValue,
    qianchuanNetAverageOrderValue,
  };
}

export function buildQianchuanComparisonSummary(rows) {
  const spend = safeSum(rows, "qianchuanSpend");
  const grossAmount = safeSum(rows, "qianchuanGrossAmount");
  const netAmount = safeSum(rows, "qianchuanNetAmount");
  const totalOrders = safeSum(rows, "qianchuanTotalDealOrders");
  const netOrders = safeSum(rows, "qianchuanNetDealOrders");
  const exposure = safeSum(rows, "qianchuanExposureCount");
  const viewers = safeSum(rows, "qianchuanViewers");
  const productExposure = safeSum(rows, "qianchuanProductExposure");
  const productClicks = safeSum(rows, "qianchuanProductClicks");

  return {
    spend,
    grossAmount,
    netAmount,
    totalOrders,
    netOrders,
    exposure,
    viewers,
    productExposure,
    productClicks,
    paymentRoi: divide(grossAmount, spend),
    netRevenueRoi: divide(netAmount, spend),
    averageOrderValue: divide(grossAmount, totalOrders),
    netAverageOrderValue: divide(netAmount, netOrders),
    exposureViewRate: divide(viewers * 100, exposure),
    productClickRate: divide(productClicks * 100, productExposure),
  };
}
