// Approved fixed-scope production audit. Bundled to stdin, never load server.js or migrations.
const assert=require("node:assert/strict");
const {Pool}=require("pg");
const express=require("express");
const {createAccountBenchmarkRepository}=require("../../src/db/repositories/account-benchmark-repository");
const {createAccountBenchmarkService}=require("../../src/services/account-benchmark-service");
const {createAccountBenchmarkRouter}=require("../../src/routes/account-benchmark");
const ids=[6,7,8];
const scope={productId:"1",ownAccountIds:"6,7,8",competitorTargetIds:"7",startDate:"2026-09-09",endDate:"2026-09-15",viewMode:"separate",baselineAccountId:"6"};
const round=n=>Math.round((n+Number.EPSILON)*10000)/10000;
function equal(actual,expected,label) {
  if(expected===null) return assert.equal(actual,null,label);
  assert.ok(Number.isFinite(actual)&&Number.isFinite(expected)&&Math.abs(actual-expected)<=1e-7,label+": "+actual+" != "+expected);
}
async function main() {
  const pool=new Pool({connectionString:process.env.DATABASE_URL,max:1,connectionTimeoutMillis:5000,
    options:"-c default_transaction_read_only=on -c statement_timeout=15000 -c lock_timeout=3000"});
  let server;
  try {
    assert.equal((await pool.query("SHOW default_transaction_read_only")).rows[0].default_transaction_read_only,"on");
    const app=express();
    app.use("/api/account-benchmark",createAccountBenchmarkRouter({service:createAccountBenchmarkService({repository:createAccountBenchmarkRepository({pool})})}));
    app.use((error,req,res,next)=>res.status(error.status||500).json({error:error.code||"READ_FAILED"}));
    server=await new Promise(resolve=>{const s=app.listen(0,"127.0.0.1",()=>resolve(s));});
    async function read(kind,query) {
      const response=await fetch("http://127.0.0.1:"+server.address().port+"/api/account-benchmark/"+kind+"?"+new URLSearchParams(query),{signal:AbortSignal.timeout(30000)});
      const body=await response.json();assert.equal(response.status,200,kind+": "+body.error);return body.data;
    }
    const options=await read("options",{productId:"1",startDate:scope.startDate,endDate:scope.endDate});
    options.products=options.products.filter(r=>r.id===1);
    options.ownAccounts=options.ownAccounts.filter(r=>ids.includes(r.id));
    options.competitors=options.competitors.filter(r=>r.targetId===7);
    assert.deepEqual(options.ownAccounts.map(r=>[r.id,r.name]).sort((a,b)=>a[0]-b[0]),[[6,"水泵大号"],[7,"水泵小号"],[8,"水泵小小号"]],"approved own identity");
    assert.equal(options.competitors[0]?.name,"无线水泵工厂店","approved peer identity");
    const overview=await read("overview",scope),variants=[];
    // Seven subsets, each selected baseline and both modes: actual API responses, not frontend arithmetic.
    for(let mask=1;mask<8;mask++) {
      const selected=ids.filter((_,index)=>mask&(1<<index));
      for(const baseline of selected) for(const viewMode of ["separate","combined"]) {
        const query={...scope,ownAccountIds:selected.join(","),baselineAccountId:String(baseline),viewMode};
        variants.push(await read("overview",query));
      }
    }
    const own=(await pool.query(`SELECT account_id::int AS "accountId",business_date::text AS date,count(*)::int AS sources,
      sum((end_minute-start_minute)*60)::float8 AS seconds,
      sum((final_metrics->'cumulativeViewers'->>'value')::numeric)::float8 AS viewers,
      sum((final_metrics->'dealPeople'->>'value')::numeric)::float8 AS buyers,
      sum((final_metrics->'liveRevenue'->>'value')::numeric)::float8 AS revenue,
      sum((final_metrics->'refundAmount'->>'value')::numeric)::float8 AS refund,
      sum((final_metrics->'qianchuanSpend'->>'value')::numeric)::float8 AS spend
      FROM live_data_sheets s WHERE account_id=ANY($1::bigint[]) AND business_date BETWEEN $2::date AND $3::date
      AND status='completed' AND occurrence_state='recorded' AND has_actual_input=true
      AND EXISTS (SELECT 1 FROM account_product_periods p WHERE p.account_id=s.account_id AND p.product_id=1
        AND p.start_date<=s.business_date AND (p.end_date IS NULL OR p.end_date>=s.business_date))
      GROUP BY account_id,business_date ORDER BY account_id,business_date`,[ids,scope.startDate,scope.endDate])).rows;
    const peer=(await pool.query(`SELECT (s.live_started_at AT TIME ZONE 'Asia/Shanghai')::date::text AS date,count(*)::int AS sources,
      sum(s.duration_seconds)::float8 AS seconds,sum(s.viewers)::float8 AS viewers,sum(s.transaction_users)::float8 AS buyers
      FROM competitor_live_sessions s JOIN competitor_watch_targets t ON t.confirmed_profile_uid=s.profile_uid
      WHERE t.id=7 AND t.deleted_at IS NULL
      AND s.live_started_at>=($1::date::timestamp AT TIME ZONE 'Asia/Shanghai')
      AND s.live_started_at<(($2::date+1)::timestamp AT TIME ZONE 'Asia/Shanghai') GROUP BY 1 ORDER BY 1`,[scope.startDate,scope.endDate])).rows;
    const checked=[];
    function audit(row,sql,expectedIds,label) {
      for(const day of [...row.daily,{...row.period,date:null}]) {
        const sources=day.date?sql.filter(r=>r.date===day.date):sql;
        const missing=expectedIds.filter(id=>!sources.some(r=>r.accountId===id));
        const incomplete=missing.length>0;
        assert.equal(day.coverage.includedSources,sources.reduce((s,r)=>s+r.sources,0),label+" source count");
        assert.equal(day.coverage.overlapping,false,label+" overlapping needs explicit audit");
        const total=field=>sources.length?sources.reduce((s,r)=>s+r[field],0):null;
        for(const [key,field] of [["durationSeconds","seconds"],["viewers","viewers"],["buyers","buyers"]]) {
          equal(day.metrics[key].value,incomplete?null:total(field),label+" "+day.date+" "+key);
          if(incomplete) equal(day.metrics[key].partialValue,total(field),label+" partial "+key);
        }
        equal(day.metrics.buyersPerHour.value,incomplete||!total("seconds")?null:round(total("buyers")/(total("seconds")/3600)),label+" hourly");
        equal(day.metrics.viewConversionRate.value,incomplete||!total("viewers")?null:round(total("buyers")/total("viewers")*100),label+" conversion");
        if(day.business&&!incomplete&&sources.length&&sources.every(r=>[r.revenue,r.refund,r.spend].every(Number.isFinite))) {
          const revenue=total("revenue"),net=revenue-total("refund"),spend=total("spend");
          for(const [key,value] of Object.entries({liveRevenue:round(revenue),netRevenue:round(net),returnRate:revenue?round(total("refund")/revenue*100):null,paymentRoi:spend?round(revenue/spend):null,netRevenueRoi:spend?round(net/spend):null})) equal(day.business[key].value,value,label+" "+day.date+" "+key);
        }
      }
      checked.push(label);
    }
    for(const result of variants) {
      for(const row of result.ownAccounts) audit(row,own.filter(r=>r.accountId===row.accountId),[],"own "+row.accountId);
      audit(result.ownSummary,own.filter(r=>result.scope.ownAccountIds.includes(r.accountId)),result.scope.ownAccountIds,"summary "+result.scope.ownAccountIds.join(","));
      audit(result.competitors[0],peer,[],"peer 7");
      assert.deepEqual(result.own,result.scope.viewMode==="combined"?result.ownSummary:result.ownAccounts.find(r=>r.accountId===result.scope.baselineAccountId));
    }
    const recheck=await read("overview",scope);
    assert.deepEqual({...overview,generatedAt:null},{...recheck,generatedAt:null},"Data changed during audit");
    process.stdout.write(JSON.stringify({capturedAt:new Date().toISOString(),scope,options,overview,variants,
      audit:{defaultTransactionReadOnly:true,stableOverviewRecheck:true,numericTolerance:1e-7,checked,independentSql:{own,peer}}}));
  } finally {
    if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
    await pool.end();
  }
}
main().catch(error=>{console.error(error.name+": "+(error.code==="ERR_ASSERTION"?error.message:error.code||"READ_FAILED"));process.exitCode=1;});
