const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const dir = path.join(__dirname, "../frontend/dashboard/src/demo/fixtures");
const dataUrl = code => "data:text/javascript;base64," + Buffer.from(code).toString("base64");
const legacyUrl = dataUrl(fs.readFileSync(path.join(dir, "comparisonChains.js"), "utf8")
  .replace('"./common"', JSON.stringify(pathToFileURL(path.join(dir, "common.js")).href)));
const fixture = import(dataUrl(fs.readFileSync(path.join(dir, "productComparison.js"), "utf8")
  .replace('"./comparisonChains"', JSON.stringify(legacyUrl))));
const scope = { productId: "901", accountId: "1", startDate: "2026-08-16", endDate: "2026-08-22" };

for (const source of ["live", "qianchuan"]) {
  test(source + " demo passes the production analysis contract with traceable object evidence", async () => {
    const { normalizeComparisonChains } = await import(pathToFileURL(path.join(dir, "../../comparison/chainsModel.js")));
    const f = await fixture;
    const data = normalizeComparisonChains(f.buildDemoProductChains({ ...scope, source }), { requireAnalysis: true });
    for (const period of [data, data.baseline]) {
      assert.equal(period.analysis.version, 1);
      assert.ok(period.analysis.streamerTotals.length > 0);
      const segments = period.accounts.flatMap(a => a.dates.flatMap(d => d.chains.flatMap(c => c.segments)));
      const ids = segments.filter(s => s.inScope).map(s => s.sourceSheetId);
      assert.deepEqual(period.analysis.sourceSheetIds, ids);
      assert.deepEqual(period.summary.accountTotals[0].sourceSheetIds, ids);
      assert.ok(segments.every(s => s.productId === 901 && s.accountId === 1));
      assert.ok(segments.every(s => s.businessDate >= period.startDate && s.businessDate <= period.endDate));
      assert.equal(period.analysis.dailyAccountTotals[0].groupKey,
        period.summary.accountTotals[0].groupKey + ":" + period.endDate);
      assert.deepEqual(period.analysis.streamerTotals.flatMap(row => row.sourceSheetIds), ids);
    }
    assert.ok(data.analysis.sourceSheetIds.every(id => !data.baseline.analysis.sourceSheetIds.includes(id)));
    const empty = normalizeComparisonChains(f.buildDemoProductChains({ ...scope, source, productId: "902" }), { requireAnalysis: true });
    assert.deepEqual(empty.analysis.sourceSheetIds, []);
    assert.deepEqual(empty.analysis.streamerTotals, []);
    assert.deepEqual(empty.baseline.accounts, []);
  });
}

test("视觉样本显式定义经营品和正式账号生效期，不读取房间归品", async () => {
  const f = await fixture;
  assert.deepEqual(f.DEMO_OPERATING_PRODUCTS.map(p => p.id), [901]);
  assert.deepEqual(f.DEMO_ACCOUNT_PRODUCT_PERIODS, [
    { accountId: 1, productId: 901, startDate: "0001-01-01", endDate: null },
  ]);
  assert.deepEqual(f.buildDemoProductChains({ ...scope, source: "live", roomId: 0 }),
    f.buildDemoProductChains({ ...scope, source: "live", roomId: 3 }));
});

for (const source of ["live", "qianchuan"]) {
  test(source + " 样本保留品/账号层级、同品基线、完整指标与正式账号证据", async () => {
    const f = await fixture;
    const data = f.buildDemoProductChains({ ...scope, source });
    const row = data.summary.accountTotals[0];
    assert.equal(row.productId, 901);
    assert.equal(row.accountId, 1);
    assert.equal(data.summary.productTotals[0].accountCount, 1);
    assert.equal(data.baseline.startDate, "2026-08-09");
    assert.equal(data.baseline.endDate, "2026-08-15");
    assert.equal(data.baseline.summary.accountTotals[0].groupKey, row.groupKey);
    assert.ok(Object.keys(row.metrics).length >= 7);
    assert.equal(data.accounts[0].accountId, 1);
    assert.ok(data.accounts[0].dates[0].chains[0].hostSessions.length > 0);
    assert.deepEqual(f.buildDemoProductChains({ ...scope, source, groupKey: row.groupKey }), data);
    for (const filter of [{ productId: "902" }, { productId: "unclassified" }, { accountId: "2" }, { groupKey: "wrong" }]) {
      const empty = f.buildDemoProductChains({ ...scope, source, ...filter });
      assert.deepEqual(empty.summary.productTotals, []);
      assert.deepEqual(empty.accounts, []);
      assert.deepEqual(empty.baseline.summary.accountTotals, []);
    }
  });
  for (const mode of ["inter", "self"]) {
    test(source + "/" + mode + " 主播样本使用单品范围且保留四维证据", async () => {
      const f = await fixture;
      const input = { ...scope, source, mode, streamerIds: mode === "self" ? [1] : [1, 2], focusStreamerId: 1 };
      const overview = f.buildDemoProductStreamerOverview(input);
      const availability = f.buildDemoProductStreamerAvailability(input);
      assert.equal(overview.scope.productId, "901");
      assert.equal(availability.scope.productId, "901");
      assert.equal(overview.scope.roomId, null);
      assert.ok(overview.selectedProfiles.length);
      assert.ok(overview.breakdowns.accounts.length);
      assert.ok(overview.breakdowns.slots.length);
      assert.ok(overview.history.every(item => item.accountId === 1));
      assert.ok(availability.availabilityByStreamerId[1]);
      assert.deepEqual(f.buildDemoProductStreamerAvailability({ ...input, productId: "902" }).availabilityByStreamerId, {});
      assert.deepEqual(f.buildDemoProductStreamerOverview({ ...input, accountId: "2" }).selectedProfiles, []);
      if (mode === "self") assert.ok(overview.history.some(item => item.period === "baseline"));
    });
  }
}
