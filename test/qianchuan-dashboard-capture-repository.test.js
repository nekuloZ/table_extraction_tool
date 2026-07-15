const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createQianchuanDashboardCaptureRepository,
} = require("../src/db/repositories/qianchuan-dashboard-capture-repository");

test("重置数据单会作废对应的千川大屏导入记录", async () => {
  let executed;
  const repository = createQianchuanDashboardCaptureRepository({
    async query(sql, params) {
      executed = { sql, params };
      return { rows: [{ id: 7, status: "failed", error_message: "data_sheet_reset" }] };
    },
  });

  const rows = await repository.invalidateBySheetId(42);

  assert.equal(rows[0].status, "failed");
  assert.match(executed.sql, /status IN \('processing', 'imported'\)/);
  assert.deepEqual(executed.params, [42]);
});

test("完成或失败标记只允许处理中的导入记录写入", async () => {
  const calls = [];
  const repository = createQianchuanDashboardCaptureRepository({
    async query(sql, params) {
      calls.push({ sql, params });
      return { rows: [] };
    },
  });

  await repository.markImported(7);
  await repository.markFailed(8, "network_error");

  assert.match(calls[0].sql, /WHERE id = \$1 AND status = 'processing'/);
  assert.match(calls[1].sql, /WHERE id = \$1 AND status = 'processing'/);
});