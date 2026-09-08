const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { Pool } = require("pg");
const request = require("supertest");
const { assertGateConnectionString } = require("./postgres-gate-harness");
const { seedHistoricalSnapshotsFixture } = require("./verify-wave-0-postgres-gate");
const { migrate } = require("../src/db/migrate");
const { createLiveDataSheetRepository } = require("../src/db/repositories/live-data-sheet-repository");
const { createQianchuanDataSheetRepository } = require("../src/db/repositories/qianchuan-data-sheet-repository");
const { createAccountProductPeriodRepository } = require("../src/db/repositories/account-product-period-repository");
const { createLiveComparisonChainsService } = require("../src/services/live-comparison-chains-service");
const { createStreamerComparisonService } = require("../src/services/streamer-comparison-service");
const { createApp } = require("../src/app");
const { createLiveComparisonRouter } = require("../src/routes/live-comparison");
const { createStreamerComparisonRouter } = require("../src/routes/streamer-comparison");
const metric = (value,key="liveRevenue") => JSON.stringify({[key]:{value},qianchuanSpend:{value:50},refundAmount:{value:10}});
async function main({afterVerify} = {}) {
  const pool=new Pool({connectionString:assertGateConnectionString(process.env.POSTGRES_GATE_URL),max:4});
  const output=path.resolve(__dirname,"../output/account-product-t6-"+Date.now());
  fs.mkdirSync(output,{recursive:true});
  const trace=[];let hook=null, fail=false, connections=0, released=0;
  const scopedPool={async connect(){
    const client=await pool.connect();connections++;
    return {async query(sql,args){
      if(fail && String(sql).includes("FROM account_product_periods")) throw new Error("gate injected read failure");
      const result=await client.query(sql,args);
      trace.push({sql,args,rows:result.rowCount});
      if(hook && String(sql).includes("FROM live_data_sheets AS sheet")){const run=hook;hook=null;await run();}
      return result;
    },release(){released++;client.release();}};
  }};
  const productRepository=createAccountProductPeriodRepository(pool);
  const liveRepository=createLiveDataSheetRepository(pool), qianchuanRepository=createQianchuanDataSheetRepository(pool);
  const service=createLiveComparisonChainsService({pool:scopedPool,productRepository,liveRepository,qianchuanRepository});
  const streamerService=createStreamerComparisonService({chainsService:service});
  const scope={source:"live",productId:"all",startDate:"2026-09-10",endDate:"2026-09-10",
    baselineStartDate:"2026-09-09",baselineEndDate:"2026-09-09"};
  try {
    assert.equal((await pool.query("SELECT to_regclass('live_accounts') AS t")).rows[0].t,null,"fresh disposable database required");
    await seedHistoricalSnapshotsFixture(pool);await migrate(pool);
    await pool.query("INSERT INTO live_accounts(id,display_name,normalized_name,status) VALUES (90042,'样本甲','样本甲','confirmed'),(90043,'样本乙','样本乙','confirmed')");
    await pool.query("INSERT INTO schedule_streamers(id,name,room_ids) VALUES (90008,'样本主播',ARRAY[1,2])");
    const p1=await productRepository.createProduct("吹风机"),p2=await productRepository.createProduct("水泵");
    scope.productId="all";
    await pool.query("INSERT INTO account_product_periods(account_id,product_id,start_date,end_date) VALUES (90042,$1,'2026-09-01','2026-09-09'),(90042,$2,'2026-09-10',NULL),(90043,$2,'2026-09-01',NULL)",[p1.id,p2.id]);
    await pool.query("INSERT INTO comparison_accounts(id,room_id,primary_alias_key,primary_display_name,live_account_id) VALUES(99001,1,'旧别名','旧别名',90042)");
    await pool.query("INSERT INTO comparison_account_aliases(account_id,room_id,source,alias_key,alias_display_name) VALUES(99001,1,'live','旧别名','旧别名')");
    const fixtures=[
      [1,90042,"2026-09-09",1,1380,1440,100,"样本甲"],
      [2,90042,"2026-09-10",1,0,60,200,"样本甲"],
      [3,90042,"2026-09-10",2,600,660,300,"样本甲"],
      [4,90043,"2026-09-09",1,600,660,400,"样本乙"],
      [5,90043,"2026-09-10",1,600,660,500,"样本乙"],
      [6,null,"2026-09-10",1,800,860,60,"未知"],
      [7,null,"2026-09-10",1,900,960,70,"旧别名"],
    ];
    for(const [id,account,date,room,start,end,value,name] of fixtures){
      await pool.query(`INSERT INTO live_data_sheets(id,account_id,business_date,room_id,room_name,host_name,account_name,
        start_minute,end_minute,actual_streamer_id,actual_streamer_name_snapshot,occurrence_state,status,final_metrics,room_name_snapshot)
        VALUES($1,$2,$3,$4,'样本房间','样本主播',$5,$6,$7,90008,'样本主播','recorded','completed',$8::jsonb,'样本房间')`,
        [id,account,date,room,name,start,end,metric(value)]);
      if(id!==5)await pool.query(`INSERT INTO qianchuan_data_sheets(id,live_data_sheet_id,business_date,room_name,host_name,account_name,start_minute,end_minute,status,final_metrics,room_id,room_name_snapshot)
        VALUES($1,$2,$3,'样本房间','样本主播',$4,$5,$6,'completed',$7::jsonb,$8,'样本房间')`,[id+100,id,date,name,start,end,metric(value/10,"qianchuanGmv"),room]);
    }
    const before=(await pool.query("SELECT jsonb_agg(to_jsonb(s) ORDER BY id) AS rows FROM live_data_sheets s")).rows[0].rows;
    const result=await service.getChains(scope);
    assert.equal(result.summary.rangeTotal.metrics.liveRevenue.value,1130);
    assert.equal(result.summary.productTotals.find(p=>p.productId===Number(p2.id)).metrics.liveRevenue.value,1070);
    assert.equal(result.baseline.summary.productTotals.find(p=>p.productId===Number(p2.id)).metrics.liveRevenue.value,400);
    assert.equal(result.comparison.accountTotals.find(a=>a.groupKey===p2.id+":account:90042").availability,"missing_baseline");
    const chain=result.accounts.find(a=>a.accountId===90042).dates.flatMap(d=>d.chains).find(c=>c.segments.some(s=>s.sourceSheetId===2));
    assert.deepEqual(chain.segments.map(s=>s.inScope),[false,true]);
    const q=await service.getChains({...scope,source:"qianchuan",productId:p2.id});
    assert.equal(q.summary.rangeTotal.metrics.qianchuanGmv.value,57);
    assert.equal(q.coverage.missing_source,1);
    assert.equal(q.summary.rangeTotal.metrics.liveRevenue,undefined);
    const overview=await streamerService.getOverview({...scope,productId:p2.id,mode:"self",streamerIds:"90008"});
    assert.equal(overview.selectedProfiles[0].metrics.liveRevenue.value,1070);
    assert.equal(overview.selectedProfiles[0].baselineMetrics.liveRevenue.value,400);
    assert.equal(overview.breakdowns.accounts.filter(a=>a.accountId===90042).length,1);
    assert.equal(overview.history.find(h=>h.sourceSheetIds.includes(2)).businessDate,"2026-09-10");
    assert.deepEqual((await pool.query("SELECT jsonb_agg(to_jsonb(s) ORDER BY id) AS rows FROM live_data_sheets s")).rows[0].rows,before);

    // 本期读完后，另一连接原子修改归属/映射/两期数据；当前请求的基准仍应是旧版本。
    hook=async()=>{
      const writer=await pool.connect();
      try{await writer.query("BEGIN");
        await writer.query("UPDATE account_product_periods SET product_id=$1 WHERE account_id=90042 AND start_date='2026-09-10'",[p1.id]);
        await writer.query("UPDATE comparison_accounts SET live_account_id=90043 WHERE id=99001");
        await writer.query("UPDATE live_data_sheets SET final_metrics=$1::jsonb WHERE id=2",[metric(999)]);
        await writer.query("UPDATE live_data_sheets SET final_metrics=$1::jsonb WHERE id=4",[metric(800)]);
        await writer.query("COMMIT");
      }catch(e){await writer.query("ROLLBACK");throw e;}finally{writer.release();}
    };
    const consistent=await service.getChains(scope);
    assert.equal(consistent.summary.rangeTotal.metrics.liveRevenue.value,1130);
    assert.equal(consistent.baseline.summary.rangeTotal.metrics.liveRevenue.value,500);
    assert.equal(consistent.summary.accountTotals.find(a=>a.groupKey===p2.id+":account:90042").metrics.liveRevenue.value,570);
    const refreshed=await service.getChains(scope);
    assert.equal(refreshed.summary.productTotals.find(p=>p.productId===Number(p1.id)).metrics.liveRevenue.value,1299);
    assert.equal(refreshed.summary.productTotals.find(p=>p.productId===Number(p2.id)).metrics.liveRevenue.value,570);
    assert.equal(refreshed.baseline.summary.rangeTotal.metrics.liveRevenue.value,900);
    fail=true;await assert.rejects(service.getChains(scope),/gate injected/);fail=false;
    assert.equal(connections,released);

    const app=createApp({config:{trustProxy:false},liveComparisonRouter:createLiveComparisonRouter({chainsService:service}),
      streamerComparisonRouter:createStreamerComparisonRouter({service:streamerService})});
    await request(app).get("/api/live-comparison/chains").query({...scope,productId:p2.id}).expect(200);
    await request(app).get("/api/streamer-comparison/availability").query({...scope,productId:p2.id,mode:"self"}).expect(200);
    await request(app).get("/api/streamer-comparison/overview").query({...scope,productId:"all",mode:"self",streamerIds:"90008"}).expect(400);

    const performance=[];
    // 新增独立未知身份组，与现有 6 号单同链；分组过滤不影响原前序证据。
    await pool.query(`INSERT INTO live_data_sheets(id,business_date,room_id,room_name,room_name_snapshot,host_name,account_name,start_minute,end_minute,occurrence_state,status,final_metrics)
      SELECT 8,business_date,room_id,room_name,room_name_snapshot,host_name,account_name,860,920,occurrence_state,status,$1::jsonb FROM live_data_sheets WHERE id=6`,[metric(100)]);
    await pool.query(`INSERT INTO qianchuan_data_sheets(id,live_data_sheet_id,business_date,room_id,room_name,room_name_snapshot,host_name,account_name,start_minute,end_minute,status,final_metrics)
      SELECT 108,8,business_date,room_id,room_name,room_name_snapshot,host_name,account_name,860,920,status,$1::jsonb FROM qianchuan_data_sheets WHERE id=106`,[metric(50,"qianchuanGmv")]);
    for (const source of ["live","qianchuan"]) {
      const result=(await request(app).get("/api/live-comparison/chains").query({...scope,source,productId:"unclassified",groupKey:"unclassified:unresolved:8"}).expect(200)).body.data;
      const key=source==="live"?"liveRevenue":"qianchuanGmv";
      assert.equal(result.summary.rangeTotal.metrics[key].value,source==="live"?100:50);
      assert.equal(result.summary.accountTotals.length,1);
      const chain=result.accounts[0].dates[0].chains[0];
      assert.deepEqual(chain.segments.map(s=>s.inScope),[false,true]);
      assert.equal(chain.metrics[key].value,source==="live"?100:50);
    }
    for(const size of [10,200]){
      const offset=size===10?100000:200000;
      await pool.query(`INSERT INTO live_accounts(id,display_name,normalized_name,status)
        SELECT $1::bigint+n,'perf-'||($1::bigint+n),'perf-'||($1::bigint+n),'confirmed' FROM generate_series(1,$2::integer)n`,[offset,size]);
      await pool.query(`INSERT INTO account_product_periods(account_id,product_id,start_date)
        SELECT $1::bigint+n,$3,'2026-10-01' FROM generate_series(1,$2::integer)n`,[offset,size,p2.id]);
      await pool.query(`INSERT INTO live_data_sheets(id,account_id,business_date,room_id,room_name,host_name,account_name,start_minute,end_minute,occurrence_state,status,final_metrics,room_name_snapshot)
        SELECT $1::bigint+n+1000000,$1::bigint+n,'2026-10-10',1,'样本','样本','perf-'||($1::bigint+n),600,660,'recorded','completed',$3::jsonb,'样本'
        FROM generate_series(1,$2::integer)n`,[offset,size,metric(10)]);
      const traceStart=trace.length, heap=process.memoryUsage().heapUsed, start=performanceNow();
      const data=await service.getChains({...scope,startDate:"2026-10-10",endDate:"2026-10-10",baselineStartDate:undefined,baselineEndDate:undefined});
      const entries=trace.slice(traceStart);
      const expected=size===10?10:210;
      assert.equal(data.summary.rangeTotal.metrics.liveRevenue.value,expected*10);
      performance.push({accounts:expected,groups:data.summary.accountTotals.length,queries:entries.length,returnedRows:entries.reduce((s,r)=>s+(r.rows||0),0),
        milliseconds:performanceNow()-start,heapDelta:process.memoryUsage().heapUsed-heap});
    }
    assert.equal(performance[0].queries,performance[1].queries);
    // 查询计划取实际执行的 SQL，不臆测已有索引失效。
    const plans=[];
    for(const entry of trace.filter(e=>/WITH RECURSIVE|FROM account_product_periods|FROM live_data_sheets AS sheet/.test(e.sql)).slice(-3)){
      plans.push((await pool.query("EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) "+entry.sql,entry.args)).rows[0]);
    }
    fs.writeFileSync(path.join(output,"result.json"),JSON.stringify({passed:true,performance,plans,connections,released},null,2));
    assert.equal(connections,released);
    console.log(JSON.stringify({passed:true,output,performance}));
    if (afterVerify) await afterVerify({pool,service,productIds:[p1.id,p2.id]});
  }finally{await pool.end();}
}
const performanceNow=()=>Number(process.hrtime.bigint())/1e6;
module.exports={main};
if (require.main === module) main().catch(error=>{console.error(error.stack);process.exitCode=1;});
