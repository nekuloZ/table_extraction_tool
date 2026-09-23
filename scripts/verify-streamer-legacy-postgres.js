const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const { MIGRATION_GROUPS } = require('../src/db/migrations');
const { STREAMER_LEGACY_IMPORT } = require('../src/db/streamer-lifecycle-migrations');
const { migrate } = require('../src/db/migrate');
const { withTransaction } = require('../src/db/repositories/transaction');
const { createScheduleStreamerRepository } = require('../src/db/repositories/schedule-streamer-repository');
const { assertGateConnectionString } = require('./postgres-gate-harness');
const { seedHistoricalSnapshotsFixture } = require('./verify-wave-0-postgres-gate');

async function main() {
  const pool = new Pool({connectionString:assertGateConnectionString(process.env.POSTGRES_GATE_URL),
    max:5,statement_timeout:15000,connectionTimeoutMillis:5000});
  let count = 0;
  const scenario = async (name, fn) => { await fn(); count++; console.log(`PASS ${name}`); };
  const repo = createScheduleStreamerRepository(pool);
  const tables = ['schedule_streamers','schedule_streamer_aliases','schedule_streamer_products',
    'schedule_streamer_cooperation_periods','schedule_streamer_stage_periods','schedule_streamer_lifecycle_operations'];
  const rows = async table => (await pool.query(`SELECT to_jsonb(t) value FROM ${table} t ORDER BY to_jsonb(t)::text`)).rows;
  const state = () => Promise.all(tables.map(rows));
  const importLegacy = () => withTransaction(pool, db => db.query(STREAMER_LEGACY_IMPORT));
  const insert = async (id, status='trialing', active=true) => pool.query(`INSERT INTO schedule_streamers
    (id,name,room_ids,room_names,cooperation_status,started_on,trial_started_on,is_active,revision,notes)
    SELECT $1::bigint,'Legacy gate ' || $1::text,ARRAY[1]::smallint[],jsonb_build_array(name),$2,
      '2025-01-03','2024-12-25',$3,5,'原始备注'
    FROM schedule_rooms WHERE slot_index=1`,[id,status,active]);
  const command = (detail, patch) => ({requestId:randomUUID(),expectedRevision:Number(detail.streamer.revision),
    reason:'隔离验收人工核实',...patch});
  try {
    assert.equal((await pool.query("SELECT tablename FROM pg_tables WHERE schemaname='public'")).rowCount,0,
      'Fresh isolated database required; never erase existing tables');
    await seedHistoricalSnapshotsFixture(pool);
    for (const group of MIGRATION_GROUPS.filter(g => g.name !== 'streamer_lifecycle')) {
      await withTransaction(pool, async db => { for (const sql of group.migrations) await db.query(sql); });
    }
    const statuses = ['trialing','full_time','part_time','trial_converted_full_time','trial_converted_part_time','trial_abandoned'];
    for (let i=0;i<12;i++) await insert(70001+i,statuses[i%6],i<6);
    const profiles = await rows('schedule_streamers');
    await scenario('N-1 full startup preserves raw profiles and imports one unverified summary per old host',async()=>{
      await migrate(pool);
      assert.deepEqual(await rows('schedule_streamers'),profiles);
      assert.equal((await rows('schedule_streamer_products')).length,0);
      assert.equal((await rows('schedule_streamer_cooperation_periods')).length,12);
      assert.equal((await rows('schedule_streamer_stage_periods')).length,12);
      const audits=await rows('schedule_streamer_lifecycle_operations');
      assert.equal(audits.length,12);
      for (const {value:source} of profiles) {
        const detail=await repo.getStreamerLifecycleDetail(source.id);
        const parent=detail.cooperationPeriods[0], child=detail.stagePeriods[0];
        for (const period of [parent,child]) {
          assert.equal(period.startDate,null); assert.equal(period.endDate,null);
          assert.equal(period.legacyUnverified,true);
          assert.equal(period.state,source.is_active && source.cooperation_status!=='trial_abandoned'?'open':'closed');
        }
        assert.equal(child.stage,({trial_converted_full_time:'full_time',trial_converted_part_time:'part_time',
          trial_abandoned:'trialing'})[source.cooperation_status] || source.cooperation_status);
        assert.ok(detail.historyIssues.length>=2);
        const audit=audits.find(a=>a.value.streamer_id===source.id).value;
        assert.equal(audit.action,'legacy_import');
        assert.equal(audit.before_revision,5); assert.equal(audit.after_revision,5);
        assert.deepEqual(audit.before_state.streamer,source); assert.deepEqual(audit.after_state.streamer,source);
        assert.equal(audit.after_state.cooperationPeriods[0].id,parent.id);
      }
    });
    await scenario('repeated full startup leaves IDs, dates, aliases, revisions and original receipts unchanged',async()=>{
      const before=await state(); await migrate(pool); await migrate(pool); assert.deepEqual(await state(),before);
    });
    await scenario('unknown current dates remain blocked until explicit correction, then original change/end works',async()=>{
      const detail=await repo.getStreamerLifecycleDetail(70001);
      const parent=detail.cooperationPeriods[0], child=detail.stagePeriods[0];
      const change={action:'change_stage',cooperationId:parent.id,stage:'part_time',effectiveDate:'2026-09-10'};
      const before=await state();
      await assert.rejects(repo.transitionStreamerLifecycle(70001,command(detail,change)),e=>e.code==='STREAMER_HISTORY_INCOMPLETE');
      assert.deepEqual(await state(),before);
      const fixed=await repo.transitionStreamerLifecycle(70001,command(detail,{action:'correct_history',
        cooperationId:parent.id,cooperationChanges:{startDate:'2026-09-01',legacyUnverified:false},
        stageChanges:[{stagePeriodId:child.id,changes:{startDate:'2026-09-01',legacyUnverified:false}}]}));
      const changed=await repo.transitionStreamerLifecycle(70001,command(fixed,change));
      const ended=await repo.transitionStreamerLifecycle(70001,command(changed,{action:'end_cooperation',
        cooperationId:parent.id,endDate:'2026-09-20',endType:'cooperation_ended'}));
      assert.equal(ended.streamer.is_active,false); assert.equal(Number(ended.streamer.revision),8);
      assert.equal(ended.cooperationPeriods[0].id,parent.id);
    });
    await scenario('archived host resumes through original command without inventing old end/start dates',async()=>{
      await pool.query("INSERT INTO operating_products(id,name) VALUES(901,'Legacy gate product')");
      const detail=await repo.getStreamerLifecycleDetail(70007);
      const resumed=await repo.transitionStreamerLifecycle(70007,command(detail,{action:'resume_cooperation',
        stage:'part_time',startDate:'2026-09-21',productIds:[901]}));
      assert.equal(resumed.streamer.is_active,true); assert.equal(resumed.cooperationPeriods.length,2);
      assert.deepEqual(resumed.cooperationPeriods[0],detail.cooperationPeriods[0]);
      assert.equal(resumed.cooperationPeriods[1].startDate,'2026-09-21');
    });
    await scenario('receipt failure rolls back all summaries including earlier hosts; original request can retry',async()=>{
      await insert(70021); await insert(70022);
      await pool.query(`CREATE FUNCTION legacy_gate_fail() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN IF NEW.streamer_id=70022 THEN RAISE EXCEPTION 'legacy gate failure'; END IF; RETURN NEW; END $$`);
      await pool.query(`CREATE TRIGGER legacy_gate_fail BEFORE INSERT ON schedule_streamer_lifecycle_operations
        FOR EACH ROW EXECUTE FUNCTION legacy_gate_fail()`);
      const before=await state();
      try {
        await assert.rejects(importLegacy(),e=>e.code==='P0001'); assert.deepEqual(await state(),before);
      } finally { await pool.query('DROP TRIGGER legacy_gate_fail ON schedule_streamer_lifecycle_operations'); }
      await importLegacy();
      assert.equal((await pool.query("SELECT count(*)::int n FROM schedule_streamer_lifecycle_operations WHERE streamer_id IN (70021,70022)")).rows[0].n,2);
    });
    await scenario('concurrent local import serializes and commits exactly one summary and receipt',async()=>{
      await insert(70023); await Promise.all([importLegacy(),importLegacy()]);
      for (const table of tables.slice(3)) {
        assert.equal((await pool.query(`SELECT count(*)::int n FROM ${table} WHERE streamer_id=70023`)).rows[0].n,1);
      }
    });
    await scenario('partial prior history is not guessed, rebuilt or silently replaced',async()=>{
      await insert(70024);
      await pool.query(`INSERT INTO schedule_streamer_cooperation_periods(streamer_id,state,legacy_unverified)
        VALUES(70024,'open',TRUE)`);
      const before=await state(); await importLegacy(); assert.deepEqual(await state(),before);
      assert.ok((await repo.getStreamerLifecycleDetail(70024)).historyIssues.length>0);
    });
    await scenario('later verified history and restored hosts survive complete startup replay without rewrite',async()=>{
      await migrate(pool); // Existing alias backfill for newly seeded raw fixture profiles.
      const before=await state(); await migrate(pool); assert.deepEqual(await state(),before);
      assert.equal((await pool.query("SELECT count(*)::int n FROM schedule_streamer_lifecycle_operations WHERE streamer_id=70001 AND action='legacy_import'")).rows[0].n,1);
      assert.equal((await repo.getStreamerLifecycleDetail(70001)).cooperationPeriods[0].startDate,'2026-09-01');
    });
    console.log(`Streamer legacy PostgreSQL gate passed: ${count} scenarios`);
  } finally { await pool.end(); }
}
if (require.main===module) main().catch(error=>{console.error(error.stack || error);process.exitCode=1;});
