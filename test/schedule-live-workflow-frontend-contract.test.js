const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

function source(...parts) {
  return fs.readFileSync(
    path.join(__dirname, "..", "frontend", "dashboard", "src", ...parts),
    "utf8"
  );
}

test("排班前端将已开播场次分流到计划修正和实际数据单", () => {
  const cards = source("schedule", "components", "TimelineCards.jsx");
  const actions = source("schedule", "hooks", "useScheduleActions.js");
  const editor = source("schedule", "components", "ShiftEditor.jsx");

  assert.match(cards, /isLocked/);
  assert.match(cards, /已开播/);
  assert.match(cards, /Lock/);
  assert.match(actions, /hasLockedEntry/);
  assert.match(actions, /直播数据单调整实际时间/);
  assert.match(editor, /修正原排班/);
  assert.match(editor, /实际数据单/);
  assert.match(editor, /correctionReason/);
  assert.match(editor, /\/correction/);
  assert.match(cards, /已修正 v/);
});

test("直播数据单支持新增实际续播并独立导出实际数据", () => {
  const view = source("views", "LiveDataView.jsx");
  const hook = source("live-data", "hooks", "useSheets.js");
  const detail = source("live-data", "components", "SheetDetail.jsx");
  const contextDialog = source("live-data", "components", "ContextDialog.jsx");
  const dialog = source("live-data", "components", "ActualSegmentDialog.jsx");

  assert.match(view, /ActualSegmentDialog/);
  assert.match(view, /导出实际数据/);
  assert.match(hook, /actual-segments/);
  assert.match(detail, /第 \{sheet\.segmentNo/);
  assert.match(detail, /新增续播/);
  assert.match(contextDialog, /实际直播时间/);
  assert.match(contextDialog, /保存本段实际结束时间后/);
  assert.match(dialog, /实际时段/);
  assert.match(dialog, /continuationRange/);
  assert.match(dialog, /LAST_ACTUAL_MINUTE/);
});

test("关联直播数据单的千川单在前端只读实际时间", () => {
  const detail = source("qianchuan-data", "components", "SheetDetail.jsx");
  const dialog = source("qianchuan-data", "components", "ContextDialog.jsx");

  assert.match(detail, /isLiveLinked/);
  assert.match(detail, /实际时间已同步自直播数据单/);
  assert.match(dialog, /实际信息由直播数据单管理/);
  assert.match(dialog, /请到直播数据单修改/);
});

test("中控按全量排班边界自动计算，并在周月排班直接查看", () => {
  const view = source("views", "ScheduleView.jsx");
  const schedulesHook = source("schedule", "hooks", "useSchedules.js");
  const timelineGrid = source("schedule", "components", "TimelineGrid.jsx");
  const timelineCards = source("schedule", "components", "TimelineCards.jsx");
  const monthGrid = source("schedule", "components", "ScheduleMonthGrid.jsx");

  assert.doesNotMatch(view, /DailyHandoffPanel|daily-handoff/);
  assert.match(schedulesHook, /\/api\/schedules\/control-shifts/);
  assert.match(timelineGrid, /中控交接/);
  assert.match(monthGrid, /\{controlShift\.earlyOperator\} → \{controlShift\.lateOperator\}/);
  assert.doesNotMatch(timelineCards, /formatOperatorSummary|中控 \{operatorText\}/);
  assert.doesNotMatch(monthGrid, /formatOperatorSummary/);
});
