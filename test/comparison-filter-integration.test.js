const test=require("node:test");
const assert=require("node:assert/strict");
const path=require("node:path");
const fs=require("node:fs");
const {pathToFileURL}=require("node:url");
const request=require("supertest");
const {fixture,row}=require("./account-product-scope-service.test");
const {createApp}=require("../src/app");
const {createLiveComparisonRouter}=require("../src/routes/live-comparison");
const load=name=>import(pathToFileURL(path.join(__dirname,"../frontend/dashboard/src/comparison",name)));
const today="2026-09-11";

async function autoApplyFixture() {
  const {createFilterAutoApply,normalizeGlobalFilters}=await load("globalFilters.js");
  let applied=normalizeGlobalFilters({dateRangeType:"last7"},today),sequence=0;
  const timers=new Map(),calls=[],errors=[];
  const controller=createFilterAutoApply({getApplied:()=>applied,today:()=>today,
    onApply:next=>{calls.push(next);applied=next;},onError:error=>errors.push(error),
    schedule:(fn,delay)=>{assert.equal(delay,450);timers.set(++sequence,fn);return sequence;},cancel:id=>timers.delete(id),
  });
  return {controller,calls,errors,timers,get applied(){return applied;},
    flush(){const pending=[...timers.values()];timers.clear();pending.forEach(fn=>fn());}};
}

test("quick dates apply immediately to one normalized global scope; unchanged choices do not request again",async()=>{
  const f=await autoApplyFixture();
  f.controller.update({...f.applied,dateRangeType:"last30"},true);
  assert.equal(f.calls.length,1);assert.equal(f.timers.size,0);
  assert.equal(f.applied.startDate,"2026-08-13");assert.equal(f.applied.endDate,today);
  f.controller.update(f.applied,true);assert.equal(f.calls.length,1);
});

test("rapid multi-select edits coalesce and an immediate choice keeps the entire pending draft",async()=>{
  const f=await autoApplyFixture();
  f.controller.update({...f.applied,accountIds:[42]});
  const draft={...f.applied,accountIds:[42,43],streamerIds:[8],timeStartMinute:600,timeEndMinute:660};
  f.controller.update(draft);assert.equal(f.calls.length,0);assert.equal(f.timers.size,1);
  f.controller.update({...draft,source:"qianchuan"},true);f.flush();
  assert.equal(f.calls.length,1);assert.deepEqual(f.applied.accountIds,[42,43]);
  assert.deepEqual(f.applied.streamerIds,[8]);assert.equal(f.applied.timeStartMinute,600);
  f.controller.update({...f.applied,accountIds:[43]});f.flush();assert.equal(f.calls.length,2);
});

test("incomplete dates and times cancel pending valid edits without widening scope; correction applies automatically",async()=>{
  const f=await autoApplyFixture();
  f.controller.update({...f.applied,accountIds:[42]});
  f.controller.update({...f.applied,dateRangeType:"custom",startDate:""});f.flush();
  assert.equal(f.calls.length,0);assert.match(f.errors.at(-1),/有效/);
  f.controller.update({...f.applied,timeStartMinute:"06:",timeEndMinute:"10:00"});f.flush();
  assert.equal(f.calls.length,0);assert.match(f.errors.at(-1),/完整/);
  f.controller.update({...f.applied,timeStartMinute:"06:00",timeEndMinute:"10:00"});f.flush();
  assert.equal(f.calls.length,1);assert.equal(f.applied.timeStartMinute,360);assert.equal(f.errors.at(-1),"");
});

test("pending automatic filter application is cancelled on navigation or unmount",async()=>{
  const f=await autoApplyFixture();
  f.controller.update({...f.applied,streamerIds:[8]});f.controller.cancel();f.flush();
  assert.equal(f.calls.length,0);assert.equal(f.errors.length,0);
});

test("identity options use canonical account management names and retain missing selected IDs",async()=>{
  const {identityOptions}=await load("globalFilters.js");
  assert.deepEqual(identityOptions([{id:7,displayName:"水泵小号",name:"小号"},{id:8,name:"主播8"}],[7,9]),
    [[7,"水泵小号"],[8,"主播8"],[9,"ID 9（不在当前品或时间范围，可取消）"]]);
});

test("global date presets include today without changing shared legacy dates",async()=>{
  const {normalizeGlobalFilters:normalize}=await load("globalFilters.js");
  assert.equal(normalize({dateRangeType:"realtime",date:"2020-01-01"},today).startDate,today);
  assert.equal(normalize({dateRangeType:"yesterday"},today).endDate,"2026-09-10");
  assert.equal(normalize({dateRangeType:"last1Day"},today).endDate,"2026-09-10");
  assert.equal(normalize({dateRangeType:"last7"},today).startDate,"2026-09-05");
  assert.equal(normalize({dateRangeType:"last30"},today).startDate,"2026-08-13");
  assert.throws(()=>normalize({dateRangeType:"custom",startDate:"2026-02-30",endDate:"2026-03-01"},today),/有效/);
  assert.throws(()=>normalize({dateRangeType:"custom",startDate:"2026-08-01",endDate:today},today),/31/);
});

test("global IDs, time, URL and request keys retain all restrictions without widening",async()=>{
  const {normalizeGlobalFilters:normalize,globalFiltersKey:key,globalFiltersSearch,readGlobalFilters}=await load("globalFilters.js");
  const filters=normalize({accountIds:"43,42,43",streamerIds:"8",timeStartMinute:"06:00",timeEndMinute:"24:00"},today);
  assert.deepEqual(filters.accountIds,[42,43]);assert.equal(filters.timeEndMinute,1440);
  assert.deepEqual(readGlobalFilters(new URLSearchParams(globalFiltersSearch(filters)),today),filters);
  for(const field of ["accountIds","streamerIds","timeStartMinute","timeEndMinute"]) {
    const other={...filters,[field]:field.endsWith("Ids")?[99]:field==="timeStartMinute"?400:1380};
    assert.notEqual(key(filters),key(other));
  }
  assert.deepEqual(normalize({accountId:"43"},today).accountIds,[43]);
  for(const input of [{accountIds:""},{streamerIds:"0"},{accountIds:"42,43",accountId:"42"},{timeStartMinute:600},{timeStartMinute:"24:01",timeEndMinute:1440},{timeStartMinute:600,timeEndMinute:600}]) assert.throws(()=>normalize(input,today));
});

test("query serialization sends midnight and ID lists, excludes local date preset and null limits",async()=>{
  // Replace only the transport import; execute the production serializer unchanged.
  const code=fs.readFileSync(path.join(__dirname,"../frontend/dashboard/src/comparison/chainsApi.js"),"utf8").replace('import { api } from "@/api";','const api = {};');
  const {chainsQuery}=await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
  const query=new URLSearchParams(chainsQuery({source:"live",startDate:today,endDate:today,accountIds:[42,43],streamerIds:null,timeStartMinute:0,timeEndMinute:1440,dateRangeType:"realtime"}));
  assert.equal(query.get("accountIds"),"42,43");assert.equal(query.get("timeStartMinute"),"0");
  assert.equal(query.has("streamerIds"),false);assert.equal(query.has("dateRangeType"),false);
});

test("HTTP real service to frontend model preserves current/baseline metadata and grouped amounts",async()=>{
  const live=[row(1,"2026-09-10",43),row(2,"2026-09-11",43,1,200),{...row(3,"2026-09-11",42,2),actual_streamer_id:9}];
  const {service}=fixture({live});
  const app=createApp({config:{trustProxy:false},liveComparisonRouter:createLiveComparisonRouter({chainsService:service})});
  const response=await request(app).get("/api/live-comparison/chains").query({source:"live",productId:2,startDate:today,endDate:today,
    baselineStartDate:"2026-09-10",baselineEndDate:"2026-09-10",accountIds:"42,43",streamerIds:"8",timeStartMinute:600,timeEndMinute:660}).expect(200);
  const {normalizeComparisonChains}=await load("chainsModel.js");
  const result=normalizeComparisonChains(response.body.data,{requireAnalysis:true});
  for(const scope of [result,result.baseline]) {
    assert.deepEqual(scope.appliedFilters.streamerIds,[8]);
    assert.deepEqual(scope.analysis.sourceSheetIds,scope.sourceSheetIds);
    assert.deepEqual(scope.analysis.dailyStreamerTotals[0].sourceSheetIds,scope.sourceSheetIds);
    assert.equal(scope.analysis.streamerTotals[0].metrics.liveRevenue.value,scope.summary.rangeTotal.metrics.liveRevenue.value);
  }
  assert.equal(result.filterExclusions[0].reason,"streamer_filtered");
  assert.equal(result.comparison.streamerTotals[0].metrics.liveRevenue.delta,100);
  assert.equal(result.analysis.streamerTotals[0].streamerId,8);
});

test("new contract distinguishes empty, missing, zero, null; old response remains readable",async()=>{
  const {normalizeComparisonChains:normalize}=await load("chainsModel.js");
  assert.doesNotThrow(()=>normalize({source:"live"}));
  assert.throws(()=>normalize({source:"live"},{requireAnalysis:true}),/接口尚未就绪/);
  const analysis={version:1,appliedFilters:{active:false},sourceSheetIds:[],statisticSourceSheetIds:[],streamerTotals:[],dailyAccountTotals:[],dailyStreamerTotals:[]};
  assert.deepEqual(normalize({analysis},{requireAnalysis:true}).analysis.streamerTotals,[]);
  for(const field of ["sourceSheetIds","statisticSourceSheetIds","streamerTotals","dailyAccountTotals","dailyStreamerTotals"]) {
    const missing={...analysis}; delete missing[field];assert.throws(()=>normalize({analysis:missing},{requireAnalysis:true}),/接口尚未就绪/);
  }
  assert.throws(()=>normalize({analysis,baseline:{}},{requireAnalysis:true}),/接口尚未就绪/);
  const result=normalize({analysis:{...analysis,streamerTotals:[{streamerId:8,metrics:{liveRevenue:{value:0},netRevenue:{value:null}}}]}},{requireAnalysis:true});
  assert.equal(result.analysis.streamerTotals[0].metrics.liveRevenue.value,0);
  assert.equal(result.analysis.streamerTotals[0].metrics.netRevenue.value,null);
});
