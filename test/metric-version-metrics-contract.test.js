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

test("版本指标展示保留修正审计链，但不恢复旧的字段直写模型", () => {
  assert.match(component, /registry\?\.fields/);
  assert.match(component, /当前版本/);
  assert.match(component, /calculationDependencies/);
  assert.match(component, /缺少：/);
  assert.match(component, /value !== null/);
  assert.doesNotMatch(component, /不可计算\/待补录/);
  assert.doesNotMatch(component, /onChange/);
  assert.doesNotMatch(component, /manualOverrides/);
  assert.match(component, /originalBasePatch/);
  assert.match(component, /legacyCorrectionAudits/);
  assert.match(component, /continuationAudits/);
  assert.match(component, /接播核算/);
  assert.match(component, /本场累计值/);
  assert.match(component, /修正历史/);
  assert.match(component, /OCR 修正/);
  assert.match(component, /OCR 原值/);
  assert.match(component, /修正值/);
  assert.match(component, /前序值/);
  assert.match(component, /系统计算值/);
});
