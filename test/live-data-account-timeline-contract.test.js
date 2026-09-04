const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..", "frontend", "dashboard", "src");

function source(...parts) {
  return fs.readFileSync(path.join(root, ...parts), "utf8");
}

test("账号直播链区分读取失败、空数据，并且失败后可使用现有刷新流程重试", () => {
  const liveView = source("views", "LiveDataView.jsx");
  const timeline = source("sheets", "AccountSheetTimeline.jsx");

  assert.ok(liveView.includes("loadError={!hasLoadedCurrentDate ? error : null}"));
  assert.ok(liveView.includes("onRetry={handleRefresh}"));
  assert.ok(
    timeline.includes(
      "initialLoading ? <TimelineLoadingState /> : loadError ? <TimelineLoadErrorState onRetry={onRetry} /> : rows.length === 0"
    )
  );
  assert.ok(timeline.includes("直播数据读取失败"));
  assert.ok(timeline.includes("onRetry?.().catch"));
});

test("页面流只用于日视图，时间轴两端刻度不会再被居中裁切", () => {
  const liveView = source("views", "LiveDataView.jsx");
  const timeline = source("sheets", "AccountSheetTimeline.jsx");

  assert.ok(liveView.includes("pageFlow={!isWeekView}"));
  assert.ok(timeline.includes("function timelineTickClassName"));
  assert.ok(timeline.includes("translate-x-0"));
  assert.ok(timeline.includes("-translate-x-full"));
  assert.ok(
    timeline.includes("DATA_SHEET_TIMELINE_LABEL_TICKS.map((tick, index) =>")
  );
});

test("直播详情只在移动端放大导航与更多操作的触控目标", () => {
  const liveDetail = source("live-data", "components", "SheetDetail.jsx");
  const navigation = source("components", "SheetNavigationControls.jsx");
  const destructive = source("sheets", "SheetDestructiveActions.jsx");

  assert.ok(
    liveDetail.includes("<SheetNavigationControls {...navigation} mobileTouchTargets />")
  );
  assert.ok(liveDetail.includes('triggerClassName="h-11 w-11 md:h-10 md:w-10"'));
  assert.ok(liveDetail.includes('menuItemClassName="min-h-11 md:min-h-0"'));
  assert.ok(navigation.includes("mobileTouchTargets = false"));
  assert.ok(navigation.includes("h-11 md:h-8"));
  assert.ok(destructive.includes('triggerClassName = ""'));
  assert.ok(destructive.includes('menuItemClassName = ""'));
});
