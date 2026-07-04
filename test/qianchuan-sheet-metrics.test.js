const assert = require("node:assert/strict");
const test = require("node:test");

const {
  calculateMetrics,
  normalizeMetrics,
} = require("../src/domain/qianchuan-sheet-metrics");

test("千川自动接播遇到累计值倒退时不做扣减", () => {
  const result = calculateMetrics(
    {
      qianchuanGmv: { value: 5000, kind: "currency" },
      qianchuanSpend: { value: 800, kind: "currency" },
      qianchuanTotalDealOrders: { value: 10, kind: "counter" },
    },
    normalizeMetrics({
      qianchuanGmv: { value: 6000, kind: "currency" },
      qianchuanSpend: { value: 300, kind: "currency" },
      qianchuanTotalDealOrders: { value: 3, kind: "counter" },
    }),
    { isContinuation: true }
  );

  assert.equal(result.metrics.qianchuanGmv.value, 5000);
  assert.equal(result.metrics.qianchuanSpend.value, 800);
  assert.equal(result.metrics.qianchuanTotalDealOrders.value, 10);
  assert.equal(result.metrics.qianchuanPaymentRoi.value, 6.25);
  assert.equal(result.metrics.qianchuanTotalOrderCost.value, 80);
  assert.deepEqual(result.warnings, []);
});

test("千川手动强制接播允许负数并给出复核 warning", () => {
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

  assert.equal(result.metrics.qianchuanGmv.value, -1000);
  assert.equal(result.metrics.qianchuanSpend.value, -200);
  assert.equal(result.metrics.qianchuanTotalDealOrders.value, -2);
  assert.deepEqual(
    result.warnings.map((warning) => warning.metricKey).sort(),
    [
      "qianchuanGmv",
      "qianchuanSpend",
      "qianchuanTotalDealOrders",
    ]
  );
});
