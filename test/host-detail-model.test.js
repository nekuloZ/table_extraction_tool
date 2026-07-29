const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const modelUrl = pathToFileURL(
  path.join(
    __dirname,
    "..",
    "frontend",
    "dashboard",
    "src",
    "comparison",
    "hostDetailModel.js"
  )
).href;

test("主播详情活动统计排除未开播并按日期去重", async () => {
  const { buildHostActivitySummary, formatDurationHours } = await import(modelUrl);

  const summary = buildHostActivitySummary([
    {
      status: "completed",
      businessDate: "2026-06-30",
      durationHours: 4,
    },
    {
      status: "needs_review",
      businessDate: "2026-06-30",
      durationHours: 1.5,
    },
    {
      status: "not_started",
      businessDate: "2026-07-01",
      durationHours: 4,
    },
  ]);

  assert.deepEqual(summary, {
    liveDayCount: 1,
    liveSessionCount: 2,
    durationHours: 5.5,
  });
  assert.equal(formatDurationHours(summary.durationHours), "5小时30分钟");
  assert.equal(formatDurationHours(0), "0小时");
});

test("主播详情有效汇总排除异常后重新计算派生指标", async () => {
  const { buildHostSummary } = await import(modelUrl);

  const summary = buildHostSummary([
    {
      isAnomaly: false,
      gmv: 1000,
      netRevenue: 800,
      qianchuanSpend: 200,
      refundAmount: 50,
      dealPeople: 5,
      dealItems: 6,
      cumulativeViewers: 500,
      exposureCount: 2000,
    },
    {
      isAnomaly: true,
      gmv: 9999,
      netRevenue: 9999,
      qianchuanSpend: 9999,
      refundAmount: 9999,
      dealPeople: 9999,
      dealItems: 9999,
      cumulativeViewers: 9999,
      exposureCount: 9999,
    },
  ]);

  assert.equal(summary.includedCount, 1);
  assert.equal(summary.excludedCount, 1);
  assert.equal(summary.gmv, 1000);
  assert.equal(summary.netRevenue, 800);
  assert.equal(summary.paymentRoi, 5);
  assert.equal(summary.netRevenueRoi, 4);
  assert.equal(summary.returnRate, 5);
  assert.equal(summary.exposureEntryRate, 25);
  assert.equal(summary.viewConversionRate, 1);
  assert.equal(summary.averageOrderValue, 200);
});

test("主播详情有效汇总不排除低消耗高 ROI 的正常记录", async () => {
  const { buildHostSummary, buildHostDetailRows } = await import(modelUrl);

  const [row] = buildHostDetailRows([
    {
      id: "low-spend-high-roi",
      businessDate: "2026-06-30",
      roomName: "吹风机直播间",
      hostName: "妮妮",
      accountName: "大号",
      startMinute: 780,
      endMinute: 900,
      status: "completed",
      metrics: {
        liveRevenue: { value: 3924 },
        netRevenue: { value: 3878 },
        qianchuanSpend: { value: 0.29 },
        paymentRoi: { value: 13531.03 },
        netRevenueRoi: { value: 13372.41 },
      },
    },
  ]);

  assert.equal(row.isAnomaly, false);
  assert.equal(row.anomalyReasonsText, "—");

  const summary = buildHostSummary([row]);
  assert.equal(summary.includedCount, 1);
  assert.equal(summary.excludedCount, 0);
  assert.equal(summary.gmv, 3924);
});

test("主播详情账号汇总按大小号排序并分别计算", async () => {
  const { buildHostAccountSummaries } = await import(modelUrl);

  const summaries = buildHostAccountSummaries([
    { accountName: "小号", isAnomaly: false, gmv: 200, dealPeople: 2 },
    { accountName: "大号", isAnomaly: false, gmv: 300, dealPeople: 3 },
    { accountName: "直播间3", isAnomaly: false, gmv: 100, dealPeople: 1 },
  ]);

  assert.deepEqual(
    summaries.map((item) => item.accountName),
    ["大号", "小号", "直播间3"]
  );
  assert.equal(summaries[0].gmv, 300);
  assert.equal(summaries[1].averageOrderValue, 100);
});

test("主播详情可按直播间和账号叠加筛选", async () => {
  const { filterHostDetailRows } = await import(modelUrl);
  const rows = [
    { roomName: "水泵直播间", accountName: "大号" },
    { roomName: "水泵直播间", accountName: "小号" },
    { roomName: "吹风机直播间", accountName: "小号" },
  ];

  assert.deepEqual(
    filterHostDetailRows(rows, { roomName: "水泵直播间" }),
    rows.slice(0, 2)
  );
  assert.deepEqual(
    filterHostDetailRows(rows, {
      roomName: "水泵直播间",
      accountName: "小号",
    }),
    [rows[1]]
  );
});

test("主播详情行适配使用直播支付金额口径并按最近开播排序", async () => {
  const { buildHostDetailRows, statusLabel } = await import(modelUrl);

  const rows = buildHostDetailRows([
    {
      id: "old",
      businessDate: "2026-06-29",
      roomName: "吹风机直播间",
      hostName: "曾广钰",
      accountName: "大号",
      startMinute: 960,
      endMinute: 1200,
      status: "completed",
      metrics: {
        liveRevenue: { value: 100 },
        qianchuanTotalPaidAmount: { value: 999 },
        netRevenue: { value: 90 },
        dealPeople: { value: 2 },
      },
    },
    {
      id: "new",
      businessDate: "2026-06-30",
      roomName: "吹风机直播间",
      hostName: "曾广钰",
      accountName: "大号",
      startMinute: 600,
      endMinute: 720,
      status: "completed",
      metrics: {
        liveRevenue: { value: 200 },
        qianchuanTotalPaidAmount: { value: 888 },
        netRevenue: { value: 180 },
        dealPeople: { value: 4 },
      },
    },
  ]);

  assert.equal(statusLabel("completed"), "已确认");
  assert.equal(rows[0].sheetId, "new");
  assert.equal(rows[0].gmv, 200);
  assert.equal(rows[0].timeRange, "10:00 - 12:00");
  assert.equal(rows[1].gmv, 100);
});

test("主播详情缺直播净成交不能用千川净成交补齐", async () => {
  const { buildHostDetailRows, buildHostSummary } = await import(modelUrl);

  const [row] = buildHostDetailRows([
    {
      id: "missing-live-net",
      businessDate: "2026-06-30",
      roomName: "吹风机直播间",
      hostName: "曾广钰",
      accountName: "大号",
      startMinute: 600,
      endMinute: 720,
      status: "completed",
      metrics: {
        liveRevenue: { value: 200 },
        qianchuanNetRevenue: { value: 180 },
        dealPeople: { value: 4 },
      },
    },
  ]);

  assert.equal(row.gmv, 200);
  assert.equal(row.netRevenue, null);
  assert.equal(row.qianchuanNetRevenue, 180);
  assert.equal(row.isAnomaly, true);
  assert.ok(row.anomalyReasons.includes("缺净成交金额"));

  const summary = buildHostSummary([row]);
  assert.equal(summary.includedCount, 0);
  assert.equal(summary.excludedCount, 1);
});
