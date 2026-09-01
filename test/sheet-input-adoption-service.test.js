const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createSheetInputAdoptionService,
} = require("../src/services/sheet-input-adoption-service");

test("插件来源校验失败时保留候选，但不自动采用", async () => {
  const persisted = [];
  const sheet = { id: 18, revision: 7, status: "pending" };
  const service = createSheetInputAdoptionService({
    pool: { connect() {} },
    sheetType: "live",
    repository: {},
    inputService: {
      verifyPluginToken() {
        return {
          sheetId: 18,
          sheetType: "live",
          baseRevision: 7,
          submissionKey: "live-18",
          inputSchemaVersion: "live-v1",
        };
      },
      async persistRootCandidate(input) {
        persisted.push(input);
        return {
          input: {
            id: 91,
            sheet_type: input.sheetType,
            source_type: input.sourceType,
            submission_key: input.submissionKey,
          },
          idempotent: false,
          submissionConflict: false,
        };
      },
    },
    inputRepository: {},
    versionRepository: {},
    getSheet: async () => sheet,
    canWriteSheet: () => true,
    validatePluginSubmission: async () => {
      const error = new Error("浏览器会话不属于当前连接");
      error.code = "BROWSER_SESSION_CONNECTION_MISMATCH";
      throw error;
    },
    runLifecycle: async () => {
      throw new Error("来源未校验时不应进入采用事务");
    },
    calculate: async () => ({ metrics: {} }),
    calculationVersion: "test-v1",
  });

  const result = await service.submitPlugin({
    operationToken: "signed-token",
    submissionKey: "live-18",
    inputSchemaVersion: "live-v1",
    basePatch: { liveRevenue: { value: 100 } },
    sourceMetadata: {
      executionContext: {
        captureContext: { containerId: "wrong-container" },
      },
    },
  });

  assert.equal(result.accepted, false);
  assert.equal(result.pending, true);
  assert.equal(result.code, "SHEET_INPUT_SOURCE_UNVERIFIED");
  assert.equal(result.details.sourceCode, "BROWSER_SESSION_CONNECTION_MISMATCH");
  assert.equal(persisted.length, 1);
  assert.equal(persisted[0].sheetId, 18);
  assert.equal(persisted[0].sourceType, "plugin_auto");
  assert.equal(persisted[0].reviewReasonCode, "SHEET_INPUT_SOURCE_UNVERIFIED");
});

test("plugin_auto 自动采用把输入创建时间传给实际输入保护", async () => {
  const sheet = {
    id: 18,
    revision: 7,
    status: "pending",
    business_date: "2026-08-31",
    room_id: 2,
    account_name: "小号",
    start_minute: 600,
    end_minute: 720,
  };
  const candidate = {
    id: 413,
    sheet_type: "live",
    live_data_sheet_id: 18,
    source_type: "plugin_auto",
    created_at: "2026-08-31T04:05:16.000Z",
    base_patch: { liveRevenue: { value: 100 } },
  };
  const appended = [];
  const repository = {
    async getSheet() {
      return sheet;
    },
    async listActualTopologyCandidates() {
      return [sheet];
    },
  };
  const service = createSheetInputAdoptionService({
    pool: { connect() {} },
    sheetType: "live",
    repository,
    inputService: {
      verifyPluginToken() {
        return {
          sheetId: 18,
          sheetType: "live",
          baseRevision: 7,
          submissionKey: "live-18",
          inputSchemaVersion: "live-v1",
        };
      },
      normalizeSubmission(input) {
        return { ...input, inputSchemaVersion: "live-v1", schemaSupported: true };
      },
      async persistRootCandidate() {
        return { input: candidate, idempotent: false, submissionConflict: false };
      },
    },
    inputRepository: {
      withClient: () => ({
        async getAdoptedMetricVersionId() {
          return null;
        },
      }),
    },
    versionRepository: {
      async findCurrentVersion() {
        return null;
      },
      async appendCurrentVersion(input) {
        appended.push(input);
        return { version: { id: 201 }, sheet: { ...sheet, has_actual_input: true } };
      },
    },
    getSheet: async () => sheet,
    canWriteSheet: () => true,
    validatePluginSubmission: async () => {},
    runLifecycle: async (_sheetId, _options, operation) => operation({
      client: {},
      repository,
      sheet,
      lockedSheets: [sheet],
    }),
    calculate: async ({ baseMetrics }) => ({ metrics: baseMetrics, warnings: [] }),
    calculationVersion: "test-v1",
  });

  const result = await service.submitPlugin({
    operationToken: "signed-token",
    submissionKey: "live-18",
    inputSchemaVersion: "live-v1",
    basePatch: candidate.base_patch,
    sourceMetadata: { executionContext: { captureContext: { containerId: "container-1" } } },
  });

  assert.equal(result.code, "SHEET_INPUT_ADOPTED");
  assert.equal(appended.length, 1);
  assert.equal(appended[0].markActualInput, true);
  assert.equal(appended[0].actualInputAt, candidate.created_at);
});

test("已持久化的插件采集根输入只派生数据单子输入，不重复写入根记录", async () => {
  const sheet = {
    id: 18,
    revision: 7,
    status: "pending",
    occurrence_state: "waiting",
    business_date: "2026-09-01",
    room_id: 2,
    room_name: "直播间 A",
    account_name: "小号",
    start_minute: 600,
    end_minute: 720,
  };
  const root = {
    id: 701,
    sheet_type: "live",
    live_data_sheet_id: null,
    parent_input_version_id: null,
    source_type: "plugin_auto",
    submission_key: "plugin:live:capture:capture-1",
    payload_hash: "payload-hash",
    created_at: "2026-09-01T02:05:00.000Z",
  };
  const assigned = {
    ...root,
    id: 702,
    live_data_sheet_id: 18,
    parent_input_version_id: 701,
  };
  const calls = [];
  const service = createSheetInputAdoptionService({
    pool: { connect() {} },
    sheetType: "live",
    repository: {
      async getSheet() {
        return sheet;
      },
      async listActualTopologyCandidates() {
        return [sheet];
      },
    },
    inputService: {
      verifyPluginToken() {
        return {
          sheetId: 18,
          sheetType: "live",
          baseRevision: 7,
          submissionKey: "plugin:live:capture:capture-1:sheet:18",
          inputSchemaVersion: "live-v1",
        };
      },
      normalizeSubmission(input) {
        return { ...input, inputSchemaVersion: "live-v1", schemaSupported: true, payloadHash: "payload-hash" };
      },
      async persistRootCandidate() {
        throw new Error("持久化 capture 根输入不应再次调用 persistRootCandidate");
      },
      async assignUnresolvedInput(input) {
        calls.push(["assign", input]);
        return { input: assigned, idempotent: false };
      },
    },
    inputRepository: {
      withClient: () => ({
        async getInputForUpdate(id) {
          assert.equal(id, 701);
          return root;
        },
        async getAdoptedMetricVersionId() {
          return null;
        },
      }),
    },
    versionRepository: {
      async findCurrentVersion() {
        return null;
      },
      async appendCurrentVersion(input) {
        calls.push(["append", input.inputVersionId, input.markActualInput]);
        return { version: { id: 301 }, sheet: { ...sheet, has_actual_input: true } };
      },
    },
    getSheet: async () => sheet,
    canWriteSheet: () => true,
    validatePluginSubmission: async () => {},
    runLifecycle: async (_sheetId, _options, operation) => operation({
      client: {},
      repository: {
        async getSheet() {
          return sheet;
        },
        async listActualTopologyCandidates() {
          return [sheet];
        },
      },
      sheet,
      lockedSheets: [sheet],
    }),
    calculate: async ({ baseMetrics }) => ({ metrics: baseMetrics, warnings: [] }),
    calculationVersion: "test-v1",
  });

  const result = await service.submitPlugin({
    operationToken: "signed-token",
    submissionKey: "plugin:live:capture:capture-1:sheet:18",
    inputSchemaVersion: "live-v1",
    basePatch: { liveRevenue: { value: 100 } },
    prePersistedRootInputId: 701,
    sourceMetadata: { executionContext: { captureContext: { connectionId: 9 } } },
  });

  assert.equal(result.code, "SHEET_INPUT_ADOPTED");
  assert.equal(result.inputVersionId, 702);
  assert.deepEqual(calls[0], ["assign", {
    inputVersionId: 701,
    sheetType: "live",
    sheetId: 18,
    repository: calls[0][1].repository,
  }]);
  assert.deepEqual(calls[1], ["append", 702, true]);
});

test("OCR 补录在生命周期事务内校验 expectedRevision 后仅创建候选", async () => {
  const calls = [];
  const sheet = { id: 18, revision: 7, status: "pending" };
  const service = createSheetInputAdoptionService({
    pool: { connect() {} },
    sheetType: "live",
    repository: {},
    inputService: {
      async persistRootCandidate(input) {
        calls.push(input);
        return {
          input: {
            id: 92,
            sheet_type: input.sheetType,
            source_type: input.sourceType,
            submission_key: input.submissionKey,
          },
          idempotent: false,
          submissionConflict: false,
        };
      },
    },
    inputRepository: { withClient: () => ({}) },
    versionRepository: {},
    getSheet: async () => sheet,
    canWriteSheet: () => true,
    runLifecycle: async (sheetId, options, operation) => {
      assert.equal(sheetId, 18);
      assert.deepEqual(options, { expectedRevision: 7 });
      return operation({ client: {}, sheet });
    },
    calculate: async () => ({ metrics: {} }),
    calculationVersion: "test-v1",
  });

  const result = await service.createOcrCandidate({
    sheetId: 18,
    expectedRevision: 7,
    input: {
      submissionKey: "ocr-18",
      inputSchemaVersion: "live-v1",
      basePatch: { liveRevenue: { value: 100 } },
      evidence: [{ contentSha256: "a".repeat(64) }],
    },
  });

  assert.equal(result.accepted, false);
  assert.equal(result.pending, true);
  assert.equal(result.code, "SHEET_INPUT_MANUAL_REVIEW_REQUIRED");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].sourceType, "ocr_manual");
  assert.equal(calls[0].sheetId, 18);
});

test("截图缺失时人工核算只创建带原因候选，不直接采用", async () => {
  const calls = [];
  const sheet = { id: 18, revision: 7, status: "pending" };
  const service = createSheetInputAdoptionService({
    pool: { connect() {} },
    sheetType: "live",
    repository: {},
    inputService: {
      async persistRootCandidate(input) {
        calls.push(input);
        return {
          input: { id: 93, sheet_type: input.sheetType, source_type: input.sourceType },
          idempotent: false,
          submissionConflict: false,
        };
      },
    },
    inputRepository: { withClient: () => ({}) },
    versionRepository: {},
    getSheet: async () => sheet,
    canWriteSheet: () => true,
    runLifecycle: async (sheetId, options, operation) => {
      assert.equal(sheetId, 18);
      assert.deepEqual(options, { expectedRevision: 7 });
      return operation({ client: {}, sheet });
    },
    calculate: async () => ({ metrics: {} }),
    calculationVersion: "test-v1",
  });

  const result = await service.createManualCandidate({
    sheetId: 18,
    expectedRevision: 7,
    input: {
      submissionKey: "manual-18",
      inputSchemaVersion: "live-v1",
      basePatch: { liveRevenue: { value: 100 } },
      evidence: [],
      sourceMetadata: { calculationReason: "插件异常且无可用截图，按后台账单人工核算" },
    },
  });

  assert.equal(result.accepted, false);
  assert.equal(result.pending, true);
  assert.equal(result.code, "SHEET_INPUT_MANUAL_REVIEW_REQUIRED");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].sourceType, "manual_calculated");
  assert.deepEqual(calls[0].evidence, []);
  await assert.rejects(
    () => service.createManualCandidate({ sheetId: 18, expectedRevision: 7, input: { basePatch: {} } }),
    { code: "SHEET_INPUT_MANUAL_METRICS_REQUIRED" }
  );
  await assert.rejects(
    () => service.createManualCandidate({
      sheetId: 18,
      expectedRevision: 7,
      input: { basePatch: { liveRevenue: { value: 100 } } },
    }),
    { code: "SHEET_INPUT_MANUAL_REASON_REQUIRED" }
  );
});

test("OCR 与人工候选创建都返回同一事务内递增后的数据单 revision", async () => {
  const sheet = { id: 18, revision: 7, status: "waiting_predecessor" };
  let inputId = 100;
  let revision = 7;
  const service = createSheetInputAdoptionService({
    pool: { connect() {} },
    sheetType: "live",
    repository: {},
    inputService: {
      async persistRootCandidate(input) {
        inputId += 1;
        return {
          input: { id: inputId, sheet_type: input.sheetType, source_type: input.sourceType },
          idempotent: false,
          submissionConflict: false,
        };
      },
    },
    inputRepository: { withClient: () => ({}) },
    versionRepository: {},
    getSheet: async () => sheet,
    canWriteSheet: () => true,
    runLifecycle: async (_sheetId, _options, operation) => operation({
      client: {},
      sheet: { ...sheet, revision },
      repository: {
        async touchReviewRevision(id) {
          assert.equal(id, 18);
          revision += 1;
          return { ...sheet, revision };
        },
      },
    }),
    calculate: async () => ({ metrics: {} }),
    calculationVersion: "test-v1",
  });

  const ocr = await service.createOcrCandidate({
    sheetId: 18,
    expectedRevision: 7,
    input: { basePatch: { liveRevenue: { value: 100 } } },
  });
  const manual = await service.createManualCandidate({
    sheetId: 18,
    expectedRevision: 8,
    input: {
      basePatch: { liveRevenue: { value: 101 } },
      sourceMetadata: { calculationReason: "截图缺失，按后台账单人工核算" },
    },
  });

  assert.deepEqual(ocr.sheet, { id: 18, revision: 8 });
  assert.deepEqual(manual.sheet, { id: 18, revision: 9 });
});

test("候选证据不可读时采用在写入指标版本前被阻断", async () => {
  const calls = [];
  const candidate = {
    id: 94,
    sheet_type: "live",
    live_data_sheet_id: 18,
    source_type: "ocr_manual",
    evidence: [{ object_key: "missing.png" }],
  };
  const service = createSheetInputAdoptionService({
    pool: { connect() {} },
    sheetType: "live",
    repository: {},
    inputService: {},
    inputRepository: {
      withClient: () => ({
        async getInputForUpdate() {
          return candidate;
        },
        async getAdoptedMetricVersionId() {
          calls.push("adoption-check");
          return null;
        },
      }),
    },
    versionRepository: {},
    getSheet: async () => ({ id: 18, revision: 7, status: "needs_review" }),
    canWriteSheet: () => true,
    verifyEvidence: async () => {
      calls.push("evidence-check");
      const error = new Error("evidence unavailable");
      error.code = "EVIDENCE_UNAVAILABLE";
      throw error;
    },
    runLifecycle: async (sheetId, options, operation) => {
      assert.equal(sheetId, 18);
      assert.deepEqual(options, { expectedRevision: 7 });
      return operation({
        client: {},
        sheet: { id: 18, revision: 7, status: "needs_review" },
        lockedSheets: [{ id: 18, revision: 7, status: "needs_review" }],
      });
    },
    calculate: async () => ({ metrics: {} }),
    calculationVersion: "test-v1",
  });

  await assert.rejects(
    () => service.adoptCandidate({ sheetId: 18, inputVersionId: 94, expectedRevision: 7 }),
    { code: "EVIDENCE_UNAVAILABLE" }
  );
  assert.deepEqual(calls, ["evidence-check"]);
});

test("plugin_auto 采用在根数据单原子写入实际输入保护", async () => {
  const sheet = {
    id: 18,
    revision: 7,
    status: "needs_review",
    occurrence_state: "waiting",
    has_actual_input: true,
    business_date: "2026-08-18",
    room_id: 2,
    account_name: "小号",
    start_minute: 600,
    end_minute: 720,
  };
  const candidate = {
    id: 95,
    sheet_type: "live",
    live_data_sheet_id: 18,
    source_type: "plugin_auto",
    created_at: "2026-08-31T04:05:16.000Z",
    base_patch: { liveRevenue: { value: 100 } },
  };
  const calls = [];
  const appended = [];
  const service = createSheetInputAdoptionService({
    pool: { connect() {} },
    sheetType: "live",
    repository: {
      async getSheet(id) {
        calls.push(`sheet:${id}`);
        return sheet;
      },
      async listActualTopologyCandidates(date) {
        calls.push(`topology:${date}`);
        return [sheet];
      },
    },
    inputService: {},
    inputRepository: {
      withClient: () => ({
        async getInputForUpdate() {
          return candidate;
        },
        async getAdoptedMetricVersionId() {
          return null;
        },
      }),
    },
    versionRepository: {
      async findCurrentVersion() {
        return null;
      },
      async appendCurrentVersion(input) {
        appended.push(input);
        calls.push(`append:${input.origin}`);
        return { version: { id: 201 }, sheet };
      },
    },
    getSheet: async () => sheet,
    canWriteSheet: () => true,
    runLifecycle: async (sheetId, options, operation) => {
      assert.equal(sheetId, 18);
      assert.deepEqual(options, { expectedRevision: 7 });
      return operation({ client: {}, sheet, lockedSheets: [sheet] });
    },
    calculate: async () => ({ metrics: { liveRevenue: { value: 100 } }, warnings: [] }),
    calculationVersion: "test-v1",
  });

  const result = await service.adoptCandidate({
    sheetId: 18,
    inputVersionId: 95,
    expectedRevision: 7,
  });

  assert.equal(result.code, "SHEET_INPUT_ADOPTED");
  assert.deepEqual(result.affectedSheetIds, [18]);
  assert.deepEqual(calls, ["sheet:18", "topology:2026-08-18", "append:input_adoption"]);
  assert.equal(appended[0].markActualInput, true);
  assert.equal(appended[0].actualInputAt, candidate.created_at);
});
