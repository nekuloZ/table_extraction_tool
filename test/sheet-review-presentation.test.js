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
        return Number(id) === 7
          ? {
              id: 7, status: "completed", occurrence_state: "recorded",
              business_date: "2026-08-20", room_id: 1, room_name: "水泵直播间",
              account_name: "小号", start_minute: 600, end_minute: 720,
            }
          : Number(id) === 8
            ? {
                id: 8, status: "needs_review", occurrence_state: "waiting", has_actual_input: true,
                business_date: "2026-08-20", room_id: 1, room_name: "水泵直播间",
                account_name: "小号", start_minute: 720, end_minute: 840,
              }
            : null;
      },
      async listActualTopologyCandidates() {
        return [
          await this.getSheet(7),
          await this.getSheet(8),
        ];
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

test("未实际扣减的累计值不标记为接播扣减", async () => {
  const result = await buildSheetReviewPresentation({
    sheetType: "live",
    sheet: {
      id: 8,
      status: "completed",
      predecessorSheetId: 7,
      rawMetrics: { liveRevenue: { value: 11112 } },
    },
    versionRepository: {
      async findCurrentVersion({ sheetId }) {
        return Number(sheetId) === 7
          ? { id: 30, version_data: { baseMetrics: { liveRevenue: { value: 5553 } } } }
          : {
              id: 31,
              version_data: {
                status: "completed",
                baseMetrics: { liveRevenue: { value: 11112 } },
                calculatedMetrics: { liveRevenue: { value: 11112 } },
                finalMetrics: { liveRevenue: { value: 11112 } },
              },
            };
      },
      async findConfirmedVersion() { return null; },
      async listVersionsForSheet() { return []; },
    },
    inputVersionRepository: { async listInputsForSheet() { return []; } },
    repository: {
      async getSheet(id) {
        return Number(id) === 7
          ? {
              id: 7, status: "completed", occurrence_state: "recorded",
              business_date: "2026-08-20", room_id: 1, room_name: "水泵直播间",
              account_name: "小号", start_minute: 600, end_minute: 720,
            }
          : Number(id) === 8
            ? {
                id: 8, status: "completed", occurrence_state: "recorded",
                business_date: "2026-08-20", room_id: 1, room_name: "水泵直播间",
                account_name: "小号", start_minute: 720, end_minute: 840,
              }
            : null;
      },
      async listActualTopologyCandidates() {
        return [await this.getSheet(7), await this.getSheet(8)];
      },
    },
  });

  assert.equal(result.continuationAudits.liveRevenue, undefined);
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

test("接播重算不覆盖数据单状态，并公开可补录的 workflow 与本场来源", async () => {
  const inputVersion = {
    id: 71,
    source_type: "plugin_auto",
    adopted_metric_version_id: 60,
    base_patch: { liveRevenue: { value: 8000 } },
  };
  const result = await buildSheetReviewPresentation({
    sheetType: "live",
    sheet: {
      id: 8,
      status: "needs_review",
      predecessorSheetId: 7,
      rawMetrics: { liveRevenue: { value: 9000 } },
    },
    versionRepository: {
      async findCurrentVersion({ sheetId }) {
        if (Number(sheetId) === 7) {
          return { id: 40, version_data: { baseMetrics: { liveRevenue: { value: 7000 } } } };
        }
        return {
          id: 61,
          origin: "continuation_recompute",
          caused_by_metric_version_id: 60,
          version_data: {
            status: "waiting_predecessor",
            baseMetrics: { liveRevenue: { value: 9000 } },
            calculatedMetrics: { liveRevenue: { value: 2000 } },
          },
        };
      },
      async findConfirmedVersion() { return null; },
      async listVersionsForSheet() {
        return [
          {
            id: 61,
            origin: "continuation_recompute",
            caused_by_metric_version_id: 60,
            version_data: { baseMetrics: { liveRevenue: { value: 9000 } } },
          },
          {
            id: 60,
            origin: "input_adoption",
            input_version_id: 71,
            version_data: { baseMetrics: { liveRevenue: { value: 8000 } } },
          },
        ];
      },
    },
    inputVersionRepository: { async listInputsForSheet() { return [inputVersion]; } },
    repository: {
      async getSheet(id) { return Number(id) === 7 ? { id: 7, status: "completed" } : null; },
      async listDependents() { return []; },
    },
  });

  assert.equal(result.sheet.status, "needs_review");
  assert.equal(result.currentVersion.status, "waiting_predecessor");
  assert.deepEqual(result.workflow, {
    status: "needs_review",
    canRecordInput: true,
    canAdopt: true,
    canConfirm: true,
    canReset: true,
    canRestore: true,
  });
  assert.deepEqual(result.source, {
    state: "adopted_input",
    inputVersionId: 71,
    sourceType: "plugin_auto",
  });
  assert.deepEqual(result.calculation, {
    kind: "recalculation_only",
    currentVersionId: 61,
  });
});

test("等待前序只禁止确认，不阻塞 OCR 和人工候选输入", async () => {
  const result = await buildSheetReviewPresentation({
    sheetType: "live",
    sheet: { id: 8, status: "waiting_predecessor", rawMetrics: {} },
    versionRepository: {
      async findCurrentVersion() {
        return {
          id: 61,
          origin: "continuation_recompute",
          version_data: { status: "waiting_predecessor", baseMetrics: {} },
        };
      },
      async findConfirmedVersion() { return null; },
      async listVersionsForSheet() { return []; },
    },
    inputVersionRepository: { async listInputsForSheet() { return []; } },
    repository: { async listDependents() { return []; } },
  });

  assert.equal(result.workflow.canRecordInput, true);
  assert.equal(result.workflow.canAdopt, true);
  assert.equal(result.workflow.canConfirm, false);
  assert.equal(result.source.state, "awaiting_input");
});
