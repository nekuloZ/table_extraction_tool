const assert = require("node:assert/strict");
const test = require("node:test");

const {
  applyManualOverrides,
  calculateMetrics,
  normalizeMetrics,
} = require("../src/domain/live-data-sheet-metrics");

test("接播场次只扣减累计指标，比例指标保留当前值", () => {
  const current = normalizeMetrics({
    liveRevenue: { value: "61537", kind: "currency" },
    dealItems: { value: 923, kind: "counter" },
    clickConversionRate: { value: 23.22, kind: "ratio" },
  });
  const predecessor = normalizeMetrics({
    liveRevenue: { value: 35230, kind: "currency" },
    dealItems: { value: 529, kind: "counter" },
    clickConversionRate: { value: 22.14, kind: "ratio" },
  });

  const result = calculateMetrics(current, predecessor, {
    isContinuation: true,
  });

  assert.equal(result.waitingPredecessor, false);
  assert.equal(result.metrics.liveRevenue.value, 26307);
  assert.equal(result.metrics.dealItems.value, 394);
  assert.equal(result.metrics.clickConversionRate.value, 23.22);
});

test("接播前序尚未完成时进入等待状态", () => {
  const result = calculateMetrics(
    normalizeMetrics({
      liveRevenue: { value: 1000, kind: "currency" },
    }),
    null,
    { isContinuation: true }
  );

  assert.equal(result.waitingPredecessor, true);
  assert.deepEqual(result.metrics, {});
});

test("人工修正只覆盖指定指标并保留指标元数据", () => {
  const finalMetrics = applyManualOverrides(
    {
      liveRevenue: {
        label: "直播间成交金额",
        kind: "currency",
        value: 1200,
      },
      dealItems: { label: "成交件数", kind: "counter", value: 10 },
    },
    { liveRevenue: 1188 }
  );

  assert.deepEqual(finalMetrics.liveRevenue, {
    label: "直播间成交金额",
    kind: "currency",
    value: 1188,
  });
  assert.equal(finalMetrics.dealItems.value, 10);
});
