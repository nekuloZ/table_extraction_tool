const assert = require("node:assert/strict");
const test = require("node:test");

const {
  buildSheetReviewPresentation,
} = require("../src/services/sheet-review-presentation");

test("审核读模型返回 OCR 原始值、前序版本和不可变指标版本历史", async () => {
  const currentVersion = {
    id: 31,
    input_version_id: 17,
    origin: "input_adoption",
    version_data: {
      status: "needs_review",
      baseMetrics: { liveRevenue: { value: 8358 } },
      calculatedMetrics: { liveRevenue: { value: 1383 } },
      finalMetrics: {},
    },
  };
  const result = await buildSheetReviewPresentation({
    sheetType: "live",
    sheet: {
      id: 8,
      status: "needs_review",
      predecessorSheetId: 7,
      rawMetrics: {},
    },
    versionRepository: {
      async findCurrentVersion({ sheetId }) {
        return Number(sheetId) === 7
          ? { id: 30, version_data: { baseMetrics: { liveRevenue: { value: 6975 } } } }
          : currentVersion;
      },
      async findConfirmedVersion() {
        return null;
      },
      async listVersionsForSheet() {
        return [currentVersion, { id: 29, version_data: { baseMetrics: { liveRevenue: { value: 11491 } } } }];
      },
    },
    inputVersionRepository: {
      async listInputsForSheet() {
        return [{
          id: 17,
          source_type: "ocr_manual",
          base_patch: { liveRevenue: { value: 8358 } },
          raw_payload: { ocrMetrics: { liveRevenue: { value: 11491 } } },
        }];
      },
    },
    repository: {
      async getSheet(id) {
        return Number(id) === 7 ? { id: 7, status: "completed" } : null;
      },
      async listDependents() {
        return [];
      },
    },
  });

  assert.deepEqual(result.inputVersions[0].originalBasePatch, {
    liveRevenue: { value: 11491 },
  });
  assert.equal(result.predecessorVersion.id, 30);
  assert.deepEqual(result.continuationAudits.liveRevenue, {
    sourceType: "continuation",
    sourceValue: { value: 8358 },
    predecessorValue: { value: 6975 },
    calculatedValue: { value: 1383 },
  });
  assert.equal(result.metricVersions.length, 2);
  assert.equal(result.currentVersion.id, 31);
});

test("历史数据通过读模型保留 OCR 修正审计链，不要求伪造输入版本", async () => {
  const result = await buildSheetReviewPresentation({
    sheetType: "live",
    sheet: {
      id: 8,
      status: "completed",
      rawMetrics: { liveRevenue: { value: 11491 } },
      manualOverrides: { liveRevenue: 8358 },
      finalMetrics: { liveRevenue: { value: 1383 } },
    },
    versionRepository: {
      async findCurrentVersion() {
        return {
          id: 31,
          origin: "legacy_snapshot",
          version_data: {
            status: "needs_review",
          },
        };
      },
      async findConfirmedVersion() { return null; },
      async listVersionsForSheet() { return []; },
    },
    inputVersionRepository: { async listInputsForSheet() { return []; } },
    repository: { async listDependents() { return []; } },
  });

  assert.deepEqual(result.legacyCorrectionAudits.liveRevenue, {
    sourceType: "legacy_ocr_correction",
    originalValue: { value: 11491 },
    correctedValue: 8358,
    predecessorValue: null,
    calculatedValue: { value: 1383 },
  });
  assert.deepEqual(result.sheet.rawMetrics, { liveRevenue: { value: 11491 } });
  assert.deepEqual(result.sheet.finalMetrics, { liveRevenue: { value: 1383 } });
});
