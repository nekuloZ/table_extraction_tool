const assert = require("node:assert/strict");
const { Pool } = require("pg");
const { migrate } = require("../src/db/migrate");
const {
  createLiveActualSegmentRepository,
} = require("../src/db/repositories/live-actual-segment-repository");
const { assertGateConnectionString } = require("./postgres-gate-harness");

function gateConnectionString() {
  return assertGateConnectionString(process.env.POSTGRES_GATE_URL);
}

async function seedFixture(pool) {
  const room = await pool.query(`
    SELECT slot_index, name
    FROM schedule_rooms
    WHERE slot_index = 1
  `);
  const roomId = room.rows[0].slot_index;
  const roomName = room.rows[0].name;
  const streamers = await pool.query(`
    INSERT INTO schedule_streamers (name, room_ids)
    VALUES
      ('主播甲（新名）', ARRAY[$1]::smallint[]),
      ('主播乙', ARRAY[$1]::smallint[]),
      ('主播丙', ARRAY[$1]::smallint[])
    RETURNING id, name
  `, [roomId]);
  const [streamerA, streamerB, streamerC] = streamers.rows;
  const schedules = await pool.query(
    `
      INSERT INTO schedule_entries (
        schedule_date, room_id, room_name, room_name_snapshot,
        start_minute, end_minute, host_names, host_name_snapshot,
        account_name, streamer_id, revision
      )
      VALUES
        ('2026-08-21', $1, $2, $2, 600, 720, '["主播甲（旧名）"]'::jsonb, '主播甲（旧名）', '小小号', $3, 7),
        ('2026-08-21', $1, $2, $2, 720, 840, '["主播乙"]'::jsonb, '主播乙', '小小号', $4, 7),
        ('2026-08-21', $1, $2, $2, 840, 960, '["主播丙"]'::jsonb, '主播丙', '小小号', $5, 8)
      RETURNING id
    `,
    [roomId, roomName, streamerA.id, streamerB.id, streamerC.id]
  );
  const [eligibleSchedule, overriddenSchedule, staleSchedule] = schedules.rows;
  const sheets = await pool.query(
    `
      INSERT INTO live_data_sheets (
        schedule_entry_id, segment_no, room_id, room_name_snapshot,
        business_date, room_name, host_name, account_name,
        start_minute, end_minute, status, occurrence_state, has_actual_input,
        source_schedule_revision, schedule_context, actual_context,
        actual_streamer_name_snapshot, final_metrics
      )
      VALUES
        ($1, 1, $4, $5, '2026-08-21', $5, '主播甲（旧名）', '小小号', 600, 720, 'completed', 'recorded', TRUE, 7, '{"host_name":"主播甲（旧名）"}'::jsonb, '{}'::jsonb, NULL, '{"liveRevenue":{"value":123}}'::jsonb),
        ($1, 2, $4, $5, '2026-08-21', $5, '主播甲（旧名）', '小小号', 760, 840, 'completed', 'recorded', TRUE, 7, '{"host_name":"主播甲（旧名）"}'::jsonb, '{"host_name":"主播甲（旧名）"}'::jsonb, '主播甲（旧名）', '{"liveRevenue":{"value":456}}'::jsonb),
        ($2, 1, $4, $5, '2026-08-21', $5, '主播乙', '小小号', 720, 840, 'completed', 'recorded', TRUE, 7, '{"host_name":"主播乙"}'::jsonb, '{"host_name":"实际主播乙"}'::jsonb, NULL, '{}'::jsonb),
        ($3, 1, $4, $5, '2026-08-21', $5, '主播乙', '小小号', 840, 960, 'completed', 'recorded', TRUE, 7, '{"host_name":"主播乙"}'::jsonb, '{}'::jsonb, NULL, '{}'::jsonb)
      RETURNING id
    `,
    [eligibleSchedule.id, overriddenSchedule.id, staleSchedule.id, roomId, roomName]
  );
  const [eligibleSheet, continuationSheet, overriddenSheet, staleSheet] = sheets.rows;
  await pool.query(
    `
      INSERT INTO live_data_sheet_context_versions (
        live_data_sheet_id, version_no, operation, reason,
        before_snapshot, after_snapshot
      )
      VALUES ($1, 1, 'actual_info_update', '新增续播', '{}'::jsonb, '{}'::jsonb)
    `,
    [continuationSheet.id]
  );
  return {
    eligibleSheetId: eligibleSheet.id,
    eligibleScheduleId: eligibleSchedule.id,
    continuationSheetId: continuationSheet.id,
    overriddenSheetId: overriddenSheet.id,
    staleSheetId: staleSheet.id,
    streamerA,
    streamerC,
  };
}

async function verifyRuntimeContinuationPropagation(pool, fixture) {
  const created = await pool.query(
    `
      INSERT INTO live_data_sheets (
        schedule_entry_id, segment_no, room_id, room_name_snapshot,
        business_date, room_name, host_name, account_name,
        start_minute, end_minute, status, occurrence_state, has_actual_input,
        actual_context, actual_streamer_name_snapshot
      )
      SELECT
        $1, segment_values.segment_no, sheet.room_id, sheet.room_name_snapshot,
        sheet.business_date, sheet.room_name, '主播丙', sheet.account_name,
        segment_values.start_minute, segment_values.end_minute, 'completed', 'recorded', TRUE,
        '{"host_name":"主播丙"}'::jsonb, segment_values.actual_streamer_name_snapshot
      FROM live_data_sheets AS sheet
      CROSS JOIN (
        VALUES
          (3, 900, 960, NULL::text),
          (4, 980, 1040, '主播丙'::text),
          (5, 1060, 1120, '主播丙'::text)
      ) AS segment_values(segment_no, start_minute, end_minute, actual_streamer_name_snapshot)
      WHERE sheet.id = $2
      RETURNING id, segment_no
    `,
    [fixture.eligibleScheduleId, fixture.eligibleSheetId]
  );
  const parentId = created.rows.find((row) => Number(row.segment_no) === 3).id;
  const childId = created.rows.find((row) => Number(row.segment_no) === 4).id;
  const clearedChildId = created.rows.find((row) => Number(row.segment_no) === 5).id;
  await pool.query(
    `
      INSERT INTO live_data_sheet_context_versions (
        live_data_sheet_id, version_no, operation, reason,
        before_snapshot, after_snapshot
      )
      VALUES
        ($1, 1, 'actual_info_update', '新增续播', '{}'::jsonb, '{}'::jsonb),
        ($2, 1, 'actual_info_update', '新增续播', '{}'::jsonb, '{}'::jsonb),
        ($2, 2, 'actual_info_update', '清除实际主播', '{}'::jsonb, '{"actual_streamer_id":999}'::jsonb)
    `,
    [childId, clearedChildId]
  );

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const repository = createLiveActualSegmentRepository();
    const result = await repository.updateLiveContext({
      client,
      liveDataSheetId: parentId,
      context: {
        room_name: (await client.query(
          "SELECT room_name FROM live_data_sheets WHERE id = $1",
          [parentId]
        )).rows[0].room_name,
        host_name: "主播丙",
        account_name: "小小号",
        start_minute: 900,
        end_minute: 960,
        actual_context: { host_name: "主播丙" },
        actual_streamer_id: Number(fixture.streamerC.id),
        actual_streamer_name_snapshot: "主播丙",
      },
    });
    assert.equal(result.inheritedContinuations.length, 1);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }

  const child = await pool.query(`
    SELECT actual_streamer_id, actual_streamer_name_snapshot, revision
    FROM live_data_sheets
    WHERE id = $1
  `, [childId]);
  assert.deepEqual(child.rows[0], {
    actual_streamer_id: String(fixture.streamerC.id),
    actual_streamer_name_snapshot: "主播丙",
    revision: "2",
  });
  const audit = await pool.query(`
    SELECT reason
    FROM live_data_sheet_context_versions
    WHERE live_data_sheet_id = $1
    ORDER BY version_no DESC
    LIMIT 1
  `, [childId]);
  assert.equal(audit.rows[0].reason, "由前序实际主播身份同步");

  const explicitlyClearedChild = await pool.query(`
    SELECT actual_streamer_id, revision
    FROM live_data_sheets
    WHERE id = $1
  `, [clearedChildId]);
  assert.deepEqual(explicitlyClearedChild.rows[0], {
    actual_streamer_id: null,
    revision: "1",
  });
}

async function main() {
  const pool = new Pool({ connectionString: gateConnectionString(), max: 3 });
  try {
    await migrate(pool);
    const fixture = await seedFixture(pool);
    await migrate(pool);

    const sheets = await pool.query(`
      SELECT id, actual_streamer_id, actual_streamer_name_snapshot, revision, final_metrics
      FROM live_data_sheets
      WHERE id = ANY($1::bigint[])
      ORDER BY id
    `, [[
      fixture.eligibleSheetId,
      fixture.continuationSheetId,
      fixture.overriddenSheetId,
      fixture.staleSheetId,
    ]]);
    assert.deepEqual(sheets.rows, [
      {
        id: String(fixture.eligibleSheetId),
        actual_streamer_id: String(fixture.streamerA.id),
        actual_streamer_name_snapshot: "主播甲（新名）",
        revision: "2",
        final_metrics: { liveRevenue: { value: 123 } },
      },
      {
        id: String(fixture.continuationSheetId),
        actual_streamer_id: String(fixture.streamerA.id),
        actual_streamer_name_snapshot: "主播甲（新名）",
        revision: "2",
        final_metrics: { liveRevenue: { value: 456 } },
      },
      {
        id: String(fixture.overriddenSheetId),
        actual_streamer_id: null,
        actual_streamer_name_snapshot: null,
        revision: "1",
        final_metrics: {},
      },
      {
        id: String(fixture.staleSheetId),
        actual_streamer_id: null,
        actual_streamer_name_snapshot: null,
        revision: "1",
        final_metrics: {},
      },
    ]);

    const audit = await pool.query(`
      SELECT operation, reason, before_snapshot, after_snapshot
      FROM live_data_sheet_context_versions
      WHERE live_data_sheet_id = $1
      ORDER BY version_no
    `, [fixture.eligibleSheetId]);
    assert.equal(audit.rows.length, 2);
    const backfillAudit = audit.rows.at(-1);
    assert.equal(backfillAudit.operation, "migration_backfill");
    assert.equal(backfillAudit.reason, "由关联排班的稳定主播档案回填");
    assert.equal(backfillAudit.before_snapshot.actual_streamer_id, undefined);
    assert.equal(backfillAudit.after_snapshot.actual_streamer_id, Number(fixture.streamerA.id));

    const continuationAudit = await pool.query(`
      SELECT operation, reason, before_snapshot, after_snapshot
      FROM live_data_sheet_context_versions
      WHERE live_data_sheet_id = $1
      ORDER BY version_no
    `, [fixture.continuationSheetId]);
    assert.equal(continuationAudit.rows.at(-1).operation, "migration_backfill");
    assert.equal(continuationAudit.rows.at(-1).reason, "由前序实际主播身份同步");
    assert.equal(continuationAudit.rows.at(-1).before_snapshot.actual_streamer_id, undefined);
    assert.equal(
      continuationAudit.rows.at(-1).after_snapshot.actual_streamer_id,
      Number(fixture.streamerA.id)
    );

    await migrate(pool);
    const rerun = await pool.query(`
      SELECT revision
      FROM live_data_sheets
      WHERE id = $1
    `, [fixture.eligibleSheetId]);
    const auditCount = await pool.query(`
      SELECT COUNT(*)::integer AS count
      FROM live_data_sheet_context_versions
      WHERE live_data_sheet_id = $1
    `, [fixture.eligibleSheetId]);
    const continuationRerun = await pool.query(`
      SELECT revision
      FROM live_data_sheets
      WHERE id = $1
    `, [fixture.continuationSheetId]);
    const continuationAuditCount = await pool.query(`
      SELECT COUNT(*)::integer AS count
      FROM live_data_sheet_context_versions
      WHERE live_data_sheet_id = $1
    `, [fixture.continuationSheetId]);
    assert.equal(rerun.rows[0].revision, "2");
    assert.equal(auditCount.rows[0].count, 2);
    assert.equal(continuationRerun.rows[0].revision, "2");
    assert.equal(continuationAuditCount.rows[0].count, 2);

    await verifyRuntimeContinuationPropagation(pool, fixture);
    console.log("Wave 3 actual streamer identity backfill PostgreSQL gate passed");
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
