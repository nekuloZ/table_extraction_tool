const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const moduleUrl = pathToFileURL(
  path.join(__dirname, "..", "frontend", "dashboard", "src", "demo", "scenarioState.js")
).href;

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
