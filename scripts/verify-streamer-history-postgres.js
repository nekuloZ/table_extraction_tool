const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {createScheduleStreamerRepository}=require('../src/db/repositories/schedule-streamer-repository');
const code=expected=>error=>error.code===expected;

// Used only by the existing fresh isolated localhost PostgreSQL gate.
async function verifyStreamerHistory(pool,scenario) {
  const repo=createScheduleStreamerRepository(pool);
  const create=(name,stage='trialing')=>repo.createStreamerWithLifecycle({name,stage,startDate:'2026-09-01',
    productIds:[901,902],notes:'历史更正原备注',requestId:randomUUID()});
  const run=(target,input)=>repo.transitionStreamerLifecycle(target.streamer.id,{expectedRevision:target.operation.resultRevision,
    requestId:randomUUID(),reason:'核对历史记录',...input});
  const end=target=>run(target,{action:'end_cooperation',cooperationId:target.cooperationPeriods.at(-1).id,
    endDate:'2026-09-20',endType:'cooperation_ended'});
  const request=(target,extra={})=>({action:'correct_history',expectedRevision:target.operation.resultRevision,
    requestId:randomUUID(),reason:'核对更正',cooperationId:target.cooperationPeriods.at(-1).id,...extra});
  const snapshot=async()=>Promise.all(['schedule_streamers','schedule_streamer_products','schedule_entries','live_data_sheets',
    'schedule_streamer_cooperation_periods','schedule_streamer_stage_periods','schedule_streamer_lifecycle_operations']
    .map(async table=>(await pool.query(`SELECT to_jsonb(t) AS value FROM ${table} t ORDER BY to_jsonb(t)::text`)).rows));
  const fact=async(id,date)=>pool.query(`INSERT INTO live_data_sheets(business_date,room_id,room_name,room_name_snapshot,
    host_name,account_name,start_minute,end_minute,occurrence_state,has_actual_input,actual_streamer_id)
    VALUES ($1,1,'Gate房间1','Gate房间1','Gate历史主播','Gate历史账号',60,120,'waiting',TRUE,$2) RETURNING id`,[date,id]);
  let current,command,saved;
  await scenario('T3b5 adjacent boundary correction commits same IDs, audit and projection without overwriting basic data or facts',async()=>{
    const created=await create('Gate更正边界');
    current=await run(created,{action:'change_stage',cooperationId:created.cooperationPeriods[0].id,stage:'part_time',effectiveDate:'2026-09-11'});
    await repo.updateStreamer(current.streamer.id,{name:'Gate更正后姓名',notes:'新的备注',productIds:[901],cooperationStatus:'part_time',
      startedOn:'2026-09-01',trialStartedOn:'2026-09-01',isActive:true},2);
    await fact(current.streamer.id,'2026-09-12');
    const before=await snapshot();
    command=request(current,{expectedRevision:3,stageChanges:[
      {stagePeriodId:current.stagePeriods[1].id,changes:{startDate:'2026-09-12',stage:'full_time'}},
      {stagePeriodId:current.stagePeriods[0].id,changes:{endDate:'2026-09-11'}}]});
    saved=await repo.transitionStreamerLifecycle(current.streamer.id,command);
    assert.equal(saved.operation.resultRevision,4);assert.equal(saved.streamer.cooperation_status,'full_time');
    assert.equal(saved.streamer.name,'Gate更正后姓名');assert.equal(saved.streamer.notes,'新的备注');
    assert.deepEqual(saved.streamer.products.map(row=>Number(row.id)),[901]);
    assert.deepEqual(saved.stagePeriods.map(row=>row.id),current.stagePeriods.map(row=>row.id));
    assert.equal(saved.stagePeriods[0].endDate,'2026-09-11');assert.equal(saved.stagePeriods[1].startDate,'2026-09-12');
    const after=await snapshot();for(const i of [1,2,3])assert.deepEqual(after[i],before[i]);
    for(const row of before[6])assert.deepEqual(after[6].find(item=>item.value.operation_id===row.value.operation_id),row);
    const audit=(await pool.query('SELECT * FROM schedule_streamer_lifecycle_operations WHERE operation_id=$1',[command.requestId])).rows[0];
    assert.equal(audit.action,'correct_history');assert.equal(audit.before_state.streamer.cooperation_status,'part_time');
    assert.equal(audit.after_state.streamer.cooperation_status,'full_time');assert.equal(audit.reason,'核对更正');
  });
  await scenario('T3b5 replay normalized patches returns original receipt after later changes; conflicts do not write',async()=>{
    await repo.updateStreamer(current.streamer.id,{name:saved.streamer.name,notes:'更正之后的新备注',productIds:[901],cooperationStatus:'full_time',
      startedOn:'2026-09-01',trialStartedOn:'2026-09-01',isActive:true},4);
    const before=await snapshot();
    const replay=await repo.transitionStreamerLifecycle(current.streamer.id,{...command,stageChanges:command.stageChanges.slice().reverse()});
    assert.deepEqual(replay,{...saved,operation:{...saved.operation,replayed:true}});
    await assert.rejects(repo.transitionStreamerLifecycle(current.streamer.id,{...command,reason:'不同内容'}),code('STREAMER_REQUEST_CONFLICT'));
    await assert.rejects(repo.transitionStreamerLifecycle(current.streamer.id,{...command,requestId:randomUUID()}),code('REVISION_CONFLICT'));
    assert.deepEqual(await snapshot(),before);
  });
  await scenario('T3b5 earlier ended episode correction preserves later cooperation and current projection; later facts belong to later period',async()=>{
    const created=await create('Gate更正旧段','part_time'),closed=await end(created);
    const resumed=await run(closed,{action:'resume_cooperation',stage:'full_time',startDate:'2026-10-01',productIds:[902]});
    await fact(created.streamer.id,'2026-10-02');
    const corrected=await run(resumed,{action:'correct_history',cooperationId:created.cooperationPeriods[0].id,
      cooperationChanges:{endDate:'2026-09-21'},stageChanges:[{stagePeriodId:created.stagePeriods[0].id,changes:{endDate:'2026-09-21',stage:'trialing'}}]});
    assert.equal(corrected.streamer.is_active,true);assert.equal(corrected.streamer.cooperation_status,'full_time');
    assert.equal(corrected.streamer.started_on,'2026-10-01');assert.equal(corrected.streamer.trial_started_on,null);
    assert.deepEqual(corrected.cooperationPeriods[1],resumed.cooperationPeriods[1]);assert.deepEqual(corrected.stagePeriods[1],resumed.stagePeriods[1]);
    assert.deepEqual(corrected.streamer.products,resumed.streamer.products);
    assert.equal(corrected.historyIssues.length,0);
  });
  await scenario('T3b5 archive date correction rechecks actual sheets; failed correction preserves facts and all previous state',async()=>{
    const created=await create('Gate更正实际日期','part_time'),closed=await end(created);
    const actualId=Number((await fact(created.streamer.id,'2026-09-21')).rows[0].id);
    const before=await snapshot();
    await assert.rejects(run(closed,{action:'correct_history',cooperationId:created.cooperationPeriods[0].id,
      cooperationChanges:{endDate:'2026-09-19'},stageChanges:[{stagePeriodId:created.stagePeriods[0].id,changes:{endDate:'2026-09-19'}}]}),
      error=>error.code==='STREAMER_END_DATE_CONFLICT' && error.details.conflicts.some(row=>row.liveSheetId===actualId));
    assert.deepEqual(await snapshot(),before);
    const corrected=await run(closed,{action:'correct_history',cooperationId:created.cooperationPeriods[0].id,
      cooperationChanges:{endDate:'2026-09-21'},stageChanges:[{stagePeriodId:created.stagePeriods[0].id,changes:{endDate:'2026-09-21'}}]});
    assert.equal(corrected.streamer.is_active,false);assert.equal(corrected.cooperationPeriods[0].endDate,'2026-09-21');
    const after=await snapshot();assert.deepEqual(after[3],before[3]);
    await assert.rejects(run(corrected,{action:'undo_archive',targetOperationId:closed.operation.operationId}),code('STREAMER_UNDO_ARCHIVE_NOT_ALLOWED'));
    const reopened=await run(corrected,{action:'correct_history',cooperationId:created.cooperationPeriods[0].id,
      cooperationChanges:{state:'open',endDate:null,endType:null},stageChanges:[{stagePeriodId:created.stagePeriods[0].id,changes:{state:'open',endDate:null}}]});
    assert.equal(reopened.streamer.is_active,true);assert.equal(reopened.cooperationPeriods[0].id,created.cooperationPeriods[0].id);
  });
  await scenario('T3b5 explicit correction fills a synthetic unverified summary without guessing dates or running legacy import',async()=>{
    const created=await create('Gate更正待核对','part_time'),closed=await end(created);
    // Controlled legacy-shaped test fixture only, not migration/production import.
    await pool.query(`UPDATE schedule_streamer_stage_periods SET legacy_unverified=TRUE,start_date=NULL,end_date=NULL,stage=NULL WHERE streamer_id=$1`,[created.streamer.id]);
    await pool.query(`UPDATE schedule_streamer_cooperation_periods SET legacy_unverified=TRUE,start_date=NULL,end_date=NULL,end_type=NULL WHERE streamer_id=$1`,[created.streamer.id]);
    const partial=await run(closed,{action:'correct_history',cooperationId:created.cooperationPeriods[0].id,cooperationChanges:{startDate:'2026-09-01'}});
    assert.equal(partial.historyIssues.length,2);assert.equal(partial.stagePeriods[0].startDate,null);
    const complete=await run(partial,{action:'correct_history',cooperationId:created.cooperationPeriods[0].id,
      cooperationChanges:{startDate:'2026-09-01',endDate:'2026-09-20',endType:'cooperation_ended',legacyUnverified:false},
      stageChanges:[{stagePeriodId:created.stagePeriods[0].id,changes:{startDate:'2026-09-01',endDate:'2026-09-20',stage:'part_time',legacyUnverified:false}}]});
    assert.equal(complete.historyIssues.length,0);assert.equal(complete.streamer.is_active,false);
    assert.equal((await pool.query("SELECT count(*)::int n FROM schedule_streamer_lifecycle_operations WHERE streamer_id=$1 AND action='legacy_import'",[created.streamer.id])).rows[0].n,0);
  });
  await scenario('T3b5 wrong period ownership, overlaps and omitted adjacent patch fail without half-writing',async()=>{
    const created=await create('Gate更正失败边界');
    const changed=await run(created,{action:'change_stage',cooperationId:created.cooperationPeriods[0].id,stage:'part_time',effectiveDate:'2026-09-11'});
    const other=await create('Gate更正其他主播');const before=await snapshot();
    for(const extra of [
      {cooperationId:other.cooperationPeriods[0].id,stageChanges:[{stagePeriodId:other.stagePeriods[0].id,changes:{stage:'part_time'}}]},
      {stageChanges:[{stagePeriodId:other.stagePeriods[0].id,changes:{stage:'part_time'}}]},
      {stageChanges:[{stagePeriodId:changed.stagePeriods[1].id,changes:{startDate:'2026-09-10'}}]},
      {stageChanges:[{stagePeriodId:changed.stagePeriods[1].id,changes:{startDate:'2026-09-12'}}]},
    ])await assert.rejects(repo.transitionStreamerLifecycle(created.streamer.id,request(changed,extra)),code('STREAMER_PERIOD_CONFLICT'));
    assert.deepEqual(await snapshot(),before);
  });
  await scenario('T3b5 final receipt SQL failure rolls back changed periods and projection; original UUID retries once',async()=>{
    const created=await create('Gate更正原子回滚');
    const correction=request(created,{reason:'GateHistoryFailure',cooperationChanges:{startDate:'2026-08-31'},
      stageChanges:[{stagePeriodId:created.stagePeriods[0].id,changes:{startDate:'2026-08-31',stage:'full_time'}}]});
    await pool.query(`CREATE FUNCTION gate_reject_history() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.reason='GateHistoryFailure' THEN RAISE EXCEPTION 'gate history receipt failure'; END IF; RETURN NEW; END $$`);
    await pool.query('CREATE TRIGGER gate_reject_history BEFORE INSERT ON schedule_streamer_lifecycle_operations FOR EACH ROW EXECUTE FUNCTION gate_reject_history()');
    const before=await snapshot();
    try {await assert.rejects(repo.transitionStreamerLifecycle(created.streamer.id,correction),code('P0001'));assert.deepEqual(await snapshot(),before);}
    finally {await pool.query('DROP TRIGGER gate_reject_history ON schedule_streamer_lifecycle_operations');await pool.query('DROP FUNCTION gate_reject_history()');}
    const outcomes=await Promise.all([repo.transitionStreamerLifecycle(created.streamer.id,correction),repo.transitionStreamerLifecycle(created.streamer.id,correction)]);
    assert.deepEqual(outcomes.map(row=>row.operation.replayed).sort(),[false,true]);
    assert.ok(outcomes.every(row=>row.streamer.started_on==='2026-08-31' && row.streamer.trial_started_on===null));
  });
  await scenario('T3b5 concurrent distinct corrections with one baseline only commit once',async()=>{
    const created=await create('Gate更正并发版本');
    const outcomes=await Promise.allSettled(['part_time','full_time'].map(stage=>repo.transitionStreamerLifecycle(created.streamer.id,
      request(created,{stageChanges:[{stagePeriodId:created.stagePeriods[0].id,changes:{stage}}]}))));
    assert.equal(outcomes.filter(row=>row.status==='fulfilled').length,1);
    assert.equal(outcomes.find(row=>row.status==='rejected').reason.code,'REVISION_CONFLICT');
    assert.equal((await pool.query("SELECT count(*)::int n FROM schedule_streamer_lifecycle_operations WHERE streamer_id=$1 AND action='correct_history'",[created.streamer.id])).rows[0].n,1);
  });
}
module.exports={verifyStreamerHistory};
