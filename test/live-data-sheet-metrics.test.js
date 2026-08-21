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
    onlineViewers: { value: 49, kind: "counter" },
    clickConversionRate: { value: 23.22, kind: "ratio" },
    viewConversionRate: { value: 6.04, kind: "ratio" },
  });
  const predecessor = normalizeMetrics({
    liveRevenue: { value: 35230, kind: "currency" },
    dealItems: { value: 529, kind: "counter" },
    dealPeople: { value: 300, kind: "counter" },
    cumulativeViewers: { value: 8624, kind: "counter" },
    exposureCount: { value: 200000, kind: "counter" },
    onlineViewers: { value: 80, kind: "counter" },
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
  assert.equal(result.metrics.onlineViewers.value, 49);
  assert.equal(result.metrics.viewConversionRate.value, 3.4891);
  assert.equal(result.metrics.exposureEntryRate.value, 3.1979);
  assert.equal(result.metrics.revenuePerThousandViews.value, 4329.6577);
  assert.equal(result.metrics.hourlyGmv.value, 13153.5);
  assert.equal(result.metrics.clickConversionRate, undefined);
});

test("下播/接播前在线人数进入最终指标且不参与接播扣减", () => {
  const calculated = calculateMetrics(
    normalizeMetrics({
      liveRevenue: { value: 1000, kind: "currency" },
      cumulativeViewers: { value: 500, kind: "counter" },
      onlineViewers: { value: 23, kind: "counter" },
    }),
    normalizeMetrics({
      liveRevenue: { value: 800, kind: "currency" },
      cumulativeViewers: { value: 300, kind: "counter" },
      onlineViewers: { value: 88, kind: "counter" },
    }),
    { isContinuation: true, durationMinutes: 60 }
  ).metrics;

  assert.equal(calculated.liveRevenue.value, 200);
  assert.equal(calculated.cumulativeViewers.value, 200);
  assert.equal(calculated.onlineViewers.value, 23);

  const finalMetrics = buildFinalMetrics(calculated, {}, { durationMinutes: 60 });
  assert.equal(finalMetrics.onlineViewers.label, "下播/接播前在线人数");
  assert.equal(finalMetrics.onlineViewers.value, 23);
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

test("接播累计值倒退时整张停止计算并进入复核", () => {
  const result = calculateMetrics(
    normalizeMetrics({
      liveRevenue: { value: 5000, kind: "currency" },
      qianchuanSpend: { value: 800, kind: "currency" },
      dealPeople: { value: 50, kind: "counter" },
    }),
    normalizeMetrics({
      liveRevenue: { value: 6000, kind: "currency" },
      qianchuanSpend: { value: 300, kind: "currency" },
      dealPeople: { value: 20, kind: "counter" },
    }),
    { isContinuation: true, durationMinutes: 120 }
  );

  assert.equal(result.continuationBlocked, true);
  assert.equal(result.needsReview, true);
  assert.deepEqual(result.metrics, {});
  assert.deepEqual(result.warnings.map((warning) => warning.code), [
    "continuation_cumulative_metric_regressed",
  ]);
});

test("接播累计值倒退时不允许强制生成负数", () => {
  const result = calculateMetrics(
    normalizeMetrics({
      liveRevenue: { value: 5000, kind: "currency" },
      qianchuanSpend: { value: 100, kind: "currency" },
    }),
    normalizeMetrics({
      liveRevenue: { value: 6000, kind: "currency" },
      qianchuanSpend: { value: 300, kind: "currency" },
    }),
    { isContinuation: true, forceContinuation: true }
  );

  assert.equal(result.continuationBlocked, true);
  assert.deepEqual(result.metrics, {});
  assert.deepEqual(result.warnings.map((warning) => warning.code), [
    "continuation_cumulative_metric_regressed",
  ]);
});

test("业绩数据和每小时数据均由当前主播真实基础数据计算", () => {
  const result = calculateMetrics(
    normalizeMetrics({
      liveRevenue: { value: 5795, kind: "currency" },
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
  assert.equal(result.metrics.netRevenue.value, 5339.6);
  assert.equal(result.metrics.gmvAverageOrderValue.value, 67.3837);
  assert.equal(result.metrics.averageOrderValue.value, 62.0884);
  assert.equal(result.metrics.returnRate.value, 7.8585);
  assert.equal(result.metrics.viewConversionRate.value, 6.5499);
  assert.equal(result.metrics.exposureEntryRate.value, 4.0276);
  assert.equal(result.metrics.paymentRoi.value, 3.4037);
  assert.equal(result.metrics.netRevenueRoi.value, 3.1362);
  assert.equal(result.metrics.costPerThousandExposure.value, 52.2258);
  assert.equal(result.metrics.paymentRoi.kind, "multiple");
  assert.equal(result.metrics.hourlyExposure.value, 16300);
  assert.equal(result.metrics.hourlyViewers.value, 656.5);
  assert.equal(result.metrics.hourlyOrders.value, 43.5);
  assert.equal(result.metrics.hourlyOrderPeople.value, 43);
  assert.equal(result.metrics.hourlyGmv.value, 2897.5);
  assert.equal(result.metrics.hourlyNetRevenue.value, 2669.8);
  assert.equal(result.metrics.hourlySpend.value, 851.28);
});

test("净成交金额自动按整体成交金额减退款金额计算且忽略人工覆盖", () => {
  const calculated = calculateMetrics(
    normalizeMetrics({
      liveRevenue: { value: 25633, kind: "currency" },
      refundAmount: { value: 538, kind: "currency" },
      dealPeople: { value: 29, kind: "counter" },
      qianchuanSpend: { value: 1740.35, kind: "currency" },
    }),
    null,
    { durationMinutes: 240 }
  ).metrics;

  assert.equal(calculated.netRevenue.value, 25095);
  assert.equal(calculated.averageOrderValue.value, 865.3448);
  assert.equal(calculated.netRevenueRoi.value, 14.4195);
  assert.equal(calculated.hourlyNetRevenue.value, 6273.75);

  const finalMetrics = buildFinalMetrics(
    calculated,
    { netRevenue: 1 },
    { durationMinutes: 240 }
  );
  assert.equal(finalMetrics.netRevenue.value, 25095);
});

test("已保存为数值的人工退款金额仍参与派生指标计算", () => {
  const calculated = calculateMetrics(
    {
      liveRevenue: { value: 1441, kind: "currency" },
      dealItems: { value: 21, kind: "counter" },
      dealPeople: { value: 20, kind: "counter" },
      refundAmount: 218,
      qianchuanSpend: { value: 487.61, kind: "currency" },
      cumulativeViewers: { value: 588, kind: "counter" },
      exposureCount: { value: 16600, kind: "counter" },
    },
    null,
    { durationMinutes: 120 }
  ).metrics;

  assert.equal(calculated.refundAmount.value, 218);
  assert.equal(calculated.netRevenue.value, 1223);
  assert.equal(calculated.returnRate.value, 15.1284);
  assert.equal(calculated.netRevenueRoi.value, 2.5082);
  assert.equal(calculated.hourlyNetRevenue.value, 611.5);
});

test("人工修正作为 OCR 源值参与接播扣减和净成交重算", () => {
  const result = calculateMetrics(
    normalizeMetrics({
      liveRevenue: { value: 1223, kind: "currency" },
      refundAmount: { value: 1289, kind: "currency" },
    }),
    normalizeMetrics({
      liveRevenue: { value: 1223, kind: "currency" },
      refundAmount: { value: 1223, kind: "currency" },
    }),
    {
      isContinuation: true,
      manualOverrides: {
        refundAmount: 1223,
        netRevenue: 999,
      },
    }
  );

  assert.equal(result.metrics.liveRevenue.value, 0);
  assert.equal(result.metrics.refundAmount.value, 0);
  assert.equal(result.metrics.netRevenue.value, 0);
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

test("人工修正只覆盖可编辑源指标并保留指标元数据", () => {
  const sourceMetrics = applyManualOverrides(
    {
      liveRevenue: {
        label: "直播间成交金额",
        kind: "currency",
        value: 1200,
      },
      dealItems: { label: "成交件数", kind: "counter", value: 10 },
    },
    { liveRevenue: 1188, netRevenue: 1 }
  );

  assert.deepEqual(sourceMetrics.liveRevenue, {
    label: "直播间成交金额",
    kind: "currency",
    value: 1188,
  });
  assert.equal(sourceMetrics.dealItems.value, 10);
  assert.equal(sourceMetrics.netRevenue, undefined);
});

test("分母为零时不生成派生数值，并写入不可计算状态", () => {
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

  assert.equal(result.metrics.gmvAverageOrderValue, undefined);
  assert.equal(result.metrics.revenuePerThousandViews, undefined);
  assert.equal(result.metrics.viewConversionRate, undefined);
  assert.equal(result.metrics.exposureEntryRate, undefined);
  assert.equal(result.metrics.paymentRoi, undefined);
  assert.equal(result.metrics.costPerThousandExposure, undefined);
  assert.equal(result.metrics.hourlyGmv, undefined);
  assert.equal(result.calculationStates.gmvAverageOrderValue.status, "not_computable");
  assert.equal(result.calculationStates.viewConversionRate.status, "not_computable");
  assert.equal(result.calculationStates.hourlyGmv.reasonCode, "invalid_duration");
});

test("明确零来源值保留，零分母派生指标标记不可计算", () => {
  const result = calculateMetrics(
    normalizeMetrics({
      liveRevenue: { value: 0 },
      refundAmount: { value: 0 },
      dealPeople: { value: 0 },
      cumulativeViewers: { value: 164 },
      exposureCount: { value: 2235 },
      qianchuanSpend: { value: 45.74 },
    }),
    null,
    { durationMinutes: 120 }
  );

  assert.equal(result.metrics.netRevenue.value, 0);
  assert.equal(result.metrics.gmvAverageOrderValue, undefined);
  assert.equal(result.metrics.averageOrderValue, undefined);
  assert.equal(result.metrics.returnRate, undefined);
  assert.equal(result.metrics.revenuePerThousandViews.value, 0);
  assert.equal(result.metrics.viewConversionRate.value, 0);
  assert.equal(result.metrics.paymentRoi.value, 0);
  assert.equal(result.metrics.hourlyGmv.value, 0);
  assert.equal(result.calculationStates.gmvAverageOrderValue.reasonCode, "zero_denominator");
});
