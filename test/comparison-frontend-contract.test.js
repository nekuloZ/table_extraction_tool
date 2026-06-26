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
  assert.match(html, /id="funnelChartContainer"/);
  assert.match(html, /id="deviationChartContainer"/);
  assert.match(html, /id="scatterChartContainer"/);
  assert.match(html, /id="radarChartContainer"/);
  assert.match(html, /class="comparison-toolbar control-panel"/);
  assert.match(html, /class="toolbar-block template-selector template-block"/);
  assert.match(html, /class="toolbar-block filter-block"/);
  assert.match(html, /class="toolbar-block output-block"/);
  assert.match(html, /id="generateImageButton"/);
  assert.match(html, /id="sendToFeishuButton"/);
  assert.match(html, /id="shareChatId"/);
  assert.match(html, /id="totalCard"/);
  assert.match(html, /转化路径：曝光到成交/);
  assert.match(html, /能力矩阵：主播诊断/);
  assert.match(html, /偏差图：累计曲线 \/ 每小时均值/);
});

test("数据对比页内置四种模板配置", () => {
  assert.match(comparisonJs, /id:\s*"daily"/);
  assert.match(comparisonJs, /id:\s*"hostRace"/);
  assert.match(comparisonJs, /id:\s*"accountRace"/);
  assert.match(comparisonJs, /id:\s*"weekOverWeek"/);
  assert.match(comparisonJs, /showTotalCard:\s*true/);
});

test("数据对比页包含四个诊断模块渲染入口", () => {
  assert.match(comparisonJs, /function renderFunnelChart\(/);
  assert.match(comparisonJs, /function renderDeviationChart\(/);
  assert.match(comparisonJs, /function renderScatterChart\(/);
  assert.match(comparisonJs, /function renderRadarChart\(/);
  assert.match(comparisonJs, /ABILITY_DIMENSIONS/);
  assert.match(comparisonJs, /function renderCumulativeChart\(/);
  assert.match(comparisonJs, /function renderHourlyMeanChart\(/);
  assert.match(comparisonJs, /function buildEstimatedCumulativeSeries\(/);
  assert.match(comparisonJs, /ESTIMATED_CUMULATIVE_METRICS/);
  assert.match(comparisonJs, /function renderAbilityMatrix\(/);
  assert.match(comparisonJs, /function classifyQuadrant\(/);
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

test("数据对比页包含分享入口与合计卡片", () => {
  assert.match(comparisonJs, /async function shareComparison\(/);
  assert.match(comparisonJs, /\/api\/live-comparison\/share/);
  assert.match(comparisonJs, /is-render-mode/);
  assert.match(comparisonJs, /function renderTotalCard\(/);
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

test("数据对比页按模板调整主播卡片指标", () => {
  assert.match(comparisonJs, /function getGroupCardMetrics\(/);
  assert.match(comparisonJs, /revenuePerThousandViews/);
  assert.match(comparisonJs, /exposureEntryRate/);
  assert.match(comparisonJs, /hourlyOrderPeople/);
});

test("数据对比页接入后端 interpret 接口", () => {
  assert.match(comparisonJs, /\/api\/live-comparison\/interpret/);
  assert.match(comparisonJs, /function fetchInterpret\(/);
  assert.match(comparisonJs, /function adaptInterpretGroup\(/);
});

test("能力矩阵评分不把 0 强行作为区间下限", () => {
  assert.doesNotMatch(comparisonJs, /Math\.min\(\.\.\.values, 0\)/);
  assert.doesNotMatch(comparisonJs, /Math\.max\(\.\.\.values, 0\)/);
  assert.match(comparisonJs, /if \(!dimension\.higherBetter\) score = 100 - score/);
  assert.match(comparisonJs, /hourlyExposure = durationHours > 0 \? exposureCount \/ durationHours : null/);
});

test("数据对比页支持表格视图与异常清单面板", () => {
  assert.match(html, /id="dataTableContainer"/);
  assert.match(html, /id="anomalySection"/);
  assert.match(html, /id="anomalyListContainer"/);
  assert.match(html, /id="anomalyCount"/);
  assert.match(comparisonJs, /function renderDataTable\(/);
  assert.match(comparisonJs, /function shouldRenderTable\(/);
  assert.match(comparisonJs, /function getTableColumns\(/);
  assert.match(comparisonJs, /function buildAnomalies\(/);
  assert.match(comparisonJs, /function renderAnomalyList\(/);
  assert.match(comparisonJs, /class="data-table"/);
  assert.match(comparisonJs, /class="anomaly-list"/);
  assert.match(comparisonJs, /class="anomaly-item/);
});