const test = require("node:test");
const assert = require("node:assert/strict");
const {
  buildRepairPlan,
} = require("../scripts/repair-qianchuan-live-segment-link");

test("千川补建脚本只补建父直播单的缺失子单，不重绑遗留千川单", () => {
  const activeLive = {
    id: 11,
    business_date: "2026-08-21",
    start_minute: 960,
    end_minute: 1200,
    status: "pending",
    occurrence_state: "waiting",
  };

  assert.deepEqual(buildRepairPlan({ liveSheet: activeLive }), {
    liveDataSheetId: 11,
    businessDate: "2026-08-21",
    range: { startMinute: 960, endMinute: 1200 },
    existingQianchuanDataSheetId: null,
    action: "create_missing_child",
    canApply: true,
    reasons: [],
  });

  const existingChild = buildRepairPlan({
    liveSheet: activeLive,
    qianchuanSheet: { id: 31 },
  });
  assert.equal(existingChild.action, "synchronize_existing_child");
  assert.equal(existingChild.existingQianchuanDataSheetId, 31);

  const deleted = buildRepairPlan({
    liveSheet: { ...activeLive, status: "not_started", occurrence_state: "not_started" },
  });
  assert.equal(deleted.canApply, false);
  assert.deepEqual(deleted.reasons, ["live_sheet_not_started"]);
});
