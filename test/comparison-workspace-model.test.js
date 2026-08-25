const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const moduleUrl = pathToFileURL(
  path.join(__dirname, "..", "frontend", "dashboard", "src", "comparison", "workspaceModel.js")
).href;

const data = {
  accounts: [
    {
      accountId: 41,
      accountName: "大号",
      roomName: "吹风机直播间",
      dates: [{
        businessDate: "2026-08-22",
        chains: [
          { chainId: "chain-1", startMinute: 600, endMinute: 720 },
          { chainId: "chain-2", startMinute: 780, endMinute: 900 },
        ],
      }],
    },
  ],
};

test("workspace model 派生展示链而不修改来源数据，并立即过滤失效选择", async () => {
  const { flattenComparisonChains, resolveEffectiveChainSelection } = await import(moduleUrl);
  const chains = flattenComparisonChains(data);

  assert.equal(chains.length, 2);
  assert.equal(chains[0].accountName, "大号");
  assert.equal(chains[0].businessDate, "2026-08-22");
  assert.equal(data.accounts[0].dates[0].chains[0].accountName, undefined);

  const resolved = resolveEffectiveChainSelection(chains, ["missing", "chain-2", "chain-1"], "missing");
  assert.deepEqual(resolved.selectedChainIds, ["chain-2", "chain-1"]);
  assert.deepEqual(resolved.selectedChains.map((chain) => chain.chainId), ["chain-2", "chain-1"]);
  assert.equal(resolved.focusChainId, "chain-1");
  assert.equal(resolved.focusedChain.chainId, "chain-1");
});

test("workspace model 保持最多四条的链选择，并在移除焦点后回退", async () => {
  const { transitionChainSelection } = await import(moduleUrl);
  const full = {
    selectedChainIds: ["chain-1", "chain-2", "chain-3", "chain-4"],
    focusChainId: "chain-4",
  };

  assert.deepEqual(transitionChainSelection(full, "chain-5"), {
    selectedChainIds: full.selectedChainIds,
    focusChainId: "chain-4",
    notice: "一次最多对比 4 条直播链。",
  });
  assert.deepEqual(transitionChainSelection(full, "chain-4"), {
    selectedChainIds: ["chain-1", "chain-2", "chain-3"],
    focusChainId: "chain-3",
    notice: "",
  });
});

test("workspace model 保持自动展示规则，并把审计晚响应限制在当前上下文", async () => {
  const {
    createAuditContext,
    resolveAuditResult,
    resolveChainViewMode,
  } = await import(moduleUrl);

  assert.equal(resolveChainViewMode("auto", 3), "timeline");
  assert.equal(resolveChainViewMode("auto", 4), "matrix");
  assert.equal(resolveChainViewMode("matrix", 1), "matrix");

  const requestA = createAuditContext({
    source: "live",
    chainId: "chain-a",
    sourceSheetId: 100,
    requestId: 1,
  });
  const requestB = createAuditContext({
    source: "live",
    chainId: "chain-b",
    sourceSheetId: 101,
    requestId: 2,
  });
  const readyB = { status: "ready", review: { sheetId: 101 }, error: "" };

  assert.equal(resolveAuditResult(requestB, requestA, { status: "ready", review: { sheetId: 100 }, error: "" }), null);
  assert.deepEqual(resolveAuditResult(requestB, requestB, readyB), readyB);
});
