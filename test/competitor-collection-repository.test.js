const assert = require("node:assert/strict");
const test = require("node:test");
const { createCompetitorCollectionRepository } = require("../src/db/repositories/competitor-collection-repository");
const { createFakePool } = require("../test-support/fake-pool.cjs");

test("定时任务以目标和 12:00 时点幂等，12:15 后只记录 missed", async () => {
  const calls = [];
  const pool = {
    async query(sql, params = []) {
      const statement = String(sql).replace(/\s+/g, " ").trim();
      calls.push({ statement, params });
      if (statement.startsWith("INSERT INTO competitor_collection_runs")) {
        assert.match(statement, /collection_session_id/i);
        assert.match(statement, /CASE WHEN \$4::boolean THEN 'missed' ELSE 'queued' END/i);
        assert.match(statement, /CASE WHEN target\.target_kind = 'creator' THEN 'buyin' ELSE 'compass' END/i);
        assert.deepEqual(params, ["2026-07-19T04:00:00.000Z", "2026-07-19", "2026-07-19T04:15:00.000Z", true, "2026-07-19T04:16:00.000Z"]);
        return { rows: [{ id: 81 }] };
      }
      if (statement.startsWith("SELECT run.*")) return { rows: [{ id: 81, status: "missed" }] };
      throw new Error(`unexpected sql: ${statement}`);
    },
  };
  const repository = createCompetitorCollectionRepository(pool);
  const rows = await repository.createScheduledCollectionRuns({
    scheduledFor: "2026-07-19T04:00:00.000Z", businessDate: "2026-07-19", retryDeadlineAt: "2026-07-19T04:15:00.000Z", now: "2026-07-19T04:16:00.000Z", markMissed: true,
  });
  assert.deepEqual(rows, [{ id: 81, status: "missed" }]);
});

test("领取按设备串行并写入 run 级 claim token", async () => {
  const now = "2026-07-19T00:04:00.000Z";
  const fake = createFakePool((statement, params) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (statement.startsWith("SELECT pg_advisory_xact_lock")) {
      assert.deepEqual(params, ["device-1"]);
      return { rows: [] };
    }
    if (statement.startsWith("UPDATE competitor_collection_runs SET status = 'missed'")) return { rows: [] };
    if (statement.startsWith("WITH candidate AS")) {
      assert.deepEqual(params, ["device-1", 11, now, 900]);
      assert.match(statement, /active_run\.executor_device_id = \$1/i);
      assert.match(statement, /claim_token = md5/i);
      assert.match(statement, /FOR UPDATE OF run SKIP LOCKED/i);
      return { rows: [{ id: 82 }] };
    }
    if (statement.startsWith("SELECT run.*")) return { rows: [{ id: 82, status: "claimed", executor_device_id: "device-1", claim_token: "token-a" }] };
    throw new Error(`unexpected sql: ${statement}`);
  });
  const run = await createCompetitorCollectionRepository(fake.pool).claimNextCollectionRun({ deviceId: "device-1", collectionSessionId: 11, claimTtlSeconds: 900, now });
  assert.equal(run.claim_token, "token-a");
  assert.equal(fake.released, true);
});
