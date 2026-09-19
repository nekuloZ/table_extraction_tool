const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createCollectorRuntimeRecovery } = require("../desktop/collector/collector-runtime-recovery");
const { createBrowserSessionLauncher } = require("../scripts/browser-session-launcher");
const { createTerminalSessionRegistry } = require("../desktop/collector/terminal-session-registry");
const {
  createCollectorRuntime, readPendingCollectionReports, readPendingIdentityLookupReports,
} = require("../desktop/collector/collector-runtime");

const now = () => new Date("2026-09-19T00:00:00Z");
function task(kind = "collect", state = "collecting") {
  return { kind, state, session: { containerId: "session-11" },
    run: { id: 201 }, lookup: { id: 301 }, deadlineAt: "2026-09-19T00:10:00Z" };
}
function recoveryFixture(item, inspect) {
  const activeSessionWork = new Map([["session-11", item]]);
  const failures = [];
  const noop = async () => {};
  const record = kind => async (id, input) => {
    failures.push({ kind, id, ...input });
    activeSessionWork.delete("session-11");
  };
  const recovery = createCollectorRuntimeRecovery({
    now, activeTasks: new Map(), activeSessionWork, activeTerminalConfirmations: new Map(),
    failTask: noop, failCollectionTask: record("collect"), failIdentityLookupTask: record("identity_lookup"),
    finishCollectionSessionValidation: noop, finishTerminalSessionConfirmation: noop,
    ensureSessionRegistryLoaded: noop, sessionRegistry: {}, request: noop,
    normalizeText: value => String(value || ""), collectorRuntimeError: message => new Error(message),
    normalizeCollectionSessionRetirement: value => value, collectionSessionProtocolVersion: 3,
    refreshTerminalCollectionSession: noop, collectionSessionReconciliation: new Map(),
    terminalOutboxRetryMs: 1000, setLastError: noop, isContainerRunning: inspect,
  });
  return { recovery, activeSessionWork, failures };
}

for (const kind of ["collect", "identity_lookup"]) {
  test(kind + ": closed process converges before deadline", async () => {
    const f = recoveryFixture(task(kind), async id => { assert.equal(id, "session-11"); return false; });
    await f.recovery.expireTimedOutTasks();
    assert.equal(f.failures.length, 1);
    assert.equal(f.failures[0].errorCode, kind === "collect" ? "RUNTIME_UNAVAILABLE" : "IDENTITY_LOOKUP_FAILED");
    assert.match(f.failures[0].errorMessage, /会话已关闭/);
    assert.equal(f.activeSessionWork.size, 0);
    await f.recovery.expireTimedOutTasks();
    assert.equal(f.failures.length, 1);
  });
}
for (const state of ["opening", "ready", "report_pending", "report_persist_failed", "identity_report_persist_failed"]) {
  test(state + ": process closure cannot replace unstarted work or durable report", async () => {
    let inspections = 0;
    const f = recoveryFixture(task("collect", state), async () => { inspections++; return false; });
    await f.recovery.expireTimedOutTasks();
    assert.equal(inspections, 0);
    assert.equal(f.failures.length, 0);
  });
}
for (const result of [true, null, undefined, "error"]) {
  test("unknown/running process preserves task: " + result, async () => {
    const f = recoveryFixture(task(), async () => { if (result === "error") throw Error("inspection denied"); return result; });
    await f.recovery.expireTimedOutTasks();
    assert.equal(f.failures.length, 0);
    assert.equal(f.activeSessionWork.size, 1);
  });
}
for (const change of ["removed", "replaced", "persisting"]) {
  test("receipt race during inspection: " + change, async () => {
    const item = task();
    const f = recoveryFixture(item, async () => {
      if (change === "removed") f.activeSessionWork.clear();
      if (change === "replaced") f.activeSessionWork.set("session-11", task());
      if (change === "persisting") item.state = "report_persist_failed";
      return false;
    });
    await f.recovery.expireTimedOutTasks();
    assert.equal(f.failures.length, 0);
  });
}
test("unknown process keeps existing timeout fallback; persistence failure remains protected", async () => {
  const item = task(); item.deadlineAt = "2026-09-18T00:00:00Z";
  const f = recoveryFixture(item, async () => { throw Error("inspection denied"); });
  await f.recovery.expireTimedOutTasks();
  assert.equal(f.failures.length, 1);
  assert.match(f.failures[0].errorMessage, /超时/);
  const protectedTask = task("collect", "report_persist_failed");
  protectedTask.deadlineAt = item.deadlineAt;
  const protectedFixture = recoveryFixture(protectedTask, async () => false);
  await protectedFixture.recovery.expireTimedOutTasks();
  assert.equal(protectedFixture.failures.length, 0);
});

async function launcherFixture(t, platform = "win32") {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-close-gate-"));
  // Only this test's uniquely allocated directory is removed.
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const state = { stdout: "123\n", error: null, checks: [], opens: [] };
  const launcher = createBrowserSessionLauncher({
    configPath: path.join(root, "containers.json"), profileRoot: path.join(root, "profiles"),
    chromePath: "fixture-browser.exe", isolatedBrowserPath: "fixture-browser.exe", extensionPath: "", platform,
    execFile(file, args, options, callback) {
      state.checks.push({ file, args, options });
      callback(state.error, state.stdout, "");
    },
    spawnProcess(file, args) { state.opens.push({ file, args }); return { unref() {} }; },
  });
  await launcher.createContainer({ id: "session-11", label: "Test session" });
  return { root, launcher, state };
}
test("launcher reports true/false only for inspected isolated profiles and bounds the process call", async t => {
  const f = await launcherFixture(t);
  assert.equal(await f.launcher.isContainerRunning("session-11"), true);
  f.state.stdout = "";
  assert.equal(await f.launcher.isContainerRunning("session-11"), false);
  const check = f.state.checks.at(-1);
  assert.equal(check.file, "powershell.exe");
  assert.equal(check.options.timeout, 5000);
  assert.equal(check.options.windowsHide, true);
  const script = Buffer.from(check.args.at(-1), "base64").toString("utf16le");
  assert.match(script, /\$ErrorActionPreference = 'Stop'/);
  assert.ok(script.includes(Buffer.from(path.join(f.root, "profiles", "session-11")).toString("base64")));
  f.state.error = Error("process query failed");
  await assert.rejects(f.launcher.isContainerRunning("session-11"), { status: 503 });
  const before = f.state.checks.length;
  assert.equal(await f.launcher.isContainerRunning("missing-profile"), null);
  await f.launcher.registerSharedContainer();
  assert.equal(await f.launcher.isContainerRunning("shared-default-browser"), null);
  assert.equal(f.state.checks.length, before);
});
test("unsupported platform is unknown, not a closed browser", async t => {
  const f = await launcherFixture(t, "linux");
  assert.equal(await f.launcher.isContainerRunning("session-11"), null);
  assert.equal(f.state.checks.length, 0);
});

for (const kind of ["collect", "identity_lookup"]) {
  test(kind + ": real launcher/runtime/recovery/outbox releases closed work only after durable receipt", async t => {
    const f = await launcherFixture(t);
    const registry = createTerminalSessionRegistry({ registryPath: path.join(f.root, "registry.json"), now });
    await registry.load();
    await registry.upsertSession({
      containerId: "session-11", label: "Test session", installationId: "fixture-device",
      deviceCredential: "fixture-credential", remoteSessionId: 11, state: "ready",
    });
    let claimed = false, offline = true;
    const reports = [];
    const reportPath = path.join(f.root, "reports.json");
    const runtime = createCollectorRuntime({
      agentRoot: f.root, apiBaseUrl: "http://127.0.0.1:1", bridgePort: 0, now,
      terminalSessionRegistry: registry, browserLauncher: f.launcher,
      pendingCollectionReportPath: reportPath, pendingIdentityLookupReportPath: path.join(f.root, "identity-reports.json"),
      setIntervalFn: () => ({ unref() {} }), clearIntervalFn() {},
      fetchImpl: async (url, options = {}) => {
        const body = options.body ? JSON.parse(options.body) : {};
        let data = {};
        const claimRoute = kind === "collect" ? "/runs/claim" : "/identity-lookups/claim";
        if (url.endsWith("/claim")) {
          data = null;
          if (url.endsWith(claimRoute) && !claimed) {
            claimed = true;
            data = { id: kind === "collect" ? 201 : 301, collectionSessionId: 11, claimToken: "fixture-claim",
              pageRoute: "buyin", targetSnapshot: { targetKind: "creator" }, accountName: "Test target" };
          }
        }
        if (url.endsWith("/fail")) {
          // Verify actual on-disk write-ahead before either network failure or ACK.
          const file = kind === "collect" ? reportPath : path.join(f.root, "identity-reports.json");
          assert.match(await fs.readFile(file, "utf8"), /会话已关闭/);
          reports.push(body);
          if (offline) throw Error("fixture offline");
        }
        return { ok: true, status: 200, async json() { return { data }; } };
      },
    });
    try {
      await runtime.start();
      assert.equal(runtime.getStatus().activeTasks[0].state, "ready");
      const input = { containerId: "session-11", collectionSessionId: 11, protocolVersion: 3,
        pageRoute: kind === "collect" ? "buyin" : "compass" };
      const accepted = kind === "collect"
        ? await runtime.takeNextCollectionTask(input) : await runtime.takeNextIdentityLookupTask(input);
      assert.ok(accepted);
      assert.equal(runtime.getStatus().activeTasks[0].state, "collecting");
      await runtime.poll();
      assert.equal(runtime.getStatus().activeTasks[0].state, "collecting", "running process must not fail");
      f.state.stdout = "";
      await runtime.poll();
      assert.equal(runtime.getStatus().activeTasks.length, 0, "closed browser must release work before timeout");
      assert.ok(reports.length > 0);
      assert.equal(reports[0].claimToken, "fixture-claim");
      assert.match(reports[0].errorMessage, /会话已关闭/);
      assert.equal(reports[0].errorCode, kind === "collect" ? "RUNTIME_UNAVAILABLE" : "IDENTITY_LOOKUP_FAILED");
      const readReports = () => kind === "collect"
        ? readPendingCollectionReports({ pendingReportPath: reportPath })
        : readPendingIdentityLookupReports({ pendingReportPath: path.join(f.root, "identity-reports.json") });
      assert.equal((await readReports()).size, 1, "offline failure stays durable");
      offline = false;
      await runtime.poll();
      assert.equal((await readReports()).size, 0, "ACK clears pending receipt");
      assert.equal(f.state.opens.length, 1, "report retry must not reopen the page");
      assert.equal(registry.getExecutionSessionByContainer("session-11").state, "ready");
    } finally {
      await runtime.stop();
    }
  });
}
