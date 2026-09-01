const assert = require("node:assert/strict");
const test = require("node:test");
const request = require("supertest");

const { createApp } = require("../src/app");
const {
  createScheduleSharesRouter,
} = require("../src/routes/schedule-shares");
const { scheduleError } = require("../src/services/schedule-core");

test("外发 API 使用独立记录接口，并保留 requestId、generation 和 revision 契约", async () => {
  const calls = [];
  const service = {
    async create(input) {
      calls.push(["create", input]);
      return { id: 41, status: "pending", deliveries: [] };
    },
    async list(input) {
      calls.push(["list", input]);
      return { records: [], nextCursor: null };
    },
    async readiness(input) {
      calls.push(["readiness", input]);
      return { isReady: true, rooms: [] };
    },
    async get(recordId) {
      calls.push(["get", recordId]);
      return { id: Number(recordId), status: "sent" };
    },
    async retry(recordId, input) {
      calls.push(["retry", recordId, input]);
      return { id: Number(recordId), status: "pending" };
    },
    async revoke(recordId, input) {
      calls.push(["revoke", recordId, input]);
      return { id: Number(recordId), status: "pending" };
    },
  };
  const app = createApp({
    config: { trustProxy: false },
    scheduleShareRouter: createScheduleSharesRouter({ service }),
  });

  await request(app)
    .post("/api/schedule-shares")
    .send({
      requestId: "share-41",
      date: "2026-08-12",
      roomId: 2,
      expectedGeneration: 12,
      expectedRoomRevision: 7,
    })
    .expect(201)
    .expect(({ body }) => assert.equal(body.data.id, 41));
  await request(app)
    .get("/api/schedule-shares?roomId=2&from=2026-08-01&to=2026-08-13")
    .expect(200);
  await request(app)
    .get("/api/schedule-shares/readiness?sendConfigId=7&date=2026-08-12")
    .expect(200)
    .expect(({ body }) => assert.equal(body.data.isReady, true));
  await request(app).get("/api/schedule-shares/41").expect(200);
  await request(app)
    .post("/api/schedule-shares/41/retry")
    .send({ requestId: "retry-41" })
    .expect(200);
  await request(app)
    .post("/api/schedule-shares/41/revoke")
    .send({ requestId: "revoke-41" })
    .expect(200);

  assert.deepEqual(calls[0], ["create", {
    requestId: "share-41",
    date: "2026-08-12",
    roomId: 2,
    expectedGeneration: 12,
    expectedRoomRevision: 7,
  }]);
  assert.deepEqual({ ...calls[1][1] }, {
    roomId: "2", from: "2026-08-01", to: "2026-08-13",
  });
  assert.equal(calls[2][0], "readiness");
  assert.deepEqual({ ...calls[2][1] }, { sendConfigId: "7", date: "2026-08-12" });
  assert.deepEqual(calls.slice(3), [
    ["get", "41"],
    ["retry", "41", { requestId: "retry-41" }],
    ["revoke", "41", { requestId: "revoke-41" }],
  ]);
});

test("外发 API 透传机器可判定错误，旧排班直发接口不再存在", async () => {
  const app = createApp({
    config: { trustProxy: false },
    scheduleShareRouter: createScheduleSharesRouter({
      service: {
        async create() {
          throw scheduleError("未配置飞书发送服务", 503, "LARK_NOT_CONFIGURED");
        },
      },
    }),
  });

  await request(app)
    .post("/api/schedule-shares")
    .send({})
    .expect(503)
    .expect(({ body }) => assert.equal(body.code, "LARK_NOT_CONFIGURED"));
  await request(app).post("/api/schedules/share-day").send({}).expect(404);
  await request(app).post("/api/schedules/share-day/revoke").send({}).expect(404);
});
