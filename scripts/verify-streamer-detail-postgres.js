const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../src/app');
const { createSchedulesRouter } = require('../src/routes/schedules');
const { createScheduleService } = require('../src/services/schedule-service');
const { createScheduleStreamerRepository } = require('../src/db/repositories/schedule-streamer-repository');
const { createLiveDataSheetRepository } = require('../src/db/repositories/live-data-sheet-repository');
const { createEmployeeAccess } = require('../src/middleware/employee-access');
const { createEmployeeAuthRouter } = require('../src/routes/employee-auth');

// Called only by the existing fresh local PostgreSQL harness. Real HTTP/service/SQL;
// employee session provider is the sole external-boundary fixture.
async function verifyStreamerDetail(pool, scenario) {
  const repo = createScheduleStreamerRepository(pool), token = 'd'.repeat(43);
  const unused=async()=>{throw new Error('External authorization is outside this gate');};
  const authService={startAuthorization:unused,finishAuthorization:unused,logout:unused,
    async readSession(){return {user:{id:'1001',name:'Gate人事'},expiresAt:Date.now()+600000,validUntil:Date.now()+240000};}};
  const appFor = repository => createApp({
    scheduleRouter: createSchedulesRouter({service:createScheduleService({repository})}),
    employeeAccess:createEmployeeAccess({publicBaseUrl:'https://workbench.example',service:authService}),
    employeeAuthRouter:createEmployeeAuthRouter({publicBaseUrl:'https://workbench.example',service:authService}),
  });
  const app = appFor(repo);
  const get = (id, target = app) => request(target).get(`/api/schedules/streamers/${id}`).set('Cookie',`wb_employee_session=${token}`);
  const create = name => repo.createStreamerWithLifecycle({name,stage:'trialing',startDate:'2026-09-01',productIds:[901],requestId:randomUUID()},
    {actor:{id:'1001',name:'Gate人事',token:'never-expose'}});
  const command = (revision, extra) => ({expectedRevision:revision,requestId:randomUUID(),reason:'Gate历程核对',...extra});
  const actualSheet = async (target, date, start, end) => {
    const context={room_id:1,room_name:'Gate房间1',host_name:target.name,account_name:'Gate账号',
      operator_name:'',start_minute:start,end_minute:end,schedule_notes:''};
    return (await pool.query(`INSERT INTO live_data_sheets(business_date,room_id,room_name,room_name_snapshot,host_name,account_name,
      start_minute,end_minute,occurrence_state,has_actual_input,actual_streamer_id,status,schedule_context)
      VALUES ($1,1,'Gate房间1','Gate房间1',$2,'Gate账号',$3,$4,'waiting',TRUE,$5,'pending',$6::jsonb) RETURNING id`,
      [date,target.name,start,end,target.id,JSON.stringify(context)])).rows[0].id;
  };
  const state = async () => Promise.all(['schedule_streamers','schedule_streamer_products','schedule_entries','live_data_sheets',
    'schedule_streamer_cooperation_periods','schedule_streamer_stage_periods','schedule_streamer_lifecycle_operations']
    .map(async table => (await pool.query(`SELECT to_jsonb(t) value FROM ${table} t ORDER BY to_jsonb(t)::text`)).rows));
  let created;
  await scenario('T4c1 authenticated detail uses stable IDs and safe audit projection without writes',async()=>{
    created=await create('Gate只读档案'); const id=created.streamer.id, before=await state();
    await request(app).get(`/api/schedules/streamers/${id}`).expect(401);
    for (const invalid of ['姓名','7x','0','-1','9007199254740992']) await get(encodeURIComponent(invalid)).expect(400);
    await get('9007199254740991').expect(404);
    const {body:{data}}=await get(id).expect(200);
    assert.equal(data.currentCooperationId,created.cooperationPeriods[0].id);
    assert.equal(data.streamer.id,Number(id)); assert.equal(data.streamer.revision,1);
    assert.equal(data.cooperationPeriods[0].startDate,'2026-09-01'); assert.deepEqual(data.historyIssues,[]);
    assert.equal(data.lifecycleOperations.length,1);assert.equal(data.lifecycleOperations[0].action,'create');
    assert.deepEqual(data.lifecycleOperations[0].actor,{type:'employee',id:'1001',name:'Gate人事'});
    assert.doesNotMatch(JSON.stringify(data),/request_payload|before_state|after_state|never-expose/);
    assert.deepEqual(await state(),before);
  });
  await scenario('T4c1 post-archive source correction survives and appears as date conflict, later cooperation facts are excluded',async()=>{
    const id=created.streamer.id, cooperationId=created.cooperationPeriods[0].id;
    const source=await actualSheet(created.streamer,'2026-09-10',1380,1500);
    await repo.transitionStreamerLifecycle(id,command(1,{action:'end_cooperation',cooperationId,endDate:'2026-09-10',endType:'cooperation_ended'}));
    let data=(await get(id).expect(200)).body.data;
    assert.equal(data.currentCooperationId,null);assert.deepEqual(data.historyIssues,[],'same-day cross-midnight is not a date conflict');
    const sources=createLiveDataSheetRepository(pool);
    await sources.updateContext(source,{room_name:'Gate房间1',host_name:created.streamer.name,account_name:'Gate账号',
      start_minute:1440,end_minute:1500,notes:'后补实际时间'});
    const before=await state();data=(await get(id).expect(200)).body.data;
    assert.equal(data.streamer.isActive,false);assert.equal(data.cooperationPeriods[0].endDate,'2026-09-10');
    assert.equal(data.historyIssues.find(x=>x.code==='STREAMER_END_DATE_CONFLICT').liveSheetId,Number(source));
    assert.deepEqual(await state(),before,'reading never changes profile, periods, schedules or source');
    await sources.updateContext(source,{room_name:'Gate房间1',host_name:created.streamer.name,account_name:'Gate账号',start_minute:1380,end_minute:1500,notes:'核实原日期'});
    assert.deepEqual((await get(id).expect(200)).body.data.historyIssues,[],'source correction is reflected on next read');
    await repo.transitionStreamerLifecycle(id,command(2,{action:'resume_cooperation',stage:'part_time',startDate:'2026-09-20',productIds:[901]}));
    const laterSource=await actualSheet(created.streamer,'2026-09-21',60,120);
    const saved=(await pool.query('SELECT room_name_snapshot,schedule_context,actual_streamer_id FROM live_data_sheets WHERE id=$1',[laterSource])).rows[0];
    assert.equal(saved.room_name_snapshot,'Gate房间1');assert.equal(saved.schedule_context.start_minute,60);
    assert.equal(Number(saved.actual_streamer_id),Number(id));
    data=(await get(id).expect(200)).body.data;
    assert.equal(data.cooperationPeriods.length,2);assert.deepEqual(data.historyIssues,[]);
    assert.deepEqual(data.lifecycleOperations.map(row=>row.afterRevision),[3,2,1]);
  });
  await scenario('T4c1 missing old history is explicit and never auto-imported during a read',async()=>{
    const id=(await pool.query(`INSERT INTO schedule_streamers(name,cooperation_status,is_active) VALUES ('Gate没有历程','part_time',TRUE) RETURNING id`)).rows[0].id;
    const before=await state(),data=(await get(id).expect(200)).body.data;
    assert.equal(data.currentCooperationId,null);assert.deepEqual(data.cooperationPeriods,[]);
    assert.ok(data.historyIssues.some(x=>x.reason==='missing_cooperation_history'));
    assert.deepEqual(data.lifecycleOperations,[]);assert.deepEqual(await state(),before);
  });
  await scenario('T4c1 profile, periods and operations come from one snapshot across concurrent stage change',async()=>{
    const target=await create('Gate一致读'),sqls=[];let changed=false;
    const probe={async connect(){const client=await pool.connect();return {
      async query(sql,params){sqls.push(sql);const result=await client.query(sql,params);
        if(!changed&&sql.includes('FROM schedule_streamers streamer')){changed=true;
          await repo.transitionStreamerLifecycle(target.streamer.id,command(1,{action:'change_stage',cooperationId:target.cooperationPeriods[0].id,stage:'part_time',effectiveDate:'2026-09-11'}));}
        return result;
      },release(){client.release();},
    };}};
    const data=(await get(target.streamer.id,appFor(createScheduleStreamerRepository(probe))).expect(200)).body.data;
    assert.equal(changed,true);assert.equal(data.streamer.revision,1);assert.equal(data.stagePeriods.length,1);assert.equal(data.lifecycleOperations.length,1);
    const next=(await get(target.streamer.id).expect(200)).body.data;
    assert.equal(next.streamer.revision,2);assert.equal(next.stagePeriods.length,2);assert.equal(next.lifecycleOperations.length,2);
    assert.equal(sqls.filter(sql=>sql.includes('FROM live_data_sheets')).length,1);
    assert.ok(!sqls.some(sql=>/pg_advisory|FOR UPDATE|FOR SHARE/.test(sql)));
  });
  await scenario('T4c1 database enforces read-only mode and fact query failures never become an empty successful detail',async()=>{
    const before=await state();
    for(const injected of ['UPDATE schedule_streamers SET revision=revision+1 WHERE id=$1','SELECT 1/0']) {
      const probe={async connect(){const client=await pool.connect();return {query(sql,params){
        if(sql.includes('FROM live_data_sheets'))return client.query(injected,injected.startsWith('UPDATE')?[created.streamer.id]:[]);
        return client.query(sql,params);
      },release(){client.release();}};}};
      const failing=createScheduleStreamerRepository(probe);
      await assert.rejects(failing.getStreamerLifecycleDetail(created.streamer.id),{code:injected.startsWith('UPDATE')?'25006':'22012'});
      const response=await get(created.streamer.id,appFor(failing)).expect(500);
      assert.equal(response.body.data,undefined);assert.deepEqual(await state(),before);
    }
    assert.ok((await get(created.streamer.id).expect(200)).body.data.streamer);
  });
}
module.exports={verifyStreamerDetail};
