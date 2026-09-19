const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const viewFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "views",
  "QianchuanMaterialsView.jsx"
);
const materialsLibFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "qianchuan-data",
  "lib",
  "materials.js"
);
const materialsChartFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "qianchuan-data",
  "components",
  "QianchuanMaterialsChart.jsx"
);
const materialsControlsFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "qianchuan-data",
  "components",
  "QianchuanMaterialsControls.jsx"
);
const materialsTablesFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "qianchuan-data",
  "components",
  "QianchuanMaterialsTables.jsx"
);
const materialsAnalysisHookFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "qianchuan-data",
  "hooks",
  "useMaterialsAnalysis.js"
);
const materialDetailHookFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "qianchuan-data",
  "hooks",
  "useMaterialDetail.js"
);
const qianchuanDataViewFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "views",
  "QianchuanDataView.jsx"
);
const routerFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "router.jsx"
);
const sidebarFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "components",
  "Sidebar.jsx"
);
const extensionContentScriptFile = path.join(
  __dirname,
  "..",
  "extensions",
  "qianchuan-material-capture",
  "content-script.js"
);
const extensionManifestFile = path.join(
  __dirname,
  "..",
  "extensions",
  "qianchuan-material-capture",
  "manifest.json"
);
const extensionBackgroundFile = path.join(
  __dirname,
  "..",
  "extensions",
  "qianchuan-material-capture",
  "background.js"
);
const extensionPopupFile = path.join(
  __dirname,
  "..",
  "extensions",
  "qianchuan-material-capture",
  "popup.html"
);
const extensionPopupScriptFile = path.join(
  __dirname,
  "..",
  "extensions",
  "qianchuan-material-capture",
  "popup.js"
);
const extensionReadmeFile = path.join(
  __dirname,
  "..",
  "extensions",
  "qianchuan-material-capture",
  "README.md"
);
test("巨量数据模块以计划为入口并保留素材页，采集调试工具不暴露在主工作台", () => {
  const router = fs.readFileSync(routerFile, "utf8");
  const sidebar = fs.readFileSync(sidebarFile, "utf8");

  assert.match(router, /QianchuanMaterialsView/);
  assert.match(router, /QianchuanMaterialDetailView/);
  assert.match(router, /\/qianchuan-materials/);
  assert.match(router, /\/qianchuan-materials\/live-room/);
  assert.match(router, /\/qianchuan-materials\/material/);
  assert.match(sidebar, /数据中心/);
  assert.match(sidebar, /navSections/);
  const dataCenterIndex = sidebar.indexOf('label: "数据中心"');
  const liveDataIndex = sidebar.indexOf('to: "/live-data"', dataCenterIndex);
  const plansIndex = sidebar.indexOf('to: "/qianchuan-plans"', liveDataIndex);
  assert.ok(dataCenterIndex >= 0 && liveDataIndex > dataCenterIndex);
  assert.ok(plansIndex > liveDataIndex);
  assert.doesNotMatch(sidebar, /to: "\/qianchuan-data", label: "千川数据"/);
  assert.match(sidebar, /巨量数据/);
  assert.match(sidebar, /label: "巨量数据"/);
  assert.match(sidebar, /icon: Megaphone/);
  assert.match(router, /QianchuanPlansView/);
  assert.doesNotMatch(router, /\/data-center/);
  assert.doesNotMatch(sidebar, /to: "\/data-center"/);
  assert.doesNotMatch(router, /CaptureExecutorsView/);
  assert.doesNotMatch(router, /\/capture-executors/);
  assert.doesNotMatch(sidebar, /采集执行器/);
  assert.doesNotMatch(sidebar, /PlugZap/);
  assert.doesNotMatch(router, /CaptureLabView/);
  assert.doesNotMatch(router, /\/capture-lab/);
  assert.doesNotMatch(sidebar, /采集实验台/);
  assert.doesNotMatch(sidebar, /FlaskConical/);
  assert.doesNotMatch(sidebar, /\/qianchuan-materials".*level:\s*1/);
});

test("千川素材数据页按直播间、账号和数据层展示素材分析页", () => {
  const view = fs.readFileSync(viewFile, "utf8");
  const materialsLib = fs.readFileSync(materialsLibFile, "utf8");
  const materialsChart = fs.readFileSync(materialsChartFile, "utf8");
  const materialsControls = fs.readFileSync(materialsControlsFile, "utf8");
  const materialsTables = fs.readFileSync(materialsTablesFile, "utf8");
  const materialsAnalysisHook = fs.readFileSync(materialsAnalysisHookFile, "utf8");
  const materialDetailHook = fs.readFileSync(materialDetailHookFile, "utf8");
  const dataTable = fs.readFileSync(
    path.join(
      __dirname,
      "..",
      "frontend",
      "dashboard",
      "src",
      "comparison",
      "components",
      "DataTable.jsx"
    ),
    "utf8"
  );

  assert.match(view, /from "@\/qianchuan-data\/lib\/materials"/);
  assert.match(view, /from "@\/qianchuan-data\/components\/QianchuanMaterialsChart"/);
  assert.match(view, /from "@\/qianchuan-data\/components\/QianchuanMaterialsControls"/);
  assert.match(view, /from "@\/qianchuan-data\/components\/QianchuanMaterialsTables"/);
  assert.match(view, /from "@\/qianchuan-data\/hooks\/useMaterialsAnalysis"/);
  assert.match(view, /from "@\/qianchuan-data\/hooks\/useMaterialDetail"/);
  assert.match(materialsAnalysisHook, /export function useQianchuanMaterialsAnalysis/);
  assert.match(materialsAnalysisHook, /\/api\/qianchuan-materials\/assets/);
  assert.match(materialsAnalysisHook, /setSelectedRoom\(roomOptions\[0\]\)/);
  assert.match(materialsAnalysisHook, /setSelectedAccount\(accountOptions\[0\]\)/);
  assert.match(materialDetailHook, /export function useQianchuanMaterialDetail/);
  assert.match(materialDetailHook, /\/api\/qianchuan-materials\/assets/);
  assert.match(materialDetailHook, /item\.assetKey === assetKey/);
  assert.match(materialsControls, /export function FilterSelect/);
  assert.match(materialsControls, /export function SegmentedControl/);
  assert.match(materialsControls, /export function GranularitySelect/);
  assert.match(materialsControls, /export function MetricCell/);
  assert.match(materialsTables, /export function AssetTable/);
  assert.match(view, /判断千川素材资产池是否健康/);
  assert.match(view, /直播间画面和 AIGC 按账号级汇总看，视频进入素材明细/);
  assert.match(view, /分层总览/);
  assert.match(view, /三行对应千川素材页三个 tab 汇总/);
  assert.match(view, /素材资产表/);
  assert.match(view, /DateRangeFilter/);
  assert.match(view, /getDefaultDateRangeParams/);
  assert.match(view, /resolveDateRange/);
  assert.match(view, /数据层/);
  assert.match(view, /整体/);
  assert.doesNotMatch(view, /\/api\/qianchuan-materials\/assets/);
  assert.match(view, /fromDate/);
  assert.match(view, /toDate/);
  assert.match(view, /selectedRoom/);
  assert.match(view, /selectedAccount/);
  assert.match(view, /tabType/);
  assert.doesNotMatch(view, /const loadAnalysis/);
  assert.doesNotMatch(view, /const loadAsset/);
  assert.match(materialsChart, /RechartsLineChart/);
  assert.match(materialsChart, /compactAxisValue/);
  assert.match(materialsChart, /numberOrZero/);
  assert.match(view, /区间趋势/);
  assert.match(view, /TREND_GRANULARITY_OPTIONS/);
  assert.match(materialsLib, /TREND_GRANULARITY_OPTIONS/);
  assert.match(materialsLib, /30分钟粒度/);
  assert.match(materialsLib, /1小时粒度/);
  assert.match(view, /GranularitySelect/);
  assert.match(view, /trendGranularity/);
  assert.match(materialsLib, /消耗\(元\)/);
  assert.match(materialsLib, /支付 ROI/);
  assert.match(view, /横坐标为抓取时间；展示每个区间新增表现/);
  assert.match(view, /buildTrendRows/);
  assert.match(materialsLib, /buildTrendRows/);
  assert.match(materialsLib, /captureBucketKey/);
  assert.match(materialsLib, /liveRoomSpend/);
  assert.match(materialsLib, /videoSpend/);
  assert.match(materialsLib, /aigcSpend/);
  assert.match(materialsTables, /DataTable/);
  assert.match(materialsTables, /getSubRows/);
  assert.match(materialsTables, /historyRows/);
  assert.match(materialsTables, /assetHistoryToTableRows/);
  assert.doesNotMatch(view, /assetHistoryToTableRows/);
  assert.match(view, /QianchuanMaterialDetailView/);
  assert.match(fs.readFileSync(routerFile, "utf8"), /\/qianchuan-materials\/live-room/);
  assert.match(fs.readFileSync(routerFile, "utf8"), /\/qianchuan-materials\/material/);
  assert.match(view, /DETAIL_GRANULARITY_OPTIONS/);
  assert.match(materialsLib, /DETAIL_GRANULARITY_OPTIONS/);
  assert.match(materialsLib, /每30分钟/);
  assert.match(materialsLib, /每60分钟/);
  assert.match(materialsLib, /每日/);
  assert.match(view, /buildDetailRows/);
  assert.match(materialsLib, /buildDetailRows/);
  assert.match(view, /AssetDetailTable/);
  assert.match(materialsTables, /buildDetailTableColumns/);
  assert.match(view, /showBreakdown=\{false\}/);
  assert.match(view, /区间趋势/);
  assert.match(materialsTables, /千川明细/);
  assert.match(materialsTables, /qianchuan-materials\.video-assets/);
  assert.match(materialsTables, /qianchuan-materials\.live-room-assets/);
  assert.match(materialsTables, /qianchuan-materials\.detail/);
  assert.match(view, /直播间画面不进入素材明细/);
  assert.match(view, /当前判断/);
  assert.match(view, /花费集中/);
  assert.match(view, /AIGC素材/);
  assert.match(view, /父行显示最新累计/);
  assert.match(materialsTables, /30分钟数据/);
  assert.match(materialsTables, /账号级页面资产/);
  assert.doesNotMatch(view, /AssetDrawer/);
  assert.match(view, /直播间画面/);
  assert.match(view, /视频素材/);
  assert.match(materialsTables, /成交金额占比/);
  assert.match(materialsTables, /消耗占比/);
  assert.match(materialsTables, /客单价/);
  assert.match(materialsTables, /成交订单成本/);
  assert.match(materialsTables, /千次展现成交金额/);
  assert.match(materialsTables, /千次展现成交订单/);
  assert.doesNotMatch(view, /min-w-\[1760px\]/);
  assert.doesNotMatch(view, /消耗口径/);
  assert.doesNotMatch(view, /SPEND_SCOPE_OPTIONS/);
  assert.doesNotMatch(view, /TrendSpendScopeToggle/);
  assert.doesNotMatch(view, /trendMetricValue/);
  assert.doesNotMatch(view, /半小时消耗\(元\)/);
  assert.doesNotMatch(view, /半小时支付 ROI/);
  assert.doesNotMatch(view, /增量消耗|增量成交|增量 ROI|增量展现|增量点击|增量订单/);
  assert.doesNotMatch(view, /label: "整体消耗\(元\)"/);
  assert.doesNotMatch(view, /label: "整体支付ROI"/);
  assert.doesNotMatch(view, /allLabel="全部直播间"/);
  assert.doesNotMatch(view, /allLabel="全部账号"/);
  assert.doesNotMatch(view, /\/api\/qianchuan-materials\/tasks/);
  assert.doesNotMatch(view, /补采当前场次/);
  assert.doesNotMatch(view, /生成补采任务/);
  assert.doesNotMatch(view, /当前直播间暂无千川数据单/);
  assert.doesNotMatch(view, /\/api\/capture\/tasks\/material/);
  assert.doesNotMatch(view, /window\.prompt/);
  assert.doesNotMatch(view, /configureCurrentLink/);
  assert.doesNotMatch(view, /\/api\/qianchuan-materials\/links/);
  assert.doesNotMatch(view, /复制 token/);
  assert.doesNotMatch(view, /sendTaskToExtension/);
  assert.doesNotMatch(view, /window\.open/);
  const visualUi = [view, materialsChart, materialsControls, materialsTables, materialsLib, dataTable].join("\n");
  assert.match(materialsTables, /missingHalfHourIntervalCount/);
  assert.match(materialsTables, /缺.*30分钟明细/);
  assert.match(materialsTables, /fixed: true/);
  assert.match(materialsTables, /hideable: false/);
  assert.match(materialsTables, /fixedLocked: true/);
  assert.match(materialsTables, /width: 156,[\s\S]*truncate: false/);
  assert.match(dataTable, /lockedFixed/);
  assert.match(dataTable, /disabled=\{fixedLocked \|\| col.pinDisabled\}/);
  assert.match(materialsAnalysisHook, /useState\(true\)/);
  assert.match(materialDetailHook, /useState\(true\)/);
  assert.doesNotMatch(
    materialsAnalysisHook,
    /catch \(err\) \{[\s\S]{0,180}set(?:Analysis|OptionAssets)/
  );
  assert.match(
    materialsAnalysisHook,
    /setLoading\(true\);\s*setNotice\(""\);/
  );
  assert.doesNotMatch(materialDetailHook, /catch \(err\) \{[\s\S]{0,120}setAsset/);
  assert.match(materialsTables, /getSubRows/);
  assert.match(materialsTables, /onEmptyAction/);
  assert.match(view, /刷新导入结果/);
  assert.match(view, /loading && hasAnalysisData/);
  assert.match(materialsChart, /rgb\(var\(--ed-/);
  assert.doesNotMatch(materialsChart, /#[0-9a-f]{3,8}/i);
  assert.doesNotMatch(
    visualUi,
    /rgba|tracking-|rounded-xl|bg-white|text-white|(?:bg|text|border|ring)-(?:red|emerald|green|yellow|amber|orange|blue|teal|gray|slate)-\d+/
  );
  assert.match(materialsTables, /tableId=/);
  assert.match(materialsTables, /historyRows/);
  assert.match(materialsTables, /30分钟数据/);
  assert.match(view, /aria-busy/);
  assert.match(view, /role="status"/);
});

test("千川素材前端数据工具按粒度聚合趋势和明细", async () => {
  const {
    buildDetailRows,
    buildTrendRows,
    summarizeAssets,
  } = await import(pathToFileURL(materialsLibFile).href);

  const trendRows = buildTrendRows(
    [
      {
        capturedAt: "2026-07-03T10:05:00.000Z",
        tabType: "live_room",
        spend: 10,
        revenue: 50,
        orders: 1,
        impressions: 100,
        clicks: 20,
      },
      {
        capturedAt: "2026-07-03T10:35:00.000Z",
        tabType: "video",
        spend: 20,
        revenue: 70,
        orders: 2,
        impressions: 200,
        clicks: 30,
      },
      {
        capturedAt: "2026-07-03T11:05:00.000Z",
        tabType: "aigc",
        spend: 5,
        revenue: 0,
        orders: 0,
        impressions: 50,
        clicks: 5,
      },
    ],
    "1h"
  );

  assert.equal(trendRows.length, 2);
  assert.equal(trendRows[0].spend, 30);
  assert.equal(trendRows[0].revenue, 120);
  assert.equal(trendRows[0].payRoi, 4);
  assert.equal(trendRows[0].liveRoomSpend, 10);
  assert.equal(trendRows[0].videoSpend, 20);
  assert.equal(trendRows[1].aigcSpend, 5);

  const detailRows = buildDetailRows(
    [
      {
        capturedAt: "2026-07-03T10:05:00.000Z",
        interval: { spend: 10, revenue: 40, orders: 2, impressions: 100, clicks: 20 },
      },
      {
        capturedAt: "2026-07-03T10:35:00.000Z",
        interval: { spend: 5, revenue: 20, orders: 1, impressions: 50, clicks: 10 },
      },
    ],
    "60m"
  );

  assert.equal(detailRows.length, 1);
  assert.equal(detailRows[0].spend, 15);
  assert.equal(detailRows[0].revenue, 60);
  assert.equal(detailRows[0].orders, 3);
  assert.equal(detailRows[0].averageOrderValue, 20);
  assert.equal(detailRows[0].costPerOrder, 5);

  const summary = summarizeAssets([
    { status: "effective", latest: { spend: 15, revenue: 90, orders: 3 } },
    { status: "waste", latest: { spend: 5, revenue: 0, orders: 0 } },
  ]);

  assert.equal(summary.totalAssets, 2);
  assert.equal(summary.effectiveAssets, 1);
  assert.equal(summary.wasteAssets, 1);
  assert.equal(summary.totalSpend, 20);
  assert.equal(summary.totalRevenue, 90);
  assert.equal(summary.payRoi, 4.5);
});

test("千川数据页不再承载过时的千川账号链接配置", () => {
  const view = fs.readFileSync(qianchuanDataViewFile, "utf8");

  assert.doesNotMatch(view, /千川账号链接配置/);
  assert.doesNotMatch(view, /直播间 \+ 账号/);
  assert.doesNotMatch(view, /指定 adId/);
  assert.doesNotMatch(view, /buildLinkRows/);
  assert.doesNotMatch(view, /\/api\/qianchuan-materials\/tasks/);
  assert.doesNotMatch(view, /\/api\/qianchuan-materials\/links/);
  assert.doesNotMatch(view, /qianchuan\.jinritemai\.com\/uni-prom\/detail/);
});

test("千川素材插件按真实表格固定列位精确抽取", () => {
  const contentScript = [
    fs.readFileSync(extensionContentScriptFile, "utf8"),
    fs.readFileSync(path.join(path.dirname(extensionContentScriptFile), "capture-lab-page-adapter.js"), "utf8"),
  ].join("\n");

  assert.match(contentScript, /MATERIAL_COLUMNS/);
  assert.match(contentScript, /aigc:\s*\["AIGC"\]/);
  assert.match(contentScript, /OPTIONAL_MATERIAL_TABS/);
  assert.doesNotMatch(contentScript, /MATERIAL_COLUMNS\.aigc\s*=\s*MATERIAL_COLUMNS\.video/);
  assert.match(contentScript, /video:\s*\{/);
  assert.match(contentScript, /video:[\s\S]*materialInfo:\s*0/);
  assert.match(contentScript, /video:[\s\S]*impressions:\s*9/);
  assert.match(contentScript, /video:[\s\S]*revenueShare:\s*15/);
  assert.match(contentScript, /video:[\s\S]*spend:\s*16/);
  assert.match(contentScript, /video:[\s\S]*spendShare:\s*17/);
  assert.match(contentScript, /video:[\s\S]*payRoi:\s*19/);
  assert.match(contentScript, /video:[\s\S]*costPerOrder:\s*20/);
  assert.match(contentScript, /video:[\s\S]*netRoi:\s*29/);
  assert.match(contentScript, /video:[\s\S]*oneHourRefundRate:\s*34/);
  assert.match(contentScript, /live_room:\s*\{/);
  assert.match(contentScript, /live_room:[\s\S]*impressions:\s*2/);
  assert.match(contentScript, /live_room:[\s\S]*revenueShare:\s*8/);
  assert.match(contentScript, /live_room:[\s\S]*spend:\s*9/);
  assert.match(contentScript, /aigc:\s*\{/);
  assert.match(contentScript, /aigc:[\s\S]*materialInfo:\s*1/);
  assert.match(contentScript, /aigc:[\s\S]*createdAt:\s*2/);
  assert.match(contentScript, /aigc:[\s\S]*spend:\s*10/);
  assert.match(contentScript, /aigc:[\s\S]*oneHourRefundRate:\s*28/);
  assert.match(contentScript, /materialInfoIndex/);
  assert.doesNotMatch(contentScript, /REQUIRED_COLUMN_COUNT/);
  assert.match(contentScript, /recordFromMaterialCells/);
  assert.match(contentScript, /recordFromVideoCells/);
  assert.match(contentScript, /recordFromLiveRoomCells/);
  assert.match(contentScript, /liveRoomMaterialInfo/);
  assert.match(contentScript, /collectTableFragmentRows/);
  assert.match(contentScript, /source:\s*"table_fragments"/);
  assert.doesNotMatch(contentScript, /\.filter\(\(text\)\s*=>\s*text\s*!==\s*""\)/);
  assert.match(contentScript, /\.filter\(\(row\)\s*=>\s*row\.cells\.some\(Boolean\)\)/);
  assert.doesNotMatch(contentScript, /collectVisibleMaterialRecords/);
  assert.doesNotMatch(contentScript, /source:\s*"visible_text"/);
  assert.match(contentScript, /generated_from_live_room/);
  assert.match(contentScript, /live_room:\$\{hashText/);
  assert.match(contentScript, /素材\\s\*ID/);
  assert.match(contentScript, /collectAllMaterialPages/);
  assert.match(contentScript, /function tabSummaryLabelIndex/);
  assert.match(contentScript, /AIGC动态创意\.\*素材集合/);
  assert.match(contentScript, /function isSummaryOnlyMaterialTab/);
  assert.match(contentScript, /isSummaryOnlyMaterialTab\(tabType\)/);
  assert.match(contentScript, /source:\s*"summary_only"/);
  assert.match(contentScript, /stopReason:\s*"summary_only_tab"/);
  assert.match(contentScript, /function aigcTotalItemsFromBanners/);
  assert.match(contentScript, /提升在投素材数\\s\*\(\\d\+\)\\s\*条/);
  assert.match(contentScript, /function summaryMetricColumnsFromCells/);
  assert.match(contentScript, /firstSummaryMetricIndex/);
  assert.match(contentScript, /MATERIAL_TABLE_STABLE_ATTEMPTS/);
  assert.match(contentScript, /MATERIAL_TABLE_STABLE_INTERVAL_MS/);
  assert.match(contentScript, /function materialTableStableSignature/);
  assert.match(contentScript, /signature && signature === previousSignature/);
  assert.match(contentScript, /impressions:\s*start/);
  assert.match(contentScript, /revenue:\s*start \+ 5/);
  assert.match(contentScript, /spend:\s*start \+ 7/);
  assert.match(contentScript, /payRoi:\s*start \+ 10/);
  assert.doesNotMatch(
    contentScript,
    /recordWithMetricCells\([\s\S]*title: label,[\s\S]*\},\s*0,\s*columns/
  );
  assert.match(contentScript, /pageScope:\s*"all_pages"/);
  assert.match(contentScript, /sortBy:\s*"current_table_order"/);
  assert.doesNotMatch(contentScript, /findTableHeaderByText/);
  assert.doesNotMatch(contentScript, /clickTableHeader/);
  assert.doesNotMatch(contentScript, /clickByText\(\["整体消耗", "消耗", "千川消耗"\]\)/);
  assert.doesNotMatch(contentScript, /hasSavableMaterialRecord/);
  assert.doesNotMatch(contentScript, /scoreHeaders/);
});

test("千川素材插件只在千川推广详情页自动触发", () => {
  const contentScript = [
    fs.readFileSync(path.join(path.dirname(extensionContentScriptFile), "content-page-state.js"), "utf8"),
    fs.readFileSync(extensionContentScriptFile, "utf8"),
  ].join("\n");
  const manifest = fs.readFileSync(extensionManifestFile, "utf8");

  assert.match(contentScript, /hostname === "qianchuan\.jinritemai\.com"/);
  assert.match(contentScript, /pathname\.startsWith\("\/uni-prom\/detail"\)/);
  assert.match(contentScript, /pageMatchesTask/);
  assert.match(contentScript, /EXECUTOR_CLAIM_TASK/);
  assert.match(contentScript, /EXECUTOR_UPLOAD_TASK/);
  assert.match(contentScript, /EXECUTOR_FAIL_TASK/);
  assert.match(contentScript, /HEARTBEAT_INTERVAL_MS\s*=\s*60\s*\*\s*1000/);
  assert.match(
    contentScript,
    /AUTO_CAPTURE_INTERVAL_MS\s*=\s*60\s*\*\s*60\s*\*\s*1000/
  );
  assert.match(contentScript, /setInterval\([\s\S]*HEARTBEAT_INTERVAL_MS/);
  assert.doesNotMatch(contentScript, /wait\([^)]*\)\.then\(runPendingCapture\)/);
  assert.doesNotMatch(contentScript, /runPendingCapture\(\)\.catch/);
  assert.doesNotMatch(contentScript, /},\s*15000\)/);
  assert.doesNotMatch(contentScript, /hostname\.includes\("jinritemai\.com"\)/);
  assert.doesNotMatch(manifest, /\*\.jinritemai\.com/);
});

test("千川素材插件提供页面采集执行器并按 profile 直传业务模块", () => {
  const contentScript = [
    fs.readFileSync(extensionContentScriptFile, "utf8"),
    fs.readFileSync(path.join(path.dirname(extensionContentScriptFile), "capture-lab-page-adapter.js"), "utf8"),
  ].join("\n");
  const background = [
    fs.readFileSync(extensionBackgroundFile, "utf8"),
    fs.readFileSync(path.join(path.dirname(extensionBackgroundFile), "capture-execution-queue-controller.js"), "utf8"),
    fs.readFileSync(path.join(path.dirname(extensionBackgroundFile), "live-dashboard-bridge-controller.js"), "utf8"),
    fs.readFileSync(path.join(path.dirname(extensionBackgroundFile), "live-dashboard-auto-submission-controller.js"), "utf8"),
    fs.readFileSync(path.join(path.dirname(extensionBackgroundFile), "capture-page-controller.js"), "utf8"),
    fs.readFileSync(path.join(path.dirname(extensionBackgroundFile), "capture-upload-controller.js"), "utf8"),
    fs.readFileSync(path.join(path.dirname(extensionBackgroundFile), "browser-capture-controller.js"), "utf8"),
    fs.readFileSync(path.join(path.dirname(extensionBackgroundFile), "capture-lab-scheduler-controller.js"), "utf8"),
  ].join("\n");
  const captureJobQueue = fs.readFileSync(
    path.join(path.dirname(extensionBackgroundFile), "capture-job-queue.js"),
    "utf8"
  );
  const manifest = fs.readFileSync(extensionManifestFile, "utf8");
  const popup = fs.readFileSync(extensionPopupFile, "utf8");
  const popupScript = fs.readFileSync(extensionPopupScriptFile, "utf8");
  assert.match(contentScript, /runCaptureLab/);
  assert.match(contentScript, /FORMAL_CAPTURE_UPLOAD/);
  assert.doesNotMatch(contentScript, /CAPTURE_LAB_UPLOAD/);
  assert.match(contentScript, /CAPTURE_LAB_RUN_ONCE/);
  assert.match(contentScript, /CAPTURE_LAB_RUN_SCHEDULED/);
  assert.match(contentScript, /AUTO_CAPTURE_INTERVAL_MS\s*=\s*60\s*\*\s*60\s*\*\s*1000/);
  assert.match(contentScript, /triggerType:\s*"scheduled"/);
  assert.doesNotMatch(contentScript, /labStartTimer\s*=\s*window\.setTimeout/);
  assert.doesNotMatch(contentScript, /labIntervalTimer\s*=\s*window\.setInterval/);
  assert.doesNotMatch(contentScript, /CAPTURE_LAB_START/);
  assert.doesNotMatch(contentScript, /CAPTURE_LAB_STOP/);
  assert.doesNotMatch(contentScript, /triggerType:\s*"initial"/);
  assert.match(contentScript, /tab_capture_partial/);
  assert.match(contentScript, /const hasTabData = records\.length > 0 \|\| Boolean\(captured\.tabSummary\)/);
  assert.match(contentScript, /status:\s*hasTabData\s*\?\s*"succeeded"\s*:\s*optionalTab\s*\?\s*"empty"\s*:\s*"failed"/);
  assert.match(contentScript, /emptyTabs/);
  assert.match(contentScript, /skippedTabs/);
  assert.match(contentScript, /failedTabs/);
  assert.match(contentScript, /已跳过/);
  assert.match(contentScript, /hasCapturedData = tabResults\.some/);
  assert.match(contentScript, /runStatus\s*=\s*hasCapturedData\s*\?\s*"succeeded"\s*:\s*"failed"/);
  assert.match(contentScript, /function materialTabEmptyMessage/);
  assert.match(contentScript, /\$\{label\}没有识别到汇总行或素材表格/);
  assert.match(contentScript, /function reloadPageAfterCapture/);
  assert.match(contentScript, /window\.location\.reload\(\)/);
  assert.match(contentScript, /afterSuccess:\s*\(\)\s*=>/);
  assert.match(contentScript, /千川大屏截图已上传，页面即将刷新以恢复下次采集入口/);
  assert.match(contentScript, /千川页面全屏按钮未生效/);
  assert.match(contentScript, /已停止截图/);
  assert.match(contentScript, /formal_capture_upload_failed/);
  assert.match(contentScript, /截图已保存本地，但上传\/归档失败/);
  assert.match(contentScript, /screenshotSavedLocally:\s*true/);
  assert.match(contentScript, /function isDisabledPaginationControl/);
  assert.match(contentScript, /no_next_page_control/);
  assert.match(contentScript, /clicked_next_but_page_number_unchanged/);
  assert.match(contentScript, /duplicated_page_signature/);
  assert.match(contentScript, /stopReason:\s*table\.meta\.stopReason/);
  assert.doesNotMatch(contentScript, /strategy:\s*"page-fullscreen-failed"/);
  assert.match(manifest, /"alarms"/);
  assert.match(background, /function alarmApi/);
  assert.match(background, /function requireAlarmApi/);
  assert.match(background, /当前插件没有 alarms 权限/);
  assert.match(background, /alarms\.create/);
  assert.match(background, /alarmApi\(\)\?\.onAlarm\?\.addListener/);
  assert.match(background, /nextScheduledCaptureTime/);
  assert.match(background, /scheduleMode/);
  assert.match(background, /half_hourly/);
  assert.match(background, /CAPTURE_LAB_START/);
  assert.match(background, /CAPTURE_LAB_STOP/);
  assert.match(background, /CAPTURE_LAB_RUN_SCHEDULED/);
  assert.match(background, /function enqueueCaptureExecutorJob/);
  assert.match(background, /captureExecutorQueueState/);
  assert.match(background, /function activateCaptureTab/);
  assert.match(background, /chrome\.tabs\.update\(tab\.id,\s*\{\s*active:\s*true\s*\}\)/);
  assert.match(background, /chrome\.windows\.update\(tab\.windowId,\s*\{\s*focused:\s*true\s*\}\)/);
  assert.match(background, /function isScreenshotProfile/);
  assert.match(background, /SCREENSHOT_PROFILE_IDS/);
  assert.match(background, /isScreenshotProfile\(config\.profileId\)\s*\?\s*tab\s*:\s*await activateCaptureTab/);
  assert.match(background, /function captureExecutorGapMs/);
  assert.match(background, /HEAVY_CAPTURE_EXECUTOR_GAP_MS/);
  assert.match(
    background,
    /enqueueCaptureExecutorJob\([\s\S]*"scheduled-capture"[\s\S]*runScheduledCaptureLab\(\)/
  );
  assert.match(
    background,
    /enqueueCaptureExecutorJob\([\s\S]*"manual-capture"[\s\S]*runCaptureLabExecutorOnce/
  );
  assert.match(background, /function captureScreenshotWithQueue/);
  assert.match(background, /function isInternalCaptureScreenshotRequest/);
  assert.match(background, /function assertCaptureScope/);
  assert.match(background, /缺少直播间绑定/);
  assert.match(background, /缺少账号绑定/);
  assert.match(background, /assertCaptureScope\(captureScreenshotScope\(input\), "截图采集"\)/);
  assert.match(background, /assertCaptureScope\(captureScope\(input\), "采集上传"\)/);
  assert.doesNotMatch(background, /未知直播间/);
  assert.doesNotMatch(background, /未知账号/);
  assert.match(background, /return captureJobQueue\.isInternalScreenshotRequest\(input\)/);
  assert.match(captureJobQueue, /activeJob\?\.executorInstanceId === executorInstanceId/);
  assert.match(background, /return captureScreenshotToLocal\(sender, input\)/);
  assert.match(manifest, /"debugger"/);
  assert.match(background, /DEBUGGER_PROTOCOL_VERSION/);
  assert.match(background, /function attachDebugger/);
  assert.match(background, /function detachDebugger/);
  assert.match(background, /function sendDebuggerCommand/);
  assert.match(background, /function captureTabWithDebugger/);
  assert.match(background, /Page\.captureScreenshot/);
  assert.match(background, /captureEngine:\s*"cdp-debugger"/);
  assert.match(background, /backgroundCapture:\s*true/);
  assert.match(background, /captureTabWithDebugger\(tab\.id\)/);
  assert.match(background, /function setActiveCaptureExecutorStep/);
  assert.match(
    background,
    /enqueueCaptureExecutorJob\([\s\S]*"screenshot-capture"[\s\S]*captureScreenshotToLocal/
  );
  assert.match(background, /DEFAULT_CAPTURE_LAB_INTERVAL_MS\s*=\s*30 \* 60 \* 1000/);
  assert.match(background, /DEFAULT_CAPTURE_SCHEDULE_MODE\s*=\s*"half_hourly"/);
  assert.match(background, /await wait\(captureExecutorGapMs\(executor\.profileId\)\)/);
  assert.match(background, /restoredActiveTabId:\s*null/);
  assert.match(background, /CAPTURE_LAB_EXECUTORS_KEY/);
  assert.match(background, /captureLabExecutors/);
  assert.match(background, /scheduleRooms/);
  assert.match(background, /function loadBindingCatalog/);
  assert.match(background, /requestJson\("\/api\/browser-sessions\/binding-catalog",\s*\{\s*method: "POST",\s*body: \{ deviceId: workstation\.id, deviceCredential: workstation\.credential \}/);
  assert.match(background, /await loadBindingCatalog\(\)/);
  assert.doesNotMatch(background, /\/api\/schedules\/(?:rooms|accounts)/);
  assert.doesNotMatch(background, /requestScheduleOptions/);
  assert.match(background, /const \{ rooms: scheduleRooms, accounts: liveAccounts \} = await loadBindingCatalog\(\)/);
  assert.match(contentScript, /accountNames/);
  assert.match(background, /executorInstanceId/);
  assert.match(background, /PAGE_STATE_TIMEOUT_MS/);
  assert.match(background, /页面脚本状态检测超时/);
  assert.match(background, /dedupeCaptureLabExecutors/);
  assert.match(background, /sameCaptureLabExecutorTarget/);
  assert.match(background, /function sameNonEmptySearchParam/);
  assert.match(background, /LiveDashboardPageScope\?\.sameQianchuanDashboardUrl/);
  assert.match(background, /executorInCurrentTab && liveDashboardExecutorMatchesPage/);
  assert.match(background, /syncLiveDashboardExecutorRuntimeTarget/);
  assert.doesNotMatch(background, /const keys = \["live_room_id", "live_app_id"\]/);
  assert.match(popupScript, /function sameNonEmptySearchParam/);
  assert.match(popupScript, /LiveDashboardPageScope\?\.sameQianchuanDashboardUrl/);
  assert.doesNotMatch(popupScript, /const keys = \["live_room_id", "live_app_id"\]/);
  assert.match(background, /meaningfulCaptureLabExecutorName/);
  assert.match(background, /capture_lab_no_tab/);
  assert.match(background, /capture_lab_tab_failed/);
  assert.match(background, /capture_lab_tab_unreachable/);
  assert.match(popupScript, /intervalMs:\s*labIntervalMs\(\)/);
  assert.match(background, /FORMAL_CAPTURE_UPLOAD/);
  assert.doesNotMatch(background, /\/api\/live-data-sheets\/auto-upload/);
  assert.match(background, /LIVE_DASHBOARD_FINALIZE_ALARM_NAME/);
  assert.doesNotMatch(background, /\/api\/qianchuan-data-sheets\/auto-upload/);
  assert.match(background, /\/api\/qianchuan-materials\/import/);  assert.match(manifest, /页面采集执行器/);
  assert.match(popup, /当前页采集/);
  assert.match(popup, /添加或调整素材采集/);
  assert.match(popup, /数据连接和提交在页面右侧抽屉维护/);
  assert.match(popup, /id="captureLabSchedule"/);
  assert.match(popup, /id="labExecutorName"[\s\S]*readonly/);
  assert.match(popup, /id="labRoomName"/);
  assert.match(popup, /<select id="labRoomName">/);
  assert.doesNotMatch(popup, /list="labRoomOptions"/);
  assert.doesNotMatch(popup, /<datalist id="labRoomOptions">/);
  assert.match(popup, /id="labAccountName"/);
  assert.match(popup, /<select id="labAccountName">/);
  assert.doesNotMatch(popup, /<option value="大号">/);
  assert.doesNotMatch(popup, /<option value="小号">/);
  assert.match(popup, /id="labIncludeAigc"/);
  assert.match(popup, /采集直播间画面、视频素材和 AIGC/);
  assert.match(popup, /id="labScheduleMode"/);
  assert.match(popup, /<option value="half_hourly">每半小时 · 00\/30 分<\/option>[\s\S]*<option value="hourly">每小时 · 整点 00 分<\/option>/);
  assert.match(popup, /每小时 · 整点 00 分/);
  assert.match(popup, /每半小时 · 00\/30 分/);
  assert.match(popup, /id="labRegisterButton"/);
  assert.match(popup, /保存当前素材页/);
  assert.match(popupScript, /renderCaptureLabSchedule/);
  assert.match(popupScript, /selectedProfileTabs\(profileId/);
  assert.match(popupScript, /\["live_room",\s*"video",\s*"aigc"\]/);
  assert.match(popupScript, /selectedProfileTabs\(profileId\)/);
  assert.match(popupScript, /requireScopeInput/);
  assert.match(popupScript, /requireExecutorScope/);
  assert.match(popupScript, /scheduleRooms/);
  assert.match(popupScript, /function renderScheduleAccountOptions/);
  assert.match(popupScript, /accountNames/);
  assert.match(popupScript, /function autoExecutorName/);
  assert.match(popupScript, /updateExecutorNamePreview/);
  assert.match(popupScript, /直播间不在系统排班直播间中/);
  assert.match(popupScript, /currentCaptureLabExecutors/);
  assert.match(contentScript, /function liveDashboardAccountOptions\(selectedSource = null\)/);
  assert.match(contentScript, /function liveDashboardAccountRoomNames/);
  assert.doesNotMatch(contentScript, /function liveDashboardAccountOptionsForRoom/);
  assert.match(contentScript, /accountNames/);
  assert.doesNotMatch(contentScript, /liveDashboardSourceDraft\.accountName \|\| "大号"/);
  assert.match(popupScript, /data-remove-instance/);
  assert.match(popupScript, /detectProfileIdForUrl/);
  assert.match(popupScript, /syncProfileFromCurrentTab/);
  assert.match(popupScript, /initializeActiveTabProfile/);
  assert.match(popupScript, /renderProfileOptions\(response\.captureProfiles \|\| \[\], detectedProfileId\)/);
  assert.match(popupScript, /RUNTIME_MESSAGE_TIMEOUT_MS/);
  assert.match(popupScript, /CAPTURE_RUN_MESSAGE_TIMEOUT_MS/);
  assert.match(popupScript, /timeoutMs:\s*CAPTURE_RUN_MESSAGE_TIMEOUT_MS/);
  assert.match(popupScript, /插件后台响应超时/);
  assert.match(popupScript, /renderCaptureLabScheduleError/);
  assert.match(popupScript, /移除注册/);
  assert.match(popupScript, /不会再定时采集该网页/);
  assert.match(background, /脚本在线/);
  assert.match(background, /注入失败/);
  assert.match(popupScript, /formatNextNaturalRun/);
  assert.match(popupScript, /每小时整点 00 分触发/);
  assert.match(popupScript, /每半小时触发：00 分和 30 分/);
  assert.match(popupScript, /scheduleMode:\s*labScheduleMode\(\)/);
  assert.match(popupScript, /currentCaptureExecutorQueue/);
  assert.match(popupScript, /queueStatusLabel/);
  assert.match(popupScript, /空闲 · 顺序执行/);
  assert.match(popupScript, /执行中：/);
  assert.match(background, /按自然刻度抓取/);
  assert.match(background, /function captureLabExecutorAutoName/);
  assert.match(background, /请选择系统直播间后再注册执行器/);
  assert.match(background, /请选择账号后再注册执行器/);
  assert.match(popupScript, /Receiving end does not exist/);
  assert.match(popupScript, /当前标签页没有采集脚本/);
});

test("插件文档说明截图按直播间账号分目录，且不再保留旧的单层截图路径", () => {
  const readme = fs.readFileSync(extensionReadmeFile, "utf8");

  assert.match(readme, /qianchuan-captures\/\{直播间\}\/\{账号\}\/\{页面类型\}/);
  assert.match(readme, /拒绝截图\/上传/);
  assert.match(readme, /直播间画面 \/ 视频 \/ AIGC/);
  assert.doesNotMatch(readme, /qianchuan_dashboard\/\*\.png/);
});

test("千川素材插件使用执行器注册和领取任务，不再依赖 token", () => {
  const background = fs.readFileSync(extensionBackgroundFile, "utf8");
  const popup = fs.readFileSync(extensionPopupFile, "utf8");

  assert.match(background, /EXECUTOR_REGISTER/);
  assert.match(background, /EXECUTOR_CLAIM_TASK/);
  assert.match(background, /activeCaptureTask/);
  assert.match(popup, /保存当前素材页/);
  assert.doesNotMatch(background, /pendingMaterialCaptureTask/);
  assert.doesNotMatch(popup, /任务 token/);
});
