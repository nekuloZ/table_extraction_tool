const assert = require("node:assert/strict");
const test = require("node:test");
const request = require("supertest");

const { createApp } = require("../src/app");
const {
  createQianchuanDataSheetsRouter,
} = require("../src/routes/qianchuan-data-sheets");

function createRouter(service = {}, structuredImportService = null) {
  return createQianchuanDataSheetsRouter({
    service,
    structuredImportService,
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


test("structured dashboard import routes by schedule entry and keeps idempotent status", async () => {
  const calls = [];
  const router = createRouter({}, {
    async importSchedule(id, input) {
      calls.push([id, input]);
      return { idempotent: true, sheet: { id: 12, status: "needs_review" } };
    },
  });
  const app = createApp({ config: { trustProxy: false }, qianchuanDataSheetRouter: router });
  const response = await request(app)
    .post("/api/qianchuan-data-sheets/schedule/9/structured-import")
    .send({ fingerprint: "f-1", metrics: {} });

  assert.equal(response.status, 200);
  assert.equal(calls[0][0], "9");
  assert.equal(response.body.data.sheet.id, 12);
});

test("structured dashboard import routes by exact data sheet for actual continuation", async () => {
  const calls = [];
  const router = createRouter({}, {
    async importSheet(id, input) {
      calls.push([id, input]);
      return { idempotent: false, sheet: { id: Number(id), status: "needs_review" } };
    },
  });
  const app = createApp({ config: { trustProxy: false }, qianchuanDataSheetRouter: router });
  const response = await request(app)
    .post("/api/qianchuan-data-sheets/82/structured-import")
    .send({ fingerprint: "segment-2", metrics: {} });

  assert.equal(response.status, 201);
  assert.equal(calls[0][0], "82");
  assert.equal(response.body.data.sheet.id, 82);
});


test("千川数据单 API 返回结构化采集证据", async () => {
  const router = createRouter({}, {
    async listSheetEvidence(sheetId) {
      assert.equal(sheetId, "12");
      return [{ id: 4, status: "imported", metricsCount: 36 }];
    },
  });
  const app = createApp({ config: { trustProxy: false }, qianchuanDataSheetRouter: router });
  const response = await request(app).get("/api/qianchuan-data-sheets/12/dashboard-captures");

  assert.equal(response.status, 200);
  assert.equal(response.body.data[0].metricsCount, 36);
});
