const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {pathToFileURL} = require("node:url");
const root = path.join(__dirname,"../frontend/dashboard/src/streamer-comparison");
const load = name => import(pathToFileURL(path.join(root,name+".js")).href);
const scope = {source:"live",productId:2,startDate:"2026-09-01",endDate:"2026-09-07"};
const complete = value => ({value,completeness:"complete",calculationState:{status:"computed"},coverage:{validSources:1,expectedSources:1}});
const period = value => ({metrics:{netRevenue:complete(value),hourlyNetRevenue:complete(value)},
  effectiveDays:1,durationMinutes:60,durationQuality:complete(60)});
const result = (input=scope) => ({version:1,scope:{source:input.source,productId:input.productId,
  accountId:input.accountId ?? null,currentRange:{startDate:input.startDate,endDate:input.endDate},baselineRange:{startDate:"2026-08-25",endDate:"2026-08-31"}},
  periodCoverage:{current:{},baseline:{}},streamers:[],accountOptions:[],accountBreakdowns:{},evidenceById:{},
  identityUnresolved:{current:{},baseline:{}}});

test("performance API includes account scope, excludes entry focus and legacy host filters", async()=>{
  const code=fs.readFileSync(path.join(root,"api.js"),"utf8")
    .replace('import { api } from "@/api";','const api={get:(url,options)=>({url,options})};');
  const client=await import("data:text/javascript;base64,"+Buffer.from(code).toString("base64"));
  const signal=new AbortController().signal;
  const request=client.fetchStreamerPerformance({...scope,signal,mode:"self",streamerIds:[1],focusStreamerId:1,accountId:42,roomId:2});
  const query=new URL(request.url,"http://localhost");
  assert.equal(query.pathname,"/api/streamer-comparison/performance");
  assert.deepEqual([...query.searchParams.keys()],["source","productId","startDate","endDate","accountId"]);
  assert.equal(query.searchParams.get("accountId"),"42");
  assert.equal(new URL(client.fetchStreamerPerformance(scope).url,"http://localhost").searchParams.has("accountId"),false);
  assert.equal(request.options.signal,signal);
  assert.throws(()=>client.fetchStreamerPerformance({...scope,productId:null}),/productId/);
});

test("scope normalization accepts only one stable product and strict <=31 day dates",async()=>{
  const m=await load("performanceState");
  assert.equal(m.performanceScope(null).scope,null);
  assert.deepEqual(m.performanceScope({...scope,productId:"2",mode:"self",streamerIds:[1]}).scope,scope);
  for(const patch of [{productId:"all"},{productId:"unclassified"},{productId:[2]},{productId:true},
    {productId:9007199254740992},{accountId:0},{accountId:""},{accountId:true},{accountId:[42]},{source:"other"},{startDate:["2026-09-01"]},
    {startDate:"2026-02-30"},{endDate:"2026-08-31"},{endDate:"2026-10-02"}]) {
    const checked=m.performanceScope({...scope,...patch});
    assert.equal(checked.scope,null,JSON.stringify(patch)); assert.ok(checked.error);
  }
  assert.ok(m.performanceScope({...scope,endDate:"2026-10-01"}).scope);
  assert.notEqual(m.performanceScopeKey(scope),m.performanceScopeKey({...scope,source:"qianchuan"}));
  assert.deepEqual(m.performanceScope({...scope,accountId:"42"}).scope,{...scope,accountId:42});
  assert.notEqual(m.performanceScopeKey(scope),m.performanceScopeKey({...scope,accountId:42}));
});

test("team columns use confirmed seven defaults; samples cannot be hidden, only identity is fixed",async()=>{
  const m=await load("performanceModel");
  for(const source of ["live","qianchuan"]) {
    const columns=m.performanceColumns(source);
    const keys=source==="live"
      ? ["streamer","hourlyNetRevenue","netRevenue","effectiveDays","durationMinutes","viewConversionRate","returnRate"]
      : ["streamer","qianchuanHourlyNetRevenue","qianchuanNetRevenue","effectiveDays","durationMinutes","qianchuanViewConversionRate","qianchuanLiveRefundRate"];
    assert.deepEqual(columns.filter(c=>!c.defaultHidden).map(c=>c.key),keys);
    assert.deepEqual(columns.filter(c=>c.fixed).map(c=>c.key),["streamer"]);
    for(const key of [keys[0],keys[2],"effectiveDays","durationMinutes"]) assert.equal(columns.find(c=>c.key===key).hideable,false);
    assert.equal(new Set(columns.map(c=>c.key)).size,columns.length);
  }
});

test("current-only ordering never uses baseline, partial values, null-as-zero or a cap",async()=>{
  const m=await load("performanceModel");
  const column=m.performanceColumns("live").find(c=>c.key==="hourlyNetRevenue");
  for(const row of [{current:null,baseline:period(999)},{current:{...period(5),metrics:{hourlyNetRevenue:{value:null,partialValue:999,completeness:"partial"}}}}])
    assert.equal(column.sortValue(row),null);
  assert.equal(column.sortValue({current:period(0)}),0);
  const rows=[{streamerId:1,current:null,baseline:period(999)},...Array.from({length:6},(_,i)=>({streamerId:i+2,current:period(i)}))];
  const before=JSON.stringify(rows);
  // Existing DataTable owns ordering and empty-last semantics; this model supplies current-only values.
  assert.deepEqual(rows.map(column.sortValue),[null,0,1,2,3,4,5]);
  assert.equal(JSON.stringify(rows),before);
});

test("quality statuses distinguish partial totals, derived gaps, zero denominator and missing period",async()=>{
  const m=await load("performanceModel");
  assert.equal(m.performanceMetricView(null,"netRevenue").status,"本期无数据");
  const partial={value:null,partialValue:90,completeness:"partial",aggregation:"paired_sum",coverage:{validSources:1,expectedSources:2}};
  const view=m.performanceMetricView({metrics:{netRevenue:partial}},"netRevenue");
  assert.equal(view.text,"¥90"); assert.equal(view.status,"已录入部分 1/2"); assert.equal(view.sortValue,null);
  assert.equal(m.performanceMetricView({metrics:{hourlyNetRevenue:{...partial,aggregation:"derived"}}},"hourlyNetRevenue").text,"—");
  assert.equal(m.performanceMetricView({metrics:{hourlyNetRevenue:{...partial,aggregation:"derived"}}},"hourlyNetRevenue").status,"数据不全");
  assert.equal(m.performanceMetricView({metrics:{returnRate:{value:null,completeness:"complete",calculationState:{reasonCode:"zero_denominator"}}}},"returnRate").status,"分母为零");
  assert.equal(m.performanceMetricView(period(0),"netRevenue").text,"¥0");
  assert.equal(m.performanceMetricView({metrics:{}},"netRevenue").status,"待补录");
});

test("source isolation, sample formatting and coverage reasons are not recomputed in UI",async()=>{
  const m=await load("performanceModel");
  assert.equal(m.performanceMetricView(period(99),"qianchuanNetRevenue").text,"—");
  assert.equal(m.performanceMetricView({durationMinutes:null,durationQuality:{value:null,calculationState:{reasonCode:"missing_duration"}}},"durationMinutes").status,"时长待核对");
  assert.equal(m.performanceMetricView({durationMinutes:90,durationQuality:complete(90)},"durationMinutes").text,"1.5 小时");
  assert.equal(m.performanceMetricView({effectiveDays:0},"effectiveDays").text,"0 天");
  assert.match(m.performanceColumns("qianchuan").find(c=>c.key==="qianchuanViewConversionRate").title,/订单/);
  assert.match(m.performanceColumns("live").find(c=>c.key==="viewConversionRate").title,/人数/);
});

test("only server supplied comparisons are displayed; missing and zero baselines remain distinct",async()=>{
  const m=await load("performanceModel");
  const row={current:period(100),baseline:period(50),comparisonMetrics:{netRevenue:{delta:50,changeRate:100}}};
  assert.equal(m.performanceComparisonView(row,"netRevenue").delta,"+¥50");
  assert.equal(m.performanceComparisonView({...row,comparisonMetrics:{}},"netRevenue").delta,"—");
  assert.equal(m.performanceComparisonView({...row,baseline:period(0),comparisonMetrics:{netRevenue:{delta:100,changeRate:null}}},"netRevenue").relativeStatus,"基期为零");
  assert.equal(m.performanceComparisonView({...row,baseline:null},"netRevenue").relativeStatus,"缺上期数据");
  assert.equal(m.performanceComparisonView({...row,current:null},"netRevenue").delta,"—");
});

test("request reducer ignores out-of-order success/error and keeps original scope on refresh failure",async()=>{
  const m=await load("performanceState");
  let state=m.initialPerformanceState();
  state=m.reducePerformanceRequest(state,{type:"start",id:1,scope});
  state=m.reducePerformanceRequest(state,{type:"success",id:1,data:result(),receivedAt:10});
  const snapshot=state.snapshot;
  const next={...scope,productId:3};
  state=m.reducePerformanceRequest(state,{type:"start",id:2,scope:next});
  assert.equal(state.snapshot,snapshot);
  assert.equal(m.performanceRequestView(state).stale,true);
  assert.equal(m.performanceRequestView(state).refreshing,false);
  assert.equal(m.reducePerformanceRequest(state,{type:"error",id:1,error:"old"}),state);
  assert.equal(m.reducePerformanceRequest(state,{type:"success",id:1,data:result()}),state);
  state=m.reducePerformanceRequest(state,{type:"error",id:2,error:"offline"});
  assert.equal(state.status,"error"); assert.equal(state.snapshot.receivedAt,10);
  assert.equal(state.snapshot.data.scope.productId,2); assert.equal(state.requestedScope.productId,3);
  state=m.reducePerformanceRequest(state,{type:"start",id:3,scope});
  assert.equal(m.performanceRequestView(state).refreshing,true);
});

test("account request identity prevents stale account data from replacing a new account",async()=>{
  const m=await load("performanceState");
  const first={...scope,accountId:42},second={...scope,accountId:43};
  let state=m.reducePerformanceRequest(m.initialPerformanceState(),{type:"start",id:1,scope:first});
  state=m.reducePerformanceRequest(state,{type:"success",id:1,data:result(first)});
  state=m.reducePerformanceRequest(state,{type:"start",id:2,scope:second});
  assert.equal(m.performanceRequestView(state).stale,true);
  assert.equal(m.performanceRequestView(state).resultScope.accountId,42);
  assert.equal(m.reducePerformanceRequest(state,{type:"success",id:1,data:result(first)}),state);
  assert.equal(m.reducePerformanceRequest(state,{type:"success",id:2,data:result(first)}).status,"error");
  state=m.reducePerformanceRequest(state,{type:"success",id:2,data:result(second)});
  assert.equal(state.status,"success");
  assert.equal(m.performanceRequestView(state).resultScope.accountId,43);
});

test("mismatched/invalid payload is an error, never a success empty table; cancellation invalidates response",async()=>{
  const m=await load("performanceState");
  const initial=m.reducePerformanceRequest(m.initialPerformanceState(),{type:"start",id:1,scope});
  for(const data of [null,{...result(),version:2},{...result(),accountOptions:null},{...result(),evidenceById:null},result({...scope,accountId:42}),result({...scope,source:"qianchuan"}),result({...scope,productId:3})]) {
    const next=m.reducePerformanceRequest(initial,{type:"success",id:1,data});
    assert.equal(next.status,"error"); assert.equal(next.snapshot,null);
  }
  const cancelled=m.reducePerformanceRequest(initial,{type:"cancel",id:1});
  assert.equal(m.reducePerformanceRequest(cancelled,{type:"success",id:1,data:result()}),cancelled);
  const empty=m.reducePerformanceRequest(initial,{type:"success",id:1,data:result(),receivedAt:1});
  assert.equal(empty.status,"success");
  assert.deepEqual(empty.snapshot.data.streamers,[]);
});

test("single expansion and entry target consumed once, never manufacture outside-scope rows",async()=>{
  const m=await load("performanceState"),rows=[{streamerId:1},{streamerId:2}];
  assert.equal(m.togglePerformanceRow(1,2,rows),2);
  assert.equal(m.togglePerformanceRow(2,2,rows),null);
  assert.equal(m.togglePerformanceRow(1,99,rows),1);
  let ui=m.locatePerformanceTarget({}, {targetId:"2",entryKey:"visit1"},rows);
  assert.equal(ui.expandedStreamerId,2);
  ui={...ui,expandedStreamerId:null};
  assert.equal(m.locatePerformanceTarget(ui,{targetId:"2",entryKey:"visit1"},rows),ui);
  assert.equal(m.locatePerformanceTarget(ui,{targetId:"1",entryKey:"visit1"},rows).expandedStreamerId,1);
  const missing=m.locatePerformanceTarget(ui,{targetId:99,entryKey:"visit2"},rows);
  assert.equal(missing.expandedStreamerId,null); assert.match(missing.notice,/当前范围/);
  assert.match(m.locatePerformanceTarget(ui,{targetId:"bad",entryKey:"visit3"},rows).notice,/无效/);
});

test("actual T1 server quality contract survives presentation without formula recomputation",async()=>{
  const {aggregateSourceMetricsWithQuality}=require("../src/domain/comparison/source-metric-contracts");
  const m=await load("performanceModel");
  const row=(id,metrics)=>({id,status:"completed",start_minute:600,end_minute:660,final_metrics:metrics});
  const current=aggregateSourceMetricsWithQuality("live",[
    row(1,{liveRevenue:{value:100},refundAmount:{value:10}}),row(2,{liveRevenue:{value:50}}),
  ]);
  assert.equal(m.performanceMetricView(current,"netRevenue").text,"¥90");
  assert.equal(m.performanceMetricView(current,"netRevenue").status,"已录入部分 1/2");
  assert.equal(m.performanceMetricView(current,"hourlyNetRevenue").text,"—");
  assert.equal(m.performanceMetricView(current,"durationMinutes").text,"2 小时");
  const q=aggregateSourceMetricsWithQuality("qianchuan",[
    row(1,{qianchuanNetRevenue:{value:80},qianchuanTotalDealOrders:{value:0},qianchuanViewers:{value:0}}),
  ]);
  assert.equal(m.performanceMetricView(q,"qianchuanNetRevenue").text,"¥80");
  assert.equal(m.performanceMetricView(q,"qianchuanViewConversionRate").status,"分母为零");
  assert.equal(m.performanceMetricView({metrics:{returnRate:{...complete(2),kind:"ratio"}}},"returnRate").text,"2.00%");
});
