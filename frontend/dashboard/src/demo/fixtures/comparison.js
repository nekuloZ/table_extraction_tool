import { ROOMS, getActiveStreamers } from "./common";

function metrics(values) {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, { value }])
  );
}

function buildSheet(id, hostName, roomName, overrides = {}) {
  const startMinute = 540 + Math.floor(Math.random() * 360);
  const endMinute = startMinute + 120 + Math.floor(Math.random() * 180);
  // 模拟成功直播场次：中高 GMV、健康 ROI、低退款
  const viewers = Math.round(20000 + Math.random() * 50000);
  const exposureCount = Math.round(viewers * (2.5 + Math.random() * 1.5));
  const dealPeople = Math.round(viewers * (0.015 + Math.random() * 0.02));
  const dealItems = Math.round(dealPeople * (1.4 + Math.random() * 1.8));
  const liveRevenue = Math.round(dealItems * (150 + Math.random() * 250));
  const refundAmount = Math.round(liveRevenue * (0.04 + Math.random() * 0.05));
  const netRevenue = liveRevenue - refundAmount;
  const qianchuanSpend = Math.round(liveRevenue * (0.15 + Math.random() * 0.12));
  return {
    id,
    businessDate: overrides.businessDate || new Date().toISOString().slice(0, 10),
    roomName: roomName || "护肤直播间",
    hostName,
    accountName: "大号",
    startMinute,
    endMinute,
    status: "completed",
    predecessorSheetId: null,
    metrics: metrics({
      liveRevenue,
      qianchuanSpend,
      dealPeople,
      dealItems,
      viewers,
      exposureCount,
      refundAmount,
      netRevenue,
      onlineViewers: Math.round(50 + Math.random() * 150),
      paymentRoi: qianchuanSpend > 0 ? Number((liveRevenue / qianchuanSpend).toFixed(2)) : 0,
      gmvAverageOrderValue: dealPeople > 0 ? Math.round(liveRevenue / dealPeople) : 0,
      gpm: viewers > 0 ? Math.round((liveRevenue / viewers) * 1000) : 0,
    }),
    ...overrides,
  };
}

function buildGroup(id, label, sheets, overrides = {}) {
  const totalDurationMinutes = sheets.reduce(
    (sum, s) => sum + (s.endMinute - s.startMinute),
    0
  );
  const liveRevenue = sheets.reduce((sum, s) => sum + (s.metrics.liveRevenue?.value || 0), 0);
  const qianchuanSpend = sheets.reduce((sum, s) => sum + (s.metrics.qianchuanSpend?.value || 0), 0);
  const dealPeople = sheets.reduce((sum, s) => sum + (s.metrics.dealPeople?.value || 0), 0);
  const dealItems = sheets.reduce((sum, s) => sum + (s.metrics.dealItems?.value || 0), 0);
  const viewers = sheets.reduce((sum, s) => sum + (s.metrics.viewers?.value || 0), 0);
  const exposureCount = sheets.reduce((sum, s) => sum + (s.metrics.exposureCount?.value || 0), 0);
  return {
    id: `group-${id}`,
    key: `group-${id}`,
    label,
    rank: id,
    type: "host",
    roomName: sheets[0]?.roomName || "",
    hostName: sheets[0]?.hostName || label,
    accountName: sheets[0]?.accountName || "",
    timeRange: `${String(Math.floor(sheets[0]?.startMinute / 60)).padStart(2, "0")}:00 - ${String(Math.floor(sheets[0]?.endMinute / 60)).padStart(2, "0")}:00`,
    startMinute: sheets[0]?.startMinute || 0,
    endMinute: sheets[sheets.length - 1]?.endMinute || 0,
    totalDurationMinutes,
    sheetCount: sheets.length,
    sheets,
    flags: [],
    metrics: metrics({
      liveRevenue,
      qianchuanSpend,
      dealPeople,
      dealItems,
      viewers,
      exposureCount,
      refundAmount: Math.round(liveRevenue * 0.08),
      netRevenue: Math.round(liveRevenue * 0.92),
      onlineViewers: sheets[sheets.length - 1]?.metrics.onlineViewers?.value || 0,
      paymentRoi: qianchuanSpend > 0 ? Number((liveRevenue / qianchuanSpend).toFixed(2)) : 0,
      gpm: viewers > 0 ? Math.round((liveRevenue / viewers) * 1000) : 0,
      gmvAverageOrderValue: dealPeople > 0 ? Math.round(liveRevenue / dealPeople) : 0,
    }),
    ...overrides,
  };
}

function buildSummary(groups) {
  if (!groups.length) return null;
  const liveRevenue = groups.reduce((sum, g) => sum + (g.metrics.liveRevenue?.value || 0), 0);
  const qianchuanSpend = groups.reduce((sum, g) => sum + (g.metrics.qianchuanSpend?.value || 0), 0);
  const dealPeople = groups.reduce((sum, g) => sum + (g.metrics.dealPeople?.value || 0), 0);
  return {
    liveRevenue,
    qianchuanSpend,
    dealPeople,
    paymentRoi: qianchuanSpend > 0 ? Number((liveRevenue / qianchuanSpend).toFixed(2)) : 0,
  };
}

export function buildComparisonData(template, params) {
  const hosts = getActiveStreamers().map((s) => s.name);
  const date = params.date || new Date().toISOString().slice(0, 10);
  let groups = [];
  let summary = null;

  if (template === "daily" || template === "realtime") {
    groups = hosts.slice(0, 5).map((host, idx) => {
      const room = ROOMS[idx % ROOMS.length].name;
      const sheets = [buildSheet(idx + 1, host, room, { businessDate: date })];
      return buildGroup(idx + 1, host, sheets);
    });
    summary = buildSummary(groups);
  } else if (template === "hostRace") {
    groups = hosts.slice(0, 5).map((host, idx) => {
      const room = ROOMS[idx % ROOMS.length].name;
      const sheets = Array.from({ length: 3 }, (_, i) =>
        buildSheet(idx * 10 + i + 1, host, room, {
          businessDate: new Date(Date.now() - i * 86400000).toISOString().slice(0, 10),
        })
      );
      return buildGroup(idx + 1, host, sheets);
    });
  } else if (template === "accountRace") {
    groups = ["大号", "小号"].map((account, idx) => {
      const sheets = hosts.slice(0, 3).map((host, i) =>
        buildSheet(idx * 10 + i + 1, host, ROOMS[i % ROOMS.length].name, {
          accountName: account,
          businessDate: date,
        })
      );
      return buildGroup(idx + 1, account, sheets, { type: "account" });
    });
  } else if (template === "weekOverWeek") {
    groups = [
      buildGroup(1, "本周", [buildSheet(1, "汇总", ROOMS[0].name, { businessDate: date })]),
      buildGroup(
        2,
        "上周",
        [buildSheet(2, "汇总", ROOMS[0].name, { businessDate: new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10) })],
        { rank: 1 }
      ),
    ];
  } else if (template === "qianchuanOperator") {
    groups = hosts.slice(0, 4).map((host, idx) => {
      const room = ROOMS[idx % ROOMS.length].name;
      const spend = Math.round(2000 + Math.random() * 10000);
      const gmv = Math.round(spend * (1.5 + Math.random() * 3));
      const netRevenue = Math.round(gmv * 0.85);
      const viewers = Math.round(3000 + Math.random() * 20000);
      const sheets = [buildSheet(idx + 1, host, room, { businessDate: date })];
      return buildGroup(idx + 1, host, sheets, {
        metrics: metrics({
          qianchuanSpend: spend,
          qianchuanGmv: gmv,
          qianchuanNetRevenue: netRevenue,
          qianchuanPaymentRoi: Number((gmv / spend).toFixed(2)),
          qianchuanNetRevenueRoi: Number((netRevenue / spend).toFixed(2)),
          qianchuanViewers: viewers,
          qianchuanGpm: viewers > 0 ? Math.round((gmv / viewers) * 1000) : 0,
          qianchuanTotalDealOrders: Math.round(20 + Math.random() * 200),
          qianchuanOnlineViewers: Math.round(5 + Math.random() * 40),
        }),
      });
    });
    summary = {
      qianchuanGmv: groups.reduce((sum, g) => sum + (g.metrics.qianchuanGmv?.value || 0), 0),
      qianchuanSpend: groups.reduce((sum, g) => sum + (g.metrics.qianchuanSpend?.value || 0), 0),
      qianchuanPaymentRoi: Number(
        (
          groups.reduce((sum, g) => sum + (g.metrics.qianchuanPaymentRoi?.value || 0), 0) /
          Math.max(groups.length, 1)
        ).toFixed(2)
      ),
    };
  }

  return {
    metadata: {
      template,
      dataSource: template === "qianchuanOperator" ? "qianchuan_data_sheets" : "live_data_sheets",
      params,
      totalSheets: groups.reduce((sum, g) => sum + g.sheetCount, 0),
      excludedSheets: {},
    },
    groups,
    summary,
    insights: {
      facts: [],
      questions: ["GMV 最高的分组做对了什么？", "哪些指标的波动需要关注？"],
    },
    metricsSchema: {
      liveRevenue: { label: "直播间成交金额", unit: "currency", formula: "成交订单金额合计" },
      qianchuanSpend: { label: "千川消耗", unit: "currency", formula: "千川推广消耗合计" },
      paymentRoi: { label: "支付 ROI", unit: "multiple", formula: "直播间成交金额 / 千川消耗" },
      gpm: { label: "GPM", unit: "currency", formula: "成交金额 / 观看人次 * 1000" },
    },
    dailyTrends: [
      {
        date,
        gmv: groups.reduce((sum, g) => sum + (g.metrics.liveRevenue?.value || g.metrics.qianchuanGmv?.value || 0), 0),
        spend: groups.reduce((sum, g) => sum + (g.metrics.qianchuanSpend?.value || 0), 0),
      },
    ],
    rawSheets: groups.flatMap((g) => g.sheets),
  };
}

export function buildHostSessions(hostName, range = {}) {
  const start = range.startDate || new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
  const end = range.endDate || new Date().toISOString().slice(0, 10);
  const days = 7;
  const sessions = [];
  for (let i = 0; i < days; i++) {
    const date = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    if (date < start || date > end) continue;
    sessions.push({
      id: 100 + i,
      businessDate: date,
      roomName: ROOMS[i % ROOMS.length].name,
      hostName,
      accountName: "大号",
      startMinute: 600,
      endMinute: 780,
      status: "completed",
      metrics: {
        liveRevenue: { value: Math.round(3000 + Math.random() * 10000) },
        qianchuanSpend: { value: Math.round(1000 + Math.random() * 5000) },
        dealPeople: { value: Math.round(30 + Math.random() * 200) },
        viewers: { value: Math.round(3000 + Math.random() * 20000) },
      },
    });
  }
  return { sessions };
}
