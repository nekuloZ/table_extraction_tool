const assert = require("node:assert/strict");
const test = require("node:test");
const {
  aggregateQianchuanGroup,
  buildQianchuanDailyTrends,
  buildQianchuanSummary,
  deriveQianchuanMetrics,
} = require("../src/services/comparison/qianchuan-operator-metrics");

function metrics(values) {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, { value }])
  );
}

function sheet(overrides = {}, metricValues = {}) {
  return {
    id: 1,
    business_date: "2026-06-24",
    start_minute: 600,
    end_minute: 720,
    predecessor_sheet_id: null,
    combinedMetrics: metrics(metricValues),
    ...overrides,
  };
}

test("千川支付 ROI 和 GPM 使用千川成交字段", () => {
  const withQianchuanGmv = deriveQianchuanMetrics(
    metrics({
      qianchuanGmv: 11000,
      qianchuanSpend: 1000,
      qianchuanViewers: 2000,
    })
  );

  assert.equal(withQianchuanGmv.qianchuanPaymentRoi.value, 11);
  assert.equal(withQianchuanGmv.qianchuanGpm.value, 5500);

  const withTotalPaid = deriveQianchuanMetrics(
    metrics({
      qianchuanSpend: 1000,
      qianchuanTotalPaidAmount: 10000,
      qianchuanViewers: 2000,
    })
  );

  assert.equal(withTotalPaid.qianchuanPaymentRoi.value, 10);
  assert.equal(withTotalPaid.qianchuanGpm.value, 5000);
});

test("千川净成交金额显式为 0 时不 fallback 到非千川净成交", () => {
  const derived = deriveQianchuanMetrics(
    metrics({
      qianchuanSpend: 1000,
      qianchuanNetRevenue: 0,
      netRevenue: 5000,
      qianchuanNetDealOrders: 10,
    })
  );

  assert.equal(derived.qianchuanNetRevenueRoi.value, 0);
  assert.equal(derived.qianchuanNetOrderAverageValue.value, 0);
});

test("千川分组只聚合千川净成交金额", () => {
  const aggregate = aggregateQianchuanGroup([
    sheet(
      { id: 1 },
      {
        qianchuanGmv: 5674,
        qianchuanSpend: 1834.58,
        netRevenue: 5501,
        qianchuanNetRevenue: 5303,
        qianchuanOnlineViewers: 6,
      }
    ),
    sheet(
      { id: 2, start_minute: 720, end_minute: 840 },
      {
        qianchuanGmv: 7307,
        qianchuanSpend: 1831.23,
        netRevenue: 6846,
        qianchuanOnlineViewers: 9,
      }
    ),
  ]);

  assert.equal(aggregate.metrics.liveRevenue, undefined);
  assert.equal(aggregate.metrics.qianchuanGmv.value, 12981);
  assert.equal(aggregate.metrics.qianchuanSpend.value, 3665.81);
  assert.equal(aggregate.metrics.qianchuanNetRevenue.value, 5303);
  assert.equal(
    Math.round(aggregate.metrics.qianchuanNetRevenueRoi.value * 100) / 100,
    1.45
  );
  assert.equal(aggregate.metrics.qianchuanOnlineViewers.value, 9);
});

test("千川日报趋势使用千川成交和千川净成交", () => {
  const [trend] = buildQianchuanDailyTrends([
    sheet(
      { id: 1 },
      {
        qianchuanGmv: 5674,
        qianchuanSpend: 1834.58,
        netRevenue: 5501,
        qianchuanNetRevenue: 5303,
      }
    ),
    sheet(
      { id: 2 },
      {
        qianchuanGmv: 7307,
        qianchuanSpend: 1831.23,
        netRevenue: 6846,
      }
    ),
  ]);

  assert.equal(trend.date, "2026-06-24");
  assert.equal(trend.qianchuanGmv, 12981);
  assert.equal(trend.qianchuanNetRevenue, 5303);
  assert.equal(trend.qianchuanNetRevenueRoi, 1.45);
});

test("千川 summary 不把显式 0 净成交当缺失，并使用千川成交", () => {
  const zeroNetSummary = buildQianchuanSummary([
    {
      metrics: metrics({
        qianchuanGmv: 10000,
        qianchuanSpend: 1000,
        qianchuanNetRevenue: 0,
        netRevenue: 5000,
      }),
    },
  ]);

  assert.equal(zeroNetSummary.qianchuanPaymentRoi, 10);
  assert.equal(zeroNetSummary.qianchuanNetRevenueRoi, 0);

  const totalPaidSummary = buildQianchuanSummary([
    {
      metrics: metrics({
        qianchuanTotalPaidAmount: 11000,
        qianchuanSpend: 1000,
      }),
    },
  ]);

  assert.equal(totalPaidSummary.qianchuanPaymentRoi, 11);
});
