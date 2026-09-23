const test = require("node:test");
const assert = require("node:assert/strict");
const { withScheduleEligibility, assertScheduleEntryEligibility, samePlacement } = require("../src/db/repositories/schedule-eligibility-repository");
const { createFakePool } = require("../test-support/fake-pool.cjs");

test("资格超时必须先回滚再转为503，不运行保存", async () => {
  let called = false;
  const fake = createFakePool(sql => {
    if(sql.startsWith("SELECT pg_advisory")) throw Object.assign(new Error("lock timeout"), {code:"55P03"});
    return {rows:[]};
  });
  await assert.rejects(withScheduleEligibility(fake.pool, "shared", async () => {called=true;}), e=>e.code==="SCHEDULE_ELIGIBILITY_BUSY"&&e.status===503);
  assert.equal(called,false);
  assert.deepEqual(fake.calls.map(c=>c.statement),["BEGIN","SET LOCAL lock_timeout = '3s'","SELECT pg_advisory_xact_lock_shared(hashtext($1), 0)","ROLLBACK","RELEASE"]);
});

test("回滚自身失败时保留原错误，不伪报已回滚", async () => {
  const failure=Object.assign(new Error("lock timeout"),{code:"55P03"});
  const fake=createFakePool(sql=>{
    if(sql.startsWith("SELECT pg_advisory")) throw failure;
    if(sql==="ROLLBACK") throw new Error("connection lost");
    return {rows:[]};
  });
  await assert.rejects(withScheduleEligibility(fake.pool,"exclusive",async()=>{}),e=>e===failure&&e.rollbackError?.message==="connection lost");
});

test("提交错误不转成资格冲突，非法锁模式不开事务", async () => {
  const fake=createFakePool(sql=>{
    if(sql==="COMMIT") throw Object.assign(new Error("commit outcome unknown"),{code:"08006"});
    return {rows:[]};
  });
  await assert.rejects(withScheduleEligibility(fake.pool,"exclusive",async()=>1),e=>e.code==="08006");
  const n=fake.calls.length;
  await assert.rejects(withScheduleEligibility(fake.pool,"upgrade",async()=>1),TypeError);
  assert.equal(fake.calls.length,n);
});

test("只有同一位置保留旧身份，改房间/主播/日期/时间必须重验", () => {
  const entry={roomId:1,streamerId:7,scheduleDate:"2026-09-22",startMinute:600,endMinute:720};
  const old={id:1,room_id:1,streamer_id:7,schedule_date:new Date("2026-09-21T16:00:00Z"),start_minute:600,end_minute:720};
  assert.equal(samePlacement(entry,old),true);
  for(const delta of [{roomId:2},{streamerId:8},{scheduleDate:"2026-09-23"},{startMinute:601},{endMinute:721}]) {
    assert.equal(samePlacement({...entry,...delta},old),false);
  }
  assert.equal(samePlacement(entry,{...old,cancelled_at:"2026-09-22"}),false);
});

test("拒绝最新资格时返回精确排班来源，不使用外部连接", async () => {
  const calls=[];
  const client={async query(sql,params){calls.push(params);return {rows:[{slot_index:2,product_id:2,streamer_id:7,is_active:false,product_ids:[2]}]};}};
  await assert.rejects(assertScheduleEntryEligibility(client,{roomId:2,streamerId:7,scheduleDate:"2026-09-23"}),e=>{
    assert.deepEqual(e.details.entries,[{id:null,roomId:2,streamerId:7,scheduleDate:"2026-09-23",reasonCode:"STREAMER_ARCHIVED"}]);
    return e.code==="SCHEDULE_PRODUCT_CONFLICT";
  });
  assert.deepEqual(calls,[[2,7]]);
});
