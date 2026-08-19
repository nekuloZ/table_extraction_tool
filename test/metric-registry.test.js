const assert = require("node:assert/strict");
const test = require("node:test");

const { LIVE_METRIC_REGISTRY } = require("../src/domain/live-metric-registry");
const {
  QIANCHUAN_METRIC_REGISTRY,
} = require("../src/domain/qianchuan-metric-registry");
const { normalizeSubmission } = require("../src/services/sheet-input-versioning");

test("直播 metricRegistry 以同一字段定义提供输入校验、完成阻断和 API 元数据", () => {
  assert.deepEqual(LIVE_METRIC_REGISTRY.validateInput({
    liveRevenue: { value: 0 },
    netRevenue: { value: 0 },
    unknownMetric: { value: 1 },
  }).errors, [
    { code: "METRIC_NOT_INPUT", metricKey: "netRevenue" },
    { code: "METRIC_UNKNOWN", metricKey: "unknownMetric" },
  ]);

  const blockers = LIVE_METRIC_REGISTRY.completionBlockers({
    liveRevenue: { value: 0 },
  });
  assert.ok(blockers.some((blocker) => blocker.metricKey === "dealPeople"));
  assert.ok(!blockers.some((blocker) => blocker.metricKey === "liveRevenue"));

  const metadata = LIVE_METRIC_REGISTRY.toApiMetadata();
  assert.equal(metadata.domain, "live");
  assert.equal(
    metadata.fields.find((field) => field.key === "costPerThousandExposure")
      .calculated,
    true
  );
  assert.deepEqual(
    metadata.fields.find((field) => field.key === "costPerThousandExposure")
      .calculationDependencies,
    ["qianchuanSpend", "exposureCount"]
  );
  assert.ok(LIVE_METRIC_REGISTRY.inputMetricKeys.includes("liveRevenue"));
  assert.deepEqual(
    metadata.fields
      .filter((field) => field.group === "realtime")
      .map((field) => field.key),
    ["onlineViewers"]
  );
  for (const key of ["clickConversionRate", "exposureViewRate", "viewInteractionRate"]) {
    assert.equal(metadata.fields.some((field) => field.key === key), false);
  }
});

test("live-v1 插件提交接受已标记为输入的基础字段", () => {
  const normalized = normalizeSubmission({
    sheetType: "live",
    sourceType: "plugin_auto",
    submissionKey: "metric-registry-live-v1",
    inputSchemaVersion: "live-v1",
    basePatch: {
      liveRevenue: { value: 0 },
      qianchuanSpend: { value: 0.89 },
      dealPeople: { value: 0 },
    },
    rawPayload: { source: "test" },
    evidence: [
      {
        objectKey: "test/live-v1.png",
        contentSha256: "a".repeat(64),
      },
    ],
    sourceMetadata: { pluginVersion: "test" },
    registry: LIVE_METRIC_REGISTRY,
  });
  assert.equal(normalized.schemaSupported, true);
  assert.deepEqual(normalized.unsupportedKeys, []);
  assert.deepEqual(Object.keys(normalized.basePatch), [
    "liveRevenue",
    "qianchuanSpend",
    "dealPeople",
  ]);
  assert.equal(
    LIVE_METRIC_REGISTRY.validateInput({ viewInteractionRate: { value: 1 } })
      .errors[0].code,
    "METRIC_UNKNOWN"
  );
});

test("千川 metricRegistry 不把派生字段当作输入，也不把订单数伪装为成交人数", () => {
  const validation = QIANCHUAN_METRIC_REGISTRY.validateInput({
    qianchuanGmv: { value: 100 },
    qianchuanPaymentRoi: { value: 2 },
  });
  assert.deepEqual(validation.errors, [
    { code: "METRIC_NOT_INPUT", metricKey: "qianchuanPaymentRoi" },
  ]);

  const metadata = QIANCHUAN_METRIC_REGISTRY.toApiMetadata();
  assert.equal(metadata.domain, "qianchuan");
  assert.equal(
    metadata.fields.find((field) => field.key === "qianchuanCostPerThousandExposure")
      .calculated,
    true
  );
  assert.equal(
    metadata.fields.some((field) => field.key === "qianchuanDealPeople"),
    false
  );
  assert.ok(
    QIANCHUAN_METRIC_REGISTRY.calculatedMetricKeys.includes(
      "qianchuanHourlyGmv"
    )
  );
});

test("千川插件整页上报时忽略已知派生字段，保留原始字段并接受 schema", () => {
  const normalized = normalizeSubmission({
    sheetType: "qianchuan",
    sourceType: "plugin_auto",
    submissionKey: "metric-registry-qianchuan-v1",
    inputSchemaVersion: "qianchuan-v1",
    basePatch: {
      qianchuanGmv: { value: 3000 },
      qianchuanPaymentRoi: { value: 7.6 },
      qianchuanHourlyGmv: { value: 750 },
    },
    rawPayload: { source: "qianchuan-dashboard" },
    evidence: [
      {
        objectKey: "test/qianchuan-v1.json",
        contentSha256: "b".repeat(64),
        inlinePayload: true,
      },
    ],
    sourceMetadata: { pluginVersion: "0.2.34" },
    registry: QIANCHUAN_METRIC_REGISTRY,
  });

  assert.equal(normalized.schemaSupported, true);
  assert.equal(normalized.reasonCode, null);
  assert.deepEqual(normalized.basePatch, { qianchuanGmv: { value: 3000 } });
  assert.deepEqual(normalized.unsupportedKeys, []);
  assert.deepEqual(normalized.ignoredCalculatedKeys, [
    "qianchuanPaymentRoi",
    "qianchuanHourlyGmv",
  ]);
});
