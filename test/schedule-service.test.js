const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const ExcelJS = require("exceljs");

const {
  createScheduleService: createScheduleServiceImpl,
} = require("../src/services/schedule-service");
const {
  formatDayScheduleCard,
  formatDayScheduleMessage,
  groupDayScheduleEntries,
  normalizeRoomTargetMap,
} = require("../src/services/schedule-share");

function createScheduleService(options = {}) {
  return createScheduleServiceImpl({
    now: () => new Date("2026-01-01T00:00:00.000Z"),
    ...options,
  });
}

test("排班读取将到点锁定状态和不可编辑原因下发给前端", async () => {
  const service = createScheduleService({
    now: () => new Date("2026-08-04T03:00:00.000Z"),
    repository: {
      async listEntries() {
        return [
          {
            id: 1,
            schedule_date: "2026-08-04",
            room_name: "直播间 1",
            start_minute: 600,
            end_minute: 720,
            host_names: ["主播 A"],
            account_name: "大号",
          },
          {
            id: 2,
            schedule_date: "2026-08-04",
            room_name: "直播间 1",
            start_minute: 720,
            end_minute: 840,
            host_names: ["主播 B"],
            account_name: "大号",
          },
        ];
      },
    },
  });

  const entries = await service.listDay("2026-08-04");
  assert.equal(entries[0].isLocked, true);
  assert.equal(entries[0].lockReason, "已开播，排班不可修改");
  assert.equal(entries[1].isLocked, false);
  assert.equal(entries[1].lockReason, "");
});

test("直播间标签排序只改展示顺序，不改稳定槽位 ID", async () => {
  let rooms = [
    { slot_index: 1, display_order: 1, name: "吹风机1组" },
    { slot_index: 2, display_order: 2, name: "水泵1组" },
    { slot_index: 3, display_order: 3, name: "吹风机2组" },
  ];
  const savedOrders = [];
  const service = createScheduleService({
    repository: {
      async listRooms() {
        return rooms;
      },
      async reorderRooms(slotIndexes) {
        savedOrders.push(slotIndexes);
        const bySlotIndex = new Map(rooms.map((room) => [room.slot_index, room]));
        rooms = slotIndexes.map((slotIndex, index) => ({
          ...bySlotIndex.get(slotIndex),
          display_order: index + 1,
        }));
      },
    },
  });

  const result = await service.reorderRooms({ slotIndexes: [3, 1, 2] });

  assert.deepEqual(savedOrders, [[3, 1, 2]]);
  assert.deepEqual(result.map((room) => room.slotIndex), [3, 1, 2]);
  assert.deepEqual(result.map((room) => room.displayOrder), [1, 2, 3]);
  assert.deepEqual(
    result.map((room) => room.name),
    ["吹风机2组", "吹风机1组", "水泵1组"]
  );
});

test("直播间标签排序拒绝遗漏或重复的稳定槽位", async () => {
  const service = createScheduleService({
    repository: {
      async listRooms() {
        return [
          { slot_index: 1, display_order: 1, name: "吹风机1组" },
          { slot_index: 2, display_order: 2, name: "水泵1组" },
        ];
      },
      async reorderRooms() {
        throw new Error("不应写入");
      },
    },
  });

  await assert.rejects(
    service.reorderRooms({ slotIndexes: [1, 1] }),
    /无效或重复/
  );
  await assert.rejects(
    service.reorderRooms({ slotIndexes: [1] }),
    (error) => error.code === "ROOM_ORDER_STALE"
  );
});

test("主播归档预览返回未来受影响的精确日期，但不执行归档", async () => {
  const calls = [];
  const service = createScheduleService({
    repository: {
      async previewArchiveStreamer(id, input) {
        calls.push([id, input]);
        return {
          streamer: {
            id: Number(id),
            name: "主播 A",
            room_ids: [1],
            room_names: ["直播间 1"],
            cooperation_status: "trialing",
            started_on: "2026-07-01",
            trial_started_on: "2026-06-25",
            is_active: true,
            revision: 4,
          },
          affectedEntries: [
            { id: 11, schedule_date: "2026-01-02", room_id: 1 },
            { id: 12, schedule_date: "2026-01-03", room_id: 2 },
          ],
        };
      },
    },
  });

  const preview = await service.previewArchiveStreamer(7);

  assert.deepEqual(calls, [[7, { futureFrom: new Date("2026-01-01T00:00:00.000Z") }]]);
  assert.equal(preview.streamer.name, "主播 A");
  assert.deepEqual(preview.affectedEntries, [
    { id: 11, scheduleDate: "2026-01-02", roomId: 1 },
    { id: 12, scheduleDate: "2026-01-03", roomId: 2 },
  ]);
});

function collectCardText(node) {
  if (!node || typeof node !== "object") return "";
  const parts = [];
  if (node.text?.content) parts.push(node.text.content);
  if (Array.isArray(node.elements)) {
    parts.push(...node.elements.map(collectCardText));
  }
  if (Array.isArray(node.columns)) {
    parts.push(...node.columns.map(collectCardText));
  }
  return parts.filter(Boolean).join("\n");
}

function collectColumnWeights(node) {
  if (!node || typeof node !== "object") return [];
  const weights = [];
  if (node.tag === "column" && node.weight !== undefined) {
    weights.push(node.weight);
  }
  if (Array.isArray(node.elements)) {
    weights.push(...node.elements.flatMap(collectColumnWeights));
  }
  if (Array.isArray(node.columns)) {
    weights.push(...node.columns.flatMap(collectColumnWeights));
  }
  return weights;
}

test("排班分享工具按直播间分组并生成可发送的表格卡", () => {
  const entries = [
    {
      id: 2,
      scheduleDate: "2026-07-03",
      roomName: "水泵直播间",
      startMinute: 600,
      endMinute: 840,
      hostNames: ["刘洋"],
      accountName: "小号",
      operatorName: "陈豪",
    },
    {
      id: 1,
      scheduleDate: "2026-07-03",
      roomName: "吹风机直播间",
      startMinute: 480,
      endMinute: 720,
      hostNames: ["施雨楠"],
      accountName: "大号",
      operatorName: "陈豪",
      operatorHandoffMinute: 600,
      handoffOperatorName: "陈欣怡",
    },
  ];

  const roomTargetMap = normalizeRoomTargetMap({
    "吹风机直播间": { chatId: "oc_blower" },
    "空配置直播间": {},
  });
  assert.equal(roomTargetMap.get("吹风机直播间").chatId, "oc_blower");
  assert.equal(roomTargetMap.has("空配置直播间"), false);

  const groups = groupDayScheduleEntries("2026-07-03", entries);
  assert.deepEqual(
    groups.map((group) => group.roomName),
    ["吹风机直播间", "水泵直播间"]
  );

  const text = formatDayScheduleMessage("2026-07-03", entries);
  assert.match(text, /【吹风机直播间】/);
  assert.doesNotMatch(text, /中控：/);

  const card = formatDayScheduleCard("2026-07-03", entries);
  assert.equal(card.header.title.content, "2026-07-03 直播排班");
  assert.match(collectCardText(card), /\*\*共 2 场 · 2 个直播间\*\*/);
  assert.ok(collectColumnWeights(card).every((weight) => Number.isInteger(weight)));
});

test("手工新增排班并拒绝同直播间重叠时段", async () => {
  const created = [];
  const repository = {
    async findOverlap(entry) {
      return entry.startMinute === 900 ? { id: 1 } : null;
    },
    async createEntry(entry) {
      created.push(entry);
      return {
        id: 2,
        schedule_date: entry.scheduleDate,
        room_name: entry.roomName,
        start_minute: entry.startMinute,
        end_minute: entry.endMinute,
        host_names: entry.hostNames,
        account_name: entry.accountName,
        operator_name: entry.operatorName,
        notes: entry.notes,
        source: entry.source,
      };
    },
  };
  const service = createScheduleService({ repository });

  const saved = await service.create({
    scheduleDate: "2026-06-22",
    roomName: "华强北1号直播间",
    startMinute: 840,
    endMinute: 960,
    hostNames: "曾广钰",
    accountName: "大号",
    operatorName: "陈豪",
  });

  assert.deepEqual(saved.hostNames, ["曾广钰"]);
  assert.equal(created[0].source, "manual");
  await assert.rejects(
    service.create({
      scheduleDate: "2026-06-22",
      roomName: "华强北1号直播间",
      startMinute: 900,
      endMinute: 1020,
      hostNames: "卢家博",
      accountName: "大号",
    }),
    /重叠排班/
  );
});

test("更新排班账号后立即同步原日期和新日期的数据单", async () => {
  const syncedDates = [];
  const existing = {
    id: 479,
    schedule_date: "2026-07-13",
    room_name: "吹风机直播间",
    start_minute: 660,
    end_minute: 900,
    host_names: ["龚健浩"],
    account_name: "小号",
    operator_name: "陈豪",
    notes: "",
    source: "manual",
  };
  const repository = {
    async getEntry() {
      return existing;
    },
    async findOverlap() {
      return null;
    },
    async updateEntry(id, entry) {
      return {
        ...existing,
        id,
        schedule_date: entry.scheduleDate,
        room_name: entry.roomName,
        start_minute: entry.startMinute,
        end_minute: entry.endMinute,
        host_names: entry.hostNames,
        account_name: entry.accountName,
        operator_name: entry.operatorName,
        notes: entry.notes,
        source: entry.source,
      };
    },
  };
  const service = createScheduleService({
    repository,
    syncDataSheets: async (dates) => syncedDates.push(dates),
  });

  const updated = await service.update(479, {
    revision: 1,
    scheduleDate: "2026-07-14",
    roomName: "吹风机直播间",
    startMinute: 660,
    endMinute: 900,
    hostNames: ["龚健浩"],
    accountName: "小小号",
    operatorName: "陈豪",
  });

  assert.equal(updated.accountName, "小小号");
  assert.deepEqual(syncedDates, [["2026-07-13", "2026-07-14"]]);
});

test("已开播排班可留痕修正计划，但不会同步实际数据单且保持锁定", async () => {
  const syncedDates = [];
  const calls = [];
  const existing = {
    id: 901,
    revision: 3,
    schedule_date: "2026-08-04",
    room_name: "水泵直播间",
    start_minute: 420,
    end_minute: 900,
    host_names: ["主播 A"],
    account_name: "小号",
    notes: "原备注",
    source: "manual",
  };
  const service = createScheduleService({
    now: () => new Date("2026-08-04T01:00:00.000Z"),
    repository: {
      async getEntry() {
        return existing;
      },
      async listEntries() {
        return [
          existing,
          {
            id: 902,
            schedule_date: "2026-08-04",
            room_name: "吹风机直播间",
            start_minute: 1230,
            end_minute: 1470,
          },
        ];
      },
      async findOverlap() {
        return null;
      },
      async correctEntry(id, payload) {
        calls.push([id, payload]);
        return {
          entry: {
            ...existing,
            start_minute: payload.entry.startMinute,
            end_minute: payload.entry.endMinute,
            account_name: payload.entry.accountName,
            notes: payload.entry.notes,
            revision: 4,
            locked_at: "2026-08-04T01:00:00.000Z",
            correction_count: 1,
          },
          correction: {
            id: 1,
            schedule_entry_id: id,
            base_revision: 3,
            correction_revision: 4,
            reason: payload.reason,
            before_snapshot: existing,
            after_snapshot: { id, revision: 4 },
            created_at: "2026-08-04T01:00:00.000Z",
          },
        };
      },
    },
    syncDataSheets: async (dates) => syncedDates.push(dates),
  });

  const result = await service.correct(901, {
    revision: 3,
    reason: "账号录入错误",
    scheduleDate: "2026-08-04",
    roomName: "水泵直播间",
    startMinute: 600,
    endMinute: 720,
    hostNames: ["主播 A"],
    accountName: "大号",
    notes: "已按记录修正",
  });

  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0][1].snapshot, {
    date: "2026-08-04",
    startMinute: 420,
    endMinute: 1470,
    handoffMinute: 945,
    earlyOperator: "陈豪",
    lateOperator: "陈欣怡",
  });
  assert.deepEqual(syncedDates, []);
  assert.equal(result.entry.isLocked, true);
  assert.equal(result.entry.isCorrected, true);
  assert.equal(result.entry.correctionCount, 1);
  assert.equal(result.correction.reason, "账号录入错误");
});

test("未开播排班不能走留痕修正接口", async () => {
  const service = createScheduleService({
    now: () => new Date("2026-08-04T01:00:00.000Z"),
    repository: {
      async getEntry() {
        return {
          id: 903,
          revision: 1,
          schedule_date: "2026-08-04",
          room_name: "水泵直播间",
          start_minute: 720,
          end_minute: 840,
          host_names: ["主播 A"],
          account_name: "小号",
        };
      },
      async correctEntry() {
        throw new Error("不应修正");
      },
    },
  });

  await assert.rejects(
    service.correct(903, { revision: 1, reason: "录入错误" }),
    /未开播的排班请使用普通编辑/
  );
});

test("服务启动时以单一原子投影器恢复数据单投影", () => {
  const serverSource = fs.readFileSync(
    path.join(__dirname, "..", "server.js"),
    "utf8"
  );

  assert.match(serverSource, /createScheduleProjectionWorker/);
  assert.match(serverSource, /createSheetDayProjection/);
  assert.match(serverSource, /projector:\s*sheetDayProjection/);
  assert.doesNotMatch(serverSource, /ensureDay\(today\)/);
  assert.match(serverSource, /scheduleProjectionWorker\.start\(\)/);
  assert.match(serverSource, /scheduleProjectionWorker\.stop\(\)/);
});

test("投影状态以稳定 code 返回，并允许失败任务人工重试", async () => {
  const retried = [];
  let drainCount = 0;
  const service = createScheduleService({
    requestProjectionDrain() {
      drainCount += 1;
    },
    repository: {},
    projectionRepository: {
      async listProjectionTasks() {
        return [
          {
            businessDate: "2026-08-12",
            projectionType: "data_sheets",
            generation: 2,
            status: "retrying",
            attemptCount: 1,
            nextAttemptAt: "2026-08-12T00:00:30.000Z",
          },
        ];
      },
      async getProjectionTask() {
        return {
          businessDate: "2026-08-12",
          projectionType: "data_sheets",
          generation: 3,
          status: "failed",
          attemptCount: 5,
        };
      },
      async retryProjectionTask(input) {
        retried.push(input);
        return {
          businessDate: input.businessDate,
          projectionType: input.projectionType,
          generation: 4,
          status: "pending",
          attemptCount: 0,
        };
      },
    },
  });

  const statuses = await service.listProjectionStatus({ date: "2026-08-12" });
  assert.deepEqual(statuses[0], {
    businessDate: "2026-08-12",
    projectionType: "data_sheets",
    generation: 2,
    status: "retrying",
    code: "PROJECTION_RETRYING",
    attemptCount: 1,
    nextAttemptAt: "2026-08-12T00:00:30.000Z",
  });

  const task = await service.retryProjection({
    date: "2026-08-12",
    projectionType: "data_sheets",
  });
  assert.equal(task.code, "PROJECTION_PENDING");
  assert.equal(retried[0].projectionType, "data_sheets");
  assert.equal(drainCount, 1);
});

test("历史事实冲突用当前 generation 安全重新入队，不改动数据单关联", async () => {
  const calls = [];
  let drainCount = 0;
  const service = createScheduleService({
    repository: {},
    requestProjectionDrain() {
      drainCount += 1;
    },
    projectionRepository: {
      async getProjectionTask() {
        return {
          businessDate: "2026-08-12",
          projectionType: "data_sheets",
          generation: 7,
          status: "blocked",
          lastErrorCode: "SHEET_PROJECTION_FACTUAL_CONFLICT",
        };
      },
      async retryBlockedFactualProjectionTask(input) {
        calls.push(input);
        return {
          businessDate: input.businessDate,
          projectionType: input.projectionType,
          generation: 8,
          status: "pending",
        };
      },
    },
  });

  const result = await service.retryProjection({
    date: "2026-08-12",
    projectionType: "data_sheets",
    generation: 7,
  });

  assert.equal(result.code, "PROJECTION_PENDING");
  assert.deepEqual(calls, [{
    businessDate: "2026-08-12",
    projectionType: "data_sheets",
    generation: 7,
    now: new Date("2026-01-01T00:00:00.000Z"),
  }]);
  assert.equal(drainCount, 1);
});

test("历史事实冲突重试要求当前 generation，CAS 失效时提示刷新", async () => {
  const service = createScheduleService({
    repository: {},
    projectionRepository: {
      async getProjectionTask() {
        return {
          businessDate: "2026-08-12",
          projectionType: "data_sheets",
          generation: 7,
          status: "blocked",
          lastErrorCode: "SHEET_PROJECTION_FACTUAL_CONFLICT",
        };
      },
      async retryBlockedFactualProjectionTask() {
        return null;
      },
    },
  });

  await assert.rejects(
    () => service.retryProjection({ date: "2026-08-12", projectionType: "data_sheets" }),
    (error) => error.code === "PROJECTION_RETRY_STALE"
  );
  await assert.rejects(
    () => service.retryProjection({
      date: "2026-08-12",
      projectionType: "data_sheets",
      generation: 7,
    }),
    (error) => error.code === "PROJECTION_RETRY_STALE"
  );
});

test("一条排班只能有一位主播，账号可暂不指定", async () => {
  let createdEntry = null;
  const service = createScheduleService({
    repository: {
      async findOverlap() {
        return null;
      },
      async createEntry() {
        createdEntry = arguments[0];
        return { id: 1, ...createdEntry };
      },
    },
  });

  await assert.rejects(
    service.create({
      scheduleDate: "2026-06-22",
      roomName: "华强北1号直播间",
      startMinute: 840,
      endMinute: 960,
      hostNames: "曾广钰 / 卢家博",
      accountName: "大号",
    }),
    /一条排班只能选择一位主播/
  );
  await service.create({
    scheduleDate: "2026-06-22",
    roomName: "华强北1号直播间",
    startMinute: 840,
    endMinute: 960,
    hostNames: "曾广钰",
  });
  assert.equal(createdEntry.accountName, null);
});

test("排班时长不能少于 30 分钟", async () => {
  const service = createScheduleService({
    repository: {
      async findOverlap() {
        return null;
      },
      async createEntry() {
        throw new Error("不应写入数据库");
      },
    },
  });

  await assert.rejects(
    service.create({
      scheduleDate: "2026-06-22",
      roomName: "华强北1号直播间",
      startMinute: 840,
      endMinute: 869,
      hostNames: "曾广钰",
      accountName: "大号",
    }),
    /至少 30 分钟/
  );
});

test("排班忽略历史单场中控字段，中控由日级规则独立计算", async () => {
  const savedEntries = [];
  const service = createScheduleService({
    repository: {
      async findOverlap() {
        return null;
      },
      async createEntry(entry) {
        savedEntries.push(entry);
        return {
          id: 1,
          schedule_date: entry.scheduleDate,
          room_name: entry.roomName,
          start_minute: entry.startMinute,
          end_minute: entry.endMinute,
          host_names: entry.hostNames,
          account_name: entry.accountName,
          operator_name: entry.operatorName,
          operator_handoff_minute: entry.operatorHandoffMinute,
          handoff_operator_name: entry.handoffOperatorName,
          source: entry.source,
        };
      },
    },
  });

  const saved = await service.create({
    scheduleDate: "2026-07-04",
    roomName: "水泵直播间",
    startMinute: 1260,
    endMinute: 1500,
    hostNames: ["卢家博"],
    accountName: "大号",
    operatorName: "陈豪",
    operatorHandoffMinute: 1380,
    handoffOperatorName: "陈欣怡",
  });

  assert.equal(saved.operatorHandoffMinute, undefined);
  assert.equal(saved.handoffOperatorName, undefined);
  assert.equal(savedEntries[0].operatorHandoffMinute, undefined);
});

test("排班允许从当天晚上跨到次日凌晨", async () => {
  const savedEntries = [];
  const service = createScheduleService({
    repository: {
      async findRoomByName(name) {
        return { slot_index: 1, name };
      },
      async findStreamersByNames() {
        return [{ id: 1, name: "曾广钰", is_active: true }];
      },
      async findOverlap() {
        return null;
      },
      async createEntry(entry) {
        savedEntries.push(entry);
        return {
          id: 1,
          schedule_date: entry.scheduleDate,
          room_name: entry.roomName,
          start_minute: entry.startMinute,
          end_minute: entry.endMinute,
          host_names: entry.hostNames,
          account_name: entry.accountName,
          source: entry.source,
        };
      },
    },
  });

  const saved = await service.create({
    scheduleDate: "2026-06-22",
    roomName: "直播间 1",
    startMinute: 1320,
    endMinute: 1560,
    hostNames: ["曾广钰"],
    accountName: "大号",
  });

  assert.equal(saved.endMinute, 1560);
  assert.equal(savedEntries[0].endMinute, 1560);
});

test("按周读取指定直播间并包含从前一天延续的班次", async () => {
  const calls = [];
  const service = createScheduleService({
    repository: {
      async findRoomByName(name) {
        return { slot_index: 1, name };
      },
      async listWeekEntries(startDate, endDate, roomId) {
        calls.push([startDate, endDate, roomId]);
        return [
          {
            id: 1,
            schedule_date: "2026-06-21",
            room_id: roomId,
            room_name: "直播间 1",
            start_minute: 1380,
            end_minute: 1560,
            host_names: ["曾广钰"],
          },
        ];
      },
    },
  });

  const entries = await service.listWeek("2026-06-22", "直播间 1");

  assert.equal(entries[0].endMinute, 1560);
  assert.deepEqual(calls[0], [
    "2026-06-22",
    "2026-06-29",
    1,
  ]);
});

test("月视图按最多 42 天范围读取指定直播间排班", async () => {
  const calls = [];
  const service = createScheduleService({
    repository: {
      async findRoomByName(name) {
        return { slot_index: 1, name };
      },
      async listWeekEntries(startDate, endDate, roomId) {
        calls.push([startDate, endDate, roomId]);
        return [
          {
            id: 2,
            schedule_date: "2026-07-01",
            room_id: roomId,
            room_name: "直播间 1",
            start_minute: 600,
            end_minute: 720,
            host_names: ["林小夕"],
          },
        ];
      },
    },
  });

  const entries = await service.listRange(
    "2026-06-29",
    "2026-08-10",
    "直播间 1"
  );

  assert.equal(entries[0].scheduleDate, "2026-07-01");
  assert.deepEqual(calls[0], ["2026-06-29", "2026-08-10", 1]);
  await assert.rejects(
    service.listRange("2026-06-01", "2026-07-14", "直播间 1"),
    /最多读取 42 天/
  );
});


test("导出排班 Excel 支持指定月份和直播间范围", async () => {
  const calls = [];
  const service = createScheduleService({
    now: () => new Date("2026-07-03T11:00:00+08:00"),
    repository: {
      async findRoomByName(name) {
        return { slot_index: 1, name };
      },
      async listEntriesRange(startDate, endDate, roomName) {
        calls.push([startDate, endDate, roomName]);
        return [
          {
            id: 1,
            schedule_date: "2026-07-04",
            room_name: "水泵直播间",
            start_minute: 1260,
            end_minute: 1500,
            host_names: ["卢家博"],
            account_name: "大号",
            operator_name: "陈豪",
            operator_handoff_minute: 1380,
            handoff_operator_name: "陈欣怡",
            notes: "晚间主推",
            source: "manual",
          },
          {
            id: 2,
            schedule_date: "2026-07-04",
            room_name: "水泵直播间",
            start_minute: 540,
            end_minute: 660,
            host_names: ["卢家博"],
            account_name: "小号",
            operator_name: "陈豪",
            operator_handoff_minute: null,
            handoff_operator_name: "",
            notes: "",
            source: "manual",
          },
        ];
      },
    },
  });

  const result = await service.exportExcel({
    mode: "month",
    month: "2026-07",
    roomName: "水泵直播间",
  });

  assert.deepEqual(calls[0], ["2026-07-01", "2026-08-01", 1]);
  assert.match(result.filename, /直播排班表_2026-07_水泵直播间\.xlsx/);
  assert.ok(result.buffer.length > 1024);

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(result.buffer);
  const overview = workbook.getWorksheet("排班总览");
  assert.ok(overview);
  assert.equal(overview.getCell("A1").value, "主播工时汇总");
  assert.equal(overview.getCell("A9").value, "主播");
  assert.equal(overview.getCell("B9").value, "合计工时(h)");
  assert.equal(overview.getCell("A10").value, "卢家博");
  assert.equal(overview.getCell("B10").value, 6);
  assert.equal(overview.getCell("C10").value, 2);
  assert.equal(overview.getCell("E10").value, 4);
  assert.equal(overview.getCell("F10").value, 2);
  assert.equal(overview.getCell("M10").value, 6);
  assert.equal(overview.getCell("A11").value, "合计");
  assert.equal(overview.getCell("B11").value, 6);
  const detail = workbook.getWorksheet("排班明细");
  const comparison = workbook.getWorksheet("计划实际对照");
  assert.ok(detail);
  assert.ok(comparison);
  assert.equal(detail.getCell("A1").value, "直播排班明细");
  assert.equal(detail.getCell("D5").value, "水泵直播间");
  assert.equal(detail.getCell("G5").value, "21:00-次日01:00");
  assert.equal(detail.getCell("K5").value, "晚间主推");
  assert.equal(detail.getCell("L5").value, "手工");
  assert.equal(comparison.getCell("I5").value, "第1段 21:00-次日01:00");
  assert.equal(comparison.getCell("J5").value, 4);
  assert.equal(comparison.getCell("K5").value, 0);
});

test("导出排班 Excel 支持自定义日期范围并限制过大区间", async () => {
  const calls = [];
  const service = createScheduleService({
    repository: {
      async listEntriesRange(startDate, endDate, roomName) {
        calls.push([startDate, endDate, roomName]);
        return [];
      },
    },
  });

  const result = await service.exportExcel({
    mode: "range",
    startDate: "2026-07-03",
    endDate: "2026-07-05",
  });

  assert.deepEqual(calls[0], ["2026-07-03", "2026-07-06", null]);
  assert.match(result.filename, /2026-07-03至2026-07-05_全部直播间/);
  await assert.rejects(
    service.exportExcel({
      mode: "range",
      startDate: "2026-07-05",
      endDate: "2026-07-03",
    }),
    /结束日期不能早于开始日期/
  );
  await assert.rejects(
    service.exportExcel({
      mode: "range",
      startDate: "2026-01-01",
      endDate: "2027-02-01",
    }),
    /最多导出 370 天/
  );
});

test("导出排班 Excel 在同一工作簿汇总实际分段和人工中控日班", async () => {
  const entry = {
    id: 101,
    schedule_date: "2026-08-04",
    room_name: "水泵直播间",
    start_minute: 1200,
    end_minute: 1500,
    host_names: ["kimi"],
    account_name: "大号",
    notes: "",
    source: "manual",
  };
  const service = createScheduleService({
    repository: {
      async listEntriesRange() {
        return [entry];
      },
      async listControlShiftSnapshots() {
        return [
          {
            schedule_date: "2026-08-04",
            start_minute: 420,
            handoff_minute: 930,
            end_minute: 1470,
            early_operator: "陈豪",
            late_operator: "陈欣怡",
          },
        ];
      },
      async listControlShiftOverrides() {
        return [
          {
            schedule_date: "2026-08-04",
            start_minute: 480,
            handoff_minute: 960,
            end_minute: 1500,
            early_operator: "刘洋",
            late_operator: "陈豪",
          },
        ];
      },
    },
    liveDataSheetRepository: {
      async listByDateRange() {
        return [
          {
            schedule_entry_id: 101,
            segment_no: 1,
            start_minute: 1200,
            end_minute: 1320,
            room_name: "实际水泵直播间",
            actual_streamer_name_snapshot: "实际主播",
            account_name: "实际大号",
            context_overridden: true,
            status: "completed",
          },
          {
            schedule_entry_id: 101,
            segment_no: 2,
            start_minute: 1410,
            end_minute: 1530,
            room_name: "实际水泵直播间",
            actual_streamer_name_snapshot: "实际主播",
            account_name: "实际大号",
            context_overridden: true,
            status: "completed",
          },
          {
            schedule_entry_id: 101,
            segment_no: 3,
            start_minute: 1530,
            end_minute: 1560,
            context_overridden: false,
            status: "pending",
          },
        ];
      },
    },
  });

  const result = await service.exportExcel({
    mode: "range",
    startDate: "2026-08-04",
    endDate: "2026-08-04",
  });

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(result.buffer);
  const actualOverview = workbook.getWorksheet("实际总览");
  const comparison = workbook.getWorksheet("计划实际对照");
  const controlShift = workbook.getWorksheet("中控日班");
  assert.equal(actualOverview.getCell("A10").value, "实际主播");
  assert.equal(actualOverview.getCell("B10").value, 4);
  assert.equal(actualOverview.getCell("C10").value, 2);
  assert.equal(actualOverview.getCell("E10").value, 4);
  assert.equal(actualOverview.getCell("F10").value, "实际水泵直播间");
  assert.equal(comparison.getCell("I5").value, "第1段 20:00-22:00；第2段 23:30-次日01:30");
  assert.equal(comparison.getCell("J5").value, 4);
  assert.equal(comparison.getCell("K5").value, -1);
  assert.equal(controlShift.getCell("B5").value, "刘洋");
  assert.equal(controlShift.getCell("C5").value, "08:00-16:00");
  assert.equal(controlShift.getCell("D5").value, "陈豪");
  assert.equal(controlShift.getCell("E5").value, "16:00-次日01:00");
  assert.equal(controlShift.getCell("H5").value, 9);
});

test("导入按日期和直播间整体替换", async () => {
  const groups = [];
  const service = createScheduleService({
    repository: {
      async replaceGroup(group) {
        groups.push(group);
        return group.entries.map((entry, index) => ({
          id: index + 1,
          ...entry,
        }));
      },
    },
  });

  const result = await service.importGroups([
    {
      scheduleDate: "2026-06-22",
      roomName: "华强北1号直播间",
      entries: [
        {
          startMinute: 840,
          endMinute: 960,
          hostNames: ["曾广钰"],
          accountName: "大号",
          operatorName: "陈豪",
        },
      ],
    },
  ]);

  assert.equal(result[0].count, 1);
  assert.equal(groups[0].entries[0].source, "import");
});

test("多直播间导入会先完成全部校验再写入", async () => {
  const replaced = [];
  const service = createScheduleService({
    repository: {
      async findRoomByName(name) {
        return ["直播间 1", "直播间 2"].includes(name)
          ? { slot_index: name === "直播间 1" ? 1 : 2, name }
          : null;
      },
      async findStreamersByNames(names) {
        return names
          .filter((name) => name === "曾广钰")
          .map((name) => ({
            id: 1,
            name,
            room_names: ["直播间 1"],
            is_active: true,
          }));
      },
      async replaceGroup(group) {
        replaced.push(group);
        return [];
      },
    },
  });

  await assert.rejects(
    service.importGroups([
      {
        scheduleDate: "2026-06-22",
        roomName: "直播间 1",
        entries: [
          {
            startMinute: 840,
            endMinute: 960,
            hostNames: ["曾广钰"],
            accountName: "大号",
          },
        ],
      },
      {
        scheduleDate: "2026-06-22",
        roomName: "直播间 2",
        entries: [
          {
            startMinute: 960,
            endMinute: 1080,
            hostNames: ["未录入主播"],
            accountName: "大号",
          },
        ],
      },
    ]),
    /主播未录入或未录用\/已归档/
  );

  assert.deepEqual(replaced, []);
});

test("多直播间导入优先使用仓库批量事务入口", async () => {
  const calls = [];
  const service = createScheduleService({
    repository: {
      async replaceGroups(groups) {
        calls.push(["replaceGroups", groups]);
        return groups.map((group, index) => ({
          scheduleDate: group.scheduleDate,
          roomName: group.roomName,
          rows: Array.from({ length: index + 1 }, (_, rowIndex) => ({
            id: rowIndex + 1,
          })),
        }));
      },
      async replaceGroup() {
        throw new Error("不应逐组写入");
      },
    },
  });

  const result = await service.importGroups([
    {
      scheduleDate: "2026-06-22",
      roomName: "直播间 1",
      entries: [
        {
          startMinute: 840,
          endMinute: 960,
          hostNames: ["曾广钰"],
          accountName: "大号",
        },
      ],
    },
    {
      scheduleDate: "2026-06-22",
      roomName: "直播间 2",
      entries: [
        {
          startMinute: 960,
          endMinute: 1080,
          hostNames: ["卢家博"],
          accountName: "小号",
        },
      ],
    },
  ]);

  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "replaceGroups");
  assert.deepEqual(
    result.map((item) => item.count),
    [1, 2]
  );
});

test("直播间固定返回五列，并将品和可用账号作为独立配置", async () => {
  const renamed = [];
  const service = createScheduleService({
    repository: {
      async listRooms() {
        return Array.from({ length: 5 }, (_, index) => ({
          slot_index: index + 1,
          name: `直播间 ${index + 1}`,
          lark_chat_id: index === 0 ? "oc_room_1" : "",
          account_names: index === 0 ? ["大号", "小号", "小小号"] : [],
          product_name: index === 0 ? "吹风机" : "",
          live_accounts: index === 0
            ? [
              { id: 11, displayName: "大号", status: "confirmed" },
              { id: 12, displayName: "小号", status: "candidate" },
            ]
            : [],
        }));
      },
      async findRoomByName(name) {
        return name === "已存在直播间" ? { slot_index: 2 } : null;
      },
      async updateRoom(slotIndex, patch) {
        renamed.push([slotIndex, patch]);
        return {
          slot_index: slotIndex,
          name: patch.name || `直播间 ${slotIndex}`,
          lark_chat_id: "",
          account_names: [],
          product_name: patch.productName || "",
          live_accounts: (patch.accountIds || []).map((id) => ({
            id,
            displayName: id === 11 ? "大号" : "小号",
            status: "confirmed",
          })),
        };
      },
    },
  });

  const rooms = await service.listRooms();
  assert.equal(rooms.length, 5);
  assert.deepEqual(rooms[0], {
    slotIndex: 1,
    displayOrder: 1,
    revision: 0,
    name: "直播间 1",
    productName: "吹风机",
    larkChatId: "oc_room_1",
    accountNames: ["大号"],
    accountIds: [11, 12],
    accounts: [
      { id: 11, displayName: "大号", status: "confirmed" },
      { id: 12, displayName: "小号", status: "candidate" },
    ],
  });

  const room = await service.renameRoom(3, "华强北3号直播间");
  assert.deepEqual(room, {
    slotIndex: 3,
    displayOrder: 3,
    revision: 0,
    name: "华强北3号直播间",
    productName: "",
    larkChatId: "",
    accountNames: [],
    accountIds: [],
    accounts: [],
  });
  assert.deepEqual(renamed[0], [3, { name: "华强北3号直播间" }]);

  const roomWithProduct = await service.renameRoom(3, { productName: "水泵" });
  assert.deepEqual(roomWithProduct, {
    slotIndex: 3,
    displayOrder: 3,
    revision: 0,
    name: "直播间 3",
    productName: "水泵",
    larkChatId: "",
    accountNames: [],
    accountIds: [],
    accounts: [],
  });
  assert.deepEqual(renamed[1], [3, { productName: "水泵" }]);

  const roomWithAccounts = await service.renameRoom(3, {
    accountIds: [11, 12, 11],
  });
  assert.deepEqual(roomWithAccounts, {
    slotIndex: 3,
    displayOrder: 3,
    revision: 0,
    name: "直播间 3",
    productName: "",
    larkChatId: "",
    accountNames: ["大号", "小号"],
    accountIds: [11, 12],
    accounts: [
      { id: 11, displayName: "大号", status: "confirmed" },
      { id: 12, displayName: "小号", status: "confirmed" },
    ],
  });
  assert.deepEqual(renamed[2], [
    3,
    { accountIds: [11, 12] },
  ]);

  await assert.rejects(
    service.renameRoom(3, { larkChatId: "oc_room_3" }),
    /发送配置/
  );

  await assert.rejects(
    service.renameRoom(3, "已存在直播间"),
    /名称已被使用/
  );
});

test("同名旧账号以候选身份分别保留，只有人工合并才改变房间关联", async () => {
  const calls = [];
  const service = createScheduleService({
    repository: {
      async listLiveAccounts() {
        return [
          {
            id: 11,
            display_name: "小小号",
            status: "candidate",
            source_room_id: 1,
            room_refs: [{ slotIndex: 1, name: "吹风机直播间" }],
          },
          {
            id: 12,
            display_name: "小小号",
            status: "candidate",
            source_room_id: 2,
            room_refs: [{ slotIndex: 2, name: "水泵直播间" }],
          },
          {
            id: 13,
            display_name: "小小号",
            status: "confirmed",
            source_room_id: null,
            room_refs: [],
          },
        ];
      },
      async mergeLiveAccountInto(input) {
        calls.push(input);
        return { id: input.sourceAccountId, display_name: "小小号", status: "candidate" };
      },
    },
  });

  const accounts = await service.listLiveAccounts();
  assert.equal(accounts.length, 3);
  assert.deepEqual(accounts.map((account) => account.id), [11, 12, 13]);
  assert.deepEqual(accounts.map((account) => account.roomIds), [[1], [2], []]);

  await service.mergeLiveAccount(11, { targetAccountId: 13 });
  assert.deepEqual(calls, [{ sourceAccountId: 11, targetAccountId: 13 }]);
});

test("已确认账号改名保持稳定账号身份，不改写历史排班或数据单", async () => {
  const calls = [];
  const service = createScheduleService({
    repository: {
      async renameLiveAccount(input) {
        calls.push(input);
        return {
          id: input.accountId,
          display_name: input.displayName,
          status: "confirmed",
          room_refs: [{ slotIndex: 2, name: "水泵直播间" }],
        };
      },
    },
  });

  const account = await service.renameLiveAccount(13, { displayName: "水泵大号" });

  assert.deepEqual(calls, [{
    accountId: 13,
    displayName: "水泵大号",
    normalizedName: "水泵大号",
  }]);
  assert.deepEqual(account, {
    id: 13,
    displayName: "水泵大号",
    status: "confirmed",
    sourceRoomId: null,
    revision: 0,
    roomIds: [2],
    roomNames: ["水泵直播间"],
  });
  await assert.rejects(
    service.renameLiveAccount(13, { displayName: "" }),
    /账号名称不能为空/
  );
});

test("发送配置允许一个群关联多个直播间，读取时不回显原始 chat_id", async () => {
  const created = [];
  const service = createScheduleService({
    repository: {
      async listRooms() {
        return [
          { slot_index: 1, name: "吹风机直播间" },
          { slot_index: 2, name: "水泵直播间" },
        ];
      },
      async createScheduleSendConfig(config) {
        created.push(config);
        return { id: 9, name: config.name, chat_id: config.chatId, enabled: config.enabled };
      },
      async listScheduleSendConfigs() {
        return [{
          id: 9,
          name: "日常排班群",
          chat_id: "oc_example_1234",
          enabled: true,
          room_refs: [
            { slotIndex: 1, name: "吹风机直播间", productName: "吹风机", accountCount: 2 },
            { slotIndex: 2, name: "水泵直播间", productName: "水泵", accountCount: 1 },
          ],
        }];
      },
    },
  });

  const config = await service.createSendConfig({
    name: "日常排班群",
    chatId: "oc_example_1234",
    roomIds: [1, 2],
  });
  assert.deepEqual(created, [{
    name: "日常排班群",
    chatId: "oc_example_1234",
    roomIds: [1, 2],
    enabled: true,
  }]);
  assert.equal(config.chatIdMasked, "oc_****1234");
  assert.equal(Object.hasOwn(config, "chatId"), false);

  const [listed] = await service.listSendConfigs();
  assert.equal(listed.rooms.length, 2);
  assert.equal(listed.chatIdMasked, "oc_****1234");
});

test("新增和导入排班只能使用已配置的直播间与录用主播", async () => {
  const repository = {
    async findRoomByName(name) {
      return ["直播间 1", "直播间 2"].includes(name)
        ? { slot_index: name === "直播间 1" ? 1 : 2, name }
        : null;
    },
    async findStreamersByNames(names) {
      return names
        .filter((name) => name === "曾广钰")
        .map((name) => ({
          id: 1,
          name,
          room_ids: [1],
          is_active: true,
        }));
    },
    async findOverlap() {
      return null;
    },
    async createEntry(entry) {
      return {
        id: 1,
        schedule_date: entry.scheduleDate,
        room_name: entry.roomName,
        start_minute: entry.startMinute,
        end_minute: entry.endMinute,
        host_names: entry.hostNames,
        source: entry.source,
      };
    },
  };
  const service = createScheduleService({ repository });

  await assert.rejects(
    service.create({
      scheduleDate: "2026-06-23",
      roomName: "临时直播间",
      startMinute: 600,
      endMinute: 660,
      hostNames: ["曾广钰"],
      accountName: "大号",
    }),
    /请选择已配置的直播间/
  );
  await assert.rejects(
    service.create({
      scheduleDate: "2026-06-23",
      roomName: "直播间 1",
      startMinute: 600,
      endMinute: 660,
      hostNames: ["未录入主播"],
      accountName: "大号",
    }),
    /主播未录入或未录用\/已归档/
  );
  await assert.rejects(
    service.create({
      scheduleDate: "2026-06-23",
      roomName: "直播间 2",
      startMinute: 600,
      endMinute: 660,
      hostNames: ["曾广钰"],
      accountName: "大号",
    }),
    /主播不属于当前直播间/
  );
});

test("主播目录返回稳定 revision 与别名，已用于排班时禁止删除", async () => {
  const calls = [];
  const repository = {
    async listStreamers() {
      return [
        {
          id: 1,
          name: "曾广钰",
          room_ids: [1],
          room_names: ["直播间 1"],
          cooperation_status: "full_time",
          started_on: "2026-06-01",
          trial_started_on: null,
          notes: "主力",
          is_active: true,
          revision: 3,
          aliases: ["曾广钰"],
        },
      ];
    },
    async findStreamerByName(name) {
      return name === "重复主播"
        ? { id: 8, name, is_active: true }
        : null;
    },
    async listRooms() {
      return [
        { slot_index: 1, name: "直播间 1" },
        { slot_index: 2, name: "直播间 2" },
      ];
    },
    async createStreamer(streamer) {
      calls.push(["create", streamer]);
      return {
        id: 2,
        name: streamer.name,
        room_ids: streamer.roomIds,
        room_names: streamer.roomNames,
        cooperation_status: streamer.cooperationStatus,
        started_on: streamer.startedOn || null,
        trial_started_on: streamer.trialStartedOn || null,
        notes: streamer.notes,
        is_active: streamer.isActive,
        revision: 1,
        aliases: [streamer.name],
      };
    },
    async getStreamer(id) {
      return {
        id: Number(id),
        name: "曾广钰",
        room_ids: [1],
        room_names: ["直播间 1"],
        cooperation_status: "full_time",
        started_on: "2026-06-01",
        trial_started_on: null,
        notes: "主力",
        is_active: true,
        revision: 3,
        aliases: ["曾广钰"],
      };
    },
    async updateStreamer(id, streamer, expectedRevision) {
      calls.push(["update", Number(id), streamer, expectedRevision]);
      return {
        id: Number(id),
        name: streamer.name,
        room_ids: streamer.roomIds,
        room_names: streamer.roomNames,
        cooperation_status: streamer.cooperationStatus,
        started_on: streamer.startedOn || null,
        trial_started_on: streamer.trialStartedOn || null,
        notes: streamer.notes,
        is_active: streamer.isActive,
        revision: 4,
        aliases: ["曾广钰", streamer.name],
      };
    },
    async isStreamerUsed(id) {
      return Number(id) === 1;
    },
    async deleteStreamer(id, expectedRevision) {
      calls.push(["delete", Number(id), expectedRevision]);
      return { id: Number(id) };
    },
  };
  const service = createScheduleService({ repository });

  assert.deepEqual(await service.listStreamers(), [
    {
      id: 1,
      revision: 3,
      name: "曾广钰",
      roomIds: [1],
      roomNames: ["直播间 1"],
      cooperationStatus: "full_time",
      startedOn: "2026-06-01",
      trialStartedOn: "",
      notes: "主力",
      aliases: ["曾广钰"],
      isActive: true,
    },
  ]);
  assert.deepEqual(
    await service.createStreamer({ name: "卢家博", roomNames: ["直播间 2"] }),
    {
      id: 2,
      revision: 1,
      name: "卢家博",
      roomIds: [2],
      roomNames: ["直播间 2"],
      cooperationStatus: "full_time",
      startedOn: "",
      trialStartedOn: "",
      notes: "",
      aliases: ["卢家博"],
      isActive: true,
    }
  );
  assert.deepEqual(
    await service.createStreamer({
      name: "试播放弃",
      roomNames: ["直播间 2"],
      cooperationStatus: "trial_abandoned",
      isActive: true,
    }),
    {
      id: 2,
      revision: 1,
      name: "试播放弃",
      roomIds: [2],
      roomNames: ["直播间 2"],
      cooperationStatus: "trialing",
      startedOn: "",
      trialStartedOn: "",
      notes: "",
      aliases: ["试播放弃"],
      isActive: false,
    }
  );
  assert.deepEqual(
    await service.updateStreamer(1, {
      expectedRevision: 3,
      name: "曾广钰（主号）",
      roomNames: ["直播间 1"],
      cooperationStatus: "trial_converted_full_time",
      startedOn: "2026-06-10",
      trialStartedOn: "2026-06-01",
      notes: "试播通过",
    }),
    {
      id: 1,
      revision: 4,
      name: "曾广钰（主号）",
      roomIds: [1],
      roomNames: ["直播间 1"],
      cooperationStatus: "full_time",
      startedOn: "2026-06-10",
      trialStartedOn: "2026-06-01",
      notes: "试播通过",
      aliases: ["曾广钰", "曾广钰（主号）"],
      isActive: true,
    }
  );
  await assert.rejects(
    service.removeStreamer(1, { expectedRevision: 3 }),
    /请归档而不是删除/
  );
  assert.deepEqual(await service.removeStreamer(2, { expectedRevision: 1 }), { id: 2 });
  await assert.rejects(
    service.createStreamer({ name: "重复主播" }),
    /主播名称已存在/
  );
});

test("复制前一天会整体替换目标日期并保留班次内容", async () => {
  const calls = [];
  const repository = {
    async copyDay(sourceDate, targetDate) {
      calls.push([sourceDate, targetDate]);
      return [
        {
          id: 10,
          schedule_date: targetDate,
          room_name: "直播间 1",
          start_minute: 600,
          end_minute: 720,
          host_names: ["曾广钰"],
          account_name: "大号",
          operator_name: "陈豪",
          notes: "",
          source: "manual",
        },
      ];
    },
  };
  const service = createScheduleService({ repository });

  const result = await service.copyDay({
    sourceDate: "2026-06-22",
    targetDate: "2026-06-23",
  });

  assert.equal(result.count, 1);
  assert.equal(result.entries[0].scheduleDate, "2026-06-23");
  assert.deepEqual(calls[0], ["2026-06-22", "2026-06-23"]);
  await assert.rejects(
    service.copyDay({
      sourceDate: "2026-06-23",
      targetDate: "2026-06-23",
    }),
    /不能相同/
  );
});

test("复制上一周会整体替换目标周", async () => {
  const calls = [];
  const service = createScheduleService({
    repository: {
      async copyWeek(sourceStart, targetStart) {
        calls.push([sourceStart, targetStart]);
        return [
          {
            id: 1,
            schedule_date: targetStart,
            room_name: "直播间 1",
            start_minute: 600,
            end_minute: 660,
            host_names: [],
          },
        ];
      },
    },
  });

  const result = await service.copyWeek({
    sourceStart: "2026-06-15",
    targetStart: "2026-06-22",
  });

  assert.equal(result.count, 1);
  assert.deepEqual(calls[0], ["2026-06-15", "2026-06-22"]);
});

test("复制上一周只接受紧接的下一周作为目标", async () => {
  const service = createScheduleService({
    repository: {
      async copyWeek() {
        throw new Error("不应调用仓库");
      },
    },
  });

  await assert.rejects(
    () =>
      service.copyWeek({
        sourceStart: "2026-06-15",
        targetStart: "2026-06-23",
      }),
    /目标周必须紧接来源周/
  );
});

function lockedScheduleEntry(overrides = {}) {
  return {
    id: 1,
    revision: 1,
    schedule_date: "2026-08-04",
    room_id: 1,
    room_name: "直播间 1",
    start_minute: 600,
    end_minute: 720,
    host_names: ["曾广钰"],
    account_name: "大号",
    operator_name: "陈豪",
    notes: "",
    source: "manual",
    ...overrides,
  };
}

function scheduleInput(overrides = {}) {
  return {
    scheduleDate: "2026-08-04",
    roomName: "直播间 1",
    startMinute: 600,
    endMinute: 720,
    hostNames: ["曾广钰"],
    accountName: "大号",
    operatorName: "陈豪",
    ...overrides,
  };
}

test("计划开播后仍可补录缺失排班，但既有排班不能普通编辑或删除", async () => {
  const calls = [];
  const existing = lockedScheduleEntry();
  const service = createScheduleService({
    now: () => new Date("2026-08-04T02:00:00.000Z"),
    repository: {
      async listRooms() {
        return [{ slot_index: 1, name: "直播间 1" }];
      },
      async getEntry() {
        return existing;
      },
      async findOverlap() {
        return null;
      },
      async createEntry(entry) {
        calls.push("create");
        return lockedScheduleEntry({
          id: 2,
          schedule_date: entry.scheduleDate,
          room_name: entry.roomName,
          start_minute: entry.startMinute,
          end_minute: entry.endMinute,
          host_names: entry.hostNames,
          account_name: entry.accountName,
          operator_name: entry.operatorName,
          notes: entry.notes,
        });
      },
      async updateEntry() {
        calls.push("update");
      },
      async deleteEntry() {
        calls.push("delete");
      },
    },
  });

  for (const action of [
    () => service.update(1, { ...scheduleInput(), revision: 1 }),
    () => service.remove(1, { revision: 1 }),
  ]) {
    await assert.rejects(action, (error) => {
      assert.equal(error.status, 409);
      assert.match(error.message, /已开播，排班不可修改/);
      return true;
    });
  }

  const created = await service.create(
    scheduleInput({ startMinute: 720, endMinute: 840 })
  );
  assert.equal(created.id, 2);
  assert.equal(created.scheduleDate, "2026-08-04");
  assert.deepEqual(calls, ["create"]);
});

test("已开播且仅有空接播占位版本的排班可因请假取消，并将关联数据单归档为未开播", async () => {
  const entry = lockedScheduleEntry({ revision: 4 });
  const calls = [];
  const service = createScheduleService({
    now: () => new Date("2026-08-04T03:00:00.000Z"),
    repository: {
      async getEntry() {
        return entry;
      },
      async executeScheduleMutation(_scope, operation) {
        return operation({
          async getEntry() {
            return entry;
          },
          async listCancellationSheets() {
            return {
              liveSheets: [{
                id: 31,
                status: "needs_review",
                // Repository only reports metric versions containing metric data.
                // An empty continuation_recompute waiting for its predecessor is
                // not an actual live fact and must not block leave cancellation.
                metric_version_count: 0,
              }],
              qianchuanSheets: [{ id: 41, status: "pending" }],
            };
          },
          async cancelEntry(id, revision, reason) {
            calls.push(["cancel", id, revision, reason]);
            return {
              entry: {
                ...entry,
                revision: 5,
                cancelled_at: "2026-08-04T03:00:00.000Z",
                cancellation_reason: reason,
              },
              liveSheetIds: [31],
              qianchuanSheetIds: [41],
            };
          },
          async enqueueProjectionTasks(rows) {
            calls.push(["projection", rows.map((row) => Number(row.id))]);
            return [{ business_date: "2026-08-04", projection_type: "data_sheets", status: "pending" }];
          },
        });
      },
    },
  });

  const result = await service.cancel(entry.id, { revision: 4 });

  assert.equal(result.reason, "请假取消");
  assert.equal(result.entry.cancellationReason, "请假取消");
  assert.deepEqual(result.liveSheetIds, [31]);
  assert.deepEqual(result.qianchuanSheetIds, [41]);
  assert.equal(result.projection.code, "PROJECTION_PENDING");
  assert.deepEqual(calls, [
    ["cancel", 1, 4, "请假取消"],
    ["projection", [1, 1]],
  ]);
});

test("已有实际直播事实的已开播排班请假取消后统一冻结父子数据单", async () => {
  const entry = lockedScheduleEntry({ revision: 4 });
  const calls = [];
  const service = createScheduleService({
    now: () => new Date("2026-08-04T03:00:00.000Z"),
    repository: {
      async getEntry() {
        return entry;
      },
      async executeScheduleMutation(_scope, operation) {
        return operation({
          async getEntry() {
            return entry;
          },
          async listCancellationSheets() {
            return {
              liveSheets: [{ id: 31, status: "completed", actual_context: { end_minute: 660 } }],
              qianchuanSheets: [],
            };
          },
          async cancelEntry(id, revision, reason) {
            calls.push(["cancel", id, revision, reason]);
            return {
              entry: { ...entry, revision: 5, cancelled_at: "2026-08-04T03:00:00.000Z" },
              liveSheetIds: [31],
              qianchuanSheetIds: [41],
            };
          },
          async enqueueProjectionTasks(rows) {
            calls.push(["projection", rows.map((row) => Number(row.id))]);
            return [];
          },
        });
      },
    },
  });

  const result = await service.cancel(entry.id, { revision: 4 });

  assert.deepEqual(result.liveSheetIds, [31]);
  assert.deepEqual(result.qianchuanSheetIds, [41]);
  assert.deepEqual(calls, [
    ["cancel", 1, 4, "请假取消"],
    ["projection", [1, 1]],
  ]);
});

test("批量操作允许只新增漏排班，但仍拒绝变更已开播排班", async () => {
  const locked = lockedScheduleEntry();
  const service = createScheduleService({
    now: () => new Date("2026-08-04T02:00:00.000Z"),
    repository: {
      async listRooms() {
        return [{ slot_index: 1, name: "直播间 1" }];
      },
      async getEntry() {
        return locked;
      },
      async applyOperations(input) {
        return {
          updated: [],
          created: input.creates.map((entry, index) =>
            lockedScheduleEntry({
              id: index + 2,
              schedule_date: entry.scheduleDate,
              room_name: entry.roomName,
              start_minute: entry.startMinute,
              end_minute: entry.endMinute,
              host_names: entry.hostNames,
              account_name: entry.accountName,
              operator_name: entry.operatorName,
              notes: entry.notes,
            })
          ),
          deleted: [],
        };
      },
    },
  });

  const result = await service.applyOperations({
    creates: [scheduleInput({ startMinute: 720, endMinute: 840 })],
  });
  assert.equal(result.created.length, 1);

  await assert.rejects(
    service.applyOperations({
      updates: [{ ...scheduleInput(), id: 1, revision: 1 }],
      creates: [scheduleInput({ startMinute: 720, endMinute: 840 })],
    }),
    /已开播，排班不可修改/
  );
});

test("批量、导入与复制遇到已开播场次时整体拒绝", async () => {
  const calls = [];
  const locked = lockedScheduleEntry();
  const service = createScheduleService({
    now: () => new Date("2026-08-04T02:00:00.000Z"),
    repository: {
      async listRooms() {
        return [{ slot_index: 1, name: "直播间 1" }];
      },
      async getEntry() {
        return locked;
      },
      async listEntries(date) {
        return date === "2026-08-04" ? [locked] : [lockedScheduleEntry({ schedule_date: date })];
      },
      async applyOperations() {
        calls.push("operations");
      },
      async replaceGroups() {
        calls.push("import");
      },
      async copyDay() {
        calls.push("copy-day");
      },
      async copyWeek() {
        calls.push("copy-week");
      },
    },
  });

  await assert.rejects(
    service.importGroups([
      {
        scheduleDate: "2026-08-04",
        roomName: "直播间 1",
        entries: [
          {
            startMinute: 720,
            endMinute: 840,
            hostNames: ["曾广钰"],
            accountName: "大号",
            operatorName: "陈豪",
          },
        ],
      },
    ]),
    /已开播，排班不可修改/
  );
  await assert.rejects(
    service.copyDay({ sourceDate: "2026-08-03", targetDate: "2026-08-04" }),
    /已开播，排班不可修改/
  );
  await assert.rejects(
    service.copyWeek({ sourceStart: "2026-07-28", targetStart: "2026-08-04" }),
    /已开播，排班不可修改/
  );

  assert.deepEqual(calls, []);
});
