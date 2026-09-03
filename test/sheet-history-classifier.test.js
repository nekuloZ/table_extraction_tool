const assert = require("node:assert/strict");
const test = require("node:test");

const { historyClassification } = require("../src/services/sheet-history-classifier");

test("删除排程留下的无实际输入孤儿在归档前仍出现在待处理列表", () => {
  assert.deepEqual(
    historyClassification({
      schedule_entry_id: null,
      status: "pending",
      occurrence_state: "waiting",
      has_actual_input: false,
    }),
    { isHistory: false, readOnlyReason: null }
  );
});

test("已归档的删除排程数据单进入历史只读列表", () => {
  assert.deepEqual(
    historyClassification({
      schedule_entry_id: null,
      status: "not_started",
      occurrence_state: "not_started",
      has_actual_input: false,
    }),
    { isHistory: true, readOnlyReason: "SCHEDULE_DELETED" }
  );
});
