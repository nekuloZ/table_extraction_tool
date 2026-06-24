const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const html = fs.readFileSync(
  path.join(__dirname, "..", "code.html"),
  "utf8"
);

test("直播数据页以排班数据单为主线并保留截图上传", () => {
  assert.match(html, /id="sheetList"/);
  assert.match(html, /id="sheetDetail"/);
  assert.match(html, /id="sheetProgress"/);
  assert.match(html, /id="hostFilter"/);
  assert.match(html, /id="roomTabs"/);
  assert.doesNotMatch(html, /id="productFilter"/);
  assert.match(html, /id="uploadButton"/);
  assert.match(html, /id="pasteButton"/);
  assert.match(html, /Ctrl\+V/);
  assert.match(html, /id="dropzone"/);
  assert.doesNotMatch(html, /id="historyList"/);
  assert.doesNotMatch(html, /上传时间线/);
});

test("数据单详情支持指标校正、确认、未开播和实际信息调整", () => {
  assert.match(html, /id="basicMetrics"/);
  assert.match(html, /id="performanceMetrics"/);
  assert.match(html, /id="hourlyMetrics"/);
  assert.doesNotMatch(html, /id="realtimeMetrics"/);
  assert.doesNotMatch(html, />实时流量</);
  assert.match(html, /id="confirmButton"/);
  assert.match(html, /id="notStartedButton"/);
  assert.match(html, /id="editContextButton"/);
  assert.match(html, /id="contextDialog"/);
  assert.match(html, /id="notStartedDialog"/);
});

test("页面加载独立样式和应用脚本", () => {
  assert.match(html, /href="\/styles\.css"/);
  assert.match(html, /src="\/app\.js"/);
});

test("前端按基础、业绩、每小时三组展示已确认指标口径", () => {
  const app = fs.readFileSync(
    path.join(__dirname, "..", "public", "app.js"),
    "utf8"
  );
  assert.match(app, /netRevenue/);
  assert.match(app, /revenuePerThousandViews/);
  assert.match(app, /exposureEntryRate/);
  assert.match(app, /hourlyExposure/);
  assert.match(app, /hourlyNetRevenue/);
  assert.doesNotMatch(app, /商品点击-成交率/);
});

test("曝光进入率归入业绩数据而不是每小时数据", () => {
  const app = fs.readFileSync(
    path.join(__dirname, "..", "public", "app.js"),
    "utf8"
  );
  assert.match(
    app,
    /exposureEntryRate:\s*\{[^}]*group:\s*"performance"/s
  );
});

test("基础指标按字段合并，计算结果不应遮住 OCR 已识别字段", () => {
  const app = fs.readFileSync(
    path.join(__dirname, "..", "public", "app.js"),
    "utf8"
  );
  const start = app.indexOf("function activeMetrics");
  const end = app.indexOf("\nfunction metricEntries", start);
  const context = {};
  vm.runInNewContext(
    `${app.slice(start, end)}\nthis.activeMetrics = activeMetrics;`,
    context
  );

  const metrics = context.activeMetrics({
    normalizedMetrics: {
      qianchuanSpend: { value: 1702.56, kind: "currency" },
      liveRevenue: { value: 5795, kind: "currency" },
    },
    calculatedMetrics: {
      liveRevenue: { value: 5795, kind: "currency" },
      viewConversionRate: { value: 6.5499, kind: "ratio" },
    },
    finalMetrics: {},
  });

  assert.equal(metrics.qianchuanSpend.value, 1702.56);
  assert.equal(metrics.viewConversionRate.value, 6.5499);
});

test("基础指标输入框按指标类型限制展示精度", () => {
  const app = fs.readFileSync(
    path.join(__dirname, "..", "public", "app.js"),
    "utf8"
  );
  const start = app.indexOf("function formatMetricInputValue");
  const end = app.indexOf("\nfunction showFeedback", start);
  const context = {};
  vm.runInNewContext(
    `${app.slice(start, end)}\nthis.formatMetricInputValue = formatMetricInputValue;`,
    context
  );

  assert.equal(
    context.formatMetricInputValue(891.3000000000002, "currency"),
    "891.3"
  );
  assert.equal(
    context.formatMetricInputValue(6.54991234, "ratio"),
    "6.55"
  );
  assert.equal(context.formatMetricInputValue(null, "currency"), "");
});

test("02 指标区三个模块并排，模块内部两列并保留展开核对", () => {
  const app = fs.readFileSync(
    path.join(__dirname, "..", "public", "app.js"),
    "utf8"
  );
  const styles = fs.readFileSync(
    path.join(__dirname, "..", "public", "styles.css"),
    "utf8"
  );

  assert.match(html, /class="metric-categories"/);
  assert.match(app, /metric-review-matrix/);
  assert.match(app, /metric-review-matrix-row/);
  assert.match(app, /metric-review-cell/);
  assert.match(app, /metric-review-detail/);
  assert.match(app, /metric-review-toggle/);
  assert.match(app, /metric-result-matrix/);
  assert.match(app, /metric-result-cell/);
  assert.match(app, /OCR 累计值/);
  assert.match(app, /前序确认值/);
  assert.match(app, /最终保存值/);
  assert.match(app, /isAdjusted \|\| \(meta\.manual && !metric\)/);
  assert.match(app, /sheet\.normalizedMetrics\?\.\[key\]/);
  assert.match(
    styles,
    /\.metric-review-matrix-row\s*\{[^}]*grid-template-columns:\s*1fr/s
  );
  assert.match(
    styles,
    /\.metric-result-matrix\s*\{[^}]*grid-template-columns:\s*1fr/s
  );
  assert.match(
    styles,
    /\.metric-review-value\s*\{[^}]*font-size:\s*16px/s
  );
  assert.match(
    styles,
    /\.metric-result-cell strong\s*\{[^}]*font-size:\s*15px/s
  );
  assert.match(
    styles,
    /\.metric-categories\s*\{[^}]*grid-template-columns:\s*repeat\(3,/s
  );
  assert.match(
    styles,
    /\.metric-review-matrix,\s*\.metric-result-matrix,\s*\.metric-review-matrix-row\s*\{[^}]*gap:\s*0;[^}]*background:\s*#fff/s
  );
  assert.doesNotMatch(styles, /\.metric-review-table\s*\{/);
});

test("前端通过数据单 API 完成列表、上传与确认", () => {
  const app = fs.readFileSync(
    path.join(__dirname, "..", "public", "app.js"),
    "utf8"
  );
  assert.match(app, /\/api\/live-data-sheets\?date=/);
  assert.match(app, /\/upload/);
  assert.match(app, /\/confirm/);
  assert.match(app, /\/not-started/);
  assert.match(app, /\/context/);
});
