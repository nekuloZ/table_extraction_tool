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
  assert.equal(calls[1][0], "claim");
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
