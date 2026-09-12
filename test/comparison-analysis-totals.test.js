const test = require("node:test");
const assert = require("node:assert/strict");
const { fixture, row } = require("./account-product-scope-service.test");
const { analysisTotals, analysisTotalsWithQuality } = require("../src/services/comparison/account-product-scope-model");
const query = { source: "live", productId: 2, startDate: "2026-09-09", endDate: "2026-09-10" };
const union = rows => [...new Set(rows.flatMap(r => r.sourceSheetIds))].sort((a,b)=>a-b);

test("quality analysis: stable host/product/business days, pending, predecessors and duplicate evidence", () => {
  const segment = (id, extra = {}) => ({ inScope: true, topologyLiveSheetId: id, sourceSheetId: id,
    productId: 2, accountId: 43, streamerId: 8, businessDate: "2026-09-10", coverageStatus: "included", ...extra });
  const segments = [segment(1), segment(1), segment(2), segment(3, { businessDate: "2026-09-11" }),
    segment(4, { businessDate: "2026-09-12", coverageStatus: "needs_review" }),
    segment(5, { inScope: false, businessDate: "2026-09-09" }),
    segment(6, { streamerId: null }), segment(7, { productId: 1 }), segment(8, { coverageStatus: "missing_source" })];
  const tree = { accounts: [{ dates: [{ chains: [{ chainId: "one", segments }] }] }] };
  const rows = segments.filter(s => s.sourceSheetId !== 8).map(s => ({ ...row(s.sourceSheetId, s.businessDate, 43),
    status: s.sourceSheetId === 4 ? "pending" : "completed", start_minute: 1380, end_minute: 1500 }));
  const before = structuredClone({ tree, rows });
  const a = analysisTotalsWithQuality("live", tree, rows, { active: false });
  const host = a.streamerTotals.find(r => r.productId === 2 && r.streamerId === 8);
  assert.equal(host.effectiveDays, 2);
  assert.equal(host.durationMinutes, 360);
  assert.equal(host.metrics.liveRevenue.value, 300);
  assert.deepEqual(host.statisticSourceSheetIds, [1, 2, 3]);
  assert.equal(a.streamerTotals.find(r => r.streamerId === null).effectiveDays, 0);
  assert.equal(a.streamerTotals.find(r => r.productId === 1).effectiveDays, 1);
  assert.equal(host.coverage.needs_review, 1);
  assert.equal(host.coverage.missing_source, 1);
  assert.ok(!a.sourceSheetIds.includes(5), "out-of-scope predecessor excluded from new top-level set");
  assert.ok(!a.statisticSourceSheetIds.includes(5));
  assert.deepEqual({ tree, rows }, before);
  assert.deepEqual(analysisTotalsWithQuality("live", { accounts: [] }, [], {}).streamerTotals, []);
});

test("quality analysis: topology date/identity, source-local values, pending-only and missing duration", () => {
  const segment = { inScope: true, topologyLiveSheetId: 1, sourceSheetId: 101, productId: 2,
    accountId: 43, streamerId: 8, businessDate: "2026-09-10", coverageStatus: "included" };
  const tree = { accounts: [{ dates: [{ chains: [{ chainId: "one", segments: [segment] }] }] }] };
  const source = { ...row(101, "2026-09-09", 43), actual_streamer_id: 99, start_minute: null,
    final_metrics: { qianchuanNetRevenue: { value: 80 }, liveRevenue: { value: 9999 } } };
  const result = analysisTotalsWithQuality("qianchuan", tree, [source], {});
  const host = result.streamerTotals[0];
  assert.equal(host.streamerId, 8);
  assert.equal(host.effectiveDays, 1);
  assert.equal(result.dailyStreamerTotals[0].businessDate, "2026-09-10");
  assert.equal(host.metrics.qianchuanNetRevenue.value, 80);
  assert.equal(host.metrics.liveRevenue, undefined);
  assert.equal(host.durationMinutes, null);
  assert.equal(host.metrics.qianchuanHourlyNetRevenue.value, null);
  const pending = analysisTotalsWithQuality("qianchuan", tree, [{ ...source, status: "pending" }], {}).streamerTotals[0];
  assert.equal(pending.effectiveDays, 0);
  assert.equal(pending.durationMinutes, null);
  assert.equal(pending.metrics.qianchuanNetRevenue.calculationState.reasonCode, "no_confirmed_sources");
});

test("analysis groups span accounts and days, recompute ratios, and retain product boundaries", async () => {
  const live = [row(1,"2026-09-09",43,1,100), row(2,"2026-09-10",43,1,300),
    {...row(3,"2026-09-10",42,2,200), final_metrics:{liveRevenue:{value:200},refundAmount:{value:0},qianchuanSpend:{value:100}}},
    row(4,"2026-09-09",42,2,900)];
  const {service,calls} = fixture({live});
  const result = await service.getChains({...query,accountIds:"42,43",streamerIds:"8"});
  const a = result.analysis, host = a.streamerTotals[0];
  assert.equal(a.version,1);
  assert.deepEqual(a.appliedFilters.accountIds,[42,43]);
  assert.equal(host.streamerId,8);
  assert.equal(host.productId,2);
  assert.equal(host.metrics.liveRevenue.value,600);
  assert.equal(host.metrics.paymentRoi.value,3);
  assert.equal(host.durationMinutes,180);
  assert.deepEqual(union(a.streamerTotals),[1,2,3]);
  assert.deepEqual(union(a.dailyAccountTotals),[1,2,3]);
  assert.deepEqual(union(a.dailyStreamerTotals),[1,2,3]);
  assert.deepEqual(a.statisticSourceSheetIds.sort(),[1,2,3]);
  assert.equal(a.dailyStreamerTotals.find(r=>r.businessDate==="2026-09-10").metrics.liveRevenue.value,500);
  const callCount = calls.length;
  calls.length=0;
  const all=await service.getChains({...query,productId:"all"});
  assert.equal(calls.length,callCount);
  assert.equal(all.analysis.streamerTotals.length,2);
  assert.equal(all.analysis.streamerTotals.find(r=>r.productId===1).metrics.liveRevenue.value,900);
});

test("analysis keeps pending and unresolved coverage distinct from completed statistics and real zero", async () => {
  const live=[{...row(1,"2026-09-10",43),status:"needs_review"},
    {...row(2,"2026-09-10",43,2,0),actual_streamer_id:null,actual_streamer_name_snapshot:"",final_metrics:{liveRevenue:{value:0},refundAmount:{value:0}}}];
  const {service}=fixture({live});
  const a=(await service.getChains(query)).analysis;
  assert.deepEqual(a.statisticSourceSheetIds,[2]);
  assert.deepEqual(union(a.streamerTotals),[1,2]);
  const unknown=a.streamerTotals.find(r=>r.streamerId==null);
  assert.equal(unknown.identityStatus,"identity_unresolved");
  assert.equal(unknown.metrics.liveRevenue.value,0);
  const pending=a.streamerTotals.find(r=>r.streamerId===8);
  assert.equal(pending.metrics.liveRevenue,undefined);
  assert.equal(pending.durationMinutes,null);
  assert.deepEqual(pending.statisticSourceSheetIds,[]);
});

test("analysis excludes predecessor statistics while retaining chain evidence and baseline pairing", async () => {
  const live=[{...row(1,"2026-09-09",43),start_minute:1380,end_minute:1440},
    {...row(2,"2026-09-10",43,1,200),start_minute:0,end_minute:60}];
  const {service}=fixture({live});
  const result=await service.getChains({...query,startDate:"2026-09-10",baselineStartDate:"2026-09-09",baselineEndDate:"2026-09-09"});
  assert.deepEqual(union(result.analysis.streamerTotals),[2]);
  assert.deepEqual(union(result.baseline.analysis.streamerTotals),[1]);
  assert.equal(result.comparison.streamerTotals[0].metrics.liveRevenue.delta,100);
  assert.ok(result.accounts.flatMap(a=>a.dates.flatMap(d=>d.chains.flatMap(c=>c.segments))).some(s=>s.sourceSheetId===1&&!s.inScope));
});

test("analysis uses topology streamer identity for qianchuan and never fills missing source",async()=>{
  const live=[row(1,"2026-09-10",43),row(2,"2026-09-10",42,2)];
  const qianchuan=[{...live[0],id:101,live_data_sheet_id:1,actual_streamer_id:99,
    final_metrics:{qianchuanGmv:{value:50},liveRevenue:{value:999}}}];
  const {service}=fixture({live,qianchuan});
  const result=await service.getChains({...query,source:"qianchuan"});
  assert.deepEqual(result.analysis.sourceSheetIds,[101]);
  assert.equal(result.analysis.streamerTotals[0].streamerId,8);
  assert.equal(result.analysis.streamerTotals[0].metrics.qianchuanGmv.value,50);
  assert.equal(result.analysis.streamerTotals[0].metrics.liveRevenue,undefined);
  assert.equal(result.analysis.streamerTotals[0].coverage.missing_source,1);
  assert.equal(result.analysis.dailyAccountTotals.find(r=>r.accountId===42).durationMinutes,null);
});

test("analysis deduplicates repeated topology evidence and explicitly returns empty contract",()=>{
  const segment={inScope:true,topologyLiveSheetId:1,sourceSheetId:1,productId:2,accountId:43,streamerId:8,businessDate:"2026-09-10",coverageStatus:"included"};
  const tree={accounts:[{dates:[{chains:[{chainId:"one",segments:[segment,segment]}]}]}]};
  const result=analysisTotals("live",tree,[row(1,"2026-09-10",43)],{active:false});
  assert.equal(result.streamerTotals[0].metrics.liveRevenue.value,100);
  assert.equal(result.streamerTotals[0].coverage.included,1);
  const empty=analysisTotals("live",{accounts:[]},[],{active:false});
  assert.deepEqual(empty.streamerTotals,[]);
  assert.deepEqual(empty.dailyAccountTotals,[]);
  assert.deepEqual(empty.dailyStreamerTotals,[]);
});
