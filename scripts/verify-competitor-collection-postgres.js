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
  const pool = new Pool({ connectionString: gateConnectionString(), max: 3 });
  try {
    await migrate(pool);
    await pool.query(`
      TRUNCATE TABLE
        competitor_collection_run_events,
        competitor_collection_runs,
        competitor_watch_targets,
        competitor_collection_session_capabilities,
        competitor_platform_category_nodes,
        competitor_platform_category_catalogs,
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
      VALUES ('gate-container-a', 'PG Gate 容器 A', 'isolated'), ('gate-container-b', 'PG Gate 容器 B', 'isolated')
    `);
    await pool.query(`
      INSERT INTO browser_session_devices (id, label, credential_hash, status)
      VALUES ('gate-device', 'PG Gate 终端', 'gate-hash', 'authorized')
    `);

    const repository = createCompetitorCollectionRepository(pool);
    const now = new Date();
    const baseProjection = {
      deviceId: "gate-device",
      containerId: "gate-container-a",
      label: "PG Gate 抖店会话",
      protocolVersion: 3,
    };

    const created = await repository.upsertTerminalCollectionSession({
      ...baseProjection,
      status: null,
      verifiedAt: null,
      revision: 1,
    });
    assert.equal(created.outcome, "created");
    assert.equal(created.session.status, "needs_login");

    const categoryNodes = [
      { id: "7", parentId: null, name: "智能家居", level: 1 },
      { id: "1000001142", parentId: "7", name: "五金/工具", level: 2 },
      { id: "1000001145", parentId: "1000001142", name: "机电五金", level: 3 },
      { id: "1000001345", parentId: "1000001145", name: "泵", level: 4 },
    ];
    const ready = await repository.confirmCollectionSessionValidation({
      collectionSessionId: created.session.id,
      protocolVersion: 3,
      terminalRevision: 2,
      confirmationAttemptId: "gate-confirmation-v3",
      validation: { state: "ready", evidence: "ready_page" },
      catalogSnapshot: { source: "buyin_daren_square", nodes: categoryNodes },
      capabilitySnapshot: {
        source: "compass_rank_talent",
        state: "category_confirmed",
        supportedLeafIds: ["1000001345"],
        checkedAt: now,
      },
    });
    assert.equal(ready.outcome, "confirmed");
    assert.equal(ready.session.status, "ready");
    assert.ok(ready.catalogVersion, "v3 confirmation must create a catalog version");
    assert.ok(ready.capabilityRevision > 0, "v3 confirmation must create a capability revision");
    const availableCategories = await repository.getCollectionSessionCategoryCatalog({
      collectionSessionId: ready.session.id,
    });
    assert.deepEqual(availableCategories.capability.supported_leaf_ids, ["1000001345"]);
    assert.equal(availableCategories.nodes.length, categoryNodes.length);

    const transient = await repository.upsertTerminalCollectionSession({
      ...baseProjection,
      status: null,
      verifiedAt: null,
      revision: 3,
    });
    assert.equal(transient.session.status, "ready", "verification or busy projection must not downgrade ready");

    const target = await repository.createCollectionWatchTarget({
      canonicalPlatformUid: "gate-creator",
      name: "PG Gate 达人",
      targetKind: "creator",
      platformCategoryPath: {
        catalogVersion: ready.catalogVersion,
        confirmedAt: now.toISOString(),
        leafId: "1000001345",
        nodes: categoryNodes,
      },
      capabilityRevision: ready.capabilityRevision,
      analysisSegment: "水泵",
      collectionSessionId: ready.session.id,
    });
    assert.equal(target.access_account_id ?? null, null, "target must not require a legacy access account");

    const secondSession = await repository.upsertTerminalCollectionSession({
      ...baseProjection,
      containerId: "gate-container-b",
      label: "PG Gate 抖店会话 B",
      status: "ready",
      verifiedAt: now.toISOString(),
      revision: 1,
    });
    const readySecondSession = await repository.confirmCollectionSessionValidation({
      collectionSessionId: secondSession.session.id,
      protocolVersion: 3,
      terminalRevision: 2,
      confirmationAttemptId: "gate-confirmation-v3-b",
      validation: { state: "ready", evidence: "ready_page" },
      catalogSnapshot: { source: "buyin_daren_square", nodes: categoryNodes },
      capabilitySnapshot: {
        source: "compass_rank_talent",
        state: "category_confirmed",
        supportedLeafIds: ["1000001345"],
        checkedAt: now,
      },
    });
    assert.equal(readySecondSession.session.status, "ready");
    const secondTarget = await repository.createCollectionWatchTarget({
      canonicalPlatformUid: "gate-creator-b",
      name: "PG Gate 达人 B",
      targetKind: "creator",
      platformCategoryPath: {
        catalogVersion: readySecondSession.catalogVersion,
        confirmedAt: now.toISOString(),
        leafId: "1000001345",
        nodes: categoryNodes,
      },
      capabilityRevision: readySecondSession.capabilityRevision,
      analysisSegment: "水泵",
      collectionSessionId: readySecondSession.session.id,
    });

    const scheduledFor = new Date(now);
    scheduledFor.setSeconds(0, 0);
    const manual = await repository.createManualCollectionRun({
      watchTargetId: target.id,
      collectionSessionId: ready.session.id,
      scheduledFor,
      businessDate: now.toISOString().slice(0, 10),
    });
    assert.equal(manual.status, "queued");
    assert.equal(await repository.hasActiveCollectionRunsForTarget({ targetId: target.id }), true);

    const secondManual = await repository.createManualCollectionRun({
      watchTargetId: secondTarget.id,
      collectionSessionId: readySecondSession.session.id,
      scheduledFor,
      businessDate: now.toISOString().slice(0, 10),
    });
    assert.equal(secondManual.status, "queued");

    const claimed = await repository.claimNextCollectionRun({
      deviceId: "gate-device",
      collectionSessionId: ready.session.id,
      claimTtlSeconds: 300,
      now,
    });
    assert.equal(claimed?.status, "claimed");
    assert.ok(claimed?.claim_token, "the real database must issue a claim token");
    const secondClaimed = await repository.claimNextCollectionRun({
      deviceId: "gate-device",
      collectionSessionId: readySecondSession.session.id,
      claimTtlSeconds: 300,
      now,
    });
    assert.equal(secondClaimed?.id, secondManual.id, "同一终端的另一独立会话必须可并行领取");
    assert.ok(secondClaimed?.claim_token, "第二个会话必须拥有独立 claim token");
    const completed = await repository.completeCollectionRun({
      runId: claimed.id,
      deviceId: "gate-device",
      claimToken: claimed.claim_token,
      resultSnapshot: {
        snapshotState: "records",
        profile: { uid: "gate-profile", name: "PG Gate 达人" },
        overview: { cards: [] },
        history: { rows: [] },
      },
      evidenceSnapshot: { source: "postgres-gate" },
      evidenceState: "available",
      evidenceErrorCode: "",
      capturedAt: now,
      projectionStatus: "pending",
    });
    assert.equal(completed?.status, "succeeded");
    assert.equal(completed?.projection_status, "pending");

    const firstProjectionLease = await repository.claimNextRepairableProjection({
      now,
      leaseTtlSeconds: 300,
    });
    assert.equal(firstProjectionLease?.projection_status, "processing");
    assert.ok(firstProjectionLease?.projection_lease_token, "repair must issue a lease token");
    const failedProjection = await repository.finishCollectionRunProjection({
      runId: firstProjectionLease.id,
      leaseToken: firstProjectionLease.projection_lease_token,
      projectionStatus: "failed",
      projectionError: "gate partial import failure",
      projectionRetryAfter: new Date(now.getTime() - 1_000).toISOString(),
    });
    assert.equal(failedProjection?.projection_status, "failed");

    const reclaimedProjection = await repository.claimNextRepairableProjection({
      now,
      leaseTtlSeconds: 300,
    });
    assert.equal(reclaimedProjection?.id, completed.id);
    assert.notEqual(reclaimedProjection?.projection_lease_token, firstProjectionLease.projection_lease_token);
    const projected = await repository.finishCollectionRunProjection({
      runId: reclaimedProjection.id,
      leaseToken: reclaimedProjection.projection_lease_token,
      projectionStatus: "succeeded",
    });
    assert.equal(projected?.projection_status, "succeeded");

    const queuedBeforeRetire = await repository.createManualCollectionRun({
      watchTargetId: target.id,
      collectionSessionId: ready.session.id,
      scheduledFor,
      businessDate: now.toISOString().slice(0, 10),
    });
    const retired = await repository.retireCollectionSession({
      collectionSessionId: ready.session.id,
      expectedContainerId: "gate-container-a",
    });
    assert.equal(retired.outcome, "retired");
    assert.equal(retired.pausedRunCount, 1);
    assert.equal((await repository.getCollectionRun(queuedBeforeRetire.id)).status, "paused_for_login");

    const staleProjection = await repository.upsertTerminalCollectionSession({
      ...baseProjection,
      status: "ready",
      verifiedAt: now.toISOString(),
      revision: 4,
    });
    assert.equal(staleProjection.outcome, "retired", "retired container must never revive from a late projection");

    const replacement = await repository.upsertTerminalCollectionSession({
      ...baseProjection,
      containerId: "gate-container-b",
      label: "PG Gate 新抖店会话",
      status: "ready",
      verifiedAt: now.toISOString(),
      revision: 1,
    });
    assert.equal(replacement.session.status, "ready");
    assert.equal(replacement.session.id, readySecondSession.session.id, "已有独立容器只能更新自己的会话，不能隐式重绑旧会话");
    assert.equal((await repository.getCollectionWatchTarget(target.id)).collection_session_id, ready.session.id);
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

module.exports = { gateConnectionString };
