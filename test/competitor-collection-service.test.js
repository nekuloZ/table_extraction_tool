const assert = require("node:assert/strict");
const test = require("node:test");
const {
  createCompetitorCollectionService,
  projectionPayloadForCollectionRun,
} = require("../src/services/competitor-collection-service");
const {
  normalizeRunFailure,
  outcomeForFailure,
} = require("../src/domain/competitor-collection");

const DEVICE_ID = "device-1";
const CONTAINER_A = "11111111-1111-4111-8111-111111111111";
const CONTAINER_B = "22222222-2222-4222-8222-222222222222";

function createRepository() {
  let nextSessionId = 1;
  let nextTargetId = 1;
  let nextRunId = 1;
  let nextIdentityLookupId = 1;
  const sessions = new Map();
  const targets = new Map();
  const runs = new Map();
  const identityLookups = new Map();
  const events = [];
  const touchCalls = [];

  return {
    sessions,
    targets,
    runs,
    identityLookups,
    events,
    touchCalls,
    async getCollectionSession(id) { return sessions.get(Number(id)) || null; },
    async getIdentityLookup(id) { return identityLookups.get(Number(id)) || null; },
    async getIdentityLookupByRequestId(requestId) {
      return [...identityLookups.values()].find((row) => row.request_id === requestId) || null;
    },
    async createIdentityLookup(input) {
      const row = {
        id: nextIdentityLookupId++,
        request_id: input.requestId,
        collection_session_id: Number(input.collectionSessionId),
        account_name: input.accountName,
        status: "queued",
        candidates: [],
        expires_at: input.expiresAt,
        created_at: "2026-08-05T04:05:00.000Z",
        updated_at: "2026-08-05T04:05:00.000Z",
      };
      identityLookups.set(row.id, row);
      return row;
    },
    async claimNextIdentityLookup(input) {
      const row = [...identityLookups.values()].find((item) => item.collection_session_id === Number(input.collectionSessionId) && item.status === "queued");
      if (!row) return null;
      row.status = "claimed";
      row.executor_device_id = input.deviceId;
      row.claim_token = `claim-${row.id}`;
      return row;
    },
    async completeIdentityLookup(input) {
      const row = identityLookups.get(Number(input.id));
      if (!row || row.status !== "claimed" || row.executor_device_id !== input.deviceId || row.claim_token !== input.claimToken) return null;
      row.status = "succeeded";
      row.candidates = input.candidates;
      row.confirmed_profile = input.confirmedProfile;
      row.completed_at = "2026-08-05T04:06:00.000Z";
      return row;
    },
    async failIdentityLookup(input) {
      const row = identityLookups.get(Number(input.id));
      if (!row || row.status !== "claimed" || row.executor_device_id !== input.deviceId || row.claim_token !== input.claimToken) return null;
      row.status = "failed";
      row.error_code = input.errorCode;
      row.error_message = input.errorMessage;
      return row;
    },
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
    async confirmCollectionSessionValidation(input) {
      const session = sessions.get(Number(input.collectionSessionId));
      if (!session) return { outcome: "missing", session: null };
      if (session.terminal_revision > input.terminalRevision) return { outcome: "stale", session };
      if (session.terminal_revision === input.terminalRevision) {
        return {
          outcome: session.confirmation_attempt_id === input.confirmationAttemptId ? "idempotent" : "confirmation_conflict",
          session,
        };
      }
      session.terminal_revision = input.terminalRevision;
      session.confirmation_attempt_id = input.confirmationAttemptId;
      session.protocol_version = input.protocolVersion;
      session.status = input.validation.state === "needs_login" ? "needs_login" : "ready";
      if (input.capabilitySnapshot) {
        session.capability_catalog_version = "buyin-test-catalog";
        session.capability_state = input.capabilitySnapshot.state;
        session.capability_revision = (session.capability_revision || 0) + 1;
        session.capability_checked_at = input.capabilitySnapshot.checkedAt.toISOString();
        session.supported_leaf_ids = input.capabilitySnapshot.supportedLeafIds;
      }
      return {
        outcome: input.validation.state === "ready" && input.catalogSnapshot && !input.capabilitySnapshot ? "catalog_synced" : "confirmed",
        catalogVersion: session.capability_catalog_version || (input.catalogSnapshot ? "buyin-test-catalog" : null),
        capabilityRevision: session.capability_revision,
        session,
      };
    },
    async getPlatformCategoryPath({ catalogVersion, leafId }) {
      if (catalogVersion !== "buyin-test-catalog" || leafId !== "1000001345") return [];
      return [
        { node_id: "7", parent_node_id: null, name: "智能家居", level: 1 },
        { node_id: "1000001142", parent_node_id: "7", name: "五金/工具", level: 2 },
        { node_id: "1000001145", parent_node_id: "1000001142", name: "机电五金", level: 3 },
        { node_id: "1000001345", parent_node_id: "1000001145", name: "泵", level: 4 },
      ];
    },
    async getCollectionSessionCategoryCatalog({ collectionSessionId }) {
      const session = sessions.get(Number(collectionSessionId));
      return {
        capability: {
          catalog_version: session?.capability_catalog_version || null,
          capability_revision: session?.capability_revision || 0,
          checked_at: session?.capability_checked_at || null,
          supported_leaf_ids: session?.supported_leaf_ids || [],
        },
        nodes: await this.getPlatformCategoryPath({
          catalogVersion: session?.capability_catalog_version,
          leafId: "1000001345",
        }),
      };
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
        douyin_account_id: input.canonicalPlatformUid,
        canonical_platform_uid: input.canonicalPlatformUid,
        name: input.name || "",
        target_kind: input.targetKind,
        platform_category_path: input.platformCategoryPath,
        analysis_segment: input.analysisSegment || "",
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
        douyin_account_id: input.canonicalPlatformUid,
        canonical_platform_uid: input.canonicalPlatformUid,
        name: input.name || "",
        target_kind: input.targetKind,
        platform_category_path: input.platformCategoryPath,
        analysis_segment: input.analysisSegment || "",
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
    protocolVersion: 3,
    verifiedAt: "2026-08-05T04:00:00.000Z",
    ...overrides,
  };
}

function confirmationInput(collectionSessionId, overrides = {}) {
  return {
    collectionSessionId,
    installationId: DEVICE_ID,
    deviceCredential: "credential-1",
    protocolVersion: 3,
    terminalRevision: 2,
    confirmationAttemptId: "attempt-0001",
    loginEvidence: { state: "ready", evidence: "ready_page" },
    catalogSnapshot: {
      source: "buyin_daren_square",
      nodes: [
        { id: "7", parentId: null, name: "智能家居", level: 1 },
        { id: "1000001142", parentId: "7", name: "五金/工具", level: 2 },
        { id: "1000001145", parentId: "1000001142", name: "机电五金", level: 3 },
        { id: "1000001345", parentId: "1000001145", name: "泵", level: 4 },
      ],
    },
    capabilitySnapshot: {
      source: "compass_rank_talent",
      state: "category_confirmed",
      supportedLeafIds: ["1000001345"],
      checkedAt: "2026-08-05T04:04:00.000Z",
    },
    ...overrides,
  };
}

function targetInput(collectionSessionId, overrides = {}) {
  return {
    canonicalPlatformUid: "44566369745",
    targetKind: "creator",
    platformCategoryPath: {
      catalogVersion: "buyin-test-catalog",
      confirmedAt: "2026-08-05T04:04:00.000Z",
      leafId: "1000001345",
      nodes: [
        { id: "7", parentId: null, name: "智能家居", level: 1 },
        { id: "1000001142", parentId: "7", name: "五金/工具", level: 2 },
        { id: "1000001145", parentId: "1000001142", name: "机电五金", level: 3 },
        { id: "1000001345", parentId: "1000001145", name: "泵", level: 4 },
      ],
    },
    collectionSessionId,
    ...overrides,
  };
}

async function setup(avatarService = null) {
  const repository = createRepository();
  const service = createCompetitorCollectionService({
    repository,
    browserSessionContainerService: browserContext(),
    now: () => new Date("2026-08-05T04:05:00.000Z"),
    avatarService,
  });
  const session = await service.projectTerminalSession(terminalInput());
  await service.reportSessionValidation(confirmationInput(session.id));
  return { repository, service, session };
}

test("同行目标任务历史按 target + cursor 分页，不受全局最近任务数量影响", async () => {
  const repository = createRepository();
  const calls = [];
  repository.listCollectionRuns = async (input) => {
    calls.push(input);
    return [
      { id: 30, watch_target_id: 9, collection_session_id: 1, status: "succeeded", trigger_type: "scheduled" },
      { id: 29, watch_target_id: 9, collection_session_id: 1, status: "failed", trigger_type: "manual" },
      { id: 28, watch_target_id: 9, collection_session_id: 1, status: "queued", trigger_type: "manual" },
    ];
  };
  const service = createCompetitorCollectionService({
    repository,
    browserSessionContainerService: browserContext(),
  });

  const page = await service.listTargetRuns(9, { limit: "2", cursor: "31" });

  assert.deepEqual(calls, [{ targetId: 9, beforeId: 31, limit: 3 }]);
  assert.deepEqual(page.runs.map((run) => run.id), [30, 29]);
  assert.equal(page.nextCursor, "29");
  await assert.rejects(service.listTargetRuns(9, { cursor: "bad" }), /任务游标/);
});

function createProjectionRepository({ projectionStatus = "failed" } = {}) {
  const run = {
    id: 71,
    status: "succeeded",
    watch_target_id: 9,
    collection_session_id: 1,
    target_snapshot: { douyinAccountId: "44566369745" },
    result_snapshot: {
      profile: { uid: "buyin-71", name: "无线水泵工厂店" },
      overview: { cards: [] },
      history: { rows: [] },
    },
    projection_status: projectionStatus,
    projection_error: projectionStatus === "failed" ? "sessions import failed" : "",
    projection_attempt_count: 0,
    projection_retry_after: "2026-08-05T04:10:00.000Z",
  };
  const events = [];

  return {
    run,
    events,
    async getCollectionRun(id) { return Number(id) === run.id ? { ...run } : null; },
    async claimNextRepairableProjection({ runId, force }) {
      if (Number(runId) !== run.id || run.status !== "succeeded") return null;
      const eligible = run.projection_status === "pending"
        || run.projection_status === "processing"
        || (run.projection_status === "failed" && Boolean(force));
      if (!eligible) return null;
      run.projection_status = "processing";
      run.projection_lease_token = "lease-" + (run.projection_attempt_count + 1);
      run.projection_attempt_count += 1;
      run.projection_retry_after = null;
      return { ...run };
    },
    async finishCollectionRunProjection(input) {
      if (input.leaseToken !== run.projection_lease_token || run.projection_status !== "processing") return null;
      run.projection_status = input.projectionStatus;
      run.projection_error = input.projectionError || "";
      run.projection_retry_after = input.projectionRetryAfter || null;
      run.projection_lease_token = "";
      return { ...run };
    },
    async appendRunEvent(event) { events.push(event); return event; },
  };
}

function createCompletionRepository({ status = "claimed" } = {}) {
  const run = {
    id: 72,
    status,
    watch_target_id: 10,
    collection_session_id: 1,
    executor_device_id: DEVICE_ID,
    claim_token: "claim-72",
    trigger_type: "scheduled",
    page_route: "buyin",
    late_report_claim_token: status === "missed" ? "claim-72" : "",
    terminal_report_claim_token: "",
    target_snapshot: { douyinAccountId: "57896331355", targetKind: "creator" },
    projection_status: "",
  };
  const completedProjectionStatuses = [];
  const completedLateClaims = [];
  const failedLateClaims = [];
  const failedEvidenceSnapshots = [];
  return {
    run,
    completedProjectionStatuses,
    completedLateClaims,
    failedLateClaims,
    failedEvidenceSnapshots,
    async getCollectionSession(id) {
      return Number(id) === 1 ? { id: 1, owner_device_id: DEVICE_ID, protocol_version: 3, status: "ready" } : null;
    },
    async getCollectionRun(id) { return Number(id) === run.id ? { ...run } : null; },
    async completeCollectionRun(input) {
      completedProjectionStatuses.push(input.projectionStatus);
      completedLateClaims.push(Boolean(input.allowLateMissedClaim));
      Object.assign(run, {
        status: "succeeded",
        terminal_report_claim_token: input.claimToken,
        result_snapshot: input.resultSnapshot,
        snapshot_state: input.snapshotState,
        projection_status: input.projectionStatus,
        outcome: input.outcome,
      });
      return { ...run };
    },
    async failCollectionRun(input) {
      failedLateClaims.push(Boolean(input.allowLateMissedClaim));
      failedEvidenceSnapshots.push({ snapshot: input.evidenceSnapshot, state: input.evidenceState });
      Object.assign(run, {
        status: input.status,
        terminal_report_claim_token: input.status === "retrying" ? "" : input.claimToken,
        error_code: input.errorCode,
        error_message: input.errorMessage,
        outcome: input.outcome,
        snapshot_state: input.snapshotState,
      });
      return { ...run };
    },
    async claimNextRepairableProjection({ runId }) {
      if (Number(runId) !== run.id || run.projection_status !== "pending") return null;
      run.projection_status = "processing";
      run.projection_lease_token = "lease-72";
      run.projection_attempt_count = 1;
      return { ...run };
    },
    async finishCollectionRunProjection(input) {
      if (input.leaseToken !== run.projection_lease_token) return null;
      run.projection_status = input.projectionStatus;
      run.projection_error = input.projectionError || "";
      run.projection_lease_token = "";
      return { ...run };
    },
    async touchCollectionSession() {},
    async appendRunEvent() {},
    async avgExecutionSecondsForSession() { return null; },
    async recomputeCollectionSessionSla() {},
  };
}

function validBuyinResultSnapshot({
  douyinAccountId = "57896331355",
  targetKind = "creator",
  snapshotState = "records",
} = {}) {
  const rows = snapshotState === "no_data" ? [] : [{ date: "2026-08-05", revenue: "100" }];
  return {
    schemaVersion: 1,
    snapshotState,
    sourceType: "buyin",
    target: { douyinAccountId, targetKind },
    profile: snapshotState === "no_data" ? {} : { uid: "buyin-72", name: "无线水泵工厂店" },
    overview: { cards: [] },
    history: { headers: ["日期", "成交额"], rows, rowCount: rows.length, completeness: "complete" },
    recordCount: rows.length,
  };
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
  const context = { collectionSessionId: session.id, protocolVersion: 3, installationId: DEVICE_ID, deviceCredential: "credential-1", terminalRevision: 3, confirmationAttemptId: "attempt-0002" };
  await assert.rejects(service.reportSessionValidation({ ...context, loginEvidence: { state: "needs_login", evidence: "unknown" } }), (error) => error.code === "INVALID_SESSION_VALIDATION_EVIDENCE");
  assert.equal(repository.sessions.get(session.id).status, "ready");
  await service.reportSessionValidation({ ...context, loginEvidence: { state: "needs_login", evidence: "login_page" } });
  assert.equal(repository.sessions.get(session.id).status, "needs_login");
  assert.equal(repository.events.at(-1).eventType, "session_needs_login");
});

test("平台完整目录可先同步，罗盘叶子类目仍由后续确认写入", async () => {
  const repository = createRepository();
  const service = createCompetitorCollectionService({
    repository,
    browserSessionContainerService: browserContext(),
    now: () => new Date("2026-08-05T04:05:00.000Z"),
  });
  const session = await service.projectTerminalSession(terminalInput());

  const catalogOnly = await service.reportSessionValidation(confirmationInput(session.id, {
    capabilitySnapshot: undefined,
  }));
  assert.equal(catalogOnly.confirmation.outcome, "catalog_synced");
  assert.equal(repository.sessions.get(session.id).capability_revision, undefined);

  const capability = await service.reportSessionValidation(confirmationInput(session.id, {
    terminalRevision: 3,
    confirmationAttemptId: "attempt-0002",
    catalogSnapshot: undefined,
  }));
  assert.equal(capability.confirmation.outcome, "confirmed");
  assert.equal(repository.sessions.get(session.id).capability_revision, 1);
});

test("精选联盟真实完整目录规模可同步，不能以历史 5000 节点上限截断", async () => {
  const repository = createRepository();
  const service = createCompetitorCollectionService({
    repository,
    browserSessionContainerService: browserContext(),
  });
  const session = await service.projectTerminalSession(terminalInput());
  const nodes = Array.from({ length: 7651 }, (_, index) => ({
    id: `catalog-${index + 1}`,
    parentId: null,
    name: `平台类目 ${index + 1}`,
    level: 1,
  }));

  const result = await service.reportSessionValidation(confirmationInput(session.id, {
    catalogSnapshot: { source: "buyin_daren_square", nodes },
    capabilitySnapshot: undefined,
  }));

  assert.equal(result.confirmation.outcome, "catalog_synced");
});

test("同一确认版本只接受同一个 attempt，旧 revision 不覆盖新的能力投影", async () => {
  const { repository, service, session } = await setup();
  const sameAttempt = await service.reportSessionValidation(confirmationInput(session.id));
  assert.equal(sameAttempt.confirmation.outcome, "idempotent");
  await assert.rejects(
    service.reportSessionValidation(confirmationInput(session.id, { confirmationAttemptId: "attempt-conflict" })),
    (error) => error.code === "confirmation_conflict"
  );
  const stale = await service.reportSessionValidation(confirmationInput(session.id, {
    terminalRevision: 1,
    confirmationAttemptId: "attempt-stale",
  }));
  assert.equal(stale.confirmation.outcome, "stale");
  assert.equal(repository.sessions.get(session.id).capability_revision, 1);
});

test("同行目标必须使用当前会话已确认的目录版本与叶子类目", async () => {
  const { service, session } = await setup();
  await assert.rejects(
    service.createWatchTarget(targetInput(session.id, {
      platformCategoryPath: { ...targetInput(session.id).platformCategoryPath, catalogVersion: "buyin-stale" },
    })),
    (error) => error.code === "category_catalog_stale"
  );
  await assert.rejects(
    service.createWatchTarget(targetInput(session.id, {
      platformCategoryPath: {
        ...targetInput(session.id).platformCategoryPath,
        leafId: "other-leaf",
        nodes: [
          ...targetInput(session.id).platformCategoryPath.nodes.slice(0, -1),
          { id: "other-leaf", parentId: "1000001145", name: "其他叶子", level: 4 },
        ],
      },
    })),
    (error) => error.code === "category_unavailable"
  );
});

test("会话目录接口只返回当前店铺可用叶子及其祖先路径", async () => {
  const { service, session } = await setup();
  const catalog = await service.getSessionCategoryCatalog(session.id);
  assert.equal(catalog.catalogVersion, "buyin-test-catalog");
  assert.deepEqual(catalog.supportedLeafIds, ["1000001345"]);
  assert.deepEqual(catalog.nodes.map((node) => node.id), ["7", "1000001142", "1000001145", "1000001345"]);
});

test("终端退役只校验电脑归属，不依赖已删除容器的插件登记", async () => {
  const { repository, service, session } = await setup();
  const retired = await service.retireSession({
    collectionSessionId: session.id,
    installationId: DEVICE_ID,
    deviceCredential: "credential-1",
    protocolVersion: 3,
    expectedContainerId: CONTAINER_A,
  });
  assert.equal(retired.outcome, "retired");
  assert.equal(repository.sessions.get(session.id).status, "unbound");
});

test("新版终端可以退役旧协议遗留会话，避免 tombstone 无限重试", async () => {
  const { repository, service, session } = await setup();
  repository.sessions.get(session.id).protocol_version = 2;

  const retired = await service.retireSession({
    collectionSessionId: session.id,
    installationId: DEVICE_ID,
    deviceCredential: "credential-1",
    protocolVersion: 3,
    expectedContainerId: CONTAINER_A,
  });

  assert.equal(retired.outcome, "retired");
  assert.equal(repository.sessions.get(session.id).status, "unbound");
});

test("同行目标不再依赖访问账号，手动补抓只依赖已确认可用的会话", async () => {
  const { service, session } = await setup();
  const target = await service.createWatchTarget(targetInput(session.id));
  const run = await service.createManualRun(target.id);
  assert.equal(run.triggerType, "manual");
  assert.equal(run.collectionSessionId, session.id);
  assert.equal("accessAccountId" in target, false);
});

test("旧登录失败或心跳过期不挡新补抓，停用会话仍拒绝", async () => {
  const { repository, service, session } = await setup();
  const target = await service.createWatchTarget(targetInput(session.id));
  const stored = repository.sessions.get(session.id);
  stored.status = "needs_login";
  stored.effective_status = "needs_login";
  stored.last_error_code = "AUTH_REQUIRED";
  stored.last_heartbeat_at = "2020-01-01T00:00:00.000Z";
  assert.equal((await service.createManualRun(target.id)).status, "queued");
  stored.status = "disabled";
  stored.effective_status = "disabled";
  await assert.rejects(service.createManualRun(target.id));
});

test("心跳验证电脑和容器归属，只返回服务端收到时间，不修改登录、revision 或历史结果", async () => {
  const { repository, service, session } = await setup();
  const stored = repository.sessions.get(session.id);
  stored.status = "needs_login";
  stored.terminal_revision = 42;
  let writes = 0;
  repository.heartbeatCollectionSession = async ({ id, deviceId, containerId }) => {
    writes += 1;
    assert.deepEqual({ id, deviceId, containerId }, { id: session.id, deviceId: DEVICE_ID, containerId: CONTAINER_A });
    if (["disabled", "unbound"].includes(stored.status)) return null;
    return { ...stored, last_heartbeat_at: "2026-09-07T06:00:00.000Z" };
  };
  const input = { ...terminalInput(), collectionSessionId: session.id, revision: 1 };
  const reply = await service.heartbeatTerminalSession(input);
  assert.deepEqual(reply, { accepted: true, collectionSessionId: session.id, containerId: CONTAINER_A, receivedAt: "2026-09-07T06:00:00.000Z" });
  assert.equal(stored.status, "needs_login");
  assert.equal(stored.terminal_revision, 42);
  await assert.rejects(service.heartbeatTerminalSession({ ...input, containerId: CONTAINER_B }), { code: "SESSION_CONTAINER_MISMATCH" });
  stored.owner_device_id = "another-device";
  await assert.rejects(service.heartbeatTerminalSession(input));
  assert.equal(writes, 1);
  stored.owner_device_id = DEVICE_ID;
  stored.status = "unbound";
  await assert.rejects(service.heartbeatTerminalSession(input), { code: "SESSION_UNAVAILABLE" });
});

test("手动补抓的幂等返回不会重复写入 run_queued 事件", async () => {
  const { repository, service, session } = await setup();
  const target = await service.createWatchTarget(targetInput(session.id));
  const createManual = repository.createManualCollectionRun.bind(repository);
  let existing = null;
  repository.createManualCollectionRun = async (input) => {
    if (existing) return { run: { ...existing }, created: false };
    existing = await createManual(input);
    return { run: { ...existing }, created: true };
  };

  const first = await service.createManualRun(target.id);
  const second = await service.createManualRun(target.id);

  assert.equal(first.id, second.id);
  assert.equal(repository.events.filter((event) => event.eventType === "run_queued").length, 1);
});

test("采集投影以 run 固化的抖音号作为分类身份，不能被页面空值覆盖", () => {
  const projection = projectionPayloadForCollectionRun(
    {
      target_snapshot: {
        watchTargetId: 7,
        douyinAccountId: "57896331355",
      },
    },
    {
      search: { keyword: "无线水泵工厂店" },
      profile: { uid: "buyin-uid", name: "无线水泵工厂店", douyinAccountId: "" },
      overview: { cards: [] },
      history: { headers: [], rows: [] },
    }
  );

  assert.equal(projection.keyword, "57896331355");
  assert.equal(projection.opened.douyinAccountId, "57896331355");
  assert.equal(projection.opened.name, "无线水泵工厂店");
});

test("有活跃任务时禁止切换目标会话，避免任务改投", async () => {
  const { repository, service, session } = await setup();
  const second = await service.projectTerminalSession(terminalInput({ containerId: CONTAINER_B, label: "备用抖店", revision: 1 }));
  const target = await service.createWatchTarget(targetInput(session.id));
  repository.runs.set(99, { id: 99, watch_target_id: target.id, collection_session_id: session.id, status: "running" });
  await assert.rejects(
    service.updateWatchTarget(target.id, { collectionSessionId: second.id }),
    (error) => error.code === "TARGET_SESSION_CHANGE_BLOCKED"
  );
});

test("企业号查询由服务端排队、终端领取，并只返回可人工选择的稳定 UID 候选", async () => {
  const { service, session } = await setup();
  const created = await service.createIdentityLookup({
    requestId: "enterprise-lookup-1",
    accountName: "无线水泵厂商",
    collectionSessionId: session.id,
  });
  assert.equal(created.status, "queued");
  assert.equal("claimToken" in created, false);

  const idempotent = await service.createIdentityLookup({
    requestId: "enterprise-lookup-1",
    accountName: "无线水泵厂商",
    collectionSessionId: session.id,
  });
  assert.equal(idempotent.id, created.id);

  const terminalContext = {
    collectionSessionId: session.id,
    installationId: DEVICE_ID,
    deviceCredential: "credential-1",
    protocolVersion: 3,
  };
  const claimed = await service.claimNextIdentityLookup(terminalContext);
  assert.equal(claimed.id, created.id);
  assert.equal(claimed.claimToken, "claim-1");

  const completed = await service.completeIdentityLookup(created.id, {
    ...terminalContext,
    claimToken: claimed.claimToken,
    candidates: [
      { canonicalPlatformUid: "uid-1", name: "无线水泵厂商", followerCount: "12万", shortId: "28242643835" },
      { canonicalPlatformUid: "uid-1", name: "重复候选" },
      { canonicalPlatformUid: "uid-2", name: "无线水泵厂商", brand: "示例品牌" },
    ],
  });
  assert.equal(completed.status, "succeeded");
  assert.deepEqual(completed.candidates.map((candidate) => candidate.canonicalPlatformUid), ["uid-1", "uid-2"]);
  assert.equal(completed.candidates[0].shortId, "28242643835");
  assert.equal("claimToken" in completed, false);

  const replayed = await service.completeIdentityLookup(created.id, {
    ...terminalContext,
    claimToken: claimed.claimToken,
    candidates: [{ canonicalPlatformUid: "uid-1", name: "无线水泵厂商" }],
  });
  assert.equal(replayed.status, "succeeded");
  assert.deepEqual(replayed.candidates.map((candidate) => candidate.canonicalPlatformUid), ["uid-1", "uid-2"]);
});

test("final profile completion requires server expectation and exact identity", async () => {
  const { repository, service, session } = await setup();
  const created = await service.createIdentityLookup({
    requestId: "final-profile", accountName: "目标", collectionSessionId: session.id,
  });
  const context = { collectionSessionId: session.id, installationId: DEVICE_ID,
    deviceCredential: "credential-1", protocolVersion: 3 };
  const claimed = await service.claimNextIdentityLookup(context);
  const input = { ...context, claimToken: claimed.claimToken };
  const profile = { name: "目标", targetKind: "creator", canonicalPlatformUid: "dy-1",
    pageUid: "page-1", profileUrl: "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=page-1" };
  const row = repository.identityLookups.get(created.id);
  await assert.rejects(service.completeIdentityLookup(created.id, { ...input, confirmedProfile: profile }),
    { code: "UNEXPECTED_PROFILE_CONFIRMATION" });
  row.expected_profile_identity = { targetKind: "creator", canonicalPlatformUid: "dy-1" };
  await assert.rejects(service.completeIdentityLookup(created.id, { ...input, candidates: [{ name: "目标", canonicalPlatformUid: "dy-1" }] }),
    { code: "PROFILE_CONFIRMATION_REQUIRED" });
  await assert.rejects(service.completeIdentityLookup(created.id, { ...input, confirmedProfile: { ...profile, canonicalPlatformUid: "other" } }),
    { code: "PROFILE_CONFIRMATION_IDENTITY_MISMATCH" });
  await assert.rejects(service.completeIdentityLookup(created.id, { ...input, claimToken: "old", confirmedProfile: profile }),
    { code: "STALE_IDENTITY_LOOKUP_CLAIM" });
  assert.equal(row.status, "claimed");
  assert.equal(row.confirmed_profile, undefined);
  await service.completeIdentityLookup(created.id, { ...input, confirmedProfile: profile });
  assert.equal(row.status, "succeeded");
  assert.equal(row.confirmed_profile.pageUid, "page-1");
  await service.completeIdentityLookup(created.id, { ...input, confirmedProfile: { ...profile, name: "replay" } });
  assert.equal(row.confirmed_profile.name, "目标");
});

test("first confirmed target uses category validation and reference-only save", async () => {
  const avatarAsset = { sourceUrl: "https://p3.douyinpic.com/avatar.png", objectKey: "avatar-test/key", contentType: "image/png" };
  const { repository, service, session } = await setup({ async prepare(url) { assert.equal(url, avatarAsset.sourceUrl); return avatarAsset; } });
  const calls = [];
  repository.identityLookups.set(4, { status: "succeeded", result_valid: true, watch_target_id: null, collection_session_id: session.id,
    executor_device_id: DEVICE_ID, expected_profile_identity: { targetKind: "creator", canonicalPlatformUid: "44566369745" },
    confirmed_profile: { targetKind: "creator", canonicalPlatformUid: "44566369745", name: "目标",
      pageUid: "page1", profileUrl: "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=page1", avatar: avatarAsset.sourceUrl } });
  repository.createConfirmedWatchTarget = async (target, confirmation) => { calls.push({ target, confirmation }); return { targetId: 100 }; };
  assert.deepEqual(await service.createWatchTargetFromConfirmation(targetInput(session.id), { lookupId: 4, expectedRevision: 0 }), { targetId: 100 });
  assert.deepEqual(calls[0].confirmation, { lookupId: 4, expectedRevision: 0, avatarAsset });
  assert.equal(calls[0].target.collectionSessionId, session.id);
  await assert.rejects(service.createWatchTargetFromConfirmation(targetInput(session.id),
    { lookupId: 4, expectedRevision: 0, profileUrl: "https://example.com" }), { code: "INVALID_PROFILE_SAVE_INPUT" });
  assert.equal(calls.length, 1);
});

test("direct collection requires both terminal and plugin direct capabilities", async () => {
  const { repository, service, session } = await setup();
  const calls = [];
  repository.claimNextCollectionRun = async input => { calls.push(input); return null; };
  const context = { collectionSessionId: session.id, installationId: DEVICE_ID,
    deviceCredential: "credential-1", protocolVersion: 3 };
  const capability = ["competitor-profile-direct-v1"];
  for (const options of [{}, { terminalCapabilities: capability }, { pluginCapabilities: capability },
    { terminalCapabilities: capability, pluginCapabilities: "competitor-profile-direct-v1" },
    { terminalCapabilities: capability, pluginCapabilities: ["competitor-profile-confirmation-v1"] },
    { terminalCapabilities: capability, pluginCapabilities: capability }]) {
    await service.claimNextRun({ ...context, ...options });
  }
  assert.deepEqual(calls.map(call => call.supportsDirectProfile), [false, false, false, false, false, true]);
});

test("profile confirmation capability requires both terminal and executing plugin reports", async () => {
  const { repository, service, session } = await setup();
  const calls = [];
  repository.claimNextIdentityLookup = async input => { calls.push(input); return null; };
  const context = { collectionSessionId: session.id, installationId: DEVICE_ID,
    deviceCredential: "credential-1", protocolVersion: 3 };
  const capability = ["competitor-profile-confirmation-v1"];
  for (const options of [{}, { terminalCapabilities: capability }, { pluginCapabilities: capability },
    { terminalCapabilities: capability, pluginCapabilities: "competitor-profile-confirmation-v1" },
    { terminalCapabilities: capability, pluginCapabilities: capability }]) {
    await service.claimNextIdentityLookup({ ...context, ...options });
  }
  assert.deepEqual(calls.map(call => call.supportsProfileConfirmation), [false, false, false, false, true]);
});

test("读取企业号查询时由服务端主动标记过期，工作台可以直接重新查询", async () => {
  const { repository, service, session } = await setup();
  const created = await service.createIdentityLookup({
    requestId: "enterprise-lookup-expired", accountName: "无线水泵厂商", collectionSessionId: session.id,
  });
  let expires = 0;
  repository.expireIdentityLookups = async () => {
    expires += 1;
    const lookup = repository.identityLookups.get(created.id);
    lookup.status = "expired";
    lookup.error_code = "IDENTITY_LOOKUP_EXPIRED";
    lookup.error_message = "企业号查询已过期，请重新查询";
    lookup.completed_at = "2026-08-05T04:35:00.000Z";
    return [lookup];
  };

  const lookup = await service.getIdentityLookup(created.id);
  assert.equal(expires, 1);
  assert.equal(lookup.status, "expired");
  assert.equal(lookup.errorCode, "IDENTITY_LOOKUP_EXPIRED");
  assert.match(lookup.errorMessage, /重新查询/);
});

test("目标类型与罗盘类目范围不匹配都是终态业务失败", () => {
  for (const errorCode of ["TARGET_KIND_MISMATCH", "CATEGORY_SCOPE_MISMATCH"]) {
    const failure = normalizeRunFailure({ errorCode });
    assert.equal(failure.status, "failed");
    assert.equal(failure.retryable, false);
    assert.equal(outcomeForFailure(errorCode, failure.status).outcome, "failed");
  }
  assert.equal(outcomeForFailure("TARGET_KIND_MISMATCH", "failed").snapshotState, "target_kind_mismatch");
  assert.equal(outcomeForFailure("CATEGORY_SCOPE_MISMATCH", "failed").snapshotState, "category_scope_mismatch");
  assert.equal(outcomeForFailure("TERMINAL_OFFLINE", "failed").outcome, "failed");
  assert.equal(outcomeForFailure("TERMINAL_OFFLINE", "missed").outcome, "failed");
});

test("投影部分失败后可由显式重试幂等重放，跳过态不能进入 repair", async () => {
  const repository = createProjectionRepository();
  let imports = 0;
  const service = createCompetitorCollectionService({
    repository,
    browserSessionContainerService: browserContext(),
    competitorService: {
      async importPayload() {
        imports += 1;
        if (imports === 1) throw new Error("sessions import failed");
      },
    },
    now: () => new Date("2026-08-05T04:05:00.000Z"),
  });

  const first = await service.retryProjection(71);
  assert.equal(first.projectionStatus, "failed");
  assert.match(first.projectionError, /sessions import failed/);
  assert.ok(first.projectionRetryAfter);

  const second = await service.retryProjection(71);
  assert.equal(second.projectionStatus, "succeeded");
  assert.equal(imports, 2);
  assert.deepEqual(repository.events.map((event) => event.eventType), ["projection_failed", "projection_succeeded"]);

  repository.run.projection_status = "skipped_no_data";
  await assert.rejects(service.retryProjection(71), (error) => error.code === "PROJECTION_NOT_RETRYABLE");
});

test("完成 run 时先原子持久化 pending，重复 complete 不重复导入", async () => {
  const repository = createCompletionRepository();
  let imports = 0;
  const service = createCompetitorCollectionService({
    repository,
    browserSessionContainerService: browserContext(),
    competitorService: { async importPayload() { imports += 1; } },
    now: () => new Date("2026-08-05T04:05:00.000Z"),
  });
  const input = {
    collectionSessionId: 1,
    protocolVersion: 3,
    deviceCredential: "credential-1",
    claimToken: "claim-72",
    snapshotState: "records",
    resultSnapshot: validBuyinResultSnapshot(),
  };

  const completed = await service.completeRun(72, input);
  assert.deepEqual(repository.completedProjectionStatuses, ["pending"]);
  assert.equal(completed.projectionStatus, "succeeded");
  assert.equal(imports, 1);

  const duplicate = await service.completeRun(72, input);
  assert.equal(duplicate.projectionStatus, "succeeded");
  assert.equal(imports, 1);

  await assert.rejects(
    service.failRun(72, {
      collectionSessionId: 1,
      protocolVersion: 3,
      deviceCredential: "credential-1",
      claimToken: "claim-72",
      status: "failed",
      errorCode: "PARSE_FAILED",
    }),
    (error) => error.code === "TERMINAL_REPORT_CONFLICT"
  );
});

test("同一 claim 的 missed 任务接受迟到成功回传并收敛为 succeeded", async () => {
  const repository = createCompletionRepository({ status: "missed" });
  const service = createCompetitorCollectionService({
    repository,
    browserSessionContainerService: browserContext(),
    competitorService: { async importPayload() {} },
    now: () => new Date("2026-08-05T04:05:00.000Z"),
  });

  const completed = await service.completeRun(72, {
    collectionSessionId: 1,
    protocolVersion: 3,
    deviceCredential: "credential-1",
    claimToken: "claim-72",
    snapshotState: "records",
    resultSnapshot: validBuyinResultSnapshot(),
  });

  assert.equal(completed.status, "succeeded");
  assert.deepEqual(repository.completedLateClaims, [true]);
});

test("完成 run 时服务端拒绝路由、身份或结构不一致的结果契约", async () => {
  const repository = createCompletionRepository();
  const service = createCompetitorCollectionService({
    repository,
    browserSessionContainerService: browserContext(),
    now: () => new Date("2026-08-05T04:05:00.000Z"),
  });
  const input = {
    collectionSessionId: 1,
    protocolVersion: 3,
    deviceCredential: "credential-1",
    claimToken: "claim-72",
    snapshotState: "records",
    resultSnapshot: validBuyinResultSnapshot({ douyinAccountId: "not-the-frozen-target" }),
  };

  await assert.rejects(
    service.completeRun(72, input),
    (error) => error.code === "PARSE_CONTRACT_VIOLATION"
  );
  assert.equal(repository.run.status, "claimed");

  await assert.rejects(
    service.completeRun(72, {
      ...input,
      resultSnapshot: { ...validBuyinResultSnapshot(), sourceType: "compass" },
    }),
    (error) => error.code === "PARSE_CONTRACT_VIOLATION"
  );
});

test("同一 claim 的 missed 任务接受迟到终态失败，但不恢复 retrying", async () => {
  const repository = createCompletionRepository({ status: "missed" });
  const service = createCompetitorCollectionService({
    repository,
    browserSessionContainerService: browserContext(),
    now: () => new Date("2026-08-05T04:05:00.000Z"),
  });
  const context = {
    collectionSessionId: 1,
    protocolVersion: 3,
    deviceCredential: "credential-1",
    claimToken: "claim-72",
  };

  const failed = await service.failRun(72, {
    ...context,
    status: "failed",
    errorCode: "TARGET_KIND_MISMATCH",
    errorMessage: "没有唯一匹配达人",
  });
  assert.equal(failed.status, "failed");
  assert.deepEqual(repository.failedLateClaims, [true]);

  repository.run.status = "missed";
  const expiredRetry = await service.failRun(72, {
    ...context,
    status: "retrying",
    errorCode: "NETWORK_TIMEOUT",
  });
  assert.equal(expiredRetry.status, "missed");
  assert.deepEqual(repository.failedLateClaims, [true]);
});

test("失败回传会持久化受限的 Buyin 搜索诊断证据", async () => {
  const repository = createCompletionRepository();
  const service = createCompetitorCollectionService({
    repository,
    browserSessionContainerService: browserContext(),
    now: () => new Date("2026-08-11T05:12:00.000Z"),
  });

  await service.failRun(72, {
    collectionSessionId: 1,
    protocolVersion: 3,
    deviceCredential: "credential-1",
    claimToken: "claim-72",
    status: "retrying",
    errorCode: "SEARCH_RESULT_EMPTY_UNCONFIRMED",
    errorMessage: "搜索结果在等待期内仍为空",
    evidenceSnapshot: {
      schemaVersion: 1,
      sourceType: "buyin",
      searches: { primary: { empty: true, waitedMs: 12000 } },
    },
  });

  assert.deepEqual(repository.failedEvidenceSnapshots, [{
    snapshot: {
      schemaVersion: 1,
      sourceType: "buyin",
      searches: { primary: { empty: true, waitedMs: 12000 } },
    },
    state: "available",
  }]);
});
