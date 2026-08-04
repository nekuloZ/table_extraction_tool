const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const viewFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "views",
  "LiveDataView.jsx"
);
const sheetListFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "live-data",
  "components",
  "SheetList.jsx"
);
const sheetDetailFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "live-data",
  "components",
  "SheetDetail.jsx"
);
const qianchuanSheetDetailFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "qianchuan-data",
  "components",
  "SheetDetail.jsx"
);
const sheetDetailModelFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "live-data",
  "lib",
  "sheetDetailModel.js"
);
const uploadZoneFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "live-data",
  "components",
  "UploadZone.jsx"
);
const localScreenshotLibraryFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "live-data",
  "components",
  "LocalScreenshotLibrary.jsx"
);
const localScreenshotsModelFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "live-data",
  "lib",
  "localScreenshots.js"
);
const metricEditorFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "live-data",
  "components",
  "MetricEditor.jsx"
);
const metricEditorModelFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "live-data",
  "lib",
  "metricEditorModel.js"
);
const metricsFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "lib",
  "metrics.js"
);
const appFile = fs.readFileSync(metricsFile, "utf8");

function readComponent(filePath) {
  return fs.readFileSync(filePath, "utf8");
}

test("直播数据页以排班数据单为主线并保留截图上传", () => {
  const view = readComponent(viewFile);
  const hook = fs.readFileSync(
    path.join(__dirname, "..", "frontend", "dashboard", "src", "live-data", "hooks", "useSheets.js"),
    "utf8"
  );
  const model = fs.readFileSync(
    path.join(__dirname, "..", "frontend", "dashboard", "src", "live-data", "lib", "sheets.js"),
    "utf8"
  );
  assert.match(view, /SheetList/);
  assert.match(view, /SheetDetail/);
  assert.match(view, /buildDayProgress/);
  assert.match(view, /buildRoomTabs/);
  assert.match(view, /buildContinuationCandidates/);
  assert.doesNotMatch(view, /function addDays/);
  const sheetList = readComponent(sheetListFile);
  assert.match(sheetList, /当天进度/);
  assert.match(sheetList, /主播/);
  assert.match(sheetList, /状态/);
  assert.match(sheetList, /buildSheetListModel/);
  assert.doesNotMatch(sheetList, /new Set\(sheets/);
  assert.match(hook, /chooseSelectedRoom/);
  assert.match(hook, /chooseSelectedSheetId/);
  assert.match(model, /PROCESSED_SHEET_STATUSES/);
  assert.doesNotMatch(sheetList, /productFilter/);
  const uploadZone = readComponent(uploadZoneFile);
  const localScreenshotLibrary = readComponent(localScreenshotLibraryFile);
  const localScreenshotsModel = readComponent(localScreenshotsModelFile);
  assert.match(uploadZone, /添加本场截图/);
  assert.match(uploadZone, /选择单张截图/);
  assert.match(uploadZone, /粘贴截图/);
  assert.doesNotMatch(uploadZone, /showDirectoryPicker/);
  assert.doesNotMatch(uploadZone, /filesFromDirectoryHandle/);
  assert.doesNotMatch(uploadZone, /handleFolderPick/);
  assert.doesNotMatch(uploadZone, /webkitdirectory/);
  assert.doesNotMatch(uploadZone, /选择截图文件夹/);
  assert.doesNotMatch(uploadZone, /scopedLocalScreenshots/);
  assert.match(localScreenshotLibrary, /本地截图库/);
  assert.match(localScreenshotLibrary, /选择根目录/);
  assert.match(localScreenshotLibrary, /设为当前并识别/);
  assert.match(localScreenshotLibrary, /webkitdirectory/);
  assert.match(localScreenshotLibrary, /setAttribute\("webkitdirectory"/);
  assert.match(localScreenshotLibrary, /matchLocalScreenshots/);
  assert.match(localScreenshotsModel, /screenshotMatchPath/);
  assert.match(localScreenshotsModel, /segments\.slice\(1\)/);
  assert.match(localScreenshotsModel, /businessDate/);
  assert.match(localScreenshotsModel, /startMinute/);
  assert.match(localScreenshotsModel, /endMinute/);
  assert.match(uploadZone, /Ctrl\+V/);
  assert.match(uploadZone, /image\/png/);
  assert.doesNotMatch(view, /historyList/);
  assert.doesNotMatch(view, /上传时间线/);
});

test("直播和千川数据单统一使用紧凑截图工具条与截图池", () => {
  const liveDetail = readComponent(sheetDetailFile);
  const qianchuanDetail = readComponent(qianchuanSheetDetailFile);

  for (const detail of [liveDetail, qianchuanDetail]) {
    assert.match(detail, /截图工具/);
    assert.match(detail, /UploadZone/);
    assert.match(detail, /LocalScreenshotLibrary/);
    assert.match(detail, /SnapshotSelector/);
    assert.match(detail, /当前采用截图/);
    assert.match(detail, /本地截图库/);
    assert.match(detail, /xl:grid-cols-2/);
    assert.doesNotMatch(detail, /读取本地截图夹/);
  }

  assert.match(liveDetail, /compass_live_dashboard/);
  assert.match(qianchuanDetail, /qianchuan_dashboard/);
});

test("数据单详情支持指标校正、确认、未开播和统一的数据单编辑", () => {
  const detail = readComponent(sheetDetailFile);
  const detailModel = readComponent(sheetDetailModelFile);
  const view = readComponent(viewFile);
  const metricEditor = readComponent(metricEditorFile);
  const metricEditorModel = readComponent(metricEditorModelFile);
  assert.match(detail, /基础数据/);
  assert.match(detail, /业绩数据/);
  assert.match(detail, /每小时数据/);
  assert.doesNotMatch(detail, /实时流量/);
  assert.doesNotMatch(detail, /realtimeMetrics/);
  assert.match(detail, /标记未开播/);
  assert.match(detail, /重置清零/);
  assert.match(detail, /onReset/);
  assert.match(detail, /resetDisabled/);
  assert.match(detail, /编辑数据单/);
  assert.doesNotMatch(detail, /调整实际信息/);
  assert.match(view, /ContextDialog/);
  assert.match(view, /NotStartedDialog/);
  assert.match(view, /resetSheet/);
  assert.match(detail, /buildSheetDetailState/);
  assert.match(detail, /feedbackFromError/);
  assert.match(detail, /feedbackMessage/);
  assert.doesNotMatch(detail, /\["processing",\s*"waiting_predecessor",\s*"not_started"\]/);
  assert.doesNotMatch(detail, /Object\.keys\(sheet\.calculatedMetrics/);
  assert.match(detailModel, /SHEET_DETAIL_LOCKED_STATUSES/);
  assert.match(detailModel, /canConfirmSheet/);
  assert.match(detailModel, /canResetSheet/);
  assert.match(detailModel, /footerHintForStatus/);
  assert.match(detailModel, /确认并完成/);
  assert.match(metricEditor, /buildDraftFinalMetrics/);
  assert.match(metricEditor, /buildMetricAuditModel/);
  assert.match(metricEditor, /buildNextDraftOverrides/);
  assert.doesNotMatch(metricEditor, /Object\.fromEntries/);
  assert.doesNotMatch(metricEditor, /predecessorValue\s*=/);
  assert.match(metricEditorModel, /buildMetricAuditModel/);
  assert.match(metricEditorModel, /buildNextDraftOverrides/);
});

test("页面加载独立样式和应用脚本", () => {
  const indexHtml = fs.readFileSync(
    path.join(__dirname, "..", "frontend", "dashboard", "dist", "index.html"),
    "utf8"
  );
  assert.match(indexHtml, /href="\/assets\/index-[^"]+\.css"/);
  assert.match(indexHtml, /src="\/assets\/index-[^"]+\.js"/);
});

test("前端按基础、业绩、每小时三组展示已确认指标口径", () => {
  assert.match(appFile, /liveRevenue/);
  assert.match(appFile, /revenuePerThousandViews/);
  assert.match(appFile, /exposureEntryRate/);
  assert.match(appFile, /onlineViewers:\s*\{[^}]*下播\/接播前在线人数/s);
  assert.match(appFile, /hourlyExposure/);
  assert.match(appFile, /hourlyGmv/);
  assert.doesNotMatch(appFile, /商品点击-成交率/);
});

test("曝光进入率归入业绩数据而不是每小时数据", () => {
  assert.match(
    appFile,
    /exposureEntryRate:\s*\{[^}]*group:\s*"performance"/s
  );
});

test("净成交金额按自动指标展示而不是人工录入", () => {
  const metricEditor = readComponent(metricEditorFile);
  assert.match(appFile, /netRevenue:\s*\{[^}]*computed:\s*true/s);
  assert.doesNotMatch(appFile, /netRevenue:\s*\{[^}]*manual:\s*true/s);
  assert.match(metricEditor, /自动计算/);
  assert.match(metricEditor, /整体成交金额 - 退款金额/);
  assert.match(metricEditor, /meta\.computed/);
});

test("基础指标按字段合并，计算结果不应遮住 OCR 已识别字段", async () => {
  const { activeMetrics } = await import(
    pathToFileURL(metricsFile).href
  );

  const metrics = activeMetrics({
    normalizedMetrics: {
      qianchuanSpend: { value: 1702.56, kind: "currency" },
      liveRevenue: { value: 5795, kind: "currency" },
    },
    calculatedMetrics: {
      liveRevenue: { value: 5795, kind: "currency" },
      viewConversionRate: { value: 6.5499, kind: "ratio" },
    },
    finalMetrics: {},
  });

  assert.equal(metrics.qianchuanSpend.value, 1702.56);
  assert.equal(metrics.viewConversionRate.value, 6.5499);
});

test("基础指标输入框按指标类型限制展示精度", async () => {
  const { formatMetricInputValue } = await import(
    pathToFileURL(metricsFile).href
  );

  assert.equal(
    formatMetricInputValue(891.3000000000002, "currency"),
    "891.3"
  );
  assert.equal(formatMetricInputValue(6.54991234, "ratio"), "6.55");
  assert.equal(formatMetricInputValue(null, "currency"), "");
});

test("02 指标区三个模块并排，模块内部两列并保留展开核对", () => {
  const detail = readComponent(sheetDetailFile);
  const metricEditor = readComponent(metricEditorFile);
  const metricEditorModel = readComponent(metricEditorModelFile);
  assert.match(detail, /grid-cols-1 xl:grid-cols-3/);
  assert.match(detail, /基础数据/);
  assert.match(detail, /业绩数据/);
  assert.match(detail, /每小时数据/);
  assert.match(metricEditorModel, /OCR 累计值/);
  assert.match(metricEditorModel, /前序确认值/);
  assert.match(metricEditorModel, /系统计算值/);
  assert.match(metricEditor, /修正 OCR 识别值/);
  assert.match(metricEditor, /修正 OCR 累计值/);
});

test("前端通过数据单 API 完成列表、上传与确认", () => {
  const view = readComponent(viewFile);
  const hook = fs.readFileSync(
    path.join(__dirname, "..", "frontend", "dashboard", "src", "live-data", "hooks", "useSheets.js"),
    "utf8"
  );
  assert.match(hook, /\/api\/live-data-sheets\?date=/);
  assert.match(hook, /\/upload/);
  assert.match(hook, /\/confirm/);
  assert.match(hook, /\/not-started/);
  assert.match(hook, /\/context/);
});

test("SSE 静默刷新不应显示数据单生成中", () => {
  const hookPaths = [
    path.join(__dirname, "..", "frontend", "dashboard", "src", "live-data", "hooks", "useSheets.js"),
    path.join(__dirname, "..", "frontend", "dashboard", "src", "qianchuan-data", "hooks", "useSheets.js"),
  ];

  for (const hookPath of hookPaths) {
    const source = fs.readFileSync(hookPath, "utf8");
    assert.match(source, /if \(!silent\) \{[\s\S]*?setError\(null\);\s*\}/);
    assert.match(source, /loadDay\(\{ preserveSelection: true, silent: true \}\)/);
    assert.doesNotMatch(source, /setInitialLoading\(true\)[\s\S]{0,100}silent: true/);
  }
});

test("直播与千川数据单统一状态、移动端路径和 Dark 语义", () => {
  const root = path.join(__dirname, "..", "frontend", "dashboard", "src");
  const liveView = readComponent(path.join(root, "views", "LiveDataView.jsx"));
  const qianchuanView = readComponent(
    path.join(root, "views", "QianchuanDataView.jsx")
  );
  const liveHook = readComponent(
    path.join(root, "live-data", "hooks", "useSheets.js")
  );
  const qianchuanHook = readComponent(
    path.join(root, "qianchuan-data", "hooks", "useSheets.js")
  );
  const liveList = readComponent(sheetListFile);
  const qianchuanList = readComponent(
    path.join(root, "qianchuan-data", "components", "SheetList.jsx")
  );
  const liveDetail = readComponent(sheetDetailFile);
  const qianchuanDetail = readComponent(qianchuanSheetDetailFile);
  const qianchuanMetricEditor = readComponent(
    path.join(root, "qianchuan-data", "components", "MetricEditor.jsx")
  );
  const visualUi = [
    liveView,
    qianchuanView,
    liveList,
    qianchuanList,
    liveDetail,
    qianchuanDetail,
    readComponent(metricEditorFile),
    qianchuanMetricEditor,
  ].join("\n");

  for (const hook of [liveHook, qianchuanHook]) {
    assert.match(hook, /initialLoading/);
    assert.match(hook, /refreshing/);
    assert.match(hook, /loadedDateRef/);
    assert.match(hook, /requestSequenceRef/);
  }
  for (const view of [liveView, qianchuanView]) {
    assert.match(view, /mobilePane/);
    assert.match(view, /role="status"/);
    assert.match(view, /role="alert"/);
    assert.match(view, /initialLoading/);
    assert.match(view, /refreshing/);
  }
  for (const list of [liveList, qianchuanList]) {
    assert.match(list, /loadError/);
    assert.match(list, /onRetry/);
    assert.match(list, /mobileActive/);
    assert.match(list, /aria-busy/);
  }
  for (const detail of [liveDetail, qianchuanDetail]) {
    assert.match(detail, /onMobileBack/);
    assert.match(detail, /mobileActive/);
    assert.match(detail, /SnapshotSelector/);
    assert.match(detail, /MetricEditor/);
    assert.match(detail, /确认/);
  }
  assert.match(liveDetail, /核对直播指标|核对指标/);
  assert.match(qianchuanDetail, /核对千川指标/);
  assert.doesNotMatch(
    visualUi,
    /tracking-|bg-white|text-white|(?:bg|text|border)-(?:red|emerald|green|yellow|amber|orange|blue|gray)-\d+/
  );
});

test("直播间筛选在切换日期和周视图时保持优先级", () => {
  const root = path.join(__dirname, "..", "frontend", "dashboard", "src");
  const liveView = readComponent(path.join(root, "views", "LiveDataView.jsx"));
  const qianchuanView = readComponent(
    path.join(root, "views", "QianchuanDataView.jsx")
  );
  const liveHook = readComponent(
    path.join(root, "live-data", "hooks", "useSheets.js")
  );
  const qianchuanHook = readComponent(
    path.join(root, "qianchuan-data", "hooks", "useSheets.js")
  );

  assert.match(liveHook, /selectedRoomRef\.current/);
  assert.match(liveHook, /selectedRoom: nextSelectedRoom/);
  assert.match(qianchuanHook, /selectedRoomRef\.current \|\| roomsInSheets\[0\]/);
  for (const view of [liveView, qianchuanView]) {
    assert.match(view, /current \|\| weekRoomTabs\[0\]\.roomName/);
    assert.match(view, /const visibleDaySheets/);
    assert.match(view, /sheets: visibleDaySheets/);
  }
});

test("数据单失败可重试、草稿不被刷新覆盖且移动端焦点连续", () => {
  const root = path.join(__dirname, "..", "frontend", "dashboard", "src");
  const liveView = readComponent(path.join(root, "views", "LiveDataView.jsx"));
  const qianchuanView = readComponent(path.join(root, "views", "QianchuanDataView.jsx"));
  const liveDetail = readComponent(path.join(root, "live-data", "components", "SheetDetail.jsx"));
  const qianchuanDetail = readComponent(path.join(root, "qianchuan-data", "components", "SheetDetail.jsx"));
  const liveEditor = readComponent(path.join(root, "live-data", "components", "MetricEditor.jsx"));
  const qianchuanEditor = readComponent(path.join(root, "qianchuan-data", "components", "MetricEditor.jsx"));
  const liveList = readComponent(path.join(root, "live-data", "components", "SheetList.jsx"));
  const qianchuanList = readComponent(path.join(root, "qianchuan-data", "components", "SheetList.jsx"));
  const liveHook = readComponent(path.join(root, "live-data", "hooks", "useSheets.js"));
  const qianchuanHook = readComponent(path.join(root, "qianchuan-data", "hooks", "useSheets.js"));
  const evidence = readComponent(path.join(root, "qianchuan-data", "components", "QianchuanDashboardEvidence.jsx"));

  for (const view of [liveView, qianchuanView]) {
    assert.match(
      view,
      /initialLoading \|\| \(!hasLoadedCurrentDate && !error\)/
    );
    assert.match(view, /detailFocusRef/);
    assert.match(view, /selectedItemRef/);
    assert.match(view, /requestAnimationFrame/);
  }

  for (const detail of [liveDetail, qianchuanDetail]) {
    assert.match(detail, /overridesDirtyRef/);
    assert.match(detail, /activeSheetIdRef/);
    assert.match(detail, /operationSequenceRef/);
    assert.match(detail, /beginSheetOperation/);
    assert.match(detail, /beginDraftRevision\(draftRevisionRef\)/);
    assert.match(detail, /invalidateDraftRevision\(draftRevisionRef\)/);
    assert.match(
      detail,
      /await onConfirm\(overrides\);\s*if \(!isCurrentOperation\(\)\) return;\s*if \(isCurrentDraftRevision\(\)\) \{\s*overridesDirtyRef\.current = false;/
    );
    assert.match(
      detail,
      /await onReset\(\);\s*if \(!isCurrentOperation\(\)\) return;\s*if \(isCurrentDraftRevision\(\)\) \{\s*overridesDirtyRef\.current = false;/
    );
    assert.match(detail, /draftOverrides=\{overrides\}/);
    assert.match(detail, /mobileBackRef/);
  }

  for (const editor of [liveEditor, qianchuanEditor]) {
    assert.match(editor, /draftOverrides/);
    assert.doesNotMatch(editor, /setDraftOverrides/);
  }

  for (const list of [liveList, qianchuanList]) {
    assert.match(list, /selectedItemRef/);
    assert.match(list, /aria-current=\{selected/);
  }

  for (const hook of [liveHook, qianchuanHook]) {
    assert.match(hook, /refreshWithFeedback/);
    assert.match(hook, /refreshMutationIfCurrent/);
    assert.match(hook, /await refreshMutationIfCurrent\(selectedDate, selectedSheet\.id\)/);
    assert.match(hook, /activeSheetContextRef\.current\.date !== requestDate/);
    assert.match(hook, /setInitialLoading\(true\);\s*setRefreshing\(false\)/);
  }

  assert.doesNotMatch(
    evidence,
    /#[0-9a-f]{3,8}/i,
  );
});
test("数据单移动端保留可用高度并隔离截图与字典异步状态", () => {
  const root = path.join(__dirname, "..", "frontend", "dashboard", "src");
  const liveView = readComponent(path.join(root, "views", "LiveDataView.jsx"));
  const qianchuanView = readComponent(path.join(root, "views", "QianchuanDataView.jsx"));
  const liveHook = readComponent(path.join(root, "live-data", "hooks", "useSheets.js"));
  const qianchuanHook = readComponent(path.join(root, "qianchuan-data", "hooks", "useSheets.js"));
  const localLibrary = readComponent(path.join(root, "live-data", "components", "LocalScreenshotLibrary.jsx"));
  const snapshotSelector = readComponent(path.join(root, "live-data", "components", "SnapshotSelector.jsx"));

  for (const view of [liveView, qianchuanView]) {
    assert.match(view, /min-h-\[calc\(100dvh-7rem\)\]/);
    assert.match(view, /min-h-\[40rem\]/);
    assert.match(view, /dictionaryError/);
    assert.match(view, /refreshDictionaries/);
  }

  assert.match(qianchuanView, /remotePending/);
  assert.match(qianchuanView, /applyPending/);

  for (const hook of [liveHook, qianchuanHook]) {
    assert.match(hook, /dictionaryError/);
    assert.match(hook, /refreshDictionaries: loadDictionaries/);
    assert.doesNotMatch(
      hook,
      /catch \(err\) \{[\s\S]{0,180}set(?:Rooms|Streamers)\(\[\]\)/
    );
  }

  assert.match(localLibrary, /localFilesRef/);
  assert.match(localLibrary, /useEffect\(\(\) => \{[\s\S]*matchLocalScreenshots/);
  assert.match(snapshotSelector, /requestSequenceRef/);
  assert.match(localLibrary, /currentStillMatches/);
  assert.match(localLibrary, /currentStillMatches \? currentKey/);
  assert.match(
    snapshotSelector,
    /requestSequence !== requestSequenceRef\.current/
  );
  assert.match(snapshotSelector, /mutationSequenceRef/);
  assert.match(snapshotSelector, /activeContextRef/);
  assert.match(snapshotSelector, /isActiveContext\(requestedApiBase, requestedSheetId\)/);
  assert.match(
    snapshotSelector,
    /if \(!isCurrentOperation\(\)\) return;[\s\S]*await loadSnapshots\(\)/
  );
});
