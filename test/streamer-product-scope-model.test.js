const test=require("node:test");
const assert=require("node:assert/strict");
const {pathToFileURL}=require("node:url");
const path=require("node:path");
const load=()=>import(pathToFileURL(path.join(__dirname,"../frontend/dashboard/src/streamer-comparison/scopeModel.js")).href);

test("自比有场次缺指标为待补录，没有场次才为无场次，均不伪造变化",async()=>{
  const fs=require("node:fs"),root=path.join(__dirname,"../frontend/dashboard/src");
  const code=fs.readFileSync(path.join(root,"streamer-comparison/presentation.js"),"utf8")
    .replace("@/comparison/comparisonMetricSchema",pathToFileURL(path.join(root,"comparison/comparisonMetricSchema.js")).href)
    .replace("@/lib/streamers",pathToFileURL(path.join(root,"lib/streamers.js")).href);
  const model=await import("data:text/javascript;base64,"+Buffer.from(code).toString("base64"));
  const column=model.metricColumns("live","self").find(c=>c.key==="liveRevenue");
  const value=column.format(null,{sessionCount:1,baselineSessionCount:null,metrics:{},baselineMetrics:{}});
  assert.equal(value.current,"待补录");
  assert.equal(value.baseline,"无场次");
  assert.equal(value.delta,"不可计算");
});

test("两个 API 真正发送单品/正式账号，不要求房间",async()=>{
  const fs=require("node:fs");
  const code=fs.readFileSync(path.join(__dirname,"../frontend/dashboard/src/streamer-comparison/api.js"),"utf8")
    .replace('import { api } from "@/api";','const api={get:(url)=>url};');
  const api=await import("data:text/javascript;base64,"+Buffer.from(code).toString("base64"));
  const args={source:"qianchuan",mode:"self",startDate:"2026-09-09",endDate:"2026-09-10",productId:"unclassified",accountId:42,streamerIds:[8]};
  for(const request of [api.fetchStreamerComparisonOverview,api.fetchStreamerAvailability]){
    const url=new URL(request(args),"http://localhost");
    assert.equal(url.searchParams.get("productId"),"unclassified");
    assert.equal(url.searchParams.get("accountId"),"42");
    assert.equal(url.searchParams.has("roomId"),false);
    assert.throws(()=>request({...args,productId:null}),/缺少 productId/);
  }
});

test("主播范围要求单品，正式账号与来源/模式进入独立范围键",async()=>{
  const m=await load();
  for(const value of [null,"","all","0","-1","1.2","9007199254740992"]) assert.equal(m.singleProduct(value),"");
  assert.equal(m.singleProduct("unclassified"),"unclassified");
  const base={source:"live",mode:"inter",startDate:"2026-09-09",endDate:"2026-09-10",productId:"1"};
  const key=m.scopeKey(m.availabilityScope(base));
  for(const patch of [{productId:"2"},{productId:"unclassified"},{accountId:42},{source:"qianchuan"},{mode:"self"}]) assert.notEqual(m.scopeKey(m.availabilityScope({...base,...patch})),key);
  assert.equal(m.availabilityScope({...base,productId:"all"}),null);
});

test("分析名册隐藏当前范围无数据项，不按房间或停用排除历史数据，支持名称/ID 搜索",async()=>{
  const m=await load(), streamers=[{id:1,name:"甲",isActive:true,roomIds:[1]},{id:2,name:"乙",isActive:false,roomIds:[2]},{id:3,name:"丙",roomIds:[]}];
  const options={availability:{availabilityByStreamerId:{2:{inter:{status:"confirmed"}}}}};
  assert.deepEqual(m.analysisRoster(streamers,options).map(s=>s.id),[2]);
  assert.equal(m.isInactive(m.analysisRoster(streamers,options)[0]),true);
  assert.deepEqual(m.analysisRoster(streamers,{search:"乙"}).map(s=>s.id),[2]);
  assert.deepEqual(m.analysisRoster(streamers,{search:"3"}).map(s=>s.id),[3]);
  assert.equal(streamers[0].id,1);
});

test("无数据隐藏但待补录和待核对保留，加载/失败不使用无数据过滤",async()=>{
  const m=await load();
  const streamers=Array.from({length:6},(_,i)=>({id:i+1,name:`主播${i+1}`}));
  const availability={availabilityByStreamerId:{
    1:{inter:{status:"none"}},
    2:{inter:{status:"unavailable",reason:"missing_source"}},
    3:{inter:{status:"unavailable",reason:"pending"}},
    4:{inter:{status:"unavailable",reason:"needs_review"}},
    5:{inter:{status:"confirmed",confirmedSessionCount:1}},
  }};
  assert.deepEqual(m.analysisRoster(streamers,{availability}).map(s=>s.id),[5,2,3,4]);
  assert.equal(m.analysisRoster(streamers,{availability:null}).length,6);
  assert.equal(m.analysisRoster(streamers,{availability:{}}).length,6);
  assert.deepEqual(m.analysisRoster(streamers,{availability:{availabilityByStreamerId:{}}}),[]);
  assert.deepEqual(m.analysisRoster(streamers,{availability,search:"主播1"}),[]);
  assert.equal(m.analysisRoster(streamers,{availability,search:"主播2"})[0].id,2);
});

test("主播自比任一期有证据即保留，两期无数据才隐藏",async()=>{
  const m=await load(),none={status:"none"},confirmed={status:"confirmed",confirmedSessionCount:1};
  const streamers=Array.from({length:5},(_,i)=>({id:i+1,name:`主播${i+1}`}));
  const availability={availabilityByStreamerId:{
    1:{self:{current:none,baseline:none}},
    2:{self:{current:none,baseline:confirmed}},
    3:{self:{current:confirmed,baseline:none}},
    4:{self:{current:{status:"unavailable",reason:"pending"},baseline:none}},
  }};
  assert.deepEqual(m.analysisRoster(streamers,{mode:"self",availability}).map(s=>s.id),[2,3,4]);
  assert.equal(streamers.length,5);
});

test("名册仅使用当前成功的可用性，空搜索和无数据空态分开，已选标签可取消",()=>{
  const fs=require("node:fs");
  const page=fs.readFileSync(path.join(__dirname,"../frontend/dashboard/src/streamer-comparison/StreamerComparisonPage.jsx"),"utf8");
  assert.match(page,/availabilityIsCurrent && availability.status === "success" \? availability.data : null/);
  assert.match(page,/当前范围暂无有数据的主播/);
  assert.match(page,/rosterSearch.trim\(\)/);
  assert.match(page,/draftSelectionNames\(candidates, selectedIds\)/);
  assert.doesNotMatch(page,/完整名册独立显示/);
});

test("无数据、缺来源、待核对、读取失败和自比两期分别展示",async()=>{
  const m=await load();
  assert.equal(m.periodStatus({status:"none"}),"无数据");
  assert.equal(m.periodStatus({status:"unavailable",reason:"missing_source"}),"待补录（缺本来源）");
  assert.equal(m.periodStatus({status:"unavailable",reason:"needs_review"}),"待核对");
  const base={candidateId:1,mode:"self",scopeReady:true,state:"success"};
  const value=m.candidateAvailability({...base,data:{availabilityByStreamerId:{1:{self:{current:{status:"unavailable",reason:"pending"},baseline:{status:"confirmed",confirmedSessionCount:2}}}}}});
  assert.equal(value.text,"当前：待补录 · 上期：已确认 2 场");
  assert.match(m.candidateAvailability({...base,state:"error"}).text,/读取失败/);
});
