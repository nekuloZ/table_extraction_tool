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
  assert.match(routerSource, /\/live-comparison\/session\/:sheetId/);
  assert.match(routerSource, /\/streamers\/:hostName/);
  assert.doesNotMatch(routerSource, /\/live-comparison\/host\/:hostName/);
});

test("数据对比页包含构建后的 JS/CSS 资源", () => {
  const viewSource = fs.readFileSync(viewFile, "utf8");
  assert.match(viewSource, /import\s+ComparisonApp/);
});

test("数据对比页使用直播/千川双数据源而非角色视角", () => {
  const appSource = fs.readFileSync(path.join(srcDir, "App.jsx"), "utf8");
  assert.match(appSource, /DATA_SOURCES/);
  assert.match(appSource, /id:\s*"live"/);
  assert.match(appSource, /id:\s*"qianchuan"/);
  assert.match(appSource, /CombinedComparisonView/);
  assert.match(appSource, /QianchuanComparisonView/);

  assert.ok(
    !fs.existsSync(path.join(srcDir, "views", "BossView.jsx")),
    "BossView 应已清理"
  );
  assert.ok(
    !fs.existsSync(path.join(srcDir, "views", "OperatorView.jsx")),
    "OperatorView 应已清理"
  );
  assert.ok(
    !fs.existsSync(path.join(srcDir, "views", "HostView.jsx")),
    "HostView 应已清理"
  );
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

test("直播综合对比视图显式导入指标格式化函数", () => {
  const source = fs.readFileSync(
    path.join(srcDir, "views", "CombinedComparisonView.jsx"),
    "utf8"
  );
  assert.match(source, /import\s+\{\s*formatMetric[\s\S]*metricValue[\s\S]*\}\s+from\s+"..\/metrics"/);
});

test("数据对比页使用相同的 activeMetrics 回退链", async () => {
  const metrics = await import(pathToFileURL(path.join(srcDir, "metrics.js")).href);
  const result = metrics.activeMetrics({
    normalizedMetrics: { qianchuanSpend: { value: 100 } },
    calculatedMetrics: { qianchuanSpend: { value: 200 }, paymentRoi: { value: 3 } },
    finalMetrics: { paymentRoi: { value: 4 }, netRevenue: { value: 1664 } },
  });

  assert.equal(result.qianchuanSpend.value, 200);
  assert.equal(result.paymentRoi.value, 4);
  assert.equal(result.netRevenue.value, 1664);
});

test("主播汇总父行补齐 ROI 字段别名", async () => {
  const apiModule = await import(pathToFileURL(path.join(srcDir, "api.js")).href);
  const row = apiModule.adaptInterpretGroup({
    id: "host-zeng",
    label: "曾广钰",
    sheetCount: 2,
    totalDurationMinutes: 300,
    metrics: {
      liveRevenue: { value: 11156 },
      netRevenue: { value: 9818.01 },
      qianchuanSpend: { value: 3255.56 },
      paymentRoi: { value: 3.43 },
      netRevenueRoi: { value: 3.02 },
    },
    sheets: [],
  });

  assert.equal(row.qianchuanPaymentRoi, 3.43);
  assert.equal(row.qianchuanNetRevenueRoi, 3.02);
  assert.equal(row.qianchuanSpend, 3255.56);
});

test("主播异常规则不再把低消耗高 ROI 当异常", async () => {
  const anomalyRules = await import(
    pathToFileURL(path.join(srcDir, "anomalyRules.js")).href
  );
  const row = anomalyRules.enrichAnomalyFields({
    sheetId: "nini-2026-06-07-1300",
    businessDate: "2026-06-07",
    accountName: "大号",
    hostName: "妮妮",
    timeRange: "13:00 - 15:00",
    gmv: 3924,
    netRevenue: 3878,
    qianchuanSpend: 0.29,
    paymentRoi: 13531.03,
    netRevenueRoi: 13372.41,
  });

  assert.equal(row.isAnomaly, false);
  assert.equal(row.anomalyReasonsText, "—");
  assert.deepEqual(row.anomalyFieldKeys, []);

  const anomalyRow = anomalyRules.enrichAnomalyFields({
    gmv: 0,
    netRevenue: -1,
    qianchuanSpend: 10,
    qianchuanPaymentRoi: 0,
  });
  assert.equal(anomalyRow.isAnomaly, true);
  assert.ok(anomalyRow.anomalyFieldKeys.includes("gmv"));
  assert.ok(anomalyRow.anomalyFieldKeys.includes("netRevenue"));
  assert.ok(anomalyRow.anomalyFieldKeys.includes("qianchuanSpend"));
  assert.ok(anomalyRow.anomalyFieldKeys.includes("qianchuanPaymentRoi"));
});

test("数据对比异常阈值基于历史分布标记高退款率", async () => {
  const anomalyRules = await import(
    pathToFileURL(path.join(srcDir, "anomalyRules.js")).href
  );
  const thresholds = await import(
    pathToFileURL(path.join(srcDir, "anomalyThresholds.js")).href
  );

  assert.equal(thresholds.DATA_COMPARISON_ANOMALY_THRESHOLDS.refundRateHigh, 20);
  assert.match(thresholds.ANOMALY_CELL_CLASS_NAME, /text-red-700/);
  assert.match(thresholds.ANOMALY_CELL_CLASS_NAME, /font-bold/);
  assert.match(thresholds.ANOMALY_CELL_CLASS_NAME, /underline/);
  assert.doesNotMatch(thresholds.ANOMALY_CELL_CLASS_NAME, /bg-red/);

  const normalRow = anomalyRules.enrichAnomalyFields({
    gmv: 1000,
    netRevenue: 900,
    returnRate: 19.99,
  });
  assert.equal(normalRow.isAnomaly, false);

  const highRefundRow = anomalyRules.enrichAnomalyFields({
    gmv: 1000,
    netRevenue: 900,
    returnRate: 20,
  });
  assert.equal(highRefundRow.isAnomaly, true);
  assert.ok(highRefundRow.anomalyReasons.includes("退款率偏高"));
  assert.ok(highRefundRow.anomalyFieldKeys.includes("returnRate"));
});

test("数据对比页包含通用汇总卡组件", () => {
  const summarySource = fs.readFileSync(
    path.join(srcDir, "components", "AccountSummary.jsx"),
    "utf8"
  );
  const combinedSource = fs.readFileSync(
    path.join(srcDir, "views", "CombinedComparisonView.jsx"),
    "utf8"
  );
  const qianchuanSource = fs.readFileSync(
    path.join(srcDir, "views", "QianchuanComparisonView.jsx"),
    "utf8"
  );

  assert.match(summarySource, /export default function AccountSummary/);
  assert.match(summarySource, /metrics = \[\]/);
  assert.match(summarySource, /primaryLabel/);
  assert.match(summarySource, /primaryValue/);
  assert.match(summarySource, /variant/);

  assert.match(combinedSource, /AccountSummary/);
  assert.match(combinedSource, /buildLiveMetrics/);
  assert.match(qianchuanSource, /AccountSummary/);
  assert.match(qianchuanSource, /buildQianchuanMetrics/);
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

test("数据对比页表格支持固定列、列设置和拖拽调序", () => {
  const dataTableSource = fs.readFileSync(
    path.join(srcDir, "components", "DataTable.jsx"),
    "utf8"
  );

  assert.match(dataTableSource, /STORAGE_PREFIX = "live-comparison\.table"/);
  assert.match(dataTableSource, /localStorage\.setItem/);
  assert.match(dataTableSource, /buildStickyOffsets/);
  assert.match(dataTableSource, /position = "sticky"/);
  assert.match(dataTableSource, /列设置/);
  assert.match(dataTableSource, /GripVertical/);
  assert.match(dataTableSource, /onDragStart/);
  assert.match(dataTableSource, /onDrop/);
  assert.match(dataTableSource, /toggleFixed/);
  assert.match(dataTableSource, /getSubRows/);
  assert.match(dataTableSource, /expandedKeys/);
  assert.match(dataTableSource, /展开单场明细/);
  assert.match(dataTableSource, /maxHeight/);
  assert.match(dataTableSource, /table-fixed/);
  assert.match(dataTableSource, /cellTitle/);
  assert.match(dataTableSource, /depth > 0/);
  assert.match(dataTableSource, /getCellClassName/);
  assert.match(dataTableSource, /cellClassName/);
  assert.match(dataTableSource, /buildAnomalyMeta/);
  assert.match(dataTableSource, /buildAnomalyMeta\(row, subRows\)/);
  assert.match(dataTableSource, /anomalyTitle/);
  assert.match(dataTableSource, /entry\.hasAnomaly/);
  assert.match(dataTableSource, /anomalyAnchorLabel/);
  assert.match(dataTableSource, /`异\$\{entry\.anomalyCount\}`/);
  assert.match(dataTableSource, /border-l-red-500/);
  assert.match(dataTableSource, /aria-label=\{anomalyTitle\(entry\)\}/);
});

test("数据对比页接入后端 interpret 接口", () => {
  const apiSource = fs.readFileSync(path.join(srcDir, "api.js"), "utf8");
  assert.match(apiSource, /\/api\/live-comparison\/interpret/);
  assert.match(apiSource, /fetchInterpret/);

  const dataLoaderSource = fs.readFileSync(path.join(srcDir, "dataLoaders.js"), "utf8");
  assert.match(dataLoaderSource, /fetchInterpret/);
});

test("数据对比页支持临时切换到千川数据实验视图且不替换直播视图", () => {
  const appSource = fs.readFileSync(path.join(srcDir, "App.jsx"), "utf8");
  const apiSource = fs.readFileSync(path.join(srcDir, "api.js"), "utf8");
  const dataLoaderSource = fs.readFileSync(path.join(srcDir, "dataLoaders.js"), "utf8");
  const qianchuanViewSource = fs.readFileSync(
    path.join(srcDir, "views", "QianchuanComparisonView.jsx"),
    "utf8"
  );
  const qianchuanModelSource = fs.readFileSync(
    path.join(srcDir, "qianchuanComparisonModel.js"),
    "utf8"
  );
  const combinedSource = fs.readFileSync(
    path.join(srcDir, "views", "CombinedComparisonView.jsx"),
    "utf8"
  );

  assert.match(appSource, /DATA_SOURCES/);
  assert.match(appSource, /直播数据/);
  assert.match(appSource, /千川数据（实验）/);
  assert.match(appSource, /loadLiveComparisonData/);
  assert.match(appSource, /loadQianchuanComparisonData/);
  assert.match(appSource, /liveComparison/);
  assert.match(appSource, /qianchuanComparison/);
  assert.match(appSource, /QianchuanComparisonView/);
  assert.match(appSource, /source:\s*dataSource/);
  assert.match(appSource, /dataSource === "live"/);
  assert.match(appSource, /dataSource === "qianchuan"/);
  assert.match(appSource, /两个来源独立读取、独立展示/);

  assert.match(dataLoaderSource, /loadHostComparisonData/);
  assert.match(dataLoaderSource, /loadLiveComparisonData/);
  assert.match(dataLoaderSource, /loadQianchuanComparisonData/);
  assert.match(
    dataLoaderSource,
    /export function loadLiveComparisonData\(params\) {\s*return fetchLiveComparisonInterpret\("daily"/
  );
  assert.match(
    dataLoaderSource,
    /export function loadQianchuanComparisonData\(params\) {\s*return fetchQianchuanComparisonInterpret\(\s*"qianchuanOperator"/
  );
  assert.match(apiSource, /fetchLiveComparisonInterpret/);
  assert.match(apiSource, /fetchQianchuanComparisonInterpret/);
  assert.match(apiSource, /dataSource:\s*"liveDataSheets"/);
  assert.match(apiSource, /dataSource:\s*"qianchuanDataSheets"/);
  assert.match(apiSource, /requireQianchuanData:\s*true/);
  assert.match(apiSource, /includeRawSheets:\s*true,\s*...options/);
  assert.match(qianchuanViewSource, /千川数据对比（实验）/);
  assert.match(qianchuanViewSource, /只显示已匹配千川数据单的场次/);
  assert.match(qianchuanModelSource, /QIANCHUAN_METRIC_META/);
  assert.match(qianchuanModelSource, /qianchuanMetricField/);
  assert.match(
    qianchuanModelSource,
    /grossAmount:\s*\["qianchuanGmv",\s*"qianchuanTotalPaidAmount"\]/
  );
  assert.doesNotMatch(qianchuanModelSource, /grossAmount:\s*\[\s*"liveRevenue"/);
  assert.match(qianchuanViewSource, /QIANCHUAN_COMPARISON_TABLE_FIELDS/);
  assert.match(qianchuanViewSource, /QIANCHUAN_HOURLY_TABLE_FIELDS/);
  assert.match(qianchuanViewSource, /GPM \/ 商品点击率/);
  assert.match(qianchuanViewSource, /1小时退款率 \/ 异常/);
  assert.match(qianchuanViewSource, /buildQianchuanAccountSummaries/);
  assert.match(qianchuanViewSource, /getCellClassName/);
  assert.match(qianchuanViewSource, /anomalyFieldKeys/);
  assert.doesNotMatch(qianchuanViewSource, /bg-red-50\/35|bg-red-50\/80|hover:bg-red-50\/60/);
  assert.doesNotMatch(qianchuanViewSource, /shrink-0 rounded bg-red-50 px-1\.5 py-0\.5 text-\[11px\] font-medium text-red-700/);
  assert.match(qianchuanModelSource, /QIANCHUAN_HOURLY_TABLE_FIELDS/);
  assert.match(qianchuanModelSource, /buildQianchuanAccountSummaries/);
  assert.match(qianchuanModelSource, /buildQianchuanAnomalyReasons/);
  assert.match(qianchuanModelSource, /qianchuanGrossAmount/);
  assert.match(qianchuanModelSource, /qianchuanNetAmount/);
  assert.match(qianchuanModelSource, /qianchuanSpend/);
  assert.match(qianchuanModelSource, /qianchuanExposureCount/);
  assert.match(qianchuanModelSource, /qianchuanOnlineViewers/);
  assert.match(qianchuanModelSource, /qianchuanProductClickRate/);
  assert.match(qianchuanViewSource, /观看 \/ 下播人数/);
  assert.match(qianchuanViewSource, /summary\.onlineViewers/);
  assert.match(qianchuanViewSource, /tableId="qianchuan-comparison"/);
  assert.match(qianchuanViewSource, /tableId="qianchuan-hourly-comparison"/);
  assert.match(combinedSource, /直播数据对比/);
  assert.match(combinedSource, /千川数据缺失不会影响本页场次展示/);
  assert.match(combinedSource, /<HostComparisonView/);
  assert.match(combinedSource, /<HourlyComparisonView/);
});

test("千川数据对比字段模型整理金额优先级和表格字段", async () => {
  const model = await import(
    pathToFileURL(path.join(srcDir, "qianchuanComparisonModel.js")).href
  );

  const row = model.normalizeQianchuanComparisonRow({
    qianchuanGmv: 2000,
    qianchuanTotalPaidAmount: 2200,
    qianchuanSpend: 100,
    qianchuanNetRevenue: 780,
    qianchuanTotalDealOrders: 5,
    qianchuanNetDealOrders: 3,
    qianchuanExposureCount: 500,
    qianchuanViewers: 50,
    qianchuanOnlineViewers: 9,
    qianchuanProductExposure: 100,
    qianchuanProductClicks: 10,
    qianchuanNewFans: 5,
    qianchuanShares: 1,
    qianchuanRefundAmount1h: 20,
    qianchuanLiveRefundAmount: 30,
  });
  assert.equal(row.qianchuanGrossAmount, 2000);
  assert.equal(row.qianchuanNetAmount, 780);
  assert.equal(row.qianchuanPaymentRoi, 20);
  assert.equal(row.qianchuanNetRevenueRoi, 7.8);
  assert.equal(row.qianchuanAverageOrderValue, 400);
  assert.equal(row.qianchuanNetAverageOrderValue, 260);
  assert.equal(row.qianchuanExposureViewRate, 10);
  assert.equal(row.qianchuanOnlineViewers, 9);
  assert.equal(row.qianchuanViewConversionRate, 10);
  assert.equal(row.qianchuanProductClickRate, 10);
  assert.equal(row.qianchuanFanConversionRate, 10);
  assert.equal(row.qianchuanShareRate, 2);
  assert.equal(row.qianchuanRefundRate1h, 1);
  assert.equal(row.qianchuanLiveRefundRate, 1.5);
  assert.equal(row.qianchuanGpm, 40000);
  assert.equal(row.isAnomaly, false);

  const fallbackRow = model.normalizeQianchuanComparisonRow({
    qianchuanGmv: 2000,
    qianchuanTotalPaidAmount: 2200,
    qianchuanSpend: 200,
    qianchuanNetPaidAmount: 1500,
  });
  assert.equal(fallbackRow.qianchuanGrossAmount, 2000);
  assert.equal(fallbackRow.qianchuanNetAmount, 1500);

  const summary = model.buildQianchuanComparisonSummary([
    row,
    {
      qianchuanSpend: 50,
      qianchuanGrossAmount: 500,
      qianchuanNetAmount: 400,
      qianchuanTotalDealOrders: 5,
      qianchuanNetDealOrders: 5,
      qianchuanExposureCount: 1000,
      qianchuanViewers: 100,
      qianchuanOnlineViewers: 7,
      qianchuanProductExposure: 200,
      qianchuanProductClicks: 20,
      qianchuanRefundAmount1h: 0,
      qianchuanLiveRefundAmount: 0,
    },
  ]);
  assert.equal(summary.spend, 150);
  assert.equal(summary.grossAmount, 2500);
  assert.equal(summary.netAmount, 1180);
  assert.equal(Math.round(summary.paymentRoi * 100) / 100, 16.67);
  assert.equal(summary.exposureViewRate, 10);
  assert.equal(summary.onlineViewers, 7);
  assert.equal(Math.round(summary.viewConversionRate * 100) / 100, 6.67);
  assert.equal(Math.round(summary.gpm * 100) / 100, 16666.67);
  assert.equal(summary.productClickRate, 10);
  assert.equal(summary.refundRate1h, 0.8);
  assert.equal(summary.liveRefundRate, 1.2);

  const partialTrafficSummary = model.buildQianchuanComparisonSummary([
    {
      qianchuanGrossAmount: 1000,
      qianchuanViewers: 100,
    },
    {
      qianchuanGrossAmount: 500,
      qianchuanViewers: 50,
      qianchuanExposureCount: 1000,
    },
  ]);
  assert.equal(partialTrafficSummary.exposureViewRate, 5);

  const partialConversionSummary = model.buildQianchuanComparisonSummary([
    {
      qianchuanGrossAmount: 1000,
      qianchuanTotalDealOrders: 13,
    },
    {
      qianchuanGrossAmount: 500,
      qianchuanTotalDealOrders: 4,
      qianchuanViewers: 1000,
    },
  ]);
  assert.equal(partialConversionSummary.viewConversionRate, 0.4);

  const accountSummaries = model.buildQianchuanAccountSummaries([
    { ...row, accountName: "大号" },
    { ...fallbackRow, accountName: "小号" },
  ]);
  assert.deepEqual(
    accountSummaries.map((item) => item.accountName),
    ["整个直播间", "大号", "小号"]
  );
  assert.deepEqual(model.buildQianchuanAccountSummaries([]), []);

  const anomalyRow = model.normalizeQianchuanComparisonRow({
    qianchuanSpend: 100,
    qianchuanGmv: 0,
    qianchuanNetRevenue: -1,
  });
  assert.equal(anomalyRow.isAnomaly, true);
  assert.ok(anomalyRow.anomalyFieldKeys.includes("qianchuanSpend"));
  assert.ok(anomalyRow.anomalyFieldKeys.includes("qianchuanGrossAmount"));
  assert.ok(anomalyRow.anomalyFieldKeys.includes("qianchuanNetAmount"));
  assert.ok(anomalyRow.anomalyFieldKeys.includes("qianchuanPaymentRoi"));

  const highRefundRow = model.normalizeQianchuanComparisonRow({
    qianchuanSpend: 100,
    qianchuanGmv: 1000,
    qianchuanNetRevenue: 900,
    qianchuanRefundRate1h: 20,
    qianchuanLiveRefundRate: 19.99,
  });
  assert.equal(highRefundRow.isAnomaly, true);
  assert.ok(highRefundRow.anomalyReasons.includes("1小时退款率偏高"));
  assert.ok(highRefundRow.anomalyFieldKeys.includes("qianchuanRefundRate1h"));
  assert.equal(
    highRefundRow.anomalyFieldKeys.includes("qianchuanLiveRefundRate"),
    false
  );

  assert.ok(model.QIANCHUAN_COMPARISON_TABLE_FIELDS.some(
    (field) => field.key === "qianchuanOnlineViewers" && field.kind === "counter"
  ));
  assert.ok(model.QIANCHUAN_COMPARISON_TABLE_FIELDS.some(
    (field) => field.key === "qianchuanProductClickRate" && field.kind === "ratio"
  ));
  assert.ok(model.QIANCHUAN_HOURLY_TABLE_FIELDS.some(
    (field) =>
      field.key === "qianchuanHourlySpend" &&
      field.anomalyKeys.includes("qianchuanSpend")
  ));
});

test("账号汇总卡使用通用 AccountSummary 组件并展示关键指标", () => {
  const summarySource = fs.readFileSync(
    path.join(srcDir, "components", "AccountSummary.jsx"),
    "utf8"
  );
  const combinedSource = fs.readFileSync(
    path.join(srcDir, "views", "CombinedComparisonView.jsx"),
    "utf8"
  );

  assert.match(summarySource, /export default function AccountSummary/);
  assert.match(summarySource, /metrics/);
  assert.match(summarySource, /primaryLabel/);
  assert.match(summarySource, /primaryValue/);

  assert.match(combinedSource, /buildLiveMetrics/);
  assert.match(combinedSource, /AccountSummary/);
  assert.match(combinedSource, /整体支付金额 \/ 净成交金额/);
  assert.match(combinedSource, /metricValue\(s\.metrics, "netRevenue"\)/);
  assert.match(combinedSource, /latestMetricValue\(sheets, "onlineViewers"\)/);
  assert.match(combinedSource, /firstSheetMetricValue\(s, "qianchuanExposureCount", "exposureCount"\)/);
  assert.match(combinedSource, /costPerThousandExposure:\s*\n\s*spend > 0 && exposureCount > 0 \? \(spend \/ exposureCount\) \* 1000 : null/);
  assert.doesNotMatch(combinedSource, /qianchuanNetRevenue/);
  assert.match(combinedSource, /netRevenueRoi:\s*spend > 0 \? netRevenue \/ spend : null/);
});

test("整体汇总先展示直播间整体再展示大小号", () => {
  const summarySource = fs.readFileSync(
    path.join(srcDir, "components", "AccountSummary.jsx"),
    "utf8"
  );
  const combinedSource = fs.readFileSync(
    path.join(srcDir, "views", "CombinedComparisonView.jsx"),
    "utf8"
  );

  assert.match(combinedSource, /ACCOUNT_SUMMARY_ORDER = \["大号", "小号"\]/);
  assert.match(combinedSource, /buildAccountSummary\("整个直播间", sheets\)/);
  assert.match(combinedSource, /整体 \/ 大号 \/ 小号/);
  assert.match(combinedSource, /overallSummary/);
  assert.match(combinedSource, /variant="overall"/);
  assert.match(combinedSource, /lg:grid-cols-2/);
  assert.match(summarySource, /caption/);
});

test("主播综合能力表压缩展示覆盖时段", () => {
  const hostSource = fs.readFileSync(
    path.join(srcDir, "views", "HostComparisonView.jsx"),
    "utf8"
  );
  const hourlySource = fs.readFileSync(
    path.join(srcDir, "views", "HourlyComparisonView.jsx"),
    "utf8"
  );
  const utilsSource = fs.readFileSync(path.join(srcDir, "utils.js"), "utf8");
  const coverageSource = fs.readFileSync(
    path.join(srcDir, "components", "CoverageText.jsx"),
    "utf8"
  );

  assert.match(hostSource, /buildTimeCoverage/);
  assert.match(hostSource, /uniqueTimeRanges/);
  assert.match(hostSource, /summary: `\$\{formatMinutes\(ranges\[0\]\.start\)\}-/);
  assert.match(hostSource, /· \$\{ranges\.length\}段/);
  assert.match(hostSource, /CoverageText/);
  assert.match(hourlySource, /CoverageText/);
  assert.match(utilsSource, /compactDate/);
  assert.match(utilsSource, /summary: `\$\{compactDate\(first\)\}-\$\{compactDate\(last\)\} · \$\{dates\.length\}天`/);
  assert.match(coverageSource, /title=\{detail\}/);
  assert.match(hostSource, /sortable: false/);
});

test("主播和每小时效率表支持展开单场明细并默认展示字段", () => {
  const hostSource = fs.readFileSync(
    path.join(srcDir, "views", "HostComparisonView.jsx"),
    "utf8"
  );
  const hourlySource = fs.readFileSync(
    path.join(srcDir, "views", "HourlyComparisonView.jsx"),
    "utf8"
  );
  const appSource = fs.readFileSync(path.join(srcDir, "App.jsx"), "utf8");
  const apiSource = fs.readFileSync(path.join(srcDir, "api.js"), "utf8");
  const dataLoaderSource = fs.readFileSync(
    path.join(srcDir, "dataLoaders.js"),
    "utf8"
  );
  const streamersRosterSource = fs.readFileSync(
    path.join(
      __dirname,
      "..",
      "frontend",
      "dashboard",
      "src",
      "streamers",
      "components",
      "StreamerRosterList.jsx"
    ),
    "utf8"
  );
  const streamerDetailSource = fs.readFileSync(
    path.join(__dirname, "..", "frontend", "dashboard", "src", "views", "StreamerDetailView.jsx"),
    "utf8"
  );
  const hostDetailSource = fs.readFileSync(
    path.join(srcDir, "views", "HostDetailView.jsx"),
    "utf8"
  );
  const hostDetailModelSource = fs.readFileSync(
    path.join(srcDir, "hostDetailModel.js"),
    "utf8"
  );
  const anomalyRulesSource = fs.readFileSync(
    path.join(srcDir, "anomalyRules.js"),
    "utf8"
  );
  const sessionDetailSource = fs.readFileSync(
    path.join(srcDir, "views", "SessionDetailView.jsx"),
    "utf8"
  );
  const sessionLinkSource = fs.readFileSync(
    path.join(srcDir, "components", "SessionDetailLink.jsx"),
    "utf8"
  );
  const dateRangeFilterSource = fs.readFileSync(
    path.join(srcDir, "components", "DateRangeFilter.jsx"),
    "utf8"
  );
  const dataTableSource = fs.readFileSync(
    path.join(srcDir, "components", "DataTable.jsx"),
    "utf8"
  );

  assert.match(hostSource, /accountStructure/);
  assert.match(hostSource, /adaptSheetToComparisonRow/);
  assert.match(hostSource, /enrichAnomalyFields/);
  assert.match(hostSource, /getSubRows=\{\(row\) => row\.detailRows \|\| \[\]\}/);
  assert.match(hostSource, /tableId="host-comparison"/);
  assert.match(hostSource, /主播汇总 \/ 单场详情/);
  assert.match(hostSource, /GMV（成交金额）/);
  assert.match(hostSource, /净成交ROI（净成交\/消耗）/);
  assert.match(hostSource, /下播在线人数/);
  assert.match(hostSource, /exposureEntryRate/);
  assert.match(hostSource, /refundAmount/);
  assert.match(hostSource, /SessionDetailLink/);
  assert.match(hostSource, /getCellClassName/);
  assert.match(hostSource, /anomalyFieldKeys/);
  assert.doesNotMatch(hostSource, /bg-red-50\/35|bg-red-50\/80|hover:bg-red-50\/60/);
  assert.doesNotMatch(hostSource, /shrink-0 rounded bg-red-50 px-1\.5 py-0\.5 text-\[11px\] font-medium text-red-700/);
  assert.match(dataTableSource, /buildAnomalyMeta\(row, subRows\)/);
  assert.match(dataTableSource, /entry\.hasAnomaly/);
  assert.match(dataTableSource, /anomalyTitle/);
  assert.doesNotMatch(hostSource, /onOpenHost/);
  assert.doesNotMatch(hostSource, /defaultHidden/);
  assert.doesNotMatch(hostSource, /onSelectHost/);

  assert.match(hourlySource, /accountStructure/);
  assert.match(hourlySource, /adaptSheetToComparisonRow/);
  assert.match(hourlySource, /enrichAnomalyFields/);
  assert.match(hourlySource, /getSubRows=\{\(row\) => row\.detailRows \|\| \[\]\}/);
  assert.match(hourlySource, /tableId="hourly-comparison"/);
  assert.match(hourlySource, /每小时曝光次数/);
  assert.match(hourlySource, /每小时净成交金额/);
  assert.match(hourlySource, /exposureEntryRate/);
  assert.match(hourlySource, /SessionDetailLink/);
  assert.match(hourlySource, /getCellClassName/);
  assert.match(hourlySource, /anomalyFieldKeys/);
  assert.match(hourlySource, /anomalyKeys: \["gmv"\]/);
  assert.match(hourlySource, /anomalyKeys: \["qianchuanSpend", "spend"\]/);
  assert.doesNotMatch(hourlySource, /bg-red-50\/35|bg-red-50\/80|hover:bg-red-50\/60/);
  assert.doesNotMatch(hourlySource, /defaultHidden/);

  assert.match(appSource, /loadSessionDetailData/);
  assert.doesNotMatch(appSource, /loadHostDetailData/);
  assert.match(appSource, /\/live-comparison\/session\/\$\{nextSheetId\}/);
  assert.doesNotMatch(appSource, /\/live-comparison\/host/);
  assert.match(apiSource, /fetchHostSessions/);
  assert.match(apiSource, /\/api\/live-comparison\/hosts\/\$\{encodeURIComponent\(hostName\)\}\/sessions/);
  assert.match(apiSource, /URLSearchParams/);
  assert.match(apiSource, /startDate/);
  assert.match(apiSource, /endDate/);
  assert.match(dataLoaderSource, /loadHostDetailData/);
  assert.match(dataLoaderSource, /resolveDateRange\(params\)/);
  assert.match(streamersRosterSource, /\/streamers\/\$\{encodeURIComponent\(streamer\.name\)\}/);
  assert.match(streamerDetailSource, /loadHostDetailData/);
  assert.match(streamerDetailSource, /DateRangeFilter/);
  assert.match(streamerDetailSource, /buildDateRangeParams/);
  assert.match(streamerDetailSource, /HostDetailView/);
  assert.match(streamerDetailSource, /主播管理 · 主播详情/);
  assert.match(streamerDetailSource, /api\.get\("\/api\/schedules\/streamers"\)/);
  assert.match(streamerDetailSource, /切换主播/);
  assert.match(streamerDetailSource, /streamerOptionRooms/);
  assert.match(streamerDetailSource, /aria-haspopup="listbox"/);
  assert.match(streamerDetailSource, /搜索主播或直播间/);
  assert.doesNotMatch(streamerDetailSource, /<select/);
  assert.match(streamerDetailSource, /\/streamers\/\$\{encodeURIComponent\(nextHostName\)\}/);
  assert.match(streamerDetailSource, /\/live-comparison\/session\/\$\{sheetId\}/);
  assert.match(hostDetailSource, /DataTable/);
  assert.match(hostDetailSource, /tableId="host-detail-sessions"/);
  assert.match(hostDetailSource, /ANOMALY_CELL_CLASS_NAME/);
  assert.match(hostDetailSource, /getCellClassName/);
  assert.match(hostDetailSource, /anomalyFieldKeys/);
  assert.doesNotMatch(hostDetailSource, /bg-red-50\/35|bg-red-50\/80|hover:bg-red-50\/60/);
  assert.match(hostDetailSource, /有效汇总/);
  assert.match(hostDetailSource, /按当前异常规则排除后汇总/);
  assert.match(hostDetailSource, /buildHostActivitySummary/);
  assert.match(hostDetailSource, /buildHostDetailRows/);
  assert.match(hostDetailSource, /buildHostSummary/);
  assert.match(hostDetailSource, /buildHostAccountSummaries/);
  assert.match(hostDetailSource, /直播天数 \/ 场数/);
  assert.match(hostDetailSource, /直播时长/);
  assert.match(hostDetailSource, /formatDurationHours\(activitySummary\.durationHours\)/);
  assert.match(hostDetailSource, /includedCount/);
  assert.match(hostDetailSource, /excludedCount/);
  assert.match(hostDetailSource, /详细场次/);
  assert.match(hostDetailSource, /整体支付金额/);
  assert.match(hostDetailSource, /曝光次数 \/ 观看人数/);
  assert.match(hostDetailSource, /曝光进入率/);
  assert.match(hostDetailSource, /观看成交率/);
  assert.match(hostDetailSource, /AccountSummaryCard/);
  assert.match(hostDetailSource, /纳入 \{formatMetric\(item\.includedCount, "counter"\)\} 场/);
  assert.match(hostDetailSource, /整体支付金额 \/ 净成交金额/);
  assert.match(hostDetailSource, /item\.accountName/);
  assert.match(hostDetailModelSource, /enrichAnomalyFields/);
  assert.match(hostDetailModelSource, /export const ACCOUNT_ORDER = \["大号", "小号"\]/);
  assert.match(hostDetailModelSource, /const exposureCount = sumRows\(includedRows, "exposureCount"\)/);
  assert.match(hostDetailModelSource, /exposureEntryRate: divide\(cumulativeViewers, exposureCount, 100\)/);
  assert.match(hostDetailModelSource, /viewConversionRate: divide\(dealPeople, cumulativeViewers, 100\)/);
  assert.match(hostDetailModelSource, /const liveRows = rows\.filter\(\(row\) => row\.status !== "not_started"\)/);
  assert.match(hostDetailModelSource, /durationHours: sumRows\(liveRows, "durationHours"\) \|\| 0/);
  assert.doesNotMatch(hostDetailSource, /adaptSheetToComparisonRow/);
  assert.doesNotMatch(hostDetailSource, /enrichAnomalyFields/);
  assert.match(anomalyRulesSource, /NORMAL_MISSING_NET_REVENUE_SESSIONS/);
  assert.match(anomalyRulesSource, /"186"/);
  assert.match(anomalyRulesSource, /"188"/);
  assert.match(anomalyRulesSource, /缺整体支付金额/);
  assert.match(anomalyRulesSource, /缺净成交金额/);
  assert.match(anomalyRulesSource, /退款率偏高/);
  assert.match(anomalyRulesSource, /支付 ROI < 1/);
  assert.match(anomalyRulesSource, /有消耗无成交/);
  assert.doesNotMatch(anomalyRulesSource, /LOW_SPEND_ROI_MAX_SPEND/);
  assert.doesNotMatch(anomalyRulesSource, /EXTREME_ROI_THRESHOLD/);
  assert.doesNotMatch(anomalyRulesSource, /低消耗 ROI 失真/);
  assert.doesNotMatch(hostDetailSource, /状态未确认/);
  assert.doesNotMatch(hostDetailSource, /净成交高于支付/);
  assert.doesNotMatch(hostDetailSource, /退款高于支付/);
  assert.match(hostDetailSource, /SessionDetailLink/);
  assert.doesNotMatch(hostDetailSource, /LineChart|BarChart|PieChart|RadarChart|ScatterChart|FunnelChart/);
  assert.doesNotMatch(appSource, /detailHost/);
  assert.match(sessionLinkSource, /查看单场详情/);
  assert.match(sessionDetailSource, /直播数据/);
  assert.match(sessionDetailSource, /千川数据/);
  assert.match(sessionDetailSource, /千川素材数据（待接入）/);
  assert.match(sessionDetailSource, /关联千川数据单/);
  assert.match(dateRangeFilterSource, /实时/);
  assert.match(dateRangeFilterSource, /近1天/);
  assert.match(dateRangeFilterSource, /SingleMonthCalendar/);
  assert.ok(
    fs.existsSync(path.join(srcDir, "views", "HostDetailView.jsx")),
    "主播详情页组件应存在"
  );
});

test("数据对比页聚焦两个可展开分析表且不承载核对明细", () => {
  const combinedSource = fs.readFileSync(
    path.join(srcDir, "views", "CombinedComparisonView.jsx"),
    "utf8"
  );
  const sessionFile = path.join(
    srcDir,
    "views",
    "SessionDetailComparisonView.jsx"
  );

  assert.doesNotMatch(combinedSource, /VIEW_TABS/);
  assert.doesNotMatch(combinedSource, /activeView/);
  assert.doesNotMatch(combinedSource, /SessionDetailComparisonView/);
  assert.doesNotMatch(combinedSource, /场次明细/);
  assert.doesNotMatch(combinedSource, /SlotComparisonView/);
  assert.match(combinedSource, /<HostComparisonView/);
  assert.match(combinedSource, /<HourlyComparisonView/);
  assert.match(combinedSource, /主播表看综合人效并展开单场证据/);
  assert.ok(!fs.existsSync(sessionFile), "核对明细组件不应留在数据对比页");
  assert.ok(
    !fs.existsSync(path.join(srcDir, "views", "SlotComparisonView.jsx")),
    "独立时段对比组件不应留在数据对比页"
  );
});

test("数据对比页时间筛选把近1天放到主入口并保留自然周期面板", () => {
  const appSource = fs.readFileSync(path.join(srcDir, "App.jsx"), "utf8");
  const filterSource = fs.readFileSync(
    path.join(srcDir, "components", "DateRangeFilter.jsx"),
    "utf8"
  );
  const panelSource = fs.readFileSync(
    path.join(srcDir, "components", "MoreRangePanel.jsx"),
    "utf8"
  );
  const dataLoaderSource = fs.readFileSync(
    path.join(srcDir, "dataLoaders.js"),
    "utf8"
  );

  assert.match(
    filterSource,
    /const VISIBLE_TYPE_IDS = \["realtime", "last1Day", "last7", "custom"\]/
  );
  assert.match(
    filterSource,
    /"last30",\s*"last90",\s*"naturalDay",\s*"naturalWeek",\s*"naturalMonth"/
  );
  assert.match(appSource, /DateRangeFilter/);
  assert.match(filterSource, /MoreRangePanel/);
  assert.match(filterSource, /w-\[420px\]/);
  assert.match(filterSource, /grid-cols-\[112px_1fr\]/);
  assert.match(panelSource, /DayPicker/);
  assert.match(panelSource, /WeekPicker/);
  assert.match(panelSource, /MonthPicker/);
  assert.match(dataLoaderSource, /if \(type === "naturalDay"\) {\s*return \{ startDate: date, endDate: date \};\s*}/);
  assert.match(dataLoaderSource, /return getWeekRange\(date\);/);
  assert.match(dataLoaderSource, /return getMonthRange\(date\);/);
});

test("直播工作台侧栏桌面端固定在视口避免长表格滚动错位", () => {
  const sidebarSource = fs.readFileSync(
    path.join(__dirname, "..", "frontend", "dashboard", "src", "components", "Sidebar.jsx"),
    "utf8"
  );

  assert.match(sidebarSource, /md:sticky/);
  assert.match(sidebarSource, /md:top-0/);
  assert.doesNotMatch(sidebarSource, /md:static/);
});
