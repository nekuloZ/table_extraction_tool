const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const moduleUrl = pathToFileURL(
  path.join(__dirname, "..", "frontend", "dashboard", "src", "demo", "scenarioState.js")
).href;

test("performance scenarios exercise the current endpoint: slow scope, first error, retry", async () => {
  const { createDemoScenarioController } = await import(moduleUrl);
  const controller = createDemoScenarioController();
  const path = "/api/streamer-comparison/performance?source=live&productId=901";
  controller.setScenario({ target: "streamer-comparison", mode: "streamer-availability-race" });
  assert.equal(controller.prepareRequest({ path }).delay, 1200);
  assert.equal(controller.prepareRequest({ path: path.replace("live", "qianchuan") }).delay, 0);
  controller.setScenario({ mode: "streamer-availability-error" });
  assert.equal(controller.prepareRequest({ path }).shouldError, true);
  assert.equal(controller.prepareRequest({ path }).shouldError, false);
});

test("performance current-only removes baseline evidence and comparison, never invents zero", async () => {
  const { createDemoScenarioController } = await import(moduleUrl);
  const { buildDemoStreamerPerformance } = await import(pathToFileURL(path.join(__dirname, "../frontend/dashboard/src/demo/fixtures/streamerPerformance.js")));
  const state = await import(pathToFileURL(path.join(__dirname, "../frontend/dashboard/src/streamer-comparison/performanceState.js")));
  const { performanceComparisonView } = await import(pathToFileURL(path.join(__dirname, "../frontend/dashboard/src/streamer-comparison/performanceModel.js")));
  const controller = createDemoScenarioController();
  controller.setScenario({ target: "streamer-comparison", mode: "streamer-current-only" });
  for (const source of ["live", "qianchuan"]) {
    const original = { data: buildDemoStreamerPerformance({source,productId:901,startDate:"2026-09-09",endDate:"2026-09-15"}) };
    const snapshot = structuredClone(original);
    const result = controller.applyResult(original, controller.prepareRequest({ path: "/api/streamer-comparison/performance?source=" + source }));
    assert.equal(result.data.streamers[0].baseline, null);
    assert.deepEqual(result.data.streamers[0].comparisonMetrics, {});
    assert.equal(result.data.accountOptions[0].baseline, false);
    assert.equal(result.data.periodCoverage.baseline.included, 0);
    assert.equal(result.data.accountBreakdowns[1][0].baseline, null);
    assert.deepEqual(Object.keys(result.data.evidenceById), [source + ":1"]);
    const scope = { source, productId: 901, startDate: "2026-09-09", endDate: "2026-09-15" };
    const pending = state.reducePerformanceRequest(state.initialPerformanceState(), { type: "start", id: 1, scope });
    assert.equal(state.reducePerformanceRequest(pending, { type: "success", id: 1, data: result.data, receivedAt: 1 }).status, "success");
    const view = performanceComparisonView(result.data.streamers[0], source === "live" ? "netRevenue" : "qianchuanNetRevenue");
    assert.equal(view.baseline.text, "—");
    assert.equal(view.relativeStatus, "缺上期数据");
    assert.equal(view.delta, "—");
    assert.deepEqual(original, snapshot);
  }
});

const comparisonResult = {
  data: {
    source: "live",
    summary: {
      roomTotal: { chainCount: 2, metrics: { liveRevenue: { value: 120 } } },
      accountTotals: [{ accountId: 41, accountName: "大号", metrics: { liveRevenue: { value: 120 } } }],
    },
    comparison: { accountTotals: [{ accountId: 41, availability: "available" }] },
    accounts: [{
      accountId: 41,
      accountName: "大号",
      dates: [{
        businessDate: "2026-08-22",
        chains: [{ chainId: "chain-1", metrics: { liveRevenue: { value: 120 } } }],
      }],
    }],
  },
};

test("comparison-chains-empty 只清空连续直播链，保留账号汇总、基准比较与日期事实", async () => {
  const { createDemoScenarioController } = await import(moduleUrl);
  const controller = createDemoScenarioController();
  controller.setScenario({ target: "comparison", mode: "comparison-chains-empty" });
  const effect = controller.prepareRequest({ path: "/api/live-comparison/chains?source=live" });
  const result = controller.applyResult(comparisonResult, effect);

  assert.equal(effect.target, "comparison");
  assert.equal(effect.isComparisonChainsEmpty, true);
  assert.deepEqual(result.data.summary, comparisonResult.data.summary);
  assert.deepEqual(result.data.comparison, comparisonResult.data.comparison);
  assert.equal(result.data.accounts.length, 1);
  assert.equal(result.data.accounts[0].dates.length, 1);
  assert.deepEqual(result.data.accounts[0].dates[0].chains, []);
  assert.equal(comparisonResult.data.accounts[0].dates[0].chains.length, 1);
});
