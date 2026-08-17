const assert = require("node:assert/strict");
const test = require("node:test");
const request = require("supertest");

const { createApp } = require("../src/app");
const {
  createSheetPendingMessagesRouter,
} = require("../src/routes/sheet-pending-messages");

test("待处理消息 API 只读返回全局摘要", async () => {
  const calls = [];
  const app = createApp({
    config: { trustProxy: false },
    sheetPendingMessagesRouter: createSheetPendingMessagesRouter({
      service: {
        async list(input) {
          calls.push(input);
          return { messages: [{ id: "sheet-input:live:1", href: "/live-data?date=2026-08-14&sheetId=1&candidateId=1" }], total: 1 };
        },
      },
    }),
  });

  const response = await request(app).get("/api/data-sheet-pending-messages?limit=20");

  assert.equal(response.status, 200);
  assert.equal(response.body.data.total, 1);
  assert.deepEqual(calls, [{ limit: "20" }]);
});
