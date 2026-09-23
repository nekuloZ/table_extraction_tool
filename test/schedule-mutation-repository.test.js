const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createScheduleMutationRepository,
  dayLockKey,
} = require("../src/db/repositories/schedule-mutation-repository");
const { createFakePool } = require("../test-support/fake-pool.cjs");

test("schedule mutation 在同一事务按 entry 和范围排序领取锁并写入投影任务", async () => {
  const fake = createFakePool((statement, params) => {
    if (["BEGIN", "COMMIT", "ROLLBACK", "SET LOCAL lock_timeout = '3s'"].includes(statement)) return { rows: [] };
    if (statement.startsWith("SELECT room.slot_index, room.product_id")) {
      return {rows:[{slot_index:1,product_id:2,streamer_id:7,is_active:true,cooperation_status:"part_time",product_ids:[2]}]};
    }
    if (statement.startsWith("SELECT entries.* FROM schedule_entries entries")) {
      return {
        rows: [
          {
            id: 8,
            room_id: 2,
            schedule_date: "2026-08-12",
            start_minute: 600,
            end_minute: 720,
          },
        ],
      };
    }
    if (statement.startsWith("SELECT pg_advisory_xact_lock")) return { rows: [] };
    if (statement.startsWith("INSERT INTO schedule_entries")) {
      return { rows: [{ id: 9, room_id: 1, schedule_date: "2026-08-12" }] };
    }
    if (statement.startsWith("INSERT INTO schedule_scope_revisions")) {
      return { rows: [{ room_id: params[0], schedule_date: params[1], generation: 1 }] };
    }
    if (statement.startsWith("INSERT INTO schedule_projection_tasks")) {
      return { rows: [{ business_date: params[0], projection_type: params[1] }] };
    }
    throw new Error(`unexpected sql: ${statement}`);
  });
  const repository = createScheduleMutationRepository(fake.pool);

  const result = await repository.executeScheduleMutation(
    {
      entryIds: [8],
      entries: [
        {
          roomId: 1,
          roomName: "直播间 1",
          scheduleDate: "2026-08-12",
          startMinute: 1380,
          endMinute: 1560,
          hostNames: ["主播 A"],
          accountName: "大号",
        },
      ],
    },
    async (commands) => {
      const created = await commands.createEntry({
        streamerId: 7,
        roomId: 1,
        roomName: "直播间 1",
        scheduleDate: "2026-08-12",
        startMinute: 1380,
        endMinute: 1560,
        hostNames: ["主播 A"],
        accountName: "大号",
      });
      const tasks = await commands.enqueueProjectionTasks([
        {
          roomId: 1,
          scheduleDate: "2026-08-12",
          startMinute: 1380,
          endMinute: 1560,
        },
      ]);
      return { created, tasks };
    }
  );

  assert.equal(result.created.id, 9);
  assert.deepEqual(
    result.tasks.map((task) => [task.business_date, task.projection_type]),
    [
      ["2026-08-12", "data_sheets"],
      ["2026-08-13", "data_sheets"],
    ]
  );
  const locks = fake.calls.filter((call) =>
    call.statement.startsWith("SELECT pg_advisory_xact_lock")
  );
  assert.deepEqual(locks.map((call) => call.params), [
    ["schedule-streamer-product-eligibility"],
    [-8],
    [1, dayLockKey("2026-08-12")],
    [1, dayLockKey("2026-08-13")],
    [2, dayLockKey("2026-08-12")],
  ]);
  assert.ok(fake.calls.some((call) => call.statement === "COMMIT"));
  assert.equal(fake.calls[2].statement, "SELECT pg_advisory_xact_lock_shared(hashtext($1), 0)");
  assert.ok(fake.released);
});
