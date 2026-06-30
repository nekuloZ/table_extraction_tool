const assert = require("node:assert/strict");
const test = require("node:test");
const request = require("supertest");

const { createApp } = require("../src/app");
const { createLiveComparisonRouter } = require("../src/routes/live-comparison");

test("数据对比 API 支持按主播查询全部直播场次", async () => {
  const calls = [];
  const router = createLiveComparisonRouter({
    liveDataSheetService: {
      async listByHostName(hostName) {
        calls.push(hostName);
        return {
          hostName,
          sheets: [{ id: 8, hostName, businessDate: "2026-06-24" }],
        };
      },
    },
  });
  const app = createApp({
    config: { trustProxy: false },
    liveComparisonRouter: router,
  });

  const response = await request(app).get(
    "/api/live-comparison/hosts/%E5%88%98%E6%B4%8B/sessions"
  );

  assert.equal(response.status, 200);
  assert.deepEqual(calls, ["刘洋"]);
  assert.equal(response.body.data.hostName, "刘洋");
  assert.equal(response.body.data.sheets[0].id, 8);
});
