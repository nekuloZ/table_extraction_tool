const assert = require("node:assert/strict");
const test = require("node:test");
const request = require("supertest");

const { createApp } = require("../src/app");
const {
  createSchedulesRouter,
} = require("../src/routes/schedules");

test("排班 API 支持粘贴预览和手工新增", async () => {
  const calls = [];
  const service = {
    async previewText(text) {
      calls.push(["preview", text]);
      return { groups: [], errors: [], warnings: [] };
    },
    async create(entry) {
      calls.push(["create", entry]);
      return { id: 1, ...entry };
    },
  };
  const app = createApp({
    config: { trustProxy: false },
    scheduleRouter: createSchedulesRouter({ service }),
  });

  await request(app)
    .post("/api/schedules/preview-text")
    .send({ text: "2026/6/22" })
    .expect(200);
  const response = await request(app)
    .post("/api/schedules")
    .send({
      scheduleDate: "2026-06-22",
      roomName: "华强北1号直播间",
      startMinute: 840,
      endMinute: 960,
    })
    .expect(201);

  assert.equal(response.body.data.id, 1);
  assert.equal(calls[0][0], "preview");
  assert.equal(calls[1][0], "create");
});

test("排班 API 支持读取五个直播间和行内改名", async () => {
  const service = {
    async listRooms() {
      return [{ slotIndex: 1, name: "直播间 1" }];
    },
    async renameRoom(slot, name) {
      return { slotIndex: Number(slot), name };
    },
  };
  const app = createApp({
    config: { trustProxy: false },
    scheduleRouter: createSchedulesRouter({ service }),
  });

  await request(app)
    .get("/api/schedules/rooms")
    .expect(200)
    .expect(({ body }) => {
      assert.equal(body.data[0].name, "直播间 1");
    });
  await request(app)
    .put("/api/schedules/rooms/2")
    .send({ name: "华强北2号直播间" })
    .expect(200)
    .expect(({ body }) => {
      assert.equal(body.data.slotIndex, 2);
      assert.equal(body.data.name, "华强北2号直播间");
    });
});
