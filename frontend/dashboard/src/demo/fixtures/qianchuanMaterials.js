import { ROOMS } from "./common";

function rand(max) {
  return Math.round(Math.random() * max);
}

function buildAsset(id, type, roomName, accountName) {
  const spend = rand(30000) + 1000;
  const revenue = Math.round(spend * (0.8 + Math.random() * 3));
  const orders = rand(500) + 10;
  const impressions = rand(200000) + 10000;
  const clicks = Math.round(impressions * (0.02 + Math.random() * 0.06));
  const statusPool = ["effective", "effective", "effective", "watch", "waste"];
  const today = new Date().toISOString().slice(0, 10);
  return {
    assetKey: `${type}-${id}`,
    assetType: type,
    roomName,
    accountName,
    status: statusPool[Math.floor(Math.random() * statusPool.length)],
    latest: {
      spend,
      revenue,
      orders,
      impressions,
      clicks,
      capturedAt: `${today}T${String(10 + (id % 12)).padStart(2, "0")}:00:00Z`,
    },
    history: Array.from({ length: 5 }, (_, i) => ({
      capturedAt: `${today}T${String(10 + i).padStart(2, "0")}:00:00Z`,
      spend: Math.round(spend / 5),
      revenue: Math.round(revenue / 5),
      orders: Math.round(orders / 5),
      impressions: Math.round(impressions / 5),
      clicks: Math.round(clicks / 5),
    })),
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
