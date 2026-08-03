const assert = require("node:assert/strict");
const test = require("node:test");
const request = require("supertest");

const { createApp } = require("../src/app");
const {
  createCompetitorCollectionRouter,
} = require("../src/routes/competitor-collection");
const { createCompetitorsRouter } = require("../src/routes/competitors");

test("同行采集 API 暴露账号、目标、审计、补抓和终端任务合同", async () => {
  const calls = [];
  const service = {
    async listAccessAccounts() {
      return [{ id: 1, name: "账号 A" }];
    },
    async createAccessAccount(input) {
      calls.push(["account", input]);
      return { id: 1, ...input };
    },
    async updateAccessAccount(id, input) {
      calls.push(["account-update", id, input]);
      return { id: Number(id), ...input };
    },
    async listSessions() {
      calls.push(["sessions"]);
      return [{ id: 11, label: "运营电脑 A" }];
    },
    async registerSession(input) {
      calls.push(["session-create", input]);
      return { id: 11, ...input };
    },
    async projectTerminalSession(input) {
      calls.push(["terminal-session-project", input]);
      return { id: 11, ...input };
    },
    async updateSession(id, input) {
      calls.push(["session-update", id, input]);
      return { id: Number(id), ...input };
    },
    async retireSession(input) {
      calls.push(["session-retire", input]);
      return { outcome: "retired", pausedRunCount: 2 };
    },
    async listWatchTargets(input) {
      calls.push(["targets", input]);
      return [];
    },
    async createWatchTarget(input) {
      calls.push(["target", input]);
      return { id: 9, ...input };
    },
    async updateWatchTarget(id, input) {
      calls.push(["target-update", id, input]);
      return { id: Number(id), ...input };
    },
    async deleteWatchTarget(id) {
      calls.push(["target-delete", id]);
      return { id: Number(id), deleted: true };
    },
    async listRuns(input) {
      calls.push(["runs", input]);
      return [];
    },
    async listDailyHealth(input) {
      calls.push(["health", input]);
      return { businessDate: "2026-07-19", counts: {}, targets: [] };
    },
    async createManualRun(id) {
      calls.push(["manual", id]);
      return { id: 4, watchTargetId: Number(id), triggerType: "manual" };
    },
    async claimNextRun(input) {
      calls.push(["claim", input]);
      return null;
    },
    async completeRun(id, input) {
      calls.push(["complete", id, input]);
      return { id: Number(id), status: "succeeded" };
    },
    async failRun(id, input) {
      calls.push(["fail", id, input]);
      return { id: Number(id), status: "failed" };
    },
    async clearExpiredEvidence(input) {
      calls.push(["retention", input]);
      return { cleared: 0 };
    },
  };
  const app = createApp({
    config: { trustProxy: false },
    competitorsRouter: createCompetitorsRouter({
      service: {},
      collectionRouter: createCompetitorCollectionRouter({ service }),
      // 应用层不再使用共享写令牌；工作台写操作不能依赖浏览器持有服务器密钥。
      internalWriteToken: "legacy-token-must-not-block",
    }),
  });

  await request(app).get("/api/competitors/collection/access-accounts").expect(200);
  await request(app)
    .post("/api/competitors/collection/access-accounts")
    .send({ name: "账号 A", categories: ["智能家居"] })
    .expect(201);
  await request(app).get("/api/competitors/collection/sessions").expect(200);
  await request(app)
    .post("/api/competitors/collection/terminal/sessions/project")
    .send({ containerId: "3f41e583-2f5a-4e48-a455-e7b90c508833", revision: 1 })
    .expect(201);
  await request(app).post("/api/competitors/collection/sessions").send({ accessAccountId: 1 }).expect(201);
  await request(app).patch("/api/competitors/collection/sessions/11").send({ label: "运营电脑 A" }).expect(200);
  await request(app)
    .post("/api/competitors/collection/sessions/11/retire")
    .send({ expectedContainerId: "container-old", installationId: "install-a" })
    .expect(200);
  await request(app).get("/api/competitors/collection/targets?includeDeleted=true").expect(200);
  await request(app)
    .post("/api/competitors/collection/targets")
    .send({ douyinAccountId: "douyin-1" })
    .expect(201);
  await request(app).post("/api/competitors/collection/targets/9/manual-runs").expect(201);
  await request(app).post("/api/competitors/collection/runs/claim").send({}).expect(200);
  await request(app).post("/api/competitors/collection/runs/4/complete").send({}).expect(200);
  await request(app).post("/api/competitors/collection/runs/4/fail").send({}).expect(200);
  await request(app).get("/api/competitors/collection/health").expect(200);
  await request(app).post("/api/competitors/collection/maintenance/evidence-retention").send({ limit: 10 }).expect(200);

  assert.deepEqual(calls[0], ["account", { name: "账号 A", categories: ["智能家居"] }]);
  assert.deepEqual(calls.find((item) => item[0] === "targets"), ["targets", { includeDeleted: true }]);
  assert.equal(calls.find((item) => item[0] === "manual")[1], "9");
  assert.equal(calls.find((item) => item[0] === "claim")[1].constructor, Object);
  assert.ok(calls.some((item) => item[0] === "sessions"));
  assert.deepEqual(calls.find((item) => item[0] === "terminal-session-project"), ["terminal-session-project", {
    containerId: "3f41e583-2f5a-4e48-a455-e7b90c508833", revision: 1,
  }]);
  assert.deepEqual(calls.find((item) => item[0] === "session-retire"), ["session-retire", {
    expectedContainerId: "container-old", installationId: "install-a", collectionSessionId: "11",
  }]);
  assert.ok(calls.some((item) => item[0] === "health"));
});
