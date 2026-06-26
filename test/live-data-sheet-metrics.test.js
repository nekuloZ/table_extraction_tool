const assert = require("node:assert/strict");
const test = require("node:test");

const {
  applyManualOverrides,
  buildFinalMetrics,
  calculateMetrics,
  normalizeMetrics,
} = require("../src/domain/live-data-sheet-metrics");

test("接播场次先扣减累计指标，再重算转化率且忽略商品点击成交率", () => {
  const current = normalizeMetrics({
    liveRevenue: { value: "61537", kind: "currency" },
    dealItems: { value: 923, kind: "counter" },
    dealPeople: { value: 512, kind: "counter" },
    cumulativeViewers: { value: 14700, kind: "counter" },
    exposureCount: { value: 390000, kind: "counter" },
    clickConversionRate: { value: 23.22, kind: "ratio" },
    viewConversionRate: { value: 6.04, kind: "ratio" },
  });
  const predecessor = normalizeMetrics({
    liveRevenue: { value: 35230, kind: "currency" },
    dealItems: { value: 529, kind: "counter" },
    dealPeople: { value: 300, kind: "counter" },
    cumulativeViewers: { value: 8624, kind: "counter" },
    exposureCount: { value: 200000, kind: "counter" },
    clickConversionRate: { value: 22.14, kind: "ratio" },
  });

  const result = calculateMetrics(current, predecessor, {
    isContinuation: true,
    durationMinutes: 120,
  });

  assert.equal(result.waitingPredecessor, false);
  assert.equal(result.metrics.liveRevenue.value, 26307);
  assert.equal(result.metrics.dealItems.value, 394);
  assert.equal(result.metrics.dealPeople.value, 212);
  assert.equal(result.metrics.cumulativeViewers.value, 6076);
  assert.equal(result.metrics.exposureCount.value, 190000);
  assert.equal(result.metrics.viewConversionRate.value, 3.4891);
  assert.equal(result.metrics.exposureEntryRate.value, 3.1979);
  assert.equal(result.metrics.revenuePerThousandViews.value, 4329.6577);
  assert.equal(result.metrics.hourlyGmv.value, 13153.5);
  assert.equal(result.metrics.clickConversionRate, undefined);
});

test("接播金额扣减不保留 JavaScript 浮点误差", () => {
  const result = calculateMetrics(
    normalizeMetrics({
      qianchuanSpend: { value: 2593.86, kind: "currency" },
    }),
    normalizeMetrics({
      qianchuanSpend: { value: 1702.56, kind: "currency" },
    }),
    {
      isContinuation: true,
      durationMinutes: 120,
    }
  );

  assert.equal(result.metrics.qianchuanSpend.value, 891.3);
  assert.equal(result.metrics.hourlySpend.value, 445.65);
});

test("业绩数据和每小时数据均由当前主播真实基础数据计算", () => {
  const result = calculateMetrics(
    normalizeMetrics({
      liveRevenue: { value: 5795, kind: "currency" },
      netRevenue: { value: 5339.6, kind: "currency" },
      dealPeople: { value: 86, kind: "counter" },
      dealItems: { value: 87, kind: "counter" },
      cumulativeViewers: { value: 1313, kind: "counter" },
      exposureCount: { value: 32600, kind: "counter" },
      refundAmount: { value: 455.4, kind: "currency" },
      qianchuanSpend: { value: 1702.56, kind: "currency" },
      viewConversionRate: { value: 99, kind: "ratio" },
    }),
    null,
    { durationMinutes: 120 }
  );

  assert.equal(result.metrics.revenuePerThousandViews.value, 4413.5567);
  assert.equal(result.metrics.gmvAverageOrderValue.value, 67.3837);
  assert.equal(result.metrics.averageOrderValue.value, 62.0884);
  assert.equal(result.metrics.returnRate.value, 7.8585);
  assert.equal(result.metrics.viewConversionRate.value, 6.5499);
  assert.equal(result.metrics.exposureEntryRate.value, 4.0276);
  assert.equal(result.metrics.paymentRoi.value, 3.4037);
  assert.equal(result.metrics.paymentRoi.kind, "multiple");
  assert.equal(result.metrics.netRevenueRoi.value, 3.1362);
  assert.equal(result.metrics.hourlyExposure.value, 16300);
  assert.equal(result.metrics.hourlyViewers.value, 656.5);
  assert.equal(result.metrics.hourlyOrders.value, 43.5);
  assert.equal(result.metrics.hourlyOrderPeople.value, 43);
  assert.equal(result.metrics.hourlyGmv.value, 2897.5);
  assert.equal(result.metrics.hourlySpend.value, 851.28);
  assert.equal(result.metrics.hourlyNetRevenue.value, 2669.8);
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

test("净成交金额人工填写后计算净成交 ROI 和每小时净成交", () => {
  const finalMetrics = buildFinalMetrics(
    {
      liveRevenue: {
        label: "直播间成交金额",
        kind: "currency",
        value: 5795,
      },
      dealPeople: { label: "成交人数", kind: "counter", value: 86 },
      dealItems: { label: "成交件数", kind: "counter", value: 87 },
      cumulativeViewers: {
        label: "累计观看人数",
        kind: "counter",
        value: 1313,
      },
      exposureCount: { label: "曝光次数", kind: "counter", value: 32600 },
      refundAmount: { label: "退款金额", kind: "currency", value: 455.4 },
      qianchuanSpend: {
        label: "千川消耗",
        kind: "currency",
        value: 1702.56,
      },
    },
    { netRevenue: 5000 },
    { durationMinutes: 120 }
  );

  assert.equal(finalMetrics.netRevenue.value, 5000);
  assert.equal(finalMetrics.netRevenueRoi.value, 2.9368);
  assert.equal(finalMetrics.netRevenueRoi.kind, "multiple");
  assert.equal(finalMetrics.hourlyNetRevenue.value, 2500);
});

test("公式分母为零时不生成无穷大指标", () => {
  const result = calculateMetrics(
    normalizeMetrics({
      liveRevenue: { value: 1000 },
      dealPeople: { value: 0 },
      cumulativeViewers: { value: 0 },
      exposureCount: { value: 0 },
      qianchuanSpend: { value: 0 },
    }),
    null,
    { durationMinutes: 0 }
  );

  assert.equal(result.metrics.averageOrderValue, undefined);
  assert.equal(result.metrics.viewConversionRate, undefined);
  assert.equal(result.metrics.exposureEntryRate, undefined);
  assert.equal(result.metrics.paymentRoi, undefined);
  assert.equal(result.metrics.hourlyGmv, undefined);
});
