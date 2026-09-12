const test = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { normalizeSegmentFilters, segmentFilterReason } = require("../src/domain/comparison/segment-filters");
const { createApp } = require("../src/app");
const { createLiveComparisonRouter } = require("../src/routes/live-comparison");
const { fixture, row } = require("./account-product-scope-service.test");
const query = {source:"live",productId:2,startDate:"2026-09-10",endDate:"2026-09-10",
  baselineStartDate:"2026-09-09",baselineEndDate:"2026-09-09"};
const sorted = values => [...new Set(values)].sort((a,b)=>a-b);
function segments(data) { return data.accounts.flatMap(a=>a.dates.flatMap(d=>d.chains.flatMap(c=>c.segments))); }
function dataset() {
  return ["2026-09-09","2026-09-10"].flatMap((date,i)=>[
    {...row(i*10+1,date,43,1,100),start_minute:540,end_minute:660,actual_streamer_id:8},
    {...row(i*10+2,date,43,1,200),start_minute:660,end_minute:780,actual_streamer_id:9},
    {...row(i*10+3,date,43,1,300),start_minute:780,end_minute:840,actual_streamer_id:8},
    {...row(i*10+4,date,42,2,400),start_minute:600,end_minute:720,actual_streamer_id:8},
  ]);
}
test("filter contract validates missing vs explicit empty, IDs, times and old selector conflicts",()=>{
  assert.equal(normalizeSegmentFilters().active,false);
  assert.deepEqual(normalizeSegmentFilters({accountIds:"43,42,43"}).accountIds,[42,43]);
  assert.deepEqual(normalizeSegmentFilters({streamerIds:[8,"9"]}).streamerIds,[8,9]);
  for (const value of ["",null,[],{},[""],"1,",0,true,"01","-1","1.5","9007199254740992",Array(201).fill(1)]) {
    for(const key of ["accountIds","streamerIds"]) assert.throws(()=>normalizeSegmentFilters({[key]:value}),{status:400});
  }
  for(const params of [{timeStartMinute:600},{timeEndMinute:720},{timeStartMinute:null,timeEndMinute:720},
    {timeStartMinute:720,timeEndMinute:600},{timeStartMinute:600,timeEndMinute:600},
    {timeStartMinute:-1,timeEndMinute:600},{timeStartMinute:0,timeEndMinute:1441},
    {timeStartMinute:"",timeEndMinute:720},{timeStartMinute:0.5,timeEndMinute:1}]) {
    assert.throws(()=>normalizeSegmentFilters(params),{status:400});
  }
  assert.throws(()=>normalizeSegmentFilters({accountIds:"43"},{accountId:42}),{status:400});
  assert.throws(()=>normalizeSegmentFilters({accountIds:"42,43"},{accountId:42}),{status:400});
  assert.throws(()=>normalizeSegmentFilters({accountIds:"43"},{groupKey:"2:account:42"}),{status:400});
  assert.throws(()=>normalizeSegmentFilters({accountIds:"43",accountName:"old"}),{status:400});
  assert.equal(normalizeSegmentFilters({accountIds:"42"},{accountId:42,groupKey:"2:account:42"}).active,true);
});
test("strict time overlap includes full/partial overlap, excludes touching endpoints and unverified time",()=>{
  const filters=normalizeSegmentFilters({timeStartMinute:600,timeEndMinute:720});
  for(const [startMinute,endMinute,expected] of [[540,660,null],[660,780,null],[500,800,null],[610,620,null],
    [500,600,"time_filtered"],[720,800,"time_filtered"],[1380,1500,"time_filtered"]]) {
    assert.equal(segmentFilterReason({startMinute,endMinute,timeEvidenceStatus:"verified"},{},filters),expected);
  }
  assert.equal(segmentFilterReason({startMinute:600,endMinute:720,timeEvidenceStatus:"pending"},{},filters),"time_unverified");
  assert.equal(segmentFilterReason({startMinute:null,endMinute:720,timeEvidenceStatus:"verified"},{},filters),"time_unverified");
  assert.equal(segmentFilterReason({streamerId:null},{accountId:43},normalizeSegmentFilters({streamerIds:"8"})),"streamer_filtered");
  assert.equal(segmentFilterReason({startMinute:1380,endMinute:1500,timeEvidenceStatus:"verified"},{},
    normalizeSegmentFilters({timeStartMinute:1380,timeEndMinute:1440})),null);
});
test("combined filters share source IDs across range, account, chain and host; baseline applies same rules",async()=>{
  const {service}=fixture({live:dataset()});
  const result=await service.getChains({...query,accountIds:"43",streamerIds:"8",timeStartMinute:600,timeEndMinute:720});
  assert.deepEqual(result.sourceSheetIds,[11]);
  assert.deepEqual(result.baseline.sourceSheetIds,[1]);
  for(const scope of [result,result.baseline]) {
    const inScope=segments(scope).filter(s=>s.inScope);
    assert.deepEqual(sorted(inScope.map(s=>s.sourceSheetId)),sorted(scope.sourceSheetIds));
    assert.deepEqual(sorted(scope.summary.accountTotals.flatMap(a=>a.sourceSheetIds)),sorted(scope.sourceSheetIds));
    assert.equal(scope.summary.rangeTotal.metrics.liveRevenue.value,100);
    assert.equal(scope.summary.rangeTotal.durationMinutes,120);
    assert.equal(scope.summary.accountTotals[0].metrics.liveRevenue.value,100);
    const hosts=scope.accounts.flatMap(a=>a.dates.flatMap(d=>d.chains.flatMap(c=>c.hostSessions)));
    assert.deepEqual(sorted(hosts.flatMap(h=>h.sheets.map(s=>s.sourceSheetId))),sorted(scope.sourceSheetIds));
    assert.equal(hosts[0].metrics.liveRevenue.value,100);
  }
  assert.equal(result.comparison.rangeTotal.metrics.liveRevenue.delta,0);
  assert.equal(result.appliedFilters.timeStartMinute,600);
});
test("later host selection keeps earlier chain evidence and never includes its revenue",async()=>{
  const {service}=fixture({live:dataset()});
  const result=await service.getChains({...query,accountIds:"43",streamerIds:"9",timeStartMinute:700,timeEndMinute:710});
  const chain=result.accounts[0].dates[0].chains[0];
  assert.deepEqual(result.sourceSheetIds,[12]);
  assert.ok(chain.segments.some(s=>s.sourceSheetId===11&&!s.inScope));
  assert.equal(chain.metrics.liveRevenue.value,200);
  assert.equal(chain.hostSessions[0].durationMinutes,120);
  assert.ok(chain.hostSessions[0].evidenceSheets.some(s=>s.sourceSheetId===11));
});
test("multi-day groups union to global source IDs and recompute ratio from summed inputs",async()=>{
  const {service}=fixture({live:dataset()});
  const result=await service.getChains({...query,startDate:"2026-09-09",accountIds:"43",streamerIds:"8,9",
    timeStartMinute:600,timeEndMinute:720});
  assert.deepEqual(sorted(result.sourceSheetIds),[1,2,11,12]);
  assert.equal(result.summary.rangeTotal.metrics.liveRevenue.value,600);
  assert.equal(result.summary.rangeTotal.durationMinutes,480);
  assert.equal(result.summary.rangeTotal.metrics.paymentRoi.value,3);
  const byDate=new Map();
  for(const s of segments(result).filter(s=>s.inScope)) {
    if(!byDate.has(s.businessDate))byDate.set(s.businessDate,new Set());
    byDate.get(s.businessDate).add(s.sourceSheetId);
  }
  assert.equal(byDate.size,2);
  assert.deepEqual(sorted([...byDate.values()].flatMap(ids=>[...ids])),sorted(result.sourceSheetIds));
});
test("no filters preserve prior shape; missing identities and empty results never widen filters",async()=>{
  const {service}=fixture({live:dataset()});
  const old=await service.getChains(query);
  assert.equal(old.appliedFilters,undefined);
  const empty=await service.getChains({...query,accountIds:"999"});
  assert.deepEqual(empty.sourceSheetIds,[]);
  assert.equal(empty.accounts.length,0);
  assert.equal(empty.summary.rangeTotal.metrics.liveRevenue,undefined);
  assert.equal(empty.comparison.rangeTotal.metrics.liveRevenue,undefined);
  const unverified=fixture({live:[{...row(1,"2026-09-10",43),start_minute:null}]});
  const missing=await unverified.service.getChains({...query,timeStartMinute:600,timeEndMinute:720});
  assert.equal(missing.filterExclusions[0].reason,"time_unverified");
  assert.deepEqual(missing.sourceSheetIds,[]);
});
test("qianchuan filters follow live topology identity but keep source metrics and source IDs isolated",async()=>{
  const live=dataset(),qianchuan=live.filter(r=>r.id%10===1).map(r=>({...r,id:r.id+100,live_data_sheet_id:r.id,
    actual_streamer_id:99,final_metrics:{qianchuanGmv:{value:50},liveRevenue:{value:9999}}}));
  const {service}=fixture({live,qianchuan});
  const result=await service.getChains({...query,source:"qianchuan",accountIds:"43",streamerIds:"8",timeStartMinute:600,timeEndMinute:720});
  assert.deepEqual(result.sourceSheetIds,[111]);
  assert.equal(result.summary.rangeTotal.metrics.qianchuanGmv.value,50);
  assert.equal(result.summary.rangeTotal.metrics.liveRevenue,undefined);
  const missing=await service.getChains({...query,source:"qianchuan",accountIds:"43",streamerIds:"9"});
  assert.equal(missing.coverage.missing_source,1);
});
test("HTTP routes exercise real service filters, reject invalid queries before DB, and query counts stay fixed",async()=>{
  const {service,calls}=fixture({live:dataset()});
  const app=createApp({config:{trustProxy:false},liveComparisonRouter:createLiveComparisonRouter({chainsService:service})});
  const response=await request(app).get("/api/live-comparison/chains").query({...query,accountIds:"43",streamerIds:"8",timeStartMinute:600,timeEndMinute:720}).expect(200);
  assert.deepEqual(response.body.data.sourceSheetIds,[11]);
  const once=[...calls];calls.length=0;
  await service.getChains({...query,accountIds:"42,43",streamerIds:"8,9",timeStartMinute:600,timeEndMinute:720});
  assert.deepEqual(calls,once);
  for(const params of [{accountIds:""},{streamerIds:"bad"},{timeStartMinute:600},{accountId:42,accountIds:"43"}]) {
    calls.length=0;
    await request(app).get("/api/live-comparison/chains").query({...query,...params}).expect(400);
    assert.equal(calls.length,0);
  }
});

test("31-day filtered fixture preserves zero metrics and rejects oversized ranges before reading",async()=>{
  const live=Array.from({length:31},(_,i)=>({...row(i+1,new Date(Date.UTC(2026,8,1+i)).toISOString().slice(0,10),43,1,0),
    final_metrics:{liveRevenue:{value:0},refundAmount:{value:0},qianchuanSpend:{value:0}}}));
  const {service,calls}=fixture({live});
  const params={source:"live",productId:2,startDate:"2026-09-01",endDate:"2026-10-01",accountIds:"43",streamerIds:"8"};
  const result=await service.getChains(params);
  assert.equal(result.sourceSheetIds.length,31);
  assert.equal(result.summary.rangeTotal.metrics.liveRevenue.value,0);
  assert.equal(result.summary.rangeTotal.durationMinutes,1860);
  assert.equal(calls.filter(c=>c==="connect").length,1);
  calls.length=0;
  await assert.rejects(service.getChains({...params,endDate:"2026-10-02"}),{status:400});
  assert.equal(calls.length,0);
});
