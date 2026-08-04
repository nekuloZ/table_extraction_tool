const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");

const extension = path.join(__dirname, "..", "extensions", "qianchuan-material-capture");
const read = (name) => fs.readFileSync(path.join(extension, name), "utf8");

test("插件弹窗把数据连接交给页面侧栏，只保留采集和低频维护", () => {
  const html = read("popup.html");
  const script = read("popup.js");
  const background = read("background.js");

  assert.match(html, /当前页面/);
  assert.match(html, /数据连接和提交在页面右侧抽屉维护/);
  assert.doesNotMatch(html, /业务网页/);
  assert.doesNotMatch(html, /openQianchuanButton/);
  assert.doesNotMatch(html, /openCompassButton/);
  assert.match(html, /当前页采集/);
  assert.match(html, /id="labSetupPanel"/);
  assert.match(html, /<summary>账号会话<\/summary>/);
  assert.doesNotMatch(html, /同行采集状态/);
  assert.doesNotMatch(html, /<details class="settings-panel" open>\s*<summary>账号会话/);
  assert.doesNotMatch(script, /openBusinessSite/);
  assert.doesNotMatch(script, /openQianchuanButton/);
  assert.doesNotMatch(script, /openCompassButton/);
  assert.doesNotMatch(background, /OPEN_BUSINESS_PAGE/);
});

test("直播大屏弹窗只读摘要，并把上传控制交回当前页抽屉", () => {
  const html = read("popup.html");
  const script = read("popup.js");

  assert.match(html, /id="liveDashboardAutoUploadCard"/);
  assert.match(html, /打开上传面板/);
  assert.doesNotMatch(html, /liveDashboardAutoUploadDelay/);
  assert.match(script, /LIVE_DASHBOARD_AUTO_UPLOAD_SUMMARY_GET/);
  assert.match(script, /LIVE_DASHBOARD_DRAWER_OPEN/);
  assert.match(script, /sendActiveTabMessage\(\{ type: "LIVE_DASHBOARD_DRAWER_OPEN"/);
  assert.match(script, /isLiveDashboardTab/);
  assert.doesNotMatch(script, /LIVE_DASHBOARD_AUTO_UPLOAD_POLICY_SAVE/);
  assert.doesNotMatch(script, /LIVE_DASHBOARD_AUTO_UPLOAD_RETRY_NOW/);
});
