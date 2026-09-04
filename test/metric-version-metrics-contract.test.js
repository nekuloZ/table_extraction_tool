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
const metricLedgerModel = fs.readFileSync(
  path.join(
    __dirname,
    "..",
    "frontend",
    "dashboard",
    "src",
    "sheets",
    "metricLedgerModel.js"
  ),
  "utf8"
);

test("版本指标从 registry 分组渲染，并将修正与接播审计收在对应字段内", () => {
  assert.match(component, /registry\?\.fields/);
  assert.match(component, /registry\?\.groups/);
  assert.match(component, /buildMetricLedgerGroups/);
  assert.match(component, /MetricGroupAnchors/);
  assert.match(component, /rounded-xl/);
  assert.match(component, /calculationDependencies/);
  assert.match(component, /缺少：/);
  assert.match(component, /value !== null/);
  assert.doesNotMatch(component, /不可计算\/待补录/);
  assert.doesNotMatch(component, /onChange/);
  assert.doesNotMatch(component, /manualOverrides/);
  assert.match(component, /originalBasePatch/);
  assert.match(component, /legacyCorrectionAudits/);
  assert.match(component, /continuationAudits/);
  assert.match(component, /legacyCorrectionAudit\s*\?\s*\{\s*\.\.\.legacyCorrectionAudit, continuationAudit\s*\}/);
  assert.match(component, /function AuditTrail/);
  assert.match(component, /审计明细/);
  assert.match(component, /buildMetricAuditPresentation/);
  assert.doesNotMatch(component, /function AuditHistory/);
  assert.match(component, /接播扣减/);
  assert.match(component, /OCR 修正/);
  assert.match(component, /const isMissingInput = missing && field\.acceptsInput/);
  assert.match(component, /border-ed-danger\/45 bg-ed-danger-soft\/20/);
  assert.match(component, /text-ed-danger">待补录/);
  assert.match(component, /text-ed-warning">已修正/);
  assert.match(component, /text-ed-danger line-through/);
  assert.doesNotMatch(component, /border-l-4/);
  assert.match(metricLedgerModel, /本场累计值/);
  assert.match(metricLedgerModel, /OCR 原值/);
  assert.match(metricLedgerModel, /修正值/);
  assert.match(metricLedgerModel, /predecessorValue/);
  assert.match(metricLedgerModel, /系统计算值/);
  assert.match(metricLedgerModel, /hasContinuationDeduction/);
});
