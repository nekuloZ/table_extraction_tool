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

test("千川支付 ROI 和 GPM 只使用直播成交金额，不 fallback 到 qianchuanGmv", () => {
  const withoutLiveGmv = deriveQianchuanMetrics(
    metrics({
      qianchuanGmv: 11000,
      qianchuanSpend: 1000,
      qianchuanViewers: 2000,
    })
  );

  assert.equal(withoutLiveGmv.qianchuanPaymentRoi, undefined);
  assert.equal(withoutLiveGmv.qianchuanGpm, undefined);

  const withLiveGmv = deriveQianchuanMetrics(
    metrics({
      liveRevenue: 10000,
      qianchuanGmv: 11000,
      qianchuanSpend: 1000,
      qianchuanViewers: 2000,
    })
  );

  assert.equal(withLiveGmv.qianchuanPaymentRoi.value, 10);
  assert.equal(withLiveGmv.qianchuanGpm.value, 5000);
});

test("千川净成交金额显式为 0 时不 fallback 到直播净成交", () => {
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

test("千川分组按单场回退净成交金额并聚合", () => {
  const aggregate = aggregateQianchuanGroup([
    sheet(
      { id: 1 },
      {
        liveRevenue: 5674,
        qianchuanSpend: 1834.58,
        netRevenue: 5501,
        qianchuanNetRevenue: 5303,
      }
    ),
    sheet(
      { id: 2 },
      {
        liveRevenue: 7307,
        qianchuanSpend: 1831.23,
        netRevenue: 6846,
      }
    ),
  ]);

  assert.equal(aggregate.metrics.liveRevenue.value, 12981);
  assert.equal(aggregate.metrics.qianchuanSpend.value, 3665.81);
  assert.equal(aggregate.metrics.qianchuanNetRevenue.value, 12149);
  assert.equal(
    Math.round(aggregate.metrics.qianchuanNetRevenueRoi.value * 100) / 100,
    3.31
  );
});

test("千川日报趋势使用与分组一致的净成交单场 fallback", () => {
  const [trend] = buildQianchuanDailyTrends([
    sheet(
      { id: 1 },
      {
        liveRevenue: 5674,
        qianchuanSpend: 1834.58,
        netRevenue: 5501,
        qianchuanNetRevenue: 5303,
      }
    ),
    sheet(
      { id: 2 },
      {
        liveRevenue: 7307,
        qianchuanSpend: 1831.23,
        netRevenue: 6846,
      }
    ),
  ]);

  assert.equal(trend.date, "2026-06-24");
  assert.equal(trend.liveRevenue, 12981);
  assert.equal(trend.qianchuanNetRevenue, 12149);
  assert.equal(trend.qianchuanNetRevenueRoi, 3.31);
});

test("千川 summary 不把显式 0 净成交当缺失，也不使用 qianchuanGmv 补 GMV", () => {
  const zeroNetSummary = buildQianchuanSummary([
    {
      metrics: metrics({
        liveRevenue: 10000,
        qianchuanSpend: 1000,
        qianchuanNetRevenue: 0,
        netRevenue: 5000,
      }),
    },
  ]);

  assert.equal(zeroNetSummary.qianchuanPaymentRoi, 10);
  assert.equal(zeroNetSummary.qianchuanNetRevenueRoi, 0);

  const missingLiveGmvSummary = buildQianchuanSummary([
    {
      metrics: metrics({
        qianchuanGmv: 11000,
        qianchuanSpend: 1000,
      }),
    },
  ]);

  assert.equal(missingLiveGmvSummary.qianchuanPaymentRoi, undefined);
  assert.equal(missingLiveGmvSummary.qianchuanGpm, undefined);
});
