const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createSheetInputVersionRepository,
} = require("../src/db/repositories/sheet-input-version-repository");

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
