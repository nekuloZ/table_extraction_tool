const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const test = require("node:test");

const {
  createPluginAccountTargetService,
} = require("../src/services/plugin-account-target-service");

const CAPTURE_ID = "11111111-1111-4111-8111-111111111111";

const historicalManualSheet = {
  id: 71, revision: 3, account_id: 41, business_date: "2026-08-20",
  start_minute: 600, end_minute: 660, schedule_entry_id: 801, status: "pending",
};

test("人工目标按 ID 接受历史日期，覆盖时间匹配目标并在上传时保留身份和版本校验", async () => {
  const row = { ...historicalManualSheet };
  const { service } = createService({ scheduledTargetRow: row });
  const request = {
    captureId: CAPTURE_ID, captureContext: { installationId: "install-a", connectionId: 9 },
    capturedAt: "2026-09-01T10:15:00.000Z", capture: captureEnvelope(),
  };
  const automatic = await service.resolve(request);
  assert.equal(automatic.target.sheetId, 11);
  const manual = await service.manualSelect({
    ...request, sheetId: 71, reasonCode: "PLUGIN_OPERATOR_SELECTED_DATA_SHEET",
  });
  assert.equal(manual.target.sheetId, 71);
  assert.equal(manual.capture.manualOverride, true);
  const submission = {
    ...request, selectionToken: manual.target.selectionToken,
    sheet: { id: 71, revision: 3 }, input: captureEnvelope(),
  };
  // 自动匹配的旧 token 不得在人工改选后继续使用。
  await assert.rejects(service.validateSubmission({
    ...submission, sheet: { id: 11, revision: 3 }, selectionToken: automatic.target.selectionToken,
  }), { code: "PLUGIN_TARGET_STALE" });
  const validated = await service.validateSubmission(submission);
  assert.equal(validated.candidate.sheetId, 71);
  row.revision = 4;
  await assert.rejects(service.validateSubmission(submission), { code: "PLUGIN_TARGET_STALE" });
});

test("自动预定目标仍拒绝超出日期窗口的历史单", async () => {
  const { service } = createService({ scheduledTargetRow: { ...historicalManualSheet } });
  await assert.rejects(service.resolve({
    captureId: CAPTURE_ID, capturedAt: "2026-09-01T10:15:00.000Z", capture: captureEnvelope(),
    scheduledTarget: { sheetId: 71, revision: 3, scheduleEntryId: 801 },
  }), { code: "PLUGIN_TARGET_STALE" });
});

test("第二会话缺少或带着过期页面场次时不能解析今日自动目标", async () => {
  const base = { captureId: CAPTURE_ID,
    captureContext: { installationId: "install-a", connectionId: 9 },
    capturedAt: "2026-09-01T10:15:00.000Z" };
  const { service: missing } = createService({ secondaryBinding: true });
  await assert.rejects(missing.resolve({ ...base, capture: captureEnvelope() }),
    { code: "PAGE_SESSION_UNVERIFIED" });
  const { service: stale } = createService({ secondaryBinding: true });
  await assert.rejects(stale.resolve({ ...base, capture: captureEnvelope({
    sourceMetadata: { pageSession: { liveRoomId: "old-room", status: "ended",
      liveStartTime: "2026/08/31 18:00:00", liveEndTime: "2026/08/31 19:00:00" } },
  }) }), { code: "PAGE_SESSION_STALE" });
});

test("人工指定历史单仍拒绝其他账号、已删除及未开播目标", async () => {
  for (const row of [null, { ...historicalManualSheet, account_id: 99 },
    { ...historicalManualSheet, status: "not_started" }]) {
    const { service } = createService({ scheduledTargetRow: row });
    await service.resolve({
      captureId: CAPTURE_ID, capturedAt: "2026-09-01T10:15:00.000Z", capture: captureEnvelope(),
    });
    await assert.rejects(service.manualSelect({
      captureId: CAPTURE_ID, sheetId: 71, reasonCode: "operator_confirmed",
    }), { code: "PLUGIN_TARGET_STALE" });
  }
});

function payloadHash(input = {}) {
  return crypto.createHash("sha256").update(JSON.stringify({
    basePatch: input.basePatch || {},
    rawPayload: input.rawPayload || {},
    evidence: input.evidence || [],
  })).digest("hex");
}

function captureEnvelope(overrides = {}) {
  return {
    inputSchemaVersion: "live-v1",
    basePatch: { liveRevenue: 100 },
    rawPayload: { source: "compass" },
    evidence: [{ contentSha256: "a".repeat(64), inlinePayload: true }],
    sourceMetadata: { pluginVersion: "0.2.42" },
    ...overrides,
  };
}

function createService({
  enabled = true,
  candidates = null,
  nowValue = null,
  scheduledTargetRow = undefined,
  secondaryBinding = false,
} = {}) {
  const smoke = [];
  const now = nowValue || new Date("2026-09-01T10:20:00.000Z");
  const captures = new Map();
  const roots = new Map();
  const events = [];
  const contextCalls = [];
  let inputId = 500;
  const rows = candidates === null ? [{
    id: 11,
    revision: 3,
    room_id: 7,
    room_name: "吹风机直播间",
    account_id: 41,
    account_name: "小小号",
    business_date: "2026-09-01",
    start_minute: 18 * 60,
    end_minute: 20 * 60,
    segment_no: 1,
    schedule_entry_id: 70,
  }] : candidates;
  const scheduledRow = scheduledTargetRow === undefined ? rows[0] || null : scheduledTargetRow;
  const browserSessionContainerService = {
    async getAccountTargetRollout() {
      return { enabled, readiness: { ready: enabled } };
    },
    async getAccountTargetContext(input, options = {}) {
      contextCalls.push({ input, options });
      return {
        installation: { id: "install-a" },
        connection: { connectionId: 9, accountId: 41, primaryBinding: !secondaryBinding },
        device: { id: "workstation-a" },
        rollout: { enabled },
      };
    },
    async markAccountTargetSmoke(input) {
      smoke.push(input);
      return { connectionId: input.connectionId, accountTargetSmokeAt: now.toISOString() };
    },
  };
  const inputVersioningService = {
    normalizeSubmission(input) {
      return { ...input, payloadHash: payloadHash(input) };
    },
    async persistRootCandidate(input) {
      const normalized = this.normalizeSubmission(input);
      const root = {
        id: inputId++,
        ...normalized,
        payload_hash: normalized.payloadHash,
        parent_input_version_id: null,
      };
      roots.set(input.submissionKey, root);
      return { input: root, idempotent: false };
    },
    async issuePluginToken(input) {
      return `operation:${input.sheetId}:${input.revision}:${input.submissionKey}`;
    },
  };
  const captureContextRepository = {
    async createOrGet(input) {
      const key = `${input.connectionId}:${input.captureId}`;
      const existing = captures.get(key);
      if (existing) return { context: existing, created: false };
      const context = {
        id: captures.size + 1,
        capture_id: input.captureId,
        connection_id: input.connectionId,
        account_id: input.accountId,
        installation_id: input.installationId,
        device_id: input.deviceId,
        captured_at: input.capturedAt,
        payload_hash: input.payloadHash,
        state: "captured",
        root_input_version_id: null,
      };
      captures.set(key, context);
      return { context, created: true };
    },
    async findByConnectionCapture({ connectionId, captureId }) {
      return captures.get(`${connectionId}:${captureId}`) || null;
    },
    async attachRoot({ contextId, rootInputVersionId, payloadHash: hash }) {
      const context = [...captures.values()].find((item) => item.id === contextId);
      if (!context || context.payload_hash !== hash ||
        (context.root_input_version_id && context.root_input_version_id !== rootInputVersionId)) return null;
      context.root_input_version_id = rootInputVersionId;
      return context;
    },
    async transition(input) {
      const context = [...captures.values()].find((item) => item.id === input.contextId);
      if (!context || (input.fromStates && !input.fromStates.includes(context.state))) return null;
      events.push({ fromState: context.state, toState: input.toState, ...input });
      context.state = input.toState;
      Object.assign(context, {
        selected_sheet_id: input.selectedSheetId,
        selected_revision: input.selectedRevision,
        match_basis: input.matchBasis,
        submission_key: input.submissionKey,
        manual_override: input.manualOverride,
        operator_device_id: input.operatorDeviceId,
        reason_code: input.reasonCode,
        reason_note: input.reasonNote,
        selected_at: input.selectedAt,
      });
      return context;
    },
    async appendEvent(input) {
      events.push(input);
      return input;
    },
  };
  const service = createPluginAccountTargetService({
    liveDataSheetRepository: {
      async listPluginTargetCandidates() { return rows; },
      async getSheet(id) {
        return Number(scheduledRow?.id) === Number(id) ? scheduledRow : null;
      },
    },
    browserSessionContainerService,
    inputVersioningService,
    inputVersionRepository: {
      async listRootBySubmissionKey(input) {
        const root = roots.get(input.submissionKey);
        return root ? [root] : [];
      },
    },
    captureContextRepository,
    tokenSecret: "test-secret",
    now: () => now,
  });
  return { service, smoke, captures, roots, events, rows, contextCalls };
}

test("灰度关闭时保留旧插件兼容路径，不要求先重绑", async () => {
  const { service } = createService({ enabled: false });
  const result = await service.resolve({ capturedAt: "2026-09-01T10:15:00.000Z" });
  assert.equal(result.status, "legacy_fallback");
  assert.equal(result.rollout.enabled, false);
});

test("唯一候选会持久化 capture/root，并只在上传成功后允许 smoke", async () => {
  const { service, smoke, captures, roots } = createService();
  const request = {
    captureId: CAPTURE_ID,
    captureContext: { installationId: "install-a", connectionId: 9 },
    capturedAt: "2026-09-01T10:15:00.000Z",
    capture: captureEnvelope(),
  };
  const resolved = await service.resolve(request);
  const retried = await service.resolve(request);
  assert.equal(resolved.status, "auto_targeted");
  assert.equal(retried.target.submissionKey, resolved.target.submissionKey);
  assert.equal(captures.size, 1);
  assert.equal(roots.size, 1);
  assert.equal(resolved.capture.rootInputVersionId, 500);
  await assert.rejects(
    service.markSmoke({ captureContext: request.captureContext, selectionToken: resolved.target.selectionToken }),
    { code: "PLUGIN_CAPTURE_STALE" }
  );
  await service.recordSubmissionResult({
    captureContext: request.captureContext,
    captureId: CAPTURE_ID,
    result: { accepted: true, inputVersionId: 501 },
  });
  await service.markSmoke({ captureContext: request.captureContext, selectionToken: resolved.target.selectionToken });
  assert.deepEqual(smoke, [{ connectionId: 9, deviceId: "workstation-a" }]);
});

test("0 候选仍保留原始采集，人工请求只能读取服务端上下文", async () => {
  const { service, captures } = createService({ candidates: [] });
  const request = {
    captureId: "22222222-2222-4222-8222-222222222222",
    captureContext: { installationId: "install-a", connectionId: 9 },
    capturedAt: "2026-09-01T10:15:00.000Z",
    capture: captureEnvelope(),
  };
  const resolved = await service.resolve(request);
  assert.equal(resolved.status, "manual_required");
  assert.equal(resolved.capture.state, "manual_pending");
  assert.equal(captures.size, 1);
  const manual = await service.manualCandidates({
    captureId: request.captureId,
    captureContext: request.captureContext,
    accountId: 999,
    roomId: 999,
    capturedAt: "2020-01-01T00:00:00.000Z",
  });
  assert.equal(manual.candidates.length, 0);
  assert.equal(manual.capture.accountId, 41);
});

test("人工选择只接受重验后的候选，并记录原设备和原因", async () => {
  const { service } = createService({ candidates: [{
    id: 12,
    revision: 4,
    room_id: 8,
    room_name: "水泵直播间",
    account_id: 41,
    account_name: "小小号",
    business_date: "2026-09-01",
    start_minute: 18 * 60,
    end_minute: 20 * 60,
    segment_no: 1,
  }] });
  const request = {
    captureId: "33333333-3333-4333-8333-333333333333",
    captureContext: { installationId: "install-a", connectionId: 9 },
    capturedAt: "2026-09-01T10:15:00.000Z",
    capture: captureEnvelope(),
  };
  const initial = await service.resolve(request);
  assert.equal(initial.status, "auto_targeted");
  const selected = await service.manualSelect({
    captureId: request.captureId,
    captureContext: request.captureContext,
    sheetId: 12,
    reasonCode: "operator_confirmed",
    reasonNote: "运营核对后确认",
  });
  assert.equal(selected.capture.manualOverride, true);
  assert.equal(selected.capture.reasonCode, "operator_confirmed");
  await assert.rejects(
    service.manualSelect({
      captureId: request.captureId,
      captureContext: request.captureContext,
      sheetId: 99,
      reasonCode: "operator_confirmed",
    }),
    { code: "PLUGIN_TARGET_STALE" }
  );
});

test("计划结束后的自动任务仍只可提交其已确定的数据单", async () => {
  const { service } = createService({ nowValue: new Date("2026-09-01T12:05:00.000Z") });
  const request = {
    captureId: "44444444-4444-4444-8444-444444444444",
    captureContext: { installationId: "install-a", connectionId: 9 },
    capturedAt: "2026-09-01T12:01:00.000Z",
    capture: captureEnvelope(),
    scheduledTarget: { sheetId: 11, revision: 3, scheduleEntryId: 70 },
  };

  const resolved = await service.resolve(request);
  assert.equal(resolved.status, "auto_targeted");
  assert.equal(resolved.target.sheetId, 11);
  assert.equal(resolved.target.matchBasis, "schedule_projection");
  const validated = await service.validateSubmission({
    captureContext: request.captureContext,
    captureId: request.captureId,
    capturedAt: request.capturedAt,
    selectionToken: resolved.target.selectionToken,
    sheet: { id: 11, revision: 3 },
    input: captureEnvelope(),
  });
  assert.equal(validated.candidate.sheetId, 11);
});


test("计划结束后已完成的预定数据单仍按精确身份校验，不降级到人工候选", async () => {
  const completedSheet = {
    id: 11,
    revision: 3,
    room_id: 7,
    room_name: "吹风机直播间",
    account_id: 41,
    account_name: "小小号",
    business_date: "2026-09-01",
    start_minute: 18 * 60,
    end_minute: 20 * 60,
    segment_no: 1,
    schedule_entry_id: 70,
    status: "completed",
  };
  const { service } = createService({
    candidates: [],
    scheduledTargetRow: completedSheet,
    nowValue: new Date("2026-09-01T12:05:00.000Z"),
  });

  const resolved = await service.resolve({
    captureId: "77777777-7777-4777-8777-777777777777",
    captureContext: { installationId: "install-a", connectionId: 9 },
    capturedAt: "2026-09-01T12:01:00.000Z",
    capture: captureEnvelope(),
    scheduledTarget: { sheetId: 11, revision: 3, scheduleEntryId: 70 },
  });

  assert.equal(resolved.status, "auto_targeted");
  assert.equal(resolved.target.sheetId, 11);
  assert.equal(resolved.target.revision, 3);
  const validated = await service.validateSubmission({
    captureContext: { installationId: "install-a", connectionId: 9 },
    captureId: "77777777-7777-4777-8777-777777777777",
    capturedAt: "2026-09-01T12:01:00.000Z",
    selectionToken: resolved.target.selectionToken,
    sheet: { id: 11, revision: 3 },
    input: captureEnvelope(),
  });
  assert.equal(validated.candidate.sheetId, 11);
});
test("结束后人工兜底按账号和当前或上一业务日列出候选，并在操作前续租", async () => {
  const { service, contextCalls } = createService({ nowValue: new Date("2026-09-01T12:05:00.000Z") });
  const request = {
    captureId: "55555555-5555-4555-8555-555555555555",
    captureContext: { installationId: "install-a", connectionId: 9 },
    capturedAt: "2026-09-01T12:01:00.000Z",
    capture: captureEnvelope(),
  };

  const initial = await service.resolve(request);
  assert.equal(initial.status, "manual_required");
  const manual = await service.manualCandidates({
    captureId: request.captureId,
    captureContext: request.captureContext,
  });
  assert.deepEqual(manual.candidates.map((candidate) => candidate.sheetId), [11]);
  const selected = await service.manualSelect({
    captureId: request.captureId,
    captureContext: request.captureContext,
    sheetId: 11,
    reasonCode: "operator_confirmed",
  });
  assert.equal(selected.target.sheetId, 11);
  assert.deepEqual(
    contextCalls.map((call) => call.options.renewLease),
    [false, true, true]
  );
});

test("结束后自动任务拒绝已更新或不属于其排班的数据单", async () => {
  const { service } = createService({ nowValue: new Date("2026-09-01T12:05:00.000Z") });
  await assert.rejects(service.resolve({
    captureId: "66666666-6666-4666-8666-666666666666",
    captureContext: { installationId: "install-a", connectionId: 9 },
    capturedAt: "2026-09-01T12:01:00.000Z",
    capture: captureEnvelope(),
    scheduledTarget: { sheetId: 11, revision: 3, scheduleEntryId: 71 },
  }), { code: "PLUGIN_TARGET_STALE" });
});
