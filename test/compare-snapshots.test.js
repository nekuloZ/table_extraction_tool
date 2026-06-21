const assert = require("node:assert/strict");
const test = require("node:test");

const { compareSnapshots } = require("../src/domain/compare-snapshots");

test("累计值计算差值和增长率", () => {
  const comparison = compareSnapshots(
    { metrics: { liveRevenue: { value: 1200, kind: "currency" } } },
    { metrics: { liveRevenue: { value: 1000, kind: "currency" } } }
  );

  assert.deepEqual(comparison.liveRevenue, {
    delta: 200,
    growthRate: 20,
    changeType: "growth",
  });
});

test("百分比指标使用百分点变化", () => {
  const comparison = compareSnapshots(
    { metrics: { clickConversionRate: { value: 1.3, kind: "ratio" } } },
    { metrics: { clickConversionRate: { value: 1.12, kind: "ratio" } } }
  );

  assert.deepEqual(comparison.clickConversionRate, {
    delta: 0.18,
    growthRate: null,
    changeType: "percentage-point",
  });
});

test("上一值为零时仅显示新增，不计算无限增长率", () => {
  const comparison = compareSnapshots(
    { metrics: { dealItems: { value: 2, kind: "counter" } } },
    { metrics: { dealItems: { value: 0, kind: "counter" } } }
  );

  assert.deepEqual(comparison.dealItems, {
    delta: 2,
    growthRate: null,
    changeType: "new",
  });
});

test("没有上一条记录时返回基线", () => {
  assert.deepEqual(
    compareSnapshots({ metrics: { dealItems: { value: 2 } } }, null),
    {}
  );
});
