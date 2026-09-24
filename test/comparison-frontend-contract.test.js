const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..", "frontend", "dashboard", "src");
const comparisonRoot = path.join(root, "comparison");

function source(file) {
  return fs.readFileSync(path.join(comparisonRoot, file), "utf8");
}

test("直播对比筛选只提供全部和经营品，旧未分类入口归一到全部查询", async () => {
  const filter = source("components/GlobalComparisonFilters.jsx");
  const {normalizeGlobalFilters}=await import(require("node:url").pathToFileURL(path.join(comparisonRoot,"globalFilters.js")));
  assert.match(filter, /<option value="all">全部<\/option>/);
  assert.doesNotMatch(filter, /<option value="unclassified">/);
  for (const [input, expected] of [[null,"all"],["all","all"],["unclassified","all"],["901","901"]]) {
    assert.equal(normalizeGlobalFilters({productId:input},"2026-09-11").productId, expected);
  }
});

test("直播对比只走来源隔离的 chains API，不再保留旧解释或主播详情分支", () => {
  const app = source("App.jsx");
  const api = source("chainsApi.js");

  assert.match(app, /fetchComparisonChains/);
  assert.match(app, /normalizeComparisonChains/);
  const sharedFilter=fs.readFileSync(path.join(root,"components/analysis/AnalysisFilterBar.jsx"),"utf8");
  assert.match(sharedFilter, /直播数据/);
  assert.match(sharedFilter, /千川数据/);
  assert.doesNotMatch(app, /loadLiveComparisonData|loadQianchuanComparisonData|fetchInterpret|comparisonEntries|DataTable/);

  assert.match(api, /\/api\/live-comparison\/chains/);
  assert.match(api, /roomId/);
  assert.doesNotMatch(api, /hostName/);
  assert.doesNotMatch(api, /streamers\/.*sessions/);
});

test("直播对比先展示范围与账号经营，再按需展开完整指标、场次链与审计", () => {
  const app = source("App.jsx");
  const surface = source("components/ComparisonAnalysisSurface.jsx");
  const workspace = source("components/LiveComparisonWorkspace.jsx");
  const accountTable = source("components/AccountComparisonTable.jsx");
  const fullMetricTable = source("components/AccountFullMetricTable.jsx");
  const selectionPanel = source("components/ChainSelectionPanel.jsx");
  const metricMatrix = source("components/ChainMetricMatrix.jsx");
  const evidencePanel = source("components/ChainEvidencePanel.jsx");
  const workspaceModel = source("workspaceModel.js");
  const schema = source("comparisonMetricSchema.js");

  assert.match(app, /ProductComparisonSurface/);
  const productSurface = source("components/ProductComparisonSurface.jsx");
  assert.match(productSurface, /ComparisonAnalysisSurface/);
  const layout = productSurface.slice(productSurface.indexOf('return <div className="product-comparison">'));
  assert.ok(layout.indexOf('mode="overview"') < layout.indexOf('aria-label="各账号汇总"'));
  assert.ok(layout.indexOf('rows.map(accountSection)') < layout.indexOf('<ObjectComparisonWorkspace'));
  assert.doesNotMatch(productSurface, /product-toggle|setExpanded/);
  assert.match(productSurface, /AccountComparisonTable/);
  assert.match(productSurface, /ObjectComparisonWorkspace/);
  assert.doesNotMatch(productSurface, /fetchComparisonChains|ProductChainWorkspace|账号（选场范围）/);
  const objectWorkspace=source("components/ObjectComparisonWorkspace.jsx");
  assert.match(objectWorkspace,/multiDay\?<section className="object-trend"/);
  assert.match(objectWorkspace,/initialSourceSheetId=\{audit.sheet.sourceSheetId\}/);
  assert.doesNotMatch(objectWorkspace,/fetchComparisonChains/);
  assert.match(app, /productId/);
  assert.match(app, /filters/);
  assert.doesNotMatch(app, /selectedRoomId|loadRooms/);
  assert.doesNotMatch(app, /LiveChainTreeTable/);
  assert.match(surface, /createComparisonPresentation/);
  assert.match(surface, /SummaryBoard/);
  assert.match(surface, /AccountSummary/);
  assert.match(surface, /AccountComparisonTable/);
  assert.match(surface, /AccountFullMetricTable/);
  assert.match(surface, /LiveComparisonWorkspace/);
  assert.match(surface, /整体汇总/);
  assert.match(surface, /周期表现/);
  assert.match(surface, /选择与对比/);
  assert.match(surface, /完整指标/);
  assert.match(workspace, /ChainSelectionPanel/);
  assert.match(workspace, /ChainMetricMatrix/);
  assert.match(workspace, /ChainEvidencePanel/);
  assert.match(workspace, /resolveEffectiveChainSelection/);
  assert.match(workspace, /transitionChainSelection/);
  assert.doesNotMatch(workspace, /fetchComparisonSheetReview|InlineChainMap|ChainDateMatrix|SessionComparisonMatrix/);
  assert.match(accountTable, /账号经营对比/);
  assert.match(accountTable, /DataTable/);
  assert.match(accountTable, /getRowKey/);
  assert.match(accountTable, /消耗 \/ 千次曝光成本/);
  assert.match(accountTable, /整体 ROI \/ 净 ROI/);
  assert.doesNotMatch(accountTable, /每小时成交 \/ 净成交/);
  assert.match(fullMetricTable, /完整指标/);
  assert.match(fullMetricTable, /DataTable/);
  assert.match(fullMetricTable, /comparison-account-metric-tabs/);
  assert.match(selectionPanel, /连续直播链/);
  assert.match(selectionPanel, /范围不超过 3 天时优先按真实时段展示/);
  assert.match(selectionPanel, /InlineChainMap/);
  assert.match(selectionPanel, /ChainDateMatrix/);
  assert.match(selectionPanel, /buildTimelinePlacement/);
  assert.match(selectionPanel, /orderedChains\.reduce/);
  assert.match(selectionPanel, /row\.chains\.map/);
  assert.match(workspace, /mode=\{selected.length === 1 \? "single" : "multiple"\}/);
  assert.match(metricMatrix, /mode === "single"/);
  assert.match(metricMatrix, /mode === "host-sessions"/);
  assert.match(metricMatrix, /链内主播时段对比/);
  assert.match(metricMatrix, /单场数据/);
  assert.match(evidencePanel, /查看审计与数据单/);
  assert.match(evidencePanel, /fetchComparisonSheetReview/);
  assert.match(evidencePanel, /createAuditContext/);
  assert.match(evidencePanel, /resolveAuditResult/);
  assert.match(evidencePanel, /OCR 原值/);
  assert.match(evidencePanel, /本场累计值/);
  assert.match(workspaceModel, /resolveEffectiveChainSelection/);
  assert.match(workspaceModel, /createAuditContext/);
  assert.doesNotMatch(workspace, /SummaryMatrix|comparison-summary-table/);
  assert.match(selectionPanel, /连续直播链/);
  assert.match(workspace, /focusChainId/);
  assert.match(schema, /经营结果/);
  assert.match(schema, /流量与转化/);
  assert.match(schema, /效率与成本/);
  assert.match(schema, /每小时效率/);
  assert.doesNotMatch(workspace, /扩展字段/);
  assert.match(workspace, /不在浏览器中合并链、重算指标或解释异常/);
  assert.doesNotMatch(workspace, /anomaly|score|rating/);
});

test("单场与多场复用唯一指标面板，链内主播和证据仍独立保留", () => {
  const workspace = source("components/LiveComparisonWorkspace.jsx");
  assert.equal((workspace.match(/<ChainMetricMatrix\b/g) || []).length, 2);
  assert.match(workspace, /selected.length \? \(\s*<ChainMetricMatrix/);
  assert.match(workspace, /mode=\{selected.length === 1 \? "single" : "multiple"\}/);
  assert.match(workspace, /chain=\{selected\[0\]\}/);
  assert.match(workspace, /chains=\{selected\}/);
  assert.doesNotMatch(workspace, /mode="single"|mode="multiple"/);
  assert.match(workspace, /选择一条直播链查看单场数据，选择多条进行对比/);
  assert.match(workspace, /focused \? <ChainMetricMatrix mode="host-sessions" chain=\{focused\}/);
  assert.match(workspace, /focused \? <ChainEvidencePanel/);
});

test("对应账号显示曝光与观看总量，直播和千川各自读取本来源指标", () => {
  const table = source("components/AccountComparisonTable.jsx");
  assert.match(table, /label: "曝光次数 \/ 累计观看人数", left: \["曝光次数", "exposureCount"\], right: \["累计观看人数", "cumulativeViewers"\]/);
  assert.match(table, /label: "曝光次数 \/ 观看人数", left: \["曝光次数", "qianchuanExposureCount"\], right: \["观看人数", "qianchuanViewers"\]/);
  assert.equal((table.match(/key: "trafficVolume"/g) || []).length, 2);
  assert.match(table, /sortValue: \(row\) => row.metrics\?\.\[spec.left\[1\]\]\?\.value/);
});

test("来源数据单审计按需读取各自数据单 review，不混用直播和千川来源", () => {
  const api = source("sheetReviewApi.js");

  assert.match(api, /\/api\/live-data-sheets/);
  assert.match(api, /\/api\/qianchuan-data-sheets/);
  assert.match(api, /\/review/);
  assert.doesNotMatch(api, /localStorage|sessionStorage|cache/);
});

test("账号周期表现由展示模型提供真实基准，并保留用户主动定位的可访问交互", () => {
  const surface = source("components/ComparisonAnalysisSurface.jsx");
  const accountSummary = source("components/AccountSummary.jsx");
  const accountTable = source("components/AccountComparisonTable.jsx");
  const presentation = source("comparisonPresentationState.js");
  const styles = fs.readFileSync(path.join(root, "styles.css"), "utf8");
  const handlers = fs.readFileSync(path.join(root, "demo", "handlers.js"), "utf8");
  const fixture = fs.readFileSync(path.join(root, "demo", "fixtures", "comparisonChains.js"), "utf8");

  assert.match(surface, /createComparisonPresentation\(data, viewState, baselineRange\)/);
  assert.match(surface, /ref=\{periodSummaryRef\}/);
  assert.match(surface, /aria-labelledby=\{accountPeriodHeadingId\}/);
  assert.match(surface, /tabIndex=\{-1\}/);
  assert.match(surface, /scrollIntoView\(\{ behavior: reducedMotion \? "auto" : "smooth", block: "start" \}\)/);
  assert.match(surface, /focus\(\{ preventScroll: true \}\)/);
  assert.match(surface, /setSelectionAnnouncement\(`已选择 \$\{selectedAccount\.accountName\}，周期表现已更新`\)/);
  assert.match(accountSummary, /scope,/);
  assert.match(accountSummary, /headingId/);
  assert.match(accountSummary, /primaryInMetrics = false/);
  assert.match(accountSummary, /data-primary-layout=\{primaryInMetrics \? "matrix" : undefined\}/);
  assert.match(accountSummary, /!primaryInMetrics &&/);
  assert.match(accountSummary, /comparison-summary-scope/);
  assert.match(accountTable, /aria-live="polite"/);
  assert.match(accountTable, /查看周期表现/);
  assert.match(accountTable, /aria-controls=\{periodSummaryId\}/);
  assert.match(presentation, /dateRangeOf\(baseline\) \|\| dateRangeOf\(fallbackBaselineRange\)/);
  assert.match(presentation, /该账号无可比基准 · 仅展示本期/);
  assert.match(surface, /comparison-summary-primary-metric/);
  assert.match(surface, /primaryInMetrics=\{primaryInMetrics\}/);
  assert.match(styles, /data-primary-layout="matrix"\] \.comparison-summary-metrics \{ grid-template-columns: repeat\(4/);
  assert.match(styles, /\.comparison-summary-primary-metric \{ grid-column: span 2/);
  assert.match(styles, /\.comparison-summary-primary-metric \.comparison-metric-pair-value b \{[^}]*font-size: 24px/);
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(handlers, /startDate: searchParams\.get\("startDate"\)/);
  assert.match(fixture, /baselineStartDate: formatDate\(addDays\(start, -dayCount\)\)/);
});

test("主播表现按单品自动加载团队并展开来源；保留稳定入口与共享表格契约", () => {
  const router = fs.readFileSync(path.join(root, "router.jsx"), "utf8");
  const detail = fs.readFileSync(path.join(root, "views", "StreamerDetailView.jsx"), "utf8");
  const page = fs.readFileSync(path.join(root, "streamer-comparison", "StreamerComparisonPage.jsx"), "utf8");
  const presentation = fs.readFileSync(path.join(root, "streamer-comparison", "presentation.js"), "utf8");
  const api = fs.readFileSync(path.join(root, "streamer-comparison", "api.js"), "utf8");
  const visualRunner = fs.readFileSync(path.join(__dirname, "..", "scripts", "verify-frontend-design.js"), "utf8");
  const schema = fs.readFileSync(path.join(comparisonRoot, "comparisonMetricSchema.js"), "utf8");
  const roster = fs.readFileSync(path.join(root, "streamers", "components", "StreamerRosterList.jsx"), "utf8");
  const dataTable = fs.readFileSync(path.join(comparisonRoot, "components", "DataTable.jsx"), "utf8");
  const liveDataView = fs.readFileSync(path.join(root, "views", "LiveDataView.jsx"), "utf8");
  const sheetContext = fs.readFileSync(path.join(root, "sheets", "sheetDomainContext.js"), "utf8");

  assert.match(router, /\/streamers\/:streamerId/);
  assert.doesNotMatch(router, /\/streamers\/:hostName/);
  assert.match(router, /\/streamer-comparison/);
  assert.match(detail, /stableStreamerId/);
  assert.match(detail, /StreamerHrDetail/);
  assert.match(fs.readFileSync(path.join(root, "streamers", "components", "StreamerHrDetail.jsx"), "utf8"), /focusStreamerId/);
  assert.doesNotMatch(detail, /ComparisonApp/);
  assert.doesNotMatch(detail, /loadHostDetailData|hostName/);
  assert.match(api, /productId: required/);
  assert.doesNotMatch(api, /roomId: required/);
  assert.match(presentation, /comparisonTable/);
  assert.match(presentation, /historyTable/);
  assert.match(presentation, /tableFilters/);
  assert.match(presentation, /defaultSort: \{ key: "sessionCount", direction: "desc" \}/);
  assert.match(presentation, /defaultSort: \{ key: "time", direction: "desc" \}/);
  assert.match(presentation, /streamer-comparison\.\$\{mode\}\.history/);
  assert.match(presentation, /metricFieldsForSource/);
  assert.match(presentation, /当前范围无场次/);
  assert.match(presentation, /breakdowns\?\.accounts/);
  assert.match(presentation, /breakdowns\?\.slots/);
  assert.match(presentation, /固定 2 小时时段/);
  assert.match(presentation, /comparisonMetrics/);
  assert.match(presentation, /metricGroupsForSource/);
  assert.match(presentation, /type: "comparison"/);
  assert.match(presentation, /主播 \/ 周期/);
  assert.match(presentation, /mode === "current"/);
  assert.match(presentation, /当前范围表现/);
  assert.match(presentation, /item\.period === "current"/);
  assert.match(presentation, /百分点/);
  assert.match(presentation, /identity_conflict/);
  assert.match(api, /mode/);
  assert.match(visualRunner, /exerciseStreamerComparison/);
  assert.match(visualRunner, /streamer-comparison-self/);
  assert.match(visualRunner, /streamerOverviewRequests/);
  assert.match(visualRunner, /extra overview or availability request/);
  assert.match(visualRunner, /fixedLeftRetained/);
  assert.match(schema, /qianchuanCostPerThousandExposure/);
  assert.match(dataTable, /buildColumnGroups/);
  assert.match(dataTable, /filterDefinitions = \[\]/);
  assert.match(dataTable, /筛选\$\{definition\.label\}/);
  assert.match(dataTable, /清空筛选/);
  assert.match(dataTable, /TableSortIcon/);
  assert.match(dataTable, /data-sort-state/);
  assert.match(dataTable, /viewBox="0 0 12 12"/);
  assert.match(dataTable, /fill-ed-primary/);
  assert.match(dataTable, /h-9 py-0 align-middle/);
  assert.match(dataTable, /flex h-9 w-full items-center gap-1 whitespace-nowrap leading-none/);
  assert.match(dataTable, /"border border-ed-border"/);
  assert.match(dataTable, /handleComparisonSortKeyDown/);
  assert.match(dataTable, /scope="colgroup"/);
  assert.match(dataTable, /左右滑动查看完整字段/);
  assert.match(dataTable, /comparisonHeaderLabels/);
  assert.match(dataTable, /data-comparison-layout/);
  assert.match(dataTable, /data-comparison-subheader/);
  assert.match(dataTable, /border-r border-ed-border px-3 py-2/);
  assert.match(presentation, /comparisonLayout: mode === "self" \? "comparison" : undefined/);
  assert.match(presentation, /comparisonLayout: mode === "self" \? "pair" : undefined/);
  assert.match(liveDataView, /identityResolvedReturnTo/);
  assert.match(liveDataView, /focusActualStreamer/);
  assert.match(sheetContext, /streamerComparisonReturnTo/);
  assert.match(roster, /streamerId\(streamer\)/);
  assert.match(page, /useStreamerPerformance/);
  assert.match(page, /performanceColumns/);
  assert.match(page, /CompetitorTaskDrawer/);
  assert.match(page, /团队经营表现/);
  assert.match(page, /保留上次成功结果/);
  assert.match(page, /PerformanceDetail/);
  assert.match(page, /PerformanceSources/);
  assert.doesNotMatch(page, /fetchStreamerAvailability|fetchStreamerComparisonOverview|开始对比|主播自比/);

});

test("共享 DataTable 只渲染一组排序图标", () => {
  const dataTable = fs.readFileSync(path.join(comparisonRoot, "components", "DataTable.jsx"), "utf8");
  const globalStyles = fs.readFileSync(path.join(root, "styles.css"), "utf8");
  const comparisonStyles = fs.readFileSync(path.join(comparisonRoot, "index.css"), "utf8");

  assert.match(dataTable, /TableSortIcon/);
  assert.match(dataTable, /data-sort-state/);
  const tableHeader = dataTable.slice(dataTable.indexOf("<thead"), dataTable.indexOf("</thead>"));
  assert.doesNotMatch(tableHeader, /GripVertical/);
  assert.doesNotMatch(tableHeader, /sort-asc|sort-desc/);
  for (const styles of [globalStyles, comparisonStyles]) {
    assert.doesNotMatch(styles, /\.sortable::after/);
    assert.doesNotMatch(styles, /\.sort-asc::after/);
    assert.doesNotMatch(styles, /\.sort-desc::after/);
  }
});

test("直播对比长页使用文档纵向滚动，不再嵌套视口高度滚动盒", () => {
  const view=fs.readFileSync(path.join(root,"views","ComparisonView.jsx"),"utf8");
  assert.match(view, /data-comparison-scroll-container/);
  assert.doesNotMatch(view, /overflow-auto|100vh|scrollContainerRef/);
});

test("所有范围筛选复用自然周期与起止日期，共享明确日期但不改变快捷口径", () => {
  const picker=source("components/DateRangeFilter.jsx");
  assert.match(picker, /\[\["naturalDay","自然日"\],\["naturalWeek","自然周"\],\["naturalMonth","自然月"\],\["custom","起止日期"\]\]/);
  assert.match(picker, /onSelect=\{range=>handleCustomApply\(range\)\}/);
  assert.match(picker, /dateRangeType: "custom"/);
  for(const file of ["streamer-comparison/StreamerComparisonPage.jsx","views/QianchuanMaterialsView.jsx"]){
    assert.match(fs.readFileSync(path.join(root,file),"utf8"), /<DateRangeFilter/);
  }
});

test("全局自定义日期复用日历浮层，不增加常驻日期行或改变旧消费者默认行为", () => {
  const global = source("components/GlobalComparisonFilters.jsx");
  const picker = source("components/DateRangeFilter.jsx");
  assert.match(global, /<DateRangeFilter/);
  assert.doesNotMatch(global, /type="date"/);
  assert.match(global, /resolvedRange=\{\{startDate:draft.startDate,endDate:draft.endDate\}\}/);
  assert.match(global, /normalizeGlobalFilters\(\{\.\.\.draft,dateRangeType:"custom"/);
  assert.match(picker, /autoApplyCustom = false/);
  assert.match(picker, /autoApplyCustom && next.startDate && next.endDate/);
  assert.match(picker, /event.key==="Escape"/);
});

test("日期控件使用独立日期范围工具，删除旧 data loader 后不影响素材页", () => {
  const filter = source("components/DateRangeFilter.jsx");
  const app = source("App.jsx");
  const streamerPage = fs.readFileSync(path.join(root, "streamer-comparison", "StreamerComparisonPage.jsx"), "utf8");
  const materialView = fs.readFileSync(path.join(root, "views", "QianchuanMaterialsView.jsx"), "utf8");

  assert.match(filter, /from "\.\.\/dateRange"/);
  assert.match(filter, /起始日期/);
  assert.match(filter, /结束日期/);
  assert.match(filter, /应用范围/);
  assert.match(filter, /结束日期不能早于起始日期/);
  assert.match(filter, /统计时间：/);
  assert.match(filter, /更多/);
  assert.doesNotMatch(filter, /variant === "compact"/);
  assert.doesNotMatch(app, /DateRangeFilter variant="compact"/);
  assert.doesNotMatch(streamerPage, /DateRangeFilter variant="compact"/);
  assert.match(materialView, /from "@\/comparison\/dateRange"/);
  assert.equal(fs.existsSync(path.join(comparisonRoot, "dataLoaders.js")), false);
});
test("live product account table explicitly connects local sort without changing shared defaults",()=>{
  const surface=source("components/ProductComparisonSurface.jsx");
  const account=source("components/AccountComparisonTable.jsx");
  assert.match(surface,/onSort=\{key=>setAccountSort/);
  assert.match(surface,/previous\.direction===\"desc\"\?\"asc\":\"desc\"/);
  assert.match(account,/sortKey=\{sortKey\}/);
  assert.match(account,/sortDirection=\{sortDirection\}/);
  assert.match(account,/onSort=\{onSort\}/);
});
