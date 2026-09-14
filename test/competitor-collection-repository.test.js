const assert = require("node:assert/strict");
const test = require("node:test");
const { createCompetitorCollectionRepository } = require("../src/db/repositories/competitor-collection-repository");
const { createFakePool } = require("../test-support/fake-pool.cjs");

const {
  collectionSessionSelect,
  collectionTargetSelect,
} = require("../src/db/repositories/competitor-collection-repository-support");

test("会话和目标的可领取状态由会话心跳而非设备心跳推导", () => {
  const staleHeartbeatCondition = /session\.last_heartbeat_at IS NULL\s+OR session\.last_heartbeat_at < NOW\(\) - INTERVAL '15 minutes'/i;
  assert.match(collectionSessionSelect(), staleHeartbeatCondition);
  assert.match(collectionTargetSelect(), staleHeartbeatCondition);
});

test("相同终端 revision 的幂等投影也刷新会话心跳", async () => {
  let heartbeatRefreshed = false;
  const fake = createFakePool((statement, params) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (statement.startsWith("SELECT pg_advisory_xact_lock")) return { rows: [] };
    if (statement.startsWith("SELECT id, owner_device_id, status, protocol_version, terminal_revision")) {
      return { rows: [{ id: 6, owner_device_id: "device-1", status: "ready", protocol_version: 3, terminal_revision: 4 }] };
    }
    if (statement.startsWith("UPDATE competitor_collection_sessions SET last_heartbeat_at = NOW()")) {
      assert.deepEqual(params, [6]);
      heartbeatRefreshed = true;
      return { rows: [] };
    }
    if (statement.startsWith("SELECT session.")) return { rows: [{ id: 6, status: "ready" }] };
    throw new Error(`unexpected sql: ${statement}`);
  });

  const result = await createCompetitorCollectionRepository(fake.pool).upsertTerminalCollectionSession({
    deviceId: "device-1",
    containerId: "container-6",
    label: "水泵抖店",
    status: "ready",
    verifiedAt: "2026-09-03T12:00:00.000Z",
    protocolVersion: 3,
    revision: 4,
  });

  assert.equal(result.outcome, "idempotent");
  assert.equal(heartbeatRefreshed, true);
  assert.equal(fake.released, true);
});

test("当前账本在 REPEATABLE READ 只读事务中一次读取目标、会话、健康与最新任务", async () => {
  const fake = createFakePool((statement, params) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (statement === "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY") return { rows: [] };
    if (statement === "SELECT CURRENT_TIMESTAMP AS computed_at") return { rows: [{ computed_at: "2026-08-10T04:00:00.000Z" }] };
    if (statement.startsWith("SELECT target.*")) return { rows: [{ id: 1 }] };
    if (statement.startsWith("SELECT session.*")) return { rows: [{ id: 11 }] };
    if (statement.startsWith("SELECT run.*") && statement.includes("DISTINCT ON (latest_run.watch_target_id)")) return { rows: [{ id: 81 }] };
    if (statement.startsWith("WITH latest AS")) {
      assert.deepEqual(params, ["2026-08-10"]);
      return { rows: [{ watch_target_id: 1, run_id: 81 }] };
    }
    if (statement.startsWith("SELECT status, COUNT(*)::integer AS count")) {
      assert.deepEqual(params, ["2026-08-10"]);
      return { rows: [{ status: "succeeded", count: 1 }] };
    }
    if (statement.startsWith("SELECT run.*") && statement.includes("run.status IN ('queued', 'retrying')")) return { rows: [{ id: 82 }] };
    if (statement.startsWith("SELECT GREATEST(")) return { rows: [{ revision: "2026-08-10T04:00:01.000Z" }] };
    throw new Error(`unexpected sql: ${statement}`);
  });

  const dashboard = await createCompetitorCollectionRepository(fake.pool).readCollectionDashboard({
    businessDate: "2026-08-10",
  });

  assert.deepEqual(dashboard, {
    targets: [{ id: 1 }],
    sessions: [{ id: 11 }],
    latestRuns: [{ id: 81 }],
    health: [{ watch_target_id: 1, run_id: 81 }],
    manualCounts: [{ status: "succeeded", count: 1 }],
    queuedRuns: [{ id: 82 }],
    revision: "2026-08-10T04:00:01.000Z",
    computedAt: "2026-08-10T04:00:00.000Z",
  });
  assert.deepEqual(fake.calls.slice(0, 3).map((call) => call.statement), [
    "BEGIN",
    "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY",
    "SELECT CURRENT_TIMESTAMP AS computed_at",
  ]);
  assert.equal(fake.released, true);
});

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
      assert.match(statement, /FOR UPDATE OF target SKIP LOCKED/i);
      assert.match(statement, /profile.uid = target.confirmed_profile_uid/i);
      assert.match(statement, /target.collection_session_id = run.collection_session_id/i);
      assert.match(statement, /jsonb_build_object\('confirmedProfile', candidate.confirmed_profile_snapshot\)/i);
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

test("企业号查询领取和过期回收以 PostgreSQL 数据库时钟为准", async () => {
  const fake = createFakePool((statement, params) => {
    if (["BEGIN", "COMMIT"].includes(statement)) return { rows: [] };
    if (statement.startsWith("UPDATE competitor_identity_lookups SET status = 'expired'")) {
      assert.match(statement, /expires_at <= NOW\(\)/i);
      assert.deepEqual(params, []);
      return { rows: [] };
    }
    if (statement.startsWith("SELECT id, expected_profile_identity FROM competitor_identity_lookups")) {
      assert.match(statement, /expires_at > NOW\(\)/i);
      assert.deepEqual(params, [6]);
      return { rows: [{ id: 44 }] };
    }
    if (statement.startsWith("UPDATE competitor_identity_lookups SET status = 'claimed'")) {
      assert.match(statement, /claimed_at = NOW\(\)/i);
      assert.match(statement, /claim_expires_at = NOW\(\) \+ \(\$3::text \|\| ' seconds'\)::interval/i);
      assert.deepEqual(params, [44, "device-1", 300]);
      return { rows: [{ id: 44, status: "claimed", executor_device_id: "device-1" }] };
    }
    throw new Error(`unexpected sql: ${statement}`);
  });

  const claimed = await createCompetitorCollectionRepository(fake.pool).claimNextIdentityLookup({
    deviceId: "device-1",
    collectionSessionId: 6,
    claimTtlSeconds: 300,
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
