const assert = require("node:assert/strict");
const test = require("node:test");
const request = require("supertest");

const { createApp } = require("../src/app");
const { createStreamerComparisonRouter } = require("../src/routes/streamer-comparison");

function appWithService(service) {
  return createApp({
    config: { trustProxy: false },
    streamerComparisonRouter: createStreamerComparisonRouter({ service }),
  });
}

test("主播对比 overview 接收范围、模式、可选账号和 stable streamerId", async () => {
  const calls = [];
  const app = appWithService({
    async getOverview(params) {
      calls.push(params);
      return { roster: [], selectedProfiles: [], history: [] };
    },
  });

  const response = await request(app).get(
    "/api/streamer-comparison/overview?source=live&mode=self&startDate=2026-08-01&endDate=2026-08-03&roomId=2&accountName=%E5%B0%8F%E5%8F%B7&focusStreamerId=8&streamerIds=8"
  );

  assert.equal(response.status, 200);
  assert.deepEqual(calls, [{
    source: "live", startDate: "2026-08-01", endDate: "2026-08-03", roomId: "2",
    accountName: "小号", focusStreamerId: "8", streamerIds: "8", mode: "self",
    productId: undefined, accountId: undefined,
  }]);
});

test("主播对比服务未配置时明确返回 503", async () => {
  const response = await request(appWithService(null)).get(
    "/api/streamer-comparison/overview?source=live&startDate=2026-08-01&endDate=2026-08-03&roomId=2"
  );
  assert.equal(response.status, 503);
});

test("主播可用性接口只透传范围、来源和模式", async () => {
  const calls = [];
  const app = appWithService({
    async getAvailability(params) {
      calls.push(params);
      return { availabilityByStreamerId: {} };
    },
  });

  const response = await request(app).get(
    "/api/streamer-comparison/availability?source=qianchuan&mode=self&startDate=2026-08-01&endDate=2026-08-03&roomId=2"
  );

  assert.equal(response.status, 200);
  assert.deepEqual(calls, [{
    source: "qianchuan", startDate: "2026-08-01", endDate: "2026-08-03", roomId: "2",
    accountName: undefined, mode: "self",
    productId: undefined, accountId: undefined,
  }]);
});
