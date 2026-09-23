const test=require('node:test');
const assert=require('node:assert/strict');
const {normalizeWorkloadQuery:query,buildStreamerWorkload:build}=require('../src/domain/streamer-workload');
const q=(extra={})=>query('7',{startDate:'2026-09-22',endDate:'2026-09-23',...extra});
const row=(id,start=600,end=660,extra={})=>({liveSheetId:id,actualStreamerId:7,
  businessDate:'2026-09-22',startMinute:start,endMinute:end,occurrenceState:'waiting',hasActualInput:true,
  actualRoomId:1,actualRoomName:'水泵',actualAccountId:9,actualAccountName:'水泵号',reviewStatus:'pending',...extra});
test('actual sheets only: distinct IDs/day, no completion, no name or schedule fallback',()=>{
  const result=build(q(),[row(1),row(1),row(2,660,720),row(3,900,960,{actualStreamerId:8}),
    row(4,900,960,{occurrenceState:'not_started'}),row(5,900,960,{hasActualInput:false}),
    row(6,1440,1500,{occurrenceState:'recorded',hasActualInput:false})]);
  assert.deepEqual(result.summary,{broadcastDays:2,verifiedDurationMinutes:180,actualSheetCount:3,pendingSheetCount:0,partial:false});
  assert.equal(result.items[2].startAt,'2026-09-23T00:00:00+08:00');
});
test('cross-midnight interval belongs to actual start day, including start beyond 1440',()=>{
  const result=build(q({endDate:'2026-09-22'}),[row(1,1380,1560),row(2,1500,1600,{businessDate:'2026-09-21'})]);
  assert.equal(result.summary.broadcastDays,1);assert.equal(result.summary.verifiedDurationMinutes,280);
  assert.deepEqual(result.items.map(r=>r.liveSheetId),[2,1]);
});
test('cross-page/room/boundary overlaps exclude durations, retain days and IDs; adjacency is valid',()=>{
  const rows=[row(1,600,720),row(2,660,780,{actualRoomId:2}),row(3,780,840),
    row(4,1380,1500,{businessDate:'2026-09-21'}),row(5,30,90)];
  const first=build(q({pageSize:1}),rows);
  assert.deepEqual(first.summary,{broadcastDays:1,verifiedDurationMinutes:60,actualSheetCount:4,pendingSheetCount:3,partial:true});
  assert.deepEqual(first.items[0].conflictSheetIds,[4]);assert.equal(first.items[0].durationMinutes,60);
  assert.deepEqual(first.items[0].conflictSources,[{liveSheetId:4,businessDate:'2026-09-21',actualRoomName:'水泵'}]);
  const second=build(q({page:2,pageSize:1,resultToken:first.resultToken}),rows);
  assert.deepEqual(second.summary,first.summary);assert.deepEqual(second.items[0].conflictSheetIds,[2]);
  const pending=build(q({pendingOnly:true}),rows);
  assert.deepEqual(pending.summary,first.summary);assert.equal(pending.filteredTotal,3);
});
test('unknown start not assigned to month; invalid end pending not zero; empty is genuine zero',()=>{
  const result=build(q(),[row(1,null,900),row(2,600,null),row(3,800,700),row(4,0,60,{businessDate:'2026-02-30'})]);
  assert.equal(result.summary.actualSheetCount,2);assert.equal(result.summary.broadcastDays,1);
  assert.equal(result.summary.pendingSheetCount,2);assert.equal(result.summary.partial,true);
  assert.equal(result.items[0].durationMinutes,null);assert.equal(result.undatedSources.length,2);
  assert.equal(result.undatedSources[0].startAt,null);
  assert.deepEqual(build(q(),[]).summary,{broadcastDays:0,verifiedDurationMinutes:0,actualSheetCount:0,pendingSheetCount:0,partial:false});
});
test('tokens stable across order/time; insert/delete/time/name/status and boundary evidence invalidate',()=>{
  const rows=[row(1),row(2,720,780)], first=build(q({pageSize:1}),rows,'old');
  assert.equal(build(q({pageSize:1}),rows.toReversed(),'new').resultToken,first.resultToken);
  for(const changed of [[row(1)], [...rows,row(3,900,950)], [row(1,600,650),rows[1]],
    [row(1,600,660,{actualAccountName:'改名'}),rows[1]], [row(1,600,660,{reviewStatus:'completed'}),rows[1]],
    [...rows,row(3,1380,2150,{businessDate:'2026-09-21'})]]) {
    assert.throws(()=>build(q({page:2,pageSize:1,resultToken:first.resultToken}),changed),{code:'STREAMER_WORKLOAD_CHANGED'});
  }
  assert.equal(build(q({pageSize:1}),[...rows,row(88,600,660,{businessDate:'2025-01-01'})]).resultToken,first.resultToken);
});
test('strict dates, IDs, bounds and tokens; conflicting duplicate sources fail visibly',()=>{
  for(const extra of [{startDate:'2026-02-30'},{startDate:'0000-01-01'},{endDate:'2025-01-01'},
    {page:0},{page:2},{pageSize:101},{pendingOnly:'yes'},{resultToken:'bad'},{startDate:['2026-09-22']}]) assert.throws(()=>q(extra),{code:'STREAMER_INPUT_INVALID'});
  for(const id of ['name',0,'1e2',Number.MAX_SAFE_INTEGER+1]) assert.throws(()=>query(id,{startDate:'2026-09-01',endDate:'2026-09-02'}),{code:'STREAMER_INPUT_INVALID'});
  assert.throws(()=>build(q(),[row(1),row(1,601)]),/Conflicting/);
});
test('actual HTTP route/service evaluates complete range and propagates read/token failures',async()=>{
  const express=require('express'),request=require('supertest');
  const {createSchedulesRouter}=require('../src/routes/schedules');
  const {createScheduleService}=require('../src/services/schedule-service');
  let failure=false;const rows=[row(1),row(2,720,780)];
  const repository={async readStreamerWorkloadSources(id){assert.equal(id,7);if(failure)throw Object.assign(new Error('Storage unavailable'),{status:503});return rows;}};
  const app=express();app.use('/api/schedules',createSchedulesRouter({service:createScheduleService({repository})}));
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message,code:err.code}));
  const path='/api/schedules/streamers/7/workload';
  const scope={startDate:'2026-09-22',endDate:'2026-09-23',pageSize:1};
  const first=(await request(app).get(path).query(scope).expect(200)).body.data;
  assert.equal(first.summary.verifiedDurationMinutes,120);assert.equal(first.items.length,1);
  rows[1].endMinute=800;
  await request(app).get(path).query({...scope,page:2,resultToken:first.resultToken}).expect(409);
  failure=true;await request(app).get(path).query(scope).expect(503);
  await request(app).get(path).query({...scope,startDate:'bad'}).expect(400);
});
