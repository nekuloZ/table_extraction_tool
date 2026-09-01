const assert = require("node:assert/strict");
const test = require("node:test");
const workflow = require("../src/services/sheet-workflow");
const {
  applySheetContextUpdate,
  assertSheetCanAcceptUpdates,
  normalizeSheetContextInput,
  resetSheetMetrics,
  scheduleContextForSheet,
  runSheetProcessing,
  scheduleContextChanged,
  scheduleSnapshot,
  serializeSheetBase,
  sortSheetsByStartAndRoom,
  statusAfterCalculation,
} = workflow;

test("旧手工前序工作流不再对外暴露", () => {
  for (const name of [
    "applySheetContinuationSetting",
    "applySheetActualInfoUpdate",
    "resolveContinuationSetting",
    "findAutomaticPredecessor",
    "recalculateDependents",
  ]) {
    assert.equal(Object.hasOwn(workflow, name), false, `${name} must stay removed`);
  }
});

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

test("排班快照以稳定 room_id 和 revision 标识来源", () => {
  const snapshot = scheduleSnapshot({
    id: 19,
    room_id: 3,
    room_name_snapshot: "水泵直播间",
    schedule_date: "2026-08-13",
    revision: 7,
    host_names: ["伍家宜"],
    account_name: "小号",
    start_minute: 840,
    end_minute: 960,
  });

  assert.equal(snapshot.room_id, 3);
  assert.equal(snapshot.room_name, "水泵直播间");
  assert.equal(snapshot.schedule_revision, 7);
  assert.equal(snapshot.schedule_context.room_id, 3);
  assert.ok(snapshot.schedule_fingerprint);
});

test("计划刷新只更新未被实际层覆盖的字段", () => {
  const existing = {
    business_date: "2026-08-13",
    room_id: 1,
    room_name: "吹风机直播间",
    host_name: "排班主播",
    account_name: "大号",
    account_id: null,
    operator_name: "排班中控",
    start_minute: 600,
    end_minute: 720,
    schedule_context: {
      room_id: 1,
      room_name: "吹风机直播间",
      host_name: "排班主播",
      account_name: "大号",
      operator_name: "排班中控",
      start_minute: 600,
      end_minute: 720,
    },
    actual_context: { host_name: "实际主播" },
  };
  const nextSnapshot = scheduleSnapshot({
    id: 19,
    room_id: 1,
    room_name_snapshot: "吹风机直播间",
    schedule_date: "2026-08-13",
    revision: 2,
    host_names: ["新的排班主播"],
    account_name: "小号",
    start_minute: 660,
    end_minute: 780,
  });

  assert.equal(scheduleContextChanged(existing, nextSnapshot), true);
  assert.deepEqual(scheduleContextForSheet(existing), {
    room_id: 1,
    room_name: "吹风机直播间",
    host_name: "排班主播",
    account_name: "大号",
    account_id: null,
    operator_name: "排班中控",
    start_minute: 600,
    end_minute: 720,
  });
});

test("计算状态映射保持单一入口", () => {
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
    accountId: null,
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
    accountId: null,
    operatorName: "中控A",
    startMinute: 600,
    endMinute: 720,
    status: "pending",
    occurrenceState: "waiting",
    hasActualInput: false,
    actualInputAt: null,
    currentSnapshotId: 88,
    rawMetrics: { spend: { value: 10 } },
    normalizedMetrics: { spend: { value: 9 } },
    finalMetrics: { spend: { value: 8 } },
    manualOverrides: { spend: { value: 8 } },
    snapshotVersions: {},
    calculationWarnings: [],
    upstreamChanged: true,
    contextOverridden: false,
    actualIntervalConfirmedAt: null,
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
    account_id: null,
    operator_name: "中控A",
    product_name: "新商品",
    start_minute: 1320,
    end_minute: 1500,
      notes: "",
      audit_reason: "",
      actor_id: null,
      actor_name: null,
      actual_context: {
      host_name: "施雨楠",
      product_name: "新商品",
      notes: "",
    },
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

test("实际主播只接受稳定 ID，客户端名称不能写入身份快照", () => {
  const sheet = {
    room_name: "水泵直播间",
    host_name: "排班主播",
    account_name: "小号",
    start_minute: 600,
    end_minute: 720,
  };
  const context = normalizeSheetContextInput(sheet, {
    actualStreamerId: 42,
    actualStreamerName: "伪造名称",
  });

  assert.equal(context.actual_streamer_id, 42);
  assert.equal(Object.hasOwn(context, "actual_streamer_name_snapshot"), false);
  assert.throws(
    () => normalizeSheetContextInput(sheet, { actualStreamerId: null }),
    /明确标记为身份未确认/
  );
  assert.deepEqual(
    normalizeSheetContextInput(sheet, {
      actualStreamerId: null,
      markActualStreamerUnresolved: true,
    }).actual_streamer_name_snapshot,
    null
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
        account_id: null,
        operator_name: "中控A",
        product_name: "新商品",
        start_minute: 600,
        end_minute: 720,
        notes: "",
        audit_reason: "",
        actor_id: null,
        actor_name: null,
        actual_context: {
          host_name: "樊冰",
          product_name: "新商品",
          notes: "",
        },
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
        account_id: null,
        operator_name: "中控A",
        product_name: "新商品",
        start_minute: 600,
        end_minute: 720,
        notes: "",
        actual_context: {
          host_name: "樊冰",
          product_name: "新商品",
          notes: "",
        },
        continuation_mode: "manual_no",
        predecessor_sheet_id: null,
        expected_revision: 8,
      },
    ],
    ["recalculate", 3],
    ["dependents", 3],
  ]);
});

test("数据单重置统一清空指标并刷新下游", async () => {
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
