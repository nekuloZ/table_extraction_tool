const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const modelUrl = pathToFileURL(
  path.join(
    __dirname,
    "..",
    "frontend",
    "dashboard",
    "src",
    "qianchuan-data",
    "lib",
    "dashboardEvidence.js"
  )
).href;

const componentFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "qianchuan-data",
  "components",
  "QianchuanDashboardEvidence.jsx"
);

test("千川趋势证据只展示接口中的真实时间点，并保留零值", async () => {
  const { qianchuanTrendPoints } = await import(modelUrl);
  const points = qianchuanTrendPoints([
    {
      Date: "07/13 14:00",
      total_order_settle_amount_realtime_for_roi2_1h: 0,
      stat_real_cost_for_roi2: 12.34,
    },
    { Date: "07/13 14:05" },
  ]);

  assert.deepEqual(points, [
    {
      id: "07/13 14:00-0",
      time: "07/13 14:00",
      netRevenue: 0,
      spend: 12.34,
    },
  ]);
});


test("千川数据单详情将结构化证据和截图复核分开呈现", () => {
  const component = fs.readFileSync(componentFile, "utf8");
  assert.match(component, /结构化采集证据/);
  assert.match(component, /字段完整度/);
  assert.match(component, /5 分钟趋势/);
  assert.match(component, /本场暂无结构化采集记录/);
  assert.match(component, /connectNulls=\{false\}/);
});

test("千川结构化证据模型清楚区分无记录、趋势和动作状态", async () => {
  const { buildQianchuanDashboardEvidenceState } = await import(modelUrl);

  assert.deepEqual(buildQianchuanDashboardEvidenceState([]), {
    status: "empty",
    latest: null,
    trendPoints: [],
  });

  const state = buildQianchuanDashboardEvidenceState([
    {
      status: "imported",
      metricsCount: 36,
      trend: { availability: "available", pointCount: 2, rows: [] },
      actionLog: { availability: "no_records", eventCount: 0 },
    },
  ]);
  assert.equal(state.metricCount, 36);
  assert.equal(state.trendAvailability, "available");
  assert.equal(state.trendPointCount, 2);
  assert.equal(state.actionAvailability, "no_records");
});
