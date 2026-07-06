import { DATA_COMPARISON_ANOMALY_THRESHOLDS } from "./anomalyThresholds.js";

const NORMAL_MISSING_NET_REVENUE_SESSIONS = new Set([
  "186",
  "188",
  "2026/6/1|小号|余友子|12:17 - 13:30",
  "2026/6/1|大号|杨永泰|17:00 - 19:00",
]);

export function finiteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function firstFiniteMetric(row, ...keys) {
  for (const key of keys) {
    const value = finiteNumber(row?.[key]);
    if (value !== null) return value;
  }
  return null;
}

function isMissing(value) {
  return value === null || value === undefined || value === "";
}

function normalizeBusinessDate(value) {
  const parts = String(value || "").trim().replaceAll("-", "/").split("/");
  if (parts.length !== 3) return String(value || "").trim();
  const [year, month, day] = parts.map((part) => Number(part));
  if (!year || !month || !day) return String(value || "").trim();
  return `${year}/${month}/${day}`;
}

function isNormalMissingNetRevenue(row) {
  const id = String(row.sheetId || "");
  if (NORMAL_MISSING_NET_REVENUE_SESSIONS.has(id)) return true;

  const sessionKey = [
    normalizeBusinessDate(row.businessDate),
    row.accountName || "",
    row.hostName || "",
    row.timeRange || "",
  ].join("|");
  return NORMAL_MISSING_NET_REVENUE_SESSIONS.has(sessionKey);
}

export function buildAnomalyReasons(row) {
  return buildAnomalyReport(row).reasons;
}

export function buildAnomalyReport(row) {
  const reasons = [];
  const fieldKeys = new Set();
  const gmv = finiteNumber(row.gmv);
  const netRevenue = finiteNumber(row.netRevenue);
  const refundAmount = finiteNumber(row.refundAmount);
  const spend = firstFiniteMetric(row, "qianchuanSpend", "spend");
  const paymentRoi = firstFiniteMetric(row, "paymentRoi", "qianchuanPaymentRoi");
  const netRevenueRoi = firstFiniteMetric(
    row,
    "netRevenueRoi",
    "qianchuanNetRevenueRoi"
  );
  const returnRate = finiteNumber(row.returnRate);

  const add = (reason, ...keys) => {
    reasons.push(reason);
    keys.forEach((key) => fieldKeys.add(key));
  };

  if (isMissing(row.gmv)) add("缺整体支付金额", "gmv");
  if (isMissing(row.netRevenue) && !isNormalMissingNetRevenue(row)) {
    add("缺净成交金额", "netRevenue");
  }
  if (gmv !== null && gmv < 0) add("整体支付金额为负", "gmv");
  if (netRevenue !== null && netRevenue < 0) add("净成交金额为负", "netRevenue");
  if (refundAmount !== null && refundAmount < 0) add("退款金额为负", "refundAmount");
  if (spend !== null && spend < 0) add("千川消耗为负", "qianchuanSpend", "spend");
  if (
    returnRate !== null &&
    returnRate >= DATA_COMPARISON_ANOMALY_THRESHOLDS.refundRateHigh
  ) {
    add("退款率偏高", "returnRate");
  }
  if (spend !== null && spend > 0 && paymentRoi !== null && paymentRoi < 1) {
    add("支付 ROI < 1", "paymentRoi", "qianchuanPaymentRoi");
  }
  if (spend !== null && spend > 0 && gmv !== null && gmv === 0) {
    add("有消耗无成交", "qianchuanSpend", "spend", "gmv");
  }

  return {
    reasons,
    fieldKeys: [...fieldKeys],
  };
}

export function enrichAnomalyFields(row) {
  const { reasons: anomalyReasons, fieldKeys } = buildAnomalyReport(row);
  return {
    ...row,
    anomalyReasons,
    anomalyReasonsText: anomalyReasons.length ? anomalyReasons.join("、") : "—",
    anomalyFieldKeys: fieldKeys,
    isAnomaly: anomalyReasons.length > 0,
  };
}
