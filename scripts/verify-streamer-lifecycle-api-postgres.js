const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const request=require('supertest');
const {createApp}=require('../src/app');
const {createSchedulesRouter}=require('../src/routes/schedules');
const {createScheduleService}=require('../src/services/schedule-service');
const {createScheduleStreamerRepository}=require('../src/db/repositories/schedule-streamer-repository');
const {createEmployeeAccess}=require('../src/middleware/employee-access');
const {createEmployeeAuthRouter}=require('../src/routes/employee-auth');
const {csrfToken}=require('../src/auth/employee-http');
const {AuthError}=require('../src/domain/employee-auth');

// Existing harness supplies a fresh local PostgreSQL. No provider/network identity
// lookup: only readSession is a fixed external-boundary fixture; HTTP/service/SQL are real.
async function verifyStreamerLifecycleApi(pool,scenario) {
  const repo=createScheduleStreamerRepository(pool),origin='https://workbench.example',token='t'.repeat(43);
  let identity={id:'1001',name:'Gate人事',openId:'private-open-id',tenantKey:'private-tenant'},deny=false,failEvent=false;
  const unused=async()=>{throw new Error('external authorization is outside this gate');};
  const authService={startAuthorization:unused,finishAuthorization:unused,logout:unused,async readSession(){
    if(deny)throw new AuthError('EMPLOYEE_INACTIVE',403);
    return {user:identity,expiresAt:Date.now()+600000,validUntil:Date.now()+240000};
  }};
  const events=[];
  const collaboration={async recordChange(event){
    if(failEvent)throw Object.assign(new Error('gate post-commit notification failure'),{status:409,expose:true,code:'GATE_POST_COMMIT_FAILURE'});
    events.push(event);
  }};
  const service=createScheduleService({repository:repo,now:()=>new Date('2026-09-23T00:00:00Z')});
  const app=createApp({scheduleRouter:createSchedulesRouter({service,collaboration}),
    employeeAccess:createEmployeeAccess({service:authService,publicBaseUrl:origin}),
    employeeAuthRouter:createEmployeeAuthRouter({service:authService,publicBaseUrl:origin})});
  const path=id=>`/api/schedules/streamers/${id}/lifecycle`;
  const send=(id,body)=>request(app).post(path(id)).set('Cookie',`wb_employee_session=${token}`)
    .set('Origin',origin).set('X-CSRF-Token',csrfToken(token)).send(body);
  const command=(action,revision,extra={})=>({action,expectedRevision:revision,requestId:randomUUID(),reason:'Gate明确操作',...extra});
  const create=name=>repo.createStreamerWithLifecycle({name,stage:'trialing',startDate:'2026-09-01',productIds:[901],requestId:randomUUID()},
    {actor:{id:'999',name:'Gate初始化',token:'must-not-store'}});
  const snapshot=async()=>Promise.all(['schedule_streamers','schedule_streamer_products','schedule_entries','live_data_sheets',
    'schedule_streamer_cooperation_periods','schedule_streamer_stage_periods','schedule_streamer_lifecycle_operations']
    .map(async table=>(await pool.query(`SELECT to_jsonb(t) value FROM ${table} t ORDER BY to_jsonb(t)::text`)).rows));
  let created,changed,first;
  await scenario('T3b6a real HTTP middleware rejects missing credentials, invalid CSRF and inactive employees with no writes',async()=>{
    created=await create('GateHTTP生命周期');
    const body=command('change_stage',1,{cooperationId:created.cooperationPeriods[0].id,stage:'part_time',effectiveDate:'2026-09-11'});
    const before=await snapshot();
    await request(app).post(path(created.streamer.id)).set('X-Employee-Id','1001').send({...body,actor:identity}).expect(401);
    await request(app).post(path(created.streamer.id)).set('Cookie',`wb_employee_session=${token}`).set('Origin',origin).send(body).expect(403);
    await send(created.streamer.id,body).set('Origin','https://foreign.example').expect(403);
    deny=true;try {await send(created.streamer.id,body).expect(403);} finally {deny=false;}
    assert.deepEqual(await snapshot(),before);assert.equal(events.length,0);
  });
  await scenario('T3b6a real HTTP serializes stage result and stores only server-verified actor with audit in same transaction',async()=>{
    first=command('change_stage',1,{cooperationId:created.cooperationPeriods[0].id,stage:'part_time',effectiveDate:'2026-09-11'});
    const response=await send(created.streamer.id,first).set('X-Employee-Id','forged-header').expect(200);changed=response.body.data;
    assert.equal(changed.streamer.cooperationStatus,'part_time');assert.equal(changed.streamer.startedOn,'2026-09-01');
    assert.equal(changed.streamer.revision,2);assert.equal(changed.streamer.is_active,undefined);
    const audit=(await pool.query('SELECT actor,request_payload FROM schedule_streamer_lifecycle_operations WHERE operation_id=$1',[first.requestId])).rows[0];
    assert.deepEqual(audit.actor,{type:'employee',id:'1001',name:'Gate人事'});assert.equal(audit.request_payload.actor,undefined);
    const initial=(await pool.query('SELECT actor FROM schedule_streamer_lifecycle_operations WHERE operation_id=$1',[created.operation.operationId])).rows[0];
    assert.deepEqual(initial.actor,{type:'employee',id:'999',name:'Gate初始化'});
    assert.equal(events.length,1);assert.equal(events[0].resourceId,String(created.streamer.id));
    assert.doesNotMatch(JSON.stringify(response.body),/private-open-id|private-tenant|must-not-store/);
  });
  await scenario('T3b6a forged body actor, unknown action, invalid target, stale version and request conflicts fail with HTTP contracts',async()=>{
    const before=await snapshot(),count=events.length;
    for(const body of [{...first,actor:{id:'1002'}},{...first,employee:identity},{...first,action:'unknown'}]) {
      const response=await send(created.streamer.id,body).expect(400);assert.equal(response.body.code,'STREAMER_INPUT_INVALID');
    }
    const invalid=await send('not-an-id',first).expect(400);assert.equal(invalid.body.code,'STREAMER_INPUT_INVALID');
    const missing=await send(999999999,command('change_stage',1,{cooperationId:1,stage:'full_time',effectiveDate:'2026-09-12'})).expect(404);
    assert.equal(missing.body.code,'STREAMER_NOT_FOUND');
    const stale=await send(created.streamer.id,{...first,requestId:randomUUID()}).expect(409);assert.equal(stale.body.code,'REVISION_CONFLICT');
    const conflict=await send(created.streamer.id,{...first,reason:'改内容'}).expect(409);assert.equal(conflict.body.code,'STREAMER_REQUEST_CONFLICT');
    assert.deepEqual(await snapshot(),before);assert.equal(events.length,count);
  });
  await scenario('T3b6a history, end, undo and resume all run through actual HTTP/service/repository and retain actor',async()=>{
    let data=(await send(created.streamer.id,command('correct_history',2,{cooperationId:created.cooperationPeriods[0].id,
      stageChanges:[{stagePeriodId:changed.stagePeriods[0].id,changes:{stage:'full_time'}}]})).expect(200)).body.data;
    assert.equal(data.streamer.trialStartedOn,'');
    const end=()=>command('end_cooperation',data.operation.resultRevision,{cooperationId:created.cooperationPeriods[0].id,
      endDate:'2026-09-20',endType:'cooperation_ended'});
    data=(await send(created.streamer.id,end()).expect(200)).body.data;assert.equal(data.streamer.isActive,false);
    data=(await send(created.streamer.id,command('undo_archive',data.operation.resultRevision,{targetOperationId:data.operation.operationId})).expect(200)).body.data;
    assert.equal(data.streamer.isActive,true);assert.equal(data.cooperationPeriods.length,1);
    data=(await send(created.streamer.id,end()).expect(200)).body.data;
    data=(await send(created.streamer.id,command('resume_cooperation',data.operation.resultRevision,
      {stage:'full_time',startDate:'2026-10-01',productIds:[902]})).expect(200)).body.data;
    assert.equal(data.streamer.isActive,true);assert.equal(data.cooperationPeriods.length,2);assert.equal(data.streamer.startedOn,'2026-10-01');
    const rows=(await pool.query("SELECT action,actor FROM schedule_streamer_lifecycle_operations WHERE streamer_id=$1 AND action<>'create'",[created.streamer.id])).rows;
    assert.deepEqual([...new Set(rows.map(row=>row.action))].sort(),['change_stage','correct_history','end_cooperation','resume_cooperation','undo_archive']);
    assert.ok(rows.every(row=>row.actor.id==='1001' && row.actor.name==='Gate人事'));
  });
  await scenario('T3b6a another admitted employee replay returns original receipt without rewriting actor, current state or event',async()=>{
    const before=await snapshot(),count=events.length;identity={id:'1002',name:'Gate另一员工'};
    const replay=(await send(created.streamer.id,first).expect(200)).body.data;
    assert.deepEqual(replay,{...changed,operation:{...changed.operation,replayed:true}});
    assert.deepEqual(await snapshot(),before);assert.equal(events.length,count);
    identity={id:'1001',name:'Gate人事'};
  });
  await scenario('T3b6a post-commit response failure recovers by same UUID without a second lifecycle write',async()=>{
    const target=await create('GateHTTP提交回执');
    const body=command('change_stage',1,{cooperationId:target.cooperationPeriods[0].id,stage:'part_time',effectiveDate:'2026-09-11'});
    failEvent=true;
    try {const response=await send(target.streamer.id,body).expect(409);assert.equal(response.body.code,'GATE_POST_COMMIT_FAILURE');}
    finally {failEvent=false;}
    const before=await snapshot(),count=events.length;
    assert.equal((await repo.getStreamer(target.streamer.id)).revision,'2');
    const retry=(await send(target.streamer.id,body).expect(200)).body.data;
    assert.equal(retry.operation.replayed,true);assert.equal(retry.operation.resultRevision,2);
    assert.deepEqual(await snapshot(),before);assert.equal(events.length,count);
  });
  await scenario('T3b6a actual audit SQL failure rolls back profile, periods and actor; original HTTP request can retry',async()=>{
    const target=await create('GateHTTP原子回滚');
    const body=command('change_stage',1,{cooperationId:target.cooperationPeriods[0].id,stage:'part_time',effectiveDate:'2026-09-11',reason:'GateHttpSqlFailure'});
    await pool.query(`CREATE FUNCTION gate_reject_http_audit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.reason='GateHttpSqlFailure' THEN RAISE EXCEPTION 'gate lifecycle audit failure'; END IF; RETURN NEW; END $$`);
    await pool.query('CREATE TRIGGER gate_reject_http_audit BEFORE INSERT ON schedule_streamer_lifecycle_operations FOR EACH ROW EXECUTE FUNCTION gate_reject_http_audit()');
    const before=await snapshot(),count=events.length;
    try {
      const response=await send(target.streamer.id,body).expect(500);
      assert.equal(response.body.error,'Internal server error');assert.equal(response.body.code,'P0001');
      assert.deepEqual(await snapshot(),before);assert.equal(events.length,count);
    } finally {
      await pool.query('DROP TRIGGER gate_reject_http_audit ON schedule_streamer_lifecycle_operations');
      await pool.query('DROP FUNCTION gate_reject_http_audit()');
    }
    const retry=(await send(target.streamer.id,body).expect(200)).body.data;assert.equal(retry.operation.replayed,false);
  });
  const edit=(id,body)=>request(app).put(`/api/schedules/streamers/${id}`).set('Cookie',`wb_employee_session=${token}`)
    .set('Origin',origin).set('X-CSRF-Token',csrfToken(token)).send(body);
  const basic=(target,extra={})=>({name:target.streamer.name,expectedRevision:Number(target.streamer.revision),...extra});
  await scenario('T3b6b1 basic HTTP edits only profile name, notes and products; all periods, facts and room references stay unchanged',async()=>{
    const target=await create('GateBasic原姓名'),id=target.streamer.id;
    const before=await snapshot(),count=events.length;
    const saved=(await edit(id,basic(target,{name:' GateBasic新姓名 ',notes:' 新备注 ',productIds:[902],
      roomIds:[5],roomNames:['不存在的旧房间']})).expect(200)).body.data;
    assert.equal(saved.name,'GateBasic新姓名');assert.equal(saved.notes,'新备注');assert.equal(saved.revision,2);
    assert.equal(saved.cooperationStatus,'trialing');assert.equal(saved.startedOn,'2026-09-01');
    assert.equal(saved.trialStartedOn,'2026-09-01');assert.equal(saved.isActive,true);assert.deepEqual(saved.roomIds,[]);
    assert.deepEqual(saved.productIds,[902]);assert.ok(saved.aliases.includes('GateBasic原姓名'));
    const after=await snapshot();for(const index of [2,3,4,5,6])assert.deepEqual(after[index],before[index]);
    assert.equal(events.length,count+1);
    const same=(await edit(id,{name:saved.name,expectedRevision:2,isActive:true,cooperationStatus:'trialing',
      startedOn:'2026-09-01',trialStartedOn:'2026-09-01'}).expect(200)).body.data;
    assert.equal(same.notes,'新备注');assert.deepEqual(same.productIds,[902]);
  });
  await scenario('T3b6b1 changed lifecycle fields, malformed inputs and direct repository bypass attempts cannot mutate anything',async()=>{
    const target=await create('GateBasic拒绝旁路'),id=target.streamer.id,before=await snapshot(),count=events.length;
    for(const extra of [{cooperationStatus:'part_time'},{cooperationStatus:'trial_abandoned'},
      {startedOn:'2026-09-02'},{trialStartedOn:''},{isActive:false}]) {
      const response=await edit(id,basic(target,extra)).expect(400);
      assert.equal(response.body.code,'STREAMER_LIFECYCLE_ACTION_REQUIRED');
      await assert.rejects(repo.updateStreamer(id,{name:target.streamer.name,...extra},1),
        {status:400,code:'STREAMER_LIFECYCLE_ACTION_REQUIRED'});
    }
    for(const extra of [{productIds:[]},{productIds:[901,901]},{notes:{}},{cooperation_status:'full_time'},
      {startedOn:'2026-02-30'},{isActive:'false'}]) {
      const response=await edit(id,basic(target,extra)).expect(400);assert.equal(response.body.code,'STREAMER_INPUT_INVALID');
    }
    const unknownProduct=await edit(id,basic(target,{productIds:[999999999]})).expect(409);
    assert.equal(unknownProduct.body.code,'SCHEDULE_PRODUCT_CONFLICT');
    assert.deepEqual(await snapshot(),before);assert.equal(events.length,count);
  });
  await scenario('T3b6b1 archived basic edit preserves archive and periods; legacy converted/abandoned projections are not rewritten',async()=>{
    const target=await create('GateBasic已归档'),id=target.streamer.id;
    const ended=(await send(id,command('end_cooperation',1,{cooperationId:target.cooperationPeriods[0].id,
      endDate:'2026-09-20',endType:'cooperation_ended'})).expect(200)).body.data;
    const before=await snapshot();
    const edited=(await edit(id,{expectedRevision:ended.streamer.revision,name:'GateBasic归档后改名'}).expect(200)).body.data;
    assert.equal(edited.isActive,false);assert.equal(edited.cooperationStatus,'trialing');
    const after=await snapshot();for(const index of [1,2,3,4,5,6])assert.deepEqual(after[index],before[index]);
    // Synthetic legacy profile only: no automatic import of any real/old records.
    for(const [status,projection,active] of [['trial_converted_part_time','part_time',true],['trial_abandoned','trialing',false]]) {
      const row=(await pool.query(`INSERT INTO schedule_streamers(name,room_ids,cooperation_status,is_active)
        VALUES ($1,ARRAY[1]::smallint[],$2,$3) RETURNING id`,['GateBasic'+status,status,active])).rows[0];
      const response=(await edit(row.id,{expectedRevision:1,name:'GateBasic'+status,notes:'仅基本备注',
        cooperationStatus:projection,isActive:active,startedOn:'',trialStartedOn:null,roomIds:[]}).expect(200)).body.data;
      assert.equal(response.cooperationStatus,projection);assert.equal(response.isActive,active);assert.deepEqual(response.roomIds,[1]);
      const stored=await repo.getStreamer(row.id);assert.equal(stored.cooperation_status,status);
      assert.equal((await pool.query('SELECT 1 FROM schedule_streamer_cooperation_periods WHERE streamer_id=$1',[row.id])).rowCount,0);
    }
  });
  await scenario('T3b6b1 real HTTP concurrent basic saves use CAS; service-read race cannot overwrite a later lifecycle transition',async()=>{
    const target=await create('GateBasic并发'),id=target.streamer.id;
    const replies=await Promise.all([edit(id,basic(target,{notes:'甲'})),edit(id,basic(target,{notes:'乙'}))]);
    assert.deepEqual(replies.map(r=>r.status).sort(),[200,409]);
    assert.equal(replies.find(r=>r.status===409).body.code,'REVISION_CONFLICT');
    const actualGet=repo.getStreamer;
    let release,announce;
    const held=new Promise(resolve=>{release=resolve;}),read=new Promise(resolve=>{announce=resolve;});
    repo.getStreamer=async value=>{
      const row=await actualGet(value);
      if(String(value)===String(id)){announce();await held;}
      return row;
    };
    const pending=edit(id,{expectedRevision:2,name:target.streamer.name,notes:'不能覆盖',cooperationStatus:'trialing'}).then(r=>r);
    try {
      await read;
      await send(id,command('change_stage',2,{cooperationId:target.cooperationPeriods[0].id,
        stage:'part_time',effectiveDate:'2026-09-11'})).expect(200);
    } finally {release();repo.getStreamer=actualGet;}
    const stale=await pending;assert.equal(stale.status,409);assert.equal(stale.body.code,'REVISION_CONFLICT');
    const saved=await repo.getStreamer(id);assert.equal(saved.revision,'3');assert.equal(saved.cooperation_status,'part_time');
    assert.notEqual(saved.notes,'不能覆盖');
  });
  await scenario('T3b6b1 last-step product SQL failure rolls back rename, alias, notes, assignments and revision',async()=>{
    const target=await create('GateBasic回滚'),id=target.streamer.id;
    await pool.query(`CREATE FUNCTION gate_reject_basic_product() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.streamer_id=${Number(id)} THEN RAISE EXCEPTION 'gate basic product failure'; END IF; RETURN NEW; END $$`);
    await pool.query('CREATE TRIGGER gate_reject_basic_product BEFORE INSERT ON schedule_streamer_products FOR EACH ROW EXECUTE FUNCTION gate_reject_basic_product()');
    const before=await snapshot(),aliases=(await pool.query('SELECT * FROM schedule_streamer_aliases ORDER BY id')).rows,count=events.length;
    const body=basic(target,{name:'GateBasic回滚新名',notes:'回滚备注',productIds:[902]});
    try {
      await edit(id,body).expect(500);assert.deepEqual(await snapshot(),before);
      assert.deepEqual((await pool.query('SELECT * FROM schedule_streamer_aliases ORDER BY id')).rows,aliases);
      assert.equal(events.length,count);
    } finally {
      await pool.query('DROP TRIGGER gate_reject_basic_product ON schedule_streamer_products');
      await pool.query('DROP FUNCTION gate_reject_basic_product()');
    }
    await edit(id,body).expect(200);
  });
  await scenario('T3b6b1 basic HTTP retains authentication, CSRF and name/alias collision protection',async()=>{
    const target=await create('GateBasic身份保护'),other=await create('GateBasic占用姓名'),before=await snapshot(),count=events.length;
    await request(app).put(`/api/schedules/streamers/${target.streamer.id}`).send(basic(target)).expect(401);
    await edit(target.streamer.id,basic(target)).unset('X-CSRF-Token').expect(403);
    await edit(target.streamer.id,basic(target,{name:other.streamer.name})).expect(400);
    const alias=await edit(target.streamer.id,basic(target,{name:'GateBasic原姓名'})).expect(409);
    assert.equal(alias.body.code,'STREAMER_NAME_CONFLICT');assert.deepEqual(await snapshot(),before);assert.equal(events.length,count);
  });
const legacyPath=(id,action)=>`/api/schedules/streamers/${id}/${action}`;
  const authenticated=call=>call.set('Cookie',`wb_employee_session=${token}`).set('Origin',origin).set('X-CSRF-Token',csrfToken(token));
  const createHttp=body=>authenticated(request(app).post('/api/schedules/streamers')).send(body);
  const legacyPost=(id,action,body)=>authenticated(request(app).post(legacyPath(id,action))).send(body);
  const previewHttp=(id,input)=>authenticated(request(app).get(legacyPath(id,'archive-preview'))).query(input);
  const createBody=name=>({name,stage:'trialing',startDate:'2026-09-01',productIds:[901],notes:'明确新建',requestId:randomUUID()});
  const endBody=(target,extra={})=>({expectedRevision:Number(target.streamer.revision),requestId:randomUUID(),
    reason:'Gate旧入口明确结束',cooperationId:target.cooperationPeriods[0].id,endDate:'2026-09-20',endType:'cooperation_ended',...extra});
  await scenario('T3b6b2 legacy create reaches real atomic command with trusted actor; concurrent replay creates exactly one profile and event',async()=>{
    const body=createBody('GateLegacy新建'),count=events.length;
    const replies=await Promise.all([createHttp(body),createHttp(body)]);
    assert.ok(replies.every(r=>r.status===201));
    const data=replies.find(r=>!r.body.data.operation.replayed).body.data;
    assert.equal(replies.filter(r=>r.body.data.operation.replayed).length,1);
    assert.equal(data.streamer.name,body.name);assert.equal(data.streamer.revision,1);
    assert.deepEqual(data.streamer.productIds,[901]);assert.deepEqual(data.streamer.roomIds,[]);
    assert.equal(data.cooperationPeriods.length,1);assert.equal(data.stagePeriods[0].stage,'trialing');
    assert.equal(events.length,count+1);assert.equal(Number(events.at(-1).resourceId),data.streamer.id);
    const audit=(await pool.query('SELECT actor,action FROM schedule_streamer_lifecycle_operations WHERE operation_id=$1',[body.requestId])).rows[0];
    assert.deepEqual(audit,{action:'create',actor:{type:'employee',id:'1001',name:'Gate人事'}});
    await edit(data.streamer.id,{name:body.name,expectedRevision:1,notes:'稍后修改'}).expect(200);
    const before=await snapshot(),eventCount=events.length;
    const replay=(await createHttp(body).expect(201)).body.data;
    assert.deepEqual(replay,{...data,operation:{...data.operation,replayed:true}});
    assert.equal((await createHttp({...body,notes:'改变请求内容'}).expect(409)).body.code,'STREAMER_REQUEST_CONFLICT');
    assert.equal((await createHttp({...body,requestId:randomUUID()}).expect(409)).body.code,'STREAMER_NAME_CONFLICT');
    assert.deepEqual(await snapshot(),before);assert.equal(events.length,eventCount);
  });
  await scenario('T3b6b2 archive preview is read-only; legacy archive, undo and resume preserve facts and distinct cooperation periods',async()=>{
    const target=(await createHttp(createBody('GateLegacy归档恢复')).expect(201)).body.data,id=target.streamer.id;
    await pool.query(`INSERT INTO schedule_entries(schedule_date,room_id,room_name,room_name_snapshot,
      start_minute,end_minute,streamer_id,host_names,host_name_snapshot)
      VALUES ('2099-02-02',1,'Gate房间1','Gate房间1',60,120,$1,'["GateLegacy归档恢复"]','GateLegacy归档恢复')`,[id]);
    const input=endBody(target),before=await snapshot(),count=events.length;
    const preview=(await previewHttp(id,{cooperationId:input.cooperationId,endDate:input.endDate}).expect(200)).body.data;
    assert.equal(preview.revision,1);assert.deepEqual(preview.conflicts,[]);assert.equal(preview.affectedEntries.length,1);
    assert.equal(preview.affectedEntries[0].scheduleDate,'2099-02-02');
    assert.deepEqual(await snapshot(),before);assert.equal(events.length,count);
    let data=(await legacyPost(id,'archive',input).expect(200)).body.data;
    assert.equal(data.streamer.isActive,false);assert.equal(data.cooperationPeriods[0].endDate,input.endDate);
    assert.equal(data.stagePeriods[0].state,'closed');assert.deepEqual(data.affectedEntries,preview.affectedEntries);
    const firstEnd=data;
    data=(await legacyPost(id,'restore',command('undo_archive',data.streamer.revision,
      {targetOperationId:data.operation.operationId})).expect(200)).body.data;
    assert.equal(data.streamer.isActive,true);assert.equal(data.cooperationPeriods.length,1);
    assert.equal(data.cooperationPeriods[0].endDate,null);
    data=(await legacyPost(id,'archive',endBody(data)).expect(200)).body.data;
    data=(await legacyPost(id,'restore',command('resume_cooperation',data.streamer.revision,
      {stage:'part_time',startDate:'2026-10-01',productIds:[901,902]})).expect(200)).body.data;
    assert.equal(data.streamer.isActive,true);assert.equal(data.cooperationPeriods.length,2);
    assert.equal(data.cooperationPeriods[0].endDate,'2026-09-20');assert.equal(data.streamer.startedOn,'2026-10-01');
    const latest=await snapshot(),eventCount=events.length;
    const replay=(await legacyPost(id,'archive',input).expect(200)).body.data;
    assert.deepEqual(replay,{...firstEnd,operation:{...firstEnd.operation,replayed:true}});
    assert.deepEqual(await snapshot(),latest);assert.equal(events.length,eventCount);
    assert.deepEqual(latest[2],before[2]);assert.deepEqual(latest[3],before[3]);
    const audit=(await pool.query('SELECT actor FROM schedule_streamer_lifecycle_operations WHERE streamer_id=$1',[id])).rows;
    assert.ok(audit.every(row=>row.actor.id==='1001'));
  });
  await scenario('T3b6b2 legacy archive rechecks actual live facts inserted after preview and never uses schedules as workload',async()=>{
    const target=(await createHttp(createBody('GateLegacy新事实')).expect(201)).body.data,input=endBody(target),id=target.streamer.id;
    const query={cooperationId:input.cooperationId,endDate:input.endDate};
    assert.deepEqual((await previewHttp(id,query).expect(200)).body.data.conflicts,[]);
    const sheet=(await pool.query(`INSERT INTO live_data_sheets(business_date,room_id,room_name,room_name_snapshot,
      host_name,account_name,start_minute,end_minute,occurrence_state,has_actual_input,actual_streamer_id,status,schedule_context)
      VALUES ('2026-09-21',1,'Gate房间1','Gate房间1',$1,'Gate账号',60,120,'waiting',TRUE,$2,'pending','{}') RETURNING id`,
    [target.streamer.name,id])).rows[0];
    const before=await snapshot(),count=events.length;
    const rejected=await legacyPost(id,'archive',input).expect(409);
    assert.equal(rejected.body.code,'STREAMER_END_DATE_CONFLICT');
    assert.deepEqual(rejected.body.details.conflicts.map(row=>row.liveSheetId),[Number(sheet.id)]);
    const preview=(await previewHttp(id,query).expect(200)).body.data;
    assert.deepEqual(preview.conflicts,rejected.body.details.conflicts);
    assert.deepEqual(await snapshot(),before);assert.equal(events.length,count);
  });
  await scenario('T3b6b2 incomplete legacy payloads and body identity cannot bypass lifecycle contracts or create defaults',async()=>{
    const target=await create('GateLegacy无旁路'),id=target.streamer.id,before=await snapshot(),count=events.length;
    for(const body of [{name:'缺少明确日期阶段',roomIds:[1]},{...createBody('不准伪造'),actor:{id:'forged'}}]) {
      assert.equal((await createHttp(body).expect(400)).body.code,'STREAMER_INPUT_INVALID');
    }
    for(const action of ['archive','restore']) {
      await legacyPost(id,action,{expectedRevision:1}).expect(400);
      await legacyPost(id,action,command('change_stage',1,{cooperationId:target.cooperationPeriods[0].id,
        stage:'part_time',effectiveDate:'2026-09-10'})).expect(400);
      await legacyPost(id,action,{...endBody(target),actor:{id:'forged'}}).expect(400);
    }
    await previewHttp(id,{}).expect(400);
    assert.deepEqual(await snapshot(),before);assert.equal(events.length,count);
  });
  await scenario('T3b6b2 legacy unknown history fails closed without importing periods or altering old profile and schedules',async()=>{
    const legacy=(await pool.query(`INSERT INTO schedule_streamers(name,room_ids,cooperation_status,is_active)
      VALUES ('GateLegacy历史未核对',ARRAY[1]::smallint[],'trialing',TRUE) RETURNING id`)).rows[0];
    const input={cooperationId:99999999,endDate:'2026-09-20'},before=await snapshot(),count=events.length;
    assert.equal((await previewHttp(legacy.id,input).expect(409)).body.code,'STREAMER_HISTORY_INCOMPLETE');
    assert.equal((await legacyPost(legacy.id,'archive',{...input,expectedRevision:1,requestId:randomUUID(),
      reason:'不能猜测旧历史',endType:'cooperation_ended'}).expect(409)).body.code,'STREAMER_HISTORY_INCOMPLETE');
    assert.equal((await legacyPost(legacy.id,'restore',command('resume_cooperation',1,
      {stage:'part_time',startDate:'2026-10-01',productIds:[901]})).expect(409)).body.code,'STREAMER_HISTORY_INCOMPLETE');
    assert.deepEqual(await snapshot(),before);assert.equal(events.length,count);
  });
  await scenario('T3b6b2 legacy HTTP routes all enforce employee authentication and CSRF before writes',async()=>{
    const target=await create('GateLegacy身份'),id=target.streamer.id;
    const cases=[['/api/schedules/streamers',createBody('未认证')],
      [legacyPath(id,'archive'),endBody(target)],
      [legacyPath(id,'restore'),command('resume_cooperation',1,{stage:'part_time',startDate:'2026-10-01',productIds:[901]})]];
    const before=await snapshot(),count=events.length;
    for(const [url,body] of cases) {
      await request(app).post(url).send(body).expect(401);
      await authenticated(request(app).post(url)).unset('X-CSRF-Token').send(body).expect(403);
      deny=true;try {await authenticated(request(app).post(url)).send(body).expect(403);} finally {deny=false;}
    }
    await request(app).get(legacyPath(id,'archive-preview')).query({cooperationId:target.cooperationPeriods[0].id,endDate:'2026-09-20'}).expect(401);
    assert.deepEqual(await snapshot(),before);assert.equal(events.length,count);
  });
  await scenario('T3b6b2 legacy create and archive recover post-commit response loss by original UUID without duplicate rows or events',async()=>{
    const body=createBody('GateLegacy回执丢失');
    failEvent=true;try {await createHttp(body).expect(409);} finally {failEvent=false;}
    let before=await snapshot(),count=events.length;
    const target=(await createHttp(body).expect(201)).body.data;
    assert.equal(target.operation.replayed,true);assert.deepEqual(await snapshot(),before);assert.equal(events.length,count);
    const input=endBody(target);
    failEvent=true;try {await legacyPost(target.streamer.id,'archive',input).expect(409);} finally {failEvent=false;}
    before=await snapshot();count=events.length;
    const archived=(await legacyPost(target.streamer.id,'archive',input).expect(200)).body.data;
    assert.equal(archived.operation.replayed,true);assert.equal(archived.streamer.isActive,false);
    assert.deepEqual(await snapshot(),before);assert.equal(events.length,count);
  });
  await scenario('T3b6b2 legacy create and archive SQL audit failure rolls back every row and retries original requests',async()=>{
    const target=await create('GateLegacy事务'),body=createBody('GateLegacy创建回滚'),input=endBody(target);
    await pool.query(`CREATE FUNCTION gate_reject_legacy_audit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.operation_id IN ('${body.requestId}'::uuid,'${input.requestId}'::uuid)
      THEN RAISE EXCEPTION 'gate legacy audit failure'; END IF; RETURN NEW; END $$`);
    await pool.query('CREATE TRIGGER gate_reject_legacy_audit BEFORE INSERT ON schedule_streamer_lifecycle_operations FOR EACH ROW EXECUTE FUNCTION gate_reject_legacy_audit()');
    const before=await snapshot(),aliases=(await pool.query('SELECT * FROM schedule_streamer_aliases ORDER BY id')).rows,count=events.length;
    try {
      for(const call of [()=>createHttp(body),()=>legacyPost(target.streamer.id,'archive',input)]) {
        assert.equal((await call().expect(500)).body.code,'P0001');
        assert.deepEqual(await snapshot(),before);
        assert.deepEqual((await pool.query('SELECT * FROM schedule_streamer_aliases ORDER BY id')).rows,aliases);
        assert.equal(events.length,count);
      }
    } finally {
      await pool.query('DROP TRIGGER gate_reject_legacy_audit ON schedule_streamer_lifecycle_operations');
      await pool.query('DROP FUNCTION gate_reject_legacy_audit()');
    }
    assert.equal((await createHttp(body).expect(201)).body.data.operation.replayed,false);
    assert.equal((await legacyPost(target.streamer.id,'archive',input).expect(200)).body.data.operation.replayed,false);
  });
}
module.exports={verifyStreamerLifecycleApi};
