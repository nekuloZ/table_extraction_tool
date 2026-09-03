const assert = require("node:assert/strict");
const test = require("node:test");

const {
  shouldArchiveDeletedScheduleSheet,
} = require("../src/services/sheet-day-projection");

test("投影归档已删除排程留下的无实际输入孤儿，但保留实际事实", () => {
  assert.equal(
    shouldArchiveDeletedScheduleSheet(
      {
        id: 12,
        schedule_entry_id: null,
        occurrence_state: "waiting",
        has_actual_input: false,
      },
      new Set()
    ),
    true
  );
  assert.equal(
    shouldArchiveDeletedScheduleSheet(
      {
        id: 13,
        schedule_entry_id: null,
        occurrence_state: "waiting",
        has_actual_input: true,
      },
      new Set()
    ),
    false
  );
});
