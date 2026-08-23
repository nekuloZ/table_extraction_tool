const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const metricLedgerModelUrl = pathToFileURL(
  path.join(
    __dirname,
    "..",
    "frontend",
    "dashboard",
    "src",
    "sheets",
    "metricLedgerModel.js"
  )
).href;

test("账本按 registry 的稳定语义组顺序展示，并跳过空组", async () => {
  const { buildMetricLedgerGroups } = await import(metricLedgerModelUrl);
  const fields = [
    { key: "gmv", group: "commerce", calculated: false },
    { key: "refund", group: "refunds", calculated: false },
    { key: "roi", group: "cost-roi", calculated: true },
  ];
  const groups = [
    { key: "refunds", section: "input", label: "退款与补贴", order: 20 },
    { key: "commerce", section: "input", label: "成交与消耗", order: 10 },
    { key: "traffic", section: "input", label: "流量与商品", order: 30 },
    { key: "cost-roi", section: "calculated", label: "成本与 ROI", order: 110 },
  ];

  assert.deepEqual(
    buildMetricLedgerGroups({ fields, groups, section: "input" }).map((group) => [group.key, group.label, group.fields.map((field) => field.key)]),
    [
      ["commerce", "成交与消耗", ["gmv"]],
      ["refunds", "退款与补贴", ["refund"]],
    ]
  );
  assert.deepEqual(
    buildMetricLedgerGroups({ fields, groups, section: "calculated" }).map((group) => [group.key, group.fields.map((field) => field.key)]),
    [["cost-roi", ["roi"]]]
  );
});

test("账本保留未知分组字段，并为旧 registry 回退到直播账本分组", async () => {
  const { buildMetricLedgerGroups } = await import(metricLedgerModelUrl);

  assert.deepEqual(
    buildMetricLedgerGroups({
      fields: [{ key: "unknown", group: "future-group", calculated: false }],
      groups: [{ key: "commerce", section: "input", label: "成交与消耗", order: 10 }],
      section: "input",
    }).map((group) => [group.key, group.label, group.fields.map((field) => field.key)]),
    [["other-input", "其他指标", ["unknown"]]]
  );
  assert.deepEqual(
    buildMetricLedgerGroups({
      fields: [
        { key: "netRevenue", group: "performance", calculated: true },
        { key: "hourlyGmv", group: "hourly", calculated: true },
      ],
      groups: [],
      section: "calculated",
    }).map((group) => [group.key, group.label, group.fields.map((field) => field.key)]),
    [
      ["business", "经营结果", ["netRevenue"]],
      ["hourly", "每小时效率", ["hourlyGmv"]],
    ]
  );
});

test("点位值人工核算不显示为接播递减", async () => {
  const { buildMetricAuditPresentation } = await import(metricLedgerModelUrl);
  const presentation = buildMetricAuditPresentation({
    sourceType: "manual_calculated",
    correctedValue: { value: 23 },
    predecessorValue: { value: 41 },
    calculatedValue: { value: 23 },
    continuationAudit: null,
  });

  assert.equal(presentation.hasContinuationDeduction, false);
  assert.equal(presentation.currentLabel, "当前值");
  assert.equal(presentation.predecessorValue, null);
});

test("实际接播扣减仍展示前序值与系统计算值", async () => {
  const { buildMetricAuditPresentation } = await import(metricLedgerModelUrl);
  const presentation = buildMetricAuditPresentation({
    sourceType: "manual_calculated",
    correctedValue: { value: 123 },
    calculatedValue: { value: 23 },
    continuationAudit: {
      sourceType: "continuation",
      predecessorValue: { value: 100 },
      calculatedValue: { value: 23 },
    },
  });

  assert.equal(presentation.hasContinuationDeduction, true);
  assert.equal(presentation.currentLabel, "系统计算值");
  assert.deepEqual(presentation.predecessorValue, { value: 100 });
});
