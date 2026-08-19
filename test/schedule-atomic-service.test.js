const assert = require("node:assert/strict");
const test = require("node:test");

const { createScheduleService } = require("../src/services/schedule-service");

function scheduleInput(overrides = {}) {
  return {
    scheduleDate: "2026-08-18",
    roomName: "直播间 1",
    startMinute: 600,
    endMinute: 720,
    hostNames: ["主播 A"],
    accountName: "大号",
    ...overrides,
  };
}

function rowFromEntry(entry, overrides = {}) {
  return {
    id: 701,
    revision: 1,
    schedule_date: entry.scheduleDate,
    room_id: entry.roomId,
    room_name: entry.roomName,
    room_name_snapshot: entry.roomNameSnapshot,
    start_minute: entry.startMinute,
    end_minute: entry.endMinute,
    host_names: entry.hostNames,
    account_name: entry.accountName,
    notes: entry.notes,
    source: entry.source,
    ...overrides,
  };
}

test("原子排班写入在同一命令边界校验冲突、写入事实并标记投影待处理", async () => {
  const calls = [];
  const repository = {
    async findRoomByName(name) {
      return { slot_index: 1, name };
    },
    async executeScheduleMutation(options, operation) {
      calls.push(["scope", options]);
      return operation({
        async findOverlap(entry) {
          calls.push(["overlap", entry.roomId]);
          return null;
        },
        async createEntry(entry) {
          calls.push(["create", entry.roomId, entry.roomNameSnapshot]);
          return rowFromEntry(entry, { id: 702 });
        },
        async enqueueProjectionTasks(entries) {
          calls.push(["enqueue", entries.map((entry) => entry.id)]);
          return [
            { business_date: "2026-08-18", projection_type: "live", generation: 1 },
            { business_date: "2026-08-18", projection_type: "qianchuan", generation: 1 },
          ];
        },
      });
    },
  };
  const service = createScheduleService({
    repository,
    syncDataSheets: async () => {
      throw new Error("原子写入不能直接同步数据单");
    },
  });

  const created = await service.create(scheduleInput());

  assert.equal(created.id, 702);
  assert.equal(created.roomId, 1);
  assert.equal(created.roomNameSnapshot, "直播间 1");
  assert.equal(created.projection.code, "PROJECTION_PENDING");
  assert.deepEqual(created.projection.tasks, [
    {
      businessDate: "2026-08-18",
      projectionType: "live",
      generation: 1,
      status: "pending",
      code: "PROJECTION_PENDING",
      attemptCount: 0,
    },
    {
      businessDate: "2026-08-18",
      projectionType: "qianchuan",
      generation: 1,
      status: "pending",
      code: "PROJECTION_PENDING",
      attemptCount: 0,
    },
  ]);
  assert.deepEqual(calls.map((call) => call[0]), ["scope", "overlap", "create", "enqueue"]);
});

test("原子排班更新与删除需要 revision，并将陈旧版本转为稳定冲突码", async () => {
  const existing = rowFromEntry(scheduleInput({ roomId: 1 }), { id: 703, revision: 4 });
  const repository = {
    async findRoomByName(name) {
      return { slot_index: 1, name };
    },
    async getEntry() {
      return existing;
    },
    async executeScheduleMutation(_options, operation) {
      return operation({
        async getEntry() {
          return existing;
        },
        async findOverlap() {
          return null;
        },
        async updateEntry() {
          return null;
        },
      });
    },
  };
  const service = createScheduleService({
    repository,
    now: () => new Date("2026-08-01T00:00:00.000Z"),
  });

  await assert.rejects(
    service.update(703, scheduleInput()),
    (error) => error.status === 409 && error.code === "REVISION_CONFLICT"
  );
  await assert.rejects(
    service.update(703, { ...scheduleInput(), revision: 4 }),
    (error) => error.status === 409 && error.code === "REVISION_CONFLICT"
  );
  await assert.rejects(
    service.remove(703),
    (error) => error.status === 409 && error.code === "REVISION_CONFLICT"
  );
});

test("原子导入在范围锁内重读整组、替换事实并入队受影响日期", async () => {
  const calls = [];
  const input = scheduleInput({
    scheduleDate: "2026-08-18",
    startMinute: 720,
    endMinute: 840,
  });
  const repository = {
    async findRoomByName(name) {
      return { slot_index: 1, name };
    },
    async executeScheduleMutation(options, operation) {
      calls.push(["scope", options.entries.length]);
      return operation({
        async listEntries() {
          calls.push(["read-group"]);
          return [rowFromEntry(input, { id: 711 })];
        },
        async replaceGroup(group) {
          calls.push(["replace", group.roomId, group.entries.length]);
          return { rows: [rowFromEntry(group.entries[0], { id: 712 })] };
        },
        async enqueueProjectionTasks(entries) {
          calls.push(["enqueue", entries.map((entry) => entry.id)]);
          return [];
        },
      });
    },
  };
  const service = createScheduleService({
    repository,
    now: () => new Date("2026-08-01T00:00:00.000Z"),
    syncDataSheets: async () => {
      throw new Error("原子导入不能直接同步数据单");
    },
  });

  const imported = await service.importGroups([
    {
      scheduleDate: input.scheduleDate,
      roomName: input.roomName,
      entries: [input],
    },
  ]);

  assert.deepEqual(imported, [
    { scheduleDate: "2026-08-18", roomName: "直播间 1", count: 1 },
  ]);
  assert.deepEqual(calls.map((call) => call[0]), [
    "scope",
    "read-group",
    "replace",
    "enqueue",
  ]);
});

test("原子导入对 1、50、500 条输入保持有界的目录查询次数", async () => {
  for (const count of [1, 50, 500]) {
    const calls = [];
    const repository = {
      async listRooms() {
        calls.push("rooms");
        return [{ slot_index: 1, name: "直播间 1" }];
      },
      async findStreamersByNames(names) {
        calls.push(["streamers", names.length]);
        return [{ id: 1, name: "主播 A", is_active: true, room_names: ["直播间 1"] }];
      },
      async executeScheduleMutation(_options, operation) {
        return operation({
          async listEntries() {
            return [];
          },
          async replaceGroup(group) {
            return { rows: group.entries.map((entry, index) => rowFromEntry(entry, { id: index + 1 })) };
          },
          async enqueueProjectionTasks() {
            return [];
          },
        });
      },
    };
    const service = createScheduleService({
      repository,
      now: () => new Date("2026-08-01T00:00:00.000Z"),
    });
    const groups = Array.from({ length: count }, (_, index) => {
      const date = new Date("2026-08-18T12:00:00Z");
      date.setUTCDate(date.getUTCDate() + index);
      const scheduleDate = date.toISOString().slice(0, 10);
      return {
        scheduleDate,
        roomName: "直播间 1",
        entries: [scheduleInput({ scheduleDate })],
      };
    });

    await service.importGroups(groups);
    assert.deepEqual(calls, ["rooms", ["streamers", 1]]);
  }
});

test("原子复制按全部直播间日期范围锁定，替换目标日并让投影保持待处理", async () => {
  const source = rowFromEntry(
    {
      ...scheduleInput({ scheduleDate: "2026-08-18" }),
      roomId: 1,
      roomNameSnapshot: "直播间 1",
    },
    { id: 721 }
  );
  const calls = [];
  const repository = {
    async listRooms() {
      return [
        { slot_index: 1, name: "直播间 1" },
        { slot_index: 2, name: "直播间 2" },
      ];
    },
    async executeScheduleMutation(options, operation) {
      calls.push(["scope", options.entries.length]);
      return operation({
        async listEntries(date) {
          calls.push(["read", date]);
          return date === "2026-08-18" ? [source] : [];
        },
        async deleteEntriesForDate(date) {
          calls.push(["delete", date]);
          return [];
        },
        async createEntry(entry) {
          calls.push(["create", entry.scheduleDate, entry.roomId]);
          return rowFromEntry(entry, { id: 722 });
        },
        async enqueueProjectionTasks(entries) {
          calls.push(["enqueue", entries.map((entry) => entry.id)]);
          return [
            { business_date: "2026-08-19", projection_type: "live", generation: 3 },
          ];
        },
      });
    },
  };
  const service = createScheduleService({
    repository,
    now: () => new Date("2026-08-01T00:00:00.000Z"),
  });

  const copied = await service.copyDay({
    sourceDate: "2026-08-18",
    targetDate: "2026-08-19",
  });

  assert.equal(copied.count, 1);
  assert.equal(copied.entries[0].scheduleDate, "2026-08-19");
  assert.equal(copied.projection.code, "PROJECTION_PENDING");
  assert.deepEqual(copied.projection.tasks, [
    {
      businessDate: "2026-08-19",
      projectionType: "live",
      generation: 3,
      status: "pending",
      code: "PROJECTION_PENDING",
      attemptCount: 0,
    },
  ]);
  assert.deepEqual(calls, [
    ["scope", 4],
    ["read", "2026-08-18"],
    ["read", "2026-08-19"],
    ["delete", "2026-08-19"],
    ["create", "2026-08-19", 1],
    ["enqueue", [722]],
  ]);
});

test("原子整周复制锁住源周与目标周，并拒绝空来源而不改目标周", async () => {
  const calls = [];
  const repository = {
    async listRooms() {
      return [{ slot_index: 1, name: "直播间 1" }];
    },
    async executeScheduleMutation(options, operation) {
      calls.push(["scope", options.entries.length]);
      return operation({
        async listEntries(date) {
          calls.push(["read", date]);
          return [];
        },
        async deleteEntriesForDate() {
          throw new Error("空来源不能删除目标周");
        },
      });
    },
  };
  const service = createScheduleService({
    repository,
    now: () => new Date("2026-08-01T00:00:00.000Z"),
  });

  await assert.rejects(
    service.copyWeek({ sourceStart: "2026-08-17", targetStart: "2026-08-24" }),
    /上一周没有可复制的排班/
  );
  assert.deepEqual(calls, [
    ["scope", 14],
    ["read", "2026-08-17"],
    ["read", "2026-08-24"],
    ["read", "2026-08-18"],
    ["read", "2026-08-25"],
    ["read", "2026-08-19"],
    ["read", "2026-08-26"],
    ["read", "2026-08-20"],
    ["read", "2026-08-27"],
    ["read", "2026-08-21"],
    ["read", "2026-08-28"],
    ["read", "2026-08-22"],
    ["read", "2026-08-29"],
    ["read", "2026-08-23"],
    ["read", "2026-08-30"],
  ]);
});
