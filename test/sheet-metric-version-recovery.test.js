const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createSheetInputAdoptionService,
} = require("../src/services/sheet-input-adoption-service");

test("恢复已完成数据单时只保留旧输入来源审计，并重算接播下游", async () => {
  const root = {
    id: 1,
    status: "completed",
    occurrence_state: "recorded",
    revision: 4,
    business_date: "2026-08-18",
    room_id: 2,
    account_name: "小号",
    start_minute: 600,
    end_minute: 720,
    raw_metrics: { liveRevenue: 100 },
  };
  const child = {
    id: 2,
    status: "completed",
    occurrence_state: "recorded",
    revision: 3,
    business_date: "2026-08-18",
    room_id: 2,
    account_name: "小号",
    start_minute: 720,
    end_minute: 840,
    raw_metrics: { liveRevenue: 20 },
  };
  const appended = [];
  let nextVersionId = 200;
  const current = new Map([[1, { id: 101, base_metrics: { liveRevenue: 100 } }], [2, { id: 102, base_metrics: { liveRevenue: 20 } }]]);
  const versions = {
    async findCurrentVersion({ sheetId }) {
      return current.get(Number(sheetId)) || null;
    },
    async findVersionById() {
      return {
        id: 99,
        input_version_id: 16,
        version_data: {
          sourceType: "ocr_manual",
          baseMetrics: { liveRevenue: 50 },
        },
      };
    },
    async appendCurrentVersion(input) {
      appended.push(input);
      const version = { id: ++nextVersionId, base_metrics: input.versionData.baseMetrics };
      current.set(Number(input.sheetId), version);
      return { version, sheet: { id: input.sheetId, status: input.sheetStatus, revision: 5 } };
    },
  };
  const service = createSheetInputAdoptionService({
    pool: { connect: async () => ({}) },
    sheetType: "live",
    repository: {
      async getSheet(id) {
        return Number(id) === 1 ? root : Number(id) === 2 ? child : null;
      },
      async listActualTopologyCandidates() {
        return [root, child];
      },
    },
    inputService: {},
    inputRepository: {},
    versionRepository: versions,
    getSheet: async () => root,
    canWriteSheet: () => true,
    runLifecycle: async (_sheetId, _input, operation) => operation({
      client: null,
      sheet: root,
      lockedSheets: [root, child],
    }),
    calculate: async ({ baseMetrics }) => ({ metrics: baseMetrics, warnings: [] }),
    calculationVersion: "live-v1",
  });

  const result = await service.restoreMetricVersion({
    sheetId: 1,
    metricVersionId: 99,
    expectedRevision: 4,
    reopen: true,
    completedRevisions: { 2: 3 },
  });

  assert.equal(result.code, "SHEET_METRIC_VERSION_REOPENED_AND_RESTORED");
  assert.equal(appended.length, 2);
  assert.equal(appended[0].origin, "recovery");
  assert.equal(appended[0].causedByMetricVersionId, 99);
  assert.deepEqual(appended[0].versionData.baseMetrics, { liveRevenue: 50 });
  assert.equal(appended[0].inputVersionId, null);
  assert.equal(appended[0].versionData.sourceInputVersionId, 16);
  assert.equal(appended[1].origin, "continuation_recompute");
  assert.equal(appended[0].versionData.status, "needs_review");
});
