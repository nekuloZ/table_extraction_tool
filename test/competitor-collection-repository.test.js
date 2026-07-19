const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createCompetitorCollectionRepository,
} = require("../src/db/repositories/competitor-collection-repository");
const { createFakePool } = require("../test-support/fake-pool.cjs");

test("定时同行任务对可采集来源保留空错误，并以目标和时点幂等", async () => {
  const calls = [];
  const pool = {
    async query(sql, params = []) {
      const statement = String(sql).replace(/\s+/g, " ").trim();
      calls.push({ statement, params });
      if (statement.startsWith("INSERT INTO competitor_collection_runs")) {
        assert.match(statement, /THEN 'queued'/i);
        assert.match(statement, /THEN NULL\s+WHEN device\.status <> 'authorized'/i);
        assert.match(statement, /ON CONFLICT \(watch_target_id, scheduled_for\)/i);
        assert.deepEqual(params, ["2026-07-18T23:00:00.000Z", "2026-07-19", "2026-07-18T23:00:00.000Z"]);
        return { rows: [{ id: 81 }] };
      }
      if (statement.startsWith("SELECT run.*")) {
        return { rows: [{ id: 81, status: "queued" }] };
      }
      throw new Error(`unexpected sql: ${statement}`);
    },
  };
  const repository = createCompetitorCollectionRepository(pool);

  const runs = await repository.createScheduledCollectionRuns({
    scheduledFor: "2026-07-18T23:00:00.000Z",
    businessDate: "2026-07-19",
    now: "2026-07-18T23:00:00.000Z",
  });

  assert.deepEqual(runs, [{ id: 81, status: "queued" }]);
  assert.equal(calls.length, 2);
});

test("领取任务会先结束过期窗口，并用行锁保证同一固定来源串行", async () => {
  const now = "2026-07-19T00:04:00.000Z";
  const fake = createFakePool((statement, params) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (statement.startsWith("SELECT pg_advisory_xact_lock")) {
      assert.deepEqual(params, ["compass\u001fsource-1\u001faccount-1"]);
      return { rows: [] };
    }
    if (statement.startsWith("UPDATE competitor_collection_runs run SET status = 'missed', error_code = 'claim_window_expired'")) {
      assert.deepEqual(params, [now, 900]);
      assert.match(statement, /run\.trigger_type = 'scheduled'/i);
      return { rows: [] };
    }
    if (statement.startsWith("UPDATE competitor_collection_runs run SET status = 'missed', error_code = 'claim_expired'")) {
      assert.deepEqual(params, [now]);
      return { rows: [] };
    }
    if (statement.startsWith("WITH candidate AS")) {
      assert.deepEqual(params, ["device-1", "compass", "source-1", "account-1", now, 900]);
      assert.match(statement, /FOR UPDATE OF run SKIP LOCKED/i);
      assert.match(statement, /account\.status = 'active'/i);
      assert.match(statement, /device\.status = 'authorized'/i);
      assert.match(statement, /realtime\.source_type = 'qianchuan'/i);
      assert.match(statement, /active_target\.access_account_id = target\.access_account_id/i);
      return { rows: [{ id: 82 }] };
    }
    if (statement.startsWith("SELECT run.*")) {
      assert.deepEqual(params, [82]);
      return { rows: [{ id: 82, status: "claimed", executor_device_id: "device-1" }] };
    }
    throw new Error(`unexpected sql: ${statement}`);
  });
  const repository = createCompetitorCollectionRepository(fake.pool);

  const run = await repository.claimNextCollectionRun({
    deviceId: "device-1",
    sourceType: "compass",
    roomName: "source-1",
    accountName: "account-1",
    claimTtlSeconds: 900,
    now,
  });

  assert.equal(run.id, 82);
  assert.equal(fake.released, true);
});
