const assert = require("node:assert/strict");
const test = require("node:test");

const { createCompetitorCollectionReadModel } = require("../src/services/competitor-collection-read-model");

function fakeService() {
  return {
    async listDailyHealth() {
      return {
        businessDate: "2026-07-25",
        scheduleWindow: { label: "12:00–12:15" },
        counts: { succeeded: 1, failed: 1, pending: 1 },
        manual: { counts: {} },
        targets: [
          { watchTargetId: 1, douyinAccountId: "daren-a", state: "succeeded" },
          { watchTargetId: 2, douyinAccountId: "daren-b", state: "failed", runId: 82 },
          { watchTargetId: 3, douyinAccountId: "daren-c", state: "succeeded", projectionStatus: "failed", runId: 83 },
        ],
      };
    },
    async listSessions() {
      return [
        {
          id: 11,
          label: "运营电脑 A",
          status: "ready",
          deviceLabel: "设备 A",
          recovery: { state: "READY", action: "none" },
        },
        {
          id: 12,
          label: "运营电脑 B",
          status: "needs_login",
          deviceLabel: "设备 B",
          recovery: { state: "AUTH_REQUIRED", action: "reauthenticate", diagnosticCode: "SESSION_AUTH_EXPIRED" },
        },
      ];
    },
    async listRunEvents() {
      return { events: [{ id: 5, eventType: "run_succeeded" }], nextCursor: null };
    },
  };
}

function fakeRepository() {
  return {
    async listQueuedCollectionRuns() {
      return [
        { id: 91, collection_session_id: 11, watch_target_id: 1, queue_entered_at: "2026-07-25T04:00:00Z", execution_sla_at: "2026-07-25T04:10:00Z", target_snapshot: { douyinAccountId: "daren-a" } },
        { id: 92, collection_session_id: 11, watch_target_id: 2, queue_entered_at: "2026-07-25T04:01:00Z", execution_sla_at: "2026-07-25T04:20:00Z", target_snapshot: { douyinAccountId: "daren-b" } },
      ];
    },
    async collectionRevision() {
      return "2026-07-25T04:05:00Z";
    },
  };
}

test("dashboard 聚合：revision、队列队位、attention、会话恢复、事件", async () => {
  const readModel = createCompetitorCollectionReadModel({
    service: fakeService(),
    repository: fakeRepository(),
    now: () => new Date("2026-07-25T04:06:00.000Z"),
  });
  const dash = await readModel.dashboard();

  assert.equal(dash.revision, new Date("2026-07-25T04:05:00Z").toISOString());
  assert.equal(dash.computedAt, "2026-07-25T04:06:00.000Z");
  assert.deepEqual(dash.today.counts, { succeeded: 1, failed: 1, pending: 1 });

  // 队列：会话 11 有 2 条待执行，队位 1/2，ETA 取队尾
  const sessionA = dash.queueBySession.find((item) => item.sessionId === 11);
  assert.equal(sessionA.queuedCount, 2);
  assert.deepEqual(sessionA.queued.map((item) => item.position), [1, 2]);
  assert.equal(sessionA.eta, "2026-07-25T04:20:00Z");
  const sessionB = dash.queueBySession.find((item) => item.sessionId === 12);
  assert.equal(sessionB.queuedCount, 0);

  // attention：会话 B 需重新登录；目标 2 失败；目标 3 投影失败
  const reasons = dash.attention.map((item) => `${item.kind}:${item.reason}`).sort();
  assert.deepEqual(reasons, ["session:needs_login", "target:failed", "target:projection_failed"]);
  const sessionAttention = dash.attention.find((item) => item.kind === "session");
  assert.equal(sessionAttention.action.action, "reauthenticate");

  // 会话卡复用 serializer 的 recovery
  assert.equal(sessionB.recovery.action, "reauthenticate");

  assert.equal(dash.recentEvents.length, 1);
});

test("dashboard 正式路径在同一 repository snapshot 中构建当前账本，不再读取全局历史任务", async () => {
  let snapshotCalls = 0;
  const readModel = createCompetitorCollectionReadModel({
    service: {
      async listDailyHealth() { throw new Error("snapshot path must not call listDailyHealth"); },
      async listSessions() { throw new Error("snapshot path must not call listSessions"); },
      async listRunEvents() { throw new Error("snapshot path must not call listRunEvents"); },
    },
    repository: {
      async readCollectionDashboard({ businessDate }) {
        snapshotCalls += 1;
        assert.equal(businessDate, "2026-07-25");
        return {
          revision: "2026-07-25T04:05:00.000Z",
          computedAt: "2026-07-25T04:06:00.000Z",
          targets: [{
            id: 1, douyin_account_id: "daren-a", canonical_platform_uid: "daren-a", name: "达人 A",
            target_kind: "creator", platform_category_path: {}, collection_session_id: 11,
            collection_session_label: "运营电脑 A", collection_session_status: "ready",
          }],
          sessions: [{
            id: 11, label: "运营电脑 A", status: "ready", protocol_version: 3,
            container_id: "container-a", capability_state: "category_confirmed", supported_leaf_ids: ["pump"],
          }],
          latestRuns: [{
            id: 82, watch_target_id: 1, collection_session_id: 11, trigger_type: "scheduled",
            status: "succeeded", target_snapshot: { douyinAccountId: "daren-a" },
          }],
          health: [{
            watch_target_id: 1, douyin_account_id: "daren-a", target_kind: "creator",
            collection_session_id: 11, collection_session_label: "运营电脑 A", session_status: "ready",
            protocol_version: 3, run_id: 82, run_status: "succeeded",
          }],
          manualCounts: [{ status: "succeeded", count: 1 }],
          queuedRuns: [],
        };
      },
    },
    now: () => new Date("2026-07-25T04:07:00.000Z"),
  });

  const dash = await readModel.dashboard({ businessDate: "2026-07-25" });

  assert.equal(snapshotCalls, 1);
  assert.equal(dash.revision, "2026-07-25T04:05:00.000Z");
  assert.equal(dash.computedAt, "2026-07-25T04:06:00.000Z");
  assert.equal(dash.targets[0].douyinAccountId, "daren-a");
  assert.equal(dash.latestRuns[0].id, 82);
  assert.equal(dash.sessions[0].id, 11);
  assert.equal(dash.sessions[0].sessionId, 11);
  assert.equal(dash.sessions[0].containerId, "container-a");
  assert.equal(dash.sessions[0].readiness.isReady, true);
  assert.deepEqual(dash.today.counts, { succeeded: 1 });
  assert.deepEqual(dash.today.manualCounts, { succeeded: 1 });
  assert.deepEqual(dash.recentEvents, []);
});
