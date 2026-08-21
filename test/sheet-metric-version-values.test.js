const test = require("node:test");
const assert = require("node:assert/strict");

const {
  isMetricRecalculationNoop,
} = require("../src/services/sheet-metric-version-values");

test("没有指标值和输入版本时允许重算空操作", () => {
  assert.equal(
    isMetricRecalculationNoop({
      sheet: {
        raw_metrics: {},
        normalized_metrics: {},
        calculated_metrics: {},
        final_metrics: {},
        manual_overrides: {},
        has_actual_input: true,
      },
      version: { version_data: {} },
    }),
    true
  );
});

test("真实零值仍是指标来源，不能跳过缺失基线保护", () => {
  assert.equal(
    isMetricRecalculationNoop({
      sheet: { raw_metrics: { liveRevenue: { value: 0, kind: "currency" } } },
      version: { version_data: {} },
    }),
    false
  );
});

test("已有输入版本证据时不能跳过缺失基线保护", () => {
  assert.equal(
    isMetricRecalculationNoop({
      sheet: { raw_metrics: {} },
      version: { input_version_id: 42, version_data: {} },
    }),
    false
  );
});
