const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const repoRoot = path.join(__dirname, "..");

function readRepoFile(...parts) {
  return fs.readFileSync(path.join(repoRoot, ...parts), "utf8");
}

test("同行对比页使用浏览器插件作为主采集入口", () => {
  const view = readRepoFile(
    "frontend",
    "dashboard",
    "src",
    "views",
    "CompetitorsView.jsx"
  );

  assert.match(view, /requestCapturePlugin/);
  assert.match(view, /COMPETITOR_STATUS/);
  assert.match(view, /COMPETITOR_OPEN_BUYIN/);
  assert.match(view, /COMPETITOR_CAPTURE_ACTIVE_TAB/);
  assert.match(view, /检测插件/);
  assert.match(view, /采集当前页/);
  assert.match(view, /系统负责流程和结果/);
  assert.match(view, /当前 buyin/);
  assert.match(view, /workflowSteps/);
  assert.doesNotMatch(view, /Kimi WebBridge/);
  assert.doesNotMatch(view, /LOCAL_EXECUTOR_BASE/);
  assert.doesNotMatch(view, /buyin-competitor-runner\.py --server/);
});

test("页面采集插件支持 buyin 同行采集和工作台桥接", () => {
  const manifest = JSON.parse(
    readRepoFile("extensions", "qianchuan-material-capture", "manifest.json")
  );
  const background = readRepoFile(
    "extensions",
    "qianchuan-material-capture",
    "background.js"
  );
  const contentScript = readRepoFile(
    "extensions",
    "qianchuan-material-capture",
    "content-script.js"
  );
  const popup = readRepoFile("extensions", "qianchuan-material-capture", "popup.html");

  assert.ok(
    manifest.host_permissions.includes("https://buyin.jinritemai.com/*")
  );
  assert.ok(
    manifest.content_scripts[0].matches.includes("https://buyin.jinritemai.com/*")
  );
  assert.match(background, /BUYIN_COMPETITOR_DEFAULT_PAGE/);
  assert.match(background, /COMPETITOR_OPEN_BUYIN/);
  assert.match(background, /COMPETITOR_CAPTURE_ACTIVE_TAB/);
  assert.match(background, /\/api\/competitors\/import/);
  assert.match(contentScript, /BUYIN_COMPETITOR_CAPTURE/);
  assert.match(contentScript, /captureBuyinCompetitor/);
  assert.match(contentScript, /table-extraction-dashboard/);
  assert.match(popup, /同行采集状态/);
  assert.match(popup, /打开系统/);
  assert.match(popup, /打开 buyin/);
  assert.doesNotMatch(popup, /competitorCaptureButton/);
});
