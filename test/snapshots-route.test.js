const assert = require("node:assert/strict");
const test = require("node:test");
const request = require("supertest");

const { createApp } = require("../src/app");
const { createSnapshotsRouter } = require("../src/routes/snapshots");

test("上传 API 接收图片并记录代理后的来源 IP", async () => {
  let received;
  const service = {
    async uploadSnapshot(input) {
      received = input;
      return { snapshot: { id: 1 }, comparison: {} };
    },
  };
  const router = createSnapshotsRouter({
    service,
    config: { maxUploadBytes: 8 * 1024 * 1024, uploadRateLimit: 30 },
  });
  const app = createApp({
    config: { trustProxy: 1 },
    snapshotRouter: router,
  });

  const response = await request(app)
    .post("/api/snapshots")
    .set("X-Forwarded-For", "203.0.113.20")
    .attach("image", Buffer.from("fake-png"), {
      filename: "dashboard.png",
      contentType: "image/png",
    });

  assert.equal(response.status, 201);
  assert.equal(received.sourceIp, "203.0.113.20");
  assert.equal(received.file.originalname, "dashboard.png");
});

test("上传 API 拒绝非图片文件", async () => {
  const router = createSnapshotsRouter({
    service: {},
    config: { maxUploadBytes: 8 * 1024 * 1024, uploadRateLimit: 30 },
  });
  const app = createApp({
    config: { trustProxy: false },
    snapshotRouter: router,
  });

  const response = await request(app)
    .post("/api/snapshots")
    .attach("image", Buffer.from("text"), {
      filename: "notes.txt",
      contentType: "text/plain",
    });

  assert.equal(response.status, 400);
  assert.match(response.body.error, /PNG 或 JPEG/);
});
