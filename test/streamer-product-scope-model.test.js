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

test("分析完整名册不按房间或停用排除，有数据优先，支持名称/ID 搜索",async()=>{
  const m=await load(), streamers=[{id:1,name:"甲",isActive:true,roomIds:[1]},{id:2,name:"乙",isActive:false,roomIds:[2]},{id:3,name:"丙",roomIds:[]}];
  const options={availability:{availabilityByStreamerId:{2:{inter:{status:"confirmed"}}}}};
  assert.deepEqual(m.analysisRoster(streamers,options).map(s=>s.id),[2,3,1]);
  assert.equal(m.isInactive(m.analysisRoster(streamers,options)[0]),true);
  assert.deepEqual(m.analysisRoster(streamers,{search:"乙"}).map(s=>s.id),[2]);
  assert.deepEqual(m.analysisRoster(streamers,{search:"3"}).map(s=>s.id),[3]);
  assert.equal(streamers[0].id,1);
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
