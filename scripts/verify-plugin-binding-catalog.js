const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const request = require('supertest');
const {Pool} = require('pg');
const {assertGateConnectionString} = require('./postgres-gate-harness');
const {migrate} = require('../src/db/migrate');
const {createApp} = require('../src/app');
const {createBrowserSessionContainerRepository} = require('../src/db/repositories/browser-session-container-repository');
const {createBrowserSessionContainerService} = require('../src/services/browser-session-container-service');
const {createBrowserSessionContainersRouter} = require('../src/routes/browser-session-containers');
const {hashBrowserSessionCredential} = require('../src/domain/browser-session-device');

// Actual MV3 modules and dispatcher; only Chrome/native/network boundaries are fixtures.
function createCatalogPlugin(send, device = {id:'catalog-device',label:'fixture',credential:'catalog-proof'}) {
  const calls=[], local={}, listeners={};
  const noOp=async()=>{}, addListener=()=>{};
  const chrome={
    alarms:{clear:noOp,create:noOp,get:(_name,callback)=>callback?.(null),onAlarm:{addListener}},
    runtime:{getManifest:()=>({version:'fixture'}),onInstalled:{addListener},onStartup:{addListener},
      onMessage:{addListener:listener=>{listeners.message=listener;}},
      sendNativeMessage:(_host,message,callback)=>{
        assert.equal(message.action,'getWorkstationIdentity');
        callback({id:message.id,ok:true,data:device});
      }},
    storage:{local:{get:async()=>structuredClone(local),set:async data=>Object.assign(local,structuredClone(data)),remove:noOp},
      sync:{get:async()=>({baseUrl:'http://fixture.invalid'}),set:noOp}},
    tabs:{query:async()=>[],onUpdated:{addListener}},
  };
  const sandbox={URL,URLSearchParams,Blob,FormData,atob,AbortController,chrome,
    setTimeout,clearTimeout,crypto:globalThis.crypto,console,
    fetch:async(url,options={})=>{
      const pathname=new URL(url).pathname;
      calls.push({path:pathname,method:options.method||'GET'});
      const result=await send(pathname,options);
      return {ok:result.status<400,status:result.status,json:async()=>result.body};
    }};
  const context=vm.createContext(sandbox);
  const extension=path.resolve(__dirname,'../extensions/qianchuan-material-capture');
  sandbox.importScripts=(...files)=>files.forEach(file=>vm.runInContext(fs.readFileSync(path.join(extension,file),'utf8'),context,{filename:file}));
  vm.runInContext(fs.readFileSync(path.join(extension,'background.js'),'utf8'),context,{filename:'background.js'});
  return {calls,dispatch:message=>new Promise(resolve=>listeners.message(message,{},resolve))};
}

async function main() {
  const pool=new Pool({connectionString:assertGateConnectionString(process.env.POSTGRES_GATE_URL)});
  let groups=0; const ok=label=>{groups++;console.log('PASS '+label);};
  try {
    await migrate(pool);
    const repository=createBrowserSessionContainerRepository(pool);
    const service=createBrowserSessionContainerService({repository});
    const app=createApp({browserSessionContainerRouter:createBrowserSessionContainersRouter({service})});
    const proof={deviceId:'catalog-device',deviceCredential:'catalog-proof'};
    await pool.query("INSERT INTO browser_session_devices(id,label,credential_hash,status) VALUES($1,'fixture',$2,'authorized')",
      [proof.deviceId,hashBrowserSessionCredential(proof.deviceCredential)]);
    await pool.query("INSERT INTO schedule_rooms(slot_index,name) VALUES(1,'fixture room') ON CONFLICT(slot_index) DO UPDATE SET name=EXCLUDED.name");
    const ids=[];
    for(const [name,status] of [['confirmed','confirmed'],['candidate','candidate'],['merged','confirmed']]) {
      ids.push(Number((await pool.query('INSERT INTO live_accounts(display_name,normalized_name,status) VALUES($1,$1,$2) RETURNING id',[name,status])).rows[0].id));
    }
    await pool.query('UPDATE live_accounts SET merged_into_account_id=$1 WHERE id=$2',[ids[0],ids[2]]);
    await pool.query('INSERT INTO schedule_room_accounts(room_id,account_id,sort_order) VALUES(1,$1,0)',[ids[0]]);
    const plugin=createCatalogPlugin(async(url,options)=>{
      assert.equal(url,'/api/browser-sessions/binding-catalog');
      assert.equal(options.method,'POST');
      const res=await request(app).post(url).send(JSON.parse(options.body));
      return {status:res.status,body:res.body};
    });
    const status=await plugin.dispatch({type:'EXECUTOR_STATUS'});
    assert.equal(status.ok,true,status.error);
    assert.deepEqual(JSON.parse(JSON.stringify(status.liveAccounts)),[
      {id:ids[0],displayName:'confirmed',status:'confirmed',roomIds:[1],roomNames:['fixture room']},
    ]);
    assert.equal(status.scheduleRooms[0].accounts[0].id,ids[0]);
    assert.equal(Number((await pool.query('SELECT COUNT(*) FROM browser_session_connections')).rows[0].count),0);
    assert.equal(Number((await pool.query('SELECT COUNT(*) FROM browser_session_connection_leases_v2')).rows[0].count),0);
    ok('actual background/Native identity -> POST -> authentication/SQL -> first-binding options without an owned connection');
    const dto=await request(app).post('/api/browser-sessions/binding-catalog').send(proof).expect(200);
    assert.equal(dto.headers['cache-control'],'no-store');
    assert.deepEqual(Object.keys(dto.body.data).sort(),['accounts','rooms']);
    assert.ok(!JSON.stringify(dto.body).includes('catalog-proof'));
    assert.ok(!JSON.stringify(dto.body).includes('credential'));
    assert.ok(!JSON.stringify(dto.body).includes('candidate'));
    assert.ok(!JSON.stringify(dto.body).includes('merged'));
    ok('only confirmed unmerged accounts and relationship DTO, no secrets or management data');
    for(const body of [{},{...proof,deviceId:'missing'},{...proof,deviceCredential:'bad'}]) {
      const res=await request(app).post('/api/browser-sessions/binding-catalog').send(body);
      assert.ok([400,401,409].includes(res.status));
    }
    for(const deviceStatus of ['pending','revoked']) {
      await pool.query('UPDATE browser_session_devices SET status=$2 WHERE id=$1',[proof.deviceId,deviceStatus]);
      const denied=await plugin.dispatch({type:'EXECUTOR_STATUS'});
      assert.equal(denied.ok,false); assert.ok(denied.error);
      assert.equal(await repository.listBindingCatalog({deviceId:proof.deviceId,credentialHash:hashBrowserSessionCredential(proof.deviceCredential)}),null);
    }
    assert.ok(plugin.calls.every(call=>call.path==='/api/browser-sessions/binding-catalog'&&call.method==='POST'));
    ok('missing/forged/pending/revoked devices rejected; actual plugin propagates failure, no anonymous fallback');
    await pool.query("UPDATE browser_session_devices SET status='authorized' WHERE id=$1",[proof.deviceId]);
    await pool.query("UPDATE live_accounts SET status='candidate' WHERE id=$1",[ids[0]]);
    const empty=await plugin.dispatch({type:'EXECUTOR_STATUS'});
    assert.equal(empty.ok,true,empty.error); assert.equal(empty.liveAccounts.length,0);
    assert.equal(empty.scheduleRooms.length,0);
    ok('authorized empty catalog distinct from authentication failure');
    const before=plugin.calls.length;
    const deleted=await plugin.dispatch({type:'BROWSER_SESSION_CONNECTION_DELETE',payload:{sourceId:'connection:1'}});
    assert.equal(deleted.ok,false); assert.match(deleted.error,/登录.*工作台/);
    assert.equal(plugin.calls.length,before);
    ok('actual legacy delete message refused before HTTP; no connection or historical data deleted');
    console.log(JSON.stringify({status:'passed',groups,database:'isolated',installedPlugin:false}));
  } finally {await pool.end();}
}
module.exports={createCatalogPlugin};
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
