// Read-only acceptance entry, bundled to stdin; never import server.js or migrations.
const assert = require("node:assert/strict");
const {Pool} = require("pg");
const express = require("express");
const {createAccountBenchmarkRepository} = require("../../src/db/repositories/account-benchmark-repository");
const {createAccountBenchmarkService} = require("../../src/services/account-benchmark-service");
const {createAccountBenchmarkRouter} = require("../../src/routes/account-benchmark");

function assertMetricEqual(actual, expected, label) {
  if(expected === null) return assert.equal(actual,null,label);
  // SQL values and JavaScript sums can differ at machine precision, not at a person/second scale.
  assert.ok(Number.isFinite(actual) && Number.isFinite(expected) && Math.abs(actual-expected)<=1e-7,
    label+": "+actual+" != "+expected);
}
// Guard the tolerance itself; null/zero and a one-person error must never pass.
assertMetricEqual(25900,25900.000000000004,"floating point witness");
assert.throws(()=>assertMetricEqual(null,0,"missing witness"));
assert.throws(()=>assertMetricEqual(25900,25901,"mismatch witness"));

async function main() {
  assert.ok(process.env.DATABASE_URL, "DATABASE_URL is required in the existing container");
  const pool = new Pool({connectionString:process.env.DATABASE_URL, max:1, connectionTimeoutMillis:5000,
    options:"-c default_transaction_read_only=on -c statement_timeout=15000 -c lock_timeout=3000"});
  let server;
  try {
    assert.equal((await pool.query("SHOW default_transaction_read_only")).rows[0].default_transaction_read_only, "on");
    const scope = {productId:"1",ownAccountId:"7",competitorTargetIds:"7",startDate:"2026-09-09",endDate:"2026-09-15"};
    const app = express();
    app.use("/api/account-benchmark", createAccountBenchmarkRouter({service:createAccountBenchmarkService({
      repository:createAccountBenchmarkRepository({pool})})}));
    app.use((error,req,res,next)=>res.status(error.status||500).json({error:error.code||"READ_FAILED"}));
    server = await new Promise(resolve=>{const s=app.listen(0,"127.0.0.1",()=>resolve(s));});
    async function read(kind, query) {
      const response=await fetch("http://127.0.0.1:"+server.address().port+"/api/account-benchmark/"+kind+"?"+new URLSearchParams(query),
        {signal:AbortSignal.timeout(30000)});
      const body=await response.json();
      assert.equal(response.status,200,kind+": "+(body.error||response.status));
      return body.data;
    }
    const options=await read("options",{productId:scope.productId,startDate:scope.startDate,endDate:scope.endDate});
    const overview=await read("overview",scope);
    // Independent SQL, not the repository or domain aggregation under test.
    const own=(await pool.query(`SELECT business_date::text AS date, count(*)::int AS sources,
      sum((end_minute-start_minute)*60)::float8 AS seconds,
      sum((final_metrics->'cumulativeViewers'->>'value')::numeric)::float8 AS viewers,
      sum((final_metrics->'dealPeople'->>'value')::numeric)::float8 AS buyers
      FROM live_data_sheets s WHERE account_id=$1 AND business_date BETWEEN $2::date AND $3::date
      AND status='completed' AND occurrence_state='recorded' AND has_actual_input=true
      AND EXISTS (SELECT 1 FROM account_product_periods p WHERE p.account_id=s.account_id AND p.product_id=$4
        AND p.start_date<=s.business_date AND (p.end_date IS NULL OR p.end_date>=s.business_date))
      GROUP BY business_date ORDER BY business_date`,[7,scope.startDate,scope.endDate,1])).rows;
    const peer=(await pool.query(`SELECT (s.live_started_at AT TIME ZONE 'Asia/Shanghai')::date::text AS date,
      count(*)::int AS sources, sum(s.duration_seconds)::float8 AS seconds,
      sum(s.viewers)::float8 AS viewers, sum(s.transaction_users)::float8 AS buyers
      FROM competitor_live_sessions s JOIN competitor_watch_targets t ON t.confirmed_profile_uid=s.profile_uid
      WHERE t.id=$1 AND t.deleted_at IS NULL
      AND s.live_started_at>=($2::date::timestamp AT TIME ZONE 'Asia/Shanghai')
      AND s.live_started_at<(($3::date+1)::timestamp AT TIME ZONE 'Asia/Shanghai') GROUP BY 1 ORDER BY 1`,
      [7,scope.startDate,scope.endDate])).rows;
    const recheck=await read("overview",scope);
    assert.deepEqual({...overview,generatedAt:null},{...recheck,generatedAt:null},"Data changed during audit; rerun required");
    for (const [label,row,sql] of [["own",overview.own,own],["peer",overview.competitors[0],peer]]) {
      assert.equal(row.status,"success",label+" scope is not complete");
      assert.equal(row.period.coverage.includedSources,sql.reduce((sum,r)=>sum+r.sources,0),label+" sources");
      for (const [metric,field] of [["durationSeconds","seconds"],["viewers","viewers"],["buyers","buyers"]]) {
        assertMetricEqual(row.period.metrics[metric].value,sql.reduce((sum,r)=>sum+r[field],0),label+" "+metric);
        for (const day of row.daily) {
          const expected=sql.find(r=>r.date===day.date);
          assertMetricEqual(day.metrics[metric].value,expected?expected[field]:null,label+" "+day.date+" "+metric);
        }
      }
    }
    // Local preview is restricted to the approved selection, not a copy of all accounts.
    options.products=options.products.filter(row=>row.id===1);
    options.ownAccounts=options.ownAccounts.filter(row=>row.id===7);
    options.competitors=options.competitors.filter(row=>row.targetId===7);
    process.stdout.write(JSON.stringify({capturedAt:new Date().toISOString(),scope,options,overview,
      audit:{defaultTransactionReadOnly:true,stableOverviewRecheck:true,numericTolerance:1e-7,independentSql:{own,peer}}}));
  } finally {
    if(server) {server.closeAllConnections(); await new Promise(resolve=>server.close(resolve));}
    await pool.end();
  }
}
main().catch(error=>{console.error(error.name+": "+(error.code==="ERR_ASSERTION"?error.message:error.code||"READ_FAILED"));process.exitCode=1;});
