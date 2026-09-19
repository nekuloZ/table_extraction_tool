const test = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { createApp } = require("../src/app");
const { createAccountBenchmarkRouter } = require("../src/routes/account-benchmark");
const { createAccountBenchmarkService } = require("../src/services/account-benchmark-service");
const { createEmployeeAccess } = require("../src/middleware/employee-access");
const { createEmployeeAuthRouter } = require("../src/routes/employee-auth");

test("benchmark routes retain the real employee guard after release integration", async () => {
  const now = 1800000000000;
  let reads = 0;
  const auth = { async startAuthorization() {}, async finishAuthorization() {}, async logout() {}, async readSession() {
    return { user: { id: "8", name: "员工" }, expiresAt: now + 60000, validUntil: now + 60000 };
  } };
  const publicBaseUrl = "https://workbench.example";
  const api = request(createApp({
    employeeAuthRouter: createEmployeeAuthRouter({ service: auth, publicBaseUrl }),
    employeeAccess: createEmployeeAccess({ service: auth, publicBaseUrl, now: () => now }),
    accountBenchmarkRouter: createAccountBenchmarkRouter({ service: createAccountBenchmarkService({
      repository: { async readOptions() { reads++; return { products: [], ownAccounts: [], targets: [] }; } },
    }) }),
  }));
  for (const endpoint of ["options", "overview"]) {
    const res = await api.get("/api/account-benchmark/" + endpoint)
      .set("Authorization", "Bearer fake-device");
    assert.equal(res.status, 401);
    assert.equal(res.body.code, "EMPLOYEE_SESSION_INVALID");
  }
  assert.equal(reads, 0);
  await api.get("/account-benchmark").set("Accept", "text/html").expect(303);
  await api.get("/api/account-benchmark/options").query({startDate:"2026-09-09",endDate:"2026-09-15"})
    .set("Cookie", "wb_employee_session=" + "s".repeat(43)).expect(200);
  assert.equal(reads, 1);
});

const range = { startDate: "2026-09-09", endDate: "2026-09-15" };
const scope = { ...range, productId: 1, ownAccountId: 7, competitorTargetIds: "7,7,8" };
function setup(repository) {
  return request(createApp({ accountBenchmarkRouter: createAccountBenchmarkRouter({
    service: createAccountBenchmarkService({ repository, now: () => new Date("2026-09-16T00:00:00Z") }),
  }) }));
}
test("HTTP validates scalar parameters and bounded scope before touching repository", async () => {
  let reads = 0;
  const api = setup({ readOverview() { reads++; throw new Error("unexpected read"); } });
  for (const query of [
    {...scope, productId: undefined}, {...scope, ownAccountId: "9007199254740993"},
    {...scope, competitorTargetIds: "1,2,3,4,5,6"}, {...scope, endDate:"2026-10-31"},
    {...scope, startDate:"2026-02-30"}, {...scope, source:"qianchuan"},
    {...scope, startDate:"0000-01-01",endDate:"0000-01-02"},
    {...scope, ownAccountId:["7","9"]}, {...scope, competitorTargetIds:"7,,8"},
  ]) {
    const res = await api.get("/api/account-benchmark/overview").query(query);
    assert.equal(res.status, 400, JSON.stringify(query));
    assert.equal(res.body.code, "INVALID_SCOPE");
  }
  assert.equal(reads, 0);
});
test("options initial selection is explicit; unknown query keys and missing dates fail", async () => {
  let normalized;
  const api = setup({ async readOptions(scope) {
    normalized = scope;
    return { products:[{id:"1",name:"水泵"}], ownAccounts:[], targets:[] };
  } });
  const res = await api.get("/api/account-benchmark/options").query(range);
  assert.equal(res.status, 200);
  assert.equal(normalized.productId, null);
  assert.deepEqual(res.body.data.ownAccounts, []);
  assert.equal(res.body.data.products[0].id, 1);
  assert.equal((await api.get("/api/account-benchmark/options")).status, 400);
  assert.equal((await api.get("/api/account-benchmark/options").query({...range,productId:""})).status, 400);
});
test("options returns assigned segments and tri-state sample availability without hiding targets", async () => {
  const api = setup({ async readOptions() {
    return { products:[], ownAccounts:[], targets:[
      {id:7,name:"有样本",profile_uid:"p7",analysis_segment:"无线水泵",has_samples:true},
      {id:8,name:"无样本",profile_uid:"p8",analysis_segment:"",has_samples:false},
      {id:9,name:"未确认",profile_uid:null,analysis_segment:null,has_samples:null},
    ]};
  }});
  const res=await api.get("/api/account-benchmark/options").query(range);
  assert.equal(res.status,200);
  assert.deepEqual(res.body.data.competitors.map(row=>[row.targetId,row.analysisSegment,row.hasSamples]),
    [[7,"无线水泵",true],[8,null,false],[9,null,null]]);
});
test("overview keeps independent targets, unavailable mapping and compact safe metadata", async () => {
  let normalized;
  const api = setup({ async readOverview(scope) {
    normalized = scope;
    return { product:{id:"1",name:"水泵"}, own:{id:"7",name:"水泵小号"}, periods:[], ownSheets:[],
      targets: [
        {id:"7",name:"同行",profile_uid:"fixture-profile",profile_name:"已确认名称",target_kind:"creator",
          has_avatar:true,metadata_revision:"2",avatar:"https://secret/?token=never",raw_payload:{token:"never"}},
        {id:"8",name:"缺资料",profile_uid:null,target_kind:"enterprise"},
      ],
      competitors:[{targetId:7,profileUid:"fixture-profile",sessions:[]},{targetId:8,profileUid:null,sessions:[]}] };
  } });
  const res = await api.get("/api/account-benchmark/overview").query(scope);
  assert.equal(res.status,200);
  assert.deepEqual(normalized.competitorTargetIds,[7,8]);
  assert.equal(res.headers["cache-control"],"no-store");
  assert.equal(res.body.data.generatedAt,"2026-09-16T00:00:00.000Z");
  assert.equal(res.body.data.own.status,"empty");
  assert.equal(res.body.data.competitors[1].status,"unavailable");
  assert.equal(res.body.data.competitors[0].avatarUrl,"/api/competitors/collection/avatars/fixture-profile?v=2");
  assert.ok(!JSON.stringify(res.body).includes("never"));
});
test("repository failures are errors, never successful empty data; no write endpoint exists", async t => {
  t.mock.method(console, "error", () => {});
  const api = setup({ async readOverview() { throw new Error("private database detail"); } });
  const res = await api.get("/api/account-benchmark/overview").query(scope);
  assert.equal(res.status,500);
  assert.equal(res.body.error,"Internal server error");
  assert.equal(res.body.data,undefined);
  assert.equal((await api.post("/api/account-benchmark/overview").send(scope)).status,404);
  assert.equal((await request(createApp()).get("/health")).status,200);
});
