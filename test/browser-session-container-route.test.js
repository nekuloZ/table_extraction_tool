const assert = require("node:assert/strict");
const test = require("node:test");
const request = require("supertest");

const { createApp } = require("../src/app");
const {
  createBrowserSessionContainersRouter,
} = require("../src/routes/browser-session-containers");

test("浏览器会话 API 支持登记实例和幂等认领连接", async () => {
  const calls = [];
  const service = {
    async registerInstallation(input) {
      calls.push(["register", input]);
      return { container: input.container, installation: input.installation };
    },
    async projectTerminalContainer(input) {
      calls.push(["terminal-project", input]);
      return { container: input.container };
    },
    async claimConnection(input) {
      calls.push(["claim", input]);
      return { ...input, status: "claimed" };
    },
  };
  const app = createApp({
    config: { trustProxy: false },
    browserSessionContainerRouter: createBrowserSessionContainersRouter({ service }),
  });
  const payload = {
    container: { id: "container-big", label: "罗盘大号", mode: "isolated" },
    installation: {
      id: "install-big",
      containerId: "container-big",
      extensionVersion: "0.1.22",
    },
  };

  await request(app).post("/api/browser-sessions/register").send(payload).expect(201);
  await request(app)
    .post("/api/browser-sessions/terminal-containers/project")
    .send({ deviceId: "workstation-a", container: { id: "terminal-a", label: "抖店", mode: "isolated" } })
    .expect(201);
  await request(app)
    .post("/api/browser-sessions/connections")
    .send({
      installationId: "install-big",
      containerId: "container-big",
      sourceType: "compass",
      roomName: "水泵直播间",
      accountName: "大号",
    })
    .expect(201)
    .expect(({ body }) => assert.equal(body.data.status, "claimed"));

  assert.equal(calls[0][0], "register");
  assert.equal(calls[1][0], "terminal-project");
  assert.equal(calls[2][0], "claim");
});

test("浏览器会话 API 透传连接归属冲突", async () => {
  const conflict = new Error("该数据连接已归属另一个浏览器容器");
  conflict.status = 409;
  conflict.expose = true;
  const app = createApp({
    config: { trustProxy: false },
    browserSessionContainerRouter: createBrowserSessionContainersRouter({
      service: {
        async claimConnection() {
          throw conflict;
        },
      },
    }),
  });

  await request(app)
    .post("/api/browser-sessions/connections")
    .send({})
    .expect(409)
    .expect(({ body }) => assert.match(body.error, /已归属/));
});

test("浏览器会话 API 提供账号目标灰度状态与受保护开关", async () => {
  const calls = [];
  const app = createApp({
    config: { trustProxy: false },
    browserSessionContainerRouter: createBrowserSessionContainersRouter({
      service: {
        async getAccountTargetRollout() {
          calls.push(["get"]);
          return { enabled: false, readiness: { ready: false } };
        },
        async setAccountTargetRolloutEnabled(input) {
          calls.push(["set", input]);
          return { enabled: input.enabled, readiness: { ready: true } };
        },
      },
    }),
  });

  await request(app)
    .get("/api/browser-sessions/account-target-rollout")
    .expect(200)
    .expect(({ body }) => assert.equal(body.data.enabled, false));
  await request(app)
    .post("/api/browser-sessions/account-target-rollout")
    .send({ enabled: true })
    .expect(200)
    .expect(({ body }) => assert.equal(body.data.enabled, true));

  assert.deepEqual(calls, [["get"], ["set", { enabled: true }]]);
});


test("浏览器会话 API 支持心跳并透传安装实例 ID", async () => {
  const calls = [];
  const app = createApp({
    config: { trustProxy: false },
    browserSessionContainerRouter: createBrowserSessionContainersRouter({
      service: {
        async heartbeat(input) {
          calls.push(["heartbeat", input]);
          return { installation: { id: input.installationId, containerId: "container-big" } };
        },
      },
    }),
  });

  await request(app)
    .post("/api/browser-sessions/heartbeat")
    .send({ installationId: "install-big" })
    .expect(200)
    .expect(({ body }) => assert.equal(body.data.installation.id, "install-big"));

  assert.deepEqual(calls[0], ["heartbeat", { installationId: "install-big" }]);
});

test("浏览器会话 API 支持读取连接、更新地址和身份迁移", async () => {
  const calls = [];
  const app = createApp({
    config: { trustProxy: false },
    browserSessionContainerRouter: createBrowserSessionContainersRouter({
      service: {
        async listConnections() {
          calls.push("list");
          return [{ sourceType: "compass", roomName: "水泵直播间", accountName: "大号" }];
        },
        async updateConnectionPage(input) {
          calls.push(["page", input]);
          return { ...input, pageUrl: input.pageUrl };
        },
        async previewConnectionIdentityMigrations(input) {
          calls.push(["preview", input]);
          return { items: [{ connectionId: 12, status: "ready" }] };
        },
        async applyConnectionIdentityMigration(input) {
          calls.push(["apply", input]);
          return { status: "target_rebind_required", requiresRebind: true };
        },
        async rebindConnectionIdentity(input) {
          calls.push(["rebind", input]);
          return { status: "rebound", connection: { connectionId: Number(input.connectionId) } };
        },
      },
    }),
  });
  const scope = {
    installationId: "install-big",
    containerId: "container-big",
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
  };

  await request(app).get("/api/browser-sessions/connections").expect(200).expect(({ body }) => {
    assert.equal(body.data[0].roomName, "水泵直播间");
  });
  await request(app)
    .post("/api/browser-sessions/connections/page")
    .send({ ...scope, pageUrl: "https://compass.jinritemai.com/screen/live/talent?live_room_id=1" })
    .expect(200);
  await request(app)
    .post("/api/browser-sessions/connection-identity-migrations/preview")
    .send({ sourceConnectionIds: [12] })
    .expect(200)
    .expect(({ body }) => assert.equal(body.data.items[0].status, "ready"));
  await request(app)
    .post("/api/browser-sessions/connection-identity-migrations/apply")
    .send({
      sourceConnectionId: 12,
      targetAccountId: 44,
      operationId: "3ea5b9de-6005-4f81-8987-d38a429f7640",
      previewRevision: "12:compass:0:active:container-big:device-big:2026-09-02T00:00:00.000Z",
    })
    .expect(200);
  await request(app)
    .post("/api/browser-sessions/connections/12/rebind")
    .send({ ...scope, confirmed: true })
    .expect(200)
    .expect(({ body }) => assert.equal(body.data.connection.connectionId, 12));
  await request(app)
    .post("/api/browser-sessions/connections/migrate")
    .send({ ...scope, targetContainerId: "container-small" })
    .expect(404);

  assert.equal(calls[0], "list");
  assert.equal(calls[1][0], "page");
  assert.equal(calls[2][0], "preview");
  assert.equal(calls[3][0], "apply");
  assert.equal(calls[4][0], "rebind");
});

test("浏览器会话 API 提供只读连接身份对账", async () => {
  const calls = [];
  const app = createApp({
    config: { trustProxy: false },
    browserSessionContainerRouter: createBrowserSessionContainersRouter({
      service: {
        async getConnectionIdentityAudit() {
          calls.push("audit");
          return {
            total: 4,
            assigned: 4,
            uniqueIds: 4,
            missing: 0,
            duplicates: 0,
            isReady: true,
          };
        },
      },
    }),
  });

  await request(app)
    .get("/api/browser-sessions/connections/identity-audit")
    .expect(200)
    .expect(({ body }) => assert.equal(body.data.isReady, true));
  assert.deepEqual(calls, ["audit"]);
});

test("浏览器插件通过设备范围接口读取自己的连接", async () => {
  const calls = [];
  const app = createApp({
    config: { trustProxy: false },
    browserSessionContainerRouter: createBrowserSessionContainersRouter({
      service: {
        async listConnectionsForDevice(input) {
          calls.push(input);
          return [{ sourceType: "qianchuan", roomName: "水泵直播间", accountName: "小号" }];
        },
      },
    }),
  });

  await request(app)
    .post("/api/browser-sessions/connections/owned")
    .send({ installationId: "install-colleague", deviceCredential: "secret-colleague" })
    .expect(200)
    .expect(({ body }) => assert.equal(body.data[0].accountName, "小号"));

  assert.deepEqual(calls, [
    { installationId: "install-colleague", deviceCredential: "secret-colleague" },
  ]);
});

test("运营接口支持删除设备登记和数据连接", async () => {
  const calls = [];
  const app = createApp({
    config: { trustProxy: false },
    browserSessionContainerRouter: createBrowserSessionContainersRouter({
      service: {
        async deleteDevice(input) {
          calls.push(["device", input]);
          return { id: input.deviceId };
        },
        async deleteConnection(input) {
          calls.push(["connection", input]);
          return input;
        },
      },
    }),
  });

  await request(app)
    .delete("/api/browser-sessions/devices/device-stale")
    .expect(200)
    .expect(({ body }) => assert.equal(body.data.id, "device-stale"));
  await request(app)
    .delete("/api/browser-sessions/connections")
    .query({
      sourceType: "qianchuan",
      roomName: "水泵直播间",
      accountName: "小号",
    })
    .expect(200)
    .expect(({ body }) => assert.equal(body.data.accountName, "小号"));

  assert.deepEqual(calls[0], ["device", { deviceId: "device-stale" }]);
  assert.equal(calls[1][0], "connection");
  assert.deepEqual({ ...calls[1][1] }, {
    sourceType: "qianchuan",
    roomName: "水泵直播间",
    accountName: "小号",
  });
});

test("浏览器会话 API 接收并查询上传尝试日志", async () => {
  const calls = [];
  const service = {
    async recordUploadAttempt(input) {
      calls.push(input);
      return { id: 1, ...input };
    },
    async listUploadAttempts(input) {
      return [{ id: 1, status: "failed", extensionVersion: "0.1.53", limit: input.limit }];
    },
  };
  const app = createApp({
    config: { trustProxy: false },
    browserSessionContainerRouter: createBrowserSessionContainersRouter({ service }),
  });

  await request(app)
    .post("/api/browser-sessions/upload-attempts")
    .send({
      installationId: "install-log",
      deviceCredential: "secret-log",
      status: "failed",
      failureNode: "upload_data_sheet",
      extensionVersion: "0.1.53",
    })
    .expect(201)
    .expect(({ body }) => assert.equal(body.data.failureNode, "upload_data_sheet"));
  await request(app)
    .get("/api/browser-sessions/upload-attempts?limit=20")
    .expect(200)
    .expect(({ body }) => assert.equal(body.data[0].extensionVersion, "0.1.53"));
  assert.equal(calls[0].extensionVersion, "0.1.53");
});
