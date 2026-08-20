const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const recoveryFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "lib",
  "api-recovery.js"
);
const scheduleActionsFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "hooks",
  "useScheduleActions.js"
);
const scheduleProjectionHookFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "schedule",
  "hooks",
  "useSchedules.js"
);
const apiFile = path.join(
  __dirname,
  "..",
  "frontend",
  "dashboard",
  "src",
  "api.js"
);

async function loadRecovery() {
  return import(pathToFileURL(recoveryFile).href);
}

test("前端恢复按稳定 code 处理 revision、锁定和身份歧义，不依赖错误文案", async () => {
  const { scheduleRecovery } = await loadRecovery();

  const revision = scheduleRecovery({
    code: "REVISION_CONFLICT",
    message: "unrelated localized text",
  });
  assert.equal(revision.action, "refresh");
  assert.match(revision.message, /草稿已保留/);

  const locked = scheduleRecovery({ code: "SCHEDULE_LOCKED" });
  assert.equal(locked.action, "manual_review");
  assert.match(locked.message, /直播数据单/);

  const identity = scheduleRecovery({
    data: {
      code: "AMBIGUOUS_IDENTITY",
      details: { candidateStreamerIds: [3, 5] },
    },
  });
  assert.equal(identity.action, "identity_review");
  assert.deepEqual(identity.details.candidateStreamerIds, [3, 5]);
});

test("排班投影状态只按 code 决定人工重试和刷新反馈", async () => {
  const { projectionRecovery } = await loadRecovery();

  assert.equal(
    projectionRecovery({ code: "PROJECTION_PENDING", projectionType: "live" }).retryable,
    true
  );
  assert.equal(
    projectionRecovery({ code: "PROJECTION_RETRYING", projectionType: "qianchuan" }).retryable,
    false
  );
  assert.equal(
    projectionRecovery({ code: "PROJECTION_FAILED", projectionType: "live" }).retryable,
    true
  );
  const factualBlocked = projectionRecovery({
    code: "PROJECTION_BLOCKED",
    projectionType: "data_sheets",
    lastErrorCode: "SHEET_PROJECTION_FACTUAL_CONFLICT",
  });
  assert.equal(factualBlocked.retryable, true);
  assert.equal(factualBlocked.actionLabel, "按最新排班重新投影");
  assert.equal(projectionRecovery({ code: "PROJECTION_SUCCEEDED" }), null);
});

test("飞书部分发送和未配置能力提供可恢复状态，不泄露后端错误文本", async () => {
  const { scheduleRecovery, shareOutcomeRecovery } = await loadRecovery();

  const lark = scheduleRecovery({
    code: "LARK_NOT_CONFIGURED",
    message: "server implementation detail",
  });
  assert.equal(lark.action, "manual_review");
  assert.doesNotMatch(lark.message, /implementation detail/);

  const partial = shareOutcomeRecovery({
    outcome: "partial",
    sentCount: 1,
    failedCount: 2,
  });
  assert.equal(partial.mode, "partial");
  assert.match(partial.message, /手动重试/);
});

test("拖拽、resize、复制粘贴和撤销统一走可恢复操作契约", () => {
  const actions = fs.readFileSync(scheduleActionsFile, "utf8");
  const projectionHook = fs.readFileSync(scheduleProjectionHookFile, "utf8");
  const apiClient = fs.readFileSync(apiFile, "utf8");

  assert.match(actions, /const recoverScheduleOperation/);
  assert.match(actions, /handleMove/);
  assert.match(actions, /handleResize/);
  assert.match(actions, /handlePaste/);
  assert.match(actions, /handleUndo/);
  assert.match(actions, /hasLockedEntry/);
  assert.match(actions, /await recoverScheduleOperation\(err\)/);
  assert.doesNotMatch(actions, /alert\(err\.message\)/);
  assert.match(projectionHook, /\/retry`,\s*\{ generation: task\.generation \}/);
  assert.match(apiClient, /error\.code = data\?\.code/);
  assert.match(apiClient, /error\.details = data\?\.details/);
});
