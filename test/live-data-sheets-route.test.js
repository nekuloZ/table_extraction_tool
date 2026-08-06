const assert = require("node:assert/strict");
const test = require("node:test");
const request = require("supertest");

const { createApp } = require("../src/app");
const {
  createLiveDataSheetsRouter,
} = require("../src/routes/live-data-sheets");

function createRouter(service = {}) {
  return createLiveDataSheetsRouter({
    service,
    config: { maxUploadBytes: 8 * 1024 * 1024, uploadRateLimit: 30 },
  });
}

test("数据单 API 按日期列出并支持上传截图", async () => {
  const calls = [];
  const router = createRouter({
    async listDay(date) {
      calls.push(["list", date]);
      return { businessDate: date, sheets: [], issues: [] };
    },
    async upload(id, input) {
      calls.push(["upload", id, input]);
      return { id: Number(id), status: "needs_review" };
    },
  });
  const app = createApp({
    config: { trustProxy: 1 },
    liveDataSheetRouter: router,
  });

  const listResponse = await request(app).get(
    "/api/live-data-sheets?date=2026-06-22"
  );
  const uploadResponse = await request(app)
    .post("/api/live-data-sheets/8/upload")
    .set("X-Forwarded-For", "203.0.113.20")
    .attach("image", Buffer.from("fake-png"), {
      filename: "dashboard.png",
      contentType: "image/png",
    });

  assert.equal(listResponse.status, 200);
  assert.equal(uploadResponse.status, 201);
  assert.equal(calls[1][0], "upload");
  assert.equal(calls[1][1], "8");
  assert.equal(calls[1][2].sourceIp, "203.0.113.20");
});

test("数据单 API 支持确认、标记未开播和重置清零", async () => {
  const calls = [];
  const router = createRouter({
    async confirm(id, input) {
      calls.push(["confirm", id, input]);
      return { id: Number(id), status: "completed" };
    },
    async markNotStarted(id, input) {
      calls.push(["not-started", id, input]);
      return { id: Number(id), status: "not_started" };
    },
    async reset(id) {
      calls.push(["reset", id]);
      return { id: Number(id), status: "pending" };
    },
  });
  const app = createApp({
    config: { trustProxy: false },
    liveDataSheetRouter: router,
  });

  const confirmResponse = await request(app)
    .post("/api/live-data-sheets/8/confirm")
    .send({ manualOverrides: { liveRevenue: 1200 } });
  const notStartedResponse = await request(app)
    .post("/api/live-data-sheets/9/not-started")
    .send({ reason: "临时停播" });
  const resetResponse = await request(app)
    .post("/api/live-data-sheets/10/reset")
    .send({});

  assert.equal(confirmResponse.status, 200);
  assert.equal(notStartedResponse.status, 200);
  assert.equal(resetResponse.status, 200);
  assert.equal(calls[0][0], "confirm");
  assert.equal(calls[1][0], "not-started");
  assert.deepEqual(calls[2], ["reset", "10"]);
});

test("数据单 API 将浏览器容器上下文传给指标导入", async () => {
  const calls = [];
  const app = createApp({
    config: { trustProxy: false },
    liveDataSheetRouter: createRouter({
      async importMetrics(id, input) {
        calls.push([id, input]);
        return { id: Number(id), status: "needs_review" };
      },
    }),
  });
  const captureContext = {
    installationId: "install-big",
    containerId: "container-big",
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
  };

  await request(app)
    .post("/api/live-data-sheets/8/import")
    .send({ metrics: {}, productName: "水泵", captureContext })
    .expect(201);

  assert.deepEqual(calls[0], [
    "8",
    { metrics: {}, productName: "水泵", captureContext },
  ]);
});
test("罗盘结构化导入走服务端场次防重入口", async () => {
  const calls = [];
  const app = createApp({
    config: { trustProxy: false },
    liveDataSheetRouter: createRouter({
      async importDashboardMetrics(id, input) {
        calls.push([id, input]);
        return { sheet: { id: Number(id), status: "needs_review" }, idempotent: false };
      },
    }),
  });

  await request(app)
    .post("/api/live-data-sheets/8/import")
    .send({
      source: "compass_dashboard",
      submissionKey: "41|room-1|2026-06-22T10:00:00.000Z",
      forceOverwrite: true,
      metrics: {},
    })
    .expect(201);

  assert.deepEqual(calls[0], [
    "8",
    {
      metrics: {},
      productName: undefined,
      captureContext: undefined,
      submissionKey: "41|room-1|2026-06-22T10:00:00.000Z",
      forceOverwrite: true,
    },
  ]);
});

test("数据单 API 支持新增实际续播段和导出实际数据", async () => {
  const calls = [];
  const app = createApp({
    config: { trustProxy: false },
    liveDataSheetRouter: createRouter({
      async createActualSegment(id, input) {
        calls.push(["segment", id, input]);
        return { id: 9, segmentNo: 2 };
      },
      async deleteActualSegment(id) {
        calls.push(["delete-segment", id]);
        return { id: Number(id), segmentNo: 2, deleted: true };
      },
      async exportActual(input) {
        calls.push(["export", input]);
        return { filename: "直播实际数据单.xlsx", buffer: Buffer.from("xlsx") };
      },
    }),
  });

  const segmentResponse = await request(app)
    .post("/api/live-data-sheets/8/actual-segments")
    .send({ startMinute: 760, endMinute: 900 });
  const exportResponse = await request(app)
    .get("/api/live-data-sheets/export?month=2026-06");
  const deleteResponse = await request(app)
    .delete("/api/live-data-sheets/9/actual-segment");

  assert.equal(segmentResponse.status, 201);
  assert.equal(segmentResponse.body.data.segmentNo, 2);
  assert.equal(exportResponse.status, 200);
  assert.equal(deleteResponse.status, 200);
  assert.equal(deleteResponse.body.data.deleted, true);
  assert.match(exportResponse.headers["content-disposition"], /attachment/);
  assert.deepEqual(calls[0], ["segment", "8", { startMinute: 760, endMinute: 900 }]);
  assert.equal(calls[1][0], "export");
  assert.equal(calls[1][1].month, "2026-06");
  assert.deepEqual(calls[2], ["delete-segment", "9"]);
});
