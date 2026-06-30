const NORMAL_MISSING_NET_REVENUE_SESSIONS = new Set([
  "186",
  "188",
  "2026/6/1|小号|余友子|12:17 - 13:30",
  "2026/6/1|大号|杨永泰|17:00 - 19:00",
]);

const LOW_SPEND_ROI_MAX_SPEND = 10;
const EXTREME_ROI_THRESHOLD = 100;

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
  const reasons = [];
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

  if (isMissing(row.gmv)) reasons.push("缺整体支付金额");
  if (isMissing(row.netRevenue) && !isNormalMissingNetRevenue(row)) {
    reasons.push("缺净成交金额");
  }
  if (gmv !== null && gmv < 0) reasons.push("整体支付金额为负");
  if (netRevenue !== null && netRevenue < 0) reasons.push("净成交金额为负");
  if (refundAmount !== null && refundAmount < 0) reasons.push("退款金额为负");
  if (spend !== null && spend < 0) reasons.push("千川消耗为负");
  if (returnRate !== null && returnRate >= 30) reasons.push("退款率偏高");
  if (spend !== null && spend > 0 && paymentRoi !== null && paymentRoi < 1) {
    reasons.push("支付 ROI < 1");
  }
  if (spend !== null && spend > 0 && gmv !== null && gmv === 0) {
    reasons.push("有消耗无成交");
  }
  if (
    spend !== null &&
    spend > 0 &&
    spend < LOW_SPEND_ROI_MAX_SPEND &&
    [paymentRoi, netRevenueRoi].some(
      (roi) => roi !== null && roi >= EXTREME_ROI_THRESHOLD
    )
  ) {
    reasons.push("低消耗 ROI 失真");
  }

  return reasons;
}

export function enrichAnomalyFields(row) {
  const anomalyReasons = buildAnomalyReasons(row);
  return {
    ...row,
    anomalyReasons,
    anomalyReasonsText: anomalyReasons.length ? anomalyReasons.join("、") : "—",
    isAnomaly: anomalyReasons.length > 0,
  };
}
