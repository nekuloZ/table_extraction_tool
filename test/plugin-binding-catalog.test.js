const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const {createApp} = require('../src/app');
const {createBrowserSessionContainersRouter} = require('../src/routes/browser-session-containers');
const {createBrowserSessionContainerService} = require('../src/services/browser-session-container-service');
const {hashBrowserSessionCredential} = require('../src/domain/browser-session-device');
const Connection = require('../extensions/qianchuan-material-capture/live-dashboard-connection-controller');
const {createCatalogPlugin} = require('../scripts/verify-plugin-binding-catalog');

function fixture() {
  let queries = 0;
  const device = {id:'catalog-device',status:'authorized',credential_hash:hashBrowserSessionCredential('fixture-proof')};
  const repository = {
    getDevice: async id => id === device.id ? device : null, touchDevice: async () => {},
    listBindingCatalog: async () => { queries++; return [
      {account_id:7,display_name:'水泵',room_id:1,room_name:'一组',private_field:'must-not-return'},
      {account_id:7,display_name:'水泵',room_id:2,room_name:'二组'},
      {account_id:8,display_name:'独立账号',room_id:null,room_name:null},
    ]; },
  };
  const service = createBrowserSessionContainerService({repository});
  return {device,repository,service,queries:()=>queries,
    app:createApp({browserSessionContainerRouter:createBrowserSessionContainersRouter({service})})};
}
const proof={deviceId:'catalog-device',deviceCredential:'fixture-proof'};
test('binding catalog authenticates before reading and returns only binding DTO', async () => {
  const f=fixture();
  for(const body of [{},{...proof,deviceId:'unknown'},{...proof,deviceCredential:'wrong'}]) {
    const res=await request(f.app).post('/api/browser-sessions/binding-catalog').send(body);
    assert.ok([400,401,409].includes(res.status));
  }
  assert.equal(f.queries(),0);
  const res=await request(f.app).post('/api/browser-sessions/binding-catalog').send(proof);
  assert.equal(res.status,200); assert.equal(res.headers['cache-control'],'no-store');
  assert.deepEqual(res.body.data.accounts,[
    {id:7,displayName:'水泵',status:'confirmed',roomIds:[1,2],roomNames:['一组','二组']},
    {id:8,displayName:'独立账号',status:'confirmed',roomIds:[],roomNames:[]},
  ]);
  assert.equal(res.body.data.rooms.length,2);
  assert.ok(!JSON.stringify(res.body).includes('must-not-return'));
  assert.ok(!JSON.stringify(res.body).includes('fixture-proof'));
  f.device.status='revoked';
  await request(f.app).post('/api/browser-sessions/binding-catalog').send(proof).expect(409);
  assert.equal(f.queries(),1);
});
test('revocation between service validation and catalog SQL is an error, not an empty directory', async()=>{
  const f=fixture(); f.repository.listBindingCatalog=async()=>null;
  await request(f.app).post('/api/browser-sessions/binding-catalog').send(proof).expect(409);
});
test('legacy plugin delete entry refuses without listing or deleting any connection', async()=>{
  let calls=0;
  const client=Connection.create({requestJson:async()=>{calls++;return [];},resolveBrowserSessionWorkstation:async()=>proof});
  await assert.rejects(client.deleteLiveDashboardConnection({sourceId:'connection:7'}),/登录.*工作台/);
  assert.equal(calls,0);
});

test('actual background rejects malformed catalog without anonymous fallback', async()=>{
  const plugin=createCatalogPlugin(async()=>({status:200,body:{data:{rooms:[]}}}));
  const result=await plugin.dispatch({type:'EXECUTOR_STATUS'});
  assert.equal(result.ok,false);
  assert.match(result.error,/目录返回异常/);
  assert.ok(plugin.calls.length>0);
  assert.ok(plugin.calls.every(call=>call.path==='/api/browser-sessions/binding-catalog'));
});

test('actual background preserves transport error instead of empty accounts', async()=>{
  const plugin=createCatalogPlugin(async()=>{throw new Error('fixture transport unavailable');});
  const result=await plugin.dispatch({type:'EXECUTOR_STATUS'});
  assert.equal(result.ok,false);
  assert.match(result.error,/fixture transport unavailable/);
  assert.equal(result.liveAccounts,undefined);
  assert.ok(plugin.calls.every(call=>call.path==='/api/browser-sessions/binding-catalog'));
});
