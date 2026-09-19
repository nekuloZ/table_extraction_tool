const test=require("node:test");
const assert=require("node:assert/strict");
const request=require("supertest");
const {previewApp}=require("../scripts/preview-account-benchmark-real");
// Synthetic response only. These tests never connect to production or create a capture.
const snapshot={capturedAt:"2026-09-17T00:00:00Z",
  scope:{productId:"1",ownAccountId:"7",competitorTargetIds:"7",startDate:"2026-09-09",endDate:"2026-09-15"},
  options:{products:[],ownAccounts:[],competitors:[]},
  overview:{own:{accountId:7},competitors:[{targetId:7,avatarUrl:"/api/competitors/collection/avatars/test-profile?v=1"}]}};
const app=previewApp(snapshot);
const overviewUrl="/api/account-benchmark/overview";

test("multi preview only serves captured normalized variants, never computes unrecorded combinations",async()=>{
  const {normalizeBenchmarkScope}=require("../src/domain/account-benchmark");
  const {ownAccountId,...base}=snapshot.scope;
  const scope={...base,ownAccountIds:"6,7,8",viewMode:"separate",baselineAccountId:"6"};
  const variants=[scope,{...scope,viewMode:"combined"},{...scope,ownAccountIds:"7",baselineAccountId:"7"}]
    .map((query,index)=>({scope:normalizeBenchmarkScope(query),marker:index,competitors:[]}));
  const multi=previewApp({...snapshot,scope,variants});
  for(const variant of variants) {
    const query={...base,ownAccountIds:variant.scope.ownAccountIds.join(","),viewMode:variant.scope.viewMode,baselineAccountId:String(variant.scope.baselineAccountId)};
    assert.deepEqual((await request(multi).get(overviewUrl).query(query).expect(200)).body.data,variant);
  }
  assert.equal((await request(multi).get(overviewUrl).query(snapshot.scope).expect(200)).body.data.marker,2);
  for(const query of [{...scope,ownAccountIds:"6,7"},{...scope,ownAccountIds:"6,7,9"},{...scope,baselineAccountId:"8"},
    {...scope,startDate:"2026-09-10"},{...scope,source:"live"},{...scope,ownAccountId:"7"}]) {
    await request(multi).get(overviewUrl).query(query).expect(422);
  }
  await request(multi).get(overviewUrl+"?"+new URLSearchParams(scope)+"&ownAccountIds=6,7,8").expect(422);
});

test("readonly preview returns the same scoped snapshot on repeated reads",async()=>{
  for(let i=0;i<2;i++) {
    const response=await request(app).get(overviewUrl).query(snapshot.scope).expect(200);
    assert.deepEqual(response.body,{data:snapshot.overview});
    assert.equal(response.headers["cache-control"],"no-store");
  }
  const {productId,startDate,endDate}=snapshot.scope;
  const response=await request(app).get("/api/account-benchmark/options").query({productId,startDate,endDate}).expect(200);
  assert.deepEqual(response.body,{data:snapshot.options});
});
test("legacy single-account snapshot supports both views without inventing another account",async()=>{
  const {ownAccountId,...scope}=snapshot.scope;
  for(const viewMode of ["separate","combined"]) {
    const res=await request(app).get(overviewUrl).query({...scope,ownAccountIds:ownAccountId,viewMode,baselineAccountId:ownAccountId}).expect(200);
    assert.equal(res.body.data.scope.viewMode,viewMode);
    assert.equal(res.body.data.ownAccounts.length,1);
    assert.equal(Boolean(res.body.data.own.isSummary),viewMode==="combined");
  }
  await request(app).get(overviewUrl).query({...scope,ownAccountIds:"7,8"}).expect(422);
});
test("readonly preview refuses changed, omitted, extra and duplicate scope",async()=>{
  for(const scope of [{...snapshot.scope,ownAccountId:"8"},{...snapshot.scope,startDate:"2026-09-10"},
    {...snapshot.scope,competitorTargetIds:"7,8"},{...snapshot.scope,source:"live"},{}]) {
    await request(app).get(overviewUrl).query(scope).expect(422);
  }
  // Superagent merges successive object queries; use the wire URL to test an actual duplicate.
  await request(app).get(overviewUrl+"?"+new URLSearchParams(snapshot.scope)+"&productId=1").expect(422);
});
test("readonly preview refuses every non-GET method before business handlers",async()=>{
  for(const method of ["post","put","patch","delete","head","options"]) {
    for(const endpoint of [overviewUrl,"/live-data","/api/competitors/collection/avatars/test-profile"]) {
      await request(app)[method](endpoint).expect(405);
    }
  }
});
test("readonly preview is not an API proxy",async()=>{
  for(const endpoint of ["/api/competitors","/api/live-data-sheets/1","/api/account-benchmark/other"]) {
    await request(app).get(endpoint).expect(405);
  }
  await request(app).get("/api/events").expect(204);
});
test("readonly preview links only to explicit production evidence and versioned avatars",async()=>{
  const fullSheet=await request(app).get("/live-data?date=2026-09-09&sheetId=123").expect(302);
  assert.equal(fullSheet.headers.location,"http://159.75.92.235:27890/live-data?date=2026-09-09&sheetId=123");
  const avatar=await request(app).get("/api/competitors/collection/avatars/test-profile?v=999").expect(302);
  assert.equal(avatar.headers.location,"http://159.75.92.235:27890/api/competitors/collection/avatars/test-profile?v=1");
});
test("readonly preview refuses external or unrelated avatar endpoints",()=>{
  for(const avatarUrl of ["https://example.com/avatar","//example.com/avatar","/api/other","/api/competitors/collection/avatars/../other"]) {
    assert.throws(()=>previewApp({...snapshot,overview:{competitors:[{avatarUrl}]}}),/Unexpected avatar route/);
  }
});
test("readonly preview clearly marks the capture timestamp and refresh boundary",async()=>{
  const response=await request(app).get("/account-benchmark").query(snapshot.scope).expect(200);
  assert.match(response.text,/benchmark-preview-banner/);
  assert.match(response.text,/2026-09-17T00:00:00.000Z/);
  assert.match(response.text,/刷新不重采 · 未部署/);
  assert.match(response.text,/<div id="root">/);
  const entry=await request(app).get("/account-benchmark").expect(302);
  assert.match(entry.headers.location,/ownAccountId=7/);
  const integrated=await request(app).get('/competitors').query({...snapshot.scope,tab:'benchmark'}).expect(200);
  assert.match(integrated.text,/benchmark-preview-banner/);
  assert.match(integrated.text,/<div id="root">/);
});
