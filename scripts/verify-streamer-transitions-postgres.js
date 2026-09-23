const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {createScheduleStreamerRepository}=require('../src/db/repositories/schedule-streamer-repository');
const {withTransaction}=require('../src/db/repositories/transaction');
const {migrate}=require('../src/db/migrate');
const code=expected=>error=>error.code===expected;

// Fixed synthetic fixtures in the fresh gate database only. This helper does
// not implement/import legacy history and does not accept a production URL.
async function verifyStreamerTransitions(pool,scenario) {
  const repo=createScheduleStreamerRepository(pool);
  const create=(name)=>repo.createStreamerWithLifecycle({name,stage:'trialing',startDate:'2026-09-01',
    productIds:[901,902],notes:'保留基本资料',requestId:randomUUID()});
  const change=(created,fields={})=>({action:'change_stage',cooperationId:created.cooperationPeriods[0].id,
    stage:'part_time',effectiveDate:'2026-09-10',reason:'转兼职',expectedRevision:1,requestId:randomUUID(),...fields});
  const resume=(fields={})=>({action:'resume_cooperation',stage:'full_time',startDate:'2026-09-20',
    productIds:[901],reason:'再次合作',expectedRevision:2,requestId:randomUUID(),...fields});
  const snapshot=async()=>Promise.all(['schedule_streamers','schedule_streamer_products',
    'schedule_streamer_cooperation_periods','schedule_streamer_stage_periods','schedule_streamer_lifecycle_operations']
    .map(async table=>(await pool.query(`SELECT to_jsonb(t) AS value FROM ${table} t ORDER BY to_jsonb(t)::text`)).rows));
  // Constructs the precondition only; not acceptance of an end-cooperation command.
  const archiveFixture=async(created,{unknown=false}={})=>withTransaction(pool,async client=>{
    await client.query(`UPDATE schedule_streamer_cooperation_periods SET state='closed',
      start_date=CASE WHEN $2 THEN NULL ELSE start_date END,end_date=CASE WHEN $2 THEN NULL ELSE DATE '2026-09-10' END,
      legacy_unverified=$2 WHERE streamer_id=$1`,[created.streamer.id,unknown]);
    await client.query(`UPDATE schedule_streamer_stage_periods SET state='closed',
      start_date=CASE WHEN $2 THEN NULL ELSE start_date END,end_date=CASE WHEN $2 THEN NULL ELSE DATE '2026-09-10' END,
      stage=CASE WHEN $2 THEN NULL ELSE stage END,legacy_unverified=$2 WHERE streamer_id=$1`,[created.streamer.id,unknown]);
    await client.query('UPDATE schedule_streamers SET is_active=FALSE,revision=revision+1 WHERE id=$1',[created.streamer.id]);
  });
  let created, changed, command;
  await scenario('T3b2 actual stage command closes prior day and saves profile, periods, reason and revision together',async()=>{
    created=await create('Gate阶段流转');command=change(created);
    changed=await repo.transitionStreamerLifecycle(created.streamer.id,command);
    assert.equal(changed.streamer.cooperation_status,'part_time');
    assert.equal(changed.streamer.started_on,'2026-09-01');
    assert.equal(changed.streamer.trial_started_on,'2026-09-01');
    assert.equal(changed.operation.resultRevision,2);
    assert.equal(changed.stagePeriods.length,2);
    assert.equal(changed.stagePeriods[0].endDate,'2026-09-09');
    assert.equal(changed.stagePeriods[1].startDate,'2026-09-10');
    assert.equal(changed.cooperationPeriods[0].id,created.cooperationPeriods[0].id);
    const operation=(await pool.query('SELECT * FROM schedule_streamer_lifecycle_operations WHERE operation_id=$1',[command.requestId])).rows[0];
    assert.equal(operation.reason,'转兼职');assert.equal(operation.before_state.stagePeriods.length,1);
    assert.equal(operation.after_state.stagePeriods.length,2);
  });
  await scenario('T3b2 committed stage receipt replays before CAS without overwriting later basic fields',async()=>{
    await pool.query("UPDATE schedule_streamers SET notes='后来备注',revision=revision+1 WHERE id=$1",[created.streamer.id]);
    const before=await snapshot();
    const replay=await repo.transitionStreamerLifecycle(created.streamer.id,command);
    assert.deepEqual(replay,{...changed,operation:{...changed.operation,replayed:true}});
    await assert.rejects(repo.transitionStreamerLifecycle(created.streamer.id,{...command,reason:'不同原因'}),code('STREAMER_REQUEST_CONFLICT'));
    await assert.rejects(repo.transitionStreamerLifecycle(999999,command),code('STREAMER_REQUEST_CONFLICT'));
    assert.deepEqual(await snapshot(),before);
  });
  await scenario('T3b2 competing current-version stage commands commit once; stale and foreign targets do not write',async()=>{
    const target=await create('Gate版本竞争');
    const outcomes=await Promise.allSettled([
      repo.transitionStreamerLifecycle(target.streamer.id,change(target)),
      repo.transitionStreamerLifecycle(target.streamer.id,change(target,{stage:'full_time'}))]);
    assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);
    assert.equal(outcomes.find(x=>x.status==='rejected').reason.code,'REVISION_CONFLICT');
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM schedule_streamer_stage_periods WHERE streamer_id=$1',[target.streamer.id])).rows[0].n,2);
    const before=await snapshot();
    await assert.rejects(repo.transitionStreamerLifecycle(target.streamer.id,change(target)),code('REVISION_CONFLICT'));
    await assert.rejects(repo.transitionStreamerLifecycle(target.streamer.id,change(target,{expectedRevision:2,cooperationId:created.cooperationPeriods[0].id})),code('STREAMER_PERIOD_CONFLICT'));
    await assert.rejects(repo.transitionStreamerLifecycle(999999,change(target)),code('STREAMER_NOT_FOUND'));
    assert.deepEqual(await snapshot(),before);
  });
  await scenario('T3b2 same-day stage and unknown current history are rejected without inferred dates',async()=>{
    const target=await create('Gate阶段边界');let before=await snapshot();
    await assert.rejects(repo.transitionStreamerLifecycle(target.streamer.id,change(target,{effectiveDate:'2026-09-01'})),code('STREAMER_PERIOD_CONFLICT'));
    assert.deepEqual(await snapshot(),before);
    await pool.query('UPDATE schedule_streamer_cooperation_periods SET start_date=NULL,legacy_unverified=TRUE WHERE streamer_id=$1',[target.streamer.id]);
    await pool.query('UPDATE schedule_streamer_stage_periods SET start_date=NULL,legacy_unverified=TRUE WHERE streamer_id=$1',[target.streamer.id]);
    before=await snapshot();
    await assert.rejects(repo.transitionStreamerLifecycle(target.streamer.id,change(target)),code('STREAMER_HISTORY_INCOMPLETE'));
    assert.deepEqual(await snapshot(),before);
  });
  await scenario('T3b2 resume preserves old cooperation and future schedules, starts a new stage and explicit products',async()=>{
    const target=await create('Gate再次合作');await archiveFixture(target);
    await pool.query(`INSERT INTO schedule_entries(schedule_date,room_id,room_name,room_name_snapshot,
      start_minute,end_minute,streamer_id,host_names,host_name_snapshot)
      SELECT '2099-01-01',slot_index,name,name,60,120,$1,'["Gate再次合作"]','Gate再次合作'
      FROM schedule_rooms WHERE slot_index=1`,[target.streamer.id]);
    const history=(await pool.query('SELECT to_jsonb(c) AS value FROM schedule_streamer_cooperation_periods c WHERE streamer_id=$1',[target.streamer.id])).rows;
    const entries=(await pool.query('SELECT to_jsonb(e) AS value FROM schedule_entries e WHERE streamer_id=$1',[target.streamer.id])).rows;
    const request=resume();const result=await repo.transitionStreamerLifecycle(target.streamer.id,request);
    assert.equal(result.streamer.is_active,true);assert.equal(result.streamer.cooperation_status,'full_time');
    assert.equal(result.streamer.notes,'保留基本资料');assert.equal(result.streamer.started_on,'2026-09-20');
    assert.equal(result.streamer.trial_started_on,null);assert.equal(result.cooperationPeriods.length,2);
    assert.equal(result.operation.resultRevision,3);assert.equal(result.affectedEntries.length,1);
    assert.equal(result.affectedEntries[0].schedule_date,'2099-01-01');
    assert.deepEqual(result.streamer.products.map(p=>Number(p.id)),[901]);
    assert.deepEqual((await pool.query('SELECT to_jsonb(c) AS value FROM schedule_streamer_cooperation_periods c WHERE id=$1',[history[0].value.id])).rows,history);
    assert.deepEqual((await pool.query('SELECT to_jsonb(e) AS value FROM schedule_entries e WHERE streamer_id=$1',[target.streamer.id])).rows,entries);
    const before=await snapshot();assert.equal((await repo.transitionStreamerLifecycle(target.streamer.id,request)).operation.replayed,true);
    assert.deepEqual(await snapshot(),before);
  });
  await scenario('T3b2 explicit resume keeps a fixed unknown closed fixture pending, without assigning old dates',async()=>{
    const target=await create('Gate未知已归档');await archiveFixture(target,{unknown:true});
    const result=await repo.transitionStreamerLifecycle(target.streamer.id,resume());
    assert.equal(result.historyIssues.length,2);assert.equal(result.cooperationPeriods[0].startDate,null);
    assert.equal(result.cooperationPeriods[0].endDate,null);assert.equal(result.stagePeriods[0].stage,null);
    assert.equal(result.cooperationPeriods[1].startDate,'2026-09-20');
  });
  await scenario('T3b2 resume rejects overlap, active profile and missing products without changes',async()=>{
    const target=await create('Gate再合作边界');await archiveFixture(target);const before=await snapshot();
    await assert.rejects(repo.transitionStreamerLifecycle(target.streamer.id,resume({startDate:'2026-09-10'})),code('STREAMER_PERIOD_CONFLICT'));
    await assert.rejects(repo.transitionStreamerLifecycle(target.streamer.id,resume({productIds:[999999]})),code('SCHEDULE_PRODUCT_CONFLICT'));
    await assert.rejects(repo.transitionStreamerLifecycle(created.streamer.id,resume({expectedRevision:3})),code('STREAMER_PERIOD_CONFLICT'));
    assert.deepEqual(await snapshot(),before);
    const outcomes=await Promise.allSettled([
      repo.transitionStreamerLifecycle(target.streamer.id,resume()),
      repo.transitionStreamerLifecycle(target.streamer.id,resume({stage:'part_time'}))]);
    assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);
    assert.equal(outcomes.find(x=>x.status==='rejected').reason.code,'REVISION_CONFLICT');
  });
  await scenario('T3b2 final receipt SQL failure rolls back stage changes and resumed profile/products, then permits original retry',async()=>{
    const active=await create('Gate转阶段故障'),archived=await create('Gate再合作故障');await archiveFixture(archived);
    const attempts=[[active.streamer.id,change(active,{reason:'GateFailure'})],[archived.streamer.id,resume({reason:'GateFailure'})]];
    await pool.query(`CREATE FUNCTION gate_reject_transition() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.reason='GateFailure' THEN RAISE EXCEPTION 'gate transition receipt failure'; END IF; RETURN NEW; END $$`);
    await pool.query(`CREATE TRIGGER gate_reject_transition BEFORE INSERT ON schedule_streamer_lifecycle_operations
      FOR EACH ROW EXECUTE FUNCTION gate_reject_transition()`);
    const before=await snapshot();
    try {for(const [id,request] of attempts) {
      await assert.rejects(repo.transitionStreamerLifecycle(id,request),code('P0001'));
      assert.deepEqual(await snapshot(),before);
    }} finally {
      await pool.query('DROP TRIGGER gate_reject_transition ON schedule_streamer_lifecycle_operations');
      await pool.query('DROP FUNCTION gate_reject_transition()');
    }
    for(const [id,request] of attempts)assert.equal((await repo.transitionStreamerLifecycle(id,request)).operation.replayed,false);
  });
  await scenario('T3b2 repeated startup preserves completed transitions and original creation receipt',async()=>{
    const before=await snapshot();await migrate(pool);await migrate(pool);assert.deepEqual(await snapshot(),before);
  });
}
module.exports={verifyStreamerTransitions};
