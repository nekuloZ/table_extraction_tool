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
    roomId: "2",
  }]);
});

test("主播详情 API 只按 streamerId 查询，不接收主播姓名", async () => {
  const calls = [];
  const app = appWithChains({
    async getStreamerSessions(streamerId, params) {
      calls.push({ streamerId, params });
      return { streamerId: Number(streamerId), accounts: [] };
    },
  });

  const response = await request(app).get(
    "/api/live-comparison/streamers/42/sessions?source=qianchuan&startDate=2026-08-01&endDate=2026-08-03&roomId=2"
  );

  assert.equal(response.status, 200);
  assert.deepEqual(calls, [{
    streamerId: "42",
    params: {
      source: "qianchuan",
      startDate: "2026-08-01",
      endDate: "2026-08-03",
      roomId: "2",
    },
  }]);
});

test("旧分享、解释和按姓名查询端点已删除", async () => {
  const app = appWithChains({
    async getChains() { return { accounts: [] }; },
    async getStreamerSessions() { return { accounts: [] }; },
  });

  await request(app).post("/api/live-comparison/share").send({}).expect(404);
  await request(app).post("/api/live-comparison/interpret").send({}).expect(404);
  await request(app).get("/api/live-comparison/hosts/%E5%88%98%E6%B4%8B/sessions").expect(404);
});
