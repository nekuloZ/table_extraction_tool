const assert = require("node:assert/strict");
const test = require("node:test");
const {
  applySheetRecognition,
  metricsForConfirmation,
  normalizeSheetContextInput,
  recalculateSheetMetrics,
  statusAfterCalculation,
} = require("../src/services/sheet-workflow");

function createRepository(rows) {
  const saves = [];
  const recognitions = [];
  const get = (id) => rows.find((row) => Number(row.id) === Number(id));
  return {
    rows,
    saves,
    recognitions,
    async getSheet(id) {
      return get(id) || null;
    },
    async saveRecalculation(id, input) {
      saves.push({ id, input });
      Object.assign(get(id), input);
      return get(id);
    },
    async saveRecognition(id, input) {
      recognitions.push({ id, input });
      Object.assign(get(id), input);
      return get(id);
    },
  };
}

function calculateMetrics(source, predecessor) {
  const sourceValue = Number(source.revenue?.value || 0);
  const predecessorValue = Number(predecessor?.revenue?.value || 0);
  return {
    metrics: {
      revenue: { value: sourceValue - predecessorValue, kind: "currency" },
    },
    warnings: [],
  };
}

test("数据单重算没有源指标时不写库", async () => {
  const sheet = {
    id: 1,
    status: "needs_review",
    raw_metrics: {},
  };
  const repository = createRepository([sheet]);

  const result = await recalculateSheetMetrics({
    repository,
    sheet,
    calculateMetrics,
    sourceMetricsField: "raw_metrics",
    predecessorMetricsField: "raw_metrics",
    saveMetricsField: "normalized_metrics",
  });

  assert.equal(result, sheet);
  assert.equal(repository.saves.length, 0);
});

test("数据单重算可在保留完成态时重建最终指标", async () => {
  const predecessor = {
    id: 1,
    status: "completed",
    raw_metrics: { revenue: { value: 1000 } },
  };
  const sheet = {
    id: 2,
    status: "completed",
    predecessor_sheet_id: 1,
    raw_metrics: { revenue: { value: 1600 } },
    manual_overrides: { note: { value: "keep" } },
  };
  const repository = createRepository([predecessor, sheet]);

  const result = await recalculateSheetMetrics({
    repository,
    sheet,
    calculateMetrics,
    sourceMetricsField: "raw_metrics",
    predecessorMetricsField: "raw_metrics",
    saveMetricsField: "normalized_metrics",
    preserveCompletion: true,
    buildFinalMetricsForCompleted: ({ metrics, manualOverrides }) => ({
      ...metrics,
      manualNote: manualOverrides.note,
    }),
  });

  assert.equal(result.status, "completed");
  assert.equal(result.normalized_metrics.revenue.value, 600);
  assert.equal(result.final_metrics.manualNote.value, "keep");
});

test("数据单识别保存统一处理等待前序状态", async () => {
  const predecessor = {
    id: 1,
    status: "needs_review",
    raw_metrics: { revenue: { value: 1000 } },
  };
  const sheet = {
    id: 2,
    status: "processing",
    predecessor_sheet_id: 1,
  };
  const repository = createRepository([predecessor, sheet]);

  const result = await applySheetRecognition({
    repository,
    sheet,
    sourceMetrics: { revenue: { value: 1600 } },
    calculateMetrics,
    predecessorMetricsField: "raw_metrics",
    buildSaveInput: (calculation) => ({
      raw_metrics: { revenue: { value: 1600 } },
      normalized_metrics: calculation.metrics,
    }),
  });

  assert.equal(result.status, "waiting_predecessor");
  assert.deepEqual(result.normalized_metrics, {});
  assert.deepEqual(result.final_metrics, {});
  assert.deepEqual(result.manual_overrides, {});
});

test("确认前指标校验统一处理等待前序和空指标", () => {
  assert.throws(
    () =>
      metricsForConfirmation(
        { status: "waiting_predecessor", normalized_metrics: {} },
        "normalized_metrics"
      ),
    /前序接播数据尚未确认/
  );
  assert.throws(
    () =>
      metricsForConfirmation(
        { status: "needs_review", normalized_metrics: {} },
        "normalized_metrics"
      ),
    /请先上传并完成截图识别/
  );
  assert.deepEqual(
    metricsForConfirmation(
      {
        status: "needs_review",
        normalized_metrics: { revenue: { value: 1 } },
      },
      "normalized_metrics"
    ),
    { revenue: { value: 1 } }
  );
});

test("计算状态映射保持单一入口", () => {
  assert.equal(statusAfterCalculation({ waitingPredecessor: true }), "waiting_predecessor");
  assert.equal(statusAfterCalculation({}, true), "completed");
  assert.equal(statusAfterCalculation({}, false), "needs_review");
});

test("数据单上下文归一化统一校验必填字段、跨日时段和可选商品", () => {
  const context = normalizeSheetContextInput(
    {
      room_name: " 吹风机直播间 ",
      host_name: " 曾广钰 ",
      account_name: " 大号 ",
      operator_name: " 中控A ",
      product_name: " 旧商品 ",
      start_minute: 1320,
      end_minute: 1500,
      notes: "旧备注",
    },
    {
      hostName: " 施雨楠 ",
      productName: " 新商品 ",
      notes: "",
    },
    { includeProductName: true }
  );

  assert.deepEqual(context, {
    room_name: "吹风机直播间",
    host_name: "施雨楠",
    account_name: "大号",
    operator_name: "中控A",
    product_name: "新商品",
    start_minute: 1320,
    end_minute: 1500,
    notes: "",
  });
});

test("数据单上下文归一化拒绝缺少核心上下文和无效时段", () => {
  assert.throws(
    () =>
      normalizeSheetContextInput(
        {
          room_name: "水泵直播间",
          host_name: "",
          account_name: "小号",
          start_minute: 600,
          end_minute: 720,
        },
        {}
      ),
    /直播间、主播和账号不能为空/
  );

  assert.throws(
    () =>
      normalizeSheetContextInput(
        {
          room_name: "水泵直播间",
          host_name: "kimi",
          account_name: "小号",
          start_minute: 720,
          end_minute: 720,
        },
        {}
      ),
    /数据单时段无效/
  );

  assert.throws(
    () =>
      normalizeSheetContextInput(
        {
          room_name: "水泵直播间",
          host_name: "kimi",
          account_name: "小号",
          start_minute: 1440,
          end_minute: 1500,
        },
        {}
      ),
    /数据单时段无效/
  );
});
