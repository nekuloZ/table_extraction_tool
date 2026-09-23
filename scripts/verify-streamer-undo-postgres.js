const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {createScheduleStreamerRepository}=require('../src/db/repositories/schedule-streamer-repository');
const code=expected=>error=>error.code===expected;

// Called only by the existing fresh localhost PostgreSQL gate.
async function verifyStreamerUndo(pool,scenario) {
  const repo=createScheduleStreamerRepository(pool);
  const create=(name,stage='part_time')=>repo.createStreamerWithLifecycle({name,stage,startDate:'2026-09-01',
    productIds:[901,902],notes:'原备注',requestId:randomUUID()});
  const end=async(target,{revision=1,cooperationId=target.cooperationPeriods[0].id,endDate='2026-09-10',endType='cooperation_ended'}={})=>
    repo.transitionStreamerLifecycle(target.streamer.id,{action:'end_cooperation',cooperationId,endDate,endType,
      expectedRevision:revision,requestId:randomUUID(),reason:'结束合作'});
  const request=(ended,extra={})=>({action:'undo_archive',targetOperationId:ended.operation.operationId,
    expectedRevision:ended.operation.resultRevision,requestId:randomUUID(),reason:'误归档撤销',...extra});
  const snapshot=async()=>Promise.all(['schedule_streamers','schedule_streamer_products','schedule_entries','live_data_sheets',
    'schedule_streamer_cooperation_periods','schedule_streamer_stage_periods','schedule_streamer_lifecycle_operations']
    .map(async table=>(await pool.query(`SELECT to_jsonb(t) AS value FROM ${table} t ORDER BY to_jsonb(t)::text`)).rows));
  let target,ended,command,result;
  await scenario('T3b4 undo reopens same IDs and preserves later basic edits, products, schedules, facts and archive receipt',async()=>{
    target=await create('Gate误归档');ended=await end(target);
    const archive=(await pool.query('SELECT to_jsonb(o) AS value FROM schedule_streamer_lifecycle_operations o WHERE operation_id=$1',[ended.operation.operationId])).rows;
    await repo.updateStreamer(target.streamer.id,{name:'Gate撤销前改名',notes:'后来备注',productIds:[901],
      cooperationStatus:'part_time',startedOn:'2026-09-01',trialStartedOn:null,isActive:false},2);
    await pool.query(`INSERT INTO schedule_entries(schedule_date,room_id,room_name,room_name_snapshot,
      start_minute,end_minute,streamer_id,host_names,host_name_snapshot)
      VALUES ('2099-03-01',1,'Gate房间1','Gate房间1',60,120,$1,'["Gate误归档"]','Gate误归档')`,[target.streamer.id]);
    await pool.query(`INSERT INTO live_data_sheets(business_date,room_id,room_name,room_name_snapshot,host_name,account_name,
      start_minute,end_minute,occurrence_state,has_actual_input,actual_streamer_id)
      VALUES ('2026-09-11',1,'Gate房间1','Gate房间1','Gate误归档','Gate账号',60,120,'waiting',TRUE,$1)`,[target.streamer.id]);
    const before=await snapshot();command=request(ended,{expectedRevision:3});
    result=await repo.transitionStreamerLifecycle(target.streamer.id,command);
    assert.equal(result.streamer.is_active,true);assert.equal(result.streamer.cooperation_status,'part_time');
    assert.equal(result.streamer.name,'Gate撤销前改名');assert.equal(result.streamer.notes,'后来备注');
    assert.deepEqual(result.streamer.products.map(p=>Number(p.id)),[901]);assert.equal(result.operation.resultRevision,4);
    assert.equal(result.cooperationPeriods.length,1);assert.equal(result.cooperationPeriods[0].id,target.cooperationPeriods[0].id);
    assert.equal(result.stagePeriods[0].id,target.stagePeriods[0].id);
    assert.equal(result.cooperationPeriods[0].state,'open');assert.equal(result.cooperationPeriods[0].endDate,null);
    assert.equal(result.cooperationPeriods[0].endType,null);assert.equal(result.stagePeriods[0].state,'open');
    assert.equal(result.stagePeriods[0].endDate,null);assert.equal(result.affectedEntries[0].schedule_date,'2099-03-01');
    const after=await snapshot();assert.deepEqual(after[1],before[1]);assert.deepEqual(after[2],before[2]);assert.deepEqual(after[3],before[3]);
    assert.deepEqual((await pool.query('SELECT to_jsonb(o) AS value FROM schedule_streamer_lifecycle_operations o WHERE operation_id=$1',[ended.operation.operationId])).rows,archive);
    const saved=(await pool.query('SELECT * FROM schedule_streamer_lifecycle_operations WHERE operation_id=$1',[command.requestId])).rows[0];
    assert.equal(saved.action,'undo_archive');assert.equal(saved.before_state.streamer.is_active,false);
    assert.equal(saved.after_state.streamer.is_active,true);assert.equal(saved.reason,'误归档撤销');
  });
  await scenario('T3b4 old undo receipt replay cannot overwrite later changes; wrong payload, stale revision and second undo fail',async()=>{
    await pool.query("UPDATE schedule_streamers SET notes='撤销之后新备注',revision=revision+1 WHERE id=$1",[target.streamer.id]);
    const before=await snapshot();
    assert.deepEqual(await repo.transitionStreamerLifecycle(target.streamer.id,{...command,targetOperationId:command.targetOperationId.toUpperCase()}),
      {...result,operation:{...result.operation,replayed:true}});
    await assert.rejects(repo.transitionStreamerLifecycle(target.streamer.id,{...command,reason:'另一原因'}),code('STREAMER_REQUEST_CONFLICT'));
    await assert.rejects(repo.transitionStreamerLifecycle(target.streamer.id,request(ended)),code('REVISION_CONFLICT'));
    await assert.rejects(repo.transitionStreamerLifecycle(target.streamer.id,request(ended,{expectedRevision:5})),code('STREAMER_UNDO_ARCHIVE_NOT_ALLOWED'));
    assert.deepEqual(await snapshot(),before);
  });
  await scenario('T3b4 concurrent trial-rejection undo commits once and restores original trial stage',async()=>{
    const created=await create('Gate试播撤销','trialing'),closed=await end(created,{endType:'trial_abandoned'});
    const outcomes=await Promise.allSettled([repo.transitionStreamerLifecycle(created.streamer.id,request(closed)),
      repo.transitionStreamerLifecycle(created.streamer.id,request(closed))]);
    assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);
    assert.equal(outcomes.find(x=>x.status==='rejected').reason.code,'REVISION_CONFLICT');
    const restored=outcomes.find(x=>x.status==='fulfilled').value;
    assert.equal(restored.streamer.cooperation_status,'trialing');assert.equal(restored.streamer.trial_started_on,'2026-09-01');
  });
  await scenario('T3b4 later resume and end exclude old target; only latest archive can restore its own cooperation',async()=>{
    const created=await create('Gate多次合作撤销'),first=await end(created);
    const resumed=await repo.transitionStreamerLifecycle(created.streamer.id,{action:'resume_cooperation',stage:'full_time',startDate:'2026-09-20',
      productIds:[902],expectedRevision:2,requestId:randomUUID(),reason:'再次合作'});
    let before=await snapshot();
    await assert.rejects(repo.transitionStreamerLifecycle(created.streamer.id,request(first,{expectedRevision:3})),code('STREAMER_UNDO_ARCHIVE_NOT_ALLOWED'));
    assert.deepEqual(await snapshot(),before);
    const second=await end(created,{revision:3,cooperationId:resumed.cooperationPeriods[1].id,endDate:'2026-09-25'});
    before=await snapshot();
    await assert.rejects(repo.transitionStreamerLifecycle(created.streamer.id,request(first,{expectedRevision:4})),code('STREAMER_UNDO_ARCHIVE_NOT_ALLOWED'));
    await assert.rejects(repo.transitionStreamerLifecycle(created.streamer.id,request(ended,{expectedRevision:4})),code('STREAMER_UNDO_ARCHIVE_NOT_ALLOWED'));
    assert.deepEqual(await snapshot(),before);
    const restored=await repo.transitionStreamerLifecycle(created.streamer.id,request(second));
    assert.equal(restored.cooperationPeriods.length,2);assert.deepEqual(restored.cooperationPeriods[0],second.cooperationPeriods[0]);
    assert.equal(restored.cooperationPeriods[1].id,resumed.cooperationPeriods[1].id);
    assert.equal(restored.cooperationPeriods[1].state,'open');assert.equal(restored.streamer.cooperation_status,'full_time');
  });
  await scenario('T3b4 missing archive evidence and unlogged period changes refuse without partial restore',async()=>{
    const missing=await create('Gate缺失归档前值'),closed=await end(missing);
    await pool.query("UPDATE schedule_streamer_lifecycle_operations SET before_state='null'::jsonb WHERE operation_id=$1",[closed.operation.operationId]);
    const altered=await create('Gate归档期间被改'),other=await end(altered);
    await pool.query("UPDATE schedule_streamer_stage_periods SET end_date='2026-09-09' WHERE streamer_id=$1",[altered.streamer.id]);
    const before=await snapshot();
    await assert.rejects(repo.transitionStreamerLifecycle(missing.streamer.id,request(closed)),code('STREAMER_UNDO_ARCHIVE_NOT_ALLOWED'));
    await assert.rejects(repo.transitionStreamerLifecycle(altered.streamer.id,request(other)),code('STREAMER_UNDO_ARCHIVE_NOT_ALLOWED'));
    assert.deepEqual(await snapshot(),before);
  });
  await scenario('T3b4 final SQL failure rolls back reopened periods and profile; original request retries once',async()=>{
    const created=await create('Gate撤销失败回滚'),closed=await end(created),undo=request(closed,{reason:'GateUndoFailure'});
    await pool.query(`CREATE FUNCTION gate_reject_undo() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.reason='GateUndoFailure' THEN RAISE EXCEPTION 'gate undo receipt failure'; END IF; RETURN NEW; END $$`);
    await pool.query('CREATE TRIGGER gate_reject_undo BEFORE INSERT ON schedule_streamer_lifecycle_operations FOR EACH ROW EXECUTE FUNCTION gate_reject_undo()');
    const before=await snapshot();
    try {await assert.rejects(repo.transitionStreamerLifecycle(created.streamer.id,undo),code('P0001'));assert.deepEqual(await snapshot(),before);}
    finally {await pool.query('DROP TRIGGER gate_reject_undo ON schedule_streamer_lifecycle_operations');await pool.query('DROP FUNCTION gate_reject_undo()');}
    const outcomes=await Promise.all([repo.transitionStreamerLifecycle(created.streamer.id,undo),repo.transitionStreamerLifecycle(created.streamer.id,undo)]);
    assert.deepEqual(outcomes.map(x=>x.operation.replayed).sort(),[false,true]);
    assert.ok(outcomes.every(x=>x.cooperationPeriods[0].state==='open'));
  });
}
module.exports={verifyStreamerUndo};
