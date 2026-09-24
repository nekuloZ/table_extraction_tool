const assert = require("node:assert/strict");
const test = require("node:test");
const request = require("supertest");

const { createApp } = require("../src/app");
const {
  createBrowserSessionContainersRouter,
} = require("../src/routes/browser-session-containers");

test("浏览器会话 API 支持运营授权设备并为连接续租", async () => {
  const calls = [];
  const app = createApp({
    config: { trustProxy: false },
    browserSessionContainerRouter: createBrowserSessionContainersRouter({
      service: {
        async authorizeDevice(input) {
          calls.push(["authorize", input]);
          return { id: input.deviceId, status: "authorized" };
        },
        async acquireConnectionLease(input) {
          calls.push(["lease", input]);
          return { status: "renew", expiresAt: "2026-07-11T03:02:00.000Z" };
        },
        async releaseConnectionLease(input) {
          calls.push(["release", input]);
          return { status: "released" };
        },
      },
    }),
  });
  const context = {
    installationId: "installation-a",
    containerId: "container-a",
    deviceCredential: "local-secret",
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
  };

  await request(app)
    .post("/api/browser-sessions/devices/installation-a/authorize")
    .expect(200)
    .expect(({ body }) => assert.equal(body.data.status, "authorized"));
  await request(app)
    .post("/api/browser-sessions/connections/lease")
    .send(context)
    .expect(200)
    .expect(({ body }) => assert.equal(body.data.status, "renew"));
  await request(app)
    .post("/api/browser-sessions/connections/lease/release")
    .send(context)
    .expect(200)
    .expect(({ body }) => assert.equal(body.data.status, "released"));

  assert.deepEqual(calls[0], ["authorize", { deviceId: "installation-a" }]);
  assert.deepEqual(calls[1], ["lease", context]);
  assert.deepEqual(calls[2], ["release", context]);
});
