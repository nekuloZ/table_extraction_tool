const assert = require("node:assert/strict");
const test = require("node:test");
const {
  applySheetConfirmation,
  applySheetContextUpdate,
  applySheetActualInfoUpdate,
  assertSheetCanAcceptUpdates,
  applySheetContinuationSetting,
  applySheetRecognition,
  applySheetRecognitionUpdate,
  confirmSheetWithMetrics,
  deleteUnsnapshottedOrphanSheets,
  metricsForConfirmation,
  normalizeSheetContextInput,
  recalculateDependents,
  recalculateSheetMetrics,
  resetSheetMetrics,
  resolveContinuationSetting,
  runSheetProcessing,
  scheduleContextChanged,
  scheduleSnapshot,
  serializeSheetBase,
  sortSheetsByStartAndRoom,
  statusAfterCalculation,
  syncAutomaticContinuationLinks,
} = require("../src/services/sheet-workflow");

function createRepository(rows) {
  const saves = [];
  const recognitions = [];
  const confirmations = [];
  const get = (id) => rows.find((row) => Number(row.id) === Number(id));
  return {
    rows,
    saves,
    recognitions,
    confirmations,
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
    async confirmSheet(id, input) {
      confirmations.push({ id, input });
      Object.assign(get(id), input, { status: "completed" });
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

test("失去排班关联的数据单保留历史标记且拒绝继续写入", () => {
  const orphan = {
    id: 71,
    schedule_entry_id: null,
    business_date: "2026-07-14",
    start_minute: 600,
    end_minute: 720,
  };

  assert.equal(serializeSheetBase(orphan).isScheduleOrphaned, true);
  assert.throws(
    () => assertSheetCanAcceptUpdates(orphan),
    /对应排班已删除/
  );
  assert.equal(
    serializeSheetBase({ ...orphan, schedule_entry_id: 18 }).isScheduleOrphaned,
    false
  );
  assert.doesNotThrow(() => assertSheetCanAcceptUpdates({ id: 72 }));
});

test("数据单不继承排班中控，排班同步也不覆盖实际数据单中控", () => {
  const snapshot = scheduleSnapshot({
    id: 18,
    scheduleDate: "2026-08-04",
    roomName: "水泵直播间",
    hostNames: ["伍家宜"],
    accountName: "小号",
    operatorName: "排班中控",
    startMinute: 840,
    endMinute: 960,
  });

  assert.equal(snapshot.operator_name, undefined);
  assert.equal(
    scheduleContextChanged(
      {
        business_date: "2026-08-04",
        room_name: "水泵直播间",
        host_name: "伍家宜",
        account_name: "小号",
        operator_name: "实际中控",
        start_minute: 840,
        end_minute: 960,
      },
      snapshot
    ),
    false
  );
});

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

test("数据单识别保存统一刷新下游", async () => {
  const calls = [];
  const sheet = {
    id: 2,
    status: "processing",
  };
  const repository = createRepository([sheet]);

  const result = await applySheetRecognitionUpdate({
    repository,
    sheet,
    sourceMetrics: { revenue: { value: 1600 } },
    calculateMetrics,
    predecessorMetricsField: "raw_metrics",
    buildSaveInput: (calculation) => ({
      raw_metrics: { revenue: { value: 1600 } },
      normalized_metrics: calculation.metrics,
    }),
    recalculateDependents: async (updated) => {
      calls.push(["dependents", updated.id, updated.status]);
    },
  });

  assert.equal(result.status, "needs_review");
  assert.deepEqual(calls, [["dependents", 2, "needs_review"]]);
  assert.equal(repository.recognitions.length, 1);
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

test("数据单确认统一合并人工修正并保存最终指标", async () => {
  const sheet = {
    id: 1,
    status: "needs_review",
    normalized_metrics: { revenue: { value: 100 } },
    manual_overrides: { oldValue: { value: 1 } },
    notes: "旧备注",
  };
  const repository = createRepository([sheet]);

  const result = await confirmSheetWithMetrics({
    repository,
    sheet,
    input: {
      manualOverrides: { newValue: { value: 2 } },
      notes: "新备注",
    },
    metricsField: "normalized_metrics",
    buildFinalMetrics: ({ metrics, manualOverrides }) => ({
      ...metrics,
      manualCount: { value: Object.keys(manualOverrides).length },
    }),
  });

  assert.equal(result.status, "completed");
  assert.deepEqual(repository.confirmations[0], {
    id: 1,
    input: {
      manual_overrides: {
        oldValue: { value: 1 },
        newValue: { value: 2 },
      },
      final_metrics: {
        revenue: { value: 100 },
        manualCount: { value: 2 },
      },
      notes: "新备注",
      upstream_changed: false,
    },
  });
});

test("数据单确认保存统一刷新下游", async () => {
  const calls = [];
  const sheet = {
    id: 2,
    status: "needs_review",
    normalized_metrics: { revenue: { value: 100 } },
    manual_overrides: {},
  };
  const repository = {
    async confirmSheet(id, input) {
      calls.push(["confirm", id, input.final_metrics.revenue.value]);
      return { ...sheet, ...input, status: "completed" };
    },
  };

  const result = await applySheetConfirmation({
    repository,
    sheet,
    input: {},
    metricsField: "normalized_metrics",
    buildFinalMetrics: ({ metrics }) => metrics,
    recalculateDependents: async (updated) => {
      calls.push(["dependents", updated.id, updated.status]);
    },
  });

  assert.equal(result.status, "completed");
  assert.deepEqual(calls, [
    ["confirm", 2, 100],
    ["dependents", 2, "completed"],
  ]);
});

test("下游有人工修正时仍重算指标并要求复核", async () => {
  const predecessor = {
    id: 1,
    status: "completed",
    raw_metrics: { revenue: { value: 1000 } },
  };
  const dependent = {
    id: 2,
    status: "needs_review",
    predecessor_sheet_id: 1,
    raw_metrics: { revenue: { value: 1600 } },
    manual_overrides: { onlineViewers: { value: 41 } },
    final_metrics: { stale: { value: 1 } },
  };
  const saves = [];

  await recalculateDependents({
    repository: {
      async listDependents(id) {
        return Number(id) === 1 ? [dependent] : [];
      },
      async saveRecalculation(id, input) {
        saves.push({ id, input });
        return { ...dependent, ...input };
      },
    },
    predecessor,
    calculateMetrics,
    sourceMetricsField: "raw_metrics",
    predecessorMetricsField: "raw_metrics",
    saveMetricsField: "normalized_metrics",
  });

  assert.equal(saves.length, 1);
  assert.equal(saves[0].id, 2);
  assert.equal(saves[0].input.normalized_metrics.revenue.value, 600);
  assert.equal(saves[0].input.status, "needs_review");
  assert.equal(saves[0].input.upstream_changed, true);
  assert.deepEqual(saves[0].input.final_metrics, {});
});

test("计算状态映射保持单一入口", () => {
  assert.equal(statusAfterCalculation({ waitingPredecessor: true }), "waiting_predecessor");
  assert.equal(statusAfterCalculation({}, true), "completed");
  assert.equal(statusAfterCalculation({}, false), "needs_review");
});

test("数据单基础序列化统一输出 API 契约字段", () => {
  const result = serializeSheetBase({
    id: "7",
    scheduleEntryId: "101",
    businessDate: "2026-06-30T00:00:00.000Z",
    roomName: "水泵直播间",
    hostName: "kimi",
    accountName: "小号",
    operatorName: "中控A",
    startMinute: "600",
    endMinute: "720",
    predecessorSheetId: "6",
    currentSnapshotId: "88",
    rawMetrics: { spend: { value: 10 } },
    normalizedMetrics: { spend: { value: 9 } },
    finalMetrics: { spend: { value: 8 } },
    manualOverrides: { spend: { value: 8 } },
    calculationWarnings: "not-array",
    upstreamChanged: 1,
    contextOverridden: 0,
    notes: "备注",
  });

  assert.deepEqual(result, {
    id: 7,
    revision: 1,
    scheduleEntryId: 101,
    segmentNo: 1,
    isScheduleOrphaned: false,
    businessDate: "2026-06-30",
    roomName: "水泵直播间",
    hostName: "kimi",
    accountName: "小号",
    operatorName: "中控A",
    startMinute: 600,
    endMinute: 720,
    status: "pending",
    predecessorSheetId: 6,
    continuationMode: "auto",
    currentSnapshotId: 88,
    rawMetrics: { spend: { value: 10 } },
    normalizedMetrics: { spend: { value: 9 } },
    finalMetrics: { spend: { value: 8 } },
    manualOverrides: { spend: { value: 8 } },
    snapshotVersions: {},
    calculationWarnings: [],
    upstreamChanged: true,
    contextOverridden: false,
    notes: "备注",
  });
});

test("数据单处理过程统一标记处理中和失败状态", async () => {
  const calls = [];
  const repository = {
    async markProcessing(id) {
      calls.push(["processing", Number(id)]);
    },
    async markFailed(id, message) {
      calls.push(["failed", Number(id), message]);
    },
  };

  const result = await runSheetProcessing({
    repository,
    sheet: { id: 7 },
    action: async () => "ok",
  });
  assert.equal(result, "ok");
  assert.deepEqual(calls, [["processing", 7]]);

  await assert.rejects(
    () =>
      runSheetProcessing({
        repository,
        sheet: { id: 8 },
        action: async () => {
          throw new Error("OCR failed");
        },
      }),
    /OCR failed/
  );
  assert.deepEqual(calls.slice(1), [
    ["processing", 8],
    ["failed", 8, "OCR failed"],
  ]);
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
          start_minute: 2880,
          end_minute: 2885,
        },
        {}
      ),
    /数据单时段无效/
  );
});

test("数据单上下文保存统一更新上下文并刷新下游", async () => {
  const calls = [];
  const sheet = {
    id: 3,
    room_name: "水泵直播间",
    host_name: "kimi",
    account_name: "小号",
    operator_name: "中控A",
    product_name: "旧商品",
    start_minute: 600,
    end_minute: 720,
    notes: "旧备注",
  };

  const result = await applySheetContextUpdate({
    repository: {
      async updateContext(id, context) {
        calls.push(["update", id, context]);
        return { ...sheet, ...context, context_overridden: true };
      },
    },
    sheet,
    input: {
      hostName: " 樊冰 ",
      productName: " 新商品 ",
      notes: "",
    },
    includeProductName: true,
    recalculateDependents: async (updated) => {
      calls.push(["dependents", updated.id, updated.host_name]);
    },
  });

  assert.equal(result.context_overridden, true);
  assert.equal(result.host_name, "樊冰");
  assert.deepEqual(calls, [
    [
      "update",
      3,
      {
        room_name: "水泵直播间",
        host_name: "樊冰",
        account_name: "小号",
        operator_name: "中控A",
        product_name: "新商品",
        start_minute: 600,
        end_minute: 720,
        notes: "",
      },
    ],
    ["dependents", 3, "樊冰"],
  ]);
});


test("实际信息和接播设置使用单次版本化写入", async () => {
  const calls = [];
  const sheet = {
    id: 3,
    revision: 8,
    business_date: "2026-07-10",
    room_name: "水泵直播间",
    host_name: "kimi",
    account_name: "小号",
    operator_name: "中控A",
    product_name: "旧商品",
    start_minute: 600,
    end_minute: 720,
    notes: "旧备注",
  };

  const result = await applySheetActualInfoUpdate({
    repository: {
      async updateActualInfo(id, input) {
        calls.push(["write", id, input]);
        return { ...sheet, ...input };
      },
    },
    sheet,
    input: {
      context: { hostName: "樊冰", productName: "新商品", notes: "" },
      continuation: { mode: "manual_no" },
      expectedRevision: 8,
    },
    includeProductName: true,
    recalculateSheet: async (updated) => {
      calls.push(["recalculate", updated.id]);
      return updated;
    },
    recalculateDependents: async (updated) => {
      calls.push(["dependents", updated.id]);
    },
  });

  assert.equal(result.host_name, "樊冰");
  assert.deepEqual(calls, [
    [
      "write",
      3,
      {
        room_name: "水泵直播间",
        host_name: "樊冰",
        account_name: "小号",
        operator_name: "中控A",
        product_name: "新商品",
        start_minute: 600,
        end_minute: 720,
        notes: "",
        continuation_mode: "manual_no",
        predecessor_sheet_id: null,
        expected_revision: 8,
      },
    ],
    ["recalculate", 3],
    ["dependents", 3],
  ]);
});test("数据单重置统一清空指标并刷新下游", async () => {
  const calls = [];
  const sheet = {
    id: 3,
    status: "completed",
    raw_metrics: { revenue: { value: 100 } },
    normalized_metrics: { revenue: { value: 100 } },
    final_metrics: { revenue: { value: 90 } },
    manual_overrides: { revenue: 90 },
  };

  const result = await resetSheetMetrics({
    repository: {
      async resetSheet(id) {
        calls.push(["reset", id]);
        return {
          ...sheet,
          raw_metrics: {},
          normalized_metrics: {},
          final_metrics: {},
          manual_overrides: {},
          status: "pending",
        };
      },
    },
    sheet,
    recalculateDependents: async (updated) => {
      calls.push(["dependents", updated.id, updated.status]);
    },
  });

  assert.equal(result.status, "pending");
  assert.deepEqual(result.final_metrics, {});
  assert.deepEqual(calls, [
    ["reset", 3],
    ["dependents", 3, "pending"],
  ]);
});

test("接播设置自动模式按业务日期寻找前序数据单", async () => {
  const sheet = {
    id: 2,
    business_date: "2026-06-30",
    room_name: "水泵直播间",
    account_name: "小号",
    host_name: "当前主播",
    start_minute: 720,
    end_minute: 840,
  };
  const requestedDates = [];
  const result = await resolveContinuationSetting({
    sheet,
    input: { mode: "auto" },
    listContinuationCandidates: async (businessDate) => {
      requestedDates.push(businessDate);
      return [
        {
          id: 1,
          business_date: "2026-06-30",
          room_name: "水泵直播间",
          account_name: "小号",
          host_name: "前序主播",
          start_minute: 600,
          end_minute: 720,
        },
        {
          id: 3,
          business_date: "2026-06-30",
          room_name: "吹风机直播间",
          account_name: "小号",
          host_name: "其他主播",
          start_minute: 600,
          end_minute: 720,
        },
      ];
    },
  });

  assert.deepEqual(requestedDates, ["2026-06-30"]);
  assert.deepEqual(result, { mode: "auto", predecessorSheetId: 1 });
});

test("接播设置手动模式校验前序数据单且不读取候选", async () => {
  let candidateCalls = 0;
  const result = await resolveContinuationSetting({
    sheet: { id: 2, business_date: "2026-06-30" },
    input: { mode: "manual_yes", predecessorSheetId: "8" },
    listContinuationCandidates: async () => {
      candidateCalls += 1;
      return [];
    },
  });

  assert.equal(candidateCalls, 0);
  assert.deepEqual(result, { mode: "manual_yes", predecessorSheetId: 8 });

  await assert.rejects(
    () =>
      resolveContinuationSetting({
        sheet: { id: 2, business_date: "2026-06-30" },
        input: { mode: "manual_yes", predecessorSheetId: "0" },
      }),
    /请选择前序数据单/
  );
});

test("接播设置拒绝非法模式，手动否不绑定前序", async () => {
  let candidateCalls = 0;
  const result = await resolveContinuationSetting({
    sheet: { id: 2, business_date: "2026-06-30" },
    input: { mode: "manual_no" },
    listContinuationCandidates: async () => {
      candidateCalls += 1;
      return [];
    },
  });

  assert.equal(candidateCalls, 0);
  assert.deepEqual(result, { mode: "manual_no", predecessorSheetId: null });

  await assert.rejects(
    () =>
      resolveContinuationSetting({
        sheet: { id: 2, business_date: "2026-06-30" },
        input: { mode: "manual_maybe" },
      }),
    /接播设置无效/
  );
});

test("接播设置保存统一执行重算和下游刷新", async () => {
  const calls = [];
  const sheet = {
    id: 2,
    business_date: "2026-06-30",
    room_name: "水泵直播间",
    account_name: "小号",
    host_name: "当前主播",
    start_minute: 720,
    end_minute: 840,
  };
  const predecessor = {
    id: 1,
    business_date: "2026-06-30",
    room_name: "水泵直播间",
    account_name: "小号",
    host_name: "前序主播",
    start_minute: 600,
    end_minute: 720,
  };

  const result = await applySheetContinuationSetting({
    repository: {
      async setContinuation(id, mode, predecessorSheetId) {
        calls.push(["set", id, mode, predecessorSheetId]);
        return {
          ...sheet,
          continuation_mode: mode,
          predecessor_sheet_id: predecessorSheetId,
        };
      },
    },
    sheet,
    input: { mode: "auto" },
    listContinuationCandidates: async (businessDate) => {
      calls.push(["candidates", businessDate]);
      return [predecessor, sheet];
    },
    recalculateSheet: async (updated) => {
      calls.push(["recalculate", updated.id, updated.predecessor_sheet_id]);
      return { ...updated, status: "needs_review" };
    },
    recalculateDependents: async (updated) => {
      calls.push(["dependents", updated.id, updated.status]);
    },
  });

  assert.equal(result.status, "needs_review");
  assert.deepEqual(calls, [
    ["candidates", "2026-06-30"],
    ["set", 2, "auto", 1],
    ["recalculate", 2, 1],
    ["dependents", 2, "needs_review"],
  ]);
});

test("数据单日同步统一清理无截图孤儿单", async () => {
  const deleted = [];
  await deleteUnsnapshottedOrphanSheets({
    repository: {
      async deleteSheet(id) {
        deleted.push(Number(id));
      },
    },
    scheduleIds: new Set([101]),
    existingRows: [
      { id: 1, schedule_entry_id: 101, current_snapshot_id: null },
      { id: 2, schedule_entry_id: 202, current_snapshot_id: null },
      { id: 3, schedule_entry_id: null, current_snapshot_id: null },
      { id: 4, schedule_entry_id: 303, current_snapshot_id: 88 },
    ],
  });

  assert.deepEqual(deleted, [2, 3]);
});

test("数据单日同步统一更新自动接播前序链接", async () => {
  const rows = [
    {
      id: 1,
      business_date: "2026-06-30",
      room_name: "水泵直播间",
      account_name: "小号",
      host_name: "前序主播",
      start_minute: 600,
      end_minute: 720,
      continuation_mode: "manual_no",
    },
    {
      id: 2,
      business_date: "2026-06-30",
      room_name: "水泵直播间",
      account_name: "小号",
      host_name: "当前主播",
      start_minute: 720,
      end_minute: 840,
      predecessor_sheet_id: null,
    },
    {
      id: 3,
      business_date: "2026-06-30",
      room_name: "水泵直播间",
      account_name: "小号",
      host_name: "手动主播",
      start_minute: 840,
      end_minute: 960,
      continuation_mode: "manual_no",
    },
  ];
  const updates = [];
  const changed = [];

  await syncAutomaticContinuationLinks({
    repository: {
      async updateContinuation(id, predecessorSheetId) {
        updates.push({ id, predecessorSheetId });
        const row = rows.find((item) => Number(item.id) === Number(id));
        row.predecessor_sheet_id = predecessorSheetId;
        return row;
      },
    },
    rows,
    candidates: rows,
    onChanged: async ({ row, previousPredecessorId, newPredecessorId }) => {
      changed.push({
        id: row.id,
        previousPredecessorId,
        newPredecessorId,
      });
    },
  });

  assert.deepEqual(updates, [{ id: 2, predecessorSheetId: 1 }]);
  assert.deepEqual(changed, [
    { id: 2, previousPredecessorId: null, newPredecessorId: 1 },
  ]);

  updates.length = 0;
  await syncAutomaticContinuationLinks({
    repository: {
      async updateContinuation(id, predecessorSheetId) {
        updates.push({ id, predecessorSheetId });
      },
    },
    rows,
    candidates: rows,
  });
  assert.deepEqual(updates, []);
});

test("数据单排序统一按开播时间和直播间", () => {
  const rows = [
    {
      id: 1,
      business_date: "2026-06-30",
      room_name: "水泵直播间",
      start_minute: 720,
    },
    {
      id: 2,
      business_date: "2026-06-30",
      room_name: "吹风机直播间",
      start_minute: 720,
    },
    {
      id: 3,
      business_date: "2026-06-30",
      room_name: "水泵直播间",
      start_minute: 600,
    },
  ];

  sortSheetsByStartAndRoom(rows);

  assert.deepEqual(
    rows.map((row) => row.id),
    [3, 2, 1]
  );
});
