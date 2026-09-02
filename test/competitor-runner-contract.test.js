const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const repoRoot = path.join(__dirname, "..");
const analysisWorkspaceFile = path.join(repoRoot, "frontend", "dashboard", "src", "competitors", "analysis", "CompetitorAnalysisWorkspace.jsx");
const analysisDataFile = path.join(repoRoot, "frontend", "dashboard", "src", "competitors", "analysis", "useCompetitorAnalysisData.js");


function readRepoFile(...parts) {
  return fs.readFileSync(path.join(repoRoot, ...parts), "utf8");
}

test("同行数据路由壳只切换分析与采集管理，分析读取留在独立工作面", () => {
  const view = readRepoFile("frontend", "dashboard", "src", "views", "CompetitorsView.jsx");
  const workspace = fs.readFileSync(analysisWorkspaceFile, "utf8");
  const data = fs.readFileSync(analysisDataFile, "utf8");

  assert.match(view, /CompetitorAnalysisWorkspace/);
  assert.match(view, /采集管理/);
  assert.match(view, /role="tablist"/);
  assert.match(view, /hidden=\{!isAnalysis\}/);
  assert.doesNotMatch(view, /api\.get\("\/api\/competitors/);
  assert.doesNotMatch(view, /CompetitorTaskDrawer|requestCapturePlugin|COMPETITOR_CAPTURE_ACTIVE_TAB/);
  assert.match(workspace, /全量运营账本/);
  assert.match(workspace, /每行 = 所选时间内单场均值；走势 = 最近开播日较前一自然日/);
  assert.match(workspace, /tableId="competitor-analysis-wave4-daily-trend-v4"/);
  assert.match(data, /\/api\/competitors\/profiles/);
  assert.match(data, /\/api\/competitors\/sessions/);
  assert.match(data, /\/api\/competitors\/collection\/targets/);
});
test("同行对比后端不再暴露旧版采集任务入口", () => {
  const route = readRepoFile("src", "routes", "competitors.js");
  const service = readRepoFile("src", "services", "competitor-service.js");
  assert.match(route, /router\.delete\("\/profiles\/:uid"/);
  assert.match(route, /router\.delete\("\/"/);
  assert.match(service, /deleteProfile/);
  assert.match(service, /clearAllData/);
  assert.doesNotMatch(route, /scrape-runs/);
  assert.doesNotMatch(service, /createRun/);
});

test("插件只执行终端分派的页面任务，旧同行直采消息统一迁移", () => {
  const background = readRepoFile("extensions", "qianchuan-material-capture", "background.js");
  const manifest = JSON.parse(readRepoFile("extensions", "qianchuan-material-capture", "manifest.json"));
  assert.ok(manifest.host_permissions.includes("https://buyin.jinritemai.com/*"));
  assert.match(background, /BUYIN_COMPETITOR_DEFAULT_PAGE/);
  assert.match(background, /LEGACY_COMPETITOR_MESSAGE_TYPES/);
  assert.match(background, /COMPETITOR_OPEN_BUYIN/);
  assert.match(background, /COMPETITOR_CAPTURE_ACTIVE_TAB/);
  assert.match(background, /COMPETITOR_MANUAL_CAPTURE/);
  assert.doesNotMatch(background, /message\.type === "COMPETITOR_CAPTURE_ACTIVE_TAB"/);
  assert.doesNotMatch(background, /message\.type === "COMPETITOR_MANUAL_CAPTURE"/);
  assert.doesNotMatch(background, /COMPETITOR_COLLECTION_ACCESS_ACCOUNTS/);
  assert.doesNotMatch(background, /registerCollectionSession/);
});
