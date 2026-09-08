const test = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { createApp } = require("../src/app");
const { createLiveComparisonRouter } = require("../src/routes/live-comparison");
const { createStreamerComparisonRouter } = require("../src/routes/streamer-comparison");
const { createLiveComparisonChainsService } = require("../src/services/live-comparison-chains-service");
const { createStreamerComparisonService } = require("../src/services/streamer-comparison-service");
const { aggregateScopeMetrics } = require("../src/services/comparison/account-product-scope-model");

function row(id, date, account = 42, room = 1, revenue = 100) {
  return { id, business_date: date, account_id: account, room_id: room, room_name: "房间" + room,
    account_name: "账号" + account, actual_streamer_id: 8, actual_streamer_name_snapshot: "主播8",
    occurrence_state: "recorded", status: "completed", start_minute: 600, end_minute: 660,
    final_metrics: {liveRevenue:{value:revenue}, refundAmount:{value:10}, qianchuanSpend:{value:50}} };
}
const periods = [
  {accountId:42,productId:1,startDate:"2026-09-01",endDate:"2026-09-09"},
  {accountId:42,productId:2,startDate:"2026-09-10",endDate:null},
  {accountId:43,productId:2,startDate:"2026-09-01",endDate:null},
];
function fixture({ live = [row(1,"2026-09-09"),row(2,"2026-09-10"),row(3,"2026-09-10",42,2,300),
  row(4,"2026-09-09",43),row(5,"2026-09-10",43),row(6,"2026-09-10",null)],
  qianchuan, fail = false } = {}) {
  const calls = [], state = { released: false };
  const client = { async query(sql) { calls.push(sql); return {rows:[]}; }, release() {state.released=true;calls.push("release");} };
  const pool = {async connect(){state.released=false;calls.push("connect");return client;}};
  const bind = (label, rows) => ({ withClient(c) {
    assert.equal(c,client);
    return {async listComparisonEvidenceIds(){calls.push("evidence");return live.map(r=>r.id);},
      async listComparisonRange(){calls.push(label);if(fail)throw new Error("read failed");return structuredClone(rows);}};
  }});
  const liveRepository = { ...bind("live",live), listComparisonRange() {throw new Error("pool escape");} };
  const qianchuanRepository = { ...bind("qianchuan",qianchuan || []), listComparisonRange() {throw new Error("pool escape");} };
  const productRepository = { async listProducts({client:c}) {assert.equal(c,client);calls.push("products");return [{id:1,name:"吹风机"},{id:2,name:"水泵"}];},
    async listPeriodsForRanges(ranges,{client:c}) {assert.equal(c,client);calls.push("periods");return periods;} };
  const service = createLiveComparisonChainsService({pool,liveRepository,qianchuanRepository,productRepository});
  return {service,streamers:createStreamerComparisonService({chainsService:service}),calls,state};
}
const query = {source:"live",startDate:"2026-09-10",endDate:"2026-09-10",productId:"all",
  baselineStartDate:"2026-09-09",baselineEndDate:"2026-09-09"};

test("unconfirmed values remain review evidence, never confirmed coverage or metrics", async () => {
  const {service} = fixture({live:[{...row(1,"2026-09-10"),status:"needs_review"}]});
  const result = await service.getChains({...query,productId:2});
  assert.equal(result.coverage.included,0);
  assert.equal(result.coverage.needs_review,1);
  assert.equal(result.summary.rangeTotal.metrics.liveRevenue,undefined);
  assert.equal(result.accounts[0].dates[0].chains[0].hostSessions[0].sheets[0].coverageStatus,"needs_review");
});

test("single snapshot merges formal accounts across rooms but pairs only same product",async()=>{
  const {service,calls,state}=fixture();
  const result=await service.getChains(query);
  assert.equal(state.released,true);
  assert.deepEqual(calls,["connect","BEGIN","SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY",
    "products","periods","evidence","live","evidence","live","COMMIT","release"]);
  assert.equal(result.summary.rangeTotal.metrics.liveRevenue.value,600);
  const pump=result.summary.productTotals.find(p=>p.productId===2);
  assert.equal(pump.metrics.liveRevenue.value,500);
  assert.equal(pump.metrics.paymentRoi.value,Number((500/150).toFixed(4)));
  assert.equal(pump.durationMinutes,180);
  assert.equal(pump.accountCount,2);
  const account=pump.accounts.find(a=>a.accountId===42);
  assert.equal(account.metrics.liveRevenue.value,400);
  assert.deepEqual(account.roomIds.sort(),[1,2]);
  assert.equal(result.comparison.accountTotals.find(a=>a.groupKey==="2:account:42").availability,"missing_baseline");
  assert.equal(result.comparison.accountTotals.find(a=>a.groupKey==="2:account:42").metrics.liveRevenue.delta,null);
  assert.equal(result.comparison.productTotals.find(p=>p.productId===2).compositionChanged,true);
  assert.equal(result.baseline.summary.productTotals.find(p=>p.productId===1).metrics.liveRevenue.value,100);
  assert.equal(result.summary.productTotals.find(p=>p.productId==="unclassified").metrics.liveRevenue.value,100);
});
test("out of range predecessor remains evidence, never expands metrics or host dates",async()=>{
  const first={...row(1,"2026-09-09"),start_minute:1380,end_minute:1440};
  const last={...row(2,"2026-09-10"),start_minute:0,end_minute:60};
  const {service,streamers}=fixture({live:[first,last]});
  const result=await service.getChains({...query,productId:2});
  assert.equal(result.summary.rangeTotal.metrics.liveRevenue.value,100);
  const chain=result.accounts[0].dates[0].chains[0];
  assert.equal(chain.segments.length,2);
  assert.deepEqual(chain.segments.map(s=>s.inScope),[false,true]);
  assert.equal(chain.hostSessions[0].sheets.length,1);
  assert.equal(chain.hostSessions[0].evidenceSheets.length,2);
  const host=await streamers.getOverview({...query,productId:2,mode:"self",streamerIds:"8"});
  assert.equal(host.selectedProfiles[0].metrics.liveRevenue.value,100);
  assert.equal(host.selectedProfiles[0].baselineDurationMinutes,null);
  assert.equal(host.history[0].businessDate,"2026-09-10");
  assert.equal(host.history[0].contextEvidenceSegments.length,2);
});
test("source isolation retains missing child, and never uses live metric fallback",async()=>{
  const live=[row(1,"2026-09-10"),row(2,"2026-09-10",43)];
  const child={...live[0],id:101,live_data_sheet_id:1,final_metrics:{qianchuanGmv:{value:30},liveRevenue:{value:9999}}};
  const {service}=fixture({live,qianchuan:[child]});
  const result=await service.getChains({...query,source:"qianchuan",productId:2});
  assert.equal(result.summary.rangeTotal.metrics.qianchuanGmv.value,30);
  const missing=result.summary.accountTotals.find(a=>a.accountId===43);
  assert.equal(missing.metrics.qianchuanGmv,undefined);
  assert.equal(missing.durationMinutes,null);
  assert.equal(result.coverage.missing_source,1);
  assert.equal(result.summary.rangeTotal.metrics.liveRevenue,undefined);
  const all=await service.getChains({...query,source:"qianchuan"});
  assert.equal(all.summary.rangeTotal.metrics.qianchuanGmv.value,30);
});
test("errors rollback and release; new scopes cannot silently run without snapshot",async()=>{
  const {service,calls,state}=fixture({fail:true});
  await assert.rejects(service.getChains(query),/read failed/);
  assert.equal(state.released,true);assert.deepEqual(calls.slice(-2),["ROLLBACK","release"]);
  const repo={listComparisonRange:async()=>[]};
  await assert.rejects(createLiveComparisonChainsService({liveRepository:repo}).getChains(query),{status:503});
});
test("invalid IDs/dates/product and mixed-product streamer requests fail clearly",async()=>{
  const {service,streamers}=fixture();
  for(const params of [{accountId:"x"},{productId:"0"},{startDate:"2026-02-30"},{source:"other"}])
    await assert.rejects(service.getChains({...query,...params}),{status:400});
  await assert.rejects(service.getChains({...query,productId:999}),{status:404});
  await assert.rejects(streamers.getOverview({...query,mode:"self",streamerIds:"8"}),{status:400});
});
test("new API routes forward product/account IDs and streamer self uses one connection",async()=>{
  const {service,streamers,calls}=fixture();
  const app=createApp({config:{trustProxy:false},liveComparisonRouter:createLiveComparisonRouter({chainsService:service}),
    streamerComparisonRouter:createStreamerComparisonRouter({service:streamers})});
  const response=await request(app).get("/api/live-comparison/chains").query({...query,productId:2,accountId:43}).expect(200);
  assert.deepEqual(response.body.data.summary.accountTotals.map(a=>a.accountId),[43]);
  calls.length=0;
  const host=await request(app).get("/api/streamer-comparison/overview").query({...query,productId:2,accountId:43,mode:"self",streamerIds:"8"}).expect(200);
  assert.equal(host.body.data.selectedProfiles[0].metrics.liveRevenue.value,100);
  assert.equal(calls.filter(c=>c==="connect").length,1);
  const available=await request(app).get("/api/streamer-comparison/availability").query({...query,productId:2,accountId:43,mode:"self"}).expect(200);
  assert.equal(available.body.data.availabilityByStreamerId["8"].self.comparisonEligible,true);
  await request(app).get("/api/live-comparison/chains").query({...query,productId:"bad"}).expect(400);
});
test("empty or missing durations do not claim zero or fabricated hourly efficiency",()=>{
  assert.equal(aggregateScopeMetrics("live",[]).durationMinutes,null);
  const result=aggregateScopeMetrics("live",[{...row(1,"2026-09-10"),start_minute:null},row(2,"2026-09-10")]);
  assert.equal(result.durationMinutes,null);assert.equal(result.metrics.hourlyGmv,undefined);
  assert.equal(result.metrics.liveRevenue.value,200);
});
module.exports={fixture,row};

test("group detail narrows statistics without dropping shared-chain predecessor evidence", async () => {
  const live = [{...row(1,"2026-09-10",null),start_minute:600,end_minute:660},
    {...row(2,"2026-09-10",null),start_minute:660,end_minute:720}];
  const qianchuan = live.map((r,i)=>({...r,id:101+i,live_data_sheet_id:r.id,final_metrics:{qianchuanGmv:{value:30+i*10}}}));
  const {service,calls}=fixture({live,qianchuan});
  const app=createApp({config:{trustProxy:false},liveComparisonRouter:createLiveComparisonRouter({chainsService:service})});
  for(const source of ["live","qianchuan"]) {
    calls.length=0;
    const result=(await request(app).get("/api/live-comparison/chains").query({...query,source,productId:"unclassified",groupKey:"unclassified:unresolved:2"}).expect(200)).body.data;
    const key=source==="live"?"liveRevenue":"qianchuanGmv";
    assert.equal(result.summary.rangeTotal.metrics[key].value,source==="live"?100:40);
    assert.deepEqual(result.summary.accountTotals.map(g=>g.groupKey),["unclassified:unresolved:2"]);
    const chain=result.accounts[0].dates[0].chains[0];
    assert.deepEqual(chain.segments.map(s=>s.inScope),[false,true]);
    assert.equal(chain.metrics[key].value,source==="live"?100:40);
    assert.equal(chain.hostSessions[0].metrics[key].value,source==="live"?100:40);
    assert.equal(calls.filter(c=>c==="connect").length,1);
  }
  await request(app).get("/api/live-comparison/chains").query({...query,groupKey:"bad"}).expect(400);
  const empty=await service.getChains({...query,groupKey:"unclassified:unresolved:999"});
  assert.equal(empty.accounts.length,0);
});
