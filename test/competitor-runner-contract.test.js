const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const repoRoot = path.join(__dirname, "..");

function readRepoFile(...parts) {
  return fs.readFileSync(path.join(repoRoot, ...parts), "utf8");
}

test("同行数据页只展示证据，并通过轻量页签进入采集配置而不直接控制插件", () => {
  const view = readRepoFile("frontend", "dashboard", "src", "views", "CompetitorsView.jsx");
  assert.match(view, /同行直播证据/);
  assert.match(view, /默认按最近开播排序/);
  assert.match(view, /采集管理/);
  assert.doesNotMatch(view, /管理同行配置/);
  assert.match(view, /tableId="competitor-analysis"/);
  assert.match(view, /api\.get\("\/api\/competitors\/profiles"\)/);
  assert.doesNotMatch(view, /function requestCapturePlugin/);
  assert.doesNotMatch(view, /COMPETITOR_CAPTURE_ACTIVE_TAB/);
  assert.doesNotMatch(view, /COMPETITOR_SCHEDULE_START/);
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
