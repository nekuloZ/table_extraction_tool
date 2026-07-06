const assert = require("node:assert/strict");
const test = require("node:test");
const request = require("supertest");

const { createApp } = require("../src/app");
const {
  createQianchuanDataSheetsRouter,
} = require("../src/routes/qianchuan-data-sheets");

function createRouter(service = {}) {
  return createQianchuanDataSheetsRouter({
    service,
    config: { maxUploadBytes: 8 * 1024 * 1024, uploadRateLimit: 30 },
  });
}

test("千川数据单 API 支持确认和重置清零", async () => {
  const calls = [];
  const router = createRouter({
    async confirm(id, input) {
      calls.push(["confirm", id, input]);
      return { id: Number(id), status: "completed" };
    },
    async reset(id) {
      calls.push(["reset", id]);
      return { id: Number(id), status: "pending" };
    },
  });
  const app = createApp({
    config: { trustProxy: false },
    qianchuanDataSheetRouter: router,
  });

  const confirmResponse = await request(app)
    .post("/api/qianchuan-data-sheets/8/confirm")
    .send({ manualOverrides: { qianchuanSpend: 1200 } });
  const resetResponse = await request(app)
    .post("/api/qianchuan-data-sheets/8/reset")
    .send({});

  assert.equal(confirmResponse.status, 200);
  assert.equal(resetResponse.status, 200);
  assert.equal(calls[0][0], "confirm");
  assert.deepEqual(calls[1], ["reset", "8"]);
});
