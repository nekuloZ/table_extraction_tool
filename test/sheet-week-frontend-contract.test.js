const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..", "frontend", "dashboard", "src");
const hook = fs.readFileSync(path.join(root, "hooks", "useSheetWeek.js"), "utf8");
const grid = fs.readFileSync(path.join(root, "components", "SheetWeekGrid.jsx"), "utf8");
const coalescer = fs.readFileSync(path.join(root, "hooks", "sheetWeekRefreshCoalescer.js"), "utf8");
const liveView = fs.readFileSync(path.join(root, "views", "LiveDataView.jsx"), "utf8");
const qianchuanView = fs.readFileSync(
  path.join(root, "views", "QianchuanDataView.jsx"),
  "utf8"
);

test("直播和千川数据单提供七日周视图，并可回到原详情工作流", () => {
  assert.match(hook, /Promise\.allSettled/);
  assert.match(hook, /buildSheetWeekDates/);
  assert.match(grid, /WEEKDAY_LABELS/);
  assert.match(grid, /hidden md:block/);
  assert.match(grid, /md:hidden/);
  assert.doesNotMatch(grid, /min-w-\[980px\]/);
  assert.match(grid, /查看数据单详情/);
  assert.match(grid, /selectedRoom/);
  assert.match(liveView, /endpoint: "\/api\/live-data-sheets"/);
  assert.match(qianchuanView, /endpoint: "\/api\/qianchuan-data-sheets"/);
  assert.match(liveView, /setViewMode\("day"\)/);
  assert.match(qianchuanView, /setViewMode\("day"\)/);
  assert.match(liveView, /周视图/);
  assert.match(qianchuanView, /周视图/);
  assert.match(liveView, /weekAccountTabs/);
  assert.match(liveView, /weekScopeNavigation/);
  assert.match(liveView, /week=\{visibleWeek\}/);
  assert.doesNotMatch(liveView, /selectedWeekRoom|buildSheetWeekRoomTabs/);
  assert.match(qianchuanView, /weekAccountTabs/);
  assert.match(qianchuanView, /week=\{visibleWeek\}/);
  assert.doesNotMatch(qianchuanView, /buildSheetWeekRoomTabs/);
  for (const view of [liveView, qianchuanView]) {
    assert.match(view, /setSelectedWeekAccountKey\(weekAccountTabs\[0\]\?\.key \|\| ""\)/);
  }
  assert.match(hook, /createWeekRefreshCoalescer/);
  assert.match(coalescer, /trailingQueued/);
  assert.match(coalescer, /trailingRunning/);
});
