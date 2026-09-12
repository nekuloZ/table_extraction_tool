const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const request = require("supertest");
const { main: bootstrap } = require("./verify-account-product-scope-postgres");
const { createLiveDataSheetRepository } = require("../src/db/repositories/live-data-sheet-repository");
const { createQianchuanDataSheetRepository } = require("../src/db/repositories/qianchuan-data-sheet-repository");
const { createAccountProductPeriodRepository } = require("../src/db/repositories/account-product-period-repository");
const { createLiveComparisonChainsService } = require("../src/services/live-comparison-chains-service");
const { createStreamerComparisonService } = require("../src/services/streamer-comparison-service");
const { createStreamerComparisonRouter } = require("../src/routes/streamer-comparison");
const { createApp } = require("../src/app");
const metrics = value => JSON.stringify({liveRevenue:{value},refundAmount:{value:10},qianchuanSpend:{value:50}});
const now = () => Number(process.hrtime.bigint()) / 1e6;

// Bootstrap refuses any database except a fresh, disposable local gate database.
async function verify({pool,productIds}) {
  const trace = [];
  let hook = null, fail = false, connections = 0, released = 0;
  const scopedPool = {async connect() {
    const client = await pool.connect(); connections++;
    return {async query(sql,args) {
      trace.push(String(sql));
      if (fail && String(sql).includes("FROM account_product_periods")) throw Error("performance gate injected failure");
      const result = await client.query(sql,args);
      if (hook && String(sql).includes("FROM live_data_sheets AS sheet")) {
        const run = hook; hook = null; await run();
      }
      return result;
    },release(){released++;client.release();}};
  }};
  const service = createStreamerComparisonService({chainsService:createLiveComparisonChainsService({
    pool:scopedPool, productRepository:createAccountProductPeriodRepository(pool),
    liveRepository:createLiveDataSheetRepository(pool), qianchuanRepository:createQianchuanDataSheetRepository(pool),
  })});
  const app = createApp({config:{trustProxy:false},streamerComparisonRouter:createStreamerComparisonRouter({service})});
  const query = {source:"live",productId:Number(productIds[1]),startDate:"2026-12-01",endDate:"2026-12-01"};
  for (const [id,date,value] of [[930001,"2026-12-01",100],[930002,"2026-11-30",200]]) {
    await pool.query("INSERT INTO live_data_sheets(id,account_id,business_date,room_id,room_name,host_name,account_name,"+
      "start_minute,end_minute,actual_streamer_id,actual_streamer_name_snapshot,occurrence_state,status,final_metrics,room_name_snapshot)"+
      " SELECT $1,account_id,$2,room_id,room_name,host_name,account_name,start_minute,end_minute,actual_streamer_id,"+
      "actual_streamer_name_snapshot,occurrence_state,status,$3::jsonb,room_name_snapshot FROM live_data_sheets WHERE id=5",
    [id,date,metrics(value)]);
  }
  const endpoint = "/api/streamer-comparison/performance";
  const initial = (await request(app).get(endpoint).query(query).expect(200)).body.data;
  assert.equal(initial.streamers[0].current.metrics.netRevenue.value,90);
  assert.equal(initial.streamers[0].baseline.metrics.netRevenue.value,190);
  assert.equal(initial.accountBreakdowns[90008][0].baseline.metrics.netRevenue.value,190);
  const queryCount = trace.length;
  hook = () => pool.query("UPDATE live_data_sheets SET final_metrics=$1::jsonb WHERE id=930002",[metrics(400)]);
  const consistent = await service.getPerformance(query);
  assert.equal(consistent.streamers[0].baseline.metrics.netRevenue.value,190);
  assert.equal(consistent.accountBreakdowns[90008][0].baseline.metrics.netRevenue.value,190);
  const refreshed = await service.getPerformance(query);
  assert.equal(refreshed.streamers[0].baseline.metrics.netRevenue.value,390);
  assert.deepEqual(Object.keys(refreshed.evidenceById).sort(),["live:930001","live:930002"]);
  fail = true;
  await assert.rejects(service.getPerformance(query),/performance gate injected/);
  fail = false;
  assert.equal(trace.at(-1),"ROLLBACK");
  assert.equal(connections,released);

  // Missing Qianchuan children remain missing, never borrow live amounts or fabricate a data-sheet link.
  const q = await service.getPerformance({...query,source:"qianchuan"});
  assert.equal(q.periodCoverage.current.missing_source,1);
  assert.deepEqual(q.evidenceById,{});
  assert.equal(q.streamers[0].current.metrics.liveRevenue,undefined);

  await pool.query("INSERT INTO schedule_streamers(id,name,room_ids) SELECT 92000+n,'gate-host-'||n,ARRAY[1] FROM generate_series(1,6)n");
  await pool.query("INSERT INTO live_data_sheets(id,account_id,business_date,room_id,room_name,room_name_snapshot,"+
    "host_name,account_name,start_minute,end_minute,actual_streamer_id,actual_streamer_name_snapshot,occurrence_state,status,final_metrics) "+
    "SELECT 950000+d*10+n,90043,DATE '2026-11-01'+d,1,'gate','gate','gate-host-'||n,'样本乙',600+n*60,660+n*60,"+
    "92000+n,'gate-host-'||n,'recorded','completed',$1::jsonb FROM generate_series(0,60)d CROSS JOIN generate_series(1,6)n",
  [metrics(100)]);
  const start = now(), beforeHeap = process.memoryUsage().heapUsed, traceStart = trace.length;
  const result = await service.getPerformance({...query,endDate:"2026-12-31"});
  const requestMs = now()-start, serializeStart = now(), json = JSON.stringify(result);
  const serializationMs = now()-serializeStart;
  assert.equal(trace.length-traceStart,queryCount,"team size must not add queries");
  assert.equal(result.streamers.length,7);
  assert.equal(result.streamers.find(r=>r.streamerId===92001).current.effectiveDays,31);
  assert.equal(result.streamers.find(r=>r.streamerId===92001).current.metrics.netRevenue.value,31*90);
  assert.equal(Object.keys(result.evidenceById).length,368);
  for (const host of result.streamers) for (const period of [host.current,host.baseline].filter(Boolean))
    for (const id of period.evidenceIds) assert.ok(result.evidenceById[id]);
  assert.equal(connections,released);
  const report = {passed:true,checks:["same_snapshot","account_alignment","refresh_sees_commit","rollback_release",
    "missing_source","31_day_response","constant_query_count"],days:31,streamers:result.streamers.length,
    evidenceCount:Object.keys(result.evidenceById).length,queryCount,requestMs,serializationMs,
    responseBytes:Buffer.byteLength(json),heapDeltaBytes:process.memoryUsage().heapUsed-beforeHeap,connections,released};
  const output = path.resolve(__dirname,"../output/streamer-performance-t2-"+Date.now());
  fs.mkdirSync(output,{recursive:true});
  fs.writeFileSync(path.join(output,"result.json"),JSON.stringify(report,null,2));
  console.log(JSON.stringify({...report,output}));
}
async function main(){await bootstrap({afterVerify:verify});}
module.exports={main};
if(require.main===module) main().catch(error=>{console.error(error.stack);process.exitCode=1;});
