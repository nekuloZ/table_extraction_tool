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
const {
  buildRepairPlan: buildQianchuanLiveSegmentLinkRepairPlan,
  parseLiveSheetId,
} = require("../scripts/repair-qianchuan-live-segment-link");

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

test("千川缺失子单修复只按父直播单补建，绝不按排班号重绑历史单", () => {
  const plan = buildQianchuanLiveSegmentLinkRepairPlan({
    liveSheet: {
      id: 1017,
      business_date: "2026-08-21",
      start_minute: 462,
      end_minute: 600,
      status: "pending",
      occurrence_state: "waiting",
    },
    qianchuanSheet: null,
  });
  assert.equal(plan.canApply, true);
  assert.equal(plan.liveDataSheetId, 1017);
  assert.deepEqual(plan.range, { startMinute: 462, endMinute: 600 });
  assert.equal(plan.action, "create_missing_child");
  assert.equal(parseLiveSheetId("1017"), 1017);

  const existingChild = buildQianchuanLiveSegmentLinkRepairPlan({
    liveSheet: {
      id: 1017,
      status: "pending",
      occurrence_state: "waiting",
    },
    qianchuanSheet: { id: 973, live_data_sheet_id: 1017 },
  });
  assert.equal(existingChild.canApply, true);
  assert.equal(existingChild.action, "synchronize_existing_child");

  const deleted = buildQianchuanLiveSegmentLinkRepairPlan({
    liveSheet: {
      id: 1012,
      status: "not_started",
      occurrence_state: "not_started",
    },
  });
  assert.equal(deleted.canApply, false);
  assert.deepEqual(deleted.reasons, ["live_sheet_not_started"]);
});
