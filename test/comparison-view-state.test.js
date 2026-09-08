const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const moduleUrl = pathToFileURL(
  path.join(__dirname, "..", "frontend", "dashboard", "src", "comparison", "comparisonViewState.js")
).href;

const data = {
  accounts: [{
    accountId: 41,
    dates: [{ chains: [{ chainId: "chain-1" }, { chainId: "chain-2" }] }],
  }],
};

test("product/account request contexts isolate the same formal account under different products", async () => {
  const {comparisonViewContextKey} = await import(moduleUrl);
  const scope = {source:"live",startDate:"2026-09-10",endDate:"2026-09-10",accountId:42};
  const keys = ["all","unclassified",1,2].map(productId=>comparisonViewContextKey({...scope,productId}));
  assert.equal(new Set(keys).size,4);
  assert.notEqual(keys[2],comparisonViewContextKey({...scope,productId:1,accountId:43}));
});

test("comparison view state 只恢复当前响应中存在的账号和链，并让焦点回退到最新选择", async () => {
  const { restoreComparisonViewState } = await import(moduleUrl);
  const restored = restoreComparisonViewState({
    accountId: 41,
    selectedChainIds: ["missing", "chain-1", "chain-2"],
    focusChainId: "missing",
    chainViewMode: "matrix",
  }, data);

  assert.deepEqual(restored.selectedChainIds, ["chain-1", "chain-2"]);
  assert.equal(restored.focusChainId, "chain-2");
  assert.equal(restored.accountId, 41);
  assert.equal(restored.chainViewMode, "matrix");
});

test("comparison view state 使用有界 LRU，且不以展示名称作为上下文键", async () => {
  const { MAX_COMPARISON_VIEW_CONTEXTS, comparisonViewContextKey, rememberComparisonViewState } = await import(moduleUrl);
  const cache = new Map();
  for (let index = 0; index < MAX_COMPARISON_VIEW_CONTEXTS + 3; index += 1) {
    rememberComparisonViewState(cache, `live|2|2026-08-${String(index + 1).padStart(2, "0")}|2026-08-${String(index + 1).padStart(2, "0")}`, { accountId: index + 1 });
  }

  assert.equal(cache.size, MAX_COMPARISON_VIEW_CONTEXTS);
  assert.equal(cache.has("live|2|2026-08-01|2026-08-01"), false);
  assert.equal(comparisonViewContextKey({ source: "live", roomId: 2, startDate: "2026-08-16", endDate: "2026-08-22" }), "live|2|2026-08-16|2026-08-22");
});

test("comparison view state 将旧 groupId 迁移给链路 tab，并保持账号 tab 独立", async () => {
  const { createComparisonViewState } = await import(moduleUrl);
  const migrated = createComparisonViewState({ groupId: "traffic", accountMetricGroupId: "hourly" });

  assert.equal(migrated.chainMetricGroupId, "traffic");
  assert.equal(migrated.accountMetricGroupId, "hourly");
  assert.equal(Object.hasOwn(migrated, "groupId"), false);
});
