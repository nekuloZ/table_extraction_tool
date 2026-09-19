const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const root = path.join(__dirname, "..");
const viewFile = path.join(
  root,
  "frontend",
  "dashboard",
  "src",
  "views",
  "CompetitorsView.jsx"
);
const analysisWorkspaceFile = path.join(
  root,
  "frontend",
  "dashboard",
  "src",
  "competitors",
  "analysis",
  "CompetitorAnalysisWorkspace.jsx"
);
const analysisDataFile = path.join(
  root,
  "frontend",
  "dashboard",
  "src",
  "competitors",
  "analysis",
  "useCompetitorAnalysisData.js"
);
const analysisTableFile = path.join(
  root,
  "frontend",
  "dashboard",
  "src",
  "competitors",
  "analysis",
  "competitorAnalysisTable.jsx"
);
const noteDialogFile = path.join(
  root,
  "frontend",
  "dashboard",
  "src",
  "competitors",
  "analysis",
  "CompetitorNoteDialog.jsx"
);
const modelFile = path.join(
  root,
  "frontend",
  "dashboard",
  "src",
  "competitors",
  "competitorTableModel.js"
);
const viewportFitFile = path.join(
  root,
  "frontend",
  "dashboard",
  "src",
  "comparison",
  "tableViewportFit.js"
);
const dataTableFile = path.join(
  root,
  "frontend",
  "dashboard",
  "src",
  "comparison",
  "components",
  "DataTable.jsx"
);
const presentationFile = path.join(
  root,
  "frontend",
  "dashboard",
  "src",
  "comparison",
  "dataTablePresentation.js"
);
const visualVerifierFile = path.join(root, "scripts", "verify-frontend-design.js");

const fixtureFile = path.join(
  root,
  "frontend",
  "dashboard",
  "src",
  "demo",
  "fixtures",
  "competitors.js"
);

test("同行路由壳保持两个工作面挂载，并保留 Tab 返回状态", () => {
  const view = fs.readFileSync(viewFile, "utf8");

  assert.match(view, /CompetitorAnalysisWorkspace/);
  assert.match(view, /CompetitorCollectionManagement/);
  assert.match(view, /role="tablist"/);
  assert.match(view, /role="tabpanel"/);
  assert.match(view, /tabIndex=\{isActive \? 0 : -1\}/);
  assert.match(view, /ArrowRight|ArrowLeft|Home|End/);
  assert.match(view, /aria-controls=\{tab\.panelId\}/);
  assert.match(view, /hidden=\{!isAnalysis\}/);
  assert.match(view, /hidden=\{activeTab !== "collection"\}/);
  assert.match(view, /hidden=\{!isBenchmark\}/);
  assert.match(view, /onOpenCollection=\{openCollection\}/);
  assert.doesNotMatch(view, /\{isAnalysis \? null : <CompetitorCollectionManagement \/>\}/);
  assert.doesNotMatch(view, /api\.get\("\/api\/competitors/);
  assert.doesNotMatch(view, /<DataTable\b/);
  assert.doesNotMatch(view, /deleteProfile|clearCompetitorData|CompetitorTaskDrawer/);
});

test("同行分析复用直播对比的宽屏正文，采集管理保留原有宽度", () => {
  const view = fs.readFileSync(viewFile, "utf8");

  assert.match(view, /layoutWidthClass = isAnalysis \|\| isBenchmark \? "max-w-\[1680px\]" : "max-w-7xl"/);
  assert.match(view, /className=\{`mx-auto flex \$\{layoutWidthClass\} w-full flex-col gap-4 md:gap-5`\}/);
});
test("同行分析复用 DataTable，并按确认版展示父行和单场证据", () => {
  const workspace = fs.readFileSync(analysisWorkspaceFile, "utf8");
  const table = fs.readFileSync(analysisTableFile, "utf8");
  const dataTable = fs.readFileSync(
    path.join(root, "frontend", "dashboard", "src", "comparison", "components", "DataTable.jsx"),
    "utf8"
  );

  assert.equal((workspace.match(/<DataTable\b/g) || []).length, 1);
  assert.match(workspace, /tableId="competitor-analysis-wave4-daily-trend-v4"/);
  assert.match(workspace, /getSubRows/);
  assert.match(workspace, /renderExpandedContent/);
  assert.match(workspace, /showExpandToggle=\{false\}/);
  assert.doesNotMatch(workspace, /viewportFit=/);
  assert.match(workspace, /同行分析/);
  assert.match(workspace, /真实样本摘要/);
  assert.match(workspace, /持续变强/);
  assert.match(workspace, /分析时间范围/);
  assert.match(workspace, /近7天/);
  assert.match(workspace, /近30天/);
  assert.match(workspace, /resolveCompetitorAnalysisTimeRange/);
  assert.match(workspace, /resolveCompetitorDailyComparisonTimeRange/);
  assert.match(workspace, /filterCompetitorSessionsByTimeRange/);
  const comparisonSourceDeclaration = workspace.slice(
    workspace.indexOf("const comparisonSourceRows"),
    workspace.indexOf("const periodCompetitorRows")
  );
  assert.doesNotMatch(comparisonSourceDeclaration, /sceneSort/);
  assert.match(workspace, /buildCompetitorLatestDayRows/);
  assert.match(workspace, /buildCompetitorDailyTrendRows/);
  assert.match(workspace, /buildCompetitorPeriodAverageRows/);
  assert.match(workspace, /nextCompetitorSceneSort/);
  assert.match(workspace, /categoryPeriodCompetitorRows/);
  assert.match(workspace, /categoryLatestDayCompetitorRows/);
  assert.match(workspace, /buildCompetitorAnalysisSummary\(categoryPeriodCompetitorRows\)/);
  assert.match(workspace, /最近开播日/);
  assert.match(workspace, /所选时间内单场均值/);
  assert.match(workspace, /· 更新/);
  assert.match(workspace, /LedgerAttentionStrip/);
  assert.match(workspace, /运营关注/);
  assert.match(workspace, /全量运营账本/);
  assert.match(workspace, /data-competitor-ledger/);
  assert.match(workspace, /attentionFilter/);
  assert.doesNotMatch(workspace, /showGrowingOnly/);
  assert.doesNotMatch(workspace, /只看持续变强/);
  assert.match(workspace, /classificationInlineDetail/);
  assert.match(workspace, /showClassificationDetail/);
  assert.match(workspace, /全部实际品类/);
  assert.doesNotMatch(workspace, /PlatformCategoryCascade|platformCategoryFilter|平台类目/);
  assert.doesNotMatch(workspace, /找同类产品|filterCompetitorProductRows|buildCompetitorProductOptions/);
  assert.match(workspace, /CompetitorNoteDialog/);
  assert.match(workspace, /buildCompetitorAnalysisSummary/);
  assert.match(workspace, /filterCompetitorAnalysisRows/);
  assert.match(workspace, /搜索达人名称或抖音号/);
  assert.match(workspace, /expandedProfileKey/);
  assert.match(workspace, /canFilterClassification/);
  assert.match(workspace, /classificationState/);
  assert.match(workspace, /sceneSort/);
  for (const label of ["账号 / 实际品类", "备注", "观察范围", "较前日 / 走势", "曝光", "观看", "观看 / 曝光", "成交人数", "成交 / 观看", "成交 / 小时", "峰值", "均在线", "商品数", "状态"]) {
    assert.match(table, new RegExp(label));
  }
  assert.match(table, /PencilLine|备注/);
  assert.match(table, /ChevronDown|ChevronUp/);
  assert.match(table, /flex min-w-0 items-start gap-1\.5/);
  assert.match(table, /min-w-0 flex-1 break-words font-semibold leading-5 text-ed-ink">\{row\.displayName\}/);
  assert.doesNotMatch(table, /min-w-0 truncate font-semibold text-ed-ink">\{row\.displayName\}/);
  assert.match(table, /function AccountNoteCell/);
  assert.match(table, /key: "accountNote",\s+label: "备注"/);
  assert.doesNotMatch(table, /key: "actions"/);
  assert.match(table, /break-words text-xs leading-5 text-ed-ink-soft/);
  assert.doesNotMatch(table, /备注：\{row\.accountNote\}/);
  assert.doesNotMatch(table, /label: "证据"/);
  for (const [key, label] of [
    ["totalExposedViewers", "曝光"],
    ["totalViewers", "观看"],
    ["clickRate", "观看 / 曝光"],
    ["totalTransactions", "成交人数"],
    ["conversionRate", "成交 / 观看"],
    ["transactionsPerHour", "成交 / 小时"],
    ["maxViewerPeak", "峰值"],
    ["averageOnlineUsers", "均在线"],
    ["productsText", "商品数"],
  ]) {
    assert.match(table, new RegExp(`key: "${key}",\\s+label: "${label}"`));
  }
  assert.match(table, /DailyTrendCell/);
  assert.match(table, /较前日 \/ 走势/);
  assert.match(table, /DailyComparisonCell/);
  assert.match(table, /前一自然日未开播/);
  assert.match(table, /成交 \{formatComparisonRate/);
  assert.match(table, /时产 \{formatComparisonRate/);
  assert.match(table, /双升/);
  assert.match(table, /同日多场先汇总/);
  assert.match(table, /row\.displayName \|\| "同行账号".*periodLabel.*sessions\.length/);
  assert.match(table, /左右滑动账本查看完整单场指标/);
  assert.doesNotMatch(table, /aria-describedby=\{scrollHintId\}/);
  assert.match(table, /min-h-11 min-w-11/);
  assert.match(table, /当日 \{formatNumber\(dayGroup\.sessionCount\)\} 场已汇总/);
  assert.match(table, /rowSpan=\{dayGroup\.sessions\.length\}/);
  assert.match(table, /productsText/);
  assert.match(dataTable, /renderExpandedContent/);
  assert.match(dataTable, /showExpandToggle/);
  assert.match(dataTable, /viewportFit/);
  assert.match(dataTable, /scrollAreaRef/);
  assert.match(dataTable, /resolvedMaxHeight/);
  assert.match(dataTable, /hasVerticalScroll \? "overflow-x-auto overflow-y-auto" : "overflow-x-auto"/);
  assert.doesNotMatch(table, /max-h-\[360px\]/);
  assert.doesNotMatch(table, /<thead className="sticky/);
  const noteDialog = fs.readFileSync(noteDialogFile, "utf8");
  assert.match(noteDialog, /账号备注/);
  assert.match(noteDialog, /maxLength=\{500\}/);
  assert.match(noteDialog, /不参与同类产品筛选/);
  assert.doesNotMatch(table, /api\.delete|deleteProfile|Trash2|商品标签|profileTagEditor/);
});
test("同行浏览器验收同步日级运营账本当前契约", () => {
  const visualVerifier = fs.readFileSync(visualVerifierFile, "utf8");

  assert.match(visualVerifier, /\(\?:展开\|收起\)/);
  assert.doesNotMatch(visualVerifier, /\(\?:查看\|收起\)/);
  assert.match(visualVerifier, /headers !== 11/);
  assert.doesNotMatch(visualVerifier, /headers !== 10/);
  assert.match(visualVerifier, /readCompetitorAccountNote/);
  assert.match(visualVerifier, /运营关注/);
  assert.match(visualVerifier, /if \(attentionVisible\)/);
  assert.match(visualVerifier, /aria-pressed="true"/);
  assert.match(visualVerifier, /分析时间范围/);
  assert.match(visualVerifier, /近30天/);
  assert.match(visualVerifier, /actual-category filter did not sync the overview/);
  assert.match(visualVerifier, /sync the overview to 近30天/);
  assert.match(visualVerifier, /competitorSortState/);
  assert.match(visualVerifier, /return to the unsorted state/);
  assert.doesNotMatch(visualVerifier, /备注：Wave 4 浏览器备注/);
  assert.doesNotMatch(visualVerifier, /备注：竞态后备注/);
  assert.match(visualVerifier, /unclassifiedVisible/);
});

test("共享表格 viewportFit 仅在桌面且剩余高度足够时启用", async () => {
  const { calculateViewportFitMaxHeight, normalizeViewportFit } = await import(
    pathToFileURL(viewportFitFile).href
  );
  const viewportFit = normalizeViewportFit({ minHeight: 320, bottomInset: 16 });

  assert.deepEqual(viewportFit, { minHeight: 320, bottomInset: 16 });
  assert.equal(calculateViewportFitMaxHeight({ viewportFit, viewportWidth: 1440, viewportHeight: 900, scrollAreaTop: 240 }), 644);
  assert.equal(calculateViewportFitMaxHeight({ viewportFit, viewportWidth: 1023, viewportHeight: 900, scrollAreaTop: 240 }), null);
  assert.equal(calculateViewportFitMaxHeight({ viewportFit, viewportWidth: 1440, viewportHeight: 650, scrollAreaTop: 360 }), null);
});
test("同行分析读取模型区分初始失败、空态、部分结果与保留旧数据的刷新失败", () => {
  const data = fs.readFileSync(analysisDataFile, "utf8");
  const workspace = fs.readFileSync(analysisWorkspaceFile, "utf8");

  assert.match(data, /COMPETITOR_ANALYSIS_VIEW_STATES/);
  for (const state of ["loading", "initial_error", "empty", "partial", "success", "stale"]) {
    assert.match(data, new RegExp(`"${state}"`));
  }
  assert.match(data, /Promise\.allSettled/);
  assert.match(data, /\/api\/competitors\/profiles/);
  assert.match(data, /\/api\/competitors\/sessions/);
  assert.match(data, /\/api\/competitors\/collection\/targets/);
  assert.match(data, /COMPETITOR_CLASSIFICATION_STATES/);
  assert.match(data, /"initial_unavailable"/);
  assert.match(data, /classificationTargetsRef/);
  assert.match(data, /hasSuccessfulClassificationRef/);
  assert.match(data, /hasPreviousData \? "stale" : "initial_error"/);
  assert.match(data, /saveProfileNote/);
  assert.match(data, /\/profiles\/\$\{encodeURIComponent\(profileUid\)\}\/note/);
  assert.match(workspace, /data-view-state=\{viewState\}/);
  assert.match(workspace, /viewState !== "partial" && viewState !== "stale"/);
  assert.match(workspace, /同行数据暂时无法读取/);
  assert.match(workspace, /当前实际品类范围没有直播证据/);
  assert.match(workspace, /重试读取/);
});
test("同行分析按最新采集日锚定近7天或近30个上海自然日，并只聚合窗口内数据", async () => {
  const {
    filterCompetitorSessionsByTimeRange,
    resolveCompetitorAnalysisTimeRange,
    resolveCompetitorDailyComparisonTimeRange,
  } = await import(pathToFileURL(modelFile).href);
  const sessions = [
    { id: "before-baseline", liveStartedAt: "2026-08-22T15:59:59.000Z" },
    { id: "baseline-start", liveStartedAt: "2026-08-22T16:00:00.000Z" },
    { id: "before-window", liveStartedAt: "2026-08-23T15:59:59.000Z" },
    { id: "window-start", liveStartedAt: "2026-08-23T16:00:00.000Z" },
    { id: "latest", liveStartedAt: "2026-08-30T12:30:00.000Z" },
  ];
  const sevenDayRange = resolveCompetitorAnalysisTimeRange(sessions, { days: 7 });
  const comparisonRange = resolveCompetitorDailyComparisonTimeRange(sevenDayRange);
  assert.equal(sevenDayRange.startAt, "2026-08-23T16:00:00.000Z");
  assert.equal(sevenDayRange.endAt, "2026-08-30T12:30:00.000Z");
  assert.deepEqual(
    filterCompetitorSessionsByTimeRange(sessions, sevenDayRange).map((session) => session.id),
    ["window-start", "latest"]
  );
  assert.deepEqual(comparisonRange, {
    startAt: "2026-08-22T16:00:00.000Z",
    endAt: "2026-08-30T12:30:00.000Z",
  });
  assert.deepEqual(
    filterCompetitorSessionsByTimeRange(sessions, comparisonRange).map((session) => session.id),
    ["baseline-start", "before-window", "window-start", "latest"]
  );
  assert.equal(resolveCompetitorAnalysisTimeRange(sessions, { days: 14 }).days, 7);
  assert.equal(resolveCompetitorAnalysisTimeRange(sessions, { days: 30 }).days, 30);
});

test("同行按前一自然日环比，同日多场先汇总并以连续3个增长日识别持续变强", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  const sessions = [
    { id: "day-27", profileUid: "peer", liveStartedAt: "2026-08-27T12:00:00.000Z", durationSeconds: 3600, exposedViewers: 100, viewers: 50, transactionUsers: 5, viewerPeak: 30, averageOnlineUsers: 10 },
    { id: "day-28", profileUid: "peer", liveStartedAt: "2026-08-28T12:00:00.000Z", durationSeconds: 3600, exposedViewers: 120, viewers: 60, transactionUsers: 6, viewerPeak: 35, averageOnlineUsers: 12 },
    { id: "day-29", profileUid: "peer", liveStartedAt: "2026-08-29T12:00:00.000Z", durationSeconds: 3600, exposedViewers: 140, viewers: 70, transactionUsers: 7, viewerPeak: 40, averageOnlineUsers: 15 },
    { id: "day-30-1", profileUid: "peer", liveStartedAt: "2026-08-30T11:00:00.000Z", durationSeconds: 3600, exposedViewers: 160, viewers: 80, transactionUsers: 8, viewerPeak: 50, averageOnlineUsers: 20 },
    { id: "day-30-2", profileUid: "peer", liveStartedAt: "2026-08-30T12:30:00.000Z", durationSeconds: 3600, exposedViewers: 180, viewers: 90, transactionUsers: 8, viewerPeak: 55, averageOnlineUsers: 22 },
  ];
  const currentRange = model.resolveCompetitorAnalysisTimeRange(sessions, { days: 7 });
  const currentRows = model.buildCompetitorTableRows({
    profiles: [{ uid: "peer", name: "多场达人" }],
    sessions: model.filterCompetitorSessionsByTimeRange(sessions, currentRange),
  }).filter((row) => row.uid === "peer");
  const comparisonRows = model.buildCompetitorTableRows({
    profiles: [{ uid: "peer", name: "多场达人" }],
    sessions,
  }).filter((row) => row.uid === "peer");
  const [trendRow] = model.buildCompetitorDailyTrendRows(currentRows, comparisonRows);
  const [latestDayRow] = model.buildCompetitorLatestDayRows([trendRow]);
  const latestDay = trendRow.dailyComparisonGroups.find((group) => group.dayKey === "2026-08-30");

  assert.deepEqual(
    [latestDay.sessionCount, latestDay.comparison.baselineSessionCount, latestDay.totalTransactions, latestDay.transactionsPerHour, latestDay.growthState],
    [2, 1, 16, 8, "growing"]
  );
  assert.equal(trendRow.activeDayCount, 4, "父表的场次与覆盖天数分开保留");
  assert.deepEqual(
    [latestDayRow.latestDaySessionCount, latestDayRow.latestDayComparison.comparisonDays, latestDayRow.growthStreak, latestDayRow.isContinuouslyGrowing],
    [2, 1, 3, true]
  );
  assert.equal(latestDayRow.latestDayBaselineDayKey, "2026-08-29");
});

test("同行昨日未开播或频次驱动时不伪造持续增长", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  const sessions = [
    { id: "previous", profileUid: "peer", liveStartedAt: "2026-08-29T12:00:00.000Z", durationSeconds: 3600, exposedViewers: 100, viewers: 50, transactionUsers: 8, viewerPeak: 30, averageOnlineUsers: 10 },
    { id: "current-1", profileUid: "peer", liveStartedAt: "2026-08-30T11:00:00.000Z", durationSeconds: 3600, exposedViewers: 100, viewers: 50, transactionUsers: 5, viewerPeak: 30, averageOnlineUsers: 10 },
    { id: "current-2", profileUid: "peer", liveStartedAt: "2026-08-30T12:00:00.000Z", durationSeconds: 3600, exposedViewers: 100, viewers: 50, transactionUsers: 5, viewerPeak: 30, averageOnlineUsers: 10 },
  ];
  const rows = model.buildCompetitorTableRows({ profiles: [{ uid: "peer", name: "频次达人" }], sessions });
  const [trendRow] = model.buildCompetitorDailyTrendRows(rows, rows);
  const [latestDayRow] = model.buildCompetitorLatestDayRows([trendRow]);

  assert.equal(latestDayRow.latestDayGrowthState, "frequency_driven");
  assert.equal(latestDayRow.growthStreak, 0);
  assert.equal(latestDayRow.isContinuouslyGrowing, false);
  assert.equal(trendRow.dailyComparisonGroups.find((group) => group.dayKey === "2026-08-29").growthState, "no_activity");
});

test("同行父子表使用同名指标，并按父表聚合口径展示", async () => {
  const { buildCompetitorTableRows } = await import(pathToFileURL(modelFile).href);
  const [row] = buildCompetitorTableRows({
    profiles: [{ uid: "unified-metrics", name: "统一指标达人" }],
    sessions: [
      {
        id: "latest", profileUid: "unified-metrics", liveStartedAt: "2026-08-30T12:00:00.000Z",
        durationSeconds: 3600, exposedViewers: 200, viewers: 100, transactionUsers: 20,
        viewerPeak: 100, averageOnlineUsers: 50, productsText: "+12",
      },
      {
        id: "previous", profileUid: "unified-metrics", liveStartedAt: "2026-08-28T12:00:00.000Z",
        durationSeconds: 7200, exposedViewers: 100, viewers: 50, transactionUsers: 10,
        viewerPeak: 90, averageOnlineUsers: 30, productsText: "+8",
      },
    ],
  });

  assert.deepEqual(
    {
      totalExposedViewers: row.totalExposedViewers,
      totalViewers: row.totalViewers,
      clickRate: row.clickRate,
      totalTransactions: row.totalTransactions,
      conversionRate: row.conversionRate,
      transactionsPerHour: row.transactionsPerHour,
      maxViewerPeak: row.maxViewerPeak,
      averageOnlineUsers: row.averageOnlineUsers,
      productsText: row.productsText,
    },
    {
      totalExposedViewers: 300,
      totalViewers: 150,
      clickRate: 0.5,
      totalTransactions: 30,
      conversionRate: 0.2,
      transactionsPerHour: 10,
      maxViewerPeak: 100,
      averageOnlineUsers: 40,
      productsText: "+12",
    }
  );
  assert.equal(row.detailRows[0].transactionsPerHour, 20);
  assert.equal(row.detailRows[0].productsText, "+12");
});

test("同行父表取所选窗口单场均值，顶部仍保留所选时段汇总", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  const [periodRow] = model.buildCompetitorTableRows({
    profiles: [{ uid: "latest-day", name: "最近日达人" }],
    sessions: [
      { id: "latest", profileUid: "latest-day", liveStartedAt: "2026-08-30T12:00:00.000Z", durationSeconds: 3600, exposedViewers: 200, viewers: 100, transactionUsers: 20, viewerPeak: 100, averageOnlineUsers: 50, productsText: "+12" },
      { id: "previous", profileUid: "latest-day", liveStartedAt: "2026-08-28T12:00:00.000Z", durationSeconds: 7200, exposedViewers: 100, viewers: 50, transactionUsers: 10, viewerPeak: 90, averageOnlineUsers: 30, productsText: "+8" },
    ],
  });
  const [periodAverageRow] = model.buildCompetitorPeriodAverageRows([periodRow]);
  const [latestDayRow] = model.buildCompetitorLatestDayRows([periodAverageRow]);
  const summary = model.buildCompetitorAnalysisSummary([periodRow]);

  assert.deepEqual(
    [summary.totalExposedViewers, summary.totalViewers, summary.totalTransactions],
    [300, 150, 30],
    "顶部汇总仍取所选时段的全部场次"
  );
  assert.deepEqual(
    [latestDayRow.latestDaySessionCount, latestDayRow.totalExposedViewers, latestDayRow.totalViewers, latestDayRow.totalTransactions, latestDayRow.transactionsPerHour, latestDayRow.maxViewerPeak, latestDayRow.averageOnlineUsers, latestDayRow.productsText],
    [1, 150, 75, 15, 10, 95, 40, "+12"]
  );
});

test("同行排序按降序、升序、无排序三态循环，并回到最近开播默认顺序", async () => {
  const { DEFAULT_COMPETITOR_SCENE_SORT, nextCompetitorSceneSort } = await import(pathToFileURL(modelFile).href);
  const descending = nextCompetitorSceneSort(DEFAULT_COMPETITOR_SCENE_SORT, "totalExposedViewers");
  const ascending = nextCompetitorSceneSort(descending, "totalExposedViewers");
  const none = nextCompetitorSceneSort(ascending, "totalExposedViewers");

  assert.deepEqual(descending, { key: "totalExposedViewers", direction: "desc" });
  assert.deepEqual(ascending, { key: "totalExposedViewers", direction: "asc" });
  assert.deepEqual(none, DEFAULT_COMPETITOR_SCENE_SORT);
});

test("同行实际品类同时收敛顶部汇总与持续变强计数", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  const rows = model.buildCompetitorTableRows({
    profiles: [
      { uid: "dryer", name: "吹风机达人", douyinAccountId: "dy-dryer" },
      { uid: "pump", name: "水泵达人", douyinAccountId: "dy-pump" },
    ],
    sessions: [
      { id: "dryer-session", profileUid: "dryer", liveStartedAt: "2026-08-30T12:00:00.000Z", durationSeconds: 3600, exposedViewers: 200, viewers: 100, transactionUsers: 20 },
      { id: "pump-session", profileUid: "pump", liveStartedAt: "2026-08-30T12:00:00.000Z", durationSeconds: 3600, exposedViewers: 100, viewers: 50, transactionUsers: 10 },
    ],
    classificationsByDouyinId: {
      "dy-dryer": { analysisSegment: "华强北吹风机" },
      "dy-pump": { analysisSegment: "无线水泵" },
    },
  });
  const filteredRows = model.filterCompetitorAnalysisRows(rows, { analysisSegment: "华强北吹风机" });
  const summary = model.buildCompetitorAnalysisSummary(filteredRows);

  assert.deepEqual(filteredRows.map((row) => row.uid), ["dryer"]);
  assert.deepEqual(
    [summary.profileCount, summary.sessionCount, summary.totalExposedViewers, summary.totalViewers, summary.totalTransactions],
    [1, 1, 200, 100, 20]
  );
});

test("同行分析只按稳定抖音号关联实际品类，未配置实际品类保持待分类", async () => {
  const { buildCompetitorTableRows, competitorClassificationLabel, filterCompetitorClassificationRows } = await import(pathToFileURL(modelFile).href);
  const rows = buildCompetitorTableRows({
    profiles: [
      { uid: "mapped", name: "已归类达人", douyinAccountId: "douyin-1", sourceKeyword: "旧关键词-a" },
      { uid: "keyword-collision", name: "关键词碰撞达人", douyinAccountId: "douyin-2", sourceKeyword: "douyin-1" },
      { uid: "legacy", name: "历史达人", sourceKeyword: "douyin-2" },
    ],
    sessions: [],
    classificationsByDouyinId: {
      "douyin-1": { analysisSegment: "智能水泵" },
    },
  });
  const mapped = rows.find((row) => row.uid === "mapped");
  const collision = rows.find((row) => row.uid === "keyword-collision");
  const legacy = rows.find((row) => row.uid === "legacy");
  assert.equal(competitorClassificationLabel(mapped), "智能水泵");
  assert.equal(competitorClassificationLabel(collision), "待分类");
  assert.equal(competitorClassificationLabel(legacy), "待分类");
  assert.deepEqual(filterCompetitorClassificationRows(rows, { analysisSegment: "智能水泵" }).map((row) => row.uid), ["mapped"]);
  assert.deepEqual(filterCompetitorClassificationRows(rows, { analysisSegment: "__unclassified__" }).map((row) => row.uid).sort(), ["keyword-collision", "legacy"]);
});

test("同行分析忽略采集号的平台目录，只认实际品类", async () => {
  const { buildCompetitorTableRows, competitorClassificationLabel, filterCompetitorClassificationRows } = await import(pathToFileURL(modelFile).href);
  const rows = buildCompetitorTableRows({
    profiles: [
      { uid: "catalogued", name: "平台类目达人", douyinAccountId: "douyin-catalogued", sourceKeyword: "旧关键词" },
      { uid: "unmapped", name: "未分类达人", douyinAccountId: "douyin-unmapped" },
    ],
    sessions: [],
    classificationsByDouyinId: {
      "douyin-catalogued": {
        platformCategoryPath: {
          catalogVersion: "buyin-v1",
          leafId: "hardware",
          nodes: [
            { id: "home", name: "智能家居", level: 1 },
            { id: "tools", parentId: "home", name: "五金/工具", level: 2 },
            { id: "hardware", parentId: "tools", name: "机电五金", level: 3 },
          ],
        },
        analysisSegment: "水泵",
      },
    },
  });
  const row = rows.find((item) => item.uid === "catalogued");
  assert.equal(competitorClassificationLabel(row), "水泵");
  assert.deepEqual(filterCompetitorClassificationRows(rows, { analysisSegment: "水泵" }).map((item) => item.uid), ["catalogued"]);
  assert.deepEqual(filterCompetitorClassificationRows(rows, { analysisSegment: "__unclassified__" }).map((item) => item.uid), ["unmapped"]);
  assert.deepEqual(filterCompetitorClassificationRows(rows, { platformCategoryNodeId: "tools" }).map((item) => item.uid), ["catalogued", "unmapped"]);
});

test("同类产品定位按实际品类与达人名称或抖音号取交集，不保留商品标签筛选", async () => {
  const model = await import(pathToFileURL(modelFile).href);
  const rows = model.buildCompetitorTableRows({
    profiles: [
      { uid: "dryer-1", name: "高速吹风机厂家", douyinAccountId: "dy-dryer", sourceKeyword: "旧关键词" },
      { uid: "pump-1", name: "水泵工厂", douyinAccountId: "dy-pump" },
    ],
    classificationsByDouyinId: {
      "dy-dryer": { analysisSegment: "华强北吹风机" },
      "dy-pump": { analysisSegment: "无线水泵" },
    },
  });

  assert.deepEqual(
    model.filterCompetitorAnalysisRows(rows, { analysisSegment: "华强北吹风机", query: "高速" }).map((row) => row.uid),
    ["dryer-1"]
  );
  assert.deepEqual(
    model.filterCompetitorAnalysisRows(rows, { analysisSegment: "无线水泵", query: "dy-pump" }).map((row) => row.uid),
    ["pump-1"]
  );
  assert.deepEqual(
    model.filterCompetitorAnalysisRows(rows, { analysisSegment: "华强北吹风机", query: "dy-pump" }),
    []
  );
  assert.equal("matchesCompetitorProductTag" in model, false);
  assert.equal("filterCompetitorProductRows" in model, false);
  assert.equal("buildCompetitorProductOptions" in model, false);
});
test("同行父行并列保留名称、字段、详情页和详情回填四类待处理原因", async () => {
  const { buildCompetitorTableRows, hasCompetitorAttention } = await import(pathToFileURL(modelFile).href);
  const [row] = buildCompetitorTableRows({
    profiles: [{ uid: "attention", name: "达人名称", sourceKeyword: "attention", profileUrl: "", sessionCount: 20 }],
    sessions: [{
      id: "attention-session",
      profileUid: "attention",
      profileName: "达人名称",
      sourceKeyword: "attention",
      liveStartedAt: "2026-08-30T12:00:00.000Z",
      durationSeconds: 3600,
      exposedViewers: null,
      viewers: 100,
      transactionUsers: 10,
      viewerPeak: 20,
      averageOnlineUsers: 10,
    }],
  });

  assert.deepEqual(row.attentionReasons, ["达人名称待修", "1 场缺字段", "缺达人详情页"]);
  assert.equal(row.needsDetailBackfill, false, "没有详情页时不应伪造待补详情");
  assert.equal(hasCompetitorAttention(row), true);
});

test("同行分析的证据操作与备注展示具有稳定可访问关联", () => {
  const table = fs.readFileSync(analysisTableFile, "utf8");
  const noteDialog = fs.readFileSync(noteDialogFile, "utf8");

  assert.match(table, /competitorEvidenceRegionId/);
  assert.match(table, /aria-controls=\{competitorEvidenceRegionId\(row\.key\)\}/);
  assert.match(table, /onClick=\{\(\) => onEditNote\(row\)\}/);
  assert.match(table, /latestDayBaselineDayKey/);
  assert.match(table, /attentionReasons/);
  assert.match(noteDialog, /displayName/);
});

test("同行账本显式接入共享展示 profile，默认 DataTable 保持通用外观", async () => {
  const presentation = await import(pathToFileURL(presentationFile).href);
  const workspace = fs.readFileSync(analysisWorkspaceFile, "utf8");
  const table = fs.readFileSync(analysisTableFile, "utf8");
  const dataTable = fs.readFileSync(dataTableFile, "utf8");

  assert.equal(presentation.resolveDataTablePresentation(), null);
  assert.equal(presentation.resolveDataTablePresentation("unknown"), null);
  assert.equal(
    presentation.resolveDataTablePresentation("operating-ledger"),
    presentation.OPERATING_LEDGER_PRESENTATION
  );
  assert.match(workspace, /presentation="operating-ledger"/);
  assert.match(table, /OPERATING_LEDGER_PRESENTATION/);
  assert.match(table, /data-table-scope="child-evidence"/);
  assert.match(dataTable, /presentationTokens\?\.container \|\| "relative rounded-lg border/);
  assert.match(dataTable, /data-table-header-cell="true"/);
  assert.match(dataTable, /data-table-sort-icon/);
  assert.doesNotMatch(dataTable, /sortable::before|sortable::after/);
});
test("同行 demo fixture 覆盖完整、待补详情、缺字段和空筛选，并保持确定性", () => {
  const fixture = fs.readFileSync(fixtureFile, "utf8");

  assert.doesNotMatch(fixture, /Math\.random/);
  assert.match(fixture, /comp-complete/);
  assert.match(fixture, /comp-detail-backfill/);
  assert.match(fixture, /comp-missing-fields/);
  assert.match(fixture, /COMPETITOR_EMPTY_FILTER_TAG/);
  assert.match(fixture, /exposedViewers: null/);
  assert.match(fixture, /demo-complete-4/);
  assert.match(fixture, /sessionCount: 4/);
  assert.match(fixture, /sessionCount: 20/);
});

test("合并模型保留无场次达人并把场次作为证据子行", async () => {
  assert.ok(fs.existsSync(modelFile), "缺少 competitorTableModel.js");
  const { buildCompetitorTableRows } = await import(
    pathToFileURL(modelFile).href
  );
  const rows = buildCompetitorTableRows({
    profiles: [
      {
        uid: "u-1",
        name: "小周测评",
        douyinAccountId: "douyin-1001",
        sourceKeyword: "旧关键词",
        followerCount: "12.3万",
        profileUrl: "https://example.com/u-1",
        sessionCount: 2,
      },
      {
        uid: "u-2",
        name: "仅档案达人",
        sourceKeyword: "douyin-1002",
        manualTags: [],
        followerCount: "8600",
        profileUrl: "https://example.com/u-2",
        sessionCount: 0,
      },
    ],
    sessions: [
      {
        id: 7,
        profileUid: "u-1",
        profileName: "小周测评",
        liveStartedAt: "2026-07-13T12:00:00.000Z",
        durationSeconds: 3600,
        exposedViewers: 1000,
        viewers: 500,
        transactionUsers: 25,
        viewerPeak: 80,
        averageOnlineUsers: 42,
      },
    ],
  });

  assert.equal(rows.length, 2);
  const parent = rows.find((row) => row.uid === "u-1");
  const profileOnly = rows.find((row) => row.uid === "u-2");
  assert.equal(parent.douyinAccountId, "douyin-1001");
  assert.equal(parent.followerText, "12.3万");
  assert.equal(parent.totalTransactions, 25);
  assert.equal(parent.detailRows.length, 1);
  assert.equal(profileOnly.detailRows.length, 0);

  const child = parent.detailRows[0];
  assert.equal(child.isSessionRow, true);
  assert.equal(child.liveStartedAt, "2026-07-13T12:00:00.000Z");
  assert.equal(child.totalExposedViewers, 1000);
  assert.equal(child.totalViewers, 500);
  assert.equal(child.totalTransactions, 25);
  assert.equal(child.conversionRate, 0.05);
  assert.strictEqual(child.recaptureProfile, parent.profile);
});

test("合并模型保留缺字段和会话孤儿，不伪造零值", async () => {
  const { buildCompetitorTableRows } = await import(
    pathToFileURL(modelFile).href
  );
  const rows = buildCompetitorTableRows({
    profiles: [],
    sessions: [
      {
        id: 9,
        profileUid: "orphan",
        profileName: "孤立场次",
        sourceKeyword: "douyin-9",
        liveStartedAt: null,
        exposedViewers: null,
        viewers: 0,
        transactionUsers: 0,
      },
    ],
  });

  assert.equal(rows.length, 1);
  assert.equal(rows[0].uid, "orphan");
  assert.equal(rows[0].totalViewers, 0);
  assert.equal(rows[0].conversionRate, null);
  assert.equal(rows[0].issueSessionCount, 1);
  assert.ok(rows[0].detailRows[0].issueFieldKeys.includes("liveStartedAt"));
  assert.ok(rows[0].detailRows[0].issueFieldKeys.includes("exposedViewers"));
  assert.equal(rows[0].totalExposedViewers, null);
  assert.equal(rows[0].detailRows[0].totalExposedViewers, null);
  assert.equal(rows[0].hasPersistedProfile, false);
});

test("零粉丝达人保留真实语义", async () => {
  const { buildCompetitorTableRows } = await import(pathToFileURL(modelFile).href);
  const rows = buildCompetitorTableRows({
    profiles: [
      {
        uid: "zero-followers",
        name: "新达人",
        followerCount: 0,
        summary: "错误回退值",
      },
    ],
    sessions: [],
  });

  assert.equal(rows[0].followerText, 0);
});

test("同行分析概览只派生已有证据，并可筛选待处理达人", async () => {
  const {
    buildCompetitorTableRows,
    buildCompetitorAnalysisSummary,
    filterCompetitorAttentionRows,
  } = await import(pathToFileURL(modelFile).href);
  const rows = buildCompetitorTableRows({
    profiles: [
      {
        uid: "complete",
        name: "证据完整达人",
        profileUrl: "https://example.com/complete",
      },
      {
        uid: "missing-fields",
        name: "字段缺失达人",
        profileUrl: "https://example.com/missing",
      },
      {
        uid: "needs-detail",
        name: "待补详情达人",
        profileUrl: "https://example.com/detail",
        sessionCount: 0,
      },
    ],
    sessions: [
      {
        id: "complete-session",
        profileUid: "complete",
        profileName: "证据完整达人",
        liveStartedAt: "2026-07-22T04:00:00.000Z",
        durationSeconds: 3600,
        exposedViewers: 100,
        viewers: 50,
        transactionUsers: 5,
        viewerPeak: 10,
        averageOnlineUsers: 8,
      },
      {
        id: "missing-session",
        profileUid: "missing-fields",
        profileName: "字段缺失达人",
        liveStartedAt: "2026-07-22T05:00:00.000Z",
        durationSeconds: 3600,
        exposedViewers: null,
        viewers: 30,
        transactionUsers: 2,
        viewerPeak: 8,
        averageOnlineUsers: 5,
      },
    ],
  });

  const summary = buildCompetitorAnalysisSummary(rows);
  assert.deepEqual(summary, {
    profileCount: 3,
    sessionCount: 2,
    completeSessionCount: 1,
    completeRate: 0.5,
    issueSessionCount: 1,
    pendingDetailProfileCount: 1,
    missingProfileUrlCount: 0,
    dirtyProfileCount: 0,
    attentionProfileCount: 2,
    totalExposedViewers: 100,
    totalViewers: 80,
    totalTransactions: 7,
    classifiedProfileCount: 0,
    unclassifiedProfileCount: 3,
  });
  assert.deepEqual(
    filterCompetitorAttentionRows(rows).map((row) => row.uid).sort(),
    ["missing-fields", "needs-detail"]
  );
  assert.deepEqual(filterCompetitorAttentionRows([]), []);
});

test("缺少详情页与待补详情使用不同状态，但都会进入待处理", async () => {
  const {
    hasCompetitorAttention,
    isCompetitorProfileUrlMissing,
    needsCompetitorDetailBackfill,
  } = await import(pathToFileURL(modelFile).href);
  const row = { profileUrl: "", sessionCount: 0, reportedSessionCount: 0 };

  assert.equal(isCompetitorProfileUrlMissing(row), true);
  assert.equal(needsCompetitorDetailBackfill(row), false);
  assert.equal(hasCompetitorAttention(row), true);
});

test("桥接别名合并且无 id 子行 key 稳定并全局唯一", async () => {
  const { buildCompetitorTableRows } = await import(pathToFileURL(modelFile).href);
  const input = {
    profiles: [{ uid: "canonical-uid", name: "同一达人" }],
    sessions: [
      {
        profileUrl: "https://example.com/shared-profile",
        profileName: "同一达人",
        liveStartedAt: "2026-07-13T12:00:00.000Z",
        durationSeconds: 0,
        exposedViewers: 100,
        viewers: 0,
        transactionUsers: 0,
        viewerPeak: 0,
        averageOnlineUsers: 0,
      },
      {
        profileUid: "canonical-uid",
        profileUrl: "https://example.com/shared-profile",
        profileName: "同一达人",
        liveStartedAt: "2026-07-13T13:00:00.000Z",
        durationSeconds: 0,
        exposedViewers: 120,
        viewers: 0,
        transactionUsers: 0,
        viewerPeak: 0,
        averageOnlineUsers: 0,
      },
    ],
  };

  const descRows = buildCompetitorTableRows({ ...input, sortDirection: "desc" });
  const ascRows = buildCompetitorTableRows({ ...input, sortDirection: "asc" });
  assert.equal(descRows.length, 1);
  assert.equal(descRows[0].uid, "canonical-uid");
  assert.equal(descRows[0].hasPersistedProfile, true);
  assert.equal(descRows[0].detailRows.length, 2);
  const descKeys = descRows[0].detailRows.map((row) => row.key).sort();
  const ascKeys = ascRows[0].detailRows.map((row) => row.key).sort();
  assert.deepEqual(descKeys, ascKeys);
  assert.equal(new Set(descKeys).size, 2);

  const crossParentRows = buildCompetitorTableRows({
    profiles: [],
    sessions: [
      { profileUrl: "https://example.com/a", liveStartedAt: "2026-07-13T12:00:00.000Z" },
      { profileUrl: "https://example.com/b", liveStartedAt: "2026-07-13T12:00:00.000Z" },
    ],
  });
  const crossParentKeys = crossParentRows.flatMap((row) =>
    row.detailRows.map((detail) => detail.key)
  );
  assert.equal(new Set(crossParentKeys).size, crossParentKeys.length);
});

test("空白和非数字场次指标标记为缺字段", async () => {
  const { buildCompetitorTableRows } = await import(pathToFileURL(modelFile).href);
  const rows = buildCompetitorTableRows({
    profiles: [],
    sessions: [
      {
        profileUid: "invalid-metrics",
        liveStartedAt: " ",
        durationSeconds: " ",
        exposedViewers: "NaN",
        viewers: 0,
        transactionUsers: 0,
        viewerPeak: "oops",
        averageOnlineUsers: " ",
      },
      {
        profileUid: "invalid-metrics",
        liveStartedAt: " ",
        durationSeconds: " ",
        exposedViewers: "NaN",
        viewers: 0,
        transactionUsers: 0,
        viewerPeak: "oops",
        averageOnlineUsers: " ",
      },
    ],
  });
  const issues = rows[0].detailRows[0].issueFieldKeys;
  assert.ok(issues.includes("liveStartedAt"));
  assert.ok(issues.includes("durationSeconds"));
  assert.ok(issues.includes("exposedViewers"));
  assert.ok(issues.includes("viewerPeak"));
  assert.ok(issues.includes("averageOnlineUsers"));
  assert.ok(!issues.includes("viewers"));
  assert.ok(!issues.includes("transactionUsers"));
  const keys = rows[0].detailRows.map((row) => row.key);
  assert.equal(keys.length, 2);
  assert.equal(new Set(keys).size, 2);
});
