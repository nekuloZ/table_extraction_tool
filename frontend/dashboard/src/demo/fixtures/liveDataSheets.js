import { ROOMS, ACCOUNTS, getActiveStreamers } from "./common";

const PRODUCT_NAMES = [
  "华强北顶配吹风机",
  "觅芬高速负离子家用电吹风",
  "护肤精华套装",
  "保湿面霜礼盒",
  "北欧风四件套",
  "收纳整理箱组合",
  "零食大礼包",
  "速食米线组合",
  "多功能厨房剪刀",
  "便携榨汁杯",
];

function pickHost(roomName, exclude = []) {
  const hosts = getActiveStreamers().filter(
    (s) =>
      !exclude.includes(s.name) &&
      (!s.roomNames.length || s.roomNames.includes(roomName))
  );
  return hosts.length ? hosts[Math.floor(Math.random() * hosts.length)].name : "林小夕";
}

function pickAccount(roomName) {
  const accounts = ACCOUNTS[roomName] || ["大号"];
  return accounts[Math.floor(Math.random() * accounts.length)];
}

function pickProduct(roomName) {
  const index = roomName.charCodeAt(0) % PRODUCT_NAMES.length;
  return PRODUCT_NAMES[index] + (Math.random() > 0.5 ? " · 样品" : "");
}

function randomMetric(max) {
  return Math.round(Math.random() * max);
}
function metricValues(values) {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, { value }])
  );
}


function buildMetrics() {
  const viewers = randomMetric(80000) + 8000;
  const exposure = Math.round(viewers * (2 + Math.random() * 3));
  const dealPeople = Math.round(viewers * (0.005 + Math.random() * 0.025));
  const dealItems = Math.round(dealPeople * (1.2 + Math.random() * 2.5));
  const liveRevenue = Math.round(dealItems * (80 + Math.random() * 400));
  const refundAmount = Math.round(liveRevenue * (0.05 + Math.random() * 0.15));
  const netRevenue = liveRevenue - refundAmount;
  const qianchuanSpend = Math.round(liveRevenue * (0.1 + Math.random() * 0.35));
  return metricValues({
    viewers,
    exposureCount: exposure,
    dealPeople,
    dealItems,
    liveRevenue,
    refundAmount,
    netRevenue,
    gpm: viewers ? Math.round((liveRevenue / viewers) * 1000) : 0,
    viewConversionRate: viewers ? (dealPeople / viewers) * 100 : 0,
    paymentRoi: qianchuanSpend > 0 ? liveRevenue / qianchuanSpend : 0,
    netRevenueRoi: qianchuanSpend > 0 ? netRevenue / qianchuanSpend : 0,
    qianchuanSpend,
    cumulativeViewers: viewers,
    exposureEntryRate: exposure ? viewers / exposure : 0,
    returnRate: liveRevenue ? refundAmount / liveRevenue : 0,
    gmvAverageOrderValue: dealPeople ? liveRevenue / dealPeople : 0,
  });
}

let liveDataSheets = [];

export function buildLiveDataSheets(date) {
  const sheets = [];
  let id = 1;
  ROOMS.forEach((room) => {
    const count = 4 + Math.floor(Math.random() * 3);
    let startHour = 6 + Math.floor(Math.random() * 3);
    let lastSheetId = null;
    for (let i = 0; i < count; i++) {
      const duration = 2 + Math.floor(Math.random() * 3);
      // 让大部分场次是已完成/待确认，少Pending
      const statusPool = [
        "completed", "completed", "completed",
        "needs_review", "needs_review",
        "pending", "waiting_predecessor",
      ];
      const status =
        room === ROOMS[0] && i === 0
          ? "needs_review"
          : statusPool[Math.floor(Math.random() * statusPool.length)];
      const usedHosts = sheets
        .filter((s) => s.roomName === room.name)
        .map((s) => s.hostName);
      const host = pickHost(room.name, usedHosts);
      const metrics = status !== "pending" && status !== "waiting_predecessor" ? buildMetrics() : {};
      sheets.push({
        id: id++,
        businessDate: date,
        roomName: room.name,
        hostName: host,
        accountName: pickAccount(room.name),
        operatorName: ["陈豪", "陈欣怡", "张磊", "刘洋"][i % 4],
        productName: pickProduct(room.name),
        startMinute: startHour * 60,
        endMinute: (startHour + duration) * 60,
        status,
        predecessorSheetId: lastSheetId,
        currentSnapshotId: status !== "pending" && status !== "waiting_predecessor" ? id + 10000 : null,
        rawMetrics: metrics,
        normalizedMetrics: metrics,
        calculatedMetrics: metrics,
        finalMetrics: metrics,
        manualOverrides: {},
        calculationWarnings: [],
        upstreamChanged: false,
      });
      if (status !== "pending") {
        lastSheetId = id - 1;
      }
      startHour += duration + Math.max(0, Math.floor(Math.random() * 2));
      if (startHour >= 24) break;
    }
  });
  return sheets;
}

export function getLiveDataSheets(date) {
  if (!liveDataSheets.length || liveDataSheets[0]?.businessDate !== date) {
    liveDataSheets = buildLiveDataSheets(date);
  }
  return liveDataSheets;
}

export function setLiveDataSheets(sheets) {
  liveDataSheets = sheets;
}

export function findLiveDataSheet(id) {
  return liveDataSheets.find((s) => String(s.id) === String(id));
}

export function updateLiveDataSheet(id, patch) {
  const index = liveDataSheets.findIndex((s) => String(s.id) === String(id));
  if (index === -1) return null;
  liveDataSheets[index] = { ...liveDataSheets[index], ...patch };
  return liveDataSheets[index];
}
