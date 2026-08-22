import { ROOMS, ACCOUNTS, OPERATORS, getActiveStreamers } from "./common";

const PRODUCT_NAMES = [
  "早C晚A焕亮精华套装",
  "屏障修护面霜礼盒",
  "氨基酸温和洁面慕斯",
  "北欧简约全棉四件套",
  "免打孔厨房收纳组合",
  "智能感应垃圾桶",
  "网红零食大礼包",
  "柳州螺蛳粉全家福",
  "低卡鸡胸肉套餐",
  "便携露营炊具套装",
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
  // 模拟「成功直播间」的健康数据：高曝光、高转化、低退款、ROI 优秀
  const viewers = Math.round(25000 + Math.random() * 60000);
  const exposure = Math.round(viewers * (2.5 + Math.random() * 1.5));
  const dealPeople = Math.round(viewers * (0.018 + Math.random() * 0.022));
  const dealItems = Math.round(dealPeople * (1.5 + Math.random() * 2));
  const liveRevenue = Math.round(dealItems * (120 + Math.random() * 280));
  const refundAmount = Math.round(liveRevenue * (0.04 + Math.random() * 0.06));
  const netRevenue = liveRevenue - refundAmount;
  const qianchuanSpend = Math.round(liveRevenue * (0.15 + Math.random() * 0.15));
  return metricValues({
    onlineViewers: Math.round(1 + Math.random() * 1200),
    exposureCount: exposure,
    dealPeople,
    dealItems,
    liveRevenue,
    refundAmount,
    netRevenue,
    revenuePerThousandViews: viewers ? Math.round((liveRevenue / viewers) * 1000) : 0,
    viewConversionRate: viewers ? (dealPeople / viewers) * 100 : 0,
    paymentRoi: qianchuanSpend > 0 ? Number((liveRevenue / qianchuanSpend).toFixed(2)) : 0,
    netRevenueRoi: qianchuanSpend > 0 ? Number((netRevenue / qianchuanSpend).toFixed(2)) : 0,
    qianchuanSpend,
    cumulativeViewers: viewers,
    exposureEntryRate: exposure ? Number((viewers / exposure).toFixed(4)) : 0,
    returnRate: liveRevenue ? Number((refundAmount / liveRevenue).toFixed(4)) : 0,
    gmvAverageOrderValue: dealPeople ? Math.round(liveRevenue / dealPeople) : 0,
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

export function addLiveDataSheet(date, data) {
  const maxId = liveDataSheets.reduce((max, s) => Math.max(max, Number(s.id) || 0), 0);
  const id = maxId + 1;
  const metrics = data.status !== "pending" && data.status !== "waiting_predecessor" ? buildMetrics() : {};
  const sheet = {
    id,
    businessDate: date,
    roomName: data.roomName || ROOMS[0].name,
    hostName: data.hostName || pickHost(data.roomName || ROOMS[0].name),
    accountName: data.accountName || pickAccount(data.roomName || ROOMS[0].name),
    operatorName: data.operatorName || OPERATORS[0],
    productName: data.productName || pickProduct(data.roomName || ROOMS[0].name),
    startMinute: Number(data.startMinute) || 480,
    endMinute: Number(data.endMinute) || 600,
    status: data.status || "pending",
    predecessorSheetId: data.predecessorSheetId || null,
    currentSnapshotId: metrics ? id + 10000 : null,
    rawMetrics: metrics,
    normalizedMetrics: metrics,
    calculatedMetrics: metrics,
    finalMetrics: metrics,
    calculationWarnings: [],
    upstreamChanged: false,
  };
  liveDataSheets.push(sheet);
  return sheet;
}

export function removeLiveDataSheet(id) {
  const index = liveDataSheets.findIndex((s) => String(s.id) === String(id));
  if (index === -1) return null;
  const removed = liveDataSheets.splice(index, 1)[0];
  return removed;
}
