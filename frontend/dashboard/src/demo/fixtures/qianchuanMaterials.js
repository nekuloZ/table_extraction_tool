import { ROOMS } from "./common";

function rand(max) {
  return Math.round(Math.random() * max);
}

function buildMetrics(spend, revenue, orders, impressions, clicks) {
  const netRevenue = Math.round(revenue * (0.85 + Math.random() * 0.1));
  const refundRate = Number((0.05 + Math.random() * 0.12).toFixed(4));
  return {
    spend,
    revenue,
    orders,
    impressions,
    clicks,
    payRoi: spend > 0 ? Number((revenue / spend).toFixed(4)) : 0,
    netRevenue,
    netRoi: spend > 0 ? Number((netRevenue / spend).toFixed(4)) : 0,
    refundRate,
    clickRate: impressions > 0 ? Number((clicks / impressions).toFixed(4)) : 0,
    conversionRate: clicks > 0 ? Number((orders / clicks).toFixed(4)) : 0,
    averageOrderValue: orders > 0 ? Math.round(revenue / orders) : 0,
    costPerOrder: orders > 0 ? Number((spend / orders).toFixed(2)) : 0,
    costPerClick: clicks > 0 ? Number((spend / clicks).toFixed(2)) : 0,
    cpm: impressions > 0 ? Number((spend / impressions * 1000).toFixed(2)) : 0,
  };
}

const HOUR_WEIGHTS = [
  0.28, 0.22, 0.18, 0.16, 0.18, 0.25, // 00-05 (夜间保持基础投放)
  0.45, 0.62, 0.78, 0.85, 0.88, 0.9, // 06-11
  0.92, 0.94, 0.96, 1.0, 1.04, 1.08, // 12-17
  1.22, 1.35, 1.4, 1.32, 1.1, 0.72, // 18-23
];

const TYPE_MULTIPLIERS = {
  live_room: 0.7,
  video: 1.0,
  aigc: 1.25,
};

const TYPE_VOLATILITY = {
  live_room: 0.18,
  video: 0.4,
  aigc: 0.55,
};

function buildAssetHistory(baseSpend, baseRevenue, baseOrders, baseImpressions, baseClicks, type) {
  const typeMult = TYPE_MULTIPLIERS[type] || 1;
  const volatility = TYPE_VOLATILITY[type] || 0.3;
  const toDate = new Date();
  const fromDate = new Date(toDate.getTime() - 7 * 86400000);
  const points = [];

  for (let d = 0; d < 8; d++) {
    const day = new Date(fromDate.getTime() + d * 86400000);
    // 每日整体投放强度：模拟不同日期的活动/预算差异
    const dayIntensity = 0.7 + Math.random() * 0.6;
    const dayNoise = 0.9 + Math.random() * 0.2;

    for (let h = 0; h < 24; h++) {
      for (const minute of [0, 30]) {
        const hourWeight = HOUR_WEIGHTS[h];
        const pointNoise = 1 + (Math.random() - 0.5) * volatility * 2;
        const ratio = hourWeight * dayIntensity * dayNoise * typeMult * pointNoise;
        const spend = Math.max(10, Math.round(baseSpend * ratio * 0.025));

        const cvr = 0.008 + Math.random() * 0.035;
        const ctr = 0.015 + Math.random() * 0.055;
        const cpm = 12 + Math.random() * 38;
        const impressions = Math.max(50, Math.round((spend / cpm) * 1000));
        const clicks = Math.max(1, Math.round(impressions * ctr));
        const orders = Math.max(0, Math.round(clicks * cvr));
        const revenue = Math.round(spend * (0.7 + Math.random() * 2.8));

        const capturedAt = new Date(day);
        capturedAt.setHours(h, minute, 0, 0);

        points.push({
          capturedAt: capturedAt.toISOString(),
          ...buildMetrics(spend, revenue, orders, impressions, clicks),
        });
      }
    }
  }

  return points;
}

function buildAsset(id, type, roomName, accountName) {
  const spend = rand(30000) + 1000;
  const revenue = Math.round(spend * (0.8 + Math.random() * 3));
  const orders = rand(500) + 10;
  const impressions = rand(200000) + 10000;
  const clicks = Math.round(impressions * (0.02 + Math.random() * 0.06));
  const statusPool = ["effective", "effective", "effective", "watch", "waste"];
  const status = statusPool[Math.floor(Math.random() * statusPool.length)];
  const history = buildAssetHistory(spend, revenue, orders, impressions, clicks, type);
  const latestPoint = history[history.length - 1];
  return {
    assetKey: `${type}-${id}`,
    assetType: type,
    roomName,
    accountName,
    status,
    latest: {
      ...buildMetrics(spend, revenue, orders, impressions, clicks),
      capturedAt: latestPoint.capturedAt,
    },
    history,
  };
}

export function buildMaterialsAnalysis() {
  const assets = [];
  let id = 1;
  ROOMS.forEach((room) => {
    const accounts = ["大号", "小号"];
    accounts.forEach((account) => {
      assets.push(buildAsset(id++, "live_room", room.name, account));
      for (let i = 0; i < 6; i++) {
        assets.push(buildAsset(id++, "video", room.name, account));
      }
      for (let i = 0; i < 4; i++) {
        assets.push(buildAsset(id++, "aigc", room.name, account));
      }

    });
  });

  const liveRoomAssets = assets.filter((a) => a.assetType === "live_room");
  const videoAssets = assets.filter((a) => a.assetType === "video");
  const aigcAssets = assets.filter((a) => a.assetType === "aigc");

  const totalSpend = assets.reduce((sum, a) => sum + a.latest.spend, 0);
  const totalRevenue = assets.reduce((sum, a) => sum + a.latest.revenue, 0);

  return {
    scope: {
      fromDate: new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10),
      toDate: new Date().toISOString().slice(0, 10),
      tabType: "all",
    },
    summary: {
      totalAssets: assets.length,
      effectiveAssets: assets.filter((a) => a.status === "effective").length,
      wasteAssets: assets.filter((a) => a.status === "waste").length,
      watchAssets: assets.filter((a) => a.status === "watch").length,
      totalSpend,
      totalRevenue,
      totalOrders: assets.reduce((sum, a) => sum + a.latest.orders, 0),
      totalImpressions: assets.reduce((sum, a) => sum + a.latest.impressions, 0),
      totalClicks: assets.reduce((sum, a) => sum + a.latest.clicks, 0),
      payRoi: totalSpend > 0 ? totalRevenue / totalSpend : 0,
    },
    trendPoints: assets.flatMap((asset) =>
      asset.history.map((h) => ({
        ...h,
        assetType: asset.assetType,
        tabType: asset.assetType,
        roomName: asset.roomName,
        accountName: asset.accountName,
        totalItems: 1,
      }))
    ),
    assets,
    liveRoomAssets,
    videoAssets,
    aigcAssets,
  };
}

let cachedAnalysis = null;

export function getMaterialsAnalysis() {
  if (!cachedAnalysis) {
    cachedAnalysis = buildMaterialsAnalysis();
  }
  return cachedAnalysis;
}
