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

test("排班前端将已开播场次显示为只读并阻止修改操作", () => {
  const cards = source("schedule", "components", "TimelineCards.jsx");
  const actions = source("schedule", "hooks", "useScheduleActions.js");
  const editor = source("schedule", "components", "ShiftEditor.jsx");

  assert.match(cards, /isLocked/);
  assert.match(cards, /已开播/);
  assert.match(cards, /Lock/);
  assert.match(actions, /hasLockedEntry/);
  assert.match(actions, /直播数据单调整实际时间/);
  assert.match(editor, /排班已只读/);
});

test("直播数据单支持新增实际续播并独立导出实际数据", () => {
  const view = source("views", "LiveDataView.jsx");
  const hook = source("live-data", "hooks", "useSheets.js");
  const detail = source("live-data", "components", "SheetDetail.jsx");
  const dialog = source("live-data", "components", "ActualSegmentDialog.jsx");

  assert.match(view, /ActualSegmentDialog/);
  assert.match(view, /导出实际数据/);
  assert.match(hook, /actual-segments/);
  assert.match(detail, /第 \{sheet\.segmentNo/);
  assert.match(detail, /新增续播/);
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

test("排班界面提供计划与实际工时并列的日级中控交接面板", () => {
  const view = source("views", "ScheduleView.jsx");
  const panel = source("schedule", "components", "DailyHandoffPanel.jsx");

  assert.match(view, /DailyHandoffPanel/);
  assert.match(panel, /daily-handoff/);
  assert.match(panel, /计划时长/);
  assert.match(panel, /实际时长/);
  assert.match(panel, /恢复自动/);
});
