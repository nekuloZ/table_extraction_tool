const assert = require("node:assert/strict");
const { Pool } = require("pg");

const { MIGRATION_GROUPS } = require("../src/db/migrations");
const { migrate } = require("../src/db/migrate");
const {
  createSheetMetricVersionRepository,
} = require("../src/db/repositories/sheet-metric-version-repository");
const { withTransaction } = require("../src/db/repositories/transaction");
const {
  createSheetInputVersionRepository,
} = require("../src/db/repositories/sheet-input-version-repository");
const {
  createLiveDataSheetRepository,
} = require("../src/db/repositories/live-data-sheet-repository");
const {
  createSheetInputVersioningService,
} = require("../src/services/sheet-input-versioning");
const {
  createSheetInputAdoptionService,
} = require("../src/services/sheet-input-adoption-service");
const { LIVE_METRIC_REGISTRY } = require("../src/domain/live-metric-registry");
const { QIANCHUAN_METRIC_REGISTRY } = require("../src/domain/qianchuan-metric-registry");
const {
  assertGateConnectionString,
} = require("./postgres-gate-harness");
const {
  seedLegacyFixture,
} = require("./verify-wave-1.5-room-identity");

function gateConnectionString() {
  return assertGateConnectionString(process.env.POSTGRES_GATE_URL);
}

async function migrateBeforeWave2b(pool) {
  const lifecycleIndex = MIGRATION_GROUPS.findIndex((group) => group.name === "sheet_lifecycle");
  assert.ok(lifecycleIndex > 0, "legacy fixture requires the sheet_lifecycle migration boundary");
  // 构造真实的生命周期升级前状态，不把后续依赖迁移提前混入遗留库。
  // 后续完整 migrate 仍运行所有组；新增组不必逐项维护排除名单。
  const migrations = MIGRATION_GROUPS
    .slice(0, lifecycleIndex)
    .flatMap((group) => group.migrations);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const migration of migrations) await client.query(migration);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function seedWave2bFixture(pool) {
  await pool.query(`
    INSERT INTO live_data_sheets (
      schedule_entry_id, business_date, room_name, host_name, account_name,
      operator_name, start_minute, end_minute, context_overridden
    )
    VALUES (1, '2026-10-10', '直播间 1', '主播 A', '大号', '中控 A', 600, 720, FALSE)
  `);
  await pool.query(`
    INSERT INTO qianchuan_data_sheets (
      schedule_entry_id, live_data_sheet_id, business_date, room_name,
      host_name, account_name, operator_name, start_minute, end_minute,
      context_overridden
    )
    VALUES (1, 1, '2026-10-10', '直播间 1', '实际主播', '大号', '中控 A', 600, 720, TRUE)
  `);
  await pool.query(`
    INSERT INTO snapshots (
      business_date, image_object_key, original_filename, mime_type,
      image_width, image_height, file_size, status, metrics, modules,
      live_data_sheet_id, room_name, account_name, profile_type
    )
    VALUES (
      '2026-10-10', 'gate/wave-2.png', 'wave-2.png', 'image/png',
      1280, 720, 1, 'success', '{}'::jsonb, '{}'::jsonb,
      1, '直播间 1', '大号', 'compass_live_dashboard'
    )
  `);
  await pool.query(`
    UPDATE live_data_sheets
    SET current_snapshot_id = 1,
        snapshot_versions = jsonb_build_object(
          '1:no_ocr',
          jsonb_build_object(
            'snapshotId', 1,
            'ocrRequestId', null,
            'rawMetrics', jsonb_build_object(
              'liveRevenue', jsonb_build_object('value', 100),
              'qianchuanSpend', jsonb_build_object('value', 25),
              'exposureCount', jsonb_build_object('value', 1000)
            ),
            'normalizedMetrics', '{}'::jsonb,
            'calculatedMetrics', '{}'::jsonb,
            'finalMetrics', '{}'::jsonb,
            'manualOverrides', '{}'::jsonb,
            'calculationWarnings', '[]'::jsonb,
            'status', 'needs_review'
          )
        )
    WHERE id = 1
  `);
  await pool.query(`
    UPDATE qianchuan_data_sheets
    SET raw_metrics = jsonb_build_object(
          'qianchuanGmv', jsonb_build_object('value', 200)
        ),
        final_metrics = jsonb_build_object(
          'qianchuanGmv', jsonb_build_object('value', 200)
        ),
        status = 'completed'
    WHERE id = 1
  `);
  await pool.query(`
    INSERT INTO live_data_sheets (
      schedule_entry_id, business_date, room_name, host_name, account_name,
      operator_name, start_minute, end_minute, context_overridden
    )
    VALUES (NULL, '2026-10-10', '未映射直播间', '主播 B', '小号', '中控 B', 720, 840, FALSE)
  `);
}

async function assertPreflightRejectsWithoutPartialWrite(pool) {
  await assert.rejects(migrate(pool), /live data sheet room identity preflight failed/);
  const result = await pool.query(`
    SELECT column_name
    FROM information_schema.columns
    WHERE table_name = 'live_data_sheets'
      AND column_name = 'room_id'
  `);
  assert.equal(result.rows.length, 0);
  const unresolved = await pool.query(
    "SELECT room_name FROM live_data_sheets WHERE room_name = '未映射直播间'"
  );
  assert.equal(unresolved.rows.length, 1);
  await pool.query(`
    UPDATE live_data_sheets
    SET room_name = '直播间 1'
    WHERE room_name = '未映射直播间'
  `);
}

async function assertWave2bSchema(pool) {
  const sheets = await pool.query(`
    SELECT
      live.room_id AS live_room_id,
      live.room_name_snapshot AS live_room_name_snapshot,
      live.schedule_context AS live_schedule_context,
      live.actual_context AS live_actual_context,
      live.current_version_id AS live_current_version_id,
      live.confirmed_version_id AS live_confirmed_version_id,
      qianchuan.room_id AS qianchuan_room_id,
      qianchuan.actual_context AS qianchuan_actual_context,
      qianchuan.current_version_id AS qianchuan_current_version_id,
      qianchuan.confirmed_version_id AS qianchuan_confirmed_version_id,
      snapshot.room_id AS snapshot_room_id
    FROM live_data_sheets AS live
    JOIN qianchuan_data_sheets AS qianchuan ON qianchuan.id = 1
    JOIN snapshots AS snapshot ON snapshot.id = 1
    WHERE live.id = 1
  `);
  assert.equal(sheets.rows.length, 1);
  const row = sheets.rows[0];
  assert.equal(row.live_room_id, 1);
  assert.equal(row.live_room_name_snapshot, "直播间 1");
  assert.equal(row.live_schedule_context.room_id, 1);
  assert.deepEqual(row.live_actual_context, {});
  assert.equal(row.qianchuan_room_id, 1);
  assert.equal(row.qianchuan_actual_context.host_name, "实际主播");
  assert.equal(row.snapshot_room_id, 1);
  assert.ok(row.live_current_version_id);
  assert.equal(row.live_confirmed_version_id, null);
  assert.ok(row.qianchuan_current_version_id);
  assert.equal(
    row.qianchuan_confirmed_version_id,
    row.qianchuan_current_version_id
  );

  const versions = await pool.query(`
    SELECT id, live_data_sheet_id, snapshot_id, ocr_request_id, origin,
           calculation_version, version_data, caused_by_metric_version_id,
           calculated_metrics
    FROM sheet_metric_versions
    WHERE live_data_sheet_id = 1
    ORDER BY id
  `);
  assert.equal(versions.rows.length, 2);
  assert.equal(Number(versions.rows[0].snapshot_id), 1);
  assert.equal(versions.rows[0].ocr_request_id, "no_ocr");
  assert.equal(versions.rows[0].origin, "legacy_snapshot");
  assert.equal(versions.rows[0].calculation_version, "legacy-v1");
  assert.equal(versions.rows[0].version_data.rawMetrics.liveRevenue.value, 100);
  assert.equal(versions.rows[1].origin, "system_recalculation");
  assert.equal(versions.rows[1].calculation_version, "live-metrics-v2");
  assert.equal(
    Number(versions.rows[1].caused_by_metric_version_id),
    Number(versions.rows[0].id)
  );
  assert.equal(
    Number(versions.rows[1].calculated_metrics.costPerThousandExposure.value),
    25
  );

  const qianchuanVersion = await pool.query(`
    SELECT snapshot_id, origin, calculation_version, version_data
    FROM sheet_metric_versions
    WHERE qianchuan_data_sheet_id = 1
  `);
  assert.equal(qianchuanVersion.rows.length, 1);
  assert.equal(qianchuanVersion.rows[0].snapshot_id, null);
  assert.equal(qianchuanVersion.rows[0].origin, "legacy_snapshot");
  assert.equal(qianchuanVersion.rows[0].calculation_version, "legacy-v1");
  assert.equal(
    qianchuanVersion.rows[0].version_data.rawMetrics.qianchuanGmv.value,
    200
  );
}

async function assertAppendOnlyVersionStore(pool) {
  const repository = createSheetMetricVersionRepository(pool);
  const appended = await repository.appendCurrentVersion({
    sheetType: "live",
    sheetId: 1,
    snapshotId: 1,
    ocrRequestId: "request-2",
    versionData: { snapshotId: 1, ocrRequestId: "request-2", status: "completed" },
  });
  assert.ok(appended.version.id);
  assert.equal(appended.version.origin, "snapshot_capture");
  assert.equal(appended.version.calculation_version, "legacy-v1");
  assert.equal(appended.sheet.current_version_id, appended.version.id);

  const latest = await repository.findLatestVersion({
    sheetType: "live",
    sheetId: 1,
    snapshotId: 1,
    ocrRequestId: "request-2",
  });
  assert.equal(latest.id, appended.version.id);
  const count = await pool.query(
    "SELECT COUNT(*)::int AS count FROM sheet_metric_versions WHERE live_data_sheet_id = 1"
  );
  assert.equal(count.rows[0].count, 3);
}

async function assertRecoveryVersionRollsBackWithLifecycleTransaction(pool) {
  const repository = createSheetMetricVersionRepository(pool);
  const before = await pool.query(
    "SELECT COUNT(*)::int AS count FROM sheet_metric_versions WHERE live_data_sheet_id = 1"
  );
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const recovered = await repository.appendRecoveryRecord({
      client,
      sheetType: "live",
      sheetId: 1,
      versionData: {
        recoveryReason: "manual_reset",
        rawMetrics: { liveRevenue: { value: 100 } },
      },
    });
    assert.equal(recovered.version.snapshot_id, null);
    assert.equal(recovered.version.origin, "recovery");
    assert.equal(recovered.version.version_data.recoveryReason, "manual_reset");
    assert.equal(recovered.sheet.current_version_id, recovered.version.id);
    await client.query("ROLLBACK");
  } finally {
    client.release();
  }
  const after = await pool.query(
    "SELECT COUNT(*)::int AS count FROM sheet_metric_versions WHERE live_data_sheet_id = 1"
  );
  assert.equal(after.rows[0].count, before.rows[0].count);
}

async function assertInputVersioningSchema(pool) {
  const inputRepository = createSheetInputVersionRepository(pool);
  const versionRepository = createSheetMetricVersionRepository(pool);
  const root = await inputRepository.createInput({
    sheetType: "live",
    sourceType: "plugin_auto",
    submissionKey: "gate-live-1",
    payloadHash: "a".repeat(64),
    inputSchemaVersion: "live-v1",
    basePatch: { liveRevenue: { value: 100 } },
    rawPayload: { source: "gate" },
    evidence: [
      {
        objectKey: "gate/input.png",
        contentSha256: "b".repeat(64),
      },
    ],
    sourceMetadata: { pluginVersion: "gate" },
  });
  assert.equal(root.live_data_sheet_id, null);
  assert.equal(root.qianchuan_data_sheet_id, null);
  const unresolvedBeforeAssignment = await inputRepository.listUnresolvedPluginInputs({
    sheetType: "live",
  });
  assert.equal(unresolvedBeforeAssignment.some((input) => input.id === root.id), true);

  await assert.rejects(
    versionRepository.appendCurrentVersion({
      sheetType: "live",
      sheetId: 1,
      origin: "input_adoption",
      inputVersionId: root.id,
      versionData: { baseMetrics: { liveRevenue: { value: 100 } } },
    }),
    /input target must match/i
  );

  const assigned = await inputRepository.createInput({
    sheetType: "live",
    sheetId: 1,
    parentInputVersionId: root.id,
    sourceType: "plugin_auto",
    submissionKey: root.submission_key,
    payloadHash: root.payload_hash,
    inputSchemaVersion: root.input_schema_version,
    basePatch: root.base_patch,
    rawPayload: root.raw_payload,
    evidence: root.evidence,
    sourceMetadata: root.source_metadata,
    reviewReasonCode: "SHEET_INPUT_MANUAL_REVIEW_REQUIRED",
  });
  const adopted = await versionRepository.appendCurrentVersion({
    sheetType: "live",
    sheetId: 1,
    origin: "input_adoption",
    inputVersionId: assigned.id,
    versionData: {
      baseMetrics: { liveRevenue: { value: 100 } },
      calculatedMetrics: { liveRevenue: { value: 100 } },
      finalMetrics: {},
      calculationWarnings: [],
      calculationVersion: "live-input-v1",
    },
  });
  assert.equal(Number(adopted.version.input_version_id), assigned.id);
  assert.equal(adopted.version.base_metrics.liveRevenue.value, 100);
  assert.equal(adopted.version.origin, "input_adoption");
  const unresolvedAfterAssignment = await inputRepository.listUnresolvedPluginInputs({
    sheetType: "live",
  });
  assert.equal(unresolvedAfterAssignment.some((input) => input.id === root.id), false);

  await assert.rejects(
    versionRepository.appendCurrentVersion({
      sheetType: "live",
      sheetId: 1,
      origin: "input_adoption",
      inputVersionId: assigned.id,
      versionData: { baseMetrics: { liveRevenue: { value: 101 } } },
    }),
    /sheet_metric_versions_input_adoption_idx|duplicate key/i
  );

  const ignored = await inputRepository.createInput({
    sheetType: "live",
    sheetId: 1,
    sourceType: "ocr_manual",
    submissionKey: "gate-ocr-1",
    payloadHash: "c".repeat(64),
    inputSchemaVersion: "live-v1",
    basePatch: { refundAmount: { value: 1 } },
    rawPayload: { source: "gate-ocr" },
    evidence: [
      {
        objectKey: "gate/ocr.png",
        contentSha256: "d".repeat(64),
      },
    ],
    sourceMetadata: { ocrRaw: null },
    actorId: "gate",
  });
  const ignoredEvent = await inputRepository.appendIgnoredEvent({
    inputVersionId: ignored.id,
    reason: "gate coverage",
    actorId: "gate",
  });
  assert.equal(Number(ignoredEvent.input_version_id), ignored.id);
  const pending = await inputRepository.listPendingInputsForSheet({
    sheetType: "live",
    sheetId: 1,
  });
  assert.equal(pending.some((input) => input.id === ignored.id), false);
}

function pluginSubmission({ submissionKey, basePatch, rawPayload }) {
  return {
    sheetType: "live",
    sheetId: 1,
    sourceType: "plugin_auto",
    submissionKey,
    inputSchemaVersion: "live-v1",
    basePatch,
    rawPayload,
    evidence: [
      {
        objectKey: `gate/${submissionKey}.png`,
        contentSha256: "e".repeat(64),
      },
    ],
    sourceMetadata: { pluginVersion: "gate" },
  };
}

function inputService(repository) {
  return createSheetInputVersioningService({
    repository,
    registries: {
      live: LIVE_METRIC_REGISTRY,
      qianchuan: QIANCHUAN_METRIC_REGISTRY,
    },
    tokenSecret: "wave-2-postgres-gate",
  });
}

async function assertRootInputIdempotencyAndConflict(pool) {
  const repository = createSheetInputVersionRepository(pool);
  const submission = pluginSubmission({
    submissionKey: "gate-concurrent-submission",
    basePatch: { liveRevenue: { value: 120 } },
    rawPayload: { capture: "same" },
  });
  let waitingWriters = 0;
  let releaseWriters;
  const writersReady = new Promise((resolve) => {
    releaseWriters = resolve;
  });
  function concurrentRepository() {
    return {
      ...repository,
      async createInput(input) {
        waitingWriters += 1;
        if (waitingWriters === 2) releaseWriters();
        await writersReady;
        return repository.createInput(input);
      },
    };
  }
  const [left, right] = await Promise.all([
    inputService(concurrentRepository()).persistRootCandidate(submission),
    inputService(concurrentRepository()).persistRootCandidate(submission),
  ]);
  assert.deepEqual(
    [left.idempotent, right.idempotent].sort(),
    [false, true]
  );
  assert.equal(Number(left.input.id), Number(right.input.id));

  const conflict = await inputService(repository).persistRootCandidate(
    pluginSubmission({
      submissionKey: "gate-concurrent-submission",
      basePatch: { liveRevenue: { value: 121 } },
      rawPayload: { capture: "different" },
    })
  );
  assert.equal(conflict.idempotent, false);
  assert.equal(conflict.submissionConflict, true);
  assert.equal(conflict.input.review_reason_code, "SHEET_INPUT_SUBMISSION_CONFLICT");

  const rows = await pool.query(
    `
      SELECT id
      FROM sheet_input_versions
      WHERE sheet_type = 'live'
        AND source_type = 'plugin_auto'
        AND submission_key = 'gate-concurrent-submission'
        AND parent_input_version_id IS NULL
      ORDER BY id
    `
  );
  assert.equal(rows.rowCount, 2);
}

async function assertInputCrossDomainConstraint(pool) {
  const repository = createSheetInputVersionRepository(pool);
  const root = await repository.createInput({
    sheetType: "live",
    sourceType: "plugin_auto",
    submissionKey: "gate-cross-domain-root",
    payloadHash: "f".repeat(64),
    inputSchemaVersion: "live-v1",
    basePatch: { liveRevenue: { value: 10 } },
    rawPayload: { source: "gate" },
    evidence: [],
    sourceMetadata: { pluginVersion: "gate" },
  });
  await assert.rejects(
    repository.createInput({
      sheetType: "qianchuan",
      sheetId: 1,
      parentInputVersionId: root.id,
      sourceType: "plugin_auto",
      submissionKey: root.submission_key,
      payloadHash: root.payload_hash,
      inputSchemaVersion: "qianchuan-v1",
      basePatch: {},
      rawPayload: { source: "gate" },
      evidence: [],
      sourceMetadata: { pluginVersion: "gate" },
    }),
    /parent must be in the same domain/i
  );
  const childRows = await pool.query(
    `SELECT COUNT(*)::int AS count FROM sheet_input_versions WHERE parent_input_version_id = $1`,
    [root.id]
  );
  assert.equal(childRows.rows[0].count, 0);
}

async function assertUnreadableEvidenceBlocksAdoption(pool) {
  const repository = createSheetInputVersionRepository(pool);
  const candidate = await repository.createInput({
    sheetType: "live",
    sheetId: 1,
    sourceType: "ocr_manual",
    submissionKey: "gate-unreadable-evidence",
    payloadHash: "1".repeat(64),
    inputSchemaVersion: "live-v1",
    basePatch: { liveRevenue: { value: 100 } },
    rawPayload: { source: "gate" },
    evidence: [{ objectKey: "gate/missing.png", contentSha256: "2".repeat(64) }],
    sourceMetadata: { ocrRaw: null },
  });
  const before = await pool.query(
    "SELECT COUNT(*)::int AS count FROM sheet_metric_versions WHERE input_version_id = $1",
    [candidate.id]
  );
  const sheet = (await pool.query("SELECT * FROM live_data_sheets WHERE id = 1")).rows[0];
  const adoption = createSheetInputAdoptionService({
    pool,
    sheetType: "live",
    repository: {
      async listDependents() {
        return [];
      },
      async getSheet() {
        return sheet;
      },
    },
    inputService: {},
    inputRepository: repository,
    versionRepository: {},
    getSheet: async () => sheet,
    canWriteSheet: () => true,
    verifyEvidence: async () => {
      const error = new Error("candidate evidence unavailable");
      error.code = "EVIDENCE_UNAVAILABLE";
      throw error;
    },
    runLifecycle: async (sheetId, options, operation) => {
      assert.equal(sheetId, 1);
      assert.equal(options.expectedRevision, Number(sheet.revision));
      return operation({ client: pool, sheet, lockedSheets: [sheet] });
    },
    calculate: async () => ({ metrics: {} }),
    calculationVersion: "gate-v1",
  });
  await assert.rejects(
    () =>
      adoption.adoptCandidate({
        sheetId: 1,
        inputVersionId: candidate.id,
        expectedRevision: Number(sheet.revision),
      }),
    { code: "EVIDENCE_UNAVAILABLE" }
  );
  const after = await pool.query(
    "SELECT COUNT(*)::int AS count FROM sheet_metric_versions WHERE input_version_id = $1",
    [candidate.id]
  );
  assert.equal(after.rows[0].count, before.rows[0].count);
  assert.ok(await repository.getInput(candidate.id));
}

async function assertCompletedDownstreamBlocksOrdinaryAdoption(pool) {
  const inserted = await pool.query(
    `
      INSERT INTO live_data_sheets (
        business_date, room_id, room_name, room_name_snapshot, host_name, account_name,
        start_minute, end_minute, status, occurrence_state, has_actual_input, predecessor_sheet_id
      )
      VALUES ('2026-10-10', 1, '直播间 1', '直播间 1', '接播主播', '大号', 720, 840, 'completed', 'recorded', TRUE, 1)
      RETURNING *
    `
  );
  const downstream = inserted.rows[0];
  const inputRepository = createSheetInputVersionRepository(pool);
  const candidate = await inputRepository.createInput({
    sheetType: "live",
    sheetId: 1,
    sourceType: "manual_calculated",
    submissionKey: "gate-completed-downstream",
    payloadHash: "3".repeat(64),
    inputSchemaVersion: "live-v1",
    basePatch: { liveRevenue: { value: 150 } },
    rawPayload: { inputMethod: "manual_calculated" },
    evidence: [],
    sourceMetadata: { calculationReason: "gate manual calculation" },
  });
  const repository = createLiveDataSheetRepository(pool);
  const versionRepository = createSheetMetricVersionRepository(pool);
  const root = await repository.getSheet(1);
  const adoption = createSheetInputAdoptionService({
    pool,
    sheetType: "live",
    repository,
    inputService: {},
    inputRepository,
    versionRepository,
    getSheet: async () => root,
    canWriteSheet: () => true,
    runLifecycle: async (sheetId, options, operation) => {
      assert.equal(sheetId, 1);
      assert.equal(options.expectedRevision, Number(root.revision));
      return operation({ client: pool, sheet: root, lockedSheets: [root, downstream] });
    },
    calculate: async () => ({ metrics: {} }),
    calculationVersion: "gate-v1",
  });
  const result = await adoption.adoptCandidate({
    sheetId: 1,
    inputVersionId: candidate.id,
    expectedRevision: Number(root.revision),
  });
  assert.equal(result.code, "SHEET_DOWNSTREAM_COMPLETED_CONFLICT");
  assert.deepEqual(result.details.affectedSheetIds, [Number(downstream.id)]);
  assert.equal(await inputRepository.getAdoptedMetricVersionId(candidate.id), null);
}

async function assertReopenAndAdoptRollsBackAsOneTransaction(pool) {
  const repository = createLiveDataSheetRepository(pool);
  const inputRepository = createSheetInputVersionRepository(pool);
  const root = await repository.getSheet(1);
  const downstream = (
    await pool.query(
      `SELECT * FROM live_data_sheets WHERE predecessor_sheet_id = 1 ORDER BY id LIMIT 1`
    )
  ).rows[0];
  assert.equal(downstream.status, "completed");
  const candidate = await inputRepository.createInput({
    sheetType: "live",
    sheetId: 1,
    sourceType: "manual_calculated",
    submissionKey: "gate-reopen-rollback",
    payloadHash: "4".repeat(64),
    inputSchemaVersion: "live-v1",
    basePatch: { liveRevenue: { value: 160 } },
    rawPayload: { inputMethod: "manual_calculated" },
    evidence: [],
    sourceMetadata: { calculationReason: "gate transaction rollback" },
  });
  const versionRepository = createSheetMetricVersionRepository(pool);
  const before = await pool.query(
    "SELECT COUNT(*)::int AS count FROM sheet_metric_versions WHERE live_data_sheet_id IN (1, $1)",
    [downstream.id]
  );
  let appendCount = 0;
  const adoption = createSheetInputAdoptionService({
    pool,
    sheetType: "live",
    repository,
    inputService: {},
    inputRepository,
    versionRepository: {
      findCurrentVersion: (input) => versionRepository.findCurrentVersion(input),
      appendCurrentVersion: async (input) => {
        appendCount += 1;
        if (appendCount === 2) throw new Error("forced downstream version failure");
        return versionRepository.appendCurrentVersion(input);
      },
    },
    getSheet: async () => repository.getSheet(1),
    canWriteSheet: () => true,
    runLifecycle: async (_sheetId, _options, operation) =>
      withTransaction(pool, async (client) => {
        const lockedRows = await client.query(
          `SELECT * FROM live_data_sheets WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE`,
          [[1, Number(downstream.id)]]
        );
        const lockedRoot = lockedRows.rows.find((row) => Number(row.id) === 1);
        return operation({ client, sheet: lockedRoot, lockedSheets: lockedRows.rows });
      }),
    calculate: async ({ baseMetrics }) => ({ metrics: baseMetrics, warnings: [] }),
    calculationVersion: "gate-v1",
  });
  await assert.rejects(
    () =>
      adoption.reopenAndAdoptCandidate({
        sheetId: 1,
        inputVersionId: candidate.id,
        expectedRevision: Number(root.revision),
        completedRevisions: { [downstream.id]: Number(downstream.revision) },
      }),
    /forced downstream version failure/
  );
  const after = await pool.query(
    "SELECT COUNT(*)::int AS count FROM sheet_metric_versions WHERE live_data_sheet_id IN (1, $1)",
    [downstream.id]
  );
  assert.equal(after.rows[0].count, before.rows[0].count);
  assert.equal(await inputRepository.getAdoptedMetricVersionId(candidate.id), null);
}

async function main() {
  const pool = new Pool({ connectionString: gateConnectionString(), max: 3 });
  try {
    await seedLegacyFixture(pool);
    await migrateBeforeWave2b(pool);
    const beforeUpgrade = await pool.query(`SELECT
      to_regclass('sheet_input_versions') AS input_versions,
      to_regclass('snapshot_deletion_keys') AS deletion_keys,
      to_regclass('plugin_capture_contexts') AS capture_contexts`);
    assert.equal(beforeUpgrade.rows[0].input_versions, null);
    assert.equal(beforeUpgrade.rows[0].deletion_keys, null);
    assert.equal(beforeUpgrade.rows[0].capture_contexts, null);
    await seedWave2bFixture(pool);
    await assertPreflightRejectsWithoutPartialWrite(pool);
    await migrate(pool);
    await assertWave2bSchema(pool);
    await migrate(pool);
    // 排除只影响遗留库夹具；完整迁移及重放必须真正安装删除保护。
    const deletionSchema = await pool.query(`SELECT
      to_regclass('snapshot_deletion_keys') IS NOT NULL AS has_ledger,
      to_regclass('plugin_capture_contexts') IS NOT NULL AS has_capture_contexts,
      EXISTS (SELECT 1 FROM pg_trigger
        WHERE tgrelid = 'sheet_input_versions'::regclass
          AND tgname = 'protect_snapshot_input_evidence'
          AND tgenabled = 'O' AND NOT tgisinternal) AS has_evidence_guard,
      EXISTS (SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'snapshot_deletion_keys'
          AND column_name = 'backup_request_id') AS has_request_ledger`);
    assert.deepEqual(deletionSchema.rows[0], {
      has_ledger: true, has_capture_contexts: true,
      has_evidence_guard: true, has_request_ledger: true,
    });
    const replayed = await pool.query(
      "SELECT COUNT(*)::int AS count FROM sheet_metric_versions WHERE live_data_sheet_id = 1"
    );
  assert.equal(replayed.rows[0].count, 2);
    await assertAppendOnlyVersionStore(pool);
    await assertRecoveryVersionRollsBackWithLifecycleTransaction(pool);
    await assertInputVersioningSchema(pool);
    await assertRootInputIdempotencyAndConflict(pool);
    await assertInputCrossDomainConstraint(pool);
    await assertUnreadableEvidenceBlocksAdoption(pool);
    await assertCompletedDownstreamBlocksOrdinaryAdoption(pool);
    await assertReopenAndAdoptRollsBackAsOneTransaction(pool);
    console.log("Wave 2.b/2.c-2 sheet lifecycle PostgreSQL gate passed");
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
  assertPreflightRejectsWithoutPartialWrite,
  assertRecoveryVersionRollsBackWithLifecycleTransaction,
  assertInputVersioningSchema,
  assertInputCrossDomainConstraint,
  assertRootInputIdempotencyAndConflict,
  assertUnreadableEvidenceBlocksAdoption,
  assertCompletedDownstreamBlocksOrdinaryAdoption,
  assertReopenAndAdoptRollsBackAsOneTransaction,
  assertWave2bSchema,
  seedWave2bFixture,
};
