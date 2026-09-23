const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createScheduleService,
  serializeEntry,
} = require("../src/services/schedule-service");
const {
  createScheduleStreamerRepository,
} = require("../src/db/repositories/schedule-streamer-repository");

test("归档预览按上海计划开始时刻筛选未开始场次", async () => {
  let futureEntriesQuery = null;
  const client = {
    release(){},
    async query(statement, params = []) {
      if (statement.includes("FROM schedule_streamers streamer")) {
        return { rows: [{ id: 7, name: "Alicia", room_ids: [1],is_active:true,cooperation_status:"part_time",revision:2 }] };
      }
      if (statement.includes("FROM schedule_entries")) {
        futureEntriesQuery = { statement, params };
        return { rows: [] };
      }
      if(statement.includes('FROM schedule_streamer_cooperation_periods'))return {rows:[{id:10,streamerId:7,state:'open',legacyUnverified:false,startDate:'2026-08-01',endDate:null}]};
      if(statement.includes('FROM schedule_streamer_stage_periods'))return {rows:[{id:20,streamerId:7,cooperationId:10,stage:'part_time',state:'open',legacyUnverified:false,startDate:'2026-08-01',endDate:null}]};
      if(statement.includes('FROM live_data_sheets') || ['BEGIN','COMMIT','ROLLBACK','SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY'].includes(statement))return {rows:[]};
      throw new Error(`unexpected SQL: ${statement}`);
    },
  };
  const repository=createScheduleStreamerRepository({async connect(){return client;}});
  const futureFrom = new Date("2026-08-20T01:00:00.000Z");

  await repository.previewArchiveStreamer(7, {cooperationId:10,endDate:'2026-08-20'}, { futureFrom });

  assert.match(
    futureEntriesQuery.statement,
    /schedule_date \+ start_minute \* INTERVAL '1 minute'[\s\S]*?AT TIME ZONE 'Asia\/Shanghai' > \$2::timestamptz/
  );
  assert.equal(futureEntriesQuery.params[0], 7);
  assert.equal(futureEntriesQuery.params[1], futureFrom);
});

test("新排班按 streamerId 写入稳定关系，同时保留名称快照", async () => {
  const created = [];
  const service = createScheduleService({
    repository: {
      async findRoomByName(name) {
        return { slot_index: 1, name };
      },
      async findStreamersByIds(ids) {
        return ids.map((id) => ({
          id,
          name: "Alicia",
          room_names: ["直播间 1"],
          is_active: true,
        }));
      },
      async findOverlap() {
        return null;
      },
      async createEntry(entry) {
        created.push(entry);
        return {
          id: 9,
          schedule_date: entry.scheduleDate,
          room_id: entry.roomId,
          room_name: entry.roomName,
          streamer_id: entry.streamerId,
          host_name_snapshot: entry.hostNameSnapshot,
          host_names: entry.hostNames,
          start_minute: entry.startMinute,
          end_minute: entry.endMinute,
          account_name: entry.accountName,
        };
      },
    },
  });

  const saved = await service.create({
    scheduleDate: "2026-10-12",
    roomName: "直播间 1",
    startMinute: 600,
    endMinute: 720,
    streamerId: 7,
    hostNameSnapshot: "Alicia",
    hostNames: ["Alicia"],
    accountName: "大号",
  });

  assert.deepEqual(created[0], {
    scheduleDate: "2026-10-12",
    roomName: "直播间 1",
    startMinute: 600,
    endMinute: 720,
    streamerId: 7,
    hostNameSnapshot: "Alicia",
    hostNames: ["Alicia"],
    accountName: "大号",
    accountId: null,
    notes: "",
    source: "manual",
    roomId: 1,
    roomNameSnapshot: "直播间 1",
  });
  assert.equal(saved.streamerId, 7);
  assert.equal(saved.hostNameSnapshot, "Alicia");
});

test("排班服务端按 streamerId 派生名称快照，并拒绝陈旧页面的名称与 ID 不一致", async () => {
  const created = [];
  const service = createScheduleService({
    repository: {
      async findRoomByName(name) {
        return { slot_index: 1, name };
      },
      async findStreamersByIds(ids) {
        return ids.map((id) => ({
          id,
          name: "Alicia",
          aliases: ["Alice"],
          room_ids: [1],
          is_active: true,
        }));
      },
      async findOverlap() {
        return null;
      },
      async createEntry(entry) {
        created.push(entry);
        return { id: 10, ...entry };
      },
    },
  });

  const saved = await service.create({
    scheduleDate: "2026-10-12",
    roomName: "直播间 1",
    startMinute: 600,
    endMinute: 720,
    streamerId: 7,
    accountName: "大号",
  });

  assert.deepEqual(created[0].hostNames, ["Alicia"]);
  assert.equal(created[0].hostNameSnapshot, "Alicia");
  assert.equal(saved.hostNameSnapshot, "Alicia");

  await assert.rejects(
    service.create({
      scheduleDate: "2026-10-12",
      roomName: "直播间 1",
      startMinute: 780,
      endMinute: 900,
      streamerId: 7,
      hostNames: ["其他主播"],
      accountName: "大号",
    }),
    (error) => {
      assert.equal(error.status, 409);
      assert.equal(error.code, "SCHEDULE_STREAMER_IDENTITY_CONFLICT");
      assert.deepEqual(error.details, {
        streamerId: 7,
        submittedHostNames: ["其他主播"],
        canonicalName: "Alicia",
      });
      return true;
    }
  );
  assert.equal(created.length, 1);
});

test("旧名称只能在边界解析为显式别名，歧义返回可行动错误码", async () => {
  const service = createScheduleService({
    repository: {
      async findRoomByName(name) {
        return { slot_index: 1, name };
      },
      async findStreamersByNames() {
        return [
          { id: 1, name: "Alicia", aliases: ["Alice"], is_active: true },
          { id: 2, name: "Alice 2", aliases: ["Alice"], is_active: true },
        ];
      },
      async findOverlap() {
        return null;
      },
      async createEntry() {
        throw new Error("identity ambiguity must block before write");
      },
    },
  });

  await assert.rejects(
    service.create({
      scheduleDate: "2026-10-12",
      roomName: "直播间 1",
      startMinute: 600,
      endMinute: 720,
      hostNames: ["Alice"],
      accountName: "大号",
    }),
    (error) => {
      assert.equal(error.status, 409);
      assert.equal(error.code, "AMBIGUOUS_IDENTITY");
      assert.deepEqual(error.details, {
        hostNameSnapshot: "Alice",
        candidateStreamerIds: [1, 2],
      });
      return true;
    }
  );
});

test("排班读取同时返回稳定主播关系和不可变历史名称", () => {
  assert.deepEqual(
    serializeEntry({
      id: 9,
      revision: 2,
      schedule_date: "2026-10-12",
      room_id: 1,
      room_name: "直播间 1",
      start_minute: 600,
      end_minute: 720,
      streamer_id: 7,
      host_name_snapshot: "Alice",
      host_names: ["Alice"],
      account_name: "大号",
    }),
    {
      id: 9,
      revision: 2,
      scheduleDate: "2026-10-12",
      roomName: "直播间 1",
      roomId: 1,
      roomNameSnapshot: "直播间 1",
      startMinute: 600,
      endMinute: 720,
      hostNames: ["Alice"],
      streamerId: 7,
      hostNameSnapshot: "Alice",
      accountName: "大号",
      accountId: null,
      notes: "",
      source: "manual",
      lockedAt: null,
      cancelledAt: null,
      cancellationReason: "",
      correctionCount: 0,
      isCorrected: false,
      isLocked: false,
      lockReason: "",
    }
  );
});

test("主播目录的陈旧写入统一返回 REVISION_CONFLICT", async () => {
  const service = createScheduleService({
    repository: {
      async getStreamer() {
        return {
          id: 7,
          name: "Alicia",
          room_names: ["直播间 1"],
          cooperation_status: "full_time",
          is_active: true,
          revision: 2,
        };
      },
      async findStreamerByName() {
        return null;
      },
      async updateStreamer() {
        return null;
      },
    },
  });

  await assert.rejects(
    service.updateStreamer(7, {
      expectedRevision: 1,
      name: "Alicia",
      roomNames: ["直播间 1"],
      cooperationStatus: "full_time",
      isActive: true,
    }),
    (error) => error.status === 409 && error.code === "REVISION_CONFLICT"
  );
});
