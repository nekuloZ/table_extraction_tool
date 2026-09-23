const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const request=require('supertest');
const {createApp}=require('../src/app');
const {createSchedulesRouter}=require('../src/routes/schedules');
const {createScheduleService}=require('../src/services/schedule-service');
const {createScheduleRepository}=require('../src/db/repositories/schedule-repository');
const {createEmployeeAccess}=require('../src/middleware/employee-access');
const {createEmployeeAuthRouter}=require('../src/routes/employee-auth');
const {verifyWorkloadBrowser}=require('./verify-streamer-workload-browser');

async function verifyStreamerWorkload(pool,scenario) {
  const repo=createScheduleRepository(pool),token='w'.repeat(43);
  const unused=async()=>{throw new Error('External authorization is outside this gate');};
  const authService={startAuthorization:unused,finishAuthorization:unused,logout:unused,
    async readSession(){return {user:{id:'1001',name:'Gate人事'},expiresAt:Date.now()+600000,validUntil:Date.now()+240000};}};
  let heldRead=null,failRead=false;
  const control={
    deferNext() {
      let started,release;
      const startedPromise=new Promise(resolve=>{started=resolve;});
      const released=new Promise(resolve=>{release=resolve;});
      heldRead={started,released};
      return {started:startedPromise,release};
    },
    failNext(){failRead=true;},
  };
  const service=createScheduleService({repository:{...repo,async readStreamerWorkloadSources(id) {
    if(failRead){failRead=false;throw Object.assign(new Error('Gate存储读取失败'),{status:503,expose:true});}
    const held=heldRead;heldRead=null;
    const result=await repo.readStreamerWorkloadSources(id);
    if(held){held.started();await held.released;}
    return result;
  }}});
  const app=createApp({scheduleRouter:createSchedulesRouter({service}),
    employeeAccess:createEmployeeAccess({publicBaseUrl:'https://workbench.example',service:authService}),
    employeeAuthRouter:createEmployeeAuthRouter({publicBaseUrl:'https://workbench.example',service:authService})});
  const created=await repo.createStreamerWithLifecycle({name:'Gate工作量',stage:'part_time',startDate:'2026-09-01',productIds:[901,902],requestId:randomUUID()});
  const id=Number(created.streamer.id), range={startDate:'2026-09-22',endDate:'2026-09-23'};
  const path='/api/schedules/streamers/'+id+'/workload';
  const get=query=>request(app).get(path).set('Cookie','wb_employee_session='+token).query({...range,...query});
  const insert=async(date,start,end,{actual=id,state='waiting',input=true}={})=>{
    const context={room_id:1,room_name:'Gate房间1',host_name:'Gate工作量',account_name:'Gate账号',operator_name:'',start_minute:start,end_minute:end,schedule_notes:''};
    return Number((await pool.query(`INSERT INTO live_data_sheets
      (business_date,room_id,room_name,room_name_snapshot,host_name,account_name,start_minute,end_minute,occurrence_state,has_actual_input,actual_streamer_id,status,schedule_context)
      VALUES ($1,1,'Gate房间1','Gate房间1','Gate工作量','Gate账号',$2,$3,$4,$5,$6,'pending',$7::jsonb) RETURNING id`,
      [date,start,end,state,input,actual,JSON.stringify(context)])).rows[0].id);
  };
  const ids=[];for(let i=0;i<53;i++)ids.push(await insert('2026-09-22',600+i*5,605+i*5));
  const outside=await insert('2026-09-21',1380,1450),conflict=await insert('2026-09-22',0,20);
  await insert('2026-09-23',0,120,{state:'recorded',input:false});
  await insert('2026-09-22',900,960,{input:false});
  await insert('2026-09-22',900,960,{actual:null});
  let initial;
  await scenario('T5 workload real HTTP/SQL: actual identity, cross-boundary overlap, complete aggregate before paging',async()=>{
    await request(app).get(path).query(range).expect(401);
    initial=(await get({pageSize:1}).expect(200)).body.data;
    assert.deepEqual(initial.summary,{broadcastDays:2,verifiedDurationMinutes:385,actualSheetCount:55,pendingSheetCount:1,partial:true});
    assert.equal(initial.items[0].liveSheetId,conflict);assert.deepEqual(initial.items[0].conflictSheetIds,[outside]);
    assert.equal(initial.items[0].conflictSources[0].businessDate,'2026-09-21');
    const second=(await get({page:2,pageSize:1,resultToken:initial.resultToken}).expect(200)).body.data;
    assert.deepEqual(second.summary,initial.summary);assert.equal(second.items[0].liveSheetId,ids[0]);
    const pending=(await get({pendingOnly:true}).expect(200)).body.data;
    assert.deepEqual(pending.summary,initial.summary);assert.equal(pending.filteredTotal,1);
    assert.equal(pending.items[0].reviewStatus,'pending');
  });
  await scenario('T5 actual source mutation invalidates token and failure remains an error',async()=>{
    await pool.query('UPDATE live_data_sheets SET account_name=$1 WHERE id=$2',['已更正账号',ids[0]]);
    const response=await get({page:2,pageSize:1,resultToken:initial.resultToken}).expect(409);
    assert.equal(response.body.code,'STREAMER_WORKLOAD_CHANGED');
    const fresh=(await get({}).expect(200)).body.data;
    assert.equal(fresh.items.find(row=>row.liveSheetId===ids[0]).actualAccountName,'已更正账号');
    await get({startDate:'2026-02-30'}).expect(400);
  });
  await scenario('T5 read-only repeatable snapshot, constant query count, no schedule/product/version joins',async()=>{
    const queries=[];
    const wrapped={async connect(){const client=await pool.connect();return {
      async query(sql,args){queries.push(sql);return client.query(sql,args);},release(){client.release();}
    };}};
    const checked=createScheduleRepository(wrapped);
    const rows=await checked.readStreamerWorkloadSources(id);
    assert.equal(rows.length,56);assert.equal(queries.length,5);
    assert.equal(queries[1],'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    assert.doesNotMatch(queries[3],/JOIN|SELECT \*|schedule_entries|snapshot_versions/i);
    const plan=await pool.query('EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) SELECT id FROM live_data_sheets WHERE actual_streamer_id=$1 ORDER BY id',[id]);
    console.log('T5 workload source plan elapsedMs='+plan.rows[0]['QUERY PLAN'][0]['Execution Time']);
  });
  await scenario('T5 concurrent source update cannot split a repeatable-read workload snapshot',async()=>{
    const oldName=(await pool.query('SELECT account_name FROM live_data_sheets WHERE id=$1',[ids[0]])).rows[0].account_name;
    let changed=false;
    const wrapped={async connect(){const client=await pool.connect();return {
      async query(sql,args) {
        const result=await client.query(sql,args);
        if(!changed&&sql==='SELECT id FROM schedule_streamers WHERE id=$1') {
          changed=true;await pool.query('UPDATE live_data_sheets SET account_name=$1 WHERE id=$2',['并发更正账号',ids[0]]);
        }
        return result;
      },release(){client.release();}
    };}};
    const snapshot=await createScheduleRepository(wrapped).readStreamerWorkloadSources(id);
    assert.equal(snapshot.find(row=>Number(row.liveSheetId)===ids[0]).actualAccountName,oldName);
    const fresh=await repo.readStreamerWorkloadSources(id);
    assert.equal(fresh.find(row=>Number(row.liveSheetId)===ids[0]).actualAccountName,'并发更正账号');
  });
  await scenario('T5 measured 10000 actual records: full-year aggregate, 50 details, constant queries',async()=>{
    const performanceHost=await repo.createStreamerWithLifecycle({name:'Gate工作量规模',stage:'part_time',startDate:'2000-01-01',productIds:[901],requestId:randomUUID()});
    const performanceId=Number(performanceHost.streamer.id);
    await pool.query(`INSERT INTO live_data_sheets
      (business_date,room_id,room_name,room_name_snapshot,host_name,account_name,start_minute,end_minute,occurrence_state,has_actual_input,actual_streamer_id,status,schedule_context)
      SELECT DATE '2000-01-01'+i,1,'Gate房间1','Gate房间1','Gate工作量规模','Gate账号',600,660,'recorded',TRUE,$1,'pending',
        '{"room_id":1,"room_name":"Gate房间1","host_name":"Gate工作量规模","account_name":"Gate账号","start_minute":600,"end_minute":660}'::jsonb
      FROM generate_series(0,9999) AS i`,[performanceId]);
    const statements=[];
    const measured={async connect(){const client=await pool.connect();return {
      async query(sql,args){statements.push({sql,args});return client.query(sql,args);},release(){client.release();}
    };}};
    const measuredService=createScheduleService({repository:createScheduleRepository(measured)});
    const start=performance.now(),heap=process.memoryUsage().heapUsed;
    const result=await measuredService.getStreamerWorkload(performanceId,{startDate:'2026-01-01',endDate:'2026-12-31'});
    const elapsedMs=performance.now()-start,heapDeltaBytes=process.memoryUsage().heapUsed-heap;
    assert.equal(result.summary.actualSheetCount,365);assert.equal(result.summary.broadcastDays,365);
    assert.equal(result.summary.verifiedDurationMinutes,365*60);assert.equal(result.items.length,50);
    assert.equal(statements.length,5);
    const plan=(await pool.query('EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) '+statements[3].sql,statements[3].args)).rows[0]['QUERY PLAN'][0];
    console.log('T5 workload performance '+JSON.stringify({sourceRows:10000,rangeDays:365,queryCount:statements.length,
      elapsedMs,heapDeltaBytes,responseBytes:Buffer.byteLength(JSON.stringify(result)),plan}));
  });
  let counter=0;
  await scenario('T5 real React -> authenticated HTTP -> PG: desktop/mobile, actual totals, stale pagination, refresh and source links',async()=>{
    await verifyWorkloadBrowser({app,id,token,control,
      readExpected:()=>service.getStreamerWorkload(id,range),
      mutate:()=>{const start=120+counter++*30;return insert('2026-09-23',start,start+30);}});
  });
}
module.exports={verifyStreamerWorkload};
