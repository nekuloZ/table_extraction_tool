const assert = require("node:assert/strict");
const { Pool } = require("pg");
const { migrate } = require("../src/db/migrate");
const { assertGateConnectionString } = require("./postgres-gate-harness");
const { createLiveDataSheetRepository } = require("../src/db/repositories/live-data-sheet-repository");
const { createQianchuanDataSheetRepository } = require("../src/db/repositories/qianchuan-data-sheet-repository");
const { createLiveDataSheetService } = require("../src/services/live-data-sheet-service");
const { createQianchuanDataSheetService } = require("../src/services/qianchuan-data-sheet-service");

async function main() {
  const pool = new Pool({ connectionString: assertGateConnectionString(process.env.POSTGRES_GATE_URL), max: 5 });
  try {
    await migrate(pool);
    await pool.query("INSERT INTO schedule_rooms (slot_index, name) VALUES (1, 'parent-state-gate') ON CONFLICT (slot_index) DO NOTHING");
    const liveRepo = createLiveDataSheetRepository(pool);
    const qcRepo = createQianchuanDataSheetRepository(pool);
    const qc = createQianchuanDataSheetService({ pool, repository: qcRepo, liveDataSheetRepository: liveRepo });
    const live = createLiveDataSheetService({ pool, repository: liveRepo, qianchuanDataSheetService: qc });
    async function pair(date, segment = 1) {
      const entry = (await pool.query(`INSERT INTO schedule_entries
        (schedule_date,room_id,room_name_snapshot,host_names,account_name,start_minute,end_minute)
        VALUES ($1,1,'parent-state-gate','["host"]','account',600,720) RETURNING *`, [date])).rows[0];
      const parent = (await pool.query(`INSERT INTO live_data_sheets
        (schedule_entry_id,business_date,room_id,room_name,room_name_snapshot,host_name,account_name,start_minute,end_minute,segment_no)
        VALUES ($1,$2,1,'parent-state-gate','parent-state-gate','host','account',600,720,$3) RETURNING *`, [entry.id,date,segment])).rows[0];
      const child = await qc.createForLiveActualSegment({ liveSheet: parent });
      return { parent, child };
    }
    // Actual repository JOIN fixes continuation segment in day, detail and locked reads.
    const active = await pair('2026-10-01', 2);
    await pool.query("UPDATE live_data_sheets SET status='completed', occurrence_state='recorded', has_actual_input=TRUE WHERE id=$1", [active.parent.id]);
    const current = await liveRepo.getSheet(active.parent.id);
    await qc.syncFromLiveDataSheet({ liveSheet: current });
    assert.equal((await qc.get(active.child.id)).status, 'pending');
    assert.equal((await qc.get(active.child.id)).segmentNo, 2);
    assert.equal((await qc.listDay('2026-10-01')).sheets[0].segmentNo, 2);
    assert.equal((await qcRepo.getSheetForUpdate(active.child.id)).segment_no, 2);
    console.log('PASS active parent completed does not complete child; segment identity joins parent');

    // Use the real live service, transaction and child repository; keep prior evidence.
    const stopped = await pair('2026-10-02');
    await pool.query(`UPDATE qianchuan_data_sheets SET status='completed',
      raw_metrics='{"qianchuanGmv":{"value":123}}', final_metrics='{"qianchuanGmv":{"value":100}}',
      notes='keep child evidence', confirmed_at=NOW() WHERE id=$1`, [stopped.child.id]);
    const before = await qcRepo.getSheet(stopped.child.id);
    await live.markNotStarted(stopped.parent.id, { expectedRevision: stopped.parent.revision, reason: 'recorded video' });
    const after = await qcRepo.getSheet(stopped.child.id);
    assert.equal(after.status, 'not_started');
    assert.equal(after.not_started_reason, 'recorded video');
    for(const key of ['raw_metrics','final_metrics','notes','confirmed_at','current_version_id','confirmed_version_id']) assert.deepEqual(after[key],before[key],key);
    assert.equal(Number(after.revision),Number(before.revision)+1);
    assert.deepEqual((await qc.listDay('2026-10-02')).sheets, []);
    assert.deepEqual((await qc.listPluginInputTargets('2026-10-02')).targets, []);
    console.log('PASS real markNotStarted transaction synchronizes child while preserving evidence');

    // A real DB write failure must roll back the parent too.
    const rollback = await pair('2026-10-03');
    await pool.query(`CREATE FUNCTION reject_child_stop() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.status='not_started' THEN RAISE EXCEPTION 'forced_child_failure'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER reject_child_stop BEFORE UPDATE ON qianchuan_data_sheets FOR EACH ROW EXECUTE FUNCTION reject_child_stop();`);
    await assert.rejects(live.markNotStarted(rollback.parent.id, { expectedRevision: rollback.parent.revision, reason: 'test rollback' }), /forced_child_failure/);
    assert.equal((await liveRepo.getSheet(rollback.parent.id)).status, 'pending');
    assert.equal((await qcRepo.getSheet(rollback.child.id)).status, 'pending');
    await pool.query('DROP TRIGGER reject_child_stop ON qianchuan_data_sheets; DROP FUNCTION reject_child_stop()');
    console.log('PASS child update failure rolls back both sides');

    // Reproduce all four observed mismatches without repairing during reads.
    for (let n=0;n<4;n++) {
      const date='2026-10-'+String(10+n).padStart(2,'0');
      const legacy=await pair(date);
      await pool.query("UPDATE live_data_sheets SET status='not_started', occurrence_state='not_started', not_started_reason='recorded video' WHERE id=$1",[legacy.parent.id]);
      const day=await qc.listDay(date);
      assert.deepEqual(day.sheets,[]);
      assert.deepEqual(day.historicalSheets,[]);
      assert.deepEqual((await qc.listPluginInputTargets(date)).targets,[]);
      assert.ok((await qc.get(legacy.child.id)).readOnlyReason);
      await assert.rejects(qc.reset(legacy.child.id,{expectedRevision:legacy.child.revision}),{code:'SHEET_HISTORICAL_READ_ONLY'});
      assert.equal((await qcRepo.getSheet(legacy.child.id)).status,'pending');
    }
    console.log('PASS four legacy mismatches excluded from lists/targets; locked writes denied; reads do not repair');
    console.log('Sheet parent state PostgreSQL gate passed');
  } finally { await pool.end(); }
}
main().catch(error=>{console.error(error.stack||error.message);process.exitCode=1;});
