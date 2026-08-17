const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const component = fs.readFileSync(
  path.join(
    __dirname,
    "..",
    "frontend",
    "dashboard",
    "src",
    "sheets",
    "MetricVersionMetrics.jsx"
  ),
  "utf8"
);

test("版本指标展示不含旧的字段编辑或 OCR 直写模型", () => {
  assert.match(component, /registry\?\.fields/);
  assert.match(component, /当前版本/);
  assert.match(component, /calculationDependencies/);
  assert.match(component, /缺少：/);
  assert.match(component, /value !== null/);
  assert.doesNotMatch(component, /不可计算\/待补录/);
  assert.doesNotMatch(component, /onChange/);
  assert.doesNotMatch(component, /manualOverrides/);
  assert.doesNotMatch(component, /OCR 累计值/);
});
