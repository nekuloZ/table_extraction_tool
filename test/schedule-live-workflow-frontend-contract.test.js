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

test("已锁定时间块保留排班信息，仅以锁图标标识并提高文字可读性", () => {
  const cards = source("schedule", "components", "TimelineCards.jsx");

  assert.match(cards, /isLocked && \(\s*<Lock/);
  assert.match(cards, /isCompact \? compactTitle : hostText/);
  assert.match(cards, /\? `\$\{hostText\} · \$\{displayTimeText\}`/);
  assert.doesNotMatch(cards, /isLocked \? <span/);
  assert.match(cards, /text-\[13px\]/);
  assert.match(cards, /text-\[11px\]/);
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
  const createSegment = hook.slice(
    hook.indexOf("const createActualSegment"),
    hook.indexOf("const updateContext")
  );
  const saveActualInfo = hook.slice(
    hook.indexOf("const saveActualInfo"),
    hook.indexOf("const createActualSegment")
  );
  assert.match(createSegment, /expectedRevision:\s*selectedSheet\.revision/);
  assert.match(saveActualInfo, /expectedRevision:\s*selectedSheet\.revision/);
  assert.match(detail, /第 \{sheet\.segmentNo/);
  assert.match(detail, /新增续播/);
  assert.match(contextDialog, /实际直播信息/);
  assert.match(contextDialog, /编辑数据单/);
  assert.match(contextDialog, /不会修改排班或已发送的飞书计划/);
  assert.match(detail, /编辑数据单/);
  assert.doesNotMatch(detail, /调整实际信息/);
  assert.match(contextDialog, /保存本段实际结束时间后/);
  assert.match(dialog, /实际时段/);
  assert.match(dialog, /continuationRange/);
  assert.match(dialog, /LAST_ACTUAL_MINUTE/);
});

test("既有数据单只从详情右上角的编辑数据单入口修改", () => {
  const view = source("views", "LiveDataView.jsx");
  const list = source("live-data", "components", "SheetList.jsx");
  const detail = source("live-data", "components", "SheetDetail.jsx");
  const contextDialog = source("live-data", "components", "ContextDialog.jsx");

  assert.match(detail, /onContextOpen/);
  assert.match(detail, /编辑数据单/);
  assert.doesNotMatch(list, /onEdit/);
  assert.doesNotMatch(list, /Pencil/);
  assert.doesNotMatch(view, /updateSheet/);
  assert.match(view, /onActualSegmentOpen=\{\(\) => setActualSegmentOpen\(true\)\}/);
  assert.doesNotMatch(contextDialog, /直播运营/);
  assert.doesNotMatch(contextDialog, /operatorName/);
});

test("编辑实际数据单从直播间配置读取账号，并保留历史账号", () => {
  const liveDialog = source("live-data", "components", "ContextDialog.jsx");
  const roomAccounts = source("lib", "roomAccounts.js");

  assert.match(liveDialog, /accountOptionsForRoom/);
  assert.match(liveDialog, /configuredAccountNames/);
  assert.doesNotMatch(liveDialog, /<option value="大号">/);
  assert.doesNotMatch(liveDialog, /<option value="小号">/);
  assert.match(roomAccounts, /current && !configured\.includes\(current\)/);
});

test("千川单由直播数据单自动创建，页面不提供人工重绑入口", () => {
  const detail = source("qianchuan-data", "components", "SheetDetail.jsx");
  const view = source("views", "QianchuanDataView.jsx");

  assert.doesNotMatch(detail, /关联直播数据单|调整直播关联/);
  assert.doesNotMatch(view, /LiveDataSheetLinkDialog|live-data-sheet-link/);
  assert.match(detail, /场次信息由绑定的直播数据单同步/);
  assert.doesNotMatch(detail, /调整千川场次信息/);
  assert.equal(
    fs.existsSync(path.join(__dirname, "..", "frontend", "dashboard", "src", "qianchuan-data", "components", "ContextDialog.jsx")),
    false
  );
  assert.equal(
    fs.existsSync(path.join(__dirname, "..", "frontend", "dashboard", "src", "qianchuan-data", "components", "LiveDataSheetLinkDialog.jsx")),
    false
  );
});

test("中控按全量排班边界自动计算，周视图查看交接、月视图仅展示概览", () => {
  const view = source("views", "ScheduleView.jsx");
  const schedulesHook = source("schedule", "hooks", "useSchedules.js");
  const timelineGrid = source("schedule", "components", "TimelineGrid.jsx");
  const timelineCards = source("schedule", "components", "TimelineCards.jsx");
  const monthGrid = source("schedule", "components", "ScheduleMonthGrid.jsx");

  assert.doesNotMatch(view, /DailyHandoffPanel|daily-handoff/);
  assert.match(schedulesHook, /\/api\/schedules\/control-shifts/);
  assert.match(timelineGrid, /中控交接/);
  assert.match(monthGrid, /排班密度/);
  assert.match(monthGrid, /外发 · \{outboundLabel\}/);
  assert.match(monthGrid, /待处理 \{shareSummary\.pendingCount\}/);
  assert.doesNotMatch(timelineCards, /formatOperatorSummary|中控 \{operatorText\}/);
  assert.doesNotMatch(monthGrid, /controlShifts|formatOperatorSummary/);
});
