const test = require("node:test");
const assert = require("node:assert/strict");
const fixture = require("./fixtures/account-benchmark/water-pump.json");
const { normalizeBenchmarkScope, buildAccountBenchmark } = require("../src/domain/account-benchmark");

function input() {
  return {
    scope: { productId: 1, ownAccountId: 7, competitorTargetIds: [7], startDate: "2026-09-09", endDate: "2026-09-15" },
    periods: [{accountId: 7, productId: 1, startDate: "2026-06-01", endDate: null}],
    ownSheets: fixture.own.map(([id,business_date,start_minute,end_minute,v,b,g,r,s,vr,br]) => ({
      id, business_date, start_minute, end_minute, account_id: 7,
      status: "completed", occurrence_state: "recorded", has_actual_input: true,
      final_metrics: {cumulativeViewers:{value:v,raw:vr}, dealPeople:{value:b,raw:br},
        liveRevenue:{value:g}, refundAmount:{value:r}, qianchuanSpend:{value:s}},
    })),
    competitors: [{targetId:7, profileUid:"fixture-peer-profile", sessions: fixture.peer.map(([id,live_started_at,duration_seconds,viewers,transaction_users,vr]) => ({
      id, profile_uid:"fixture-peer-profile",live_started_at,duration_seconds,
      viewers:String(viewers), transaction_users:String(transaction_users),
      raw_row:{rowByHeader:{"观看人数":vr,"成交人数":String(transaction_users)}},
    }))}],
  };
}
const round = value => Math.round((value + Number.EPSILON) * 10000) / 10000;

function multiInput(viewMode="combined") {
  // Synthetic second account, not a claimed production sample.
  const source=input();
  source.scope={...source.scope,ownAccountId:undefined,ownAccountIds:[7,8],viewMode};
  source.periods.push({accountId:8,productId:1,startDate:"2026-06-01",endDate:null});
  source.ownSheets=[7,8].map((account_id,index)=>({id:99001+index,account_id,business_date:"2026-09-09",
    status:"completed",occurrence_state:"recorded",has_actual_input:true,start_minute:180,end_minute:index?300:240,
    final_metrics:{cumulativeViewers:{value:index?300:100,raw:index?"300":"100"},dealPeople:{value:index?30:20,raw:index?"30":"20"},
      liveRevenue:{value:index?600:200},refundAmount:{value:index?60:0},qianchuanSpend:{value:index?200:20}}}));
  return source;
}
test("multi scope is stable, legacy single links remain valid, contradictory parameters fail",()=>{
  const scope=normalizeBenchmarkScope(multiInput().scope);
  assert.deepEqual(normalizeBenchmarkScope(scope),scope);
  assert.deepEqual(normalizeBenchmarkScope({...scope,ownAccountIds:"8,7,8"}).ownAccountIds,[7,8]);
  assert.deepEqual(normalizeBenchmarkScope(input().scope).ownAccountIds,[7]);
  for(const extra of [{ownAccountId:7},{baselineAccountId:9},{viewMode:"other"},{ownAccountIds:[]},
    {ownAccountIds:Array.from({length:51},(_,i)=>i+1)}]) assert.throws(()=>normalizeBenchmarkScope({...multiInput().scope,...extra}));
});
test("combined counts overlapping DIFFERENT accounts as account-hours and recalculates ratios",()=>{
  const data=buildAccountBenchmark(multiInput());
  assert.equal(data.own.period.coverage.overlapping,false);
  assert.equal(data.own.period.metrics.durationSeconds.value,10800);
  assert.equal(data.own.period.metrics.viewers.value,400);
  assert.equal(data.own.period.metrics.buyers.value,50);
  assert.equal(data.own.period.metrics.buyersPerHour.value,16.6667);
  assert.equal(data.own.period.metrics.viewConversionRate.value,12.5);
  assert.equal(data.own.period.business.returnRate.value,7.5);
  assert.equal(data.own.period.business.paymentRoi.value,3.6364);
  assert.deepEqual(data.own.evidence.map(r=>r.accountId),[7,8]);
});
test("separate mode switches one explicit baseline without changing independent rows or totals",()=>{
  const source=multiInput("separate"),first=buildAccountBenchmark(source);
  const next=buildAccountBenchmark({...source,scope:{...source.scope,baselineAccountId:8}});
  assert.equal(first.own.accountId,7);assert.equal(next.own.accountId,8);
  assert.deepEqual(first.ownAccounts,next.ownAccounts);assert.deepEqual(first.ownSummary,next.ownSummary);
  assert.equal(first.competitors[0].differences.buyers.value-next.competitors[0].differences.buyers.value,10);
});
test("missing selected account is partial, not zero; valid separate account stays usable",()=>{
  const source=multiInput();source.ownSheets.pop();
  const data=buildAccountBenchmark(source);
  assert.equal(data.own.status,"partial");assert.deepEqual(data.own.period.coverage.missingAccountIds,[8]);
  assert.equal(data.own.period.metrics.buyers.value,null);assert.equal(data.own.period.metrics.buyers.partialValue,20);
  assert.equal(data.own.period.metrics.buyersPerHour.value,null);
  assert.equal(data.competitors[0].differences.buyers.reason,"incomplete_scope");
  assert.equal(data.ownAccounts[0].status,"success");assert.equal(data.ownAccounts[1].status,"empty");
});
test("combined mode still rejects overlaps within ONE account and duplicate source identities",()=>{
  const source=multiInput();source.ownSheets.push({...source.ownSheets[0],id:99003});
  const data=buildAccountBenchmark(source);
  assert.equal(data.own.period.coverage.overlapping,true);assert.equal(data.own.period.metrics.buyers.value,null);
  const conflict=multiInput();conflict.ownSheets[1].id=conflict.ownSheets[0].id;
  assert.throws(()=>buildAccountBenchmark(conflict),e=>e.code==="SOURCE_ID_CONFLICT");
});

test("scope validates real dates, safe IDs, inclusive 31 days and distinct peer count", () => {
  assert.deepEqual(normalizeBenchmarkScope({...input().scope,competitorTargetIds:"7,7,8"}).competitorTargetIds,[7,8]);
  for (const change of [
    {startDate:"2026-02-30"},{startDate:"2026-10-01"},{startDate:"2026-08-01"},
    {ownAccountId:true},{productId:"9007199254740993"},{competitorTargetIds:[]},
    {competitorTargetIds:[1,2,3,4,5,6]},{competitorTargetIds:"7,,8"},
  ]) assert.throws(()=>normalizeBenchmarkScope({...input().scope,...change}),e=>e.status===400);
  assert.equal(normalizeBenchmarkScope({...input().scope,startDate:"2026-09-01",endDate:"2026-10-01"}).dates.length,31);
});

test("real water pump daily values match independent production SQL, not cumulative raw", () => {
  const source=input(), original=JSON.stringify(source), result=buildAccountBenchmark(source);
  assert.equal(JSON.stringify(source),original);
  assert.equal(result.own.period.coverage.includedSources,24);
  for (const [date,count,minutes,v,b,revenue,refunds,spend] of fixture.expectedOwnDaily) {
    const day=result.own.daily.find(row=>row.date===date);
    assert.equal(day.coverage.includedSources,count);
    assert.equal(day.metrics.durationSeconds.value,minutes*60);
    assert.equal(day.metrics.viewers.value,v);
    assert.equal(day.metrics.buyers.value,b);
    assert.equal(day.business.liveRevenue.value,revenue);
    assert.equal(day.business.netRevenue.value,round(revenue-refunds));
    assert.equal(day.business.paymentRoi.value,round(revenue/spend));
    assert.equal(day.metrics.buyersPerHour.value,round(b/(minutes/60)));
  }
  const evidence=result.own.evidence.find(row=>row.sourceId===1297);
  assert.equal(evidence.metrics.viewers.value,150);
  assert.equal(evidence.metrics.viewers.raw,"1,209");
  assert.equal(evidence.metrics.buyers.value,1);
  assert.equal(result.own.evidence.find(row=>row.sourceId===1323).durationSeconds,14400);
});

test("peer daily values use Shanghai dates and real duration seconds", () => {
  const peer=buildAccountBenchmark(input()).competitors[0];
  for(const [date,count,seconds,v,b] of fixture.expectedPeerDaily) {
    const day=peer.daily.find(row=>row.date===date);
    assert.equal(day.coverage.includedSources,count);
    assert.equal(day.metrics.durationSeconds.value,seconds);
    assert.equal(day.metrics.viewers.value,v);
    assert.equal(day.metrics.buyers.value,b);
    assert.equal(day.metrics.buyersPerHour.value,round(b/(seconds/3600)));
  }
  assert.equal(peer.evidence[0].date,"2026-09-09");
  assert.equal(peer.period.coverage.includedSources,14);
  assert.equal(peer.period.business,undefined);
});

test("period sums daily counters and recomputes ratios, excluding incompatible metrics", () => {
  const result=buildAccountBenchmark(input());
  for(const row of [result.own,...result.competitors]) {
    for(const key of ["viewers","buyers","durationSeconds"]) {
      assert.equal(row.period.metrics[key].value,round(row.daily.reduce((s,d)=>s+d.metrics[key].value,0)));
    }
    const m=row.period.metrics;
    assert.equal(m.viewConversionRate.value,round(m.buyers.value/m.viewers.value*100));
    assert.equal(Object.hasOwn(m,"exposureEntryRate"),false);
    assert.equal(Object.hasOwn(m,"onlineViewers"),false);
  }
});

test("rounded or unknown precision never produces an exact comparison delta", () => {
  const result=buildAccountBenchmark(input()), peer=result.competitors[0];
  assert.equal(peer.period.metrics.viewers.precision,"rounded");
  assert.equal(peer.differences.viewers.value,null);
  assert.equal(peer.differences.viewers.reason,"source_precision");
  assert.equal(peer.differences.viewConversionRate.value,null);
  assert.equal(peer.differences.buyers.value,peer.period.metrics.buyers.value-result.own.period.metrics.buyers.value);
  const source=input();
  delete source.competitors[0].sessions[0].raw_row;
  assert.equal(buildAccountBenchmark(source).competitors[0].differences.buyers.reason,"source_precision");
});

test("missing native fields do not fall back to cumulative normalized or another source", () => {
  const source=input();
  source.ownSheets[0].final_metrics.dealPeople={value:null};
  source.ownSheets[0].normalized_metrics={dealPeople:{value:999}};
  source.ownSheets[0].qianchuan_metrics={dealPeople:{value:888}};
  const result=buildAccountBenchmark(source);
  assert.equal(result.own.period.metrics.buyers.value,null);
  assert.equal(result.own.period.metrics.buyers.completeness,"partial");
  assert.equal(result.own.period.metrics.buyers.partialValue,272);
  assert.equal(result.own.period.metrics.buyersPerHour.value,null);
  assert.equal(result.competitors[0].differences.buyers.value,null);
});

test("missing day is a gap; zero buyers is real and zero denominators are explicit", () => {
  const source=input();
  source.ownSheets=source.ownSheets.slice(0,1);
  source.ownSheets[0].final_metrics.dealPeople={value:0,raw:"0"};
  source.ownSheets[0].final_metrics.cumulativeViewers={value:0,raw:"0"};
  const result=buildAccountBenchmark(source);
  assert.equal(result.own.daily[1].metrics.buyers.value,null);
  assert.equal(result.own.period.metrics.buyers.value,0);
  assert.equal(result.own.period.metrics.viewConversionRate.calculationState.reasonCode,"zero_denominator");
  assert.equal(result.competitors[0].differences.buyers.relativePercent,null);
  assert.equal(result.competitors[0].differences.buyers.relativeReason,"zero_baseline");
});

test("duplicate IDs count once, conflicting rows with one ID fail explicitly", () => {
  const source=input();
  source.ownSheets.push(structuredClone(source.ownSheets[0]));
  source.competitors[0].sessions.push(structuredClone(source.competitors[0].sessions[0]));
  assert.equal(buildAccountBenchmark(source).own.period.coverage.includedSources,24);
  source.ownSheets.at(-1).final_metrics.dealPeople.value=999;
  assert.throws(()=>buildAccountBenchmark(source),e=>e.code==="SOURCE_ID_CONFLICT");
});

test("equivalent source objects deduplicate regardless of property insertion order", () => {
  const source=input();
  const duplicate=Object.fromEntries(Object.entries(structuredClone(source.ownSheets[0])).reverse());
  source.ownSheets.push(duplicate);
  assert.equal(buildAccountBenchmark(source).own.period.coverage.includedSources,24);
});

test("stable identity, business-date product periods and range fence exclude other records", () => {
  const source=input();
  source.ownSheets.push({...structuredClone(source.ownSheets[0]),id:999,account_id:9,account_name:"水泵小号"});
  source.ownSheets.push({...structuredClone(source.ownSheets[0]),id:998,business_date:"2026-09-08"});
  source.periods=[{accountId:7,productId:1,startDate:"2026-06-01",endDate:"2026-09-09"},
    {accountId:7,productId:2,startDate:"2026-09-10",endDate:null}];
  const result=buildAccountBenchmark(source);
  assert.equal(result.own.period.metrics.buyers.value,30);
  assert.equal(result.own.evidence.some(e=>e.sourceId===999),false);
  assert.equal(result.own.evidence.find(e=>e.sourceId===998).inScope,false);
});

test("cross-midnight values remain on own business date and peer start day", () => {
  const source=input();
  source.ownSheets=source.ownSheets.slice(0,1);
  source.ownSheets[0].start_minute=1380;
  source.ownSheets[0].end_minute=1560;
  source.competitors[0].sessions=source.competitors[0].sessions.slice(0,1);
  Object.assign(source.competitors[0].sessions[0],{live_started_at:"2026-09-09T23:00:00+08:00",duration_seconds:10800});
  const result=buildAccountBenchmark(source);
  assert.equal(result.own.daily[0].metrics.durationSeconds.value,10800);
  assert.equal(result.own.daily[1].metrics.durationSeconds.value,null);
  assert.equal(result.competitors[0].daily[0].metrics.buyers.value,45);
  assert.equal(result.competitors[0].daily[1].metrics.buyers.value,null);
});

test("null time is not midnight; same-account overlap prevents misleading totals", () => {
  const missing=input();
  missing.ownSheets[0].start_minute=null;
  let result=buildAccountBenchmark(missing);
  assert.equal(result.own.period.metrics.durationSeconds.value,null);
  assert.equal(result.own.period.metrics.buyers.value,302);
  const overlapping=input();
  overlapping.ownSheets[2].start_minute=590;
  result=buildAccountBenchmark(overlapping);
  assert.equal(result.own.period.metrics.durationSeconds.value,null);
  assert.equal(result.own.period.metrics.buyers.value,null);
  assert.equal(result.own.period.metrics.buyers.calculationState.reasonCode,"overlapping_intervals");
});

test("range strings and invalid numeric primitives are not precise people counts", () => {
  for(const value of [null,"",true,{},-1,Infinity,"12junk"]) {
    const source=input();
    source.competitors[0].sessions[0].viewers=value;
    assert.equal(buildAccountBenchmark(source).competitors[0].period.metrics.viewers.value,null);
  }
  const source=input();
  source.competitors[0].sessions[0].raw_row.rowByHeader["成交人数"]="10-20";
  assert.equal(buildAccountBenchmark(source).competitors[0].period.metrics.buyers.value,null);
  assert.equal(buildAccountBenchmark(source).competitors[0].evidence[0].metrics.buyers.precision,"interval");
});

test("target profile association is explicit; no profile fallback or unzoned start timestamp", () => {
  const source=input();
  source.competitors[0].sessions[0].profile_uid="other-profile";
  assert.throws(()=>buildAccountBenchmark(source),e=>e.code==="PROFILE_SOURCE_MISMATCH");
  source.competitors[0].profileUid=null;
  source.competitors[0].sessions=[];
  assert.equal(buildAccountBenchmark(source).competitors[0].status,"unavailable");
  const malformed=input();
  malformed.competitors[0].sessions[0].live_started_at="2026-09-09 03:49:03";
  assert.throws(()=>buildAccountBenchmark(malformed),e=>e.code==="INVALID_SOURCE_TIME");
});

test("pending rows remain coverage evidence and cannot authorize complete comparison", () => {
  const source=input();
  source.ownSheets[0].status="pending";
  const result=buildAccountBenchmark(source);
  assert.equal(result.own.period.coverage.excludedSources,1);
  assert.equal(result.own.period.metrics.buyers.value,272);
  assert.equal(result.competitors[0].differences.buyers.reason,"incomplete_scope");
});

test("missing common fields are partial, all pending is partial rather than an empty source", () => {
  const source=input();
  source.competitors[0].sessions[0].transaction_users=null;
  assert.equal(buildAccountBenchmark(source).competitors[0].status,"partial");
  source.ownSheets.forEach(row=>{row.status="pending";});
  assert.equal(buildAccountBenchmark(source).own.status,"partial");
});

test("a null final metric and an invalid denominator never become numeric zero", () => {
  const source=input();
  source.ownSheets[0].final_metrics.dealPeople=null;
  source.ownSheets[0].final_metrics.qianchuanSpend={value:""};
  const result=buildAccountBenchmark(source);
  assert.equal(result.own.period.metrics.buyers.value,null);
  assert.equal(result.own.period.business.paymentRoi.value,null);
  assert.equal(result.own.period.business.paymentRoi.calculationState.reasonCode,"missing_dependency");
});

test("Date object own business dates use Shanghai; account mapping conflict is not a valid baseline", () => {
  const source=input();
  source.ownSheets[0].business_date=new Date("2026-09-08T16:00:00Z");
  assert.equal(buildAccountBenchmark(source).own.evidence[0].date,"2026-09-09");
  source.ownSheets[0].mapped_live_account_id=9;
  const result=buildAccountBenchmark(source);
  assert.equal(result.own.period.metrics.buyers.value,272);
  assert.equal(result.own.status,"partial");
  assert.equal(result.competitors[0].differences.buyers.reason,"incomplete_scope");
});

test("peer interval evidence survives and entirely missing own data does not erase peers", () => {
  const source=input();
  source.ownSheets=[];
  const result=buildAccountBenchmark(source);
  assert.equal(result.own.status,"empty");
  assert.equal(result.competitors[0].period.metrics.buyers.value,1137);
  assert.equal(result.competitors[0].differences.buyers.value,null);
  assert.equal(result.own.period.metrics.durationSeconds.value,null);
});

test("finite aggregates cannot escape as Infinity/NaN in JSON and missing peers fail", () => {
  const source=input();
  source.ownSheets[0].final_metrics.dealPeople={value:Number.MAX_VALUE,raw:"999"};
  const result=buildAccountBenchmark(source);
  assert.equal(result.own.period.metrics.buyers.value,null);
  assert.equal(JSON.stringify(result).includes("Infinity"),false);
  source.competitors=[];
  assert.throws(()=>buildAccountBenchmark(source),e=>e.code==="TARGET_SCOPE_MISMATCH");
});
