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