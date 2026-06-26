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
  assert.match(html, /id="roleTabs"/);
  assert.match(html, /id="paramForm"/);
  assert.match(html, /id="bossView"/);
  assert.match(html, /id="operatorView"/);
  assert.match(html, /id="hostView"/);
  assert.match(html, /id="bossFunnelChartContainer"/);
  assert.match(html, /id="operatorFunnelChartContainer"/);
  assert.match(html, /id="scatterChartContainer"/);
  assert.match(html, /id="radarChartContainer"/);
  assert.doesNotMatch(html, /id="deviationChartContainer"/);
  assert.match(html, /class="comparison-toolbar control-panel"/);
  assert.match(html, /class="toolbar-block role-selector role-block"/);
  assert.match(html, /class="toolbar-block filter-block"/);
  assert.doesNotMatch(html, /class="toolbar-block output-block"/);
  assert.match(html, /id="totalCard"/);
  assert.match(html, /整体转化漏斗/);
  assert.match(html, /主播能力矩阵/);
  assert.doesNotMatch(html, /偏差图：累计曲线 \/ 每小时均值/);
});

test("数据对比页支持三种角色视角", () => {
  assert.match(comparisonJs, /id:\s*"boss"/);
  assert.match(comparisonJs, /id:\s*"operator"/);
  assert.match(comparisonJs, /id:\s*"host"/);
  assert.match(comparisonJs, /function renderBossView\(/);
  assert.match(comparisonJs, /function renderOperatorView\(/);
  assert.match(comparisonJs, /function renderHostView\(/);
});

test("数据对比页包含三个诊断模块渲染入口", () => {
  assert.match(comparisonJs, /function renderFunnelChart\(/);
  assert.match(comparisonJs, /function renderScatterChart\(/);
  assert.match(comparisonJs, /function renderRadarChart\(/);
  assert.doesNotMatch(comparisonJs, /function renderDeviationChart\(/);
  assert.match(comparisonJs, /ABILITY_DIMENSIONS/);
  assert.match(comparisonJs, /function renderBarChart\(/);
  assert.match(comparisonJs, /function renderLineChart\(/);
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
  const start = comparisonJs.indexOf("function numericValue");
  const end = comparisonJs.indexOf("\nfunction metricValue", start);
  const context = {
    metricMeta: {
      qianchuanSpend: { label: "千川消耗", kind: "currency" },
      netRevenueRoi: { label: "净成交 ROI", kind: "multiple" },
    },
  };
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

test("数据对比页包含合计卡片", () => {
  assert.match(comparisonJs, /function renderKpiCards\(/);
  assert.match(comparisonJs, /function renderBossView\(/);
});

test("数据对比页明确日报指标口径", () => {
  assert.doesNotMatch(comparisonJs, /昨日/);
  assert.match(comparisonJs, /当日合计/);
  assert.match(comparisonJs, /ROI（净成交\/消耗）/);
  assert.match(comparisonJs, /客单价（净成交\/人数）/);
  assert.match(comparisonJs, /成交人数 \/ 累计观看人数/);
  assert.match(comparisonJs, /曝光次数 \/ 直播时长/);
});

test("数据对比页支持整体支付 ROI 总览卡", () => {
  assert.match(comparisonJs, /paymentRoi/);
  assert.match(comparisonJs, /整体支付 ROI/);
});

test("数据对比页接入后端 interpret 接口", () => {
  assert.match(comparisonJs, /\/api\/live-comparison\/interpret/);
  assert.match(comparisonJs, /function fetchInterpret\(/);
  assert.match(comparisonJs, /function adaptInterpretGroup\(/);
});

test("能力矩阵评分不把 0 强行作为区间下限", () => {
  assert.doesNotMatch(comparisonJs, /Math\.min\(\.\.\.values, 0\)/);
  assert.doesNotMatch(comparisonJs, /Math\.max\(\.\.\.values, 0\)/);
  assert.match(comparisonJs, /return dim\.higherBetter \? score : 100 - score/);
  assert.match(comparisonJs, /曝光次数 \/ 直播时长/);
});

test("数据对比页支持表格视图", () => {
  assert.match(html, /id="bossTableContainer"/);
  assert.match(html, /id="operatorTableContainer"/);
  assert.match(html, /id="hostSessionContainer"/);
  assert.doesNotMatch(html, /id="anomalySection"/);
  assert.doesNotMatch(html, /id="anomalyListContainer"/);
  assert.doesNotMatch(html, /id="anomalyCount"/);
  assert.match(comparisonJs, /function renderDataTable\(/);
  assert.match(comparisonJs, /class="data-table"/);
});
