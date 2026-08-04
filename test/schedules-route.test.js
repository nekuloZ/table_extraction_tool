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
      return [{
        slotIndex: 1,
        name: "直播间 1",
        larkChatId: "",
        accountNames: ["大号", "小号", "小小号"],
      }];
    },
    async renameRoom(slot, patch) {
      return {
        slotIndex: Number(slot),
        name: patch.name || "直播间 2",
        larkChatId: patch.larkChatId || "",
        accountNames: patch.accountNames || [],
      };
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
      assert.deepEqual(body.data[0].accountNames, ["大号", "小号", "小小号"]);
    });
  await request(app)
    .put("/api/schedules/rooms/2")
    .send({ name: "华强北2号直播间" })
    .expect(200)
    .expect(({ body }) => {
      assert.equal(body.data.slotIndex, 2);
      assert.equal(body.data.name, "华强北2号直播间");
    });
  await request(app)
    .put("/api/schedules/rooms/2")
    .send({ larkChatId: "oc_room_2" })
    .expect(200)
    .expect(({ body }) => {
      assert.equal(body.data.slotIndex, 2);
      assert.equal(body.data.larkChatId, "oc_room_2");
    });
  await request(app)
    .put("/api/schedules/rooms/2")
    .send({ accountNames: ["大号", "小号", "小小号"] })
    .expect(200)
    .expect(({ body }) => {
      assert.deepEqual(body.data.accountNames, ["大号", "小号", "小小号"]);
    });
});

test("排班 API 支持主播 CRUD 和整日复制", async () => {
  const calls = [];
  const service = {
    async listStreamers() {
      return [
        {
          id: 1,
          name: "曾广钰",
          roomNames: ["直播间 1"],
          cooperationStatus: "trialing",
          startedOn: "",
          trialStartedOn: "2026-06-20",
          notes: "",
          isActive: true,
        },
      ];
    },
    async listOperators() {
      return ["陈豪", "陈欣怡"];
    },
    async createStreamer(input) {
      calls.push(["create-streamer", input]);
      return { id: 2, ...input, isActive: true };
    },
    async updateStreamer(id, input) {
      calls.push(["update-streamer", id, input]);
      return { id: Number(id), ...input };
    },
    async removeStreamer(id) {
      calls.push(["remove-streamer", id]);
      return { id: Number(id) };
    },
    async copyDay(input) {
      calls.push(["copy-day", input]);
      return { count: 3, entries: [] };
    },
  };
  const app = createApp({
    config: { trustProxy: false },
    scheduleRouter: createSchedulesRouter({ service }),
  });

  await request(app).get("/api/schedules/streamers").expect(200);
  await request(app)
    .get("/api/schedules/operators")
    .expect(200)
    .expect(({ body }) => {
      assert.deepEqual(body.data, ["陈豪", "陈欣怡"]);
    });
  await request(app)
    .post("/api/schedules/streamers")
    .send({
      name: "卢家博",
      roomNames: ["直播间 1"],
      cooperationStatus: "part_time",
      startedOn: "2026-06-25",
      trialStartedOn: "2026-06-20",
      notes: "周末兼职",
    })
    .expect(201);
  await request(app)
    .put("/api/schedules/streamers/1")
    .send({
      name: "曾广钰",
      roomNames: ["直播间 1"],
      cooperationStatus: "trialing",
      isActive: false,
    })
    .expect(200);
  await request(app).delete("/api/schedules/streamers/2").expect(200);
  await request(app)
    .post("/api/schedules/copy-day")
    .send({ sourceDate: "2026-06-22", targetDate: "2026-06-23" })
    .expect(201)
    .expect(({ body }) => assert.equal(body.data.count, 3));

  assert.equal(calls.at(-1)[0], "copy-day");
  assert.deepEqual(calls[0], [
    "create-streamer",
    {
      name: "卢家博",
      roomNames: ["直播间 1"],
      cooperationStatus: "part_time",
      startedOn: "2026-06-25",
      trialStartedOn: "2026-06-20",
      notes: "周末兼职",
    },
  ]);
  assert.deepEqual(calls[1], [
    "update-streamer",
    "1",
    {
      name: "曾广钰",
      roomNames: ["直播间 1"],
      cooperationStatus: "trialing",
      isActive: false,
    },
  ]);
});

test("排班 API 支持按周和直播间读取", async () => {
  const calls = [];
  const service = {
    async listWeek(startDate, roomName) {
      calls.push([startDate, roomName]);
      return [{ id: 1, roomName }];
    },
  };
  const app = createApp({
    config: { trustProxy: false },
    scheduleRouter: createSchedulesRouter({ service }),
  });

  await request(app)
    .get("/api/schedules/week?start=2026-06-22&room=直播间%201")
    .expect(200)
    .expect(({ body }) => assert.equal(body.data[0].id, 1));

  assert.deepEqual(calls[0], ["2026-06-22", "直播间 1"]);
});

test("排班 API 支持按范围读取自动中控班次", async () => {
  const calls = [];
  const controlShiftService = {
    async listRange(startDate, endDate) {
      calls.push([startDate, endDate]);
      return [{ date: startDate, status: "scheduled" }];
    },
  };
  const app = createApp({
    config: { trustProxy: false },
    scheduleRouter: createSchedulesRouter({ service: {}, controlShiftService }),
  });

  await request(app)
    .get("/api/schedules/control-shifts?start=2026-08-04&end=2026-08-11")
    .expect(200)
    .expect(({ body }) => assert.equal(body.data[0].status, "scheduled"));

  assert.deepEqual(calls, [["2026-08-04", "2026-08-11"]]);
});

test("排班 API 支持人工调整和恢复当天中控班次", async () => {
  const calls = [];
  const controlShiftService = {
    async getLatest(date) {
      calls.push(["latest", date]);
      return { date, isManual: false, shift: { handoffMinute: 960 } };
    },
    async saveOverride(date, input) {
      calls.push(["save", date, input]);
      return { date, isManual: true, shift: input };
    },
    async resetOverride(date) {
      calls.push(["reset", date]);
      return { date, isManual: false, shift: { earlyOperator: "陈豪" } };
    },
  };
  const app = createApp({
    config: { trustProxy: false },
    scheduleRouter: createSchedulesRouter({ service: {}, controlShiftService }),
  });

  const payload = {
    startMinute: 420,
    handoffMinute: 930,
    endMinute: 1440,
    earlyOperator: "王早班",
    lateOperator: "李晚班",
  };
  await request(app)
    .get("/api/schedules/control-shifts/2026-08-04/latest")
    .expect(200)
    .expect(({ body }) => assert.equal(body.data.shift.handoffMinute, 960));
  await request(app)
    .put("/api/schedules/control-shifts/2026-08-04")
    .send(payload)
    .expect(200)
    .expect(({ body }) => assert.equal(body.data.isManual, true));
  await request(app)
    .delete("/api/schedules/control-shifts/2026-08-04")
    .expect(200)
    .expect(({ body }) => assert.equal(body.data.shift.earlyOperator, "陈豪"));

  assert.deepEqual(calls, [
    ["latest", "2026-08-04"],
    ["save", "2026-08-04", payload],
    ["reset", "2026-08-04"],
  ]);
});

test("排班 API 支持按范围和直播间读取月视图数据", async () => {
  const calls = [];
  const service = {
    async listRange(startDate, endDate, roomName) {
      calls.push([startDate, endDate, roomName]);
      return [{ id: 2, roomName }];
    },
  };
  const app = createApp({
    config: { trustProxy: false },
    scheduleRouter: createSchedulesRouter({ service }),
  });

  await request(app)
    .get("/api/schedules/range?start=2026-06-29&end=2026-08-10&room=直播间%201")
    .expect(200)
    .expect(({ body }) => assert.equal(body.data[0].id, 2));

  assert.deepEqual(calls[0], ["2026-06-29", "2026-08-10", "直播间 1"]);
});

test("排班 API 支持复制上一周", async () => {
  const service = {
    async copyWeek(input) {
      return { count: 8, ...input };
    },
  };
  const app = createApp({
    config: { trustProxy: false },
    scheduleRouter: createSchedulesRouter({ service }),
  });

  await request(app)
    .post("/api/schedules/copy-week")
    .send({
      sourceStart: "2026-06-15",
      targetStart: "2026-06-22",
    })
    .expect(201)
    .expect(({ body }) => assert.equal(body.data.count, 8));
});

test("排班 API 支持发送当天排班到飞书", async () => {
  const calls = [];
  const service = {
    async shareDay(input) {
      calls.push(input);
      return { date: input.date, count: 2, messageId: "om_test" };
    },
  };
  const app = createApp({
    config: { trustProxy: false },
    scheduleRouter: createSchedulesRouter({ service }),
  });

  await request(app)
    .post("/api/schedules/share-day")
    .send({
      date: "2026-06-29",
      roomName: "水泵直播间",
      target: { chatId: "oc_test" },
    })
    .expect(200)
    .expect(({ body }) => {
      assert.equal(body.data.date, "2026-06-29");
      assert.equal(body.data.messageId, "om_test");
    });

  assert.deepEqual(calls[0], {
    date: "2026-06-29",
    roomName: "水泵直播间",
    target: { chatId: "oc_test" },
  });
});

test("排班 API 支持撤回本次发送的飞书消息", async () => {
  const calls = [];
  const service = {
    async revokeSharedDay(input) {
      calls.push(input);
      return {
        requestedCount: 2,
        revokedCount: 1,
        failedCount: 1,
        deliveries: [
          { messageId: "om_ok", status: "revoked" },
          { messageId: "om_failed", status: "failed" },
        ],
      };
    },
  };
  const app = createApp({
    config: { trustProxy: false },
    scheduleRouter: createSchedulesRouter({ service }),
  });
  const payload = {
    deliveries: [
      { messageId: "om_ok", rooms: ["吹风机直播间"] },
      { messageId: "om_failed", rooms: ["水泵直播间"] },
    ],
  };

  await request(app)
    .post("/api/schedules/share-day/revoke")
    .send(payload)
    .expect(200)
    .expect(({ body }) => {
      assert.equal(body.data.revokedCount, 1);
      assert.equal(body.data.failedCount, 1);
    });

  assert.deepEqual(calls, [payload]);
});

test("排班 API 支持导出 Excel 文件", async () => {
  const calls = [];
  const service = {
    async exportExcel(input) {
      calls.push(input);
      return {
        filename: "直播排班表_2026-07_水泵直播间.xlsx",
        buffer: Buffer.from("xlsx-content"),
      };
    },
  };
  const app = createApp({
    config: { trustProxy: false },
    scheduleRouter: createSchedulesRouter({ service }),
  });

  await request(app)
    .get("/api/schedules/export?mode=month&month=2026-07&roomName=水泵直播间")
    .expect(200)
    .expect(
      "Content-Type",
      /application\/vnd.openxmlformats-officedocument.spreadsheetml.sheet/
    )
    .expect("Cache-Control", /no-store/)
    .expect(({ headers }) => {
      assert.match(headers["content-disposition"], /filename\*=UTF-8''/);
      assert.match(
        decodeURIComponent(
          headers["content-disposition"].match(/filename\*=UTF-8''([^;]+)/)[1]
        ),
        /直播排班表_2026-07_水泵直播间\.xlsx/
      );
    });

  assert.equal(calls[0].mode, "month");
  assert.equal(calls[0].month, "2026-07");
  assert.equal(calls[0].roomName, "水泵直播间");
});

test("排班 API 支持留痕修正与读取修订历史", async () => {
  const calls = [];
  const service = {
    async correct(id, input) {
      calls.push(["correct", id, input]);
      return { entry: { id: Number(id), revision: 2 }, correction: { id: 1 } };
    },
    async listCorrections(id) {
      calls.push(["list", id]);
      return [{ id: 1, scheduleEntryId: Number(id), reason: "账号录入错误" }];
    },
  };
  const app = createApp({
    config: { trustProxy: false },
    scheduleRouter: createSchedulesRouter({ service }),
  });

  await request(app)
    .patch("/api/schedules/88/correction")
    .send({ revision: 1, reason: "账号录入错误" })
    .expect(200)
    .expect(({ body }) => assert.equal(body.data.entry.revision, 2));
  await request(app)
    .get("/api/schedules/88/corrections")
    .expect(200)
    .expect(({ body }) => assert.equal(body.data[0].reason, "账号录入错误"));

  assert.deepEqual(calls, [
    ["correct", "88", { revision: 1, reason: "账号录入错误" }],
    ["list", "88"],
  ]);
});
