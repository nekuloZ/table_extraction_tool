const test=require('node:test'), assert=require('node:assert/strict'), request=require('supertest'), express=require('express');
const {createApp}=require('../src/app');
const {createEmployeeAccess}=require('../src/middleware/employee-access');
const {createEmployeeAuthRouter}=require('../src/routes/employee-auth');
const {csrfToken}=require('../src/auth/employee-http');
const {isCollectorRequest}=require('../src/auth/collector-request');
const {createBrowserSessionContainersRouter}=require('../src/routes/browser-session-containers');
const {createBrowserSessionContainerService}=require('../src/services/browser-session-container-service');
const {hashBrowserSessionCredential}=require('../src/domain/browser-session-device');
const {createPluginInputAdmissionService}=require('../src/services/plugin-input-admission-service');
const sheetRouters={
  live:require('../src/routes/live-data-sheets').createLiveDataSheetsRouter,
  qianchuan:require('../src/routes/qianchuan-data-sheets').createQianchuanDataSheetsRouter,
};
const origin='https://workbench.example',token='s'.repeat(43),cookie='wb_employee_session='+token;
const machinePaths=[
  ...['register','heartbeat','terminal-containers/project','binding-catalog','upload-attempts','connections',
    'connections/owned','connections/reserve','connections/reservations/cancel','connections/lease',
    'connections/page','connections/unbind','connections/23/rebind'].map(p=>'/api/browser-sessions/'+p),
  ...['executors','executors/23/heartbeat','executors/23/claim','tasks/23/upload','tasks/23/fail'].map(p=>'/api/capture/'+p),
  ...['identity-lookups/claim','identity-lookups/23/complete','identity-lookups/23/fail','runs/claim',
    'runs/23/complete','runs/23/fail','runs/23/progress','terminal/sessions/heartbeat','terminal/sessions/project',
    'sessions/23/retire','sessions/23/validation','platform-category-catalog'].map(p=>'/api/competitors/collection/'+p),
  ...['recent','schedules','sheet','for-schedule','operation'].map(p=>'/api/plugin-sheet-access/'+p),
  ...['resolve','manual-candidates','manual-select','smoke'].map(p=>'/api/live-data-sheets/plugin-targets/'+p),
  '/api/capture-lab/runs','/api/qianchuan-materials/import',
  '/api/live-data-sheets/input-submissions','/api/qianchuan-data-sheets/input-submissions',
];
test('only exact POST paths are collector requests, never entire prefixes or device headers',()=>{
  for(const path of machinePaths) {
    assert.equal(isCollectorRequest({method:'POST',originalUrl:path}),true,path);
    assert.equal(isCollectorRequest({method:'POST',originalUrl:path+'?trace=1'}),true,path);
    for(const method of ['GET','HEAD','OPTIONS','DELETE','PUT','PATCH'])
      assert.equal(isCollectorRequest({method,originalUrl:path}),false,method+' '+path);
    for(const variant of [path+'/',path+'/extra',path+'-extra',path.toUpperCase(),
      path.replace('/api/','/api//'),path.replace('/api/','/api/%2f'),path.replace('/api/','/api/../api/'),
      path.replace('/api/','/api/%2e%2e/api/')])
      assert.equal(isCollectorRequest({method:'POST',originalUrl:variant}),false,variant);
  }
  for(const path of ['/api/browser-sessions/devices/23/authorize','/api/browser-sessions/account-target-rollout',
    '/api/capture/tasks/material','/api/competitors/collection/targets/23/manual-runs',
    '/api/competitors/collection/profile-confirmations','/api/competitors/collection/runs/23/retry-projection',
    '/api/live-data-sheets/23/confirm','/api/qianchuan-materials/tasks/private-token/upload','/api/schedules/rooms',
    '/api/live-data-sheets/input-submission-targets','/api/browser-sessions/connections/0/rebind',
    '/api/capture/tasks/-1/fail','/api/capture/executors/1%2f2/claim','/api/capture/tasks/not-an-id/upload'])
    assert.equal(isCollectorRequest({method:'POST',originalUrl:path,headers:{'x-collector-device-id':'fake'}}),false,path);
  assert.equal(isCollectorRequest({}),false);
});
function fixture({omitAdmission=false}={}) {
  let employeeReads=0,loggedOut=false;
  const now=1800000000000;
  const auth={
    async readSession(){employeeReads++;if(loggedOut)throw Error('employee provider unavailable');
      return {user:{id:'8',name:'员工'},expiresAt:now+604800000,validUntil:now+300000};},
    async startAuthorization(){},async finishAuthorization(){},async logout(){loggedOut=true;},
  };
  const device={id:'device-a',status:'authorized',credential_hash:hashBrowserSessionCredential('proof-a')};
  const writes=[],accepted=[];
  const sessions=createBrowserSessionContainerService({repository:{
    getDevice:async id=>id===device.id?device:null,
    getInstallation:async id=>id==='install-a'?{id,device_id:device.id}:null,
    touchDevice:async()=>{},touchInstallation:async id=>{writes.push(id);return {id};},
  }});
  const dataRouter=express.Router();
  dataRouter.get('/',(req,res)=>res.json({data:[{id:71}],employee:req.employee}));
  dataRouter.post('/edit',(req,res)=>{writes.push('employee-edit');res.json({data:true});});
  const options={
    employeeAccess:createEmployeeAccess({service:auth,publicBaseUrl:origin,now:()=>now}),
    employeeAuthRouter:createEmployeeAuthRouter({service:auth,publicBaseUrl:origin}),
    browserSessionContainerRouter:createBrowserSessionContainersRouter({service:sessions}),
    scheduleRouter:dataRouter,
  };
  for(const [type,factory] of Object.entries(sheetRouters))
    options[type==='live'?'liveDataSheetRouter':'qianchuanDataSheetRouter']=factory({
      config:{maxUploadBytes:10000,uploadRateLimit:100},
      ...(!omitAdmission?{inputAdmission:createPluginInputAdmissionService({browserSessionContainerService:sessions})}:{}),
      service:{submitPluginInput:async(input)=>{accepted.push({type,input});return {pending:true,status:202};}},
    });
  return {app:createApp(options),device,writes,accepted,employeeReads:()=>employeeReads,unavailable:()=>{loggedOut=true;}};
}
test('employee logout and provider outages cannot stop device heartbeats',async()=>{
  const f=fixture();
  const heartbeat=()=>request(f.app).post('/api/browser-sessions/heartbeat').set('Cookie','wb_employee_session=expired')
    .send({installationId:'install-a',deviceCredential:'proof-a'});
  await heartbeat().expect(200);
  await request(f.app).post('/api/auth/logout').set('Cookie',cookie).set('Origin',origin)
    .set('X-CSRF-Token',csrfToken(token)).expect(204);
  await heartbeat().expect(200);
  assert.equal(f.employeeReads(),0);assert.deepEqual(f.writes,['install-a','install-a']);
  await request(f.app).get('/api/schedules').set('Cookie',cookie).expect(503);
  await request(f.app).post('/api/browser-sessions/heartbeat').set('Cookie',cookie)
    .send({installationId:'install-a',deviceCredential:'wrong'}).expect(401);
  assert.equal(f.writes.length,2);
});
test('device credentials cannot replace employee login or CSRF for data and management',async()=>{
  const f=fixture(),proof={'x-collector-device-id':'device-a','x-collector-device-credential':'proof-a'};
  await request(f.app).get('/api/schedules').set(proof).expect(401);
  await request(f.app).post('/api/schedules/edit').set(proof).send({}).expect(401);
  await request(f.app).get('/api/schedules').set('Cookie',cookie).expect(200);
  await request(f.app).post('/api/schedules/edit').set('Cookie',cookie).send({}).expect(403);
  await request(f.app).post('/api/schedules/edit').set('Cookie',cookie).set('Origin',origin)
    .set('X-CSRF-Token',csrfToken(token)).send({}).expect(200);
  assert.deepEqual(f.writes,['employee-edit']);
});
for(const type of ['live','qianchuan']) test(type+' upload retains device admission without employee cookie',async()=>{
  const f=fixture();f.unavailable();
  const url='/api/'+type+'-data-sheets/input-submissions',body={sourceMetadata:{pluginVersion:'fixture'},rawPayload:{}};
  await request(f.app).post(url).send(body).expect(401);
  await request(f.app).post(url).set('Cookie',cookie).send(body).expect(401);
  const headers={'x-collector-device-id':'device-a','x-collector-device-credential':'proof-a'};
  await request(f.app).post(url).set(headers).set('Cookie','wb_employee_session=expired').send(body).expect(202);
  assert.equal(f.employeeReads(),0);assert.equal(f.accepted.length,1);
  f.device.status='revoked';
  await request(f.app).post(url).set(headers).send(body).expect(409);
  assert.equal(f.accepted.length,1);
  const missing=fixture({omitAdmission:true});
  await request(missing.app).post(url).set(headers).send(body).expect(503);
  assert.equal(missing.accepted.length,0);
});
test('actual HTTP method/path lookalikes stay behind employee guard',async()=>{
  const f=fixture();
  for(const path of ['/api/browser-sessions/heartbeat/extra','/api/browser-sessions/heartbeat/',
    '/api/browser-sessions/heart%62eat','/api/browser-sessions//heartbeat','/api/browser-sessions/heartbeat-extra',
    '/api/browser-sessions/connections/0/rebind','/api/browser-sessions/devices/device-a/authorize',
    '/api/competitors/collection/runs/23/retry-projection'])
    await request(f.app).post(path).send({}).expect(401);
  for(const method of ['get','head','options','delete'])await request(f.app)[method]('/api/browser-sessions/heartbeat').expect(401);
  assert.deepEqual(f.writes,[]);
});
