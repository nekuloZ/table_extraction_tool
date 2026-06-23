const assert = require("node:assert/strict");
const test = require("node:test");
const {
  RESULT_FIELDS,
  formatValue,
  scaleWanToBase,
} = require("../data-processing");

test("万单位换算不应暴露 JavaScript 浮点误差", () => {
  assert.equal(formatValue("曝光次数", "40.23万"), "402300");
  assert.equal(formatValue("累计观看人数", "8.53万"), "85300");
});

test("万单位换算支持超过四位小数", () => {
  assert.equal(scaleWanToBase("0.00001"), "0.1");
});

test("结果字段保留成交人数并移除商品点击成交率", () => {
  const dealCountIndex = RESULT_FIELDS.indexOf("成交件数");

  assert.notEqual(dealCountIndex, -1);
  assert.equal(RESULT_FIELDS[dealCountIndex + 1], "成交人数");
  assert.equal(RESULT_FIELDS.includes("商品点击-成交率(人数)"), false);
});
