const test=require("node:test");
const assert=require("node:assert/strict");
const {pathToFileURL}=require("node:url");
const path=require("node:path");
const {sourceMetricEvidence,sourceMetricDependencies,aggregateSourceMetricsWithQuality}=require("../src/domain/comparison/source-metric-contracts");
const load=()=>import(pathToFileURL(path.resolve(__dirname,"../frontend/dashboard/src/streamer-comparison/performanceModel.js")).href);

for(const source of ["live","qianchuan"])test(source+": evidence dependencies cover every supported aggregate without cross-source fill",()=>{
  const deps=sourceMetricDependencies(source);
  const metrics=aggregateSourceMetricsWithQuality(source,[]).metrics;
  for(const key of Object.keys(metrics))assert.ok(Array.isArray(deps[key]),key);
  if(source==="live")assert.deepEqual(deps.hourlyNetRevenue,["liveRevenue","refundAmount","durationMinutes"]);
  else assert.deepEqual(deps.qianchuanHourlyNetRevenue,["qianchuanNetRevenue","durationMinutes"]);
  const evidence=sourceMetricEvidence(source,{startMinute:0,endMinute:60,finalMetrics:{refundAmount:0,qianchuanSpend:0}});
  assert.equal(evidence.durationMissing,false);
  assert.equal(evidence.missingFields.includes("qianchuanSpend"),false);
  if(source==="live")assert.equal(evidence.missingFields.includes("refundAmount"),false);
  else assert.ok(evidence.missingFields.every(k=>k.startsWith("qianchuan")));
});
test("invalid fields and unknown time are missing; finite numeric zero is not",()=>{
  for(const invalid of [null,undefined,false,true,"", "  ",NaN,Infinity]) {
    const evidence=sourceMetricEvidence("live",{startMinute:invalid,endMinute:60,finalMetrics:{refundAmount:invalid}});
    assert.equal(evidence.durationMissing,true);
    assert.ok(evidence.missingFields.includes("refundAmount"));
  }
  assert.equal(sourceMetricEvidence("live",{startMinute:"0",endMinute:"60",finalMetrics:{refundAmount:"0"}}).missingFields.includes("refundAmount"),false);
});
test("detail removes redundant account table but retains metrics, funnel and account-labelled source links",()=>{
  const code=require("node:fs").readFileSync(path.resolve(__dirname,"../frontend/dashboard/src/streamer-comparison/PerformanceDetail.jsx"),"utf8");
  assert.doesNotMatch(code,/performance-accounts|按账号核对|performanceAccountColumns/);
  assert.match(code,/<PerformanceFunnel/);
  assert.match(code,/完整指标对比/);
  assert.match(code,/<PerformanceSources key=/);
  assert.match(code,/label:"账号 \/ 主播"/);
  assert.match(code,/<details className="performance-sources"/);
  assert.match(code,/target="_blank"/);
});
test("missing drilldown matches metric, period and confirmed source IDs; zero denominator adds no fake missing source",async()=>{
  const m=await load();
  const data={metricDependencies:sourceMetricDependencies("live"),evidenceById:{
    "live:1":{sourceSheetId:1,missingFields:["refundAmount"],durationMissing:false},
    "live:2":{sourceSheetId:2,missingFields:["dealPeople"],durationMissing:true},
    "live:3":{sourceSheetId:3,missingFields:["refundAmount"],durationMissing:false},
    "live:4":{sourceSheetId:4,missingFields:[],durationMissing:false},
  }};
  const period={statisticEvidenceIds:["live:1","live:2","live:1"],evidenceIds:["live:1","live:2","live:3"]};
  assert.deepEqual(m.performanceMissingEvidence(data,period,"netRevenue").map(x=>x.sourceSheetId),[1]);
  assert.deepEqual(m.performanceMissingEvidence(data,period,"hourlyNetRevenue").map(x=>x.sourceSheetId),[1,2]);
  assert.deepEqual(m.performanceMissingEvidence(data,{statisticEvidenceIds:["live:4"]},"paymentRoi"),[]);
  assert.deepEqual(m.performanceMissingEvidence(data,null,"netRevenue"),[]);
});

test("detail includes every server metric, including one-hour refund orders, without duplicate rows",async()=>{
  const m=await load();
  for(const source of ["live","qianchuan"]){
    const rows=m.performanceDetailMetrics(source);
    const keys=rows.map(row=>row.key);
    assert.equal(new Set(keys).size,keys.length);
    assert.deepEqual([...keys].sort(),[...Object.keys(aggregateSourceMetricsWithQuality(source,[]).metrics),"durationMinutes","effectiveDays"].sort());
    assert.equal(rows.filter(row=>row.startsGroup).length,5);
  }
});
test("funnel uses only source-owned stages and server rates; missing values and zero remain distinct",async()=>{
  const m=await load();
  const live=m.performanceFunnelPaths("live");
  assert.deepEqual(live[0].stages.map(stage=>stage.key),["exposureCount","cumulativeViewers","dealPeople"]);
  const qian=m.performanceFunnelPaths("qianchuan");
  assert.equal(qian.length,2);
  for(const path of qian)for(const stage of path.stages)assert.ok(stage.key.startsWith("qianchuan"));
  assert.deepEqual(qian[1].stages.map(stage=>stage.key),["qianchuanProductExposure","qianchuanProductClicks"]);
  const zero={metrics:{exposureCount:{value:0,completeness:"complete"}}};
  assert.equal(m.performanceMetricView(zero,"exposureCount").text,"0");
  assert.equal(m.performanceMetricView({metrics:{}},"exposureCount").text,"—");
  assert.equal(m.performanceMetricView(null,"exposureCount","缺上期数据").status,"缺上期数据");
  assert.throws(()=>m.performanceFunnelPaths("other"),/未知/);
});
