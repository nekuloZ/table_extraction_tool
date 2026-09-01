const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createScheduleShareService,
  statusFromDeliverySummary,
} = require("../src/services/schedule-share-service");

function buildRecord(overrides = {}) {
  return {
    id: 41,
    scheduleDate: "2026-08-12",
    roomId: 2,
    roomNameSnapshot: "水泵直播间",
    roomRevision: 7,
    scopeGeneration: 12,
    scheduleSnapshot: {},
    payloadSnapshot: { card: { header: { title: { content: "private" } } } },
    createdAt: "2026-08-12T08:00:00.000Z",
    updatedAt: "2026-08-12T08:00:00.000Z",
    ...overrides,
  };
}

function buildDelivery(overrides = {}) {
  return {
    id: 83,
    recordId: 41,
    attemptNo: 1,
    targetKey: "private-target-key",
    targetSnapshot: { chatId: "oc_private", receiveIdType: "chat_id" },
    payloadSnapshot: { card: { header: { title: { content: "private" } } } },
    idempotencyKey: "a99578c0-fefe-4e0e-b006-49c4a4c5d0b1",
    dispatchDeadlineAt: "2026-08-12T09:00:00.000Z",
    sendStatus: "pending",
    messageId: null,
    attemptCount: 0,
    revokeStatus: "none",
    revokeAttemptCount: 0,
    createdAt: "2026-08-12T08:00:00.000Z",
    updatedAt: "2026-08-12T08:00:00.000Z",
    ...overrides,
  };
}

test("排班外发先冻结快照，只从直播间配置读取目标且不向客户端泄露目标", async () => {
  let captured = null;
  let persisted = null;
  const delivery = buildDelivery();
  const repository = {
    async createShareRecord(input) {
      captured = input;
      const snapshot = await input.buildSnapshot({
        room: { slot_index: 2, name: "水泵直播间" },
        generation: 12,
        targetSnapshot: delivery.targetSnapshot,
        entries: [
          {
            id: 9,
            schedule_date: new Date("2026-08-10T16:00:00.000Z"),
            room_id: 2,
            room_name: "水泵直播间",
            room_name_snapshot: "水泵旧名",
            start_minute: 1380,
            end_minute: 1500,
            host_names: ["主播 A"],
            account_name: "大号",
          },
        ],
        controlShiftSnapshot: null,
        controlShiftOverride: {
          start_minute: 480,
          handoff_minute: 960,
          end_minute: 1500,
          early_operator: "人工早班",
          late_operator: "人工晚班",
        },
      });
      persisted = buildRecord({
        scheduleSnapshot: snapshot.scheduleSnapshot,
        payloadSnapshot: snapshot.payloadSnapshot,
      });
      return { duplicate: false, record: persisted, deliveries: [delivery] };
    },
    async getShareRecord() {
      return { record: persisted, deliveries: [delivery] };
    },
  };
  const drains = [];
  const service = createScheduleShareService({
    repository,
    messenger: { isConfigured: true, async sendInteractiveMessage() {} },
    now: () => new Date("2026-08-12T08:00:00.000Z"),
    createUuid: () => "a99578c0-fefe-4e0e-b006-49c4a4c5d0b1",
    requestDeliveryDrain: async (input) => drains.push(input),
  });

  const result = await service.create({
    requestId: "share-20260812-2-1",
    date: "2026-08-12",
    roomId: 2,
    expectedGeneration: 12,
    expectedRoomRevision: 7,
  });

  assert.equal(captured.requestId, "share-20260812-2-1");
  assert.equal(captured.roomId, 2);
  assert.equal(captured.expectedGeneration, 12);
  assert.equal(captured.expectedRoomRevision, 7);
  assert.equal(drains[0].recordId, 41);
  assert.equal(result.scheduleSnapshot.entries[0].scheduleDate, "2026-08-11");
  assert.equal(result.scheduleSnapshot.controlShift.isManual, true);
  assert.equal(result.scheduleSnapshot.controlShift.shift.earlyOperator, "人工早班");
  assert.equal(result.deliveries[0].messageId, null);
  assert.equal("targetSnapshot" in result.deliveries[0], false);
  assert.equal("payloadSnapshot" in result.deliveries[0], false);
  assert.equal("payloadSnapshot" in result, false);
  assert.equal("targetKey" in result.deliveries[0], false);
});

test("排班外发拒绝客户端指定飞书目标，并要求 generation 与直播间 revision", async () => {
  let called = false;
  const service = createScheduleShareService({
    repository: {
      async createShareRecord() {
        called = true;
      },
    },
    messenger: { isConfigured: true, async sendInteractiveMessage() {} },
  });

  await assert.rejects(
    () => service.create({
      requestId: "share-invalid",
      date: "2026-08-12",
      roomId: 2,
      expectedGeneration: 1,
      expectedRoomRevision: 1,
      target: { chatId: "oc_override" },
    }),
    (error) => error.code === "INVALID_SHARE_TARGET_OVERRIDE"
  );
  await assert.rejects(
    () => service.create({
      requestId: "share-missing-generation",
      date: "2026-08-12",
      roomId: 2,
      expectedRoomRevision: 1,
    }),
    (error) => error.code === "INVALID_EXPECTED_GENERATION"
  );
  await assert.rejects(
    () => service.get("not-a-record"),
    (error) => error.code === "INVALID_SHARE_RECORD_ID"
  );
  assert.equal(called, false);
});

test("发送配置外发冻结多直播间汇总快照，目标仍只由服务端配置提供", async () => {
  let captured = null;
  let persisted = null;
  const delivery = buildDelivery();
  const repository = {
    async createSendConfigShareRecord(input) {
      captured = input;
      const snapshot = await input.buildSnapshot({
        sendConfig: { id: 7, name: "吹风机日排班群", revision: 4 },
        roomSnapshots: [
          { roomId: 3, roomName: "吹风机直播间3", roomRevision: 9, scopeGeneration: 5 },
          { roomId: 4, roomName: "吹风机直播间4", roomRevision: 11, scopeGeneration: 8 },
        ],
        entries: [
          {
            id: 9,
            schedule_date: new Date("2026-09-01T16:00:00.000Z"),
            room_id: 3,
            room_name: "吹风机直播间3",
            start_minute: 480,
            end_minute: 600,
            host_names: ["主播 A"],
            account_name: "吹风机小号",
          },
          {
            id: 10,
            schedule_date: new Date("2026-09-01T16:00:00.000Z"),
            room_id: 4,
            room_name: "吹风机直播间4",
            start_minute: 600,
            end_minute: 720,
            host_names: ["主播 B"],
            account_name: "吹风机大号",
          },
        ],
        targetSnapshot: delivery.targetSnapshot,
        controlShiftSnapshot: null,
        controlShiftOverride: null,
      });
      persisted = buildRecord({
        roomId: null,
        roomNameSnapshot: null,
        roomRevision: null,
        scopeGeneration: null,
        sendConfigId: 7,
        sendConfigNameSnapshot: "吹风机日排班群",
        sendConfigRevision: 4,
        scheduleSnapshot: snapshot.scheduleSnapshot,
        payloadSnapshot: snapshot.payloadSnapshot,
      });
      return { duplicate: false, record: persisted, deliveries: [delivery] };
    },
    async getShareRecord() {
      return { record: persisted, deliveries: [delivery] };
    },
  };
  const service = createScheduleShareService({
    repository,
    messenger: { isConfigured: true, async sendInteractiveMessage() {} },
    createUuid: () => "a99578c0-fefe-4e0e-b006-49c4a4c5d0b1",
  });

  const result = await service.create({
    requestId: "share-config-7-20260902",
    date: "2026-09-02",
    sendConfigId: 7,
    expectedConfigRevision: 4,
    expectedRooms: [
      { roomId: 3, roomRevision: 9, scopeGeneration: 5 },
      { roomId: 4, roomRevision: 11, scopeGeneration: 8 },
    ],
  });

  assert.equal(captured.sendConfigId, 7);
  assert.equal(captured.expectedRooms.length, 2);
  assert.equal(result.sendConfigNameSnapshot, "吹风机日排班群");
  assert.deepEqual(
    result.scheduleSnapshot.rooms.map((room) => room.roomName),
    ["吹风机直播间3", "吹风机直播间4"]
  );
  assert.match(result.scheduleSnapshot.entries.map((entry) => entry.roomName).join(" "), /吹风机直播间3/);
  assert.equal("targetSnapshot" in result.deliveries[0], false);
});

test("发送配置预检只以配置 ID 和日期请求服务端事实", async () => {
  let captured = null;
  const service = createScheduleShareService({
    repository: {
      async getSendConfigReadiness(input) {
        captured = input;
        return { isReady: true, rooms: [] };
      },
    },
    now: () => new Date("2026-09-01T03:00:00.000Z"),
  });

  const result = await service.readiness({ sendConfigId: 7, date: "2026-09-02" });
  assert.equal(result.isReady, true);
  assert.equal(captured.sendConfigId, 7);
  assert.equal(captured.scheduleDate, "2026-09-02");
  await assert.rejects(
    () => service.readiness({ sendConfigId: 0, date: "2026-09-02" }),
    (error) => error.code === "INVALID_SEND_CONFIG_ID"
  );
});

test("排班外发列表以汇总状态分页，重试和撤回以持久化记录为准", async () => {
  const calls = [];
  const record = buildRecord();
  const delivery = buildDelivery({ sendStatus: "failed", errorCode: "LARK_SEND_REJECTED" });
  const repository = {
    async listShareRecords(input) {
      calls.push(["list", input]);
      return [
        {
          ...record,
          deliverySummary: { total: 2, sent: 1, failed: 1, pending: 0, unknown: 0 },
        },
      ];
    },
    async retryFailedDeliveries(input) {
      calls.push(["retry", input]);
      return { duplicate: false, recordId: 41 };
    },
    async requestRevoke(input) {
      calls.push(["revoke", input]);
      return { duplicate: false, recordId: 41 };
    },
    async getShareRecord() {
      return { record, deliveries: [delivery] };
    },
  };
  const service = createScheduleShareService({
    repository,
    messenger: {
      isConfigured: true,
      async sendInteractiveMessage() {},
      async revokeMessage() {},
    },
    createUuid: () => "a99578c0-fefe-4e0e-b006-49c4a4c5d0b1",
  });

  const list = await service.list({ roomId: 2, from: "2026-08-01", to: "2026-08-13" });
  assert.equal(list.records[0].status, "partial");
  assert.equal(list.records[0].deliverySummary.failed, 1);

  await service.retry(41, { requestId: "retry-41" });
  await service.revoke(41, { requestId: "revoke-41" });
  assert.equal(calls[1][0], "retry");
  assert.equal(calls[1][1].recordId, 41);
  assert.equal(calls[2][0], "revoke");
  assert.equal(calls[2][1].requestId, "revoke-41");
  assert.equal(calls[2][1].confirmedMessagePresent, false);
  assert.equal(statusFromDeliverySummary({ total: 1, unknown: 1 }), "unknown");
});
