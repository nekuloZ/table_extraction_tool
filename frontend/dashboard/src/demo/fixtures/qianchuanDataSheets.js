import { ROOMS, getActiveStreamers } from "./common";
import { getLiveDataSheets } from "./liveDataSheets";

function pickHost(roomName) {
  const hosts = getActiveStreamers().filter(
    (s) => !s.roomNames.length || s.roomNames.includes(roomName)
  );
  return hosts.length ? hosts[Math.floor(Math.random() * hosts.length)].name : "林小夕";
}

function randomMetric(max) {
  return Math.round(Math.random() * max);
}
function metricValues(values) {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, { value }])
  );
}


function buildQianchuanMetrics() {
  const spend = randomMetric(50000) + 2000;
  const exposure = randomMetric(200000) + 10000;
  const viewers = Math.round(exposure * (0.05 + Math.random() * 0.1));
  const dealOrders = Math.round(viewers * (0.01 + Math.random() * 0.04));
  const qianchuanPaidAmount = Math.round(dealOrders * (100 + Math.random() * 400));
  const refundAmount = Math.round(qianchuanPaidAmount * (0.05 + Math.random() * 0.15));
  const netPaidAmount = qianchuanPaidAmount - refundAmount;
  return metricValues({
    qianchuanSpend: spend,
    qianchuanExposureCount: exposure,
    qianchuanViewers: viewers,
    qianchuanTotalDealOrders: dealOrders,
    qianchuanTotalPaidAmount: qianchuanPaidAmount,
    qianchuanLiveRefundAmount: refundAmount,
    qianchuanNetPaidAmount: netPaidAmount,
    qianchuanNetDealOrders: Math.max(0, dealOrders - Math.round(dealOrders * 0.1)),
    qianchuanPaymentRoi: spend ? qianchuanPaidAmount / spend : 0,
    qianchuanNetRevenueRoi: spend ? netPaidAmount / spend : 0,
    qianchuanCpm: exposure ? (spend / exposure) * 1000 : 0,
    qianchuanGpm: viewers ? (qianchuanPaidAmount / viewers) * 1000 : 0,
    qianchuanGmv: qianchuanPaidAmount,
    qianchuanNetRevenue: netPaidAmount,
    qianchuanTotalOrderCost: dealOrders ? spend / dealOrders : 0,
    qianchuanNetOrderCost: dealOrders ? spend / Math.max(1, dealOrders - Math.round(dealOrders * 0.1)) : 0,
    qianchuanAverageOrderValue: dealOrders ? qianchuanPaidAmount / dealOrders : 0,
  });
}

let qianchuanDataSheets = [];

export function buildQianchuanDataSheets(date) {
  const liveSheets = getLiveDataSheets(date);
  return liveSheets.map((liveSheet, index) => {
    const statusPool = ["pending", "pending", "needs_review", "completed", "completed"];
    const status =
      index === 0
        ? "completed"
        : statusPool[Math.floor(Math.random() * statusPool.length)];
    const metrics = status !== "pending" ? buildQianchuanMetrics() : {};
    return {
      id: liveSheet.id,
      businessDate: date,
      roomName: liveSheet.roomName,
      hostName: liveSheet.hostName,
      accountName: liveSheet.accountName,
      operatorName: liveSheet.operatorName,
      productName: liveSheet.productName,
      startMinute: liveSheet.startMinute,
      endMinute: liveSheet.endMinute,
      status,
      liveDataSheetId: liveSheet.id,
      currentSnapshotId: status !== "pending" ? 20000 + index : null,
      rawMetrics: metrics,
      normalizedMetrics: metrics,
      calculatedMetrics: metrics,
      finalMetrics: metrics,
      manualOverrides: {},
      calculationWarnings: [],
      upstreamChanged: false,
    };
  });
}

export function getQianchuanDataSheets(date) {
  if (!qianchuanDataSheets.length || qianchuanDataSheets[0]?.businessDate !== date) {
    qianchuanDataSheets = buildQianchuanDataSheets(date);
  }
  return qianchuanDataSheets;
}

export function setQianchuanDataSheets(sheets) {
  qianchuanDataSheets = sheets;
}

export function findQianchuanDataSheet(id) {
  return qianchuanDataSheets.find((s) => String(s.id) === String(id));
}

export function updateQianchuanDataSheet(id, patch) {
  const index = qianchuanDataSheets.findIndex((s) => String(s.id) === String(id));
  if (index === -1) return null;
  qianchuanDataSheets[index] = { ...qianchuanDataSheets[index], ...patch };
  return qianchuanDataSheets[index];
}
