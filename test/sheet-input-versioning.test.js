const test = require("node:test");
const assert = require("node:assert/strict");
const {
  issueSheetInputToken,
  verifySheetInputToken,
} = require("../src/services/sheet-input-token");
const {
  createSheetInputVersioningService,
  hashInputPayload,
  isRootIdempotencyConflict,
  normalizeSubmission,
} = require("../src/services/sheet-input-versioning");

const secret = "input-token-test-secret";
const evidence = [
  {
    objectKey: "evidence/live/1.png",
    contentSha256: "a".repeat(64),
  },
];

test("sheet input operation token binds sheet, revision, submission key and schema", () => {
  const token = issueSheetInputToken(
    {
      sheetId: 18,
      sheetType: "live",
      baseRevision: 7,
      submissionKey: "live-18-2026-08-14",
      inputSchemaVersion: "live-v1",
    },
    { secret, now: () => 1_000, ttlMs: 5_000 }
  );

  assert.deepEqual(verifySheetInputToken(token, { secret, now: () => 5_999 }), {
    v: 1,
    sheetId: 18,
    sheetType: "live",
    baseRevision: 7,
    submissionKey: "live-18-2026-08-14",
    inputSchemaVersion: "live-v1",
    expiresAt: "1970-01-01T00:00:06.000Z",
  });
  assert.throws(
    () => verifySheetInputToken(`${token}x`, { secret, now: () => 2_000 }),
    { code: "SHEET_INPUT_TOKEN_INVALID" }
  );
  assert.throws(
    () => verifySheetInputToken(token, { secret, now: () => 6_000 }),
    { code: "SHEET_INPUT_TOKEN_EXPIRED" }
  );
});

test("input payload hash includes source domain and evidence content digest", () => {
  const base = {
    sheetType: "live",
    sourceType: "plugin_auto",
    basePatch: { liveRevenue: { value: 100 } },
    rawPayload: { capture: "A" },
    evidence,
  };
  assert.notEqual(
    hashInputPayload(base),
    hashInputPayload({
      ...base,
      evidence: [{ ...evidence[0], contentSha256: "b".repeat(64) }],
    })
  );
  assert.notEqual(
    hashInputPayload(base),
    hashInputPayload({ ...base, sheetType: "qianchuan" })
  );
});

test("unsupported input fields become a retained review candidate instead of a calculation patch", () => {
  const submission = normalizeSubmission({
    sheetType: "live",
    sourceType: "plugin_auto",
    submissionKey: "live-18-2026-08-14",
    inputSchemaVersion: "live-v1",
    basePatch: {
      liveRevenue: { value: 100 },
      paymentRoi: { value: 2 },
      inventedMetric: { value: 3 },
    },
    rawPayload: { allMetrics: true },
    evidence,
    sourceMetadata: { pluginVersion: "0.3.0", capturedAt: "2026-08-14T12:00:00Z" },
    registry: {
      schemaVersion: "live-v1",
      inputMetricKeys: ["liveRevenue"],
    },
  });

  assert.deepEqual(submission.basePatch, { liveRevenue: { value: 100 } });
  assert.equal(submission.reasonCode, "SHEET_INPUT_SCHEMA_UNSUPPORTED");
  assert.deepEqual(submission.unsupportedKeys, ["paymentRoi", "inventedMetric"]);
  assert.deepEqual(submission.rawPayload, { allMetrics: true });
});

test("截图缺失时的人工核算允许无证据，但必须保留核算原因", () => {
  const submission = normalizeSubmission({
    sheetType: "live",
    sourceType: "manual_calculated",
    submissionKey: "manual-live-18-2026-08-14",
    inputSchemaVersion: "live-v1",
    basePatch: { liveRevenue: { value: 100 } },
    rawPayload: { inputMethod: "manual_calculated" },
    evidence: [],
    sourceMetadata: { calculationReason: "插件异常且无可用截图，按后台账单人工核算" },
    actorName: "运营",
    registry: {
      schemaVersion: "live-v1",
      inputMetricKeys: ["liveRevenue"],
    },
  });

  assert.deepEqual(submission.evidence, []);
  assert.equal(
    submission.sourceMetadata.calculationReason,
    "插件异常且无可用截图，按后台账单人工核算"
  );
  assert.equal(submission.sourceMetadata.operator.actorName, "运营");
  assert.throws(
    () =>
      normalizeSubmission({
        ...submission,
        sourceMetadata: {},
        registry: { schemaVersion: "live-v1", inputMetricKeys: ["liveRevenue"] },
      }),
    { code: "SHEET_INPUT_MANUAL_REASON_REQUIRED" }
  );
});

test("并发根输入命中唯一索引时回读原记录，其他写入错误不被吞掉", async () => {
  const original = { id: 71, submission_key: "same-submission" };
  const repository = {
    async findExactRoot() {
      return original;
    },
    async listRootBySubmissionKey() {
      return [];
    },
    async createInput() {
      const error = new Error("duplicate key");
      error.code = "23505";
      error.constraint = "sheet_input_versions_root_idempotency_idx";
      throw error;
    },
  };
  const service = createSheetInputVersioningService({
    repository,
    registries: {
      live: { schemaVersion: "live-v1", inputMetricKeys: ["liveRevenue"] },
      qianchuan: { schemaVersion: "qianchuan-v1", inputMetricKeys: [] },
    },
    tokenSecret: secret,
  });

  const result = await service.persistRootCandidate({
    sheetType: "live",
    sourceType: "plugin_auto",
    submissionKey: "same-submission",
    inputSchemaVersion: "live-v1",
    basePatch: { liveRevenue: { value: 100 } },
    rawPayload: { source: "test" },
    evidence,
    sourceMetadata: { pluginVersion: "0.3.0" },
  });

  assert.deepEqual(result, {
    input: original,
    idempotent: true,
    submissionConflict: false,
  });
  assert.equal(isRootIdempotencyConflict({ code: "23505" }), false);
});
