const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { Pool } = require("pg");

const { migrate } = require("../src/db/migrate");
const {
  createLiveDataSheetRepository,
} = require("../src/db/repositories/live-data-sheet-repository");
const {
  createSheetInputVersionRepository,
} = require("../src/db/repositories/sheet-input-version-repository");
const {
  createSheetMetricVersionRepository,
} = require("../src/db/repositories/sheet-metric-version-repository");
const {
  createLiveDataSheetService,
} = require("../src/services/live-data-sheet-service");
const {
  createSheetInputVersioningService,
} = require("../src/services/sheet-input-versioning");
const { LIVE_METRIC_REGISTRY } = require("../src/domain/live-metric-registry");
const {
  QIANCHUAN_METRIC_REGISTRY,
} = require("../src/domain/qianchuan-metric-registry");
const { assertGateConnectionString } = require("./postgres-gate-harness");
const { seedLegacyFixture } = require("./verify-wave-1.5-room-identity");

// 数据来自已核对的历史成功快照；名称、账号、日期和来源 ID 均已脱敏。
// 不会读取或回放生产截图 / OCR 原文，也不会使用旧 final_metrics 回填输入。
const REPLAY_DATE = "2031-02-11";
const SAMPLE_DEFINITIONS = [
  {
    key: "normal-transaction",
    startMinute: 720,
    endMinute: 840,
    basePatch: {
      liveRevenue: { value: 2940 },
      qianchuanSpend: { value: 956.75 },
      dealPeople: { value: 42 },
      dealItems: { value: 43 },
      cumulativeViewers: { value: 892 },
      exposureCount: { value: 22600 },
      refundAmount: { value: 264 },
    },
    expected: {
      liveRevenue: 2940,
      netRevenue: 2676,
      paymentRoi: 3.0729,
      returnRate: 8.9796,
      hourlyGmv: 1470,
    },
  },
  {
    key: "spend-without-transaction",
    startMinute: 1260,
    endMinute: 1282,
    basePatch: {
      liveRevenue: { value: 0 },
      qianchuanSpend: { value: 0.89 },
      dealPeople: { value: 0 },
      dealItems: { value: 0 },
      cumulativeViewers: { value: 21 },
      exposureCount: { value: 70 },
      refundAmount: { value: 0 },
    },
    expected: {
      liveRevenue: 0,
      netRevenue: 0,
      paymentRoi: 0,
      netRevenueRoi: 0,
      returnRate: null,
      costPerThousandExposure: 12.7143,
    },
  },
  {
    key: "continuation-head",
    startMinute: 840,
    endMinute: 990,
    basePatch: {
      liveRevenue: { value: 1611 },
      qianchuanSpend: { value: 503.17 },
      dealPeople: { value: 20 },
      dealItems: { value: 20 },
      cumulativeViewers: { value: 451 },
      exposureCount: { value: 13100 },
      refundAmount: { value: 169.8 },
    },
    expected: {
      liveRevenue: 1611,
      netRevenue: 1441.2,
      paymentRoi: 3.2017,
    },
  },
  {
    key: "continuation-tail",
    startMinute: 990,
    endMinute: 1140,
    predecessorKey: "continuation-head",
    basePatch: {
      liveRevenue: { value: 1822 },
      qianchuanSpend: { value: 569.51 },
      dealPeople: { value: 23 },
      dealItems: { value: 23 },
      cumulativeViewers: { value: 552 },
      exposureCount: { value: 15500 },
      refundAmount: { value: 169.8 },
    },
    expected: {
      liveRevenue: 211,
      qianchuanSpend: 66.34,
      dealItems: 3,
      cumulativeViewers: 101,
      exposureCount: 2400,
      refundAmount: 0,
      netRevenue: 211,
      paymentRoi: 3.1806,
    },
  },
];

function gateConnectionString() {
  return assertGateConnectionString(process.env.POSTGRES_GATE_URL);
}

function evidenceFor(sampleKey) {
  const objectKey = `wave-2-e1/${sampleKey}.png`;
  const payload = Buffer.from(`wave-2-e1:${objectKey}`, "utf8");
  return {
    objectKey,
    contentSha256: crypto.createHash("sha256").update(payload).digest("hex"),
  };
}

function metricValue(metrics, key) {
  return metrics?.[key]?.value ?? null;
}

async function seedReplaySheets(pool) {
  const ids = new Map();
  for (const [index, sample] of SAMPLE_DEFINITIONS.entries()) {
    const inserted = await pool.query(
      `
        INSERT INTO live_data_sheets (
          schedule_entry_id, segment_no, business_date, room_id,
          room_name, room_name_snapshot, host_name, account_name,
          operator_name, start_minute, end_minute, status
        )
        VALUES ($1, $2, $3, 1, '脱敏直播间', '脱敏直播间', '脱敏主播', '脱敏账号',
                '脱敏中控', $4, $5, 'pending')
        RETURNING id
      `,
      [1, index + 1, REPLAY_DATE, sample.startMinute, sample.endMinute]
    );
    ids.set(sample.key, Number(inserted.rows[0].id));
  }
  const tailId = ids.get("continuation-tail");
  const headId = ids.get("continuation-head");
  await pool.query(
    "UPDATE live_data_sheets SET predecessor_sheet_id = $1 WHERE id = $2",
    [headId, tailId]
  );
  return ids;
}

function createReplayService(pool) {
  const repository = createLiveDataSheetRepository(pool);
  const inputVersionRepository = createSheetInputVersionRepository(pool);
  const versionRepository = createSheetMetricVersionRepository(pool);
  const inputVersioningService = createSheetInputVersioningService({
    repository: inputVersionRepository,
    registries: {
      live: LIVE_METRIC_REGISTRY,
      qianchuan: QIANCHUAN_METRIC_REGISTRY,
    },
    tokenSecret: "wave-2-e1-historical-replay",
  });
  const storage = {
    async downloadBuffer(objectKey) {
      return Buffer.from(`wave-2-e1:${objectKey}`, "utf8");
    },
  };
  const browserSessionContainerService = {
    async assertCompassSubmission({ captureContext, sheet }) {
      assert.equal(captureContext.sheetId, Number(sheet.id));
      assert.equal(captureContext.roomId, Number(sheet.room_id));
      assert.equal(captureContext.accountAlias, "masked-account");
    },
  };
  return {
    repository,
    inputVersioningService,
    service: createLiveDataSheetService({
      pool,
      repository,
      browserSessionContainerService,
      versionRepository,
      inputVersionRepository,
      inputVersioningService,
      storage,
    }),
  };
}

async function submitHistoricalReplay({ service, inputVersioningService, repository, sample, sheetId }) {
  const sheet = await repository.getSheet(sheetId);
  const submissionKey = `w2-e1:${sample.key}`;
  const operationToken = inputVersioningService.issuePluginToken({
    sheetType: "live",
    sheetId,
    revision: Number(sheet.revision),
    submissionKey,
    inputSchemaVersion: LIVE_METRIC_REGISTRY.schemaVersion,
  });
  const captureContext = {
    sheetId,
    roomId: Number(sheet.room_id),
    accountAlias: "masked-account",
    source: "historical-replay",
  };
  const evidence = evidenceFor(sample.key);
  const response = await service.submitPluginInput({
    operationToken,
    submissionKey,
    inputSchemaVersion: LIVE_METRIC_REGISTRY.schemaVersion,
    basePatch: sample.basePatch,
    rawPayload: {
      source: "masked_historical_snapshot",
      capture: { captureContext },
    },
    evidence: [evidence],
    sourceMetadata: {
      pluginVersion: "w2-e1-historical-replay",
      executionContext: { captureContext },
    },
  });
  assert.equal(
    response.accepted,
    true,
    `${sample.key} should be accepted; code=${response.code}; details=${JSON.stringify(response.details || {})}`
  );
  assert.equal(response.pending, false, `${sample.key} should not remain pending`);
  assert.equal(response.status, 201, `${sample.key} should create one input version`);
  assert.equal(response.code, "SHEET_INPUT_ADOPTED");
  return service.getReview(sheetId);
}

function assertPresentation(sample, review) {
  assert.equal(review.sheet.status, "needs_review");
  assert.equal(review.currentVersion.status, "needs_review");
  assert.equal(review.currentVersion.sourceInputVersionId > 0, true);
  assert.equal(review.inputVersions.length, 1);
  assert.equal(review.inputVersions[0].sourceType, "plugin_auto");
  assert.equal(review.inputVersions[0].status, "adopted");
  assert.equal(review.inputVersions[0].evidence.length, 1);
  assert.deepEqual(review.sheet.finalMetrics, {});
  for (const [key, expected] of Object.entries(sample.expected)) {
    assert.equal(
      metricValue(review.sheet.calculatedMetrics, key),
      expected,
      `${sample.key}.${key} should match the historical replay baseline`
    );
  }
}

async function main() {
  const pool = new Pool({ connectionString: gateConnectionString(), max: 3 });
  try {
    await seedLegacyFixture(pool);
    await migrate(pool);
    const sheetIds = await seedReplaySheets(pool);
    const { service, inputVersioningService, repository } = createReplayService(pool);
    const reviews = new Map();
    const continuationHead = SAMPLE_DEFINITIONS.find(
      (sample) => sample.key === "continuation-head"
    );
    const continuationTail = SAMPLE_DEFINITIONS.find(
      (sample) => sample.key === "continuation-tail"
    );
    for (const sample of SAMPLE_DEFINITIONS.filter(
      (item) => item.key !== "continuation-tail"
    )) {
      const review = await submitHistoricalReplay({
        service,
        inputVersioningService,
        repository,
        sample,
        sheetId: sheetIds.get(sample.key),
      });
      reviews.set(sample.key, review);
      assertPresentation(sample, review);
    }
    const headId = sheetIds.get(continuationHead.key);
    const headBeforeConfirmation = await repository.getSheet(headId);
    const confirmedHead = await service.confirm(headId, {
      expectedRevision: Number(headBeforeConfirmation.revision),
    });
    assert.equal(confirmedHead.status, "completed");
    const confirmedHeadReview = await service.getReview(headId);
    assert.equal(confirmedHeadReview.currentVersion.status, "completed");
    assert.equal(
      metricValue(confirmedHeadReview.currentVersion.finalMetrics, "liveRevenue"),
      continuationHead.expected.liveRevenue
    );
    const tailReview = await submitHistoricalReplay({
      service,
      inputVersioningService,
      repository,
      sample: continuationTail,
      sheetId: sheetIds.get(continuationTail.key),
    });
    reviews.set(continuationTail.key, tailReview);
    assertPresentation(continuationTail, tailReview);
    const tail = reviews.get("continuation-tail");
    assert.equal(Number(tail.sheet.predecessorSheetId), headId);
    assert.equal(metricValue(tail.sheet.calculatedMetrics, "liveRevenue"), 211);
    console.log("Wave 2 E1 masked historical replay gate passed");
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.stack || error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  SAMPLE_DEFINITIONS,
  assertPresentation,
  evidenceFor,
  seedReplaySheets,
};
