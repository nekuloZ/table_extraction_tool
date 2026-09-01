const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createScheduleShareRepository,
} = require("../src/db/repositories/schedule-share-repository");
const { createFakePool } = require("../test-support/fake-pool.cjs");

test("外发记录按创建时间查询，未来排班发送后也能立即撤回", async () => {
  const calls = [];
  const repository = createScheduleShareRepository({
    async query(statement, params = []) {
      calls.push({ statement, params });
      if (statement.includes("FROM schedule_share_records record")) {
        return { rows: [] };
      }
      throw new Error(`unexpected SQL: ${statement}`);
    },
  });

  await repository.listShareRecords({
    roomId: 1,
    from: "2026-08-13",
    to: "2026-08-14",
    limit: 51,
  });

  const query = calls.find((call) =>
    call.statement.includes("FROM schedule_share_records record")
  );
  assert.match(query.statement, /record\.created_at >= \(\$2::date::timestamp AT TIME ZONE 'Asia\/Shanghai'\)/);
  assert.match(query.statement, /record\.created_at < \(\$3::date::timestamp AT TIME ZONE 'Asia\/Shanghai'\)/);
  assert.doesNotMatch(query.statement, /record\.schedule_date >=/);
  assert.match(query.statement, /jsonb_array_elements/);
  assert.match(query.statement, /record\.schedule_snapshot -> 'rooms'/);
  assert.deepEqual(query.params.slice(0, 3), [1, "2026-08-13", "2026-08-14"]);
});

test("外发重试只从没有后续尝试的失败快照创建新 attempt", async () => {
  const fake = createFakePool((statement) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (statement.startsWith("SELECT record_id FROM schedule_share_deliveries WHERE retry_request_id")) {
      return { rows: [] };
    }
    if (statement.startsWith("SELECT * FROM schedule_share_records")) {
      return { rows: [{ id: 41 }] };
    }
    if (statement.startsWith("SELECT delivery.* FROM schedule_share_deliveries delivery")) {
      return {
        rows: [{
          id: 83,
          record_id: 41,
          attempt_no: 1,
          target_key: "target-key",
          target_snapshot: { chatId: "oc_private" },
          payload_snapshot: { card: { header: {} } },
        }],
      };
    }
    if (statement.startsWith("INSERT INTO schedule_share_deliveries")) {
      return { rows: [{ id: 84, record_id: 41, attempt_no: 2, send_status: "pending" }] };
    }
    throw new Error(`unexpected SQL: ${statement}`);
  });
  const repository = createScheduleShareRepository(fake.pool);

  const result = await repository.retryFailedDeliveries({
    recordId: 41,
    requestId: "retry-41",
    idempotencyKey: "11111111-1111-4111-8111-111111111111",
    dispatchDeadlineAt: new Date("2026-08-12T08:30:00.000Z"),
  });

  assert.equal(result.duplicate, false);
  const failedQuery = fake.calls.find((call) =>
    call.statement.startsWith("SELECT delivery.* FROM schedule_share_deliveries delivery")
  );
  assert.match(failedQuery.statement, /NOT EXISTS/);
  const insert = fake.calls.find((call) =>
    call.statement.startsWith("INSERT INTO schedule_share_deliveries")
  );
  assert.equal(insert.params[1], 2);
  assert.equal(insert.params[2], "target-key");
  assert.equal(fake.released, true);
});

test("撤回 unknown 只有在用户确认消息仍存在后才能创建新命令", async () => {
  const fake = createFakePool((statement) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (statement.startsWith("SELECT record_id FROM schedule_share_deliveries WHERE revoke_request_id")) {
      return { rows: [] };
    }
    if (statement.startsWith("SELECT * FROM schedule_share_records")) {
      return { rows: [{ id: 41 }] };
    }
    if (statement.startsWith("UPDATE schedule_share_deliveries")) {
      return { rows: [{ id: 83, record_id: 41, revoke_status: "pending" }] };
    }
    throw new Error(`unexpected SQL: ${statement}`);
  });
  const repository = createScheduleShareRepository(fake.pool);

  const result = await repository.requestRevoke({
    recordId: 41,
    requestId: "revoke-after-manual-check",
    confirmedMessagePresent: true,
  });

  assert.equal(result.duplicate, false);
  const update = fake.calls.find((call) =>
    call.statement.startsWith("UPDATE schedule_share_deliveries")
  );
  assert.match(update.statement, /\$3::boolean AND revoke_status = 'unknown'/);
  assert.deepEqual(update.params, [41, "revoke-after-manual-check", true]);
});
