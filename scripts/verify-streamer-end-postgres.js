const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {createScheduleStreamerRepository}=require('../src/db/repositories/schedule-streamer-repository');
const {createLiveDataSheetRepository}=require('../src/db/repositories/live-data-sheet-repository');
const {migrate}=require('../src/db/migrate');
const code=expected=>error=>error.code===expected;

// Runs only inside the existing fresh localhost gate; never loads production env.
async function verifyStreamerEnd(pool,scenario) {
  const repo=createScheduleStreamerRepository(pool);
  const create=(name,stage='trialing')=>repo.createStreamerWithLifecycle({name,stage,startDate:'2026-09-01',
    productIds:[901,902],notes:'保留备注',requestId:randomUUID()});
  const request=(target,extra={})=>({action:'end_cooperation',cooperationId:target.cooperationPeriods[0].id,
    endDate:'2026-09-10',endType:'cooperation_ended',reason:'结束合作',expectedRevision:1,requestId:randomUUID(),...extra});
  const preview=(target,endDate='2026-09-10')=>repo.previewStreamerEnd(target.streamer.id,{cooperationId:target.cooperationPeriods[0].id,endDate});
  const sheet=async(target,{date='2026-09-10',start=1380,end=1500,state='recorded',actual=true,streamerId=target.streamer.id}={})=>{
    const context={room_id:1,room_name:'Gate房间1',host_name:target.streamer.name,account_name:'Gate账号',
      operator_name:'',start_minute:start,end_minute:end,schedule_notes:''};
    const id=(await pool.query(`INSERT INTO live_data_sheets(business_date,room_id,room_name,room_name_snapshot,host_name,account_name,
      start_minute,end_minute,occurrence_state,has_actual_input,actual_streamer_id,status,schedule_context)
      VALUES ($1,1,'Gate房间1','Gate房间1',$2,'Gate账号',$3,$4,'waiting',$5,$6,$7,$8::jsonb) RETURNING id`,
    [date,target.streamer.name,start,end,actual,streamerId,state==='recorded'?'needs_review':'pending',JSON.stringify(context)])).rows[0].id;
    // Use the real source transitions so status, confirmed_at and occurrence agree.
    // A previously confirmed sheet can need review again; it is still actual evidence.
    const sources=createLiveDataSheetRepository(pool);
    if(state==='recorded') {
      assert.ok(await sources.confirmSheet(id,{}));
      await sources.markUpstreamChanged(id);
    } else if(state==='not_started') {
      assert.ok(await sources.markNotStarted(id,{not_started_reason:'Gate未开播'}));
    }
    return id;
  };
  const snapshot=async()=>Promise.all(['schedule_streamers','schedule_streamer_products','schedule_entries',
    'live_data_sheets','schedule_streamer_cooperation_periods','schedule_streamer_stage_periods','schedule_streamer_lifecycle_operations']
    .map(async table=>(await pool.query(`SELECT to_jsonb(t) AS value FROM ${table} t ORDER BY to_jsonb(t)::text`)).rows));
  let ended,endedRequest,endedResult;
  await scenario('T3b3 preview is read-only; real end preserves products, schedules and same-day cross-midnight sheet',async()=>{
    ended=await create('Gate结束合作');const liveId=await sheet(ended);
    await pool.query(`INSERT INTO schedule_entries(schedule_date,room_id,room_name,room_name_snapshot,
      start_minute,end_minute,streamer_id,host_names,host_name_snapshot)
      VALUES ('2099-02-01',1,'Gate房间1','Gate房间1',60,120,$1,'["Gate结束合作"]','Gate结束合作')`,[ended.streamer.id]);
    const before=await snapshot(),result=await preview(ended);assert.deepEqual(await snapshot(),before);
    assert.equal(result.conflicts.length,0);assert.equal(result.affectedEntries.length,1);assert.equal(result.revision,1);
    const entries=(await pool.query('SELECT to_jsonb(e) AS value FROM schedule_entries e WHERE streamer_id=$1',[ended.streamer.id])).rows;
    const originalSheet=(await pool.query('SELECT to_jsonb(s) AS value FROM live_data_sheets s WHERE id=$1',[liveId])).rows;
    endedRequest=request(ended);endedResult=await repo.transitionStreamerLifecycle(ended.streamer.id,endedRequest);
    assert.equal(endedResult.streamer.is_active,false);assert.equal(endedResult.streamer.cooperation_status,'trialing');
    assert.equal(endedResult.operation.resultRevision,2);assert.equal(endedResult.streamer.notes,'保留备注');
    assert.deepEqual(endedResult.streamer.products,ended.streamer.products);
    assert.equal(endedResult.cooperationPeriods[0].endDate,'2026-09-10');
    assert.equal(endedResult.cooperationPeriods[0].endType,'cooperation_ended');
    assert.equal(endedResult.stagePeriods[0].endDate,'2026-09-10');assert.equal(endedResult.stagePeriods[0].state,'closed');
    assert.equal(endedResult.affectedEntries[0].schedule_date,'2099-02-01');
    assert.deepEqual((await pool.query('SELECT to_jsonb(e) AS value FROM schedule_entries e WHERE streamer_id=$1',[ended.streamer.id])).rows,entries);
    assert.deepEqual((await pool.query('SELECT to_jsonb(s) AS value FROM live_data_sheets s WHERE id=$1',[liveId])).rows,originalSheet);
  });
  await scenario('T3b3 conflicts use actual ID and occurrence, include waiting actual input and roll minutes into next date',async()=>{
    const target=await create('Gate实际来源'),other=await create('Gate其他主播');
    await sheet(target,{date:'2026-09-11',state:'waiting',actual:false});
    await sheet(target,{date:'2026-09-11',state:'not_started'});
    await sheet(target,{date:'2026-09-11',streamerId:other.streamer.id});
    await sheet(target,{date:'2026-09-11',streamerId:null});
    assert.equal((await preview(target)).conflicts.length,0);
    const overflow=await sheet(target,{start:1440,end:1500});
    const waiting=await sheet(target,{date:'2026-09-11',state:'waiting'});
    const result=await preview(target);assert.deepEqual(result.conflicts.map(row=>row.liveSheetId),[Number(overflow),Number(waiting)]);
    assert.ok(result.conflicts.every(row=>row.startDate==='2026-09-11'));
    assert.deepEqual(result.conflicts.map(row=>row.reviewStatus),['needs_review','pending']);
    const before=await snapshot();
    await assert.rejects(repo.transitionStreamerLifecycle(target.streamer.id,request(target)),error=>{
      assert.equal(error.code,'STREAMER_END_DATE_CONFLICT');assert.deepEqual(error.details.conflicts,result.conflicts);return true;
    });
    assert.deepEqual(await snapshot(),before);
  });
  await scenario('T3b3 commit rechecks a new actual sheet after a clean preview',async()=>{
    const target=await create('Gate预览后新增');assert.equal((await preview(target)).conflicts.length,0);
    await sheet(target,{date:'2026-09-11'});const before=await snapshot();
    await assert.rejects(repo.transitionStreamerLifecycle(target.streamer.id,request(target)),code('STREAMER_END_DATE_CONFLICT'));
    assert.deepEqual(await snapshot(),before);
  });
  await scenario('T3b3 actual query failure is not no-conflict; both preview and commit propagate SQL failure',async()=>{
    const target=await create('Gate来源读取失败');
    const failingPool={async connect(){const client=await pool.connect();return {
      query(sql,params){return client.query(sql.includes('FROM live_data_sheets WHERE actual_streamer_id')?'SELECT 1/0':sql,sql.includes('FROM live_data_sheets WHERE actual_streamer_id')?[]:params);},
      release(){client.release();}};}};
    const failing=createScheduleStreamerRepository(failingPool),before=await snapshot();
    await assert.rejects(failing.previewStreamerEnd(target.streamer.id,{cooperationId:target.cooperationPeriods[0].id,endDate:'2026-09-10'}),code('22012'));
    await assert.rejects(failing.transitionStreamerLifecycle(target.streamer.id,request(target)),code('22012'));
    assert.deepEqual(await snapshot(),before);
  });
  await scenario('T3b3 trial rejection projection and CAS/idempotency preserve later basic edits',async()=>{
    const target=await create('Gate试播不录用');const command=request(target,{endType:'trial_abandoned'});
    const outcomes=await Promise.all([repo.transitionStreamerLifecycle(target.streamer.id,command),repo.transitionStreamerLifecycle(target.streamer.id,command)]);
    assert.deepEqual(outcomes.map(row=>row.operation.replayed).sort(),[false,true]);
    assert.ok(outcomes.every(row=>row.streamer.cooperation_status==='trial_abandoned'&&!row.streamer.is_active));
    await pool.query("UPDATE schedule_streamers SET notes='后来备注',revision=revision+1 WHERE id=$1",[ended.streamer.id]);
    const before=await snapshot();
    assert.deepEqual(await repo.transitionStreamerLifecycle(ended.streamer.id,endedRequest),
      {...endedResult,operation:{...endedResult.operation,replayed:true}});
    await assert.rejects(repo.transitionStreamerLifecycle(ended.streamer.id,{...endedRequest,reason:'不同原因'}),code('STREAMER_REQUEST_CONFLICT'));
    await assert.rejects(repo.transitionStreamerLifecycle(ended.streamer.id,request(ended)),code('REVISION_CONFLICT'));
    assert.deepEqual(await snapshot(),before);
  });
  await scenario('T3b3 final receipt failure rolls back both closed periods and profile; same request can retry',async()=>{
    const target=await create('Gate归档回滚'),command=request(target,{reason:'GateEndFailure'});
    await pool.query(`CREATE FUNCTION gate_reject_end() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.reason='GateEndFailure' THEN RAISE EXCEPTION 'gate end receipt failure'; END IF; RETURN NEW; END $$`);
    await pool.query('CREATE TRIGGER gate_reject_end BEFORE INSERT ON schedule_streamer_lifecycle_operations FOR EACH ROW EXECUTE FUNCTION gate_reject_end()');
    const before=await snapshot();
    try {await assert.rejects(repo.transitionStreamerLifecycle(target.streamer.id,command),code('P0001'));assert.deepEqual(await snapshot(),before);}
    finally {await pool.query('DROP TRIGGER gate_reject_end ON schedule_streamer_lifecycle_operations');await pool.query('DROP FUNCTION gate_reject_end()');}
    assert.equal((await repo.transitionStreamerLifecycle(target.streamer.id,command)).streamer.is_active,false);
  });
  await scenario('T3b3 end then resume keeps old cooperation; actual sheet correction still saves after archive',async()=>{
    const target=await create('Gate后补事实'),liveId=await sheet(target);
    await repo.transitionStreamerLifecycle(target.streamer.id,request(target));
    const sources=createLiveDataSheetRepository(pool);
    const corrected=await sources.updateContext(liveId,{room_name:'Gate房间1',host_name:target.streamer.name,
      account_name:'Gate账号',start_minute:1440,end_minute:1500,notes:'后补实际时间'});
    assert.equal(corrected.start_minute,1440);assert.equal((await repo.getStreamer(target.streamer.id)).is_active,false);
    const renewed=await repo.transitionStreamerLifecycle(target.streamer.id,{action:'resume_cooperation',stage:'part_time',
      startDate:'2026-09-20',productIds:[901],reason:'再次合作',expectedRevision:2,requestId:randomUUID()});
    assert.equal(renewed.cooperationPeriods.length,2);assert.equal(renewed.cooperationPeriods[0].endDate,'2026-09-10');
    assert.equal(renewed.cooperationPeriods[1].startDate,'2026-09-20');
    const before=await snapshot();await migrate(pool);await migrate(pool);assert.deepEqual(await snapshot(),before);
  });
}
module.exports={verifyStreamerEnd};
