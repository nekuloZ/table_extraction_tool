const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createQianchuanDataSheetRepository,
} = require("../src/db/repositories/qianchuan-data-sheet-repository");

test("千川 OCR 保存按 optimistic revision 绑定全部 SQL 参数", async () => {
  let call;
  const repository = createQianchuanDataSheetRepository({
    async query(text, params) {
      call = { text, params };
      return { rows: [{ id: 8 }] };
    },
  });

  await repository.saveRecognition(8, {
    current_snapshot_id: 21,
    raw_metrics: {},
    normalized_metrics: {},
    final_metrics: {},
    manual_overrides: {},
    calculation_warnings: [],
    status: "needs_review",
    expected_revision: 3,
  });

  assert.match(call.text, /\$9::bigint/);
  assert.equal(call.params.length, 9);
  assert.equal(call.params.at(-1), 3);
});
