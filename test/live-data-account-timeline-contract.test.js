const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..", "frontend", "dashboard", "src");

function source(...parts) {
  return fs.readFileSync(path.join(root, ...parts), "utf8");
}

test("旧数据单列表及专属进度头已移除，两域保留直播链和周视图入口", () => {
  for (const parts of [
    ["live-data", "components", "SheetList.jsx"],
    ["qianchuan-data", "components", "SheetList.jsx"],
    ["components", "SheetListProgressHeader.jsx"],
  ]) {
    assert.equal(fs.existsSync(path.join(root, ...parts)), false, parts.join("/"));
  }
  for (const viewName of ["LiveDataView.jsx", "QianchuanDataView.jsx"]) {
    const view = source("views", viewName);
    assert.match(view, /<AccountSheetTimeline\b/);
    assert.match(view, /<SheetWeekGrid\b/);
    assert.match(view, /onSelectSheet=\{handleDayAccountSheetSelect\}/);
    assert.doesNotMatch(view, /\bSheetList\b|\bSheetListProgressHeader\b/);
  }
});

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

test("直播与千川日视图均使用页面流，时间轴两端刻度不会再被居中裁切", () => {
  const liveView = source("views", "LiveDataView.jsx");
  const qianchuanView = source("views", "QianchuanDataView.jsx");
  const timeline = source("sheets", "AccountSheetTimeline.jsx");

  assert.ok(liveView.includes("pageFlow={!isWeekView}"));
  assert.ok(qianchuanView.includes("pageFlow={!isWeekView}"));
  assert.ok(timeline.includes("function timelineTickClassName"));
  assert.ok(timeline.includes("translate-x-0"));
  assert.ok(timeline.includes("-translate-x-full"));
  assert.ok(
    timeline.includes("labelTicks.map((tick, index) =>")
  );
});

test("共享时间轴的刻度、卡片、当前红线全部使用相同的动态范围", () => {
  const timeline = source("sheets", "AccountSheetTimeline.jsx");
  assert.ok(timeline.includes("buildSheetTimelineAxis(rows.flatMap((row) => row.sheets))"));
  assert.ok(timeline.includes("buildSheetTimelineTicks(axis)"));
  assert.ok(timeline.includes("buildSheetTimelinePlacement(sheet, axis)"));
  assert.ok(timeline.includes("currentTimelineMinute(businessDate, now, axis)"));
  assert.ok(timeline.includes("timelinePosition(currentMinute, axis)"));
  assert.ok(timeline.includes("sheetTimelineMinWidth(axis)"));
  assert.doesNotMatch(timeline, /DATA_SHEET_TIMELINE_/);
});

test("直播与千川日视图均以账号直播链替代左侧进度卡，并完整展示五个账号", () => {
  const liveView = source("views", "LiveDataView.jsx");
  const qianchuanView = source("views", "QianchuanDataView.jsx");
  const timeline = source("sheets", "AccountSheetTimeline.jsx");
  const liveDetail = source("live-data", "components", "SheetDetail.jsx");
  const destructive = source("sheets", "SheetDestructiveActions.jsx");

  assert.doesNotMatch(liveView, /<SheetList/);
  assert.doesNotMatch(qianchuanView, /<SheetList/);
  assert.ok(liveView.includes('scrollableHeightClassName="max-h-[17.5rem]"'));
  assert.ok(qianchuanView.includes('scrollableHeightClassName="max-h-[17.5rem]"'));
  assert.ok(liveView.includes("selectedItemRef={selectedTimelineItemRef}"));
  assert.ok(qianchuanView.includes("selectedItemRef={selectedTimelineItemRef}"));
  assert.ok(timeline.includes("selectedItemRef = null"));
  assert.ok(timeline.includes("ref={selected ? selectedItemRef : null}"));
  assert.ok(liveView.includes('mobileBackLabel="返回直播链"'));
  assert.ok(qianchuanView.includes('mobileBackLabel="返回千川链"'));
  assert.ok(liveDetail.includes("canDeleteActualSegment(sheet)"));
  assert.ok(destructive.includes("删除续播数据单"));
});

test("直播与千川详情共享 Header，并在移动端放大导航与更多操作的触控目标", () => {
  const liveDetail = source("live-data", "components", "SheetDetail.jsx");
  const qianchuanDetail = source("qianchuan-data", "components", "SheetDetail.jsx");
  const header = source("sheets", "SheetDetailHeader.jsx");
  const navigation = source("components", "SheetNavigationControls.jsx");
  const destructive = source("sheets", "SheetDestructiveActions.jsx");

  for (const detail of [liveDetail, qianchuanDetail]) {
    assert.ok(detail.includes("<SheetDetailHeader"));
    assert.ok(detail.includes("<SheetNavigationControls {...navigation} mobileTouchTargets />"));
    assert.ok(detail.includes('triggerClassName="h-11 w-11 md:h-10 md:w-10"'));
    assert.ok(detail.includes('menuItemClassName="min-h-11 md:min-h-0"'));
  }
  assert.ok(header.includes("md:flex-row md:items-start md:justify-between"));
  assert.ok(header.includes("flex w-full flex-col gap-2 border-t"));
  assert.ok(header.includes("md:border-0 md:pt-0"));
  assert.ok(navigation.includes("mobileTouchTargets = false"));
  assert.ok(navigation.includes("h-11 md:h-8"));
  assert.ok(destructive.includes('triggerClassName = ""'));
  assert.ok(destructive.includes('menuItemClassName = ""'));
});

test("直播与千川详情都去除章节编号，并将场次上下文和来源卡布局对齐", () => {
  const liveDetail = source("live-data", "components", "SheetDetail.jsx");
  const qianchuanDetail = source("qianchuan-data", "components", "SheetDetail.jsx");
  const reviewPanel = source("sheets", "SheetReviewPanel.jsx");

  assert.doesNotMatch(liveDetail, />\s*02\s*</);
  assert.doesNotMatch(qianchuanDetail, />\s*03\s*</);
  assert.doesNotMatch(reviewPanel, />\s*01\s*</);
  assert.ok(liveDetail.includes("const contextLine = ["));
  assert.ok(qianchuanDetail.includes("const contextLine = ["));
  assert.ok(liveDetail.includes("实际直播场次 #${sheet.id}"));
  assert.ok(qianchuanDetail.includes("实际直播场次 #"));
  assert.doesNotMatch(liveDetail, /原排班未关联/);
  assert.doesNotMatch(liveDetail, /产品待识别/);
  assert.doesNotMatch(qianchuanDetail, /场次信息由绑定的直播数据单同步/);
  assert.doesNotMatch(qianchuanDetail, /stackSourcePanels/);
  assert.ok(reviewPanel.includes("stackSourcePanels = false"));
  for (const detail of [liveDetail, qianchuanDetail]) {
    assert.ok(detail.includes('className="border-t border-ed-border pt-3 md:pt-4"'));
  }
});

test("数据来源以紧凑摘要呈现缺项与版本数，不再铺开缺失字段清单", () => {
  const reviewPanel = source("sheets", "SheetReviewPanel.jsx");

  assert.ok(reviewPanel.includes("const completionBlockerCount"));
  assert.ok(reviewPanel.includes("缺 {completionBlockerCount} 项"));
  assert.ok(reviewPanel.includes("历史 {metricVersions.length} 版"));
  assert.ok(reviewPanel.includes('aria-controls="metric-version-history"'));
  assert.doesNotMatch(reviewPanel, /完成前仍需补录/);
  assert.doesNotMatch(reviewPanel, /completionBlockers\.map\(\(item\) => item\.label\)\.join/);
});
