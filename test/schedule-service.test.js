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

test("服务启动时把直播和千川数据单同步接入排班服务", () => {
  const serverSource = fs.readFileSync(
    path.join(__dirname, "..", "server.js"),
    "utf8"
  );

  assert.match(serverSource, /syncDataSheets:\s*async/);
  assert.match(serverSource, /await liveDataSheetService\.ensureDay\(date\)/);
  assert.match(serverSource, /await qianchuanDataSheetService\.ensureDay\(date\)/);
});

test("一条排班只能有一位主播且必须填写账号", async () => {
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
      endMinute: 960,
      hostNames: "曾广钰 / 卢家博",
      accountName: "大号",
    }),
    /一条排班只能选择一位主播/
  );
  await assert.rejects(
    service.create({
      scheduleDate: "2026-06-22",
      roomName: "华强北1号直播间",
      startMinute: 840,
      endMinute: 960,
      hostNames: "曾广钰",
    }),
    /请选择直播账号/
  );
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
      async listWeekEntries(startDate, endDate, roomName) {
        calls.push([startDate, endDate, roomName]);
        return [
          {
            id: 1,
            schedule_date: "2026-06-21",
            room_name: roomName,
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
    "直播间 1",
  ]);
});

test("月视图按最多 42 天范围读取指定直播间排班", async () => {
  const calls = [];
  const service = createScheduleService({
    repository: {
      async findRoomByName(name) {
        return { slot_index: 1, name };
      },
      async listWeekEntries(startDate, endDate, roomName) {
        calls.push([startDate, endDate, roomName]);
        return [
          {
            id: 2,
            schedule_date: "2026-07-01",
            room_name: roomName,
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
  assert.deepEqual(calls[0], ["2026-06-29", "2026-08-10", "直播间 1"]);
  await assert.rejects(
    service.listRange("2026-06-01", "2026-07-14", "直播间 1"),
    /最多读取 42 天/
  );
});

test("发送当天排班到飞书时按开始日期筛选并保留跨日完整时段", async () => {
  const sent = [];
  const service = createScheduleService({
    repository: {
      async listEntries(date) {
        assert.equal(date, "2026-06-29");
        return [
          {
            id: 1,
            schedule_date: "2026-06-29",
            room_name: "直播间 1",
            start_minute: 1260,
            end_minute: 1500,
            host_names: ["曾广钰"],
            account_name: "大号",
            operator_name: "陈豪",
            operator_handoff_minute: 1380,
            handoff_operator_name: "陈欣怡",
          },
          {
            id: 2,
            schedule_date: "2026-06-29",
            room_name: "直播间 1",
            start_minute: 600,
            end_minute: 720,
            host_names: ["卢家博"],
            account_name: "小号",
            operator_name: "陈欣怡",
            notes: "重点场",
          },
        ];
      },
    },
    larkMessenger: {
      async sendInteractiveMessage(payload) {
        sent.push(payload);
        return {
          chatId: "oc_test",
          receiveIdType: "chat_id",
          messageId: "om_test",
        };
      },
    },
  });

  const result = await service.shareDay({
    date: "2026-06-29",
    target: { chatId: "oc_test" },
  });

  assert.equal(result.count, 2);
  assert.equal(result.messageId, "om_test");
  assert.equal(sent[0].card.header.title.content, "2026-06-29 直播排班");
  assert.ok(
    sent[0].card.elements.some((element) => element.tag === "column_set")
  );
  assert.ok(
    collectColumnWeights(sent[0].card).every((weight) =>
      Number.isInteger(weight)
    )
  );
  const cardText = collectCardText(sent[0].card);
  assert.match(cardText, /共 2 场 · 1 个直播间/);
  assert.match(cardText, /\*\*中控值班\*\*/);
  assert.match(cardText, /早班 陈豪 · 10:00-17:30/);
  assert.match(cardText, /晚班 陈欣怡 · 17:30-次日01:00/);
  assert.match(cardText, /\*\*时段\*\*/);
  assert.doesNotMatch(cardText, /运营：/);
  assert.match(result.text, /2026-06-29 直播排班/);
  assert.match(result.text, /【直播间 1】/);
  assert.match(result.text, /21:00-次日01:00 主播：曾广钰/);
  assert.match(result.text, /中控值班：早班 陈豪 · 10:00-17:30；晚班 陈欣怡 · 17:30-次日01:00/);
  assert.doesNotMatch(result.text, /接上日/);
  assert.match(result.text, /10:00-12:00 主播：卢家博/);
  assert.match(result.text, /账号：小号/);
  assert.match(result.text, /备注：重点场/);
  assert.doesNotMatch(result.text, /运营：/);
});

test("发送飞书排班优先使用已保存的中控人工调整", async () => {
  const sent = [];
  const service = createScheduleService({
    repository: {
      async listEntries() {
        return [{
          id: 1,
          schedule_date: "2026-08-05",
          room_name: "水泵直播间",
          start_minute: 420,
          end_minute: 1470,
          host_names: ["kimi"],
          account_name: "大号",
        }];
      },
      async listControlShiftSnapshots() {
        return [{
          schedule_date: "2026-08-05",
          start_minute: 420,
          handoff_minute: 945,
          end_minute: 1470,
          early_operator: "陈豪",
          late_operator: "陈欣怡",
        }];
      },
      async listControlShiftOverrides() {
        return [{
          schedule_date: "2026-08-05",
          start_minute: 480,
          handoff_minute: 960,
          end_minute: 1500,
          early_operator: "刘洋",
          late_operator: "陈豪",
        }];
      },
    },
    larkMessenger: {
      async sendInteractiveMessage(payload) {
        sent.push(payload);
        return { chatId: "oc_pump", messageId: "om_override" };
      },
    },
  });

  const result = await service.shareDay({
    date: "2026-08-05",
    target: { chatId: "oc_pump" },
  });

  assert.equal(result.controlShift.isManual, true);
  assert.match(result.text, /中控值班：早班 刘洋 · 08:00-16:00；晚班 陈豪 · 16:00-次日01:00/);
  assert.match(collectCardText(sent[0].card), /早班 刘洋 · 08:00-16:00/);
  assert.doesNotMatch(collectCardText(sent[0].card), /陈欣怡/);
});

test("发送当天排班到飞书时按直播间群配置分开发送", async () => {
  const sent = [];
  const service = createScheduleService({
    repository: {
      async listEntries(date) {
        assert.equal(date, "2026-07-03");
        return [
          {
            id: 1,
            schedule_date: "2026-07-03",
            room_name: "吹风机直播间",
            start_minute: 480,
            end_minute: 720,
            host_names: ["施雨楠"],
            account_name: "小号",
            operator_name: "陈豪",
          },
          {
            id: 2,
            schedule_date: "2026-07-03",
            room_name: "水泵直播间",
            start_minute: 600,
            end_minute: 840,
            host_names: ["刘洋"],
            account_name: "大号",
            operator_name: "陈欣怡",
          },
        ];
      },
    },
    scheduleRoomTargets: {
      "吹风机直播间": { chatId: "oc_blower" },
      "水泵直播间": { chatId: "oc_pump" },
    },
    larkMessenger: {
      async sendInteractiveMessage(payload) {
        sent.push(payload);
        return {
          chatId: payload.chatId,
          receiveIdType: payload.receiveIdType || "chat_id",
          messageId: `om_${sent.length}`,
        };
      },
    },
  });

  const result = await service.shareDay({ date: "2026-07-03" });

  assert.equal(result.count, 2);
  assert.equal(result.sentCount, 2);
  assert.deepEqual(
    sent.map((item) => item.chatId),
    ["oc_blower", "oc_pump"]
  );
  assert.deepEqual(
    result.deliveries.map((item) => item.rooms),
    [["吹风机直播间"], ["水泵直播间"]]
  );
  const blowerCardText = collectCardText(sent[0].card);
  const pumpCardText = collectCardText(sent[1].card);
  assert.match(blowerCardText, /吹风机直播间/);
  assert.doesNotMatch(blowerCardText, /水泵直播间/);
  assert.match(pumpCardText, /水泵直播间/);
  assert.doesNotMatch(pumpCardText, /吹风机直播间/);
});

test("发送当天排班到飞书时可只发送当前直播间", async () => {
  const sent = [];
  const service = createScheduleService({
    repository: {
      async listEntries(date) {
        assert.equal(date, "2026-07-03");
        return [
          {
            id: 1,
            schedule_date: "2026-07-03",
            room_name: "吹风机直播间",
            start_minute: 480,
            end_minute: 720,
            host_names: ["施雨楠"],
            account_name: "小号",
            operator_name: "陈豪",
          },
          {
            id: 2,
            schedule_date: "2026-07-03",
            room_name: "水泵直播间",
            start_minute: 600,
            end_minute: 840,
            host_names: ["刘洋"],
            account_name: "大号",
            operator_name: "陈欣怡",
          },
        ];
      },
    },
    larkMessenger: {
      async sendInteractiveMessage(payload) {
        sent.push(payload);
        return {
          chatId: payload.chatId,
          receiveIdType: payload.receiveIdType || "chat_id",
          messageId: "om_room",
        };
      },
    },
  });

  const result = await service.shareDay({
    date: "2026-07-03",
    roomName: "水泵直播间",
    target: { chatId: "oc_pump" },
  });

  assert.equal(result.count, 1);
  assert.equal(result.roomName, "水泵直播间");
  assert.equal(result.sentCount, 1);
  assert.equal(sent[0].chatId, "oc_pump");
  const cardText = collectCardText(sent[0].card);
  assert.match(cardText, /水泵直播间/);
  assert.doesNotMatch(cardText, /吹风机直播间/);
});

test("撤回本次飞书排班时逐条保留成功和失败结果", async () => {
  const revoked = [];
  const service = createScheduleService({
    repository: {},
    larkMessenger: {
      async revokeMessage({ messageId }) {
        revoked.push(messageId);
        if (messageId === "om_failed") {
          throw new Error("飞书消息撤回失败：已超过撤回时限");
        }
        return { ok: true, messageId };
      },
    },
  });

  const result = await service.revokeSharedDay({
    deliveries: [
      {
        messageId: "om_ok",
        rooms: ["吹风机直播间"],
        target: { chatId: "oc_blower", receiveIdType: "chat_id" },
      },
      {
        messageId: "om_failed",
        rooms: ["水泵直播间"],
        target: { chatId: "oc_pump", receiveIdType: "chat_id" },
      },
      { messageId: "om_ok", rooms: ["重复消息"] },
    ],
  });

  assert.deepEqual(revoked, ["om_ok", "om_failed"]);
  assert.equal(result.requestedCount, 2);
  assert.equal(result.revokedCount, 1);
  assert.equal(result.failedCount, 1);
  assert.deepEqual(
    result.deliveries.map((delivery) => [delivery.messageId, delivery.status]),
    [
      ["om_ok", "revoked"],
      ["om_failed", "failed"],
    ]
  );
  assert.equal(result.deliveries[1].rooms[0], "水泵直播间");
  assert.match(result.deliveries[1].error, /已超过撤回时限/);
});

test("撤回飞书排班缺少本次消息回执时拒绝请求", async () => {
  const service = createScheduleService({
    repository: {},
    larkMessenger: { async revokeMessage() {} },
  });

  await assert.rejects(() => service.revokeSharedDay({ deliveries: [] }), /缺少本次发送/);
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

  assert.deepEqual(calls[0], ["2026-07-01", "2026-08-01", "水泵直播间"]);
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

  assert.deepEqual(calls[0], ["2026-07-03", "2026-07-06", ""]);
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
            context_overridden: true,
            status: "completed",
          },
          {
            schedule_entry_id: 101,
            segment_no: 2,
            start_minute: 1410,
            end_minute: 1530,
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
  const comparison = workbook.getWorksheet("计划实际对照");
  const controlShift = workbook.getWorksheet("中控日班");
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

test("直播间固定返回五列并支持改名", async () => {
  const renamed = [];
  const service = createScheduleService({
    repository: {
      async listRooms() {
        return Array.from({ length: 5 }, (_, index) => ({
          slot_index: index + 1,
          name: `直播间 ${index + 1}`,
          lark_chat_id: index === 0 ? "oc_room_1" : "",
          account_names: index === 0 ? ["大号", "小号", "小小号"] : [],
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
          lark_chat_id: patch.larkChatId || "",
          account_names: patch.accountNames || [],
        };
      },
    },
  });

  const rooms = await service.listRooms();
  assert.equal(rooms.length, 5);
  assert.deepEqual(rooms[0], {
    slotIndex: 1,
    name: "直播间 1",
    larkChatId: "oc_room_1",
    accountNames: ["大号", "小号", "小小号"],
  });

  const room = await service.renameRoom(3, "华强北3号直播间");
  assert.deepEqual(room, {
    slotIndex: 3,
    name: "华强北3号直播间",
    larkChatId: "",
    accountNames: [],
  });
  assert.deepEqual(renamed[0], [3, { name: "华强北3号直播间" }]);

  const roomWithChat = await service.renameRoom(3, { larkChatId: "oc_room_3" });
  assert.deepEqual(roomWithChat, {
    slotIndex: 3,
    name: "直播间 3",
    larkChatId: "oc_room_3",
    accountNames: [],
  });
  assert.deepEqual(renamed[1], [3, { larkChatId: "oc_room_3" }]);

  const roomWithAccounts = await service.renameRoom(3, {
    accountNames: [" 大号 ", "小号", "大号", "小小号"],
  });
  assert.deepEqual(roomWithAccounts, {
    slotIndex: 3,
    name: "直播间 3",
    larkChatId: "",
    accountNames: ["大号", "小号", "小小号"],
  });
  assert.deepEqual(renamed[2], [
    3,
    { accountNames: ["大号", "小号", "小小号"] },
  ]);

  await assert.rejects(
    service.renameRoom(3, "已存在直播间"),
    /名称已被使用/
  );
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
          room_names: ["直播间 1"],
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

test("主播支持增删改查，已用于排班时禁止删除", async () => {
  const calls = [];
  const repository = {
    async listStreamers() {
      return [
        {
          id: 1,
          name: "曾广钰",
          room_names: ["直播间 1"],
          cooperation_status: "full_time",
          started_on: "2026-06-01",
          trial_started_on: null,
          notes: "主力",
          is_active: true,
        },
      ];
    },
    async findStreamerByName(name) {
      return name === "重复主播"
        ? { id: 8, name, is_active: true }
        : null;
    },
    async createStreamer(streamer) {
      calls.push(["create", streamer]);
      return {
        id: 2,
        name: streamer.name,
        room_names: streamer.roomNames,
        cooperation_status: streamer.cooperationStatus,
        started_on: streamer.startedOn || null,
        trial_started_on: streamer.trialStartedOn || null,
        notes: streamer.notes,
        is_active: streamer.isActive,
      };
    },
    async getStreamer(id) {
      return {
        id: Number(id),
        name: "曾广钰",
        room_names: ["直播间 1"],
        cooperation_status: "full_time",
        started_on: "2026-06-01",
        trial_started_on: null,
        notes: "主力",
        is_active: true,
      };
    },
    async updateStreamer(id, streamer, previousName) {
      calls.push(["update", Number(id), streamer, previousName]);
      return {
        id: Number(id),
        name: streamer.name,
        room_names: streamer.roomNames,
        cooperation_status: streamer.cooperationStatus,
        started_on: streamer.startedOn || null,
        trial_started_on: streamer.trialStartedOn || null,
        notes: streamer.notes,
        is_active: streamer.isActive,
      };
    },
    async isStreamerUsed(id) {
      return Number(id) === 1;
    },
    async deleteStreamer(id) {
      calls.push(["delete", Number(id)]);
      return { id: Number(id) };
    },
  };
  const service = createScheduleService({ repository });

  assert.deepEqual(await service.listStreamers(), [
    {
      id: 1,
      name: "曾广钰",
      roomNames: ["直播间 1"],
      cooperationStatus: "full_time",
      startedOn: "2026-06-01",
      trialStartedOn: "",
      notes: "主力",
      isActive: true,
    },
  ]);
  assert.deepEqual(
    await service.createStreamer({ name: "卢家博", roomNames: ["直播间 2"] }),
    {
      id: 2,
      name: "卢家博",
      roomNames: ["直播间 2"],
      cooperationStatus: "full_time",
      startedOn: "",
      trialStartedOn: "",
      notes: "",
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
      name: "试播放弃",
      roomNames: ["直播间 2"],
      cooperationStatus: "trialing",
      startedOn: "",
      trialStartedOn: "",
      notes: "",
      isActive: false,
    }
  );
  assert.deepEqual(
    await service.updateStreamer(1, {
      name: "曾广钰（主号）",
      roomNames: ["直播间 1"],
      cooperationStatus: "trial_converted_full_time",
      startedOn: "2026-06-10",
      trialStartedOn: "2026-06-01",
      notes: "试播通过",
      isActive: false,
    }),
    {
      id: 1,
      name: "曾广钰（主号）",
      roomNames: ["直播间 1"],
      cooperationStatus: "full_time",
      startedOn: "2026-06-10",
      trialStartedOn: "2026-06-01",
      notes: "试播通过",
      isActive: false,
    }
  );
  await assert.rejects(service.removeStreamer(1), /请归档而不是删除/);
  assert.deepEqual(await service.removeStreamer(2), { id: 2 });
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
    () => service.update(1, scheduleInput()),
    () => service.remove(1),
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

test("批量操作允许只新增漏排班，但仍拒绝变更已开播排班", async () => {
  const locked = lockedScheduleEntry();
  const service = createScheduleService({
    now: () => new Date("2026-08-04T02:00:00.000Z"),
    repository: {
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
