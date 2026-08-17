const assert = require("node:assert/strict");
const { Pool } = require("pg");
const { migrate } = require("../src/db/migrate");
const {
  createLiveDataSheetRepository,
  createQianchuanDataSheetRepository,
} = require("../src/db");
const {
  createScheduleProjectionTaskRepository,
} = require("../src/db/repositories/schedule-projection-task-repository");
const {
  createScheduleProjectionWorker,
} = require("../src/services/schedule-projection-worker");
const {
  FACTUAL_CONFLICT_CODE,
  createSheetDayProjection,
} = require("../src/services/sheet-day-projection");
const { assertGateConnectionString } = require("./postgres-gate-harness");

function gateConnectionString() {
  return assertGateConnectionString(process.env.POSTGRES_GATE_URL);
}

async function enqueue(pool, businessDate) {
  await pool.query(
    `
      UPDATE schedule_projection_tasks
      SET generation = generation + 1,
          status = 'pending',
          attempt_count = 0,
          last_error = NULL,
          last_error_code = NULL,
          last_error_details = NULL,
          next_attempt_at = NULL,
          claim_token = NULL,
          lease_until = NULL,
          updated_at = NOW()
      WHERE business_date = $1::date
        AND projection_type = 'data_sheets'
    `,
    [businessDate]
  );
}

async function main() {
  const pool = new Pool({ connectionString: gateConnectionString(), max: 5 });
  try {
    await migrate(pool);
    await pool.query(
      `
        INSERT INTO schedule_rooms (slot_index, name)
        VALUES (1, '投影验证直播间')
        ON CONFLICT (slot_index) DO UPDATE SET name = EXCLUDED.name
      `
    );
    const entry = await pool.query(
      `
        INSERT INTO schedule_entries (
          schedule_date, room_id, room_name_snapshot, host_names,
          account_name, start_minute, end_minute, revision
        )
        VALUES ('2026-10-10', 1, '投影验证直播间', '["投影主播"]'::jsonb,
          '投影账号', 600, 720, 1)
        RETURNING id
      `
    );
    assert.ok(entry.rows[0]?.id);
    await pool.query(
      `
        INSERT INTO schedule_projection_tasks (
          business_date, projection_type, generation, status, attempt_count
        )
        VALUES ('2026-10-10', 'data_sheets', 1, 'pending', 0)
      `
    );

    const taskRepository = createScheduleProjectionTaskRepository(pool);
    const projector = createSheetDayProjection({
      pool,
      liveDataSheetRepository: createLiveDataSheetRepository(pool),
      qianchuanDataSheetRepository: createQianchuanDataSheetRepository(pool),
    });
    const worker = createScheduleProjectionWorker({ repository: taskRepository, projector });
    const first = await worker.drain({ limit: 1 });
    assert.equal(first.succeeded, 1);
    assert.equal(first.blocked, 0);

    let live = await pool.query(`SELECT * FROM live_data_sheets`);
    let qianchuan = await pool.query(`SELECT * FROM qianchuan_data_sheets`);
    assert.equal(live.rowCount, 1);
    assert.equal(qianchuan.rowCount, 1);
    assert.equal(Number(qianchuan.rows[0].live_data_sheet_id), Number(live.rows[0].id));

    await pool.query(
      `
        UPDATE schedule_entries
        SET start_minute = 630, end_minute = 780, revision = 2
        WHERE id = $1
      `,
      [entry.rows[0].id]
    );
    await enqueue(pool, "2026-10-10");
    const second = await worker.drain({ limit: 1 });
    assert.equal(second.succeeded, 1);
    live = await pool.query(`SELECT start_minute, end_minute FROM live_data_sheets`);
    qianchuan = await pool.query(`SELECT start_minute, end_minute FROM qianchuan_data_sheets`);
    assert.deepEqual([Number(live.rows[0].start_minute), Number(live.rows[0].end_minute)], [630, 780]);
    assert.deepEqual([Number(qianchuan.rows[0].start_minute), Number(qianchuan.rows[0].end_minute)], [630, 780]);

    await pool.query(
      `UPDATE live_data_sheets SET raw_metrics = '{"gmv": 100}'::jsonb`
    );
    await pool.query(
      `
        UPDATE schedule_entries
        SET end_minute = 840, revision = 3
        WHERE id = $1
      `,
      [entry.rows[0].id]
    );
    await enqueue(pool, "2026-10-10");
    const blocked = await worker.drain({ limit: 1 });
    assert.equal(blocked.blocked, 1);
    const task = await pool.query(
      `
        SELECT status, generation, last_error_code
        FROM schedule_projection_tasks
        WHERE business_date = '2026-10-10'
          AND projection_type = 'data_sheets'
      `
    );
    assert.equal(task.rows[0].status, "blocked");
    assert.equal(task.rows[0].last_error_code, FACTUAL_CONFLICT_CODE);
    live = await pool.query(`SELECT id, revision, schedule_entry_id, end_minute FROM live_data_sheets`);
    assert.equal(Number(live.rows[0].end_minute), 780);

    qianchuan = await pool.query(
      `SELECT id, revision, live_data_sheet_id FROM qianchuan_data_sheets`
    );
    const requeued = await projector.preserveFactsAndReproject({
      businessDate: "2026-10-10",
      generation: Number(task.rows[0].generation),
      scheduleRevisions: { [entry.rows[0].id]: 3 },
      sheetRevisions: {
        live: { [live.rows[0].id]: Number(live.rows[0].revision) },
        qianchuan: { [qianchuan.rows[0].id]: Number(qianchuan.rows[0].revision) },
      },
    });
    assert.equal(requeued.status, "pending");
    assert.deepEqual(requeued.archivedLiveSheetIds, [Number(live.rows[0].id)]);
    assert.deepEqual(requeued.preservedQianchuanSheetIds, [Number(qianchuan.rows[0].id)]);

    const historicalLive = await pool.query(
      `SELECT schedule_entry_id, end_minute, raw_metrics FROM live_data_sheets WHERE id = $1`,
      [live.rows[0].id]
    );
    assert.equal(historicalLive.rows[0].schedule_entry_id, null);
    assert.equal(Number(historicalLive.rows[0].end_minute), 780);
    assert.equal(Number(historicalLive.rows[0].raw_metrics.gmv), 100);

    const third = await worker.drain({ limit: 1 });
    assert.equal(third.succeeded, 1);
    const currentLive = await pool.query(
      `
        SELECT id, end_minute
        FROM live_data_sheets
        WHERE schedule_entry_id = $1
      `,
      [entry.rows[0].id]
    );
    assert.equal(currentLive.rowCount, 1);
    assert.equal(Number(currentLive.rows[0].end_minute), 840);
    const currentQianchuan = await pool.query(
      `
        SELECT live_data_sheet_id
        FROM qianchuan_data_sheets
        WHERE live_data_sheet_id = $1
      `,
      [currentLive.rows[0].id]
    );
    assert.equal(currentQianchuan.rowCount, 1);
    console.log("Wave 2.d sheet day projection PostgreSQL gate passed");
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
