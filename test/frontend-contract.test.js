const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..", "frontend", "dashboard", "src");

function source(...parts) {
  return fs.readFileSync(path.join(root, ...parts), "utf8");
}

test("直播与千川数据单详情都使用版本审核读模型，不再直接编辑指标", () => {
  const liveDetail = source("live-data", "components", "SheetDetail.jsx");
  const qianchuanDetail = source("qianchuan-data", "components", "SheetDetail.jsx");

  for (const detail of [liveDetail, qianchuanDetail]) {
    assert.match(detail, /SheetReviewPanel/);
    assert.match(detail, /MetricVersionMetrics/);
    assert.match(detail, /sourceTitle=/);
    assert.match(detail, /onPrepareOcr/);
    assert.doesNotMatch(detail, /MetricEditor/);
    assert.doesNotMatch(detail, /manualOverrides/);
  }
});

test("审核 hook 的 OCR 只创建候选，人工核算仍创建后采用", () => {
  const hook = source("sheets", "useSheetReview.js");

  assert.match(hook, /\/review/);
  assert.match(hook, /\/ocr-previews/);
  assert.match(hook, /\/ocr-inputs/);
  assert.match(hook, /\/manual-inputs/);
  assert.match(hook, /input-candidates\/\$\{inputVersionId\}\/adopt/);
  assert.match(hook, /refreshCandidateAfterAdoptionFailure/);
  assert.match(hook, /await refreshCandidateAfterAdoptionFailure\(\);/);
  assert.match(hook, /metric-versions\/\$\{metricVersionId\}\/restore/);
  assert.match(hook, /expectedRevision/);
  assert.match(hook, /candidate\.data\?\.sheet\?\.revision/);
  assert.match(hook, /latestRevision/);
  assert.equal((hook.match(/return submitAndAdoptCandidate\(sheetId,/g) || []).length, 1);
  assert.match(hook, /candidateCreated: true/);
  assert.equal((hook.match(/const inputVersionId = Number\(candidate\.data\?\.inputVersionId\)/g) || []).length, 1);
  assert.match(hook, /refreshAfterMutation/);
  assert.doesNotMatch(hook, /current-snapshot/);
});

test("OCR 恢复粘贴截图，人工补录支持选择单个基础字段并保留原因", () => {
  const ocr = source("sheets", "OcrSupplementFlow.jsx");
  const manual = source("sheets", "ManualCalculationFlow.jsx");
  const fallback = source("sheets", "FallbackCorrectionPanel.jsx");
  const panel = source("sheets", "SheetReviewPanel.jsx");

  assert.match(ocr, /粘贴截图/);
  assert.match(ocr, /navigator\.clipboard\.read/);
  assert.match(ocr, /document\.addEventListener\("paste"/);
  assert.match(ocr, /创建候选/);
  assert.match(ocr, /确认保存修正/);
  assert.doesNotMatch(ocr, /type="checkbox"|ocr-original|ocr-values/);
  assert.doesNotMatch(ocr, /提交为待确认候选/);
  assert.match(ocr, /查看 OCR 原文/);
  assert.match(manual, /人工补录 \/ 字段修正/);
  assert.match(manual, /选择基础字段/);
  assert.match(manual, /type="checkbox"/);
  assert.match(manual, /修正原因/);
  assert.match(manual, /保存并采用修正/);
  assert.match(manual, /系统计算字段不可直接改写/);
  assert.match(fallback, /补录与校正/);
  assert.match(fallback, /截图 OCR 补录/);
  assert.match(fallback, /人工补录 \/ 修正/);
  assert.match(panel, /manual_calculated/);
  assert.match(panel, /FallbackCorrectionPanel/);
  assert.match(panel, /整链重开并采用/);
  assert.match(panel, /指标版本历史/);
  assert.match(panel, /恢复此版/);
  assert.match(panel, /不会覆盖原版本/);
});

test("版本指标完全由服务端 registry 驱动，并明确区分缺失和真实零值", () => {
  const metrics = source("sheets", "MetricVersionMetrics.jsx");

  assert.match(metrics, /registry\?\.fields/);
  assert.match(metrics, /registry\?\.groups/);
  assert.match(metrics, /buildMetricLedgerGroups/);
  assert.match(metrics, /待补录/);
  assert.match(metrics, /缺少：/);
  assert.match(metrics, /calculationDependencies/);
  assert.match(metrics, /可单项修正/);
  assert.match(metrics, /onCorrectField/);
  assert.doesNotMatch(metrics, /不可计算\/待补录/);
  assert.match(metrics, /value !== null/);
  assert.doesNotMatch(metrics, /liveRevenue|qianchuanSpend/);
});

test("接播审计链保持中性，缺失标红且已修正字段标黄", () => {
  const metrics = source("sheets", "MetricVersionMetrics.jsx");

  assert.match(metrics, /const isCorrectionAudit = audit && audit\.sourceType !== "continuation"/);
  assert.match(metrics, /const isMissingInput = missing && field\.acceptsInput/);
  assert.match(metrics, /border-ed-danger\/45 bg-ed-danger-soft\/20/);
  assert.match(metrics, /border-ed-warning\/45 bg-ed-warning-soft\/20/);
  assert.doesNotMatch(metrics, /border-l-4/);
  assert.match(metrics, /isContinuation \? "border-ed-border text-ed-muted" : "border-ed-warning\/30 text-ed-warning"/);
  assert.match(metrics, /isCorrectedValue \? "text-ed-warning" : "text-ed-ink"/);
});

test("两类数据单工作面只保留领域事实操作，移除通用数据单 CRUD", () => {
  const liveHook = source("live-data", "hooks", "useSheets.js");
  const qianchuanHook = source("qianchuan-data", "hooks", "useSheets.js");
  const liveDetail = source("live-data", "components", "SheetDetail.jsx");
  const destructive = source("sheets", "SheetDestructiveActions.jsx");
  const qianchuanView = source("views", "QianchuanDataView.jsx");

  for (const hook of [liveHook, qianchuanHook]) {
    assert.doesNotMatch(hook, /createSheet/);
    assert.doesNotMatch(hook, /updateSheet/);
    assert.doesNotMatch(hook, /deleteSheet/);
    assert.doesNotMatch(hook, /current-snapshot/);
  }
  assert.match(liveDetail, /canDeleteActualSegment/);
  assert.match(destructive, /删除续播数据单/);
  assert.doesNotMatch(qianchuanView, /新增数据单/);
});

test("数据单视图把审核动作传给对应领域详情，不通过通知气泡直接写入", () => {
  const liveView = source("views", "LiveDataView.jsx");
  const qianchuanView = source("views", "QianchuanDataView.jsx");

  for (const view of [liveView, qianchuanView]) {
    assert.match(view, /useSheetReview/);
    assert.match(view, /submitOcr/);
    assert.match(view, /submitManual/);
    assert.match(view, /adoptCandidate/);
    assert.match(view, /ignoreCandidate/);
    assert.match(view, /restoreMetricVersion/);
  }
  assert.doesNotMatch(qianchuanView, /LiveDataSheetLinkDialog|live-data-sheet-link/);
});

test("直播数据单在版本读取失败时可重试且禁止误确认，演示字段不重复累计观看人数", () => {
  const liveView = source("views", "LiveDataView.jsx");
  const liveDetail = source("live-data", "components", "SheetDetail.jsx");
  const demoHandlers = source("demo", "handlers.js");
  const demoSheets = source("demo", "fixtures", "liveDataSheets.js");

  assert.match(liveView, /reviewError=\{sheetReview\.reviewError\}/);
  assert.match(liveView, /onReviewRetry=\{sheetReview\.refreshReview\}/);
  assert.match(liveDetail, /当前版本读取失败，指标和补录操作尚未加载/);
  assert.match(liveDetail, /重新读取/);
  assert.match(liveDetail, /实际直播场次 #\$\{sheet\.id\}/);
  assert.match(liveDetail, /disabled=\{!canConfirm \|\| saving \|\| reviewUnavailable\}/);
  assert.doesNotMatch(liveDetail, /产品待识别/);
  assert.match(demoHandlers, /onlineViewers: "下播\/接播前在线人数"/);
  assert.doesNotMatch(demoHandlers, /viewers: "累计观看人数"/);
  assert.match(demoSheets, /onlineViewers: Math\.round\(1 \+ Math\.random\(\) \* 1200\)/);
});

test("直播与千川通过同一数据单域标签切换，并使用紧凑分组账本", () => {
  const tabs = source("sheets", "DataSheetDomainTabs.jsx");
  const liveView = source("views", "LiveDataView.jsx");
  const qianchuanView = source("views", "QianchuanDataView.jsx");
  const timeline = source("sheets", "AccountSheetTimeline.jsx");
  const sidebar = source("components", "Sidebar.jsx");
  const metrics = source("sheets", "MetricVersionMetrics.jsx");

  assert.match(tabs, /NavLink/);
  assert.match(tabs, /直播数据/);
  assert.match(tabs, /千川数据/);
  assert.match(tabs, /businessDate/);
  assert.match(tabs, /buildDataSheetDomainDestination/);
  assert.match(liveView, /SheetWorkbenchView/);
  assert.match(qianchuanView, /SheetWorkbenchView/);
  assert.match(liveView, /domain: "live"/);
  assert.match(qianchuanView, /domain: "qianchuan"/);
  for (const view of [liveView, qianchuanView]) {
    assert.match(view, /<AccountSheetTimeline\b/);
    assert.match(view, /<SheetWeekGrid\b/);
    assert.doesNotMatch(view, /\bSheetList\b|\bSheetListProgressHeader\b/);
  }
  assert.match(timeline, /sheetStatusPresentation\(sheet.status, statusMeta\)/);
  assert.doesNotMatch(sidebar, /to: "\/qianchuan-data", label: "千川数据"/);
  assert.match(metrics, /buildMetricLedgerGroups/);
  assert.match(metrics, /MetricGroupAnchors/);
  // 长组在宽屏按五列排列，避免账本尾部出现大块空白。
  assert.match(metrics, /2xl:grid-cols-5/);
  assert.doesNotMatch(metrics, /lg:grid-cols-2/);
});

test("全局待处理气泡只提供数据单详情深链，并在详情展示候选最新状态", () => {
  const layout = source("components", "Layout.jsx");
  const bubble = source("components", "PendingMessageBubble.jsx");
  const pendingHook = source("hooks", "useDataSheetPendingMessages.js");
  const panel = source("sheets", "SheetReviewPanel.jsx");

  assert.match(layout, /useDataSheetPendingMessages/);
  assert.match(layout, /PendingMessageBubble/);
  assert.match(pendingHook, /data-sheet-pending-messages/);
  assert.match(pendingHook, /useRealtimeRefresh/);
  assert.match(bubble, /item\.href/);
  assert.match(bubble, /查看详情/);
  assert.match(bubble, /item\.reasonCode/);
  assert.match(bubble, /创建于/);
  assert.match(panel, /targetCandidateId/);
  assert.match(panel, /该待处理输入已更新/);
});
