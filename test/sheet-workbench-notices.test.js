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
    "sheets",
    "workbenchNotices.js"
  )
).href;

test("工作台将需要行动的状态集中为通知点，并按真实条数计数", async () => {
  const { buildWorkbenchNotices } = await import(modelUrl);
  const model = buildWorkbenchNotices({
    activeRemotePending: true,
    remotePendingText: "有其他人的更新待同步。",
    onApplyPending() {},
    dictionaryError: "字典读取失败",
    onRefreshDictionaries() {},
    unresolvedTitle: "直播",
    unresolvedPluginInputs: { inputs: [{ id: 1 }, { id: 2 }, { id: 3 }] },
    onToggleUnresolved() {},
    activeError: "当天数据单读取失败",
    hasLoadedCurrentScope: true,
    onRefresh() {},
  });

  assert.deepEqual(
    model.actionItems.map((entry) => entry.key),
    ["remote_pending", "dictionary_error", "unresolved_plugin_inputs", "scope_load_error"]
  );
  assert.equal(model.notificationCount, 6);
  assert.equal(model.toast, null);
});

test("工作台成功和失败反馈只作为短暂 toast，周视图不显示待归属输入", async () => {
  const { buildWorkbenchNotices } = await import(modelUrl);
  const success = buildWorkbenchNotices({
    feedback: { mode: "success", message: "已同步直播数据" },
    unresolvedPluginInputs: { inputs: [{ id: 1 }] },
    isWeekView: true,
  });
  assert.deepEqual(success.toast, {
    tone: "success",
    message: "已同步直播数据",
    timeoutMs: 3500,
  });
  assert.equal(success.notificationCount, 0);

  const failure = buildWorkbenchNotices({
    feedback: { mode: "error", message: "导出失败" },
  });
  assert.deepEqual(failure.toast, {
    tone: "error",
    message: "导出失败",
    timeoutMs: 5000,
  });
});

test("日视图将排班未生成数据单集中到通知菜单，并保留排班入口", async () => {
  const { buildWorkbenchNotices } = await import(modelUrl);
  let opened = false;
  const model = buildWorkbenchNotices({
    dayIssues: [
      { message: "吹风机大号 18:00–20:00 尚未生成数据单" },
      { message: "水泵小号 20:00–次日 00:00 尚未生成数据单" },
    ],
    onOpenScheduleIssues() {
      opened = true;
    },
  });

  assert.equal(model.notificationCount, 2);
  assert.deepEqual(model.actionItems.map((entry) => entry.key), ["schedule_sheet_issues"]);
  assert.equal(model.actionItems[0].title, "2 条排班尚未生成数据单");
  assert.equal(model.actionItems[0].detail, "吹风机大号 18:00–20:00 尚未生成数据单");
  model.actionItems[0].onAction();
  assert.equal(opened, true);
});
