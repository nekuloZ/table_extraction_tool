const assert = require("node:assert/strict");
const { Pool } = require("pg");
const { migrate } = require("../src/db/migrate");
const {
  createLiveDataSheetRepository,
  createQianchuanDataSheetRepository,
} = require("../src/db");
const {
  createScheduleMutationRepository,
} = require("../src/db/repositories/schedule-mutation-repository");
const {
  createScheduleProjectionTaskRepository,
} = require("../src/db/repositories/schedule-projection-task-repository");
const {
  createScheduleProjectionWorker,
} = require("../src/services/schedule-projection-worker");
const { createSheetDayProjection } = require("../src/services/sheet-day-projection");
const { historyClassification } = require("../src/services/sheet-history-classifier");
const { assertGateConnectionString } = require("./postgres-gate-harness");

function gateConnectionString() {
  return assertGateConnectionString(process.env.POSTGRES_GATE_URL);
}

async function prepareRoom(pool) {
  await pool.query(`
    INSERT INTO schedule_rooms (slot_index, name)
    VALUES (1, '删除归档验证直播间')
    ON CONFLICT (slot_index) DO UPDATE SET name = EXCLUDED.name
  `);
}

async function createScheduleEntry(pool, {
  businessDate,
  startMinute = 600,
  endMinute = 720,
}) {
  const result = await pool.query(
    `
      INSERT INTO schedule_entries (
        schedule_date, room_id, room_name_snapshot, host_names,
        account_name, start_minute, end_minute, revision
      )
      VALUES ($1::date, 1, '删除归档验证直播间', '["验证主播"]'::jsonb, '验证账号', $2, $3, 1)
      RETURNING *
    `,
    [businessDate, startMinute, endMinute]
  );
  return result.rows[0];
}

async function enqueueProjection(pool, businessDate) {
  await pool.query(
    `
      INSERT INTO schedule_projection_tasks (
        business_date, projection_type, generation, status, attempt_count
      ) VALUES ($1::date, 'data_sheets', 1, 'pending', 0)
      ON CONFLICT (business_date, projection_type) DO UPDATE SET
        generation = schedule_projection_tasks.generation + 1,
        status = 'pending',
        attempt_count = 0,
        last_error = NULL,
        last_error_code = NULL,
        last_error_details = NULL,
        next_attempt_at = NOW(),
        claim_token = NULL,
        lease_until = NULL,
        updated_at = NOW()
    `,
    [businessDate]
  );
}

function createWorker(pool) {
  return createScheduleProjectionWorker({
    repository: createScheduleProjectionTaskRepository(pool),
    projector: createSheetDayProjection({
      pool,
      liveDataSheetRepository: createLiveDataSheetRepository(pool),
      qianchuanDataSheetRepository: createQianchuanDataSheetRepository(pool),
    }),
    onWarning() {},
  });
}

async function pairByLiveId(pool, liveId) {
  const result = await pool.query(
    `
      SELECT
        live.id AS live_id,
        live.schedule_entry_id,
        live.business_date,
        live.status AS live_status,
        live.occurrence_state AS live_occurrence_state,
        live.has_actual_input,
        qian.id AS qian_id,
        qian.status AS qian_status
      FROM live_data_sheets AS live
      JOIN qianchuan_data_sheets AS qian ON qian.live_data_sheet_id = live.id
      WHERE live.id = $1
    `,
    [liveId]
  );
  assert.equal(result.rowCount, 1);
  return result.rows[0];
}

async function projectPair(pool, worker, businessDate) {
  const entry = await createScheduleEntry(pool, { businessDate });
  await enqueueProjection(pool, businessDate);
  const projected = await worker.drain({ limit: 1 });
  assert.equal(projected.outcomes[0].task.businessDate, businessDate);
  assert.equal(projected.succeeded, 1);
  const result = await pool.query(
    `
      SELECT live.id AS live_id
      FROM live_data_sheets AS live
      WHERE live.schedule_entry_id = $1
    `,
    [entry.id]
  );
  assert.equal(result.rowCount, 1);
  return { entry, ...(await pairByLiveId(pool, result.rows[0].live_id)) };
}

async function assertNormalDeletionRemovesProjectedSheets(pool, mutationRepository, worker) {
  const pair = await projectPair(pool, worker, "2026-10-20");
  const removed = await mutationRepository.executeScheduleMutation(
    { entryIds: [pair.entry.id] },
    (commands) => commands.deleteEntry(pair.entry.id, Number(pair.entry.revision))
  );
  assert.equal(Number(removed.id), Number(pair.entry.id));

  const after = await pool.query(
    `
      SELECT
        EXISTS (SELECT 1 FROM schedule_entries WHERE id = $1) AS schedule_exists,
        EXISTS (SELECT 1 FROM live_data_sheets WHERE id = $2) AS live_exists,
        EXISTS (SELECT 1 FROM qianchuan_data_sheets WHERE id = $3) AS qian_exists
    `,
    [pair.entry.id, pair.live_id, pair.qian_id]
  );
  assert.deepEqual(after.rows[0], {
    schedule_exists: false,
    live_exists: false,
    qian_exists: false,
  });
}

async function assertLegacyOrphanIsVisibleThenArchived(pool, worker) {
  const pair = await projectPair(pool, worker, "2026-10-21");
  await pool.query("DELETE FROM schedule_entries WHERE id = $1", [pair.entry.id]);

  const before = await pairByLiveId(pool, pair.live_id);
  assert.equal(before.schedule_entry_id, null);
  assert.equal(before.business_date.getFullYear(), 2026);
  assert.equal(before.business_date.getMonth() + 1, 10);
  assert.equal(before.business_date.getDate(), 21);
  assert.equal(before.live_occurrence_state, "waiting");
  assert.equal(before.has_actual_input, false);
  assert.deepEqual(
    historyClassification({
      schedule_entry_id: before.schedule_entry_id,
      status: before.live_status,
      occurrence_state: before.live_occurrence_state,
      has_actual_input: before.has_actual_input,
    }),
    { isHistory: false, readOnlyReason: null }
  );

  await enqueueProjection(pool, "2026-10-21");
  const projected = await worker.drain({ limit: 1 });
  assert.equal(projected.succeeded, 1);
  assert.equal(projected.outcomes[0].projection.archived.live, 1);
  assert.equal(projected.outcomes[0].projection.archived.qianchuan, 1);

  const after = await pairByLiveId(pool, pair.live_id);
  assert.equal(after.live_status, "not_started");
  assert.equal(after.live_occurrence_state, "not_started");
  assert.equal(after.qian_status, "not_started");
}

async function assertActualInputOrphanRemainsProtected(pool, worker) {
  const pair = await projectPair(pool, worker, "2026-10-22");
  await pool.query(
    `
      UPDATE live_data_sheets
      SET has_actual_input = TRUE,
          actual_input_at = NOW(),
          raw_metrics = '{"liveRevenue": 100}'::jsonb
      WHERE id = $1
    `,
    [pair.live_id]
  );
  await pool.query("DELETE FROM schedule_entries WHERE id = $1", [pair.entry.id]);

  const before = await pairByLiveId(pool, pair.live_id);
  await enqueueProjection(pool, "2026-10-22");
  const projected = await worker.drain({ limit: 1 });
  assert.equal(projected.succeeded, 1);

  const after = await pairByLiveId(pool, pair.live_id);
  assert.equal(after.live_status, before.live_status);
  assert.equal(after.live_occurrence_state, before.live_occurrence_state);
  assert.equal(after.qian_status, before.qian_status);
  assert.equal(after.has_actual_input, true);
}

async function main() {
  const pool = new Pool({ connectionString: gateConnectionString(), max: 5 });
  try {
    await migrate(pool);
    await prepareRoom(pool);
    const worker = createWorker(pool);
    const mutationRepository = createScheduleMutationRepository(pool);
    await assertNormalDeletionRemovesProjectedSheets(pool, mutationRepository, worker);
    await assertLegacyOrphanIsVisibleThenArchived(pool, worker);
    await assertActualInputOrphanRemainsProtected(pool, worker);
    console.log("Schedule deletion archive PostgreSQL gate passed");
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
