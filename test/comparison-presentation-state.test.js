const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const moduleUrl = pathToFileURL(
  path.join(__dirname, "..", "frontend", "dashboard", "src", "comparison", "comparisonPresentationState.js")
).href;

const data = {
  source: "live",
  startDate: "2026-08-16",
  endDate: "2026-08-22",
  comparisonAvailability: { status: "available", reason: "" },
  summary: {
    roomTotal: { durationMinutes: 720, metrics: { liveRevenue: { value: 3000 } } },
    accountTotals: [
      { accountId: 41, accountName: "大号", metrics: { liveRevenue: { value: 2000 } } },
      { accountId: 52, accountName: "小号", metrics: { liveRevenue: { value: 1000 } } },
    ],
  },
  comparison: {
    roomTotal: { metrics: { liveRevenue: { delta: 100 } } },
    accountTotals: [{ accountId: 52, availability: "available", metrics: { liveRevenue: { delta: 20 } } }],
  },
};

test("presentation state 默认选择账号表首个有效汇总账号，并立即回退失效选择", async () => {
  const { createComparisonPresentation } = await import(moduleUrl);
  const presentation = createComparisonPresentation(data, {
    accountId: 999,
    accountMetricGroupId: "missing",
  });

  assert.equal(presentation.account.accountId, 41);
  assert.equal(presentation.account.account.accountName, "大号");
  assert.equal(presentation.account.didFallback, true);
  assert.equal(presentation.account.comparison, null);
  assert.equal(presentation.accountMetricGroupId, "business");
  assert.equal(presentation.overall.summary.durationMinutes, 720);
  assert.equal(presentation.overall.comparison.metrics.liveRevenue.delta, 100);
});

test("presentation state 保留有效账号选择和来源可用的完整指标 tab", async () => {
  const { createComparisonPresentation } = await import(moduleUrl);
  const presentation = createComparisonPresentation(data, {
    accountId: 52,
    accountMetricGroupId: "hourly",
  });

  assert.equal(presentation.account.accountId, 52);
  assert.equal(presentation.account.didFallback, false);
  assert.equal(presentation.account.comparison.accountId, 52);
  assert.equal(presentation.accountMetricGroupId, "hourly");
  assert.deepEqual(presentation.accountMetricGroups.map((group) => group.id), ["business", "traffic", "efficiency", "hourly"]);
});

test("账号周期 scope 优先使用服务端 baseline，而不是兼容回退范围", async () => {
  const { createComparisonPresentation } = await import(moduleUrl);
  const presentation = createComparisonPresentation(
    {
      ...data,
      baseline: { startDate: "2026-08-09", endDate: "2026-08-15" },
    },
    { accountId: 52 },
    { startDate: "2026-08-08", endDate: "2026-08-14" }
  );

  assert.equal(presentation.account.scope.showChange, true);
  assert.deepEqual(presentation.account.scope.parts, [
    { label: "本期", value: "2026/08/16 — 2026/08/22 · 0 条直播链 · 实际直播时长待补录" },
    { label: "对比", value: "2026/08/09 — 2026/08/15 · 前一等长周期" },
  ]);
});

test("账号周期 scope 只在账号可比且服务端范围缺失时使用兼容回退", async () => {
  const { createComparisonPresentation } = await import(moduleUrl);
  const fallbackBaselineRange = { startDate: "2026-08-09", endDate: "2026-08-15" };
  const fallbackPresentation = createComparisonPresentation(data, { accountId: 52 }, fallbackBaselineRange);
  const missingBaselinePresentation = createComparisonPresentation(
    {
      ...data,
      comparisonAvailability: { status: "partial", reason: "" },
    },
    { accountId: 41 },
    fallbackBaselineRange
  );

  assert.equal(fallbackPresentation.account.scope.showChange, true);
  assert.equal(
    fallbackPresentation.account.scope.parts[1].value,
    "2026/08/09 — 2026/08/15 · 前一等长周期"
  );
  assert.equal(missingBaselinePresentation.account.scope.showChange, false);
  assert.equal(
    missingBaselinePresentation.account.scope.parts[1].value,
    "该账号无可比基准 · 仅展示本期"
  );
  assert.equal(missingBaselinePresentation.overall.scope.showChange, true);
});
