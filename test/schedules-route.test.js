const assert = require("node:assert/strict");
const test = require("node:test");
const request = require("supertest");

const { createApp } = require("../src/app");
const {
  createSchedulesRouter,
} = require("../src/routes/schedules");
const { scheduleError } = require("../src/services/schedule-service");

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

test("排班 API 支持读取直播间，并维护名称、品和可用账号", async () => {
  const service = {
    async listRooms() {
      return [{
        slotIndex: 1,
        name: "直播间 1",
        larkChatId: "",
        productName: "吹风机",
        accountNames: ["大号", "小号", "小小号"],
        accountIds: [1, 2, 3],
      }];
    },
    async renameRoom(slot, patch) {
      return {
        slotIndex: Number(slot),
        name: patch.name || "直播间 2",
        productName: patch.productName || "",
        accountNames: patch.accountIds ? ["大号", "小号"] : [],
        accountIds: patch.accountIds || [],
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
    .send({ productName: "水泵" })
    .expect(200)
    .expect(({ body }) => {
      assert.equal(body.data.slotIndex, 2);
      assert.equal(body.data.productName, "水泵");
    });
  await request(app)
    .put("/api/schedules/rooms/2")
    .send({ accountIds: [1, 2] })
    .expect(200)
    .expect(({ body }) => {
      assert.deepEqual(body.data.accountIds, [1, 2]);
    });
});

test("排班 API 在动态槽位路由之前保存直播间展示顺序", async () => {
  const calls = [];
  const service = {
    async reorderRooms(input) {
      calls.push(input);
      return [
        { slotIndex: 3, displayOrder: 1, name: "吹风机2组" },
        { slotIndex: 1, displayOrder: 2, name: "吹风机1组" },
      ];
    },
  };
  const app = createApp({
    config: { trustProxy: false },
    scheduleRouter: createSchedulesRouter({ service }),
  });

  await request(app)
    .put("/api/schedules/rooms/order")
    .send({ slotIndexes: [3, 1] })
    .expect(200)
    .expect(({ body }) => {
      assert.deepEqual(body.data.map((room) => room.slotIndex), [3, 1]);
      assert.deepEqual(body.data.map((room) => room.displayOrder), [1, 2]);
    });

  assert.deepEqual(calls, [{ slotIndexes: [3, 1] }]);
});

test("排班 API 暴露账号管理和多直播间发送配置", async () => {
  const calls = [];
  const service = {
    async listLiveAccounts() {
      return [{ id: 1, displayName: "小小号", status: "candidate", roomIds: [1] }];
    },
    async createLiveAccount(input) {
      calls.push(["create-account", input]);
      return { id: 2, displayName: input.displayName, status: "confirmed" };
    },
    async confirmLiveAccount(id) {
      calls.push(["confirm-account", id]);
      return { id: Number(id), displayName: "小小号", status: "confirmed" };
    },
    async renameLiveAccount(id, input) {
      calls.push(["rename-account", id, input]);
      return { id: Number(id), displayName: input.displayName, status: "confirmed" };
    },
    async mergeLiveAccount(id, input) {
      calls.push(["merge-account", id, input]);
      return { id: Number(id), displayName: "小小号", status: "candidate" };
    },
    async listSendConfigs() {
      return [{ id: 3, name: "日常排班群", chatIdMasked: "oc_****1234", roomIds: [1, 2] }];
    },
    async createSendConfig(input) {
      calls.push(["create-config", input]);
      return { id: 4, ...input, chatIdMasked: "oc_****5678" };
    },
    async updateSendConfig(id, input) {
      calls.push(["update-config", id, input]);
      return { id: Number(id), ...input, chatIdMasked: "oc_****5678" };
    },
  };
  const app = createApp({
    config: { trustProxy: false },
    scheduleRouter: createSchedulesRouter({ service }),
  });

  await request(app).get("/api/schedules/accounts").expect(200);
  await request(app)
    .post("/api/schedules/accounts")
    .send({ displayName: "大号" })
    .expect(201);
  await request(app).post("/api/schedules/accounts/1/confirm").send({}).expect(200);
  await request(app)
    .patch("/api/schedules/accounts/1")
    .send({ displayName: "水泵大号" })
    .expect(200);
  await request(app)
    .post("/api/schedules/accounts/1/merge")
    .send({ targetAccountId: 2 })
    .expect(200);
  await request(app).get("/api/schedules/send-configs").expect(200);
  await request(app)
    .post("/api/schedules/send-configs")
    .send({ name: "日常排班群", chatId: "oc_example", roomIds: [1, 2] })
    .expect(201);
  await request(app)
    .put("/api/schedules/send-configs/4")
    .send({ roomIds: [2] })
    .expect(200);

  assert.deepEqual(calls, [
    ["create-account", { displayName: "大号" }],
    ["confirm-account", "1"],
    ["rename-account", "1", { displayName: "水泵大号" }],
    ["merge-account", "1", { targetAccountId: 2 }],
    ["create-config", { name: "日常排班群", chatId: "oc_example", roomIds: [1, 2] }],
    ["update-config", "4", { roomIds: [2] }],
  ]);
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
      return {operation:{replayed:false},streamer:{ id: 2, ...input, isActive: true }};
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
      productIds: [901],
      stage: "part_time",
      startDate: "2026-06-25",
      requestId: "11111111-1111-4111-8111-111111111111",
      notes: "周末兼职",
    })
    .expect(201);
  await request(app)
    .put("/api/schedules/streamers/1")
    .send({
      name: "曾广钰",
      expectedRevision: 1,
      productIds: [901],
      notes: "仅改备注",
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
      productIds: [901],
      stage: "part_time",
      startDate: "2026-06-25",
      requestId: "11111111-1111-4111-8111-111111111111",
      notes: "周末兼职",
    },
  ]);
  assert.deepEqual(calls[1], [
    "update-streamer",
    "1",
    {
      name: "曾广钰",
      expectedRevision: 1,
      productIds: [901],
      notes: "仅改备注",
    },
  ]);
});

test("排班 API 支持按周和直播间读取", async () => {
  const calls = [];
  const service = {
    async listWeek(startDate, roomReference) {
      calls.push([startDate, roomReference]);
      return [{ id: 1, roomName: roomReference.roomName }];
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

  assert.deepEqual(calls[0], [
    "2026-06-22",
    { roomId: undefined, roomName: "直播间 1" },
  ]);
});

test("排班 API 暴露 readiness，并以独立命令归档和恢复主播", async () => {
  const calls = [];
  const service = {
    async listReadiness(input) {
      calls.push(["readiness", input]);
      return { roomId: 1, from: "2026-08-20", to: "2026-08-21", isReady: false, issues: [] };
    },
    async archiveStreamer(id, input) {
      calls.push(["archive", id, input]);
      return {operation:{replayed:false}, streamer: { id: Number(id), isActive: false }, affectedEntries: [] };
    },
    async previewArchiveStreamer(id, input) {
      calls.push(["archive-preview", id, {...input}]);
      return {
        streamer: { id: Number(id), isActive: true },
        affectedEntries: [{ id: 8, scheduleDate: "2026-08-20", roomId: 1 }],
      };
    },
    async restoreStreamer(id, input) {
      calls.push(["restore", id, input]);
      return {operation:{replayed:false}, streamer: { id: Number(id), isActive: true } };
    },
  };
  const app = createApp({
    config: { trustProxy: false },
    scheduleRouter: createSchedulesRouter({ service }),
  });

  await request(app)
    .get("/api/schedules/readiness?roomId=1&date=2026-08-20")
    .expect(200)
    .expect(({ body }) => assert.equal(body.data.isReady, false));
  await request(app)
    .get("/api/schedules/streamers/7/archive-preview?cooperationId=10&endDate=2026-08-20")
    .expect(200)
    .expect(({ body }) => assert.equal(body.data.affectedEntries.length, 1));
  await request(app)
    .post("/api/schedules/streamers/7/archive")
    .send({ expectedRevision: 4, cooperationId:10,endDate:"2026-08-20",endType:"cooperation_ended",reason:"结束合作",requestId:"11111111-1111-4111-8111-111111111111" })
    .expect(200)
    .expect(({ body }) => assert.equal(body.data.streamer.isActive, false));
  await request(app)
    .post("/api/schedules/streamers/7/restore")
    .send({ expectedRevision: 5, action:"undo_archive",targetOperationId:"11111111-1111-4111-8111-111111111111",requestId:"22222222-2222-4222-8222-222222222222",reason:"误归档" })
    .expect(200)
    .expect(({ body }) => assert.equal(body.data.streamer.isActive, true));

  assert.deepEqual(calls, [
    ["readiness", { roomId: "1", date: "2026-08-20", from: undefined, to: undefined }],
    ["archive-preview", "7", {cooperationId:"10",endDate:"2026-08-20"}],
    ["archive", "7", { expectedRevision: 4, cooperationId:10,endDate:"2026-08-20",endType:"cooperation_ended",reason:"结束合作",requestId:"11111111-1111-4111-8111-111111111111" }],
    ["restore", "7", { expectedRevision: 5, action:"undo_archive",targetOperationId:"11111111-1111-4111-8111-111111111111",requestId:"22222222-2222-4222-8222-222222222222",reason:"误归档" }],
  ]);
});

test("主播身份歧义清单和目录 revision 通过稳定 API 契约暴露", async () => {
  const calls = [];
  const service = {
    async listStreamerIdentityIssues() {
      return [{
        id: 3,
        scheduleEntryId: 9,
        hostNameSnapshot: "Alice（试播）",
        candidateStreamerIds: [],
        reason: "legacy_qualified_name",
        status: "pending",
      }];
    },
    async removeStreamer(id, input) {
      calls.push([id, input]);
      return { id: Number(id) };
    },
  };
  const app = createApp({
    config: { trustProxy: false },
    scheduleRouter: createSchedulesRouter({ service }),
  });

  await request(app)
    .get("/api/schedules/streamers/identity-issues")
    .expect(200)
    .expect(({ body }) => {
      assert.equal(body.data[0].reason, "legacy_qualified_name");
      assert.equal(body.data[0].hostNameSnapshot, "Alice（试播）");
    });
  await request(app)
    .delete("/api/schedules/streamers/9")
    .send({ expectedRevision: 4 })
    .expect(200);

  assert.deepEqual(calls, [["9", { expectedRevision: 4 }]]);
});

test("排班 API 提供投影状态查询，并以 generation 重试历史事实阻断", async () => {
  const calls = [];
  const service = {
    async listProjectionStatus(input) {
      calls.push(["list", input]);
      return [{
        businessDate: "2026-08-12",
        projectionType: "live",
        code: "PROJECTION_RETRYING",
      }];
    },
    async retryProjection(input) {
      calls.push(["retry", input]);
      return {
        businessDate: input.date,
        projectionType: input.projectionType,
        code: "PROJECTION_PENDING",
      };
    },
  };
  const app = createApp({
    config: { trustProxy: false },
    scheduleRouter: createSchedulesRouter({ service }),
  });

  await request(app)
    .get("/api/schedules/projections?date=2026-08-12")
    .expect(200)
    .expect(({ body }) => assert.equal(body.data[0].code, "PROJECTION_RETRYING"));
  await request(app)
    .post("/api/schedules/projections/2026-08-12/qianchuan/retry")
    .send({ generation: 7 })
    .expect(200)
    .expect(({ body }) => assert.equal(body.data.code, "PROJECTION_PENDING"));
  await request(app)
    .post("/api/schedules/projections/2026-08-12/data_sheets/preserve-facts-and-reproject")
    .expect(404);

  assert.deepEqual(calls, [
    ["list", { start: undefined, end: undefined, date: "2026-08-12" }],
    ["retry", { date: "2026-08-12", projectionType: "qianchuan", generation: 7 }],
  ]);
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
    async listRange(startDate, endDate, roomReference) {
      calls.push([startDate, endDate, roomReference]);
      return [{ id: 2, roomName: roomReference.roomName }];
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

  assert.deepEqual(calls[0], [
    "2026-06-29",
    "2026-08-10",
    { roomId: undefined, roomName: "直播间 1" },
  ]);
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

test("排班 API 支持将已开播场次按请假取消", async () => {
  const calls = [];
  const service = {
    async cancel(id, input) {
      calls.push([id, input]);
      return {
        entry: { id: Number(id), cancellationReason: "请假取消" },
        reason: "请假取消",
        liveSheetIds: [31],
      };
    },
  };
  const app = createApp({
    config: { trustProxy: false },
    scheduleRouter: createSchedulesRouter({ service }),
  });

  await request(app)
    .post("/api/schedules/88/cancel")
    .send({ revision: 4 })
    .expect(200)
    .expect(({ body }) => {
      assert.equal(body.data.reason, "请假取消");
      assert.deepEqual(body.data.liveSheetIds, [31]);
    });

  assert.deepEqual(calls, [["88", { revision: 4 }]]);
});
