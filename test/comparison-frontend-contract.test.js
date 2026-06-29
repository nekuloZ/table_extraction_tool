const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const srcDir = path.join(__dirname, "..", "frontend", "dashboard", "src", "comparison");
const viewFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "views",
  "ComparisonView.jsx"
);

test("数据对比页 React 构建产物存在", () => {
  assert.ok(fs.existsSync(viewFile), "ComparisonView.jsx 不存在");
  const viewSource = fs.readFileSync(viewFile, "utf8");
  assert.match(viewSource, /ComparisonApp/);
  const routerFile = path.join(__dirname, "..", "frontend", "dashboard", "src", "router.jsx");
  const routerSource = fs.readFileSync(routerFile, "utf8");
  assert.match(routerSource, /\/live-comparison/);
});

test("数据对比页包含构建后的 JS/CSS 资源", () => {
  const viewSource = fs.readFileSync(viewFile, "utf8");
  assert.match(viewSource, /import\s+ComparisonApp/);
});

test("数据对比页源码支持三种角色视角", () => {
  const constantsSource = fs.readFileSync(
    path.join(srcDir, "constants.js"),
    "utf8"
  );
  assert.match(constantsSource, /id:\s*"boss"/);
  assert.match(constantsSource, /id:\s*"operator"/);
  assert.match(constantsSource, /id:\s*"host"/);

  const views = ["BossView.jsx", "OperatorView.jsx", "HostView.jsx"].map((f) =>
    fs.readFileSync(path.join(srcDir, "views", f), "utf8")
  );
  assert.ok(views.some((s) => s.includes("BossView")));
  assert.ok(views.some((s) => s.includes("OperatorView")));
  assert.ok(views.some((s) => s.includes("HostView")));
});

test("数据对比页包含图表组件入口", () => {
  const chartDir = path.join(srcDir, "components", "charts");
  const names = ["BarChart", "LineChart", "ScatterChart", "RadarChart", "FunnelChart"];
  for (const name of names) {
    const file = path.join(chartDir, `${name}.jsx`);
    assert.ok(fs.existsSync(file), `${name}.jsx 不存在`);
  }
});

test("数据对比页使用与直播数据单一致的指标元数据和格式化", async () => {
  const metrics = await import(pathToFileURL(path.join(srcDir, "metrics.js")).href);
  assert.equal(metrics.formatMetric(1234.5, "currency"), "¥1,234.50");
  assert.equal(metrics.formatMetric(6.789, "ratio"), "6.79%");
  assert.equal(metrics.formatMetric(2.5, "multiple"), "2.50");
  assert.equal(metrics.formatMetric(1024.6, "counter"), "1,025");
});

test("数据对比页使用相同的 activeMetrics 回退链", async () => {
  const metrics = await import(pathToFileURL(path.join(srcDir, "metrics.js")).href);
  const result = metrics.activeMetrics({
    normalizedMetrics: { qianchuanSpend: { value: 100 } },
    calculatedMetrics: { qianchuanSpend: { value: 200 }, paymentRoi: { value: 3 } },
    finalMetrics: { paymentRoi: { value: 4 } },
  });

  assert.equal(result.qianchuanSpend.value, 200);
  assert.equal(result.paymentRoi.value, 4);
});

test("数据对比页包含合计卡片", () => {
  const bossSource = fs.readFileSync(path.join(srcDir, "views", "BossView.jsx"), "utf8");
  assert.match(bossSource, /KpiCards/);
  assert.match(bossSource, /当日总 GMV/);
  assert.match(bossSource, /当日消耗/);
  assert.match(bossSource, /整体支付 ROI/);
});

test("数据对比页明确日报指标口径", () => {
  const bossSource = fs.readFileSync(path.join(srcDir, "views", "BossView.jsx"), "utf8");
  assert.doesNotMatch(bossSource, /昨日/);
  assert.match(bossSource, /当日合计/);
  assert.match(bossSource, /整体支付 ROI（GMV\/消耗）/);
  assert.match(bossSource, /GMV 客单价（GMV\/人数）/);
});

test("数据对比页支持表格视图", () => {
  const viewSource = fs.readFileSync(viewFile, "utf8");
  assert.doesNotMatch(viewSource, /id="anomalySection"/);
  assert.doesNotMatch(viewSource, /id="anomalyListContainer"/);

  const dataTableSource = fs.readFileSync(
    path.join(srcDir, "components", "DataTable.jsx"),
    "utf8"
  );
  assert.match(dataTableSource, /sortable/);
  assert.match(dataTableSource, /onSort/);
  assert.match(dataTableSource, /col\.sortable !== false/);
  assert.match(dataTableSource, /col\.format\(value, row\)/);
});

test("数据对比页接入后端 interpret 接口", () => {
  const apiSource = fs.readFileSync(path.join(srcDir, "api.js"), "utf8");
  assert.match(apiSource, /\/api\/live-comparison\/interpret/);
  assert.match(apiSource, /fetchInterpret/);

  const dataLoaderSource = fs.readFileSync(path.join(srcDir, "dataLoaders.js"), "utf8");
  assert.match(dataLoaderSource, /fetchInterpret/);
});

test("账号汇总卡在退款率旁边展示净成交 ROI", () => {
  const summarySource = fs.readFileSync(
    path.join(srcDir, "components", "AccountSummary.jsx"),
    "utf8"
  );
  const combinedSource = fs.readFileSync(
    path.join(srcDir, "views", "CombinedComparisonView.jsx"),
    "utf8"
  );

  assert.match(summarySource, /退款率 \/ 净成交ROI/);
  assert.match(summarySource, /summary\.netRevenueRoi/);
  assert.match(combinedSource, /qianchuanNetRevenue/);
  assert.match(combinedSource, /netRevenueRoi:\s*spend > 0 \? netRevenue \/ spend : null/);
});

test("主播综合能力表压缩展示覆盖时段", () => {
  const hostSource = fs.readFileSync(
    path.join(srcDir, "views", "HostComparisonView.jsx"),
    "utf8"
  );

  assert.match(hostSource, /buildTimeCoverage/);
  assert.match(hostSource, /uniqueTimeRanges/);
  assert.match(hostSource, /summary: `\$\{formatMinutes\(ranges\[0\]\.start\)\}-/);
  assert.match(hostSource, /· \$\{ranges\.length\}段/);
  assert.match(hostSource, /title=\{coverage\.detail\}/);
  assert.match(hostSource, /sortable: false/);
});
