const assert = require("node:assert/strict");
const test = require("node:test");
const { normalizeSheet, buildLiveChainTree } = require("../src/services/comparison/live-chain-model");
const { buildRangeSummary } = require("../src/services/live-comparison-chains-service");
const { createLiveDataSheetRepository } = require("../src/db/repositories/live-data-sheet-repository");
const { createQianchuanDataSheetRepository } = require("../src/db/repositories/qianchuan-data-sheet-repository");

function row(overrides = {}) {
  return { id: 1, business_date: "2026-09-10", room_id: 1, room_name: "房间一",
    account_name: "旧名", actual_streamer_id: 11, start_minute: 600, end_minute: 720,
    occurrence_state: "recorded", status: "completed",
    final_metrics: { liveRevenue: { value: 100 } }, ...overrides };
}

for (const source of ["live", "qianchuan"]) {
  for (const [title, input, id, status] of [
    ["正式与旧 ID 分离", { account_id: "900", comparison_account_id: "41", mapped_live_account_id: "900" }, 900, "formal"],
    ["正式缺失只用显式映射", { account_id: null, comparison_account_id: "900", mapped_live_account_id: "700" }, 700, "mapped"],
    ["旧 ID 数字相同不是正式身份", { account_id: null, comparison_account_id: "900" }, null, "unresolved"],
    ["映射冲突不能覆盖正式 ID", { account_id: 900, comparison_account_id: 41, mapped_live_account_id: 901 }, 900, "mapping_conflict"],
    ["无 ID 不以名称猜测", { account_name: "账号900" }, null, "unresolved"],
    ["驼峰字段兼容", { accountId: "900", comparisonAccountId: "41", mappedLiveAccountId: "900" }, 900, "formal"],
  ]) {
    test(`${source} 账号身份：${title}`, () => {
      const inputRow = row(input);
      const before = structuredClone(inputRow);
      const normalized = normalizeSheet(source, inputRow);
      assert.equal(normalized.accountId, id);
      assert.equal(normalized.accountIdentityStatus, status);
      assert.equal(normalized.comparisonAccountId, input.comparison_account_id || input.comparisonAccountId ? Number(input.comparison_account_id ?? input.comparisonAccountId) : null);
      assert.deepEqual(inputRow, before);
    });
  }
}

test("已知正式账号同房间改名可接播，不同正式账号同名不得接播", () => {
  const tree = buildLiveChainTree({ source: "live", sheets: [
    row({ id: 1, account_id: 900, account_name: "旧名", live_account_name: "正式名" }),
    row({ id: 2, account_id: 900, account_name: "新名", live_account_name: "正式名", start_minute: 720, end_minute: 840 }),
    row({ id: 3, account_id: 901, account_name: "新名", start_minute: 840, end_minute: 960 }),
  ] });
  const account = tree.accounts.find(item => item.accountId === 900);
  assert.equal(tree.accounts.length, 2);
  assert.equal(account.accountName, "正式名");
  assert.equal(account.dates[0].chains.length, 1);
  assert.deepEqual(account.dates[0].chains[0].segments.map(item => item.sourceSheetId), [1, 2]);
  assert.equal(tree.accounts.find(item => item.accountId === 901).dates[0].chains[0].segments.length, 1);
});

test("跨房间同正式账号汇总一致，映射回退和正式行不漏算", () => {
  const sheets = [row({ account_id: 900, comparison_account_id: 41, live_account_name: "正式名" }),
    row({ id: 2, room_id: 2, account_id: null, comparison_account_id: 42, mapped_live_account_id: 900, live_account_name: "正式名", final_metrics: { liveRevenue: { value: 200 } } })];
  const tree = buildLiveChainTree({ source: "live", sheets });
  const summary = buildRangeSummary({ source: "live", tree, sourceSheets: sheets });
  assert.equal(tree.accounts.length, 1);
  assert.equal(tree.accounts[0].dates[0].chains.length, 2);
  assert.equal(summary.accountTotals[0].accountId, 900);
  assert.equal(summary.accountTotals[0].metrics.liveRevenue.value, 300);
  assert.equal(summary.roomTotal.metrics.liveRevenue.value, 300);
});

test("未知账号的同名证据不混入已知正式账号汇总，旧名称不被别名替换导致漏算", () => {
  const sheets = [row({ account_id: 900, live_account_name: "旧名" }),
    row({ id: 2, account_id: null, comparison_account_id: 41, comparison_account_name: "另一个品的小号", start_minute: 720, end_minute: 840,
      final_metrics: { liveRevenue: { value: 200 } } })];
  const tree = buildLiveChainTree({ source: "live", sheets });
  const summary = buildRangeSummary({ source: "live", tree, sourceSheets: sheets });
  assert.equal(tree.accounts.length, 2);
  assert.equal(summary.accountTotals.find(item => item.accountId === 900).metrics.liveRevenue.value, 100);
  assert.equal(summary.accountTotals.find(item => item.accountId === null).metrics.liveRevenue.value, 200);
  const evidence = tree.accounts.find(item => item.accountId === null).dates[0].chains[0].segments[0];
  assert.equal(evidence.accountIdentityStatus, "unresolved");
  assert.equal(evidence.comparisonAccountId, 41);
});

for (const [source, factory, formalColumn] of [
  ["live", createLiveDataSheetRepository, "sheet"],
  ["qianchuan", createQianchuanDataSheetRepository, "source"],
]) {
  test(`${source} 比较 SQL 明确区分旧 ID 和正式映射，使用已有连接`, async () => {
    const calls = [];
    const client = { async query(sql, values) { calls.push({ sql, values }); return { rows: [] }; } };
    const repo = factory({ query() { throw new Error("must use provided client"); } }).withClient(client);
    await repo.listComparisonRange({ startDate: "2026-09-10", endDate: "2026-09-10", roomId: 1 });
    assert.equal(calls.length, 1);
    assert.match(calls[0].sql, /alias\.account_id AS comparison_account_id/);
    assert.match(calls[0].sql, /comparison\.live_account_id AS mapped_live_account_id/);
    assert.doesNotMatch(calls[0].sql, /alias\.account_id\s*,/);
    assert.match(calls[0].sql, new RegExp(`COALESCE\\(${formalColumn}\\.account_id, comparison\\.live_account_id\\)`));
    if (source === "qianchuan") assert.match(calls[0].sql, /source\.account_id AS account_id/);
    assert.deepEqual(calls[0].values, ["2026-09-10", "2026-09-10", 1, null]);
  });
}
