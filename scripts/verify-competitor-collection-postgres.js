const assert = require("node:assert/strict");
const { Pool } = require("pg");
const { migrate } = require("../src/db/migrate");
const { createCompetitorCollectionRepository } = require("../src/db/repositories/competitor-collection-repository");
const { createCompetitorRepository } = require("../src/db/repositories/competitor-repository");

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
    const noteColumn = await pool.query(`
      SELECT is_nullable, column_default
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'competitor_profiles'
        AND column_name = 'account_note'
    `);
    assert.equal(noteColumn.rowCount, 1, 'account_note migration must create the column');
    assert.equal(noteColumn.rows[0].is_nullable, 'NO', 'account_note must remain non-null');
    assert.match(String(noteColumn.rows[0].column_default || ''), /''/, 'account_note must default to an empty string');

    await pool.query(`
      TRUNCATE TABLE
        competitor_collection_run_events,
        competitor_live_sessions,
        competitor_profiles,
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

    const profileRepository = createCompetitorRepository(pool);
    const seededProfile = await profileRepository.upsertProfile({
      uid: 'gate-note-profile',
      name: 'PG Gate 备注达人',
      avatar: '',
      summary: '1000',
      profileUrl: 'https://example.test/competitor?uid=gate-note-profile',
      sourceKeyword: 'gate-note-account',
      overview: {},
      rawPayload: {},
    });
    assert.equal(seededProfile.account_note, '', 'new profile must receive the default account note');
    const savedNote = await profileRepository.updateProfileNote(seededProfile.uid, '重点复盘晚场转化');
    assert.equal(savedNote?.account_note, '重点复盘晚场转化');
    const listedProfile = (await profileRepository.listProfiles({ keyword: 'gate-note-account' }))
      .find((profile) => profile.uid === seededProfile.uid);
    assert.equal(listedProfile?.account_note, '重点复盘晚场转化', 'repository list must round-trip account_note');
    const clearedNote = await profileRepository.updateProfileNote(seededProfile.uid, '');
    assert.equal(clearedNote?.account_note, '', 'account_note must support clearing');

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

    const heartbeatInput = { id: created.session.id, deviceId: "gate-device", containerId: "gate-container-a" };
    assert.equal(await repository.heartbeatCollectionSession({ ...heartbeatInput, deviceId: "wrong-device" }), null);
    assert.equal(await repository.heartbeatCollectionSession({ ...heartbeatInput, containerId: "gate-container-b" }), null);
    const heartbeat = await repository.heartbeatCollectionSession(heartbeatInput);
    assert.ok(heartbeat.last_heartbeat_at);
    const afterHeartbeat = await repository.getCollectionSession(created.session.id);
    assert.equal(afterHeartbeat.status, "needs_login", "心跳不能伪造登录成功");
    assert.equal(Number(afterHeartbeat.terminal_revision), 1, "心跳不能推动配置版本");
    assert.equal(afterHeartbeat.terminal_online, true);
    await pool.query("UPDATE competitor_collection_sessions SET status = 'disabled' WHERE id = $1", [created.session.id]);
    assert.equal(await repository.heartbeatCollectionSession(heartbeatInput), null, "停用不能被心跳复活");
    await pool.query("UPDATE competitor_collection_sessions SET status = 'unbound' WHERE id = $1", [created.session.id]);
    assert.equal(await repository.heartbeatCollectionSession(heartbeatInput), null, "退役不能被心跳复活");
    await pool.query("UPDATE competitor_collection_sessions SET status = 'needs_login' WHERE id = $1", [created.session.id]);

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
    // 既有目标补抓不受旧登录结论和过期心跳阻断，但任务租约与幂等规则不变。
    await pool.query("UPDATE competitor_collection_sessions SET status = 'needs_login', last_heartbeat_at = NOW() - INTERVAL '1 day' WHERE id = $1", [ready.session.id]);
    const manualCreation = await repository.createManualCollectionRun({
      watchTargetId: target.id,
      collectionSessionId: ready.session.id,
      scheduledFor,
      businessDate: now.toISOString().slice(0, 10),
    });
    const manual = manualCreation?.run;
    assert.equal(manual.status, "queued");
    assert.equal(manualCreation?.created, true);
    assert.equal(await repository.hasActiveCollectionRunsForTarget({ targetId: target.id }), true);

    const secondManualCreation = await repository.createManualCollectionRun({
      watchTargetId: secondTarget.id,
      collectionSessionId: readySecondSession.session.id,
      scheduledFor,
      businessDate: now.toISOString().slice(0, 10),
    });
    const secondManual = secondManualCreation?.run;
    assert.equal(secondManual.status, "queued");

    const claimed = await repository.claimNextCollectionRun({
      deviceId: "gate-device",
      collectionSessionId: ready.session.id,
      claimTtlSeconds: 300,
      now,
    });
    assert.equal(claimed?.status, "claimed");
    assert.ok(claimed?.claim_token, "the real database must issue a claim token");
    await pool.query("UPDATE competitor_collection_sessions SET status = 'ready' WHERE id = $1", [ready.session.id]);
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

    // 状态机门禁：重复点击手动补抓只能产生一条活动任务和一条排队语义。
    const [manualA, manualB] = await Promise.all([
      repository.createManualCollectionRun({
        watchTargetId: target.id,
        collectionSessionId: ready.session.id,
        scheduledFor: new Date(),
        businessDate: now.toISOString().slice(0, 10),
      }),
      repository.createManualCollectionRun({
        watchTargetId: target.id,
        collectionSessionId: ready.session.id,
        scheduledFor: new Date(),
        businessDate: now.toISOString().slice(0, 10),
      }),
    ]);
    assert.equal(manualA?.run?.id, manualB?.run?.id, "并发手动补抓必须收敛到同一活动任务");
    assert.equal(Number(Boolean(manualA?.created)) + Number(Boolean(manualB?.created)), 1, "只允许一次实际建单");
    const manualDeadlineRun = manualA.run;
    await pool.query(
      "UPDATE competitor_collection_runs SET claim_deadline_at = NOW() - INTERVAL '1 second' WHERE id = $1",
      [manualDeadlineRun.id]
    );
    const manualDeadlineTransitions = await repository.reconcileCollectionRunDeadlines();
    assert.equal(manualDeadlineTransitions.failed, 1, "手动任务在等待窗口结束后必须自动失败");
    const expiredManual = await repository.getCollectionRun(manualDeadlineRun.id);
    assert.equal(expiredManual.status, "failed");
    assert.equal(expiredManual.error_code, "TERMINAL_OFFLINE");

    // 手动任务允许一次 lease 自动重排；第二次 lease 失效必须终态失败。
    const leaseManualCreation = await repository.createManualCollectionRun({
      watchTargetId: target.id,
      collectionSessionId: ready.session.id,
      scheduledFor: new Date(),
      businessDate: now.toISOString().slice(0, 10),
    });
    const firstLeaseClaim = await repository.claimNextCollectionRun({
      deviceId: "gate-device",
      collectionSessionId: ready.session.id,
      claimTtlSeconds: 300,
      now: new Date(),
    });
    assert.equal(firstLeaseClaim?.id, leaseManualCreation?.run?.id);
    await pool.query("UPDATE competitor_collection_runs SET claim_expires_at = NOW() - INTERVAL '1 second' WHERE id = $1", [firstLeaseClaim.id]);
    const firstLeaseTransitions = await repository.reconcileCollectionRunDeadlines();
    assert.equal(firstLeaseTransitions.retrying, 1);
    const retriedManual = await repository.getCollectionRun(firstLeaseClaim.id);
    assert.equal(retriedManual.status, "retrying");
    assert.ok(retriedManual.claim_deadline_at, "自动重排的手动任务必须拥有新的独立截止");
    const secondLeaseClaim = await repository.claimNextCollectionRun({
      deviceId: "gate-device",
      collectionSessionId: ready.session.id,
      claimTtlSeconds: 300,
      now: new Date(),
    });
    assert.equal(secondLeaseClaim?.id, firstLeaseClaim.id);
    const dispatched = await repository.updateCollectionRunProgress({
      runId: secondLeaseClaim.id,
      deviceId: "gate-device",
      claimToken: secondLeaseClaim.claim_token,
      progress: "dispatched",
      executorInfo: { pluginVersion: "gate" },
    });
    assert.equal(dispatched?.status, "running", "dispatched 必须把 claimed 推进为 running");
    await pool.query("UPDATE competitor_collection_runs SET claim_expires_at = NOW() - INTERVAL '1 second' WHERE id = $1", [secondLeaseClaim.id]);
    const secondLeaseTransitions = await repository.reconcileCollectionRunDeadlines();
    assert.equal(secondLeaseTransitions.failed, 1);
    assert.equal((await repository.getCollectionRun(secondLeaseClaim.id)).status, "failed");

    // scheduled 的 SLA 先收敛为 missed；仅 SLA 时仍持有有效 lease 的 token 能迟到回传。
    const scheduledRows = await repository.createScheduledCollectionRuns({
      scheduledFor: new Date(now.getTime() + 60_000),
      businessDate: now.toISOString().slice(0, 10),
      retryDeadlineAt: new Date(now.getTime() + 15 * 60_000),
      now: new Date(),
    });
    const scheduledRun = scheduledRows.find((run) => run.collection_session_id === ready.session.id && run.watch_target_id === target.id);
    assert.ok(scheduledRun, "gate 必须得到会话 A 的 scheduled run");
    await pool.query("UPDATE competitor_collection_runs SET execution_sla_at = NOW() + INTERVAL '5 minutes' WHERE id = $1", [scheduledRun.id]);
    const scheduledClaim = await repository.claimNextCollectionRun({
      deviceId: "gate-device",
      collectionSessionId: ready.session.id,
      claimTtlSeconds: 600,
      now: new Date(),
    });
    assert.equal(scheduledClaim?.id, scheduledRun.id);
    await pool.query("UPDATE competitor_collection_runs SET execution_sla_at = NOW() - INTERVAL '1 second' WHERE id = $1", [scheduledClaim.id]);
    const slaTransitions = await repository.reconcileCollectionRunDeadlines();
    assert.equal(slaTransitions.missed, 1);
    const missedScheduled = await repository.getCollectionRun(scheduledClaim.id);
    assert.equal(missedScheduled.status, "missed");
    assert.equal(missedScheduled.late_report_claim_token, scheduledClaim.claim_token);
    const lateCompleted = await repository.completeCollectionRun({
      runId: scheduledClaim.id,
      deviceId: "gate-device",
      claimToken: scheduledClaim.claim_token,
      resultSnapshot: { snapshotState: "records", profile: { uid: "gate-late", name: "迟到回传" } },
      evidenceSnapshot: {},
      evidenceState: "available",
      evidenceErrorCode: "",
      capturedAt: new Date(),
      outcome: "completed",
      snapshotState: "records",
      projectionStatus: "pending",
    });
    assert.equal(lateCompleted?.status, "succeeded");
    assert.equal(lateCompleted?.terminal_report_claim_token, scheduledClaim.claim_token);
    const missedEvents = await pool.query(
      "SELECT event_type FROM competitor_collection_run_events WHERE run_id = $1 ORDER BY id",
      [scheduledClaim.id]
    );
    assert.ok(missedEvents.rows.some((row) => row.event_type === "run_missed"), "SLA 收敛必须在同一事务写入 run_missed 事件");

    // lease 在 SLA 前过期时可重领；旧 token 在新领取后绝不能覆盖新的执行。
    const secondScheduledRows = await repository.createScheduledCollectionRuns({
      scheduledFor: new Date(now.getTime() + 120_000),
      businessDate: now.toISOString().slice(0, 10),
      retryDeadlineAt: new Date(now.getTime() + 20 * 60_000),
      now: new Date(),
    });
    const secondScheduled = secondScheduledRows.find((run) => run.collection_session_id === ready.session.id && run.watch_target_id === target.id);
    assert.ok(secondScheduled);
    await pool.query("UPDATE competitor_collection_runs SET execution_sla_at = NOW() + INTERVAL '10 minutes' WHERE id = $1", [secondScheduled.id]);
    const oldClaim = await repository.claimNextCollectionRun({
      deviceId: "gate-device",
      collectionSessionId: ready.session.id,
      claimTtlSeconds: 300,
      now: new Date(),
    });
    assert.equal(oldClaim?.id, secondScheduled.id);
    await pool.query("UPDATE competitor_collection_runs SET claim_expires_at = NOW() - INTERVAL '1 second' WHERE id = $1", [oldClaim.id]);
    const oldLeaseTransitions = await repository.reconcileCollectionRunDeadlines();
    assert.equal(oldLeaseTransitions.retrying, 1);
    const reboundClaim = await repository.claimNextCollectionRun({
      deviceId: "gate-device",
      collectionSessionId: ready.session.id,
      claimTtlSeconds: 300,
      now: new Date(),
    });
    assert.equal(reboundClaim?.id, oldClaim.id);
    assert.notEqual(reboundClaim.claim_token, oldClaim.claim_token);
    const staleCompletion = await repository.completeCollectionRun({
      runId: oldClaim.id,
      deviceId: "gate-device",
      claimToken: oldClaim.claim_token,
      resultSnapshot: { snapshotState: "records" },
      evidenceSnapshot: {},
      evidenceState: "available",
      evidenceErrorCode: "",
      capturedAt: new Date(),
      outcome: "completed",
      snapshotState: "records",
      projectionStatus: "pending",
    });
    assert.equal(staleCompletion, null, "旧 claim token 不能在重领后覆盖 run");
    const reboundFailed = await repository.failCollectionRun({
      runId: reboundClaim.id,
      deviceId: "gate-device",
      claimToken: reboundClaim.claim_token,
      status: "failed",
      errorCode: "PARSE_FAILED",
      errorMessage: "gate cleanup",
      nextAttemptAt: null,
      outcome: "failed",
      snapshotState: "parse_failed",
      evidenceSnapshot: { sourceType: "buyin", searches: { primary: { empty: true, waitedMs: 12000 } } },
      evidenceState: "available",
    });
    assert.equal(reboundFailed?.status, "failed");
    assert.deepEqual(reboundFailed?.evidence_snapshot, {
      sourceType: "buyin",
      searches: { primary: { empty: true, waitedMs: 12000 } },
    });
    assert.equal(reboundFailed?.evidence_state, "available");

    const queuedBeforeRetireCreation = await repository.createManualCollectionRun({
      watchTargetId: target.id,
      collectionSessionId: ready.session.id,
      scheduledFor,
      businessDate: now.toISOString().slice(0, 10),
    });
    const queuedBeforeRetire = queuedBeforeRetireCreation?.run;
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
