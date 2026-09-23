const test=require('node:test');
const assert=require('node:assert/strict');
const request=require('supertest');
const {createApp}=require('../src/app');
const {createSchedulesRouter}=require('../src/routes/schedules');
const {createScheduleService}=require('../src/services/schedule-service');
const {createEmployeeAccess}=require('../src/middleware/employee-access');
const {createEmployeeAuthRouter}=require('../src/routes/employee-auth');
const {csrfToken}=require('../src/auth/employee-http');
const {AuthError}=require('../src/domain/employee-auth');
const origin='https://workbench.example',token='s'.repeat(43),path='/api/schedules/streamers/7/lifecycle';
const command={action:'change_stage',cooperationId:10,stage:'part_time',effectiveDate:'2026-09-23',
  expectedRevision:1,requestId:'fc7a7e5d-a0b1-4f09-bf5c-2a98565f9543',reason:'转兼职'};
const result=()=>({operation:{operationId:command.requestId,resultRevision:2,replayed:false},
  streamer:{id:'7',name:'主播',is_active:true,cooperation_status:'part_time',started_on:'2026-09-01',
    trial_started_on:'2026-09-01',revision:'2',products:[{id:'901',name:'水泵'}]},
  cooperationPeriods:[{id:10}],stagePeriods:[{id:20}],historyIssues:[],
  affectedEntries:[{id:'9',schedule_date:'2026-10-01',room_id:'1'}]});
function setup({readSession,run,replayed=false,authenticated=true,collaboration,repositoryMethods={}}={}) {
  const calls=[];
  const repository={...repositoryMethods,async transitionStreamerLifecycle(...args){calls.push(args);if(run)return run(...args);
    const data=result();data.operation.replayed=replayed;return data;}};
  const service=createScheduleService({repository,now:()=>new Date('2026-09-23T00:00:00Z')});
  const unused=async()=>{throw new Error('external authorization is not part of this fixture');};
  const authService={startAuthorization:unused,finishAuthorization:unused,logout:unused,
    readSession:readSession|| (async()=>({user:{id:'1001',name:'核对员工',openId:'must-not-copy'},
    expiresAt:Date.now()+600000,validUntil:Date.now()+240000}))};
  const config=authenticated?{employeeAuthRouter:createEmployeeAuthRouter({service:authService,publicBaseUrl:origin}),
    employeeAccess:createEmployeeAccess({service:authService,publicBaseUrl:origin})}:{};
  const events=[];
  const app=createApp({...config,scheduleRouter:createSchedulesRouter({service,
    collaboration:collaboration||{async recordChange(event){events.push(event);}}})});
  const post=(body=command)=>request(app).post(path).set('Cookie',`wb_employee_session=${token}`)
    .set('Origin',origin).set('X-CSRF-Token',csrfToken(token)).send(body);
  return {app,post,calls,events,service};
}
test('lifecycle HTTP adapts verified employee out of body and serializes existing profile/entries',async()=>{
  const f=setup(),response=await f.post().set('X-Employee-Id','forged').expect(200);
  assert.equal(f.calls.length,1);assert.equal(f.calls[0][0],'7');assert.deepEqual(f.calls[0][1],command);
  assert.deepEqual(f.calls[0][2],{futureFrom:new Date('2026-09-23T00:00:00Z'),actor:{id:'1001',name:'核对员工'}});
  assert.equal(response.body.data.streamer.isActive,true);assert.equal(response.body.data.streamer.cooperationStatus,'part_time');
  assert.deepEqual(response.body.data.streamer.productIds,[901]);
  assert.deepEqual(response.body.data.affectedEntries,[{id:9,scheduleDate:'2026-10-01',roomId:1}]);
  assert.equal(response.body.data.streamer.is_active,undefined);assert.equal(f.events.length,1);
  assert.equal(f.events[0].resourceId,'7');assert.equal(f.events[0].operation,'lifecycle');
  assert.doesNotMatch(JSON.stringify(response.body),/must-not-copy|validUntil|wb_employee_session/);
});
test('replayed receipt produces no fresh collaboration event',async()=>{
  const f=setup({replayed:true});const response=await f.post().expect(200);
  assert.equal(response.body.data.operation.replayed,true);assert.equal(f.events.length,0);
});
test('missing cookie and forged body/header identity do not reach lifecycle service',async()=>{
  const f=setup();await request(f.app).post(path).set('X-Employee-Id','1001').send({...command,actor:{id:'1001'}}).expect(401);
  assert.equal(f.calls.length,0);assert.equal(f.events.length,0);
});
test('missing CSRF and foreign origin are rejected before repository writes',async()=>{
  const f=setup();
  await request(f.app).post(path).set('Cookie',`wb_employee_session=${token}`).set('Origin',origin).send(command).expect(403);
  await f.post().set('Origin','https://other.example').expect(403);
  assert.equal(f.calls.length,0);assert.equal(f.events.length,0);
});
for(const [name,readSession,status] of [
  ['inactive employee',async()=>{throw new AuthError('EMPLOYEE_INACTIVE',403);},403],
  ['expired membership',async()=>({user:{id:'1001',name:'员工'},expiresAt:Date.now()+600000,validUntil:Date.now()-1}),401],
])test(`lifecycle rejects ${name}`,async()=>{const f=setup({readSession});await f.post().expect(status);assert.equal(f.calls.length,0);});
test('new lifecycle service fails closed even when mounted without employee middleware',async()=>{
  const f=setup({authenticated:false});const response=await f.post({...command,employee:{id:'1001',name:'伪造'}}).expect(401);
  assert.equal(response.body.code,'EMPLOYEE_SESSION_INVALID');assert.equal(f.calls.length,0);
});
test('repository business errors preserve HTTP code/details and emit no event',async()=>{
  const f=setup({run:async()=>{throw Object.assign(new Error('结束日期冲突'),{
    status:409,expose:true,code:'STREAMER_END_DATE_CONFLICT',details:{conflicts:[{liveSheetId:99}]}});}});
  const response=await f.post().expect(409);assert.equal(response.body.code,'STREAMER_END_DATE_CONFLICT');
  assert.deepEqual(response.body.details,{conflicts:[{liveSheetId:99}]});assert.equal(f.events.length,0);
});
test('service passes a detached minimal actor, not auth credentials or request identity',async()=>{
  const f=setup();await f.service.transitionStreamerLifecycle(7,command,{employee:{id:'9007199254740993',name:'员工',
    token:'never-store',openId:'never-store',tenantKey:'never-store'}});
  assert.deepEqual(f.calls[0][2].actor,{id:'9007199254740993',name:'员工'});
  for(const employee of [null,{}, {id:7,name:'员工'},{id:'0',name:'员工'},{id:'7',name:null}]) {
    await assert.rejects(f.service.transitionStreamerLifecycle(7,command,{employee}),{code:'EMPLOYEE_SESSION_INVALID'});
  }
  assert.equal(f.calls.length,1);
});
const legacyEndpoints=[
  ['createStreamer','/api/schedules/streamers',{name:'主播',stage:'part_time',startDate:'2026-09-01',productIds:[901],requestId:command.requestId},201],
  ['archiveStreamer','/api/schedules/streamers/7/archive',{expectedRevision:1,requestId:command.requestId,reason:'结束合作',
    cooperationId:10,endDate:'2026-09-23',endType:'cooperation_ended'},200],
  ['restoreStreamer','/api/schedules/streamers/7/restore',{expectedRevision:1,requestId:command.requestId,reason:'撤销误归档',
    action:'undo_archive',targetOperationId:command.requestId},200]
];
for(const [method,url,body,status] of legacyEndpoints) {
  for(const replayed of [false,true])test(`legacy ${method} forwards verified employee and ${replayed?'replays without notification':'serializes command receipt'}`,async()=>{
    const calls=[];
    const f=setup({repositoryMethods:{async [method](...args){calls.push(args);const data=result();data.operation.replayed=replayed;return data;}}});
    const response=await request(f.app).post(url).set('Cookie',`wb_employee_session=${token}`)
      .set('Origin',origin).set('X-CSRF-Token',csrfToken(token)).send(body).expect(status);
    const args=calls[0],options=args.at(-1);assert.deepEqual(args[method==='createStreamer'?0:1],body);
    assert.deepEqual(options.actor,{id:'1001',name:'核对员工'});
    assert.equal(response.body.data.streamer.id,7);assert.equal(response.body.data.operation.replayed,replayed);
    assert.equal(f.events.length,replayed?0:1);if(!replayed)assert.equal(String(f.events[0].resourceId),'7');
  });
  test(`legacy ${method} cannot bypass missing employee context`,async()=>{
    let writes=0;const f=setup({authenticated:false,repositoryMethods:{async [method](){writes++;return result();}}});
    const response=await request(f.app).post(url).send({...body,employee:{id:'1001',name:'forged'}}).expect(401);
    assert.equal(response.body.code,'EMPLOYEE_SESSION_INVALID');assert.equal(writes,0);
  });
}
test('archive preview passes explicit target/date to repository and preserves readonly evidence',async()=>{
  const calls=[],preview={cooperationId:10,endDate:'2026-09-23',revision:2,conflicts:[{liveSheetId:5}],historyIssues:[],
    affectedEntries:[{id:'9',schedule_date:'2026-10-01',room_id:'1'}]};
  const f=setup({repositoryMethods:{async previewArchiveStreamer(...args){calls.push(args);return preview;}}});
  const response=await request(f.app).get('/api/schedules/streamers/7/archive-preview?cooperationId=10&endDate=2026-09-23')
    .set('Cookie',`wb_employee_session=${token}`).expect(200);
  assert.deepEqual(calls.map(([id,input,options])=>[id,{...input},options]),[['7',{cooperationId:'10',endDate:'2026-09-23'},{futureFrom:new Date('2026-09-23T00:00:00Z')}]]);
  assert.deepEqual(response.body.data.conflicts,preview.conflicts);assert.equal(response.body.data.revision,2);assert.equal(f.events.length,0);
});
test('legacy repository writes reject incomplete old payloads before opening transactions',async()=>{
  const {createScheduleStreamerRepository}=require('../src/db/repositories/schedule-streamer-repository');
  const repo=createScheduleStreamerRepository({async connect(){throw new Error('must not start old SQL');}});
  for(const run of [()=>repo.createStreamer({name:'旧页面'}),
    ()=>repo.archiveStreamer(7,1),()=>repo.restoreStreamer(7,1),
    ()=>repo.restoreStreamer(7,{action:'change_stage'}),()=>repo.archiveStreamer(7,{action:'resume_cooperation'})]) {
    await assert.rejects(run(),error=>error.status===400 && /^STREAMER_(INPUT_INVALID|LIFECYCLE_ACTION_REQUIRED)$/.test(error.code));
  }
});
