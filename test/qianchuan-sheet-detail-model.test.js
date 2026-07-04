const assert = require("node:assert/strict");
const fs = require("node:fs");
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
    "qianchuan-data",
    "lib",
    "sheetDetailModel.js"
  )
).href;

const statusMeta = {
  pending: { label: "待上传", tone: "neutral" },
  processing: { label: "识别中", tone: "info" },
  completed: { label: "已完成", tone: "success" },
  needs_review: { label: "待确认", tone: "warning" },
};

const detailFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "qianchuan-data",
  "components",
  "SheetDetail.jsx"
);

test("千川数据单详情模型识别状态、可编辑和确认按钮", async () => {
  const { buildQianchuanSheetDetailState } = await import(modelUrl);

  const completed = buildQianchuanSheetDetailState({
    sheet: {
      id: 7,
      status: "completed",
      currentSnapshotId: 88,
      normalizedMetrics: { qianchuanSpend: { value: 100 } },
    },
    statusMeta,
  });

  assert.equal(completed.status.label, "已完成");
  assert.equal(completed.hasSnapshot, true);
  assert.equal(completed.editable, true);
  assert.equal(completed.canConfirm, true);
  assert.equal(completed.confirmDisabled, false);
  assert.equal(completed.footerHint, "已完成，可再次修正");
  assert.equal(completed.confirmLabel, "保存修正");
});

test("千川数据单详情模型锁定处理中和空指标状态", async () => {
  const { buildQianchuanSheetDetailState } = await import(modelUrl);

  const processing = buildQianchuanSheetDetailState({
    sheet: {
      id: 8,
      status: "processing",
      normalizedMetrics: { qianchuanSpend: { value: 100 } },
    },
    statusMeta,
    uploading: true,
  });
  assert.equal(processing.editable, false);
  assert.equal(processing.canConfirm, false);
  assert.equal(processing.confirmDisabled, true);

  const emptyMetrics = buildQianchuanSheetDetailState({
    sheet: { id: 9, status: "needs_review", normalizedMetrics: {} },
    statusMeta,
  });
  assert.equal(emptyMetrics.editable, true);
  assert.equal(emptyMetrics.canConfirm, false);
  assert.equal(emptyMetrics.confirmLabel, "确认并完成");
});

test("千川数据单详情模型固定分组和可编辑组", async () => {
  const { buildQianchuanSheetDetailState } = await import(modelUrl);

  const state = buildQianchuanSheetDetailState({
    sheet: { id: 10, status: "pending" },
    statusMeta,
  });

  assert.deepEqual(
    state.groups.map((group) => group.key),
    ["performance", "orders", "audience", "engagement", "efficiency"]
  );
  assert.equal(state.groups[0].editable, true);
  assert.equal(
    state.groups.filter((group) => group.editable).length,
    1
  );
});

test("千川数据单详情反馈模型保留可读错误并提供兜底文案", async () => {
  const { qianchuanFeedbackFromError, qianchuanFeedbackMessage } =
    await import(modelUrl);

  assert.deepEqual(qianchuanFeedbackMessage("success", "保存完成"), {
    mode: "success",
    message: "保存完成",
  });
  assert.deepEqual(
    qianchuanFeedbackFromError(new Error("OCR 服务超时"), "上传失败"),
    {
      mode: "error",
      message: "OCR 服务超时",
    }
  );
  assert.deepEqual(qianchuanFeedbackFromError(null, "保存失败"), {
    mode: "error",
    message: "保存失败",
  });
});

test("千川数据单详情组件读取模型结果而不是内联状态判断", () => {
  const detail = fs.readFileSync(detailFile, "utf8");

  assert.match(detail, /buildQianchuanSheetDetailState/);
  assert.match(detail, /qianchuanFeedbackFromError/);
  assert.match(detail, /qianchuanFeedbackMessage/);
  assert.doesNotMatch(detail, /Object\.keys\(sheet\.normalizedMetrics/);
  assert.doesNotMatch(detail, /sheet\.status === "processing"/);
  assert.doesNotMatch(detail, /sheet\.status === "completed"\s*\?/);
});
