const assert = require("node:assert/strict");
const { Pool } = require("pg");
const { migrate } = require("../src/db/migrate");
const { createCompetitorCollectionRepository } = require("../src/db/repositories/competitor-collection-repository");

function gateConnectionString() {
  const value = String(process.env.POSTGRES_GATE_URL || "").trim();
  if (!value) throw new Error("POSTGRES_GATE_URL is required");
  const url = new URL(value);
  const database = url.pathname.replace(/^\//, "");
  if (!["127.0.0.1", "localhost", "::1"].includes(url.hostname)) {
    throw new Error("POSTGRES_GATE_URL must point to a local isolated database");
  }
  if (!database.startsWith("table_extraction_gate")) {
    throw new Error("POSTGRES_GATE_URL database must start with table_extraction_gate");
  }
  return value;
}

async function main() {
  const pool = new Pool({ connectionString: gateConnectionString(), max: 1 });
  try {
    await migrate(pool);
    await pool.query(`
      TRUNCATE TABLE
        competitor_collection_runs,
        competitor_watch_targets,
        competitor_collection_sessions,
        competitor_access_account_categories,
        competitor_access_accounts,
        browser_plugin_installations,
        browser_session_connections,
        browser_session_containers,
        browser_session_devices
      RESTART IDENTITY CASCADE
    `);

    await pool.query(`
      INSERT INTO browser_session_containers (id, label, mode)
      VALUES ('gate-container', 'PG Gate 容器', 'isolated'), ('gate-container-rebuilt', 'PG Gate 重建容器', 'isolated')
    `);
    await pool.query(`INSERT INTO browser_session_devices (id, label, credential_hash, status) VALUES ('gate-device', 'PG Gate 终端', 'gate-hash', 'authorized')`);
    const account = await pool.query(`INSERT INTO competitor_access_accounts (name, status) VALUES ('PG Gate 抖店', 'active') RETURNING id`);
    const accountId = account.rows[0].id;
    await pool.query(`INSERT INTO competitor_access_account_categories (access_account_id, category_name) VALUES ($1, '智能家居')`, [accountId]);
    const session = await pool.query(`
      INSERT INTO competitor_collection_sessions (
        access_account_id, owner_device_id, container_id, label, status, verified_at, protocol_version
      ) VALUES ($1, 'gate-device', 'gate-container', 'PG Gate 会话', 'ready', NOW(), 2)
      RETURNING id
    `, [accountId]);
    const sessionId = session.rows[0].id;
    const target = await pool.query(`
      INSERT INTO competitor_watch_targets (
        douyin_account_id, name, target_kind, primary_category, access_account_id, collection_session_id
      ) VALUES ('gate-creator', 'PG Gate 达人', 'creator', '', $1, $2)
      RETURNING id
    `, [accountId, sessionId]);

    const repository = createCompetitorCollectionRepository(pool);
    const now = new Date();
    const scheduledFor = new Date(now);
    scheduledFor.setSeconds(0, 0);
    const retryDeadlineAt = new Date(now.getTime() + 5 * 60_000);
    const businessDate = now.toISOString().slice(0, 10);
    const created = await repository.createScheduledCollectionRuns({
      scheduledFor,
      businessDate,
      retryDeadlineAt,
      now,
      markMissed: false,
    });
    assert.equal(created.length, 1, "the schedule reconciliation must create one run");
    const duplicate = await repository.createScheduledCollectionRuns({
      scheduledFor,
      businessDate,
      retryDeadlineAt,
      now,
      markMissed: false,
    });
    assert.equal(duplicate.length, 0, "the schedule reconciliation must be idempotent");

    const retired = await repository.retireCollectionSession({
      collectionSessionId: sessionId,
      expectedContainerId: "gate-container",
    });
    assert.equal(retired.outcome, "retired", "the old container must retire its matching session");
    assert.equal(retired.pausedRunCount, 1, "the queued run must pause with the retired container");
    assert.equal(retired.session.status, "unbound");
    const pausedRun = await repository.getCollectionRun(created[0].id);
    assert.equal(pausedRun.status, "paused_for_login");
    assert.equal(pausedRun.error_code, "SESSION_CONTAINER_RETIRED");

    const rebound = await repository.registerOrRebindCollectionSession({
      accessAccountId: accountId,
      deviceId: "gate-device",
      containerId: "gate-container-rebuilt",
      label: "PG Gate 重建会话",
      verifiedAt: now.toISOString(),
      protocolVersion: 2,
      legacySourceScope: {},
    });
    assert.equal(Number(rebound.id), Number(sessionId), "rebind must reuse the unbound session ID");
    assert.equal(rebound.container_id, "gate-container-rebuilt");
    const recoveredRun = await repository.getCollectionRun(created[0].id);
    assert.equal(recoveredRun.status, "retrying", "only retired-container work must resume after rebind");
    assert.equal(recoveredRun.error_code, "");

    const staleRetire = await repository.retireCollectionSession({
      collectionSessionId: sessionId,
      expectedContainerId: "gate-container",
    });
    assert.equal(staleRetire.outcome, "stale_container", "an old delete event must not retire the rebuilt container");
    assert.equal(staleRetire.session.status, "ready");

    const claimed = await repository.claimNextCollectionRun({
      deviceId: "gate-device",
      collectionSessionId: sessionId,
      claimTtlSeconds: 300,
      now,
    });
    assert.equal(claimed?.status, "claimed");
    assert.ok(claimed?.claim_token, "the real database must issue a claim token");
    const completed = await repository.completeCollectionRun({
      runId: claimed.id,
      deviceId: "gate-device",
      claimToken: claimed.claim_token,
      resultSnapshot: { snapshotState: "records", recordCount: 1 },
      evidenceSnapshot: { source: "postgres-gate" },
      evidenceState: "available",
      evidenceErrorCode: "",
      capturedAt: now,
    });
    assert.equal(completed?.status, "succeeded");
    assert.equal(Number(completed?.watch_target_id), Number(target.rows[0].id));
    console.log("competitor-collection PostgreSQL gate passed");
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.stack || error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  gateConnectionString,
};
