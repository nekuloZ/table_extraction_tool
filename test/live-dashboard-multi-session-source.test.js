const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const source = fs.readFileSync(path.join(__dirname, "../extensions/qianchuan-material-capture/live-dashboard-auto-submission-controller.js"), "utf8");
const start = source.indexOf("async function liveDashboardSourceForExecutor(");
const end = source.indexOf("function liveDashboardSubmissionErrorMessage(", start);
assert.ok(start >= 0 && end > start);

function resolver(sources, containerId) {
  return vm.runInNewContext(source.slice(start, end) + "\nliveDashboardSourceForExecutor", {
    liveDashboardSubmissionScope: (executor) => executor,
    liveDashboardSourceTypeForProfile: () => "compass",
    getLiveDashboardDataSources: async () => sources,
    registerBrowserSessionInstallation: async () => ({ containerId }),
  });
}

test("同一账号的执行器只能解析当前会话的连接，不能回退到别人的 URL", async () => {
  const sources = [
    { sourceType: "compass", accountId: 7, connectionId: 81,
      sessionContainerId: "first", pageUrl: "https://example.test/first" },
    { sourceType: "compass", accountId: 7, connectionId: 81,
      sessionContainerId: "second", pageUrl: "https://example.test/second" },
  ];
  const resolve = resolver(sources, "second");
  const selected = await resolve({ profileId: "compass_live_dashboard", accountId: 7,
    connectionId: 81, containerId: "second" });
  assert.equal(selected.pageUrl, "https://example.test/second");
  await assert.rejects(resolve({ profileId: "compass_live_dashboard", accountId: 7,
    connectionId: 99, containerId: "second" }), /没有可提交的罗盘连接/);
  await assert.rejects(resolve({ profileId: "compass_live_dashboard", accountId: 7,
    connectionId: 81, containerId: "first" }), /不属于当前浏览器会话/);
});

test("侧栏同账号多会话只显示所选绑定的执行器", () => {
  const content = fs.readFileSync(path.join(__dirname, "../extensions/qianchuan-material-capture/content-script.js"), "utf8");
  const begin = content.indexOf("function liveDashboardExecutorMatchesSource(");
  const finish = content.indexOf("function liveDashboardRebindConnectionId(", begin);
  assert.ok(begin >= 0 && finish > begin);
  const executors = ["first", "second"].map((containerId) => ({
    id: containerId, profileId: "compass_live_dashboard", accountId: 7,
    connectionId: 81, containerId,
  }));
  const resolve = vm.runInNewContext(content.slice(begin, finish) + "\nliveDashboardExecutorForSource", {
    liveDashboardProfileIdForSource: () => "compass_live_dashboard",
    liveDashboardBindingState: { executors },
  });
  assert.equal(resolve({ sourceType: "compass", accountId: 7,
    connectionId: 81, sessionContainerId: "second" }).id, "second");
  assert.equal(resolve({ sourceType: "compass", accountId: 7,
    connectionId: 99, sessionContainerId: "second" }), null);
});

test("绑定向导不会把另一会话的同账号 URL 当作当前结果", () => {
  const content = fs.readFileSync(path.join(__dirname, "../extensions/qianchuan-material-capture/content-script.js"), "utf8");
  const begin = content.indexOf("function liveDashboardBindingWizardSource(");
  const finish = content.indexOf("function liveDashboardBindingWizardPersistable(", begin);
  assert.ok(begin >= 0 && finish > begin);
  const resolve = vm.runInNewContext(content.slice(begin, finish) + "\nliveDashboardBindingWizardSource", {
    liveDashboardBindingWizard: { containerId: "second" },
    liveDashboardBindingState: { accounts: [], sources: [
      { sourceType: "compass", accountId: 7, connectionId: 81,
        sessionContainerId: "first", pageUrl: "https://example.test/first" },
      { sourceType: "compass", accountId: 7, connectionId: 81,
        sessionContainerId: "second", pageUrl: "https://example.test/second" },
    ] },
  });
  assert.equal(resolve({ sourceType: "compass", accountId: 7, connectionId: 81 }).pageUrl,
    "https://example.test/second");
  assert.equal(resolve({ sourceType: "compass", accountId: 7, connectionId: 81,
    containerId: "third" }), null);
});
