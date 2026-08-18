const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..", "frontend", "dashboard", "src");
const comparisonRoot = path.join(root, "comparison");

function source(file) {
  return fs.readFileSync(path.join(comparisonRoot, file), "utf8");
}

test("Wave 3 对比页只走来源隔离的 chains API，不再保留旧解释或前端缓存", () => {
  const app = source("App.jsx");
  const api = source("chainsApi.js");

  assert.match(app, /fetchComparisonChains/);
  assert.match(app, /fetchStreamerComparisonSessions/);
  assert.match(app, /normalizeComparisonChains/);
  assert.match(app, /直播数据/);
  assert.match(app, /千川数据/);
  assert.doesNotMatch(app, /loadLiveComparisonData|loadQianchuanComparisonData|fetchInterpret|comparisonEntries|DataTable/);

  assert.match(api, /\/api\/live-comparison\/chains/);
  assert.match(api, /\/api\/live-comparison\/streamers\/\$\{encodeURIComponent\(stableStreamerId\)\}\/sessions/);
  assert.match(api, /roomId/);
  assert.doesNotMatch(api, /hostName/);
});

test("连续开播链使用专用树组件，保留数据单和接播证据但不评分", () => {
  const tree = source("components/LiveChainTreeTable.jsx");

  assert.match(tree, /账号 → 日期 → 连续开播链 → 主播场次 → 来源数据单/);
  assert.match(tree, /<details/);
  assert.match(tree, /predecessorLiveSheetId/);
  assert.match(tree, /topologyStatus/);
  assert.match(tree, /续播关系待确认/);
  assert.match(tree, /identity_unresolved/);
  assert.match(tree, /fetchComparisonSheetReview/);
  assert.match(tree, /OCR 原值/);
  assert.match(tree, /本场累计值/);
  assert.match(tree, /不补值、不跨来源合并，也不对指标做评分或解释/);
  assert.doesNotMatch(tree, /DataTable|anomaly|score|rating/);
});

test("来源数据单审计按需读取各自数据单 review，不混用直播和千川来源", () => {
  const api = source("sheetReviewApi.js");

  assert.match(api, /\/api\/live-data-sheets/);
  assert.match(api, /\/api\/qianchuan-data-sheets/);
  assert.match(api, /\/review/);
  assert.doesNotMatch(api, /localStorage|sessionStorage|cache/);
});

test("主播详情和入口统一使用 stable streamerId，旧同名 hostName 路由已退出", () => {
  const router = fs.readFileSync(path.join(root, "router.jsx"), "utf8");
  const detail = fs.readFileSync(path.join(root, "views", "StreamerDetailView.jsx"), "utf8");
  const roster = fs.readFileSync(path.join(root, "streamers", "components", "StreamerRosterList.jsx"), "utf8");

  assert.match(router, /\/streamers\/:streamerId/);
  assert.doesNotMatch(router, /\/streamers\/:hostName/);
  assert.doesNotMatch(router, /\/live-comparison\/session/);
  assert.match(detail, /stableStreamerId/);
  assert.match(detail, /ComparisonApp/);
  assert.doesNotMatch(detail, /loadHostDetailData|hostName/);
  assert.match(roster, /streamerId\(streamer\)/);
});

test("日期控件使用独立日期范围工具，删除旧 data loader 后不影响素材页", () => {
  const filter = source("components/DateRangeFilter.jsx");
  const materialView = fs.readFileSync(path.join(root, "views", "QianchuanMaterialsView.jsx"), "utf8");

  assert.match(filter, /from "\.\.\/dateRange"/);
  assert.match(materialView, /from "@\/comparison\/dateRange"/);
  assert.equal(fs.existsSync(path.join(comparisonRoot, "dataLoaders.js")), false);
});
