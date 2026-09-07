const assert = require("node:assert/strict");
const test = require("node:test");
const request = require("supertest");

const { createApp } = require("../src/app");
const { createCompetitorCollectionRouter } = require("../src/routes/competitor-collection");
const { createCompetitorsRouter } = require("../src/routes/competitors");

test("同行采集 API 只保留终端会话投影、目标、补抓和任务合同", async () => {
  const calls = [];
  const service = {
    async listSessions() { calls.push(["sessions"]); return [{ id: 11, label: "水泵抖店", status: "ready" }]; },
    async createIdentityLookup(input) { calls.push(["identity-create", input]); return { id: 31, status: "queued", ...input }; },
    async getIdentityLookup(id) { calls.push(["identity-get", id]); return { id: Number(id), status: "queued" }; },
    async claimNextIdentityLookup(input) { calls.push(["identity-claim", input]); return null; },
    async completeIdentityLookup(id, input) { calls.push(["identity-complete", id, input]); return { id: Number(id), status: "succeeded" }; },
    async failIdentityLookup(id, input) { calls.push(["identity-fail", id, input]); return { id: Number(id), status: "failed" }; },
    async getSessionCategoryCatalog(id) { calls.push(["session-categories", id]); return { catalogVersion: "buyin-test", nodes: [], supportedLeafIds: [] }; },
    async projectTerminalSession(input) { calls.push(["terminal-project", input]); return { id: 11, ...input }; },
    async heartbeatTerminalSession(input) { calls.push(["terminal-heartbeat", input]); return { accepted: true, collectionSessionId: 11, containerId: input.containerId, receivedAt: "2026-09-07T06:00:00Z" }; },
    async retireSession(input) { calls.push(["retire", input]); return { outcome: "retired" }; },
    async reportSessionValidation(input) { calls.push(["validation", input]); return { id: 11, status: input.state }; },
    async listWatchTargets(input) { calls.push(["targets", input]); return []; },
    async createWatchTarget(input) { calls.push(["target", input]); return { id: 9, ...input }; },
    async updateWatchTarget(id, input) { calls.push(["target-update", id, input]); return { id: Number(id), ...input }; },
    async deleteWatchTarget(id) { calls.push(["target-delete", id]); return { id: Number(id), deleted: true }; },
    async listRuns(input) { calls.push(["runs", input]); return []; },
    async listTargetRuns(id, input) { calls.push(["target-runs", id, input]); return { runs: [{ id: 8, watchTargetId: Number(id) }], nextCursor: null }; },
    async listDailyHealth() { return { businessDate: "2026-08-05", counts: {}, targets: [] }; },
    async createManualRun(id) { calls.push(["manual", id]); return { id: 4, watchTargetId: Number(id), triggerType: "manual" }; },
    async claimNextRun(input) { calls.push(["claim", input]); return null; },
    async completeRun(id, input) { calls.push(["complete", id, input]); return { id: Number(id), status: "succeeded" }; },
    async retryProjection(id) { calls.push(["projection-retry", id]); return { id: Number(id), status: "succeeded", projectionStatus: "succeeded" }; },
    async failRun(id, input) { calls.push(["fail", id, input]); return { id: Number(id), status: "failed" }; },
    async clearExpiredEvidence() { return { cleared: 0 }; },
  };
  const app = createApp({
    config: { trustProxy: false },
    competitorsRouter: createCompetitorsRouter({
      service: {},
      collectionRouter: createCompetitorCollectionRouter({
        service,
        readModel: { async dashboard(query) { calls.push(["dashboard", query]); return { revision: "revision-1", targets: [] }; } },
      }),
    }),
  });

  await request(app).get("/api/competitors/collection/access-accounts").expect(404);
  await request(app).post("/api/competitors/collection/sessions").send({}).expect(404);
  await request(app).patch("/api/competitors/collection/sessions/11").send({}).expect(404);
  await request(app).get("/api/competitors/collection/sessions").expect(200);
  const heartbeat = await request(app).post("/api/competitors/collection/terminal/sessions/heartbeat").send({ collectionSessionId: 11, containerId: "container-a" }).expect(200);
  assert.equal(heartbeat.body.data.accepted, true);
  assert.deepEqual(calls.find((item) => item[0] === "terminal-heartbeat"), ["terminal-heartbeat", { collectionSessionId: 11, containerId: "container-a" }]);
  await request(app).get("/api/competitors/collection/sessions/11/categories").expect(200);
  await request(app).post("/api/competitors/collection/identity-lookups").send({ requestId: "lookup-1", accountName: "无线水泵厂商", collectionSessionId: 11 }).expect(201);
  await request(app).get("/api/competitors/collection/identity-lookups/31").expect(200);
  await request(app).post("/api/competitors/collection/identity-lookups/claim").send({ collectionSessionId: 11 }).expect(200);
  await request(app).post("/api/competitors/collection/identity-lookups/31/complete").send({ candidates: [] }).expect(200);
  await request(app).post("/api/competitors/collection/identity-lookups/31/fail").send({ errorCode: "timeout" }).expect(200);
  await request(app)
    .post("/api/competitors/collection/terminal/sessions/project")
    .send({ containerId: "3f41e583-2f5a-4e48-a455-e7b90c508833", revision: 1 })
    .expect(201);
  await request(app)
    .post("/api/competitors/collection/sessions/11/validation")
    .send({ state: "ready", evidence: "ready_page" })
    .expect(200);
  await request(app).get("/api/competitors/collection/targets?includeDeleted=true").expect(200);
  await request(app).get("/api/competitors/collection/dashboard?businessDate=2026-08-10").expect(200);
  await request(app).get("/api/competitors/collection/targets/9/runs?limit=20&cursor=8").expect(200);
  await request(app).post("/api/competitors/collection/targets").send({ douyinAccountId: "douyin-1" }).expect(201);
  await request(app).post("/api/competitors/collection/targets/9/manual-runs").expect(201);
  await request(app).post("/api/competitors/collection/runs/claim").send({}).expect(200);
  await request(app).post("/api/competitors/collection/runs/4/retry-projection").send({}).expect(200);
  await request(app).get("/api/competitors/collection/health").expect(200);

  assert.deepEqual(calls.find((item) => item[0] === "targets"), ["targets", { includeDeleted: true }]);
  const dashboardCall = calls.find((item) => item[0] === "dashboard");
  assert.equal(dashboardCall[0], "dashboard");
  assert.deepEqual({ ...dashboardCall[1] }, { businessDate: "2026-08-10" });
  const targetRunsCall = calls.find((item) => item[0] === "target-runs");
  assert.deepEqual(targetRunsCall.slice(0, 2), ["target-runs", "9"]);
  assert.deepEqual({ ...targetRunsCall[2] }, { limit: "20", cursor: "8" });
  assert.deepEqual(calls.find((item) => item[0] === "terminal-project"), ["terminal-project", {
    containerId: "3f41e583-2f5a-4e48-a455-e7b90c508833", revision: 1,
  }]);
  assert.deepEqual(calls.find((item) => item[0] === "session-categories"), ["session-categories", "11"]);
  assert.deepEqual(calls.find((item) => item[0] === "validation"), ["validation", {
    state: "ready", evidence: "ready_page", collectionSessionId: "11",
  }]);
  assert.deepEqual(calls.find((item) => item[0] === "identity-create"), ["identity-create", {
    requestId: "lookup-1", accountName: "无线水泵厂商", collectionSessionId: 11,
  }]);
  assert.equal(calls.find((item) => item[0] === "identity-get")[1], "31");
  assert.equal(calls.find((item) => item[0] === "identity-complete")[1], "31");
  assert.equal(calls.find((item) => item[0] === "manual")[1], "9");
  assert.equal(calls.find((item) => item[0] === "projection-retry")[1], "4");
});
