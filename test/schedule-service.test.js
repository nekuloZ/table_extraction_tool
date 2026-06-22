const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createScheduleService,
} = require("../src/services/schedule-service");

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
    hostNames: "曾广钰 / 卢家博",
    accountName: "大号",
    operatorName: "陈豪",
  });

  assert.deepEqual(saved.hostNames, ["曾广钰", "卢家博"]);
  assert.equal(created[0].source, "manual");
  await assert.rejects(
    service.create({
      scheduleDate: "2026-06-22",
      roomName: "华强北1号直播间",
      startMinute: 900,
      endMinute: 1020,
    }),
    /重叠排班/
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
    }),
    /至少 30 分钟/
  );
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

test("直播间固定返回五列并支持改名", async () => {
  const renamed = [];
  const service = createScheduleService({
    repository: {
      async listRooms() {
        return Array.from({ length: 5 }, (_, index) => ({
          slot_index: index + 1,
          name: `直播间 ${index + 1}`,
        }));
      },
      async findRoomByName(name) {
        return name === "已存在直播间" ? { slot_index: 2 } : null;
      },
      async renameRoom(slotIndex, name) {
        renamed.push([slotIndex, name]);
        return { slot_index: slotIndex, name };
      },
    },
  });

  const rooms = await service.listRooms();
  assert.equal(rooms.length, 5);
  assert.deepEqual(rooms[0], { slotIndex: 1, name: "直播间 1" });

  const room = await service.renameRoom(3, "华强北3号直播间");
  assert.deepEqual(room, {
    slotIndex: 3,
    name: "华强北3号直播间",
  });
  assert.deepEqual(renamed[0], [3, "华强北3号直播间"]);

  await assert.rejects(
    service.renameRoom(3, "已存在直播间"),
    /名称已被使用/
  );
});
