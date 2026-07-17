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
  // 千川成功数据：消耗占支付金额 15%-30%，ROI 在 3-6 之间
  const exposure = Math.round(80000 + Math.random() * 250000);
  const viewers = Math.round(exposure * (0.04 + Math.random() * 0.08));
  const dealOrders = Math.round(viewers * (0.012 + Math.random() * 0.025));
  const qianchuanPaidAmount = Math.round(dealOrders * (120 + Math.random() * 300));
  const spend = Math.round(qianchuanPaidAmount * (0.15 + Math.random() * 0.15));
  const refundAmount = Math.round(qianchuanPaidAmount * (0.04 + Math.random() * 0.06));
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
    // 保留真实状态分布，但 completed/needs_review 都生成成功指标
    const statusPool = [
      "completed", "completed", "completed",
      "needs_review", "needs_review",
      "pending",
    ];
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

export function addQianchuanDataSheet(date, data) {
  const maxId = qianchuanDataSheets.reduce((max, s) => Math.max(max, Number(s.id) || 0), 0);
  const id = maxId + 1;
  const metrics = data.status !== "pending" ? buildQianchuanMetrics() : {};
  const sheet = {
    id,
    businessDate: date,
    roomName: data.roomName || ROOMS[0].name,
    hostName: data.hostName || pickHost(data.roomName || ROOMS[0].name),
    accountName: data.accountName || "大号",
    operatorName: data.operatorName || "陈豪",
    productName: data.productName || "",
    startMinute: Number(data.startMinute) || 480,
    endMinute: Number(data.endMinute) || 600,
    status: data.status || "pending",
    liveDataSheetId: data.liveDataSheetId || null,
    currentSnapshotId: metrics ? 20000 + id : null,
    rawMetrics: metrics,
    normalizedMetrics: metrics,
    calculatedMetrics: metrics,
    finalMetrics: metrics,
    manualOverrides: {},
    calculationWarnings: [],
    upstreamChanged: false,
  };
  qianchuanDataSheets.push(sheet);
  return sheet;
}

export function removeQianchuanDataSheet(id) {
  const index = qianchuanDataSheets.findIndex((s) => String(s.id) === String(id));
  if (index === -1) return null;
  const removed = qianchuanDataSheets.splice(index, 1)[0];
  return removed;
}
