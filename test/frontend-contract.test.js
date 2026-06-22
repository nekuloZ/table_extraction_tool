const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const html = fs.readFileSync(
  path.join(__dirname, "..", "code.html"),
  "utf8"
);

test("页面以上传截图为唯一主操作", () => {
  assert.match(html, /id="uploadButton"/);
  assert.match(html, /id="pasteButton"/);
  assert.match(html, /Ctrl\+V/);
  assert.match(html, /id="dropzone"/);
  assert.doesNotMatch(html, /id="baseUrl"/);
  assert.doesNotMatch(html, /fetch-url/);
});

test("页面包含核心指标、结构化经营模块和当天历史", () => {
  assert.match(html, /id="coreMetrics"/);
  assert.doesNotMatch(html, /id="realtimeMetrics"/);
  assert.doesNotMatch(html, />实时流量</);
  assert.match(html, /id="historyList"/);
  assert.match(html, /id="viewDetailsButton"/);
  assert.match(html, /id="channelModule"/);
  assert.match(html, /id="productModule"/);
});

test("页面加载独立样式和应用脚本", () => {
  assert.match(html, /href="\/styles\.css"/);
  assert.match(html, /src="\/app\.js"/);
});

test("前端支持曝光观看率新版指标", () => {
  const app = fs.readFileSync(
    path.join(__dirname, "..", "public", "app.js"),
    "utf8"
  );
  assert.match(app, /exposureViewRate/);
  assert.match(app, /secondaryViewRate/);
});
