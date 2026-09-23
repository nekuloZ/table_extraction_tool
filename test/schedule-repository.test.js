const test = require("node:test");
const assert = require("node:assert/strict");
const { createScheduleRepository } = require("../src/db/repositories/schedule-repository");
const { createFakePool } = require("../test-support/fake-pool.cjs");

function createMutationFakePool(handler) {
  return createFakePool((statement, params) => {
    if (statement === "SET LOCAL lock_timeout = '3s'" ||
        statement.startsWith("SELECT pg_advisory_xact_lock")) return {rows: []};
    if (statement === "SELECT slot_index FROM schedule_rooms ORDER BY slot_index") return {rows: [{slot_index: 1}]};
    if (statement.startsWith("SELECT room.slot_index, room.product_id")) {
      return {rows: [{slot_index: params[0], product_id: 2, streamer_id: params[1],
        is_active: true, cooperation_status: "part_time", product_ids: [2]}]};
    }
    return handler(statement, params);
  });
}

test("排班仓库导入替换失败时回滚并释放连接", async () => {
  const fake = createMutationFakePool((statement) => {
    if (["BEGIN", "ROLLBACK"].includes(statement)) return { rows: [] };
    if (statement.startsWith("DELETE FROM schedule_entries")) return { rows: [] };
    if (statement.startsWith("INSERT INTO schedule_entries")) {
      throw new Error("insert failed");
    }
    throw new Error(`unexpected sql: ${statement}`);
  });
  const repository = createScheduleRepository(fake.pool);

  await assert.rejects(
    repository.replaceGroup({
      scheduleDate: "2026-07-04",
      roomId: 1,
      roomName: "水泵直播间",
      entries: [
        {
          streamerId: 7,
          roomId: 1,
          startMinute: 600,
          endMinute: 720,
          hostNames: ["kimi"],
          accountName: "大号",
        },
      ],
    }),
    /insert failed/
  );

  const statements = fake.calls.map((call) => call.statement);
  assert.ok(statements.includes("BEGIN"));
  assert.ok(statements.includes("ROLLBACK"));
  assert.ok(!statements.includes("COMMIT"));
  assert.ok(fake.released);
});

test("排班仓库多组导入在同一事务内失败回滚", async () => {
  const fake = createMutationFakePool((statement, params) => {
    if (["BEGIN", "ROLLBACK"].includes(statement)) return { rows: [] };
    if (statement.startsWith("DELETE FROM schedule_entries")) return { rows: [] };
    if (statement.startsWith("INSERT INTO schedule_entries")) {
      if (params[1] === 2) {
        throw new Error("second insert failed");
      }
      return {
        rows: [
          {
            id: 1,
            schedule_date: params[0],
            room_name: params[1],
          },
        ],
      };
    }
    throw new Error(`unexpected sql: ${statement}`);
  });
  const repository = createScheduleRepository(fake.pool);

  await assert.rejects(
    repository.replaceGroups([
      {
        scheduleDate: "2026-07-04",
        roomId: 1,
        roomName: "吹风机直播间",
        entries: [
          {
            streamerId: 7,
            roomId: 1,
            startMinute: 600,
            endMinute: 720,
            hostNames: ["kimi"],
            accountName: "大号",
          },
        ],
      },
      {
        scheduleDate: "2026-07-04",
        roomId: 2,
        roomName: "水泵直播间",
        entries: [
          {
            streamerId: 7,
            roomId: 2,
            startMinute: 720,
            endMinute: 840,
            hostNames: ["titi"],
            accountName: "小号",
          },
        ],
      },
    ]),
    /second insert failed/
  );

  const statements = fake.calls.map((call) => call.statement);
  assert.equal(statements.filter((statement) => statement === "BEGIN").length, 1);
  assert.ok(statements.includes("ROLLBACK"));
  assert.ok(!statements.includes("COMMIT"));
  assert.ok(fake.released);
});

test("排班仓库复制空来源日期时不删除目标日期", async () => {
  const fake = createMutationFakePool((statement) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (
      statement.startsWith("SELECT entries.* FROM schedule_entries entries") &&
      statement.includes("WHERE entries.schedule_date = $1")
    ) {
      return { rows: [] };
    }
    if (statement.startsWith("DELETE FROM schedule_entries")) {
      throw new Error("target should not be deleted");
    }
    throw new Error(`unexpected sql: ${statement}`);
  });
  const repository = createScheduleRepository(fake.pool);

  const result = await repository.copyDay("2026-07-03", "2026-07-04");

  const statements = fake.calls.map((call) => call.statement);
  assert.deepEqual(result, []);
  assert.ok(statements.includes("BEGIN"));
  assert.ok(statements.includes("COMMIT"));
  assert.ok(!statements.some((statement) => statement.startsWith("DELETE FROM schedule_entries")));
  assert.ok(fake.released);
});

test("排班仓库在同一事务内更新独立的直播间展示顺序", async () => {
  const fake = createMutationFakePool((statement) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (statement.startsWith("UPDATE schedule_rooms SET display_order = display_order +")) {
      return { rows: [] };
    }
    if (statement.startsWith("UPDATE schedule_rooms AS room SET display_order = ordered.display_order")) {
      return {
        rows: [
          { slot_index: 3, display_order: 1 },
          { slot_index: 1, display_order: 2 },
        ],
      };
    }
    throw new Error(`unexpected sql: ${statement}`);
  });
  const repository = createScheduleRepository(fake.pool);

  const result = await repository.reorderRooms([3, 1]);

  assert.deepEqual(result, [
    { slot_index: 3, display_order: 1 },
    { slot_index: 1, display_order: 2 },
  ]);
  const updates = fake.calls.filter((call) => call.statement.startsWith("UPDATE schedule_rooms"));
  assert.equal(updates.length, 2);
  assert.deepEqual(updates[0].params, [[3, 1], 2]);
  assert.deepEqual(updates[1].params, [[3, 1]]);
  assert.ok(fake.calls.some((call) => call.statement === "BEGIN"));
  assert.ok(fake.calls.some((call) => call.statement === "COMMIT"));
  assert.ok(fake.released);
});

test("排班仓库修正计划在同一事务写快照、当前记录与审计", async () => {
  const current = {
    id: 71,
    room_id: 1,
    streamer_id: 7,
    revision: 3,
    schedule_date: "2026-08-04",
    room_name: "水泵直播间",
    start_minute: 420,
    end_minute: 900,
    host_names: ["主播 A"],
    account_name: "小号",
  };
  const fake = createMutationFakePool((statement) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (statement.startsWith("SELECT entries.* FROM schedule_entries entries") &&
        (statement.includes("WHERE entries.id = ANY") || statement.includes("WHERE entries.id = $1"))) {
      return { rows: [current] };
    }
    if (statement.startsWith("INSERT INTO control_shift_snapshots")) {
      return { rows: [] };
    }
    if (statement.startsWith("UPDATE schedule_entries")) {
      return {
        rows: [
          {
            ...current,
            revision: 4,
            locked_at: "2026-08-04T01:00:00.000Z",
            correction_count: 1,
          },
        ],
      };
    }
    if (statement.startsWith("INSERT INTO schedule_entry_corrections")) {
      return { rows: [{ id: 9, schedule_entry_id: 71, correction_revision: 4 }] };
    }
    throw new Error(`unexpected sql: ${statement}`);
  });
  const repository = createScheduleRepository(fake.pool);

  const result = await repository.correctEntry(71, {
    revision: 3,
    reason: "账号录入错误",
    entry: {
      roomId: 1,
      streamerId: 7,
      scheduleDate: "2026-08-04",
      roomName: "水泵直播间",
      startMinute: 600,
      endMinute: 720,
      hostNames: ["主播 A"],
      accountName: "大号",
      notes: "更正",
    },
    snapshot: {
      date: "2026-08-04",
      startMinute: 420,
      endMinute: 1470,
      handoffMinute: 945,
      earlyOperator: "陈豪",
      lateOperator: "陈欣怡",
    },
  });

  assert.equal(result.entry.revision, 4);
  assert.equal(result.correction.id, 9);
  const statements = fake.calls.map((call) => call.statement);
  assert.ok(statements.includes("BEGIN"));
  assert.ok(statements.some((statement) => statement.startsWith("INSERT INTO control_shift_snapshots")));
  assert.ok(statements.some((statement) => statement.startsWith("INSERT INTO schedule_entry_corrections")));
  assert.ok(statements.includes("COMMIT"));
  assert.ok(fake.released);
});

test("直播间改名同步数据单展示名称，但不改写排班或主播归属", async () => {
  const fake = createMutationFakePool((statement) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (statement === "SET LOCAL lock_timeout = '3s'" ||
      statement === "SELECT pg_advisory_xact_lock(hashtext($1), 0)") return {rows:[]};
    if (statement.startsWith("SELECT slot_index, display_order, name, lark_chat_id, account_names")) {
      return {
        rows: [
          {
            slot_index: 1,
            name: "旧直播间",
            lark_chat_id: "oc_room_1",
            account_names: ["大号"],
          },
        ],
      };
    }
    if (statement.startsWith("UPDATE schedule_rooms")) {
      return {
        rows: [
          {
            slot_index: 1,
            name: "新直播间",
            lark_chat_id: "oc_room_1",
            account_names: ["大号"],
          },
        ],
      };
    }
    if (
      statement.startsWith("UPDATE live_data_sheets") ||
      statement.startsWith("UPDATE qianchuan_data_sheets")
    ) {
      return { rows: [] };
    }
    throw new Error(`unexpected sql: ${statement}`);
  });
  const repository = createScheduleRepository(fake.pool);

  const updated = await repository.updateRoom(1, { name: "新直播间" });

  assert.equal(updated.name, "新直播间");
  const statements = fake.calls.map((call) => call.statement);
  assert.ok(statements.some((statement) => statement.startsWith("UPDATE schedule_rooms")));
  assert.ok(statements.some((statement) => statement.startsWith("UPDATE live_data_sheets")));
  assert.ok(statements.some((statement) => statement.startsWith("UPDATE qianchuan_data_sheets")));
  assert.ok(!statements.some((statement) => /schedule_entries|schedule_streamers/i.test(statement)));
  assert.ok(statements.includes("COMMIT"));
  assert.ok(fake.released);
});
