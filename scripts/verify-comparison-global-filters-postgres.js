const assert = require("node:assert/strict");
const { performance } = require("node:perf_hooks");
const request = require("supertest");
const { main } = require("./verify-account-product-scope-postgres");
const { createApp } = require("../src/app");
const { createLiveComparisonRouter } = require("../src/routes/live-comparison");

// Reuse the existing disposable-database gate, including its concurrent-write
// snapshot assertions. All sample preparation stays in that disposable database.
const ids = rows => [...new Set(rows.flatMap(row => row.sourceSheetIds))].sort((a, b) => a - b);
const segments = result => result.accounts.flatMap(account => account.dates.flatMap(date =>
  date.chains.flatMap(chain => chain.segments)));

main({ async afterVerify({ pool, service, productIds: [firstProduct, secondProduct] }) {
  const app = createApp({ config: { trustProxy: false },
    liveComparisonRouter: createLiveComparisonRouter({ chainsService: service }) });
  const base = { source: "live", productId: firstProduct, startDate: "2026-09-10", endDate: "2026-09-10",
    baselineStartDate: "2026-09-09", baselineEndDate: "2026-09-09",
    accountIds: "90042", streamerIds: "90008", timeStartMinute: 620, timeEndMinute: 640 };
  const read = async query => (await request(app).get("/api/live-comparison/chains").query(query).expect(200)).body.data;
  // The older gate does not mark its recorded fixture rows as actual input.
  const unverified = await read(base);
  assert.deepEqual(unverified.analysis.sourceSheetIds, []);
  assert.ok(unverified.filterExclusions.some(item => item.reason === "time_unverified"));
  await pool.query("UPDATE live_data_sheets SET has_actual_input = TRUE WHERE id IN (1,2,3,4,5,7)");
  const before = (await pool.query("SELECT jsonb_agg(to_jsonb(s) ORDER BY id) AS rows FROM live_data_sheets s")).rows[0].rows;
  const result = await read(base);
  assert.deepEqual(result.analysis.sourceSheetIds, [3]);
  assert.deepEqual(result.analysis.statisticSourceSheetIds, [3]);
  assert.equal(result.summary.rangeTotal.metrics.netRevenue.value, 290);
  for (const field of ["streamerTotals", "dailyAccountTotals", "dailyStreamerTotals"]) {
    assert.deepEqual(ids(result.analysis[field]), [3]);
    assert.equal(result.analysis[field][0].metrics.netRevenue.value, 290);
    assert.equal(result.analysis[field][0].durationMinutes, 60, "overlap selects the whole segment, not twenty minutes");
  }
  assert.deepEqual(result.baseline.analysis.sourceSheetIds, []);
  assert.deepEqual(result.analysis.appliedFilters.accountIds, [90042]);
  assert.deepEqual(result.analysis.appliedFilters.streamerIds, [90008]);

  for (const change of [{ timeStartMinute: 660, timeEndMinute: 700 }, { streamerIds: "99999" }]) {
    const empty = await read({ ...base, ...change });
    assert.deepEqual(empty.analysis.sourceSheetIds, []);
    assert.deepEqual(empty.analysis.streamerTotals, []);
    assert.deepEqual(empty.appliedFilters.accountIds, [90042]);
  }
  const crossNight = await read({ ...base, timeStartMinute: 0, timeEndMinute: 30 });
  assert.deepEqual(crossNight.analysis.sourceSheetIds, [2]);
  assert.equal(crossNight.analysis.dailyAccountTotals[0].durationMinutes, 60);
  assert.ok(segments(crossNight).some(segment => segment.sourceSheetId === 1 && !segment.inScope));

  const other = await read({ ...base, productId: secondProduct, accountIds: "90043" });
  assert.equal(other.summary.rangeTotal.metrics.liveRevenue.value, 500);
  assert.equal(other.baseline.summary.rangeTotal.metrics.liveRevenue.value, 800);
  assert.deepEqual(other.analysis.sourceSheetIds, [5]);
  assert.deepEqual(other.baseline.analysis.sourceSheetIds, [4]);

  const qianchuan = await read({ ...base, source: "qianchuan" });
  assert.deepEqual(qianchuan.analysis.sourceSheetIds, [103]);
  assert.equal(qianchuan.analysis.streamerTotals[0].streamerId, 90008);
  assert.equal(qianchuan.summary.rangeTotal.metrics.qianchuanGmv.value, 30);
  assert.equal(qianchuan.summary.rangeTotal.metrics.liveRevenue, undefined);
  const missing = await read({ ...base, source: "qianchuan", productId: secondProduct, accountIds: "90043" });
  assert.deepEqual(missing.analysis.sourceSheetIds, []);
  assert.equal(missing.coverage.missing_source, 1);

  const measurements = [];
  for (const startDate of ["2026-09-10", "2026-09-04", "2026-08-11"]) {
    const started = performance.now();
    const data = await read({ ...base, startDate, productId: "all", accountIds: "90042,90043" });
    assert.deepEqual(ids(data.analysis.streamerTotals), data.analysis.sourceSheetIds.slice().sort((a, b) => a - b));
    assert.deepEqual(ids(data.analysis.dailyAccountTotals), ids(data.analysis.dailyStreamerTotals));
    assert.ok(data.analysis.dailyAccountTotals.every(row => row.businessDate >= startDate && row.businessDate <= base.endDate));
    measurements.push({ startDate, endDate: base.endDate, sourceRows: data.analysis.sourceSheetIds.length,
      responseBytes: Buffer.byteLength(JSON.stringify(data)), milliseconds: Number((performance.now() - started).toFixed(2)) });
  }
  const after = (await pool.query("SELECT jsonb_agg(to_jsonb(s) ORDER BY id) AS rows FROM live_data_sheets s")).rows[0].rows;
  assert.deepEqual(after, before, "all global filter HTTP reads leave source rows unchanged");
  console.log(JSON.stringify({ globalFiltersPostgres: "passed", measurements }));
} }).catch(error => { console.error(error.stack); process.exitCode = 1; });
