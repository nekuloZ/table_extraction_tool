const assert = require("node:assert/strict");
const test = require("node:test");
const { createCompetitorCollectionService } = require("../src/services/competitor-collection-service");

const DEVICE_ID = "device-1";
const CONTAINER_A = "11111111-1111-4111-8111-111111111111";
const CONTAINER_B = "22222222-2222-4222-8222-222222222222";

function createRepository() {
  let nextSessionId = 1;
  let nextTargetId = 1;
  let nextRunId = 1;
  const sessions = new Map();
  const targets = new Map();
  const runs = new Map();
  const events = [];
  const touchCalls = [];

  return {
    sessions,
    targets,
    runs,
    events,
    touchCalls,
    async getCollectionSession(id) { return sessions.get(Number(id)) || null; },
    async listCollectionSessions() { return [...sessions.values()]; },
    async upsertTerminalCollectionSession(input) {
      const current = [...sessions.values()].find((row) => row.container_id === input.containerId) || null;
      if (current && current.owner_device_id !== input.deviceId) return { outcome: "owner_conflict", session: current };
      if (current && current.status === "unbound") return { outcome: "retired", session: current };
      if (current && current.terminal_revision > input.revision) return { outcome: "stale", session: current };
      if (current && current.terminal_revision === input.revision) return { outcome: "idempotent", session: current };
      const row = current || {
        id: nextSessionId++,
        owner_device_id: input.deviceId,
        container_id: input.containerId,
        status: "needs_login",
        last_error_code: "",
      };
      row.label = input.label;
      row.protocol_version = input.protocolVersion;
      row.terminal_revision = input.revision;
      if (input.status) row.status = input.status;
      if (input.status === "ready") {
        row.verified_at = input.verifiedAt;
        row.last_error_code = "";
      }
      sessions.set(row.id, row);
      return { outcome: current ? "updated" : "created", session: row };
    },
    async touchCollectionSession(input) {
      const session = sessions.get(Number(input.id));
      if (!session) return null;
      touchCalls.push(input);
      session.protocol_version = input.protocolVersion;
      if (input.verifiedAt) {
        session.status = "ready";
        session.verified_at = input.verifiedAt;
        session.last_error_code = "";
      }
      if (input.lastErrorCode) session.last_error_code = input.lastErrorCode;
      return session;
    },
    async pauseCollectionSessionQueue({ collectionSessionId, errorCode }) {
      const session = sessions.get(Number(collectionSessionId));
      if (session) Object.assign(session, { status: "needs_login", last_error_code: errorCode });
      for (const run of runs.values()) {
        if (run.collection_session_id === Number(collectionSessionId) && run.status === "queued") run.status = "paused_for_login";
      }
    },
    async retireCollectionSession({ collectionSessionId, expectedContainerId }) {
      const session = sessions.get(Number(collectionSessionId));
      if (!session) return { outcome: "missing", session: null, pausedRunCount: 0 };
      if (session.container_id !== expectedContainerId) return { outcome: "stale_container", session, pausedRunCount: 0 };
      session.status = "unbound";
      return { outcome: "retired", session, pausedRunCount: 0 };
    },
    async appendRunEvent(event) { events.push(event); return event; },
    async createCollectionWatchTarget(input) {
      const session = sessions.get(Number(input.collectionSessionId));
      const row = {
        id: nextTargetId++,
        douyin_account_id: input.douyinAccountId,
        name: input.name || "",
        target_kind: input.targetKind,
        industry: input.industry || "",
        primary_category: input.primaryCategory,
        sub_category: input.subCategory || "",
        collection_session_id: Number(input.collectionSessionId),
        collection_session_label: session?.label || "",
        collection_session_status: session?.status || "",
      };
      targets.set(row.id, row);
      return row;
    },
    async getCollectionWatchTarget(id) { return targets.get(Number(id)) || null; },
    async updateCollectionWatchTarget(id, input) {
      const row = targets.get(Number(id));
      if (!row) return null;
      Object.assign(row, {
        douyin_account_id: input.douyinAccountId,
        name: input.name || "",
        target_kind: input.targetKind,
        industry: input.industry || "",
        primary_category: input.primaryCategory,
        sub_category: input.subCategory || "",
        collection_session_id: Number(input.collectionSessionId),
      });
      return row;
    },
    async hasActiveCollectionRunsForTarget({ targetId }) {
      return [...runs.values()].some((run) => run.watch_target_id === Number(targetId) && ["queued", "claimed", "running", "retrying"].includes(run.status));
    },
    async createManualCollectionRun(input) {
      const target = targets.get(Number(input.watchTargetId));
      const row = {
        id: nextRunId++,
        watch_target_id: Number(input.watchTargetId),
        collection_session_id: Number(input.collectionSessionId),
        status: "queued",
        trigger_type: "manual",
        target_snapshot: { douyinAccountId: target.douyin_account_id, targetKind: target.target_kind },
        source_snapshot: { collectionSessionId: input.collectionSessionId },
      };
      runs.set(row.id, row);
      return row;
    },
    async avgExecutionSecondsForSession() { return null; },
    async recomputeCollectionSessionSla() {},
  };
}

function browserContext({ connections = [] } = {}) {
  const context = { device: { id: DEVICE_ID, label: "运营电脑" }, container: { mode: "isolated" }, connections };
  return {
    async getAuthorizedTerminalContainerContext() { return context; },
    async getAuthorizedTerminalDeviceContext() { return { device: context.device }; },
    async getAuthorizedContainerContext() { return context; },
  };
}

function terminalInput(overrides = {}) {
  return {
    deviceId: DEVICE_ID,
    deviceCredential: "credential-1",
    containerId: CONTAINER_A,
    label: "水泵抖店",
    state: "ready",
    revision: 1,
    protocolVersion: 2,
    verifiedAt: "2026-08-05T04:00:00.000Z",
    ...overrides,
  };
}

async function setup() {
  const repository = createRepository();
  const service = createCompetitorCollectionService({
    repository,
    browserSessionContainerService: browserContext(),
    now: () => new Date("2026-08-05T04:05:00.000Z"),
  });
  const session = await service.projectTerminalSession(terminalInput());
  return { repository, service, session };
}

test("会话只能由终端投影，且必须是未连接的独立容器", async () => {
  const service = createCompetitorCollectionService({
    repository: createRepository(),
    browserSessionContainerService: browserContext({ connections: [{ id: 1 }] }),
  });
  await assert.rejects(service.projectTerminalSession(terminalInput()), (error) => error.code === "SESSION_CONTAINER_CONNECTED");
});

test("验证中投影只刷新版本，不能把已就绪会话降级为需要登录", async () => {
  const { repository, service, session } = await setup();
  await service.projectTerminalSession(terminalInput({ state: "verifying", revision: 2 }));
  assert.equal(repository.sessions.get(session.id).status, "ready");
});

test("服务端只接受状态与页面证据的固定配对", async () => {
  const { repository, service, session } = await setup();
  const context = { collectionSessionId: session.id, protocolVersion: 2, installationId: "install-1", deviceCredential: "credential-1" };
  await assert.rejects(service.reportSessionValidation({ ...context, state: "needs_login", evidence: "unknown" }), (error) => error.code === "INVALID_SESSION_VALIDATION_EVIDENCE");
  assert.equal(repository.sessions.get(session.id).status, "ready");
  await service.reportSessionValidation({ ...context, state: "needs_login", evidence: "login_page" });
  assert.equal(repository.sessions.get(session.id).status, "needs_login");
  assert.equal(repository.events.at(-1).eventType, "session_needs_login");
});

test("终端退役只校验电脑归属，不依赖已删除容器的插件登记", async () => {
  const { repository, service, session } = await setup();
  const retired = await service.retireSession({
    collectionSessionId: session.id,
    installationId: DEVICE_ID,
    deviceCredential: "credential-1",
    protocolVersion: 2,
    expectedContainerId: CONTAINER_A,
  });
  assert.equal(retired.outcome, "retired");
  assert.equal(repository.sessions.get(session.id).status, "unbound");
});

test("同行目标不再依赖访问账号，手动补抓只依赖已确认可用的会话", async () => {
  const { service, session } = await setup();
  const target = await service.createWatchTarget({
    douyinAccountId: "44566369745",
    targetKind: "creator",
    industry: "家居生活",
    primaryCategory: "智能家居",
    collectionSessionId: session.id,
  });
  const run = await service.createManualRun(target.id);
  assert.equal(run.triggerType, "manual");
  assert.equal(run.collectionSessionId, session.id);
  assert.equal("accessAccountId" in target, false);
});

test("有活跃任务时禁止切换目标会话，避免任务改投", async () => {
  const { repository, service, session } = await setup();
  const second = await service.projectTerminalSession(terminalInput({ containerId: CONTAINER_B, label: "备用抖店", revision: 1 }));
  const target = await service.createWatchTarget({
    douyinAccountId: "44566369745",
    targetKind: "creator",
    industry: "家居生活",
    primaryCategory: "智能家居",
    collectionSessionId: session.id,
  });
  repository.runs.set(99, { id: 99, watch_target_id: target.id, collection_session_id: session.id, status: "running" });
  await assert.rejects(
    service.updateWatchTarget(target.id, { collectionSessionId: second.id }),
    (error) => error.code === "TARGET_SESSION_CHANGE_BLOCKED"
  );
});
