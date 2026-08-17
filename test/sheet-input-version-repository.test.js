const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createSheetInputVersionRepository,
} = require("../src/db/repositories/sheet-input-version-repository");
const {
  createSheetMetricVersionRepository,
} = require("../src/db/repositories/sheet-metric-version-repository");

test("输入版本批量查询按领域 owner 列和去重 sheetId 读取", async () => {
  const calls = [];
  const repository = createSheetInputVersionRepository({
    async query(text, values) {
      calls.push({ text, values });
      return { rows: [] };
    },
  });

  await repository.listInputsForSheets({
    sheetType: "live",
    sheetIds: [9, 8, 9, 0, "bad"],
  });

  assert.match(calls[0].text, /input\.live_data_sheet_id = ANY\(\$2::bigint\[\]\)/);
  assert.deepEqual(calls[0].values, ["live", [9, 8]]);
});

test("千川批量查询不会复用直播 owner 列", async () => {
  const calls = [];
  const repository = createSheetInputVersionRepository({
    async query(text, values) {
      calls.push({ text, values });
      return { rows: [] };
    },
  });

  await repository.listInputsForSheets({ sheetType: "qianchuan", sheetIds: [18] });

  assert.match(calls[0].text, /input\.qianchuan_data_sheet_id = ANY\(\$2::bigint\[\]\)/);
  assert.doesNotMatch(calls[0].text, /input\.live_data_sheet_id = ANY/);
  assert.deepEqual(calls[0].values, ["qianchuan", [18]]);
});

test("指标版本查询始终按数据单领域与 owner 范围限定", async () => {
  const calls = [];
  const repository = createSheetMetricVersionRepository({
    async query(text, values) {
      calls.push({ text, values });
      return { rows: [] };
    },
  });

  await repository.findVersionById({
    sheetType: "live",
    sheetId: 9,
    metricVersionId: 71,
  });
  await repository.listVersionsForSheet({ sheetType: "qianchuan", sheetId: 18 });

  assert.match(calls[0].text, /live_data_sheet_id = \$2/);
  assert.deepEqual(calls[0].values, [71, 9]);
  assert.match(calls[1].text, /qianchuan_data_sheet_id = \$1/);
  assert.match(calls[1].text, /ORDER BY id DESC/);
  assert.deepEqual(calls[1].values, [18]);
});
