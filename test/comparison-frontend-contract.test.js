const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..", "frontend", "dashboard", "src");
const comparisonRoot = path.join(root, "comparison");

function source(file) {
  return fs.readFileSync(path.join(comparisonRoot, file), "utf8");
}

test("直播对比只走来源隔离的 chains API，不再保留旧解释或主播详情分支", () => {
  const app = source("App.jsx");
  const api = source("chainsApi.js");

  assert.match(app, /fetchComparisonChains/);
  assert.match(app, /normalizeComparisonChains/);
  assert.match(app, /直播数据/);
  assert.match(app, /千川数据/);
  assert.doesNotMatch(app, /loadLiveComparisonData|loadQianchuanComparisonData|fetchInterpret|comparisonEntries|DataTable/);

  assert.match(api, /\/api\/live-comparison\/chains/);
  assert.match(api, /roomId/);
  assert.doesNotMatch(api, /hostName/);
  assert.doesNotMatch(api, /streamers\/.*sessions/);
});

test("方案 C 先显示范围与账号汇总，再让运营在全范围手动选择场次链与审计", () => {
  const app = source("App.jsx");
  const workspace = source("components/LiveComparisonWorkspace.jsx");
  const schema = source("comparisonMetricSchema.js");

  assert.match(app, /LiveComparisonWorkspace/);
  assert.doesNotMatch(app, /LiveChainTreeTable/);
  assert.match(workspace, /账号汇总对比/);
  assert.match(workspace, /直播间总计/);
  assert.match(workspace, /连续直播链/);
  assert.match(workspace, /当前范围链量较少，直接按账号、日期和真实时段展示/);
  assert.match(workspace, /可跨账号手动选择对比/);
  assert.match(workspace, /INLINE_CHAIN_LIMIT = 12/);
  assert.match(workspace, /InlineChainMap/);
  assert.match(workspace, /chains\.length <= INLINE_CHAIN_LIMIT/);
  assert.match(workspace, /const rows = orderedChains\.reduce/);
  assert.match(workspace, /row\.chains\.map/);
  assert.match(workspace, /链内主播时段对比/);
  assert.match(workspace, /HostSessionComparisonMatrix/);
  assert.match(workspace, /单场数据/);
  assert.match(workspace, /SingleChainMatrix/);
  assert.match(workspace, /全部账号/);
  assert.match(workspace, /按账号缩窄直播链/);
  assert.doesNotMatch(workspace, /activeAccountName|onOpenAccount|comparison-account-tabs/);
  assert.doesNotMatch(workspace, /点击上方账号，查看日期与直播链明细/);
  assert.match(workspace, /范围与账号汇总为主/);
  assert.match(workspace, /场次对比/);
  assert.match(workspace, /绝不自动把多日场次塞进对比/);
  assert.doesNotMatch(workspace, /ChainTimeline|TimelineChain|comparison-timeline/);
  assert.match(schema, /经营结果/);
  assert.match(schema, /流量与转化/);
  assert.match(schema, /效率与成本/);
  assert.match(schema, /每小时效率/);
  assert.doesNotMatch(workspace, /扩展字段/);
  assert.match(workspace, /查看审计与数据单/);
  assert.match(workspace, /fetchComparisonSheetReview/);
  assert.match(workspace, /OCR 原值/);
  assert.match(workspace, /本场累计值/);
  assert.match(workspace, /不在浏览器中合并链、重算指标或解释异常/);
  assert.doesNotMatch(workspace, /DataTable|anomaly|score|rating/);
});

test("来源数据单审计按需读取各自数据单 review，不混用直播和千川来源", () => {
  const api = source("sheetReviewApi.js");

  assert.match(api, /\/api\/live-data-sheets/);
  assert.match(api, /\/api\/qianchuan-data-sheets/);
  assert.match(api, /\/review/);
  assert.doesNotMatch(api, /localStorage|sessionStorage|cache/);
});

test("主播对比独立复用 DataTable 与 Schema，主播详情仅保留 stable streamerId 深链", () => {
  const router = fs.readFileSync(path.join(root, "router.jsx"), "utf8");
  const detail = fs.readFileSync(path.join(root, "views", "StreamerDetailView.jsx"), "utf8");
  const page = fs.readFileSync(path.join(root, "streamer-comparison", "StreamerComparisonPage.jsx"), "utf8");
  const schema = fs.readFileSync(path.join(comparisonRoot, "comparisonMetricSchema.js"), "utf8");
  const roster = fs.readFileSync(path.join(root, "streamers", "components", "StreamerRosterList.jsx"), "utf8");

  assert.match(router, /\/streamers\/:streamerId/);
  assert.doesNotMatch(router, /\/streamers\/:hostName/);
  assert.match(router, /\/streamer-comparison/);
  assert.match(detail, /stableStreamerId/);
  assert.match(detail, /focusStreamerId/);
  assert.doesNotMatch(detail, /ComparisonApp/);
  assert.doesNotMatch(detail, /loadHostDetailData|hostName/);
  assert.match(page, /DataTable/);
  assert.match(page, /comparisonMetricSchema/);
  assert.match(page, /streamer-comparison\.history/);
  assert.match(page, /主播档案/);
  assert.match(page, /主播表现/);
  assert.match(page, /历史场次指标/);
  assert.match(page, /点击主播查看数据；右侧 \+ 加入对比/);
  assert.match(page, /const handleFocus = \(streamerId\) => \{\s*updateSearch\(\{ focusStreamerId: streamerId \}\);\s*\};/);
  assert.match(page, /dealPeople/);
  assert.match(page, /dealItems/);
  assert.match(page, /exposureEntryRate/);
  assert.match(page, /qianchuanPaymentRoi/);
  assert.doesNotMatch(page, /variant="compact"/);
  assert.match(schema, /qianchuanCostPerThousandExposure/);
  assert.doesNotMatch(page, /score|rating|anomaly/i);
  assert.match(roster, /streamerId\(streamer\)/);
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
