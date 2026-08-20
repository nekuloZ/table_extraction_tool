const assert = require("node:assert/strict");
const { Pool } = require("pg");
const { migrate } = require("../src/db/migrate");
const {
  createLiveDataSheetRepository,
  createQianchuanDataSheetRepository,
} = require("../src/db");
const {
  FACTUAL_CONFLICT_CODE,
  createScheduleProjectionTaskRepository,
} = require("../src/db/repositories/schedule-projection-task-repository");
const {
  createScheduleProjectionWorker,
} = require("../src/services/schedule-projection-worker");
const {
  createSheetDayProjection,
} = require("../src/services/sheet-day-projection");
const { assertGateConnectionString } = require("./postgres-gate-harness");

const BUSINESS_DATE = "2026-10-10";

function gateConnectionString() {
  return assertGateConnectionString(process.env.POSTGRES_GATE_URL);
}

async function enqueue(pool) {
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
    [BUSINESS_DATE]
  );
}

async function createScheduleEntry(pool, {
  roomId,
  roomName,
  hostName,
  accountName,
  startMinute,
  endMinute,
}) {
  const result = await pool.query(
    `
      INSERT INTO schedule_entries (
        schedule_date, room_id, room_name_snapshot, host_names,
        account_name, start_minute, end_minute, revision
      )
      VALUES ($1::date, $2, $3, $4::jsonb, $5, $6, $7, 1)
      RETURNING id
    `,
    [
      BUSINESS_DATE,
      roomId,
      roomName,
      JSON.stringify([hostName]),
      accountName,
      startMinute,
      endMinute,
    ]
  );
  return Number(result.rows[0].id);
}

async function main() {
  const pool = new Pool({ connectionString: gateConnectionString(), max: 5 });
  try {
    await migrate(pool);
    await pool.query(
      `
        INSERT INTO schedule_rooms (slot_index, name)
        VALUES (1, '水泵验证直播间'), (2, '吹风机验证直播间')
        ON CONFLICT (slot_index) DO UPDATE SET name = EXCLUDED.name
      `
    );
    const waterEntryId = await createScheduleEntry(pool, {
      roomId: 1,
      roomName: "水泵验证直播间",
      hostName: "水泵主播",
      accountName: "水泵账号",
      startMinute: 600,
      endMinute: 720,
    });
    await pool.query(
      `
        INSERT INTO schedule_projection_tasks (
          business_date, projection_type, generation, status, attempt_count
        ) VALUES ($1::date, 'data_sheets', 1, 'pending', 0)
      `,
      [BUSINESS_DATE]
    );

    const taskRepository = createScheduleProjectionTaskRepository(pool);
    const projector = createSheetDayProjection({
      pool,
      liveDataSheetRepository: createLiveDataSheetRepository(pool),
      qianchuanDataSheetRepository: createQianchuanDataSheetRepository(pool),
    });
    const warnings = [];
    const worker = createScheduleProjectionWorker({
      repository: taskRepository,
      projector,
      onWarning(warning) {
        warnings.push(warning);
      },
    });

    const first = await worker.drain({ limit: 1 });
    assert.equal(first.succeeded, 1);
    const initial = await pool.query(
      `
        SELECT live.id AS live_id, live.schedule_entry_id, live.end_minute AS live_end_minute,
               qian.id AS qian_id, qian.end_minute AS qian_end_minute
        FROM live_data_sheets AS live
        JOIN qianchuan_data_sheets AS qian ON qian.live_data_sheet_id = live.id
        WHERE live.schedule_entry_id = $1
      `,
      [waterEntryId]
    );
    assert.equal(initial.rowCount, 1);
    const waterLiveId = Number(initial.rows[0].live_id);
    const waterQianId = Number(initial.rows[0].qian_id);

    // 只在水泵千川单写入事实，再修改水泵计划并新增吹风机计划。
    await pool.query(
      `UPDATE qianchuan_data_sheets SET raw_metrics = '{"gmv": 100}'::jsonb WHERE id = $1`,
      [waterQianId]
    );
    await pool.query(
      `
        UPDATE schedule_entries
        SET end_minute = 780, revision = 2
        WHERE id = $1
      `,
      [waterEntryId]
    );
    const fanEntryId = await createScheduleEntry(pool, {
      roomId: 2,
      roomName: "吹风机验证直播间",
      hostName: "吹风机主播",
      accountName: "吹风机账号",
      startMinute: 780,
      endMinute: 900,
    });
    await enqueue(pool);

    const second = await worker.drain({ limit: 1 });
    assert.equal(second.succeeded, 1);
    assert.equal(second.blocked, 0);
    assert.equal(second.outcomes[0].projection.preserved.length, 1);
    assert.equal(second.outcomes[0].projection.preserved[0].scheduleEntryId, waterEntryId);
    assert.equal(warnings.length, 1);
    assert.equal(warnings[0].preserved.length, 1);

    const waterAfter = await pool.query(
      `
        SELECT live.id AS live_id, live.schedule_entry_id, live.end_minute AS live_end_minute,
               qian.id AS qian_id, qian.live_data_sheet_id, qian.end_minute AS qian_end_minute,
               qian.raw_metrics
        FROM live_data_sheets AS live
        JOIN qianchuan_data_sheets AS qian ON qian.live_data_sheet_id = live.id
        WHERE live.id = $1
      `,
      [waterLiveId]
    );
    assert.equal(Number(waterAfter.rows[0].schedule_entry_id), waterEntryId);
    assert.equal(Number(waterAfter.rows[0].live_end_minute), 720);
    assert.equal(Number(waterAfter.rows[0].qian_id), waterQianId);
    assert.equal(Number(waterAfter.rows[0].live_data_sheet_id), waterLiveId);
    assert.equal(Number(waterAfter.rows[0].qian_end_minute), 720);
    assert.equal(Number(waterAfter.rows[0].raw_metrics.gmv), 100);

    const fanAfter = await pool.query(
      `
        SELECT live.id AS live_id, live.schedule_entry_id, live.end_minute AS live_end_minute,
               qian.live_data_sheet_id
        FROM live_data_sheets AS live
        JOIN qianchuan_data_sheets AS qian ON qian.live_data_sheet_id = live.id
        WHERE live.schedule_entry_id = $1
      `,
      [fanEntryId]
    );
    assert.equal(fanAfter.rowCount, 1);
    assert.equal(Number(fanAfter.rows[0].live_end_minute), 900);
    assert.equal(Number(fanAfter.rows[0].live_data_sheet_id), Number(fanAfter.rows[0].live_id));

    // 旧版本留下的 blocked 任务只能由一名请求者以 generation CAS 重新入队。
    const currentTask = await taskRepository.getProjectionTask({
      businessDate: BUSINESS_DATE,
      projectionType: "data_sheets",
    });
    await pool.query(
      `
        UPDATE schedule_projection_tasks
        SET status = 'blocked',
            last_error_code = $2,
            last_error = 'legacy factual conflict',
            updated_at = NOW()
        WHERE business_date = $1::date
          AND projection_type = 'data_sheets'
      `,
      [BUSINESS_DATE, FACTUAL_CONFLICT_CODE]
    );
    const retries = await Promise.all([
      taskRepository.retryBlockedFactualProjectionTask({
        businessDate: BUSINESS_DATE,
        projectionType: "data_sheets",
        generation: currentTask.generation,
      }),
      taskRepository.retryBlockedFactualProjectionTask({
        businessDate: BUSINESS_DATE,
        projectionType: "data_sheets",
        generation: currentTask.generation,
      }),
    ]);
    assert.equal(retries.filter(Boolean).length, 1);
    const requeued = retries.find(Boolean);
    assert.equal(requeued.status, "pending");
    assert.equal(requeued.generation, currentTask.generation + 1);

    const final = await worker.drain({ limit: 1 });
    assert.equal(final.succeeded, 1);
    const stableFact = await pool.query(
      `SELECT schedule_entry_id FROM live_data_sheets WHERE id = $1`,
      [waterLiveId]
    );
    assert.equal(Number(stableFact.rows[0].schedule_entry_id), waterEntryId);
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
