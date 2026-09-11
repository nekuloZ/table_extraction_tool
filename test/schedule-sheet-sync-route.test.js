const test = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { createApp } = require("../src/app");
const { createScheduleSheetSyncRouter } = require("../src/routes/schedule-sheet-sync");
function app(service) { return createApp({ scheduleSheetSyncRouter: createScheduleSheetSyncRouter({ service }) }); }
test("写入默认关闭", async () => {
  await request(app({})).post("/api/schedule-sheet-sync/execute").send({ confirm: true }).expect(403);
});
test("写入要求同源、明确确认且不能指定目标行列", async () => {
  const calls = [];
  const instance = createApp({ scheduleSheetSyncRouter: createScheduleSheetSyncRouter({ service: {}, writesEnabled: true,
    operator: { run: async input => { calls.push(input); return { state: "succeeded", row: 51 }; } } }) });
  const body = { scheduleId: 1, operationId: "id", expectedHash: "hash", confirm: true };
  await request(instance).post("/api/schedule-sheet-sync/execute").send(body).expect(403);
  await request(instance).post("/api/schedule-sheet-sync/execute").set("Host", "workbench.test").set("Origin", "https://evil.test").set("X-Schedule-Sync-Confirm", "1").send(body).expect(403);
  const send = b => request(instance).post("/api/schedule-sheet-sync/execute").set("Host", "workbench.test").set("Origin", "http://workbench.test").set("X-Schedule-Sync-Confirm", "1").send(b);
  await send({ ...body, row: 5 }).expect(400);
  await send({ ...body, confirm: false }).expect(400);
  assert.equal(calls.length, 0);
  const response = await send(body).expect(200);
  assert.equal(response.body.data.state, "succeeded"); assert.equal(calls[0].mode, "execute");
});
test("只读批量预览去重，业务阻塞按行保留", async () => {
  const calls = [], service = { preview: async id => { calls.push(id); if (id === 2) throw Object.assign(new Error("blocked"), { code: "SYNC_TARGET_UNRESOLVED" }); return { eligibility: "eligible", draft: { scheduleId: id } }; } };
  const response = await request(app(service)).post("/api/schedule-sheet-sync/preview").send({ scheduleIds: [1,2,1] }).expect(200);
  assert.deepEqual(calls, [1,2]); assert.equal(response.body.data.previewOnly, true);
  assert.equal(response.body.data.items[1].reason, "SYNC_TARGET_UNRESOLVED"); assert.equal(response.headers["cache-control"], "no-store");
});
test("无效 ID、超量、缺失列表拒绝且不调用 service", async () => {
  const instance = app({ preview: async () => assert.fail("must not read") });
  for (const scheduleIds of [undefined, [0], ["1"], [1.5], Array(201).fill(1)]) await request(instance).post("/api/schedule-sheet-sync/preview").send({ scheduleIds }).expect(400);
});
test("空范围明确返回空列表", async () => {
  const result = await request(app({ preview: async () => assert.fail() })).post("/api/schedule-sheet-sync/preview").send({ scheduleIds: [] }).expect(200);
  assert.deepEqual(result.body.data.items, []);
});
test("不开放启用、保存配置、发送或回执接口", async () => {
  const instance = app({ reserve: () => assert.fail(), activate: () => assert.fail(), recordOutcome: () => assert.fail() });
  for (const path of ["reserve", "activate", "outcome", "targets"]) await request(instance).post(`/api/schedule-sheet-sync/${path}`).send({}).expect(404);
});
test("权限拒绝不伪装成功或转为可写", async () => {
  const service = { preview: async () => { throw Object.assign(new Error("Forbidden"), { status: 403, expose: true }); } };
  await request(app(service)).post("/api/schedule-sheet-sync/preview").send({ scheduleIds: [1] }).expect(403);
});
