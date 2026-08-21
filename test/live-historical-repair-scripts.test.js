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

test("历史续播缺少千川绑定时只允许创建独立千川单", () => {
  const plan = buildQianchuanLiveSegmentLinkRepairPlan({
    liveSheet: {
      id: 1017,
      schedule_entry_id: 1117,
      segment_no: 2,
      has_actual_input: true,
      business_date: "2026-08-21",
      start_minute: 462,
      end_minute: 600,
    },
    qianchuanSheet: null,
  });
  assert.equal(plan.canApply, true);
  assert.equal(plan.liveDataSheetId, 1017);
  assert.equal(plan.scheduleEntryId, 1117);
  assert.deepEqual(plan.range, { startMinute: 462, endMinute: 600 });
  assert.equal(plan.action, "create_continuation_qianchuan_sheet");
  assert.equal(parseLiveSheetId("1017"), 1017);

  const alreadyLinked = buildQianchuanLiveSegmentLinkRepairPlan({
    liveSheet: {
      id: 1017,
      schedule_entry_id: 1117,
      segment_no: 2,
      has_actual_input: true,
    },
    qianchuanSheet: { id: 973, live_data_sheet_id: 1017 },
  });
  assert.equal(alreadyLinked.canApply, false);
  assert.deepEqual(alreadyLinked.reasons, ["qianchuan_sheet_already_linked"]);

  const primary = buildQianchuanLiveSegmentLinkRepairPlan({
    liveSheet: {
      id: 1012,
      schedule_entry_id: 1117,
      segment_no: 1,
      has_actual_input: true,
      business_date: new Date("2026-08-21T00:00:00.000Z"),
      start_minute: 360,
      end_minute: 457,
    },
    scheduledQianchuanSheet: { id: 968, schedule_entry_id: 1117, live_data_sheet_id: null },
  });
  assert.equal(primary.canApply, true);
  assert.equal(primary.action, "link_primary_qianchuan_sheet");
  assert.equal(primary.businessDate, "2026-08-21");

  const auditedContinuation = buildQianchuanLiveSegmentLinkRepairPlan({
    liveSheet: {
      id: 1017,
      schedule_entry_id: 1117,
      segment_no: 2,
      has_actual_input: true,
    },
    auditLinkedQianchuanSheets: [{ id: 973, live_data_sheet_id: null }],
  });
  assert.equal(auditedContinuation.canApply, true);
  assert.equal(auditedContinuation.action, "restore_continuation_qianchuan_link");
  assert.deepEqual(auditedContinuation.auditLinkedQianchuanDataSheetIds, [973]);
});
