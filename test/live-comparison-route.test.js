const assert = require("node:assert/strict");
const test = require("node:test");
const request = require("supertest");

const { createApp } = require("../src/app");
const { createLiveComparisonRouter } = require("../src/routes/live-comparison");

function appWithChains(chainsService) {
  return createApp({
    config: { trustProxy: false },
    liveComparisonRouter: createLiveComparisonRouter({ chainsService }),
  });
}

test("数据对比 chains API 接收来源、日期与稳定 roomId", async () => {
  const calls = [];
  const app = appWithChains({
    async getChains(params) {
      calls.push(params);
      return { source: params.source, accounts: [] };
    },
  });

  const response = await request(app).get(
    "/api/live-comparison/chains?source=live&startDate=2026-08-01&endDate=2026-08-03&roomId=2"
  );

  assert.equal(response.status, 200);
  assert.deepEqual(calls, [{
    source: "live",
    startDate: "2026-08-01",
    endDate: "2026-08-03",
    baselineStartDate: undefined,
    baselineEndDate: undefined,
    roomId: "2",
    accountName: undefined,
    productId: undefined,
    accountId: undefined,
  }]);
});

test("数据对比 chains API 转发完整的当前与基准日期范围", async () => {
  const calls = [];
  const app = appWithChains({
    async getChains(params) {
      calls.push(params);
      return { source: params.source, accounts: [] };
    },
  });

  await request(app).get(
    "/api/live-comparison/chains?source=qianchuan&startDate=2026-08-16&endDate=2026-08-22&baselineStartDate=2026-08-09&baselineEndDate=2026-08-15&roomId=2"
  ).expect(200);

  assert.deepEqual(calls, [{
    source: "qianchuan",
    startDate: "2026-08-16",
    endDate: "2026-08-22",
    baselineStartDate: "2026-08-09",
    baselineEndDate: "2026-08-15",
    roomId: "2",
    accountName: undefined,
    productId: undefined,
    accountId: undefined,
  }]);
});

test("旧分享、解释、姓名和单主播对比端点已删除", async () => {
  const app = appWithChains({
    async getChains() { return { accounts: [] }; },
  });

  await request(app).post("/api/live-comparison/share").send({}).expect(404);
  await request(app).post("/api/live-comparison/interpret").send({}).expect(404);
  await request(app).get("/api/live-comparison/hosts/%E5%88%98%E6%B4%8B/sessions").expect(404);
  await request(app).get("/api/live-comparison/streamers/42/sessions").expect(404);
});
