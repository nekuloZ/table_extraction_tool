const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createSheetMetricVersionRepository,
} = require("../src/db/repositories/sheet-metric-version-repository");

function appendInput({ sheetType = "live", markActualInput = true, actualInputAt = null } = {}) {
  return {
    client: null,
    sheetType,
    sheetId: sheetType === "live" ? 18 : 19,
    snapshotId: null,
    ocrRequestId: "no_ocr",
    origin: "input_adoption",
    calculationVersion: "test-v1",
    versionData: {
      baseMetrics: { liveRevenue: 100 },
      calculatedMetrics: {},
      finalMetrics: {},
      calculationWarnings: [],
      calculationVersion: "test-v1",
      status: "needs_review",
      sourceInputVersionId: 413,
      sourceType: "plugin_auto",
    },
    inputVersionId: 413,
    sheetStatus: "needs_review",
    markActualInput,
    actualInputAt,
  };
}

test("直播输入采用插入版本时原子写入实际输入保护", async () => {
  const calls = [];
  const client = {
    async query(text, values) {
      calls.push({ text, values });
      if (text.includes("SELECT sheet.*")) {
        return { rows: [{ id: 18, status: "pending", has_actual_input: false }] };
      }
      if (text.includes("INSERT INTO sheet_metric_versions")) {
        return { rows: [{ id: 701 }] };
      }
      if (text.includes("UPDATE live_data_sheets")) {
        return { rows: [{ id: 18, has_actual_input: true }] };
      }
      throw new Error(`unexpected query: ${text}`);
    },
  };
  const repository = createSheetMetricVersionRepository({ connect: async () => client });
  const actualInputAt = "2026-08-31T04:05:16.000Z";

  await repository.appendCurrentVersion({
    ...appendInput({ actualInputAt }),
    client,
  });

  assert.equal(calls.length, 3);
  assert.match(calls[2].text, /has_actual_input = TRUE/);
  assert.match(calls[2].text, /actual_input_at = COALESCE/);
  assert.deepEqual(calls[2].values, [701, "needs_review", false, actualInputAt, 18]);
});

test("同指纹 plugin_auto 重试也会补齐直播实际输入保护", async () => {
  const calls = [];
  const actualInputAt = "2026-08-31T04:05:16.000Z";
  const input = appendInput({ actualInputAt });
  const currentSheet = {
    id: 18,
    status: "needs_review",
    has_actual_input: false,
    actual_input_at: null,
    current_version_id: 701,
    confirmed_version_id: null,
    metric_version_id: 701,
    snapshot_id: null,
    ocr_request_id: "no_ocr",
    origin: "input_adoption",
    calculation_version: "test-v1",
    version_data: input.versionData,
    input_version_id: 413,
    caused_by_metric_version_id: null,
  };
  const client = {
    async query(text, values) {
      calls.push({ text, values });
      if (text.includes("SELECT sheet.*")) return { rows: [currentSheet] };
      if (text.includes("UPDATE live_data_sheets")) {
        return { rows: [{ ...currentSheet, has_actual_input: true, actual_input_at: actualInputAt }] };
      }
      throw new Error(`unexpected query: ${text}`);
    },
  };
  const repository = createSheetMetricVersionRepository({ connect: async () => client });

  await repository.appendCurrentVersion({ ...input, client });

  assert.equal(calls.length, 2);
  assert.doesNotMatch(calls[1].text, /INSERT INTO sheet_metric_versions/);
  assert.match(calls[1].text, /has_actual_input = TRUE/);
  assert.deepEqual(calls[1].values, [18, false, "needs_review", actualInputAt]);
});

test("千川版本采用不会写入直播实际输入字段", async () => {
  const calls = [];
  const client = {
    async query(text, values) {
      calls.push({ text, values });
      if (text.includes("SELECT sheet.*")) {
        return { rows: [{ id: 19, status: "pending" }] };
      }
      if (text.includes("INSERT INTO sheet_metric_versions")) {
        return { rows: [{ id: 702 }] };
      }
      if (text.includes("UPDATE qianchuan_data_sheets")) return { rows: [{ id: 19 }] };
      throw new Error(`unexpected query: ${text}`);
    },
  };
  const repository = createSheetMetricVersionRepository({ connect: async () => client });

  await repository.appendCurrentVersion({
    ...appendInput({
      sheetType: "qianchuan",
      actualInputAt: "2026-08-31T04:05:16.000Z",
    }),
    client,
  });

  assert.equal(calls.length, 3);
  assert.doesNotMatch(calls[2].text, /has_actual_input|actual_input_at/);
  assert.deepEqual(calls[2].values, [702, "needs_review", false, 19]);
});
