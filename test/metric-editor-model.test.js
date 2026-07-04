const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const modelUrl = pathToFileURL(
  path.join(
    __dirname,
    "..",
    "frontend",
    "dashboard",
    "src",
    "live-data",
    "lib",
    "metricEditorModel.js"
  )
).href;

test("指标编辑草稿合并计算值并保持原数据不可变", async () => {
  const { buildDraftFinalMetrics } = await import(modelUrl);
  const sheet = {
    finalMetrics: {
      liveRevenue: { value: 100, kind: "currency" },
      dealPeople: { value: 2, kind: "counter" },
    },
    calculatedMetrics: {
      liveRevenue: { value: 120, kind: "currency" },
      dealItems: { value: 3, kind: "counter" },
    },
  };

  const merged = buildDraftFinalMetrics(sheet, {
    liveRevenue: 130,
    netRevenue: 90,
  });

  assert.equal(merged.liveRevenue.value, 130);
  assert.equal(merged.liveRevenue.kind, "currency");
  assert.equal(merged.dealPeople.value, 2);
  assert.equal(merged.dealItems.value, 3);
  assert.deepEqual(merged.netRevenue, { value: 90 });
  assert.equal(sheet.finalMetrics.liveRevenue.value, 100);
});

test("指标编辑草稿重复输入计算值、空值或非法值时清除覆盖", async () => {
  const { buildNextDraftOverrides } = await import(modelUrl);
  const draft = { liveRevenue: 130, dealPeople: 5 };

  assert.deepEqual(
    buildNextDraftOverrides(draft, "liveRevenue", "120", 120),
    { dealPeople: 5 }
  );
  assert.deepEqual(buildNextDraftOverrides(draft, "liveRevenue", "", 120), {
    dealPeople: 5,
  });
  assert.deepEqual(
    buildNextDraftOverrides(draft, "liveRevenue", "not-a-number", 120),
    { dealPeople: 5 }
  );

  const next = buildNextDraftOverrides(draft, "liveRevenue", "125.5", 120);
  assert.deepEqual(next, { liveRevenue: 125.5, dealPeople: 5 });
  assert.notStrictEqual(next, draft);
});

test("接播指标核对模型展示累计值、前序确认值和系统计算值", async () => {
  const { buildMetricAuditModel } = await import(modelUrl);

  const model = buildMetricAuditModel({
    sheet: {
      predecessorSheetId: 8,
      normalizedMetrics: { liveRevenue: { value: 1500 } },
      calculatedMetrics: { liveRevenue: { value: 500 } },
    },
    key: "liveRevenue",
    meta: { label: "直播间成交金额", kind: "currency" },
    draftOverrides: {},
  });

  assert.equal(model.sourceLabel, "接播扣减");
  assert.equal(model.predecessorValue, 1000);
  assert.deepEqual(
    model.auditSteps.map((item) => item.label),
    ["OCR 累计值", "前序确认值", "系统计算值"]
  );
});

test("人工修正和自动计算指标使用稳定来源标签", async () => {
  const { buildMetricAuditModel } = await import(modelUrl);

  const adjusted = buildMetricAuditModel({
    sheet: {
      normalizedMetrics: { liveRevenue: { value: 900 } },
      calculatedMetrics: { liveRevenue: { value: 800 } },
    },
    key: "liveRevenue",
    meta: { label: "直播间成交金额", kind: "currency" },
    draftOverrides: { liveRevenue: 850 },
  });
  assert.equal(adjusted.sourceLabel, "已修正");
  assert.deepEqual(
    adjusted.auditSteps.map((item) => item.label),
    ["OCR 识别值", "系统计算值"]
  );

  const computed = buildMetricAuditModel({
    sheet: {
      calculatedMetrics: { netRevenue: { value: 25095 } },
    },
    key: "netRevenue",
    meta: { label: "净成交金额", kind: "currency", computed: true },
    draftOverrides: {},
  });
  assert.equal(computed.sourceLabel, "自动");
  assert.deepEqual(
    computed.auditSteps.map((item) => item.label),
    ["系统计算值"]
  );
});
