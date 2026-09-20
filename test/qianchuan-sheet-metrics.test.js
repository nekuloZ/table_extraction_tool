const assert = require("node:assert/strict");
const test = require("node:test");

const {
  buildFinalMetrics,
  calculateMetrics,
  normalizeMetrics,
  parseDurationSeconds,
} = require("../src/domain/qianchuan-sheet-metrics");

test("千川时长同时接受插件数字秒和带单位原文，零与缺失不混淆", () => {
  for (const [raw, expected] of [[55, 55], [0, 0], ["55", 55], ["0秒", 0], ["55秒", 55],
    ["1分11秒", 71], ["2分钟", 120], ["1小时20分30秒", 4830], [" 2 分 0.5 秒 ", 120.5]]) {
    assert.equal(parseDurationSeconds(raw), expected, String(raw));
    const first = normalizeMetrics({ qianchuanAvgStayDuration: { value: raw, raw: String(raw) } });
    assert.equal(first.qianchuanAvgStayDuration.value, expected);
    assert.deepEqual(normalizeMetrics(first), first, "normalization must preserve numeric seconds");
    assert.equal(calculateMetrics(first).metrics.qianchuanAvgStayDuration.value, expected);
  }
  for (const raw of [null, undefined, "", "—", "-", false, NaN, Infinity, -1, "-5秒", "55%", "55元", "约55秒", "55秒后", "1分2分", "55秒1分"]) {
    assert.equal(parseDurationSeconds(raw), null, String(raw));
  }
});

test("千川接播累计值倒退时整张停止计算并进入复核", () => {
  const result = calculateMetrics(
    {
      qianchuanGmv: { value: 5000, kind: "currency" },
      qianchuanSpend: { value: 800, kind: "currency" },
      qianchuanTotalDealOrders: { value: 10, kind: "counter" },
      qianchuanOnlineViewers: { value: 18, kind: "counter" },
    },
    normalizeMetrics({
      qianchuanGmv: { value: 6000, kind: "currency" },
      qianchuanSpend: { value: 300, kind: "currency" },
      qianchuanTotalDealOrders: { value: 3, kind: "counter" },
      qianchuanOnlineViewers: { value: 42, kind: "counter" },
    }),
    { isContinuation: true }
  );

  assert.equal(result.continuationBlocked, true);
  assert.equal(result.needsReview, true);
  assert.deepEqual(result.metrics, {});
  assert.deepEqual(result.warnings.map((warning) => warning.code), [
    "continuation_cumulative_metric_regressed",
  ]);
});

test("千川千次曝光成本由消耗和曝光次数派生", () => {
  const result = calculateMetrics({
    qianchuanSpend: { value: 120, kind: "currency" },
    qianchuanExposureCount: { value: 24000, kind: "counter" },
  });

  assert.equal(result.metrics.qianchuanCostPerThousandExposure.label, "千次曝光成本");
  assert.equal(result.metrics.qianchuanCostPerThousandExposure.value, 5);
});

test("千川每小时指标按实际直播时长从扣减后的基础指标派生", () => {
  const result = calculateMetrics(
    {
      qianchuanGmv: { value: 1200, kind: "currency" },
      qianchuanNetRevenue: { value: 1000, kind: "currency" },
      qianchuanSpend: { value: 300, kind: "currency" },
      qianchuanExposureCount: { value: 8000, kind: "counter" },
      qianchuanViewers: { value: 2000, kind: "counter" },
      qianchuanTotalDealOrders: { value: 16, kind: "counter" },
      qianchuanNetDealOrders: { value: 12, kind: "counter" },
    },
    null,
    { durationMinutes: 240 }
  );

  assert.equal(result.metrics.qianchuanHourlyGmv.value, 300);
  assert.equal(result.metrics.qianchuanHourlyNetRevenue.value, 250);
  assert.equal(result.metrics.qianchuanHourlySpend.value, 75);
  assert.equal(result.metrics.qianchuanHourlyExposure.value, 2000);
  assert.equal(result.metrics.qianchuanHourlyViewers.value, 500);
  assert.equal(result.metrics.qianchuanHourlyOrders.value, 4);
  assert.equal(result.metrics.qianchuanHourlyNetOrders.value, 3);
  assert.equal(
    buildFinalMetrics(result.metrics, { durationMinutes: 240 }).qianchuanHourlyGmv.value,
    300
  );
});

test("千川下播/接播前在线人数识别为点位值，不参与接播扣减", () => {
  const normalized = normalizeMetrics({
    qianchuanOnlineViewers: { value: "26", label: "实时在线人数" },
  });
  const result = calculateMetrics(
    normalized,
    normalizeMetrics({
      qianchuanOnlineViewers: { value: "99", label: "实时在线人数" },
    }),
    { isContinuation: true, forceContinuation: true }
  );

  assert.equal(normalized.qianchuanOnlineViewers.label, "实时在线人数");
  assert.equal(result.metrics.qianchuanOnlineViewers.label, "实时在线人数");
  assert.equal(result.metrics.qianchuanOnlineViewers.value, 26);
  assert.deepEqual(result.warnings, []);
});

test("千川接播累计值倒退时不允许强制生成负数", () => {
  const result = calculateMetrics(
    {
      qianchuanGmv: { value: 5000, kind: "currency" },
      qianchuanSpend: { value: 100, kind: "currency" },
      qianchuanTotalDealOrders: { value: 2, kind: "counter" },
    },
    normalizeMetrics({
      qianchuanGmv: { value: 6000, kind: "currency" },
      qianchuanSpend: { value: 300, kind: "currency" },
      qianchuanTotalDealOrders: { value: 4, kind: "counter" },
    }),
    { isContinuation: true, forceContinuation: true }
  );

  assert.equal(result.continuationBlocked, true);
  assert.deepEqual(result.metrics, {});
  assert.deepEqual(result.warnings.map((warning) => warning.code), [
    "continuation_cumulative_metric_regressed",
  ]);
});


test("千川结算率和转化率统一使用百分数口径", () => {
  const result = calculateMetrics({
    qianchuanGmv: { value: 1000, kind: "currency" },
    qianchuanNetRevenue: { value: 950, kind: "currency" },
    qianchuanTotalDealOrders: { value: 10, kind: "counter" },
    qianchuanNetDealOrders: { value: 9, kind: "counter" },
    qianchuanViewers: { value: 1000, kind: "counter" },
  });

  const finalMetrics = buildFinalMetrics(result.metrics, {
    qianchuanNetOrderSettlementRate: 10000,
  });

  assert.equal(finalMetrics.qianchuanNetRevenueSettlementRate.value, 95);
  assert.equal(finalMetrics.qianchuanNetOrderSettlementRate.value, 90);
  assert.equal(finalMetrics.qianchuanViewConversionRate.value, 1);
});

test("千川明确零来源值保留，零分母派生指标标记不可计算", () => {
  const result = calculateMetrics({
    qianchuanGmv: { value: 0, kind: "currency" },
    qianchuanNetRevenue: { value: 0, kind: "currency" },
    qianchuanTotalDealOrders: { value: 0, kind: "counter" },
    qianchuanNetDealOrders: { value: 0, kind: "counter" },
    qianchuanRefundAmount1h: { value: 0, kind: "currency" },
    qianchuanLiveRefundAmount: { value: 0, kind: "currency" },
  });

  assert.equal(result.metrics.qianchuanGmv.value, 0);
  assert.equal(result.metrics.qianchuanAverageOrderValue, undefined);
  assert.equal(result.metrics.qianchuanNetAverageOrderValue, undefined);
  assert.equal(result.metrics.qianchuanRefundRate1h, undefined);
  assert.equal(result.metrics.qianchuanLiveRefundRate, undefined);
  assert.equal(result.calculationStates.qianchuanAverageOrderValue.reasonCode, "zero_denominator");
});
