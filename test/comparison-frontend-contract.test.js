const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const html = fs.readFileSync(
  path.join(__dirname, "..", "comparison.html"),
  "utf8"
);

const comparisonJs = fs.readFileSync(
  path.join(__dirname, "..", "public", "comparison.js"),
  "utf8"
);

test("数据对比页是独立页面并接入左侧导航", () => {
  assert.match(html, /href="\/comparison\.css"/);
  assert.match(html, /src="\/comparison\.js"/);
  assert.match(html, /href="\/live-comparison"/);
  assert.match(html, /id="templateTabs"/);
  assert.match(html, /id="paramForm"/);
  assert.match(html, /id="groupsContainer"/);
  assert.match(html, /id="chartContainer"/);
  assert.match(html, /id="cumulativeChartContainer"/);
  assert.match(html, /id="scatterChartContainer"/);
  assert.match(html, /id="radarChartContainer"/);
  assert.match(html, /id="insightsSection"/);
  assert.match(html, /id="insightsList"/);
  assert.match(html, /id="generateImageButton"/);
  assert.match(html, /id="sendToFeishuButton"/);
  assert.match(html, /id="shareChatId"/);
  assert.match(html, /id="totalCard"/);
});

test("数据对比页内置四种模板配置", () => {
  assert.match(comparisonJs, /id:\s*"daily"/);
  assert.match(comparisonJs, /id:\s*"hostRace"/);
  assert.match(comparisonJs, /id:\s*"accountRace"/);
  assert.match(comparisonJs, /id:\s*"weekOverWeek"/);
  assert.match(comparisonJs, /showTotalCard:\s*true/);
});

test("数据对比页包含四种图表渲染入口", () => {
  assert.match(comparisonJs, /function renderChart\(/);
  assert.match(comparisonJs, /function renderCumulativeChart\(/);
  assert.match(comparisonJs, /function renderScatterChart\(/);
  assert.match(comparisonJs, /function renderRadarChart\(/);
  assert.match(comparisonJs, /RADAR_DIMENSIONS/);
  assert.match(comparisonJs, /CUMULATIVE_METRICS/);
});

test("数据对比页使用与直播数据单一致的指标元数据和格式化", () => {
  const start = comparisonJs.indexOf("function formatMetric");
  const end = comparisonJs.indexOf("\nfunction activeMetrics", start);
  const context = {};
  vm.runInNewContext(
    `${comparisonJs.slice(start, end)}\nthis.formatMetric = formatMetric;`,
    context
  );

  assert.equal(
    context.formatMetric(1234.5, "currency"),
    "¥1,234.50"
  );
  assert.equal(
    context.formatMetric(6.789, "ratio"),
    "6.79%"
  );
  assert.equal(
    context.formatMetric(2.5, "multiple"),
    "2.50"
  );
  assert.equal(
    context.formatMetric(1024.6, "counter"),
    "1,025"
  );
});

test("数据对比页使用相同的 activeMetrics 回退链", () => {
  const start = comparisonJs.indexOf("function activeMetrics");
  const end = comparisonJs.indexOf("\nfunction metricValue", start);
  const context = {};
  vm.runInNewContext(
    `${comparisonJs.slice(start, end)}\nthis.activeMetrics = activeMetrics;`,
    context
  );

  const metrics = context.activeMetrics({
    normalizedMetrics: { qianchuanSpend: { value: 100 } },
    calculatedMetrics: { qianchuanSpend: { value: 200 }, netRevenueRoi: { value: 3 } },
    finalMetrics: { netRevenueRoi: { value: 4 } },
  });

  assert.equal(metrics.qianchuanSpend.value, 200);
  assert.equal(metrics.netRevenueRoi.value, 4);
});

test("数据对比页包含洞察摘要与分享入口", () => {
  assert.match(comparisonJs, /function generateInsights\(/);
  assert.match(comparisonJs, /function renderInsights\(/);
  assert.match(comparisonJs, /async function shareComparison\(/);
  assert.match(comparisonJs, /\/api\/live-comparison\/share/);
  assert.match(comparisonJs, /is-render-mode/);
});
