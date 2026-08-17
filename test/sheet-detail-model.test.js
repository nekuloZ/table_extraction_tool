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
    "sheetDetailModel.js"
  )
).href;

const statusMeta = {
  pending: { label: "待上传", tone: "neutral" },
  completed: { label: "已完成", tone: "success" },
  needs_review: { label: "待确认", tone: "warning" },
  waiting_predecessor: { label: "等待前序", tone: "warning" },
};

test("数据单详情状态模型识别可编辑、可确认和底部动作文案", async () => {
  const { buildSheetDetailState } = await import(modelUrl);

  const completed = buildSheetDetailState({
    sheet: {
      id: 2,
      status: "completed",
      currentSnapshotId: 9,
      startMinute: 600,
      endMinute: 735,
      calculatedMetrics: { liveRevenue: { value: 100 } },
    },
    statusMeta,
  });

  assert.equal(completed.status.label, "已完成");
  assert.equal(completed.editable, true);
  assert.equal(completed.canConfirm, true);
  assert.equal(completed.hasSnapshot, true);
  assert.equal(completed.durationHours, 2.25);
  assert.equal(completed.durationLabel, "2.25 小时");
  assert.equal(completed.footerHint, "已完成，可再次修正");
  assert.equal(completed.confirmLabel, "保存修正");
  assert.equal(completed.resetDisabled, false);
});

test("数据单详情锁定处理中、等待前序和未开播状态", async () => {
  const { buildSheetDetailState } = await import(modelUrl);

  for (const status of ["processing", "waiting_predecessor", "not_started"]) {
    const state = buildSheetDetailState({
      sheet: {
        id: 1,
        status,
        calculatedMetrics: { liveRevenue: { value: 100 } },
      },
      statusMeta,
      uploading: status === "processing",
    });
    assert.equal(state.editable, false);
    assert.equal(state.canConfirm, false);
    assert.equal(state.resetDisabled, status === "processing");
  }

  const waiting = buildSheetDetailState({
    sheet: { id: 3, status: "waiting_predecessor" },
    statusMeta,
  });
  assert.equal(waiting.footerHint, "前序数据确认后会自动计算");
  assert.equal(waiting.confirmLabel, "确认并完成");
});

test("服务端 workflow 允许接播等待时继续补录，但仍禁止确认", async () => {
  const { buildSheetDetailState } = await import(modelUrl);
  const state = buildSheetDetailState({
    sheet: {
      id: 13,
      status: "waiting_predecessor",
      calculatedMetrics: { liveRevenue: { value: 100 } },
    },
    statusMeta,
    workflow: {
      canRecordInput: true,
      canAdopt: true,
      canConfirm: false,
      canReset: true,
    },
  });

  assert.equal(state.editable, true);
  assert.equal(state.canRecordInput, true);
  assert.equal(state.canConfirm, false);
});

test("排班已删除的数据单在详情中只读", async () => {
  const { buildSheetDetailState } = await import(modelUrl);
  const state = buildSheetDetailState({
    sheet: {
      id: 12,
      status: "completed",
      isScheduleOrphaned: true,
      calculatedMetrics: { liveRevenue: { value: 100 } },
    },
    statusMeta,
  });

  assert.equal(state.isScheduleOrphaned, true);
  assert.equal(state.editable, false);
  assert.equal(state.canConfirm, false);
  assert.equal(state.resetDisabled, true);
  assert.equal(state.notStartedDisabled, true);
});

test("数据单详情模型匹配前序并过滤无效计算警告", async () => {
  const { buildSheetDetailState } = await import(modelUrl);

  const state = buildSheetDetailState({
    sheet: {
      id: 6,
      status: "needs_review",
      predecessorSheetId: "5",
      upstreamChanged: true,
      calculationWarnings: [
        { message: "成交金额小于前序，已按 0 处理" },
        { bad: true },
        null,
      ],
    },
    sheets: [
      { id: 4, hostName: "旧场" },
      { id: 5, hostName: "前序主播" },
    ],
    statusMeta,
  });

  assert.equal(state.predecessor.hostName, "前序主播");
  assert.equal(state.hasCalculationNotice, true);
  assert.deepEqual(state.calculationWarnings, [
    { message: "成交金额小于前序，已按 0 处理" },
  ]);
  assert.equal(state.status.label, "待确认");
});

test("数据单详情反馈模型保留可读错误并提供兜底文案", async () => {
  const { feedbackFromError, feedbackMessage } = await import(modelUrl);

  assert.deepEqual(feedbackMessage("success", "保存完成"), {
    mode: "success",
    message: "保存完成",
  });
  assert.deepEqual(feedbackFromError(new Error("OCR 服务超时"), "上传失败"), {
    mode: "error",
    message: "OCR 服务超时",
  });
  assert.deepEqual(feedbackFromError(null, "保存失败"), {
    mode: "error",
    message: "保存失败",
  });
});
