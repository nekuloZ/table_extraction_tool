const test = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { fixture, row } = require("./account-product-scope-service.test");
const { createStreamerComparisonService } = require("../src/services/streamer-comparison-service");
const { createStreamerComparisonRouter } = require("../src/routes/streamer-comparison");
const { createApp } = require("../src/app");
const query = { source: "live", productId: 2, startDate: "2026-09-10", endDate: "2026-09-10" };
const app = service => createApp({ config: { trustProxy: false },
  streamerComparisonRouter: createStreamerComparisonRouter({ service }) });
const path = "/api/streamer-comparison/performance";
const named = (r, id, name = "同名主播") => ({ ...r, actual_streamer_id: id, actual_streamer_name_snapshot: name });

test("performance: one two-period load, full account union and stable identity pairing", async () => {
  const f = fixture({ live: [named(row(1,"2026-09-09",43,1,100),8,"旧名"),
    named(row(2,"2026-09-10",43,1,200),8,"新名"), named(row(3,"2026-09-10",42,2,300),8,"新名")] });
  const invocations = [];
  const service = createStreamerComparisonService({ chainsService: {
    loadScope() { throw Error("must not call loadScope"); },
    async loadScopes(params,ranges) { invocations.push({params,ranges}); return f.service.loadScopes(params,ranges); },
  } });
  const result = await service.getPerformance(query);
  assert.equal(invocations.length,1);
  assert.equal(invocations[0].ranges.length,2);
  assert.equal(invocations[0].ranges[1].startDate,"2026-09-09");
  assert.equal(result.scope.productId,2);
  assert.equal(result.scope.comparisonBasis,"previous_equal_calendar_period");
  assert.equal(result.streamers.length,1);
  const host = result.streamers[0];
  assert.equal(host.name,"新名");
  assert.equal(host.current.metrics.netRevenue.value,480);
  assert.equal(host.baseline.metrics.netRevenue.value,90);
  assert.equal(host.current.effectiveDays,1);
  assert.equal(host.compositionChanged,true);
  const accounts = result.accountBreakdowns[8];
  assert.equal(accounts.length,2);
  assert.equal(accounts.find(r=>r.accountId===43).availability,"available");
  assert.equal(accounts.find(r=>r.accountId===42).availability,"missing_baseline");
  assert.equal(accounts.find(r=>r.accountId===42).comparisonMetrics.netRevenue.changeRate,null);
  assert.deepEqual(Object.keys(result.evidenceById).sort(),["live:1","live:2","live:3"]);
  assert.equal(result.evidenceById["live:1"].hostName,"旧名");
  assert.deepEqual(f.calls,["connect","BEGIN","SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY",
    "products","periods","evidence","live","evidence","live","COMMIT","release"]);
});

test("performance: more than four people and same names do not cap or merge IDs", async () => {
  const live = Array.from({length:6},(_,i)=>named(row(i+1,"2026-09-10",43,i+1),i+1));
  const f = fixture({live});
  const result = await f.streamers.getPerformance(query);
  assert.deepEqual(result.streamers.map(r=>r.streamerId).sort((a,b)=>a-b),[1,2,3,4,5,6]);
  assert.equal(f.calls.filter(x=>x==="connect").length,1);
  assert.equal(f.calls.filter(x=>x==="live").length,2);
});

test("performance: partial values survive all layers but never produce changes", async () => {
  const live = [row(1,"2026-09-09",43,1,1000),row(2,"2026-09-10",43,1,1000),
    {...row(3,"2026-09-10",43,2,1000), final_metrics:{liveRevenue:{value:1000}}}];
  const result = await fixture({live}).streamers.getPerformance(query);
  for (const r of [result.streamers[0],result.accountBreakdowns[8][0]]) {
    assert.equal(r.current.metrics.netRevenue.value,null);
    assert.equal(r.current.metrics.netRevenue.partialValue,990);
    assert.deepEqual(r.current.metrics.netRevenue.coverage,{validSources:1,expectedSources:2});
    assert.equal(r.current.metrics.hourlyNetRevenue.value,null);
    assert.equal(r.comparisonMetrics.netRevenue.delta,null);
    assert.equal(r.comparisonMetrics.netRevenue.changeRate,null);
    assert.equal(r.current.evidenceIds.length,2);
  }
  assert.equal(result.periodCoverage.current.included,2);
  assert.ok(result.evidenceById["live:3"].missingFields.includes("refundAmount"));
  assert.equal(result.evidenceById["live:2"].missingFields.includes("refundAmount"),false);
  assert.deepEqual(result.metricDependencies.hourlyNetRevenue,["liveRevenue","refundAmount","durationMinutes"]);
});

test("performance: missing-current, missing-baseline, zero baseline and pending remain distinct", async () => {
  const live = [named(row(1,"2026-09-09",43,1,100),1),
    named(row(2,"2026-09-10",43,2,200),2),
    named({...row(3,"2026-09-09",43,3,10)},3),
    named(row(4,"2026-09-10",43,4,110),3),
    named({...row(5,"2026-09-10",43,5),status:"pending"},4)];
  const result = await fixture({live}).streamers.getPerformance(query);
  const byId = new Map(result.streamers.map(r=>[r.streamerId,r]));
  assert.equal(byId.get(1).availability,"missing_current");
  assert.equal(byId.get(1).current,null);
  assert.equal(byId.get(2).availability,"missing_baseline");
  assert.equal(byId.get(3).comparisonMetrics.netRevenue.delta,100);
  assert.equal(byId.get(3).comparisonMetrics.netRevenue.changeRate,null);
  assert.equal(byId.get(4).current.effectiveDays,0);
  assert.equal(byId.get(4).current.metrics.netRevenue.value,null);
  assert.equal(byId.get(4).current.statisticEvidenceIds.length,0);
});

test("performance: qianchuan source and topology identity; missing child has no fabricated link", async () => {
  const live = [row(1,"2026-09-10",43),row(2,"2026-09-10",42,2)];
  const qianchuan = [{...live[0],id:101,live_data_sheet_id:1,actual_streamer_id:99,
    final_metrics:{qianchuanNetRevenue:{value:40},liveRevenue:{value:99999}}}];
  const result = await fixture({live,qianchuan}).streamers.getPerformance({...query,source:"qianchuan"});
  const host = result.streamers[0];
  assert.equal(host.streamerId,8);
  assert.equal(host.current.metrics.qianchuanNetRevenue.value,40);
  assert.equal(host.current.metrics.liveRevenue,undefined);
  assert.deepEqual(host.current.evidenceIds,["qianchuan:101"]);
  assert.deepEqual(host.current.missingSourceTopologyIds,[2]);
  assert.equal(result.evidenceById["qianchuan:101"].streamerId,8);
  assert.equal(result.evidenceById["qianchuan:101"].topologyLiveSheetId,1);
  assert.equal(result.periodCoverage.current.missing_source,1);
  assert.equal(result.accountBreakdowns[8].length,2);
});

test("performance: unknown host is separate and compact evidence omits metric/screenshot payloads", async () => {
  const source = named({...row(1,"2026-09-10",43),screenshots:[{secret:"not for response"}]},null);
  const result = await fixture({live:[source]}).streamers.getPerformance(query);
  assert.equal(result.streamers.length,0);
  assert.deepEqual(result.identityUnresolved.current.evidenceIds,["live:1"]);
  assert.equal(result.identityUnresolved.current.coverage.identity_unresolved,1);
  assert.equal(result.evidenceById["live:1"].streamerId,null);
  assert.doesNotMatch(JSON.stringify(result),/screenshots|final_metrics|not for response/);
});

test("performance: empty is 200; missing product 404; reader absent 503; errors rollback", async () => {
  const empty = await request(app(fixture({live:[]}).streamers)).get(path).query(query);
  assert.equal(empty.status,200);
  assert.deepEqual(empty.body.data.streamers,[]);
  assert.deepEqual(empty.body.data.accountBreakdowns,{});
  assert.deepEqual(empty.body.data.evidenceById,{});
  assert.equal((await request(app(fixture().streamers)).get(path).query({...query,productId:999})).status,404);
  assert.equal((await request(app(null)).get(path).query(query)).status,503);
  assert.equal((await request(app({})).get(path).query(query)).status,503);
  const broken = fixture({fail:true});
  await assert.rejects(broken.streamers.getPerformance(query),/read failed/);
  assert.deepEqual(broken.calls.slice(-2),["ROLLBACK","release"]);
  const unavailable = createStreamerComparisonService({chainsService:{loadScope(){},loadScopes(){throw Object.assign(Error("reader absent"),{status:503});}}});
  assert.equal((await request(app(unavailable)).get(path).query(query)).status,503);
});

for (const params of [
  {}, {...query,source:"other"}, {...query,productId:"all"}, {...query,productId:null}, {...query,productId:[2]},
  {...query,startDate:["2026-09-10"]}, {...query,endDate:"2026-02-30"},
  {...query,startDate:"2026-09-11"}, {...query,startDate:"2026-08-01"},
  ...[0,-1,"",true,[42],"1.2","all","9007199254740992"].map(accountId=>({...query,accountId})),
  ...["mode","streamerIds","focusStreamerId","roomId","accountName","timeStartMinute","baselineStartDate","unexpected"]
    .map(key=>({...query,[key]:"1"})),
]) {
  test("performance rejects unsupported/malformed params: "+JSON.stringify(params), async () => {
    const f = fixture();
    await assert.rejects(f.streamers.getPerformance(params),e=>e.status===400);
    assert.deepEqual(f.calls,[]);
    // A one-element array serializes as a valid scalar; send repeated keys to exercise HTTP arrays.
    const httpParams = Object.fromEntries(Object.entries(params).map(([key,value]) =>
      [key, Array.isArray(value) ? [value[0],value[0]] : value]));
    const response = await request(app(f.streamers)).get(path).query(httpParams);
    assert.equal(response.status,400);
  });
}

test("performance route passes unknown parameters to strict validation, never strips them", async () => {
  const calls = [];
  const response = await request(app({async getPerformance(params){calls.push(params);return {version:1};}}))
    .get(path).query({...query,accountId:42});
  assert.equal(response.status,200);
  assert.equal(calls[0].accountId,"42");
  const actual = await request(app(fixture().streamers)).get(path).query({...query,accountId:42});
  assert.equal(actual.status,200);
  assert.equal(actual.body.data.scope.accountId,42);
  assert.equal(actual.headers["cache-control"],"no-store");
});

test("performance account filter scopes both periods, all metrics and evidence without shrinking options", async()=>{
  const live=[
    named(row(1,"2026-09-09",43,1,100),8),
    named(row(2,"2026-09-10",43,1,200),8),
    named(row(3,"2026-09-10",42,2,300),8),
    named(row(4,"2026-09-10",42,3,400),9),
  ];
  const f=fixture({live});
  const full=await f.streamers.getPerformance(query);
  f.calls.length=0;
  const selected=await f.streamers.getPerformance({...query,accountId:"43"});
  assert.deepEqual(selected.accountOptions,full.accountOptions);
  assert.deepEqual(selected.streamers.map(row=>row.streamerId),[8]);
  const expected=full.accountBreakdowns[8].find(row=>row.accountId===43);
  assert.deepEqual(selected.streamers[0].current,expected.current);
  assert.deepEqual(selected.streamers[0].baseline,expected.baseline);
  assert.deepEqual(selected.streamers[0].comparisonMetrics,expected.comparisonMetrics);
  assert.deepEqual(Object.keys(selected.evidenceById).sort(),["live:1","live:2"]);
  assert.equal(selected.periodCoverage.current.included,1);
  assert.equal(selected.periodCoverage.baseline.included,1);
  assert.equal(selected.accountBreakdowns[8].length,1);
  assert.equal(f.calls.filter(x=>x==="connect").length,1);
  assert.equal(f.calls.filter(x=>x==="live").length,2);
  const empty=await f.streamers.getPerformance({...query,accountId:999});
  assert.deepEqual(empty.streamers,[]);
  assert.deepEqual(empty.evidenceById,{});
  assert.equal(empty.scope.accountId,999);
  assert.deepEqual(empty.accountOptions,full.accountOptions);
  const onlyCurrent=await f.streamers.getPerformance({...query,accountId:42});
  assert.equal(onlyCurrent.streamers[0].baseline,null);
  assert.equal(onlyCurrent.accountOptions.find(a=>a.id===42).baseline,false);
});

test("performance qianchuan account filter preserves missing-source and does not leak live metrics", async()=>{
  const live=[row(1,"2026-09-10",43),row(2,"2026-09-10",42,2)];
  const qianchuan=[{...live[0],id:101,live_data_sheet_id:1,final_metrics:{qianchuanNetRevenue:{value:40}}}];
  const service=fixture({live,qianchuan}).streamers;
  const selected=await service.getPerformance({...query,source:"qianchuan",accountId:43});
  assert.equal(selected.streamers[0].current.metrics.qianchuanNetRevenue.value,40);
  assert.equal(selected.streamers[0].current.metrics.liveRevenue,undefined);
  assert.equal(selected.periodCoverage.current.missing_source,0);
  const missing=await service.getPerformance({...query,source:"qianchuan",accountId:42});
  assert.equal(missing.periodCoverage.current.missing_source,1);
  assert.deepEqual(missing.evidenceById,{});
  assert.deepEqual(missing.accountOptions,selected.accountOptions);
});

test("performance: incomplete snapshots and connection failures never yield partial success", async () => {
  for (const scopes of [null, [], [{data:{accounts:[]},sourceSheets:[]}], [{data:{accounts:[]}},{}]]) {
    const service = createStreamerComparisonService({chainsService:{loadScope(){},async loadScopes(){return scopes;}}});
    assert.equal((await request(app(service)).get(path).query(query)).status,503);
  }
  const service = createStreamerComparisonService({chainsService:{loadScope(){},async loadScopes(){throw Error("connect failed");}}});
  await assert.rejects(service.getPerformance(query),/connect failed/);
});

test("performance: unknown account IDs never align by name; snapshot inputs remain unchanged", async () => {
  const scopes = await fixture({live:[row(1,"2026-09-09",43),row(2,"2026-09-10",43)]}).service
    .loadScopes(query,[{startDate:query.startDate,endDate:query.endDate},{startDate:"2026-09-09",endDate:"2026-09-09"}]);
  // Exercise the projection boundary without claiming an unknown account has a resolvable product.
  for (const scope of scopes) for (const account of scope.data.accounts) for (const date of account.dates)
    for (const chain of date.chains) for (const segment of chain.segments) segment.accountId = null;
  const before = JSON.stringify(scopes);
  const service = createStreamerComparisonService({chainsService:{loadScope(){},async loadScopes(){return scopes;}}});
  const result = await service.getPerformance(query);
  assert.equal(JSON.stringify(scopes),before);
  assert.equal(result.streamers[0].compositionChanged,null);
  assert.equal(result.streamers[0].accountIdentityUnresolved,true);
  assert.equal(result.accountBreakdowns[8].length,2);
  for (const account of result.accountBreakdowns[8]) {
    assert.equal(account.alignmentStatus,"identity_unresolved");
    assert.notEqual(account.availability,"available");
    assert.equal(account.comparisonMetrics.netRevenue.changeRate,null);
  }
  for (const host of result.streamers) for (const period of [host.current,host.baseline])
    for (const id of period.evidenceIds) assert.ok(result.evidenceById[id]);
});
