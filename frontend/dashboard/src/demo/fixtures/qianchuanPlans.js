let plans = [
  {
    id: 1,
    planName: "护肤精华套装通投拉满",
    roomName: "护肤直播间",
    accountName: "大号",
    qianchuanAccountName: "护肤品牌官方号",
    adId: "1862258135453860",
    canonicalUrl:
      "https://qianchuan.jinritemai.com/uni-prom/detail?aavid=1861262035223552&adId=1862258135453860",
    createdAt: "2026-07-15T04:20:00.000Z",
    updatedAt: "2026-07-15T04:20:00.000Z",
  },
  {
    id: 2,
    planName: "家居收纳组合放量",
    roomName: "家居直播间",
    accountName: "大号",
    qianchuanAccountName: "家居生活旗舰店",
    adId: "1862258135453861",
    canonicalUrl:
      "https://qianchuan.jinritemai.com/uni-prom/detail?aavid=1861262035223553&adId=1862258135453861",
    createdAt: "2026-07-15T05:10:00.000Z",
    updatedAt: "2026-07-15T05:10:00.000Z",
  },
  {
    id: 3,
    planName: "美食专场精准引流",
    roomName: "美食直播间",
    accountName: "大号",
    qianchuanAccountName: "美食优选直播间",
    adId: "1862258135453862",
    canonicalUrl:
      "https://qianchuan.jinritemai.com/uni-prom/detail?aavid=1861262035223554&adId=1862258135453862",
    createdAt: "2026-07-15T06:00:00.000Z",
    updatedAt: "2026-07-15T06:00:00.000Z",
  },
];

export function getQianchuanPlans() {
  return [...plans];
}

function normalizeDemoPlanUrl(value) {
  const url = new URL(value);
  const aavid = url.searchParams.get("aavid") || "demo-account";
  const adId = url.searchParams.get("adId") || String(Date.now());
  return {
    adId,
    canonicalUrl: `https://qianchuan.jinritemai.com/uni-prom/detail?aavid=${encodeURIComponent(aavid)}&adId=${encodeURIComponent(adId)}`,
  };
}

export function addQianchuanPlan(input) {
  const { adId, canonicalUrl } = normalizeDemoPlanUrl(input.planUrl);
  const plan = {
    id: Math.max(0, ...plans.map((item) => item.id)) + 1,
    planName: input.planName,
    roomName: input.roomName,
    accountName: input.accountName,
    qianchuanAccountName: input.qianchuanAccountName || "",
    adId,
    canonicalUrl,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  plans = [plan, ...plans];
  return plan;
}

export function updateQianchuanPlan(id, input) {
  const index = plans.findIndex((item) => String(item.id) === String(id));
  if (index === -1) return null;
  const link = normalizeDemoPlanUrl(input.planUrl);
  const updated = {
    ...plans[index],
    planName: input.planName,
    roomName: input.roomName,
    accountName: input.accountName,
    qianchuanAccountName: input.qianchuanAccountName || "",
    ...link,
    updatedAt: new Date().toISOString(),
  };
  plans[index] = updated;
  return updated;
}

export function removeQianchuanPlan(id) {
  const index = plans.findIndex((item) => String(item.id) === String(id));
  if (index === -1) return null;
  return plans.splice(index, 1)[0];
}
