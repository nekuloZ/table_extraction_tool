let plans = [
  {
    id: 1,
    planName: "无线水泵日常投放",
    roomName: "水泵直播间",
    accountName: "小小号",
    qianchuanAccountName: "无线水泵工厂号",
    adId: "1862258135453860",
    canonicalUrl:
      "https://qianchuan.jinritemai.com/uni-prom/detail?adId=1862258135453860",
    createdAt: "2026-07-15T04:20:00.000Z",
    updatedAt: "2026-07-15T04:20:00.000Z",
  },
  {
    id: 2,
    planName: "吹风机直播间放量",
    roomName: "吹风机直播间",
    accountName: "小号",
    qianchuanAccountName: "吹风机直播账号",
    adId: "1862258135453861",
    canonicalUrl:
      "https://qianchuan.jinritemai.com/uni-prom/detail?adId=1862258135453861",
    createdAt: "2026-07-15T05:10:00.000Z",
    updatedAt: "2026-07-15T05:10:00.000Z",
  },
];

export function getQianchuanPlans() {
  return [...plans];
}

export function addQianchuanPlan(input) {
  const url = new URL(input.planUrl);
  const adId = url.searchParams.get("adId") || String(Date.now());
  const plan = {
    id: Math.max(0, ...plans.map((item) => item.id)) + 1,
    planName: input.planName,
    roomName: input.roomName,
    accountName: input.accountName,
    qianchuanAccountName: input.qianchuanAccountName || "",
    adId,
    canonicalUrl: `https://qianchuan.jinritemai.com/uni-prom/detail?adId=${encodeURIComponent(adId)}`,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  plans = [plan, ...plans];
  return plan;
}

export function removeQianchuanPlan(id) {
  const index = plans.findIndex((item) => String(item.id) === String(id));
  if (index === -1) return null;
  return plans.splice(index, 1)[0];
}
