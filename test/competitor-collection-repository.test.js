const assert = require("node:assert/strict");
const test = require("node:test");
const { createCompetitorCollectionRepository } = require("../src/db/repositories/competitor-collection-repository");
const { createFakePool } = require("../test-support/fake-pool.cjs");

test("罗盘确认的店铺类目范围允许是精选联盟目录的中间节点", async () => {
  const session = { id: 6, status: "ready", protocol_version: 3, terminal_revision: 1, confirmation_attempt_id: "attempt-1" };
  const fake = createFakePool((statement, params) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (statement.startsWith("SELECT id, status, protocol_version")) return { rows: [session] };
    if (statement.includes("FROM competitor_platform_category_catalogs catalog")) {
      return { rows: [{ catalog_version: "buyin-test" }] };
    }
    if (statement.startsWith("SELECT node.node_id")) {
      assert.doesNotMatch(statement, /NOT EXISTS/i);
      assert.deepEqual(params, ["buyin-test", ["1000001145"]]);
      return { rows: [{ node_id: "1000001145" }] };
    }
    if (statement.startsWith("INSERT INTO competitor_collection_session_capabilities")) {
      return { rows: [{ capability_revision: 1 }] };
    }
    if (statement.startsWith("UPDATE competitor_collection_sessions")) return { rows: [] };
    if (statement.startsWith("SELECT session.")) return { rows: [session] };
    throw new Error(`unexpected sql: ${statement}`);
  });

  const result = await createCompetitorCollectionRepository(fake.pool).confirmCollectionSessionValidation({
    collectionSessionId: 6,
    protocolVersion: 3,
    terminalRevision: 2,
    confirmationAttemptId: "attempt-2",
    validation: { state: "ready" },
    capabilitySnapshot: {
      state: "category_confirmed",
      supportedLeafIds: ["1000001145"],
      checkedAt: new Date("2026-08-07T10:57:00.000Z"),
    },
  });

  assert.equal(result.outcome, "confirmed");
  assert.equal(fake.released, true);
});

test("定时任务以目标和 12:00 时点幂等，建单即入队写 queue_entered_at", async () => {
  const calls = [];
  const pool = {
    async query(sql, params = []) {
      const statement = String(sql).replace(/\s+/g, " ").trim();
      calls.push({ statement, params });
      if (statement.startsWith("INSERT INTO competitor_collection_runs")) {
        assert.match(statement, /collection_session_id/i);
        assert.match(statement, /queue_entered_at/i);
        assert.match(statement, /CASE WHEN target\.target_kind = 'creator' THEN 'buyin' ELSE 'compass' END/i);
        // 12:00 是建单时间不是硬失败线：不再有 markMissed 参数
        assert.deepEqual(params, ["2026-07-19T04:00:00.000Z", "2026-07-19", "2026-07-19T04:15:00.000Z", "2026-07-19T04:16:00.000Z"]);
        return { rows: [{ id: 81 }] };
      }
      if (statement.startsWith("SELECT run.*")) return { rows: [{ id: 81, status: "queued" }] };
      throw new Error(`unexpected sql: ${statement}`);
    },
  };
  const repository = createCompetitorCollectionRepository(pool);
  const rows = await repository.createScheduledCollectionRuns({
    scheduledFor: "2026-07-19T04:00:00.000Z", businessDate: "2026-07-19", retryDeadlineAt: "2026-07-19T04:15:00.000Z", now: "2026-07-19T04:16:00.000Z",
  });
  assert.deepEqual(rows, [{ id: 81, status: "queued" }]);
});

test("领取按采集会话串行并写入 run 级 claim token", async () => {
  const now = "2026-07-19T00:04:00.000Z";
  const fake = createFakePool((statement, params) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (statement.startsWith("SELECT pg_advisory_xact_lock")) {
      assert.deepEqual(params, ["device-1", "11"]);
      assert.match(statement, /hashtext\(\$1 \|\| ':' \|\| \$2::text\)/i);
      return { rows: [] };
    }
    if (statement === "SELECT clock_timestamp() AS operation_time") return { rows: [{ operation_time: now }] };
    if (statement.startsWith("UPDATE competitor_collection_runs run SET claim_deadline_at")) return { rows: [] };
    if (statement.startsWith("UPDATE competitor_collection_runs run SET status = 'missed'")) return { rows: [] };
    if (statement.startsWith("UPDATE competitor_collection_runs run SET status = 'retrying'")) return { rows: [] };
    if (statement.startsWith("UPDATE competitor_collection_runs run SET status = 'failed'")) return { rows: [] };
    if (statement.startsWith("WITH candidate AS")) {
      assert.deepEqual(params, ["device-1", 11, now, 900]);
      assert.match(statement, /active_run\.collection_session_id = \$2/i);
      assert.match(statement, /run\.claim_deadline_at > \$3::timestamptz/i);
      assert.match(statement, /run\.trigger_type = 'scheduled'/i);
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

test("会话 SLA 只约束每日定时任务，并清除历史手动补抓的 SLA", async () => {
  const calls = [];
  const pool = {
    async query(sql, params = []) {
      const statement = String(sql).replace(/\s+/g, " ").trim();
      calls.push({ statement, params });
      return { rows: [] };
    },
  };

  await createCompetitorCollectionRepository(pool).recomputeCollectionSessionSla({
    collectionSessionId: 11,
    avgExecutionSeconds: 300,
  });

  assert.equal(calls.length, 2);
  assert.match(calls[0].statement, /SET execution_sla_at = NULL/i);
  assert.match(calls[0].statement, /trigger_type = 'manual'/i);
  assert.deepEqual(calls[0].params, [11]);
  assert.match(calls[1].statement, /trigger_type = 'scheduled'/i);
  assert.deepEqual(calls[1].params, [11, 300]);
});

test("企业号查询领取显式绑定时间参数类型，避免 PostgreSQL 将其推断为 interval", async () => {
  const now = "2026-08-07T15:10:00.000Z";
  const fake = createFakePool((statement, params) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (statement.startsWith("UPDATE competitor_identity_lookups SET status = 'expired'")) {
      assert.deepEqual(params, [now]);
      return { rows: [] };
    }
    if (statement.startsWith("SELECT id FROM competitor_identity_lookups")) {
      assert.deepEqual(params, [6, now]);
      return { rows: [{ id: 44 }] };
    }
    if (statement.startsWith("UPDATE competitor_identity_lookups SET status = 'claimed'")) {
      assert.match(statement, /claimed_at = \$3::timestamptz/i);
      assert.match(statement, /claim_expires_at = \$3::timestamptz \+ \(\$4::text \|\| ' seconds'\)::interval/i);
      assert.deepEqual(params, [44, "device-1", now, 300]);
      return { rows: [{ id: 44, status: "claimed", executor_device_id: "device-1" }] };
    }
    throw new Error(`unexpected sql: ${statement}`);
  });

  const claimed = await createCompetitorCollectionRepository(fake.pool).claimNextIdentityLookup({
    deviceId: "device-1",
    collectionSessionId: 6,
    claimTtlSeconds: 300,
    now,
  });

  assert.equal(claimed.id, 44);
  assert.equal(fake.released, true);
});

test("投影 repair 只领取成功且可导入的 run，并用 lease 防止并发状态覆盖", async () => {
  const now = "2026-08-08T07:00:00.000Z";
  const fake = createFakePool((statement, params) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (statement.startsWith("WITH candidate AS")) {
      assert.match(statement, /run\.status = 'succeeded'/i);
      assert.match(statement, /run\.projection_status = 'pending'/i);
      assert.match(statement, /run\.projection_status = 'failed'/i);
      assert.match(statement, /run\.projection_status = 'processing'/i);
      assert.match(statement, /jsonb_typeof\(run\.result_snapshot -> 'profile'\) = 'object'/i);
      assert.match(statement, /FOR UPDATE OF run SKIP LOCKED/i);
      assert.match(statement, /projection_lease_token = md5/i);
      assert.deepEqual(params, [now, 300, false, null]);
      return { rows: [{ id: 83 }] };
    }
    if (statement.startsWith("SELECT run.*")) {
      return { rows: [{ id: 83, status: "succeeded", projection_status: "processing", projection_lease_token: "lease-a" }] };
    }
    throw new Error(`unexpected sql: ${statement}`);
  });

  const run = await createCompetitorCollectionRepository(fake.pool).claimNextRepairableProjection({
    now,
    leaseTtlSeconds: 300,
  });

  assert.equal(run.projection_lease_token, "lease-a");
  assert.equal(fake.released, true);
});
