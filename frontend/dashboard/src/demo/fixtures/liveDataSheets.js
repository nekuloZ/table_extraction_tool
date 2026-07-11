import { ROOMS, getActiveStreamers } from "./common";

function pickHost(roomName) {
  const hosts = getActiveStreamers().filter(
    (s) => !s.roomNames.length || s.roomNames.includes(roomName)
  );
  return hosts.length ? hosts[Math.floor(Math.random() * hosts.length)].name : "林小夕";
}

function randomMetric(max) {
  return Math.round(Math.random() * max);
}

function buildMetrics() {
  const viewers = randomMetric(50000) + 5000;
  const exposure = Math.round(viewers * (2 + Math.random() * 3));
  const dealPeople = Math.round(viewers * (0.005 + Math.random() * 0.02));
  const dealItems = Math.round(dealPeople * (1.2 + Math.random() * 2));
  const liveRevenue = Math.round(dealItems * (80 + Math.random() * 300));
  const refundAmount = Math.round(liveRevenue * (0.05 + Math.random() * 0.15));
  const netRevenue = liveRevenue - refundAmount;
  return {
    viewers,
    exposureCount: exposure,
    dealPeople,
    dealItems,
    liveRevenue,
    refundAmount,
    netRevenue,
    gpm: viewers ? Math.round((liveRevenue / viewers) * 1000) : 0,
    viewConversionRate: viewers ? (dealPeople / viewers) * 100 : 0,
    paymentRoi: 0,
    netRevenueRoi: 0,
  };
}

let liveDataSheets = [];

export function buildLiveDataSheets(date) {
  const sheets = [];
  let id = 1;
  ROOMS.forEach((room) => {
    const count = 1 + Math.floor(Math.random() * 2);
    let startHour = 8 + Math.floor(Math.random() * 6);
    for (let i = 0; i < count; i++) {
      const duration = 2 + Math.floor(Math.random() * 3);
      const statusPool = ["pending", "pending", "needs_review", "completed", "completed", "waiting_predecessor"];
      const status = statusPool[Math.floor(Math.random() * statusPool.length)];
      const host = pickHost(room.name);
      const metrics = status !== "pending" ? buildMetrics() : {};
      sheets.push({
        id: id++,
        businessDate: date,
        roomName: room.name,
        hostName: host,
        accountName: "大号",
        operatorName: "陈豪",
        productName: "样品商品",
        startMinute: startHour * 60,
        endMinute: (startHour + duration) * 60,
        status,
        predecessorSheetId: null,
        currentSnapshotId: status !== "pending" ? id + 10000 : null,
        rawMetrics: metrics,
        normalizedMetrics: metrics,
        calculatedMetrics: metrics,
        finalMetrics: metrics,
        manualOverrides: {},
        calculationWarnings: [],
        upstreamChanged: false,
      });
      startHour += duration + 1;
      if (startHour > 22) break;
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
