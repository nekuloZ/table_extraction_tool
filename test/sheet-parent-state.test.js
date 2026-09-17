const test = require("node:test");
const assert = require("node:assert/strict");
const { historyClassification } = require("../src/services/sheet-history-classifier");
const { createQianchuanDataSheetService } = require("../src/services/qianchuan-data-sheet-service");

test("parent inactivity overrides schedule reference and completed child", () => {
  for (const parent of [
    { status: "not_started", schedule_entry_id: 5, has_actual_input: true },
    { status: "completed", occurrence_state: "not_started", schedule_entry_id: 5 },
  ]) {
    assert.deepEqual(historyClassification({ live_data_sheet_id: 1333, status: "completed" }, {
      liveSheet: parent,
    }), { isHistory: true, readOnlyReason: "SOURCE_SCHEDULE_DELETED" });
  }
  assert.deepEqual(historyClassification({
    live_data_sheet_id: 1333, status: "pending", live_source_status: "not_started",
    live_source_schedule_entry_id: 5,
  }), { isHistory: true, readOnlyReason: "SOURCE_SCHEDULE_DELETED" });
});

test("legacy inactive child is excluded from day and upload targets without read-time writes", async () => {
  const parent = { id: 1333, schedule_entry_id: 10, status: "not_started", has_actual_input: true };
  const child = { id: 1399, live_data_sheet_id: 1333, status: "pending", business_date: "2026-09-13" };
  const service = createQianchuanDataSheetService({
    repository: { async listByBusinessDate() { return [child]; } },
    liveDataSheetRepository: { async listByIds() { return [parent]; } },
  });
  const day = await service.listDay("2026-09-13");
  assert.deepEqual(day.sheets, []);
  assert.deepEqual(day.historicalSheets, []);
  assert.deepEqual((await service.listPluginInputTargets("2026-09-13")).targets, []);
  assert.equal(child.status, "pending");
});

test("inactive parent sync reuses transaction, preserves child evidence and does not create missing child", async () => {
  const client = {};
  const child = { id: 1399, status: "completed", revision: 3, raw_metrics: { spend: 25 }, final_metrics: { spend: 25 }, notes: "child evidence" };
  let calls = 0;
  const scoped = {
    async getByLiveDataSheetIdForUpdate(id) { assert.equal(id, 1333); return child; },
    async markNotStartedFromLive(id, reason) {
      assert.equal(id, 1399); assert.equal(reason, "recorded video"); calls++;
      return { ...child, status: "not_started", revision: 4 };
    },
  };
  const service = createQianchuanDataSheetService({ repository: {
    withClient(value) { assert.equal(value, client); return scoped; },
  } });
  const result = await service.syncFromLiveDataSheet({ client, liveSheet: {
    id: 1333, status: "not_started", not_started_reason: "recorded video", raw_metrics: { spend: 999 },
  } });
  assert.equal(calls, 1);
  assert.equal(result.status, "not_started");
  assert.deepEqual(result.raw_metrics, child.raw_metrics);
  assert.deepEqual(result.final_metrics, child.final_metrics);
  assert.equal(result.notes, "child evidence");
  scoped.getByLiveDataSheetIdForUpdate = async () => null;
  assert.equal(await service.syncFromLiveDataSheet({ client, liveSheet: { id: 1333, status: "not_started" } }), null);
});

test("inactive parent makes old child read-only and rejects OCR before upload", async () => {
  const service = createQianchuanDataSheetService({
    repository: { async getSheet() { return {
      id: 1399, live_data_sheet_id: 1333, status: "pending",
      live_source_status: "not_started", live_source_schedule_entry_id: 10,
    }; } },
    snapshotService: { async uploadSnapshot() { throw new Error("must not upload"); } },
  });
  assert.equal((await service.get(1399)).readOnlyReason, "SOURCE_SCHEDULE_DELETED");
  await assert.rejects(service.prepareOcrInput(1399, {}), { code: "SHEET_INPUT_TARGET_READ_ONLY" });
});

const { createSheetInputAdoptionService } = require("../src/services/sheet-input-adoption-service");

test("shared live/qianchuan input guard denies token and restore for inactive sources, including completed children", async () => {
  for (const sheetType of ["live", "qianchuan"]) {
    for (const status of ["pending", "completed"]) {
      const sheet = sheetType === "live"
        ? { id: 3, status, occurrence_state: "not_started" }
        : { id: 3, status, live_data_sheet_id: 2, live_source_status: "not_started" };
      const adoption = createSheetInputAdoptionService({
        pool: { connect() {} }, sheetType, repository: {}, inputRepository: {}, versionRepository: {},
        inputService: { issuePluginToken() { throw Error("must not issue"); } },
        getSheet: async () => sheet,
        canWriteSheet: row => !historyClassification(row).isHistory,
        runLifecycle: async (id, input, operation) => operation({ sheet, lockedSheets: [sheet] }),
      });
      await assert.rejects(adoption.issuePluginToken({ sheetId: 3 }), { code: "SHEET_INPUT_TARGET_READ_ONLY" });
      await assert.rejects(adoption.restoreMetricVersion({ sheetId: 3, metricVersionId: 1, expectedRevision: 1 }), { code: "SHEET_METRIC_VERSION_TARGET_READ_ONLY" });
    }
  }
});

test("active completed source can still issue a token for a protected candidate", async () => {
  const adoption = createSheetInputAdoptionService({
    pool: { connect() {} }, sheetType: "live", repository: {}, inputRepository: {}, versionRepository: {},
    inputService: { issuePluginToken(value) { return value; } },
    getSheet: async () => ({ id: 3, revision: 2, status: "completed" }),
    canWriteSheet: row => !historyClassification(row).isHistory,
  });
  assert.equal((await adoption.issuePluginToken({ sheetId: 3 })).revision, 2);
});
