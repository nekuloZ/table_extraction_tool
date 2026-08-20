const assert = require("node:assert/strict");
const test = require("node:test");

const {
  buildRepairPlan,
  parseSheetId,
} = require("../scripts/repair-live-current-metric-version");
const {
  buildRetirementPlan,
  parseSheetIds,
} = require("../scripts/retire-duplicate-live-sheets");

test("空当前版本可由完整数据单来源安全恢复", () => {
  const plan = buildRepairPlan({
    sheet: { id: 792, status: "completed", occurrence_state: "recorded", raw_metrics: { liveRevenue: 1 } },
    currentVersion: { id: 274, base_metrics: {}, version_data: { rawMetrics: {} } },
  });
  assert.equal(plan.canApply, true);
  assert.equal(plan.currentVersionId, 274);
  assert.equal(plan.sourceMetricCount, 1);
  assert.equal(parseSheetId("792"), 792);
});

test("已具备来源的当前版本不会被重复恢复", () => {
  const plan = buildRepairPlan({
    sheet: { id: 792, raw_metrics: { liveRevenue: 1 } },
    currentVersion: { id: 300, base_metrics: { liveRevenue: 1 } },
  });
  assert.equal(plan.canApply, false);
  assert.deepEqual(plan.reasons, ["current_version_already_complete"]);
});

test("历史重复数据单只能归档非 recorded 行", () => {
  const plan = buildRetirementPlan({
    requestedIds: [993, 994],
    rows: [
      { id: 993, occurrence_state: "waiting" },
      { id: 994, occurrence_state: "waiting" },
    ],
  });
  assert.equal(plan.canApply, true);
  assert.deepEqual(parseSheetIds("994,993,994"), [993, 994]);

  const blocked = buildRetirementPlan({
    requestedIds: [993],
    rows: [{ id: 993, occurrence_state: "recorded" }],
  });
  assert.equal(blocked.canApply, false);
  assert.deepEqual(blocked.recordedSheetIds, [993]);
});
