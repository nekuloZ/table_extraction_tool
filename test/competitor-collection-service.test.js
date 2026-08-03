const assert = require("node:assert/strict");
const test = require("node:test");
const { createCompetitorCollectionService } = require("../src/services/competitor-collection-service");

function memoryRepository() {
  let nextAccount = 1; let nextSession = 11; let nextTarget = 21; let nextRun = 31;
  const accounts = new Map(); const sessions = new Map(); const targets = new Map(); const runs = new Map();
  const touchCalls = [];
  return {
    accounts, sessions, targets, runs, touchCalls,
    async listCollectionAccessAccounts() { return [...accounts.values()]; },
    async getCollectionAccessAccount(id) { return accounts.get(Number(id)) || null; },
    async createCollectionAccessAccount(input) { const row = { id: nextAccount++, ...input }; accounts.set(row.id, row); return row; },
    async updateCollectionAccessAccount(id, input) { const row = accounts.get(Number(id)); if (!row) return null; Object.assign(row, input); return row; },
    async ensureCollectionAccountFingerprint({ accountId, identityFingerprint, verifiedAt }) { const account = accounts.get(Number(accountId)); if (account.identity_fingerprint && account.identity_fingerprint !== identityFingerprint) return { status: "conflict" }; account.identity_fingerprint = identityFingerprint; account.identity_verified_at = verifiedAt; return { status: "ok" }; },
    async listCollectionSessions() { return [...sessions.values()]; },
    async getCollectionSession(id) { return sessions.get(Number(id)) || null; },
    async getCollectionSessionByContainer({ deviceId, containerId }) { return [...sessions.values()].find((row) => row.owner_device_id === deviceId && row.container_id === containerId) || null; },
    async upsertTerminalCollectionSession(input) {
      const existing = [...sessions.values()].find((row) => row.container_id === input.containerId) || null;
      if (existing && existing.owner_device_id !== input.deviceId) return { outcome: "owner_conflict", session: existing };
      if (existing && existing.status === "unbound") return { outcome: "retired", session: existing };
      if (existing && Number(existing.terminal_revision || 0) > Number(input.revision)) return { outcome: "stale", session: existing };
      if (existing && Number(existing.terminal_revision || 0) === Number(input.revision)) return { outcome: "idempotent", session: existing };
      const row = existing || { id: nextSession++, access_account_id: null, owner_device_id: input.deviceId, container_id: input.containerId };
      Object.assign(row, { label: input.label, status: input.status, terminal_revision: input.revision, protocol_version: input.protocolVersion, verified_at: input.verifiedAt || row.verified_at || null });
      sessions.set(row.id, row);
      return { outcome: existing ? "updated" : "created", session: row };
    },
    async registerOrRebindCollectionSession(input) {
      const candidates = [...sessions.values()]
        .filter((row) => row.access_account_id === input.accessAccountId && row.owner_device_id === input.deviceId && row.status !== "disabled");
      const current = candidates.find((row) => row.container_id === input.containerId)
        || candidates.find((row) => row.status === "unbound" && [...targets.values()].some((target) => target.collection_session_id === row.id))
        || candidates.find((row) => row.status !== "unbound")
        || candidates[0];
      const row = current || { id: nextSession++, access_account_id: input.accessAccountId, owner_device_id: input.deviceId };
      Object.assign(row, { container_id: input.containerId, label: input.label, status: "ready", protocol_version: input.protocolVersion, verified_at: input.verifiedAt });
      sessions.set(row.id, row);
      for (const stale of candidates) {
        if (stale.id === row.id) continue;
        stale.status = "unbound";
        for (const target of targets.values()) if (target.collection_session_id === stale.id) target.collection_session_id = row.id;
        for (const run of runs.values()) {
          if (run.collection_session_id !== stale.id || !["queued", "claimed", "running", "retrying", "paused_for_login"].includes(run.status)) continue;
          run.collection_session_id = row.id;
          if (["claimed", "running"].includes(run.status)) run.status = "retrying";
        }
      }
      for (const run of runs.values()) {
        if (run.collection_session_id === row.id && run.status === "paused_for_login" && run.error_code === "SESSION_CONTAINER_RETIRED") {
          Object.assign(run, { status: "retrying", error_code: "", error_message: "", executor_device_id: null, claim_token: null });
        }
      }
      return row;
    },
    async createCollectionSession(input) { const row = { id: nextSession++, access_account_id: input.accessAccountId, owner_device_id: input.deviceId, container_id: input.containerId, label: input.label, status: "ready", protocol_version: input.protocolVersion, verified_at: input.verifiedAt }; sessions.set(row.id, row); return row; },
    async updateCollectionSession(id, input) { const row = sessions.get(Number(id)); if (!row) return null; Object.assign(row, input); return row; },
    async touchCollectionSession(input) {
      touchCalls.push(input);
      const row = sessions.get(Number(input?.id));
      if (!row) return null;
      if (input?.verifiedAt) {
        row.verified_at = input.verifiedAt;
        row.status = "ready";
        row.last_error_code = "";
      }
      if (input?.lastErrorCode) row.last_error_code = input.lastErrorCode;
      return row;
    },
    async listCollectionWatchTargets() { return [...targets.values()]; },
    async getCollectionWatchTarget(id) { return targets.get(Number(id)) || null; },
    async createCollectionWatchTarget(input) { const account = accounts.get(input.accessAccountId); const session = sessions.get(input.collectionSessionId); const row = { id: nextTarget++, douyin_account_id: input.douyinAccountId, name: input.name || "", target_kind: input.targetKind, industry: input.industry || "", primary_category: input.primaryCategory, sub_category: input.subCategory || "", access_account_id: input.accessAccountId, access_account_name: account?.name || "", collection_session_id: input.collectionSessionId, collection_session_label: session.label, collection_session_status: session.status }; targets.set(row.id, row); return row; },
    async updateCollectionWatchTarget(id, input) { const row = targets.get(Number(id)); if (!row) return null; Object.assign(row, { douyin_account_id: input.douyinAccountId, name: input.name || "", target_kind: input.targetKind, industry: input.industry || "", primary_category: input.primaryCategory, sub_category: input.subCategory || "", access_account_id: input.accessAccountId, collection_session_id: input.collectionSessionId }); return row; },
    async softDeleteCollectionWatchTarget(id) { return targets.delete(Number(id)); },
    async listCollectionRuns() { return [...runs.values()]; },
    async listCollectionHealth() { return []; },
    async createScheduledCollectionRuns() { return []; }, async markExpiredCollectionRuns() { return 0; },
    async createManualCollectionRun({ watchTargetId, collectionSessionId, scheduledFor, businessDate }) {
      const target = targets.get(Number(watchTargetId));
      const account = accounts.get(Number(target.access_account_id));
      const session = sessions.get(Number(collectionSessionId));
      const row = {
        id: nextRun++,
        watch_target_id: target.id,
        collection_session_id: collectionSessionId,
        page_route: target.target_kind === "creator" ? "buyin" : "compass",
        trigger_type: "manual",
        scheduled_for: scheduledFor,
        business_date: businessDate,
        status: "queued",
        target_snapshot: {
          watchTargetId: target.id,
          douyinAccountId: target.douyin_account_id,
          name: target.name,
          targetKind: target.target_kind,
          industry: target.industry,
          primaryCategory: target.primary_category,
          subCategory: target.sub_category,
        },
        source_snapshot: {
          accessAccountId: target.access_account_id,
          accessAccountName: account?.name,
          collectionSessionId: session?.id,
          collectionSessionLabel: session?.label,
          deviceId: session?.owner_device_id,
          containerId: session?.container_id,
          protocolVersion: session?.protocol_version,
        },
      };
      runs.set(row.id, row);
      return row;
    },
    async claimNextCollectionRun({ deviceId, collectionSessionId }) { const row = [...runs.values()].find((run) => run.collection_session_id === Number(collectionSessionId) && run.status === "queued"); if (!row) return null; Object.assign(row, { status: "claimed", executor_device_id: deviceId, claim_token: "claim-a", claim_expires_at: new Date(Date.now() + 60_000) }); return row; },
    async getCollectionRun(id) { return runs.get(Number(id)) || null; },
    async completeCollectionRun({ runId, deviceId, claimToken, resultSnapshot, outcome, snapshotState }) { const row = runs.get(Number(runId)); if (!row || row.executor_device_id !== deviceId || claimToken !== row.claim_token) return null; Object.assign(row, { status: "succeeded", result_snapshot: resultSnapshot, outcome, snapshot_state: snapshotState }); return row; },
    async failCollectionRun({ runId, deviceId, claimToken, status, errorCode, outcome, snapshotState }) { const row = runs.get(Number(runId)); if (!row || row.executor_device_id !== deviceId || claimToken !== row.claim_token) return null; Object.assign(row, { status, error_code: errorCode, outcome, snapshot_state: snapshotState }); return row; },
    async updateCollectionRunProgress({ runId, deviceId, claimToken, progress, executorInfo }) { const row = runs.get(Number(runId)); if (!row || row.executor_device_id !== deviceId || claimToken !== row.claim_token) return null; Object.assign(row, { progress, executor_info: executorInfo }); return row; },
    async pauseCollectionSessionQueue({ collectionSessionId, errorCode }) {
      for (const row of runs.values()) if (row.collection_session_id === Number(collectionSessionId) && row.status === "queued") row.status = "paused_for_login";
      const session = sessions.get(Number(collectionSessionId));
      if (session) Object.assign(session, { status: "needs_login", last_error_code: errorCode });
    },
    async retireCollectionSession({ collectionSessionId, expectedContainerId }) {
      const session = sessions.get(Number(collectionSessionId));
      if (!session) return { outcome: "missing", session: null, pausedRunCount: 0 };
      if (session.container_id !== expectedContainerId) return { outcome: "stale_container", session, pausedRunCount: 0 };
      if (session.status === "unbound") return { outcome: "already_retired", session, pausedRunCount: 0 };
      let pausedRunCount = 0;
      for (const run of runs.values()) {
        if (run.collection_session_id !== session.id || !["queued", "claimed", "running", "retrying"].includes(run.status)) continue;
        Object.assign(run, { status: "paused_for_login", error_code: "SESSION_CONTAINER_RETIRED", error_message: "本机浏览器容器已清理", executor_device_id: null, claim_token: null, claim_expires_at: null });
        pausedRunCount += 1;
      }
      Object.assign(session, { status: "unbound", last_error_code: "SESSION_CONTAINER_RETIRED" });
      return { outcome: "retired", session, pausedRunCount };
    },
    async clearExpiredCollectionEvidence() { return 0; },
    // 事件时间线：记录到 events 数组供断言
    events: [],
    async appendRunEvent(event) {
      const row = { id: this.events.length + 1, ...event };
      this.events.push(row);
      return row;
    },
    async listRunEvents({ runId } = {}) {
      return this.events.filter((event) => !runId || event.runId === Number(runId));
    },
    async setCollectionRunProjection({ runId, projectionStatus, projectionError = "" }) {
      const row = runs.get(Number(runId));
      if (!row) return null;
      Object.assign(row, { projection_status: projectionStatus, projection_error: projectionError });
      return row;
    },
    async avgExecutionSecondsForSession() { return null; },
    async recomputeCollectionSessionSla({ collectionSessionId, avgExecutionSeconds }) {
      const queued = [...runs.values()]
        .filter((run) => run.collection_session_id === Number(collectionSessionId) && ["queued", "retrying"].includes(run.status))
        .sort((a, b) => (a.queue_entered_at || a.scheduled_for || 0) > (b.queue_entered_at || b.scheduled_for || 0) ? 1 : -1);
      queued.forEach((run, index) => {
        run.execution_sla_at = new Date(new Date(run.queue_entered_at || Date.now()).getTime() + (index + 1) * avgExecutionSeconds * 1000);
      });
    },
  };
}

function browserContext({ connections = [], deviceId = "device-1" } = {}) {
  return {
    async getAuthorizedContainerContext() { return { device: { id: deviceId, label: "运营电脑" }, container: { mode: "isolated" }, connections }; },
    async getAuthorizedTerminalContainerContext(input = {}) { return { device: { id: input.deviceId || deviceId, label: "运营电脑" }, container: { mode: "isolated" }, connections }; },
  };
}

async function setup() {
  const repository = memoryRepository();
  const service = createCompetitorCollectionService({ repository, browserSessionContainerService: browserContext(), now: () => new Date("2026-07-19T00:05:00.000Z") });
  const account = await service.createAccessAccount({ name: "抖店 A", categories: ["智能家居", "汽车用品"] });
  const session = await service.registerSession({ accessAccountId: account.id, containerId: "isolated-a", label: "运营电脑 A", protocolVersion: 2, installationId: "install-a", deviceCredential: "credential-a", verification: { verifiedAt: "2026-07-19T00:00:00.000Z", identityFingerprint: "account-a" } });
  return { repository, service, account, session };
}

test("新同行会话只绑定无页面连接的 isolated 容器", async () => {
  const repository = memoryRepository();
  const account = await repository.createCollectionAccessAccount({ name: "抖店 A", status: "active", categories: [] });
  const service = createCompetitorCollectionService({ repository, browserSessionContainerService: browserContext({ connections: [{ id: 1 }] }) });
  await assert.rejects(service.registerSession({ accessAccountId: account.id, containerId: "shared", label: "x", protocolVersion: 2, installationId: "i", deviceCredential: "d", verification: { verifiedAt: "2026-07-19T00:00:00Z", identityFingerprint: "a" } }), (error) => error.code === "SESSION_CONTAINER_CONNECTED");
});

test("新会话和新同行目标不再要求访问账号或页面身份指纹", async () => {
  const repository = memoryRepository();
  const service = createCompetitorCollectionService({ repository, browserSessionContainerService: browserContext() });
  const session = await service.registerSession({
    containerId: "isolated-doudian",
    label: "吹风机 · 抖店",
    protocolVersion: 2,
    installationId: "install-a",
    deviceCredential: "credential-a",
    verification: { verifiedAt: "2026-08-03T00:00:00.000Z" },
  });
  assert.equal(session.accessAccountId, null);
  const target = await service.createWatchTarget({
    douyinAccountId: "creator-session-only",
    targetKind: "creator",
    industry: "家居生活",
    primaryCategory: "智能家居",
    collectionSessionId: session.id,
  });
  assert.equal(target.accessAccountId, null);
  assert.equal(target.collectionSessionId, session.id);
  assert.equal((await service.createManualRun(target.id)).collectionSessionId, session.id);
});

test("终端专用投影按全局容器锁定电脑并用 revision 防止旧状态覆盖", async () => {
  const repository = memoryRepository();
  const service = createCompetitorCollectionService({ repository, browserSessionContainerService: browserContext() });
  const input = {
    deviceId: "device-1",
    deviceCredential: "terminal-only-secret",
    containerId: "3f41e583-2f5a-4e48-a455-e7b90c508833",
    label: "水泵抖店",
    protocolVersion: 2,
    revision: 1,
    state: "login_required",
  };
  const waiting = await service.projectTerminalSession(input);
  assert.equal(waiting.status, "needs_login");
  assert.equal(waiting.accessAccountId, null);

  const ready = await service.projectTerminalSession({ ...input, revision: 2, state: "ready", verifiedAt: "2026-08-03T04:00:00.000Z" });
  assert.equal(ready.id, waiting.id);
  assert.equal(ready.status, "ready");

  const stale = await service.projectTerminalSession({ ...input, label: "旧消息", revision: 1, state: "login_required" });
  assert.equal(stale.label, "水泵抖店");
  const eventCount = repository.events.length;
  await service.projectTerminalSession({ ...input, revision: 2, state: "ready" });
  assert.equal(repository.events.length, eventCount);
  await assert.rejects(
    createCompetitorCollectionService({ repository, browserSessionContainerService: browserContext({ deviceId: "device-other" }) })
      .projectTerminalSession({ ...input, deviceId: "device-other", revision: 3, state: "ready" }),
    (error) => error.code === "SESSION_OWNER_CONFLICT"
  );
  await assert.rejects(
    service.projectTerminalSession({ ...input, containerId: "legacy-container", revision: 3 }),
    (error) => error.code === "INVALID_TERMINAL_CONTAINER_ID"
  );
});

test("同一电脑重建容器时保留会话 ID，并迁移遗留目标和待执行任务", async () => {
  const { repository, service, account, session } = await setup();
  const target = await service.createWatchTarget({
    douyinAccountId: "enterprise-rebind",
    name: "重绑企业号",
    targetKind: "enterprise",
    primaryCategory: "智能家居",
    accessAccountId: account.id,
    collectionSessionId: session.id,
  });
  const run = await service.createManualRun(target.id);

  const rebound = await service.registerSession({
    accessAccountId: account.id,
    containerId: "isolated-recreated",
    label: "运营电脑 A（重建）",
    protocolVersion: 2,
    installationId: "install-a",
    deviceCredential: "credential-a",
    verification: { verifiedAt: "2026-07-19T01:00:00.000Z", identityFingerprint: "account-a" },
  });

  assert.equal(rebound.id, session.id);
  assert.equal(rebound.containerId, "isolated-recreated");
  assert.equal(repository.targets.get(target.id).collection_session_id, session.id);
  assert.equal(repository.runs.get(run.id).collection_session_id, session.id);
  assert.equal([...repository.sessions.values()].filter((item) => item.status === "ready").length, 1);
});

test("容器退役暂停未完成任务，重绑复用 unbound 会话且旧退役事件不会误伤新容器", async () => {
  const { repository, service, account, session } = await setup();
  const target = await service.createWatchTarget({
    douyinAccountId: "enterprise-retire",
    name: "退役重绑企业号",
    targetKind: "enterprise",
    primaryCategory: "智能家居",
    accessAccountId: account.id,
    collectionSessionId: session.id,
  });
  const run = await service.createManualRun(target.id);
  Object.assign(repository.runs.get(run.id), {
    status: "claimed",
    executor_device_id: "device-1",
    claim_token: "claim-old",
  });
  const context = {
    collectionSessionId: session.id,
    protocolVersion: 2,
    installationId: "install-a",
    deviceCredential: "credential-a",
  };

  const retired = await service.retireSession({ ...context, expectedContainerId: "isolated-a" });
  assert.equal(retired.outcome, "retired");
  assert.equal(retired.pausedRunCount, 1);
  assert.equal(repository.sessions.get(session.id).status, "unbound");
  assert.equal(repository.runs.get(run.id).status, "paused_for_login");
  assert.equal(repository.runs.get(run.id).error_code, "SESSION_CONTAINER_RETIRED");
  assert.equal(repository.runs.get(run.id).claim_token, null);

  const rebound = await service.registerSession({
    accessAccountId: account.id,
    containerId: "isolated-new",
    label: "运营电脑 A（新容器）",
    protocolVersion: 2,
    installationId: "install-a",
    deviceCredential: "credential-a",
    verification: { verifiedAt: "2026-07-19T01:00:00.000Z", identityFingerprint: "account-a" },
  });
  assert.equal(rebound.id, session.id);
  assert.equal(repository.runs.get(run.id).status, "retrying");
  assert.equal(repository.runs.get(run.id).error_code, "");

  const stale = await service.retireSession({ ...context, expectedContainerId: "isolated-a" });
  assert.equal(stale.outcome, "stale_container");
  assert.equal(stale.errorCode, "STALE_CONTAINER_EVENT");
  assert.equal(repository.sessions.get(session.id).status, "ready");
});

test("容器退役只允许会话所属电脑执行", async () => {
  const { repository, session } = await setup();
  const service = createCompetitorCollectionService({
    repository,
    browserSessionContainerService: browserContext({ deviceId: "device-other" }),
    now: () => new Date("2026-07-24T04:00:00.000Z"),
  });

  await assert.rejects(
    service.retireSession({
      collectionSessionId: session.id,
      protocolVersion: 2,
      installationId: "install-a",
      deviceCredential: "credential-a",
      expectedContainerId: session.containerId,
    }),
    /另一台电脑/,
  );

  assert.equal(repository.sessions.get(session.id).status, "ready");
});

test("同行目标只选择抖店会话，路由由类型自动决定", async () => {
  const { service, account, session } = await setup();
  const creator = await service.createWatchTarget({ douyinAccountId: "creator-1", targetKind: "creator", primaryCategory: "智能家居", accessAccountId: account.id, collectionSessionId: session.id });
  const enterprise = await service.createWatchTarget({ douyinAccountId: "enterprise-1", name: "罗盘企业号", targetKind: "enterprise", primaryCategory: "智能家居", accessAccountId: account.id, collectionSessionId: session.id });
  assert.equal(creator.pageRoute, "buyin");
  assert.equal(enterprise.pageRoute, "compass");
});

test("同行目标保存行业归属与账号名，并带入任务快照", async () => {
  const { repository, service, account, session } = await setup();
  const creator = await service.createWatchTarget({ douyinAccountId: "creator-1", name: "锦汐", targetKind: "creator", industry: "家居生活", primaryCategory: "智能家居", subCategory: "智能水泵", accessAccountId: account.id, collectionSessionId: session.id });
  assert.equal(creator.name, "锦汐");
  assert.equal(creator.industry, "家居生活");
  assert.equal(creator.subCategory, "智能水泵");
  const manual = await service.createManualRun(creator.id);
  assert.equal(manual.targetSnapshot.name, "锦汐");
  assert.equal(manual.targetSnapshot.douyinAccountId, "creator-1");
  assert.equal(manual.targetSnapshot.industry, "家居生活");
  const updated = await service.updateWatchTarget(creator.id, { name: "锦汐（更新）", douyinAccountId: "creator-1", targetKind: "creator", industry: "家居生活", primaryCategory: "智能家居", subCategory: "智能水泵", accessAccountId: account.id, collectionSessionId: session.id });
  assert.equal(updated.name, "锦汐（更新）");
  assert.equal(repository.targets.get(creator.id).name, "锦汐（更新）");
});

test("未就绪的同行会话不能被新目标或手动采集选择", async () => {
  const { repository, service, account, session } = await setup();
  repository.sessions.get(session.id).status = "needs_login";
  await assert.rejects(
    service.createWatchTarget({ douyinAccountId: "creator-1", targetKind: "creator", primaryCategory: "智能家居", accessAccountId: account.id, collectionSessionId: session.id }),
    (error) => error.status === 409
  );
});

test("会话读模型提供脱敏恢复状态，Web 不能伪造会话状态", async () => {
  const { repository, service, session } = await setup();
  repository.sessions.get(session.id).status = "needs_login";
  repository.sessions.get(session.id).last_error_code = "LOGIN_REQUIRED";
  const [listed] = await service.listSessions();
  assert.deepEqual(listed.recovery.state, "AUTH_REQUIRED");
  assert.equal(listed.recovery.action, "reauthenticate");
  assert.equal(listed.recovery.identityFingerprint, undefined);
  await assert.rejects(
    service.updateSession(session.id, { status: "ready" }),
    (error) => error.status === 409
  );
});

test("终端重新验证后，当前 ready 状态会清除历史登录诊断的展示影响", async () => {
  const { repository, service, session } = await setup();
  repository.sessions.get(session.id).last_error_code = "LOGIN_REQUIRED";
  const [listed] = await service.listSessions();
  assert.equal(listed.status, "ready");
  assert.equal(listed.recovery.state, "READY");
  assert.equal(listed.recovery.diagnosticCode, null);
});

test("已绑定终端的轻量验证会刷新会话，登录失效或访问限制会停止自动执行", async () => {
  const { repository, service, session } = await setup();
  const context = {
    collectionSessionId: session.id,
    protocolVersion: 2,
    installationId: "install-a",
    deviceCredential: "credential-a",
  };

  const ready = await service.reportSessionValidation({ ...context, state: "ready" });
  assert.equal(ready.status, "ready");
  assert.equal(ready.recovery.state, "READY");
  assert.equal(ready.validation.intervalHours, 168);
  assert.ok(ready.validation.nextValidationAt);

  const needsLogin = await service.reportSessionValidation({ ...context, state: "needs_login" });
  assert.equal(needsLogin.status, "needs_login");
  assert.equal(needsLogin.recovery.state, "AUTH_REQUIRED");
  assert.equal(needsLogin.validation.nextValidationAt, null);

  const restricted = await service.reportSessionValidation({ ...context, state: "access_restricted" });
  assert.equal(restricted.status, "needs_login");
  assert.equal(restricted.recovery.state, "ACCESS_RESTRICTED");
  assert.equal(repository.sessions.get(session.id).last_error_code, "ACCOUNT_PERMISSION_DENIED");
});

test("单条任务检测到登录页时只保留目标级证据，不能直接暂停共享会话", async () => {
  const { repository, service, account, session } = await setup();
  const target = await service.createWatchTarget({
    douyinAccountId: "creator-1",
    targetKind: "creator",
    primaryCategory: "智能家居",
    accessAccountId: account.id,
    collectionSessionId: session.id,
  });
  await service.createManualRun(target.id);
  const context = { collectionSessionId: session.id, protocolVersion: 2, installationId: "install-a", deviceCredential: "credential-a" };
  const claimed = await service.claimNextRun(context);

  const saved = await service.failRun(claimed.id, {
    ...context,
    claimToken: claimed.claimToken,
    status: "login_required",
    errorCode: "SESSION_AUTH_EXPIRED",
    errorMessage: "精选联盟要求重新登录",
  });

  assert.equal(saved.status, "login_required");
  assert.equal(repository.runs.get(claimed.id).error_code, "SESSION_AUTH_EXPIRED");
  assert.equal(repository.sessions.get(session.id).status, "ready");
  assert.equal(repository.sessions.get(session.id).last_error_code, undefined);
});

test("领取凭据只返回给 runtime，迟到 token 不能覆盖结果", async () => {
  const { repository, service, account, session } = await setup();
  const target = await service.createWatchTarget({ douyinAccountId: "creator-1", targetKind: "creator", primaryCategory: "智能家居", accessAccountId: account.id, collectionSessionId: session.id });
  const manual = await service.createManualRun(target.id);
  assert.equal(manual.claimToken, undefined);
  const context = { collectionSessionId: session.id, protocolVersion: 2, installationId: "install-a", deviceCredential: "credential-a" };
  const claimed = await service.claimNextRun(context);
  assert.equal(claimed.claimToken, "claim-a");
  await assert.rejects(service.completeRun(claimed.id, { ...context, claimToken: "stale", resultSnapshot: {} }), (error) => error.code === "STALE_CLAIM_TOKEN");
  const saved = await service.completeRun(claimed.id, { ...context, claimToken: "claim-a", resultSnapshot: { snapshotState: "records" } });
  assert.equal(saved.status, "succeeded");
  assert.equal(repository.runs.get(claimed.id).status, "succeeded");
});

test("无数据是成功完成的业务结果：completed/no_data 持久化 outcome", async () => {
  const { repository, service, account, session } = await setup();
  const target = await service.createWatchTarget({ douyinAccountId: "creator-nodata", targetKind: "creator", primaryCategory: "智能家居", accessAccountId: account.id, collectionSessionId: session.id });
  await service.createManualRun(target.id);
  const context = { collectionSessionId: session.id, protocolVersion: 2, installationId: "install-a", deviceCredential: "credential-a" };
  const claimed = await service.claimNextRun(context);
  const saved = await service.completeRun(claimed.id, {
    ...context,
    claimToken: claimed.claimToken,
    resultSnapshot: { snapshotState: "no_data", noDataReason: "按抖音号搜索后没有返回结果", profile: {} },
  });

  assert.equal(saved.status, "succeeded");
  assert.equal(saved.snapshotState, "no_data");
  const row = repository.runs.get(claimed.id);
  assert.equal(row.outcome, "completed");
  assert.equal(row.snapshot_state, "no_data");
});

test("失败回传写入受控 outcome：登录失效为 blocked/auth_required", async () => {
  const { repository, service, account, session } = await setup();
  const target = await service.createWatchTarget({ douyinAccountId: "creator-auth", targetKind: "creator", primaryCategory: "智能家居", accessAccountId: account.id, collectionSessionId: session.id });
  await service.createManualRun(target.id);
  const context = { collectionSessionId: session.id, protocolVersion: 2, installationId: "install-a", deviceCredential: "credential-a" };
  const claimed = await service.claimNextRun(context);
  const saved = await service.failRun(claimed.id, { ...context, claimToken: claimed.claimToken, errorCode: "SESSION_AUTH_EXPIRED", errorMessage: "登录失效" });

  assert.equal(saved.status, "login_required");
  const row = repository.runs.get(claimed.id);
  assert.equal(row.outcome, "blocked");
  assert.equal(row.snapshot_state, "auth_required");
});

test("事件时间线记录创建/领取/完成/失败全过程", async () => {
  const { repository, service, account, session } = await setup();
  const target = await service.createWatchTarget({ douyinAccountId: "creator-events", targetKind: "creator", primaryCategory: "智能家居", accessAccountId: account.id, collectionSessionId: session.id });
  await service.createManualRun(target.id);
  const context = { collectionSessionId: session.id, protocolVersion: 2, installationId: "install-a", deviceCredential: "credential-a" };
  const claimed = await service.claimNextRun(context);
  await service.reportRunProgress(claimed.id, { ...context, claimToken: claimed.claimToken, progress: "dispatched", executorInfo: { pluginVersion: "0.2.0", protocolVersion: 2 } });
  await service.completeRun(claimed.id, { ...context, claimToken: claimed.claimToken, resultSnapshot: { snapshotState: "records" } });

  const types = repository.events.map((event) => event.eventType);
  assert.ok(types.includes("run_queued"), `missing run_queued in ${types}`);
  assert.ok(types.includes("run_claimed"), `missing run_claimed in ${types}`);
  assert.ok(types.includes("progress_dispatched"), `missing progress_dispatched in ${types}`);
  assert.ok(types.includes("run_succeeded"), `missing run_succeeded in ${types}`);
  const succeeded = repository.events.find((event) => event.eventType === "run_succeeded");
  assert.equal(succeeded.payload.snapshotState, "records");

  // 失败路径也写事件
  await service.createManualRun(target.id);
  const claimed2 = await service.claimNextRun(context);
  await service.failRun(claimed2.id, { ...context, claimToken: claimed2.claimToken, errorCode: "PARSE_FAILED", errorMessage: "页面结构变了" });
  const types2 = repository.events.map((event) => event.eventType);
  assert.ok(types2.includes("run_failed"), `missing run_failed in ${types2}`);
});

test("投影状态：成功/跳过/失败三种走向都持久化", async () => {
  const repository = memoryRepository();
  const importCalls = [];
  const projections = { failNext: false };
  const service = createCompetitorCollectionService({
    repository,
    browserSessionContainerService: browserContext(),
    now: () => new Date("2026-07-19T00:05:00.000Z"),
    competitorService: {
      async importPayload(payload) {
        importCalls.push(payload);
        if (projections.failNext) throw new Error("达人库写入被拒");
        return { profiles: [] };
      },
    },
  });
  const account = await service.createAccessAccount({ name: "抖店 A", categories: ["智能家居"] });
  const session = await service.registerSession({ accessAccountId: account.id, containerId: "isolated-a", label: "运营电脑 A", protocolVersion: 2, installationId: "install-a", deviceCredential: "credential-a", verification: { verifiedAt: "2026-07-19T00:00:00.000Z", identityFingerprint: "account-a" } });
  const target = await service.createWatchTarget({ douyinAccountId: "creator-proj", targetKind: "creator", primaryCategory: "智能家居", accessAccountId: account.id, collectionSessionId: session.id });
  const context = { collectionSessionId: session.id, protocolVersion: 2, installationId: "install-a", deviceCredential: "credential-a" };

  // 1) 投影成功
  await service.createManualRun(target.id);
  const run1 = await service.claimNextRun(context);
  await service.completeRun(run1.id, { ...context, claimToken: run1.claimToken, resultSnapshot: { snapshotState: "records", profile: { uid: "p-1" } } });
  assert.equal(repository.runs.get(run1.id).projection_status, "succeeded");
  assert.equal(importCalls.length, 1);

  // 2) no_data 跳过投影
  await service.createManualRun(target.id);
  const run2 = await service.claimNextRun(context);
  await service.completeRun(run2.id, { ...context, claimToken: run2.claimToken, resultSnapshot: { snapshotState: "no_data" } });
  assert.equal(repository.runs.get(run2.id).projection_status, "skipped_no_data");
  assert.equal(importCalls.length, 1);

  // 3) 投影失败：run 保持成功，projection_status=failed 并生成待处理事件
  projections.failNext = true;
  await service.createManualRun(target.id);
  const run3 = await service.claimNextRun(context);
  const saved3 = await service.completeRun(run3.id, { ...context, claimToken: run3.claimToken, resultSnapshot: { snapshotState: "records", profile: { uid: "p-3" } } });
  assert.equal(saved3.status, "succeeded");
  assert.equal(repository.runs.get(run3.id).projection_status, "failed");
  assert.match(repository.runs.get(run3.id).projection_error, /达人库写入被拒/);
  const failedEvent = repository.events.find((event) => event.eventType === "projection_failed");
  assert.ok(failedEvent, "missing projection_failed event");
  assert.equal(failedEvent.runId, run3.id);
});

test("会话状态机：非法转换被拒绝，合法转换放行", async () => {
  const { assertSessionTransition } = require("../src/domain/competitor-collection");
  assert.equal(assertSessionTransition("unbound", "ready"), "ready");
  assert.equal(assertSessionTransition("ready", "needs_login"), "needs_login");
  assert.equal(assertSessionTransition("needs_login", "ready"), "ready");
  assert.equal(assertSessionTransition("ready", "offline"), "offline");
  assert.throws(() => assertSessionTransition("unbound", "needs_login"), /不能从/);
  assert.throws(() => assertSessionTransition("offline", "needs_login"), /不能从/);
});

test("终端重放同一 claim 的最终回传时确认既有结果", async () => {
  const { repository, service, account, session } = await setup();
  const target = await service.createWatchTarget({ douyinAccountId: "creator-1", targetKind: "creator", primaryCategory: "智能家居", accessAccountId: account.id, collectionSessionId: session.id });
  await service.createManualRun(target.id);
  const context = { collectionSessionId: session.id, protocolVersion: 2, installationId: "install-a", deviceCredential: "credential-a" };
  const claimed = await service.claimNextRun(context);
  const first = await service.completeRun(claimed.id, { ...context, claimToken: claimed.claimToken, resultSnapshot: { snapshotState: "records" } });
  const replayed = await service.completeRun(claimed.id, { ...context, claimToken: claimed.claimToken, resultSnapshot: { snapshotState: "changed-but-ignored" } });

  assert.equal(first.status, "succeeded");
  assert.equal(replayed.status, "succeeded");
  assert.deepEqual(repository.runs.get(claimed.id).result_snapshot, { snapshotState: "records" });
  await assert.rejects(
    service.completeRun(claimed.id, { ...context, claimToken: "another-claim", resultSnapshot: {} }),
    (error) => error.code === "INVALID_RUN_TRANSITION"
  );
});

test("每日补账 12:00 后建单正常排队，不再按 12:15 硬线标 missed（目标架构 §7）", async () => {
  const calls = [];
  const repository = {
    async createScheduledCollectionRuns(input) { calls.push({ type: "create", ...input }); return [{ status: "queued" }]; },
    async markExpiredCollectionRuns() { calls.push({ type: "expire" }); return 0; },
  };
  const service = createCompetitorCollectionService({ repository, browserSessionContainerService: browserContext() });

  const before = await service.reconcileScheduledRuns({ current: new Date("2026-07-19T11:59:00+08:00") });
  assert.deepEqual(before, { scheduledFor: new Date("2026-07-19T12:00:00+08:00"), created: 0, queued: 0, missed: 0 });
  assert.equal(calls.length, 0);

  // 12:05 建单：正常入队，不传 markMissed
  const noon = await service.reconcileScheduledRuns({ current: new Date("2026-07-19T12:05:00+08:00") });
  assert.equal(calls[0].markMissed, undefined);
  assert.equal(noon.queued, 1);

  // 12:16 后补建：仍正常排队，由会话级 SLA 决定 missed，不再是建单即 missed
  const after = await service.reconcileScheduledRuns({ current: new Date("2026-07-19T12:16:00+08:00") });
  assert.equal(calls[2].markMissed, undefined);
  assert.equal(after.queued, 1);
  assert.equal(after.missed, 0);
});

test("执行进度回报：阶段校验与执行器信息写入", async () => {
  const { repository, service, account, session } = await setup();
  const target = await service.createWatchTarget({ douyinAccountId: "creator-1", targetKind: "creator", primaryCategory: "智能家居", accessAccountId: account.id, collectionSessionId: session.id });
  await service.createManualRun(target.id);
  const context = { collectionSessionId: session.id, protocolVersion: 2, installationId: "install-a", deviceCredential: "credential-a" };
  const claimed = await service.claimNextRun(context);
  await assert.rejects(
    service.reportRunProgress(claimed.id, { ...context, claimToken: "claim-a", progress: "bogus" }),
    (error) => error.status === 400
  );
  await assert.rejects(
    service.reportRunProgress(claimed.id, { ...context, claimToken: "stale", progress: "dispatched" }),
    (error) => error.code === "STALE_CLAIM_TOKEN"
  );
  const saved = await service.reportRunProgress(claimed.id, {
    ...context, claimToken: "claim-a", progress: "dispatched",
    executorInfo: { pluginVersion: "0.1.69", protocolVersion: 2 },
  });
  assert.equal(saved.progress, "dispatched");
  assert.equal(saved.executorInfo.pluginVersion, "0.1.69");
  assert.equal(repository.runs.get(claimed.id).executor_info.protocolVersion, 2);
});

test("needs_upgrade 失败会把会话标记出来", async () => {
  const { repository, service, account, session } = await setup();
  const target = await service.createWatchTarget({ douyinAccountId: "creator-1", targetKind: "creator", primaryCategory: "智能家居", accessAccountId: account.id, collectionSessionId: session.id });
  await service.createManualRun(target.id);
  const context = { collectionSessionId: session.id, protocolVersion: 2, installationId: "install-a", deviceCredential: "credential-a" };
  const claimed = await service.claimNextRun(context);
  await service.failRun(claimed.id, { ...context, claimToken: "claim-a", status: "failed", errorCode: "needs_upgrade", errorMessage: "采集插件协议版本不符" });
  const touch = repository.touchCalls.at(-1);
  assert.equal(touch.lastErrorCode, "NEEDS_UPGRADE");
  assert.equal(repository.sessions.get(session.id).last_error_code, "NEEDS_UPGRADE");
});

test("错误词表包含执行器不可用与升级标记", () => {
  const { normalizeRunFailure } = require("../src/domain/competitor-collection");
  const executorFail = normalizeRunFailure({ status: "retrying", errorCode: "EXECUTOR_UNAVAILABLE" });
  assert.equal(executorFail.status, "retrying");
  assert.equal(executorFail.retryable, true);
  const upgradeFail = normalizeRunFailure({ status: "failed", errorCode: "needs_upgrade" });
  assert.equal(upgradeFail.errorCode, "NEEDS_UPGRADE");
  assert.equal(upgradeFail.retryable, false);
  const permissionFail = normalizeRunFailure({ errorCode: "account_permission_denied" });
  assert.equal(permissionFail.status, "failed");
  const loginFail = normalizeRunFailure({ errorCode: "session_auth_expired" });
  assert.equal(loginFail.status, "login_required");
});

test("受控 outcome 词表：未知 code 归 adapter_unclassified_failure，完成态只收 records/no_data", () => {
  const { outcomeForFailure, normalizeRunCompletion } = require("../src/domain/competitor-collection");

  // 未知 code：显式归入 adapter_unclassified_failure，不静默回退
  const unknown = outcomeForFailure("SOME_NEW_PLATFORM_CODE", "failed");
  assert.equal(unknown.snapshotState, "adapter_unclassified_failure");
  assert.equal(unknown.outcome, "failed");

  // 可重试错误：outcome 为 retryable
  const retryable = outcomeForFailure("NETWORK_TIMEOUT", "retrying");
  assert.equal(retryable.outcome, "retryable");
  assert.equal(retryable.snapshotState, "network_timeout");

  // 登录失效：blocked/auth_required
  const auth = outcomeForFailure("SESSION_AUTH_EXPIRED", "login_required");
  assert.equal(auth.outcome, "blocked");
  assert.equal(auth.snapshotState, "auth_required");

  // 完成态：缺省 records，no_data 合法，其他状态拒绝
  assert.equal(normalizeRunCompletion({}).snapshotState, "records");
  assert.equal(normalizeRunCompletion({ snapshotState: "no_data" }).snapshotState, "no_data");
  assert.throws(() => normalizeRunCompletion({ snapshotState: "auth_required" }));
});
