const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const {
  acquireCollectorProfileLock,
  createCollectorRuntime,
  readPendingCollectionReports,
  readPendingIdentityLookupReports,
} = require("../desktop/collector/collector-runtime");
const { createTerminalSessionRegistry } = require("../desktop/collector/terminal-session-registry");

function jsonResponse(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return { data };
    },
  };
}

function jsonErrorResponse(error, code, status = 409) {
  return {
    ok: false,
    status,
    async json() {
      return { error, code };
    },
  };
}

function validBuyinResultSnapshot(douyinAccountId, uid) {
  return {
    schemaVersion: 1,
    sourceType: "buyin",
    target: { douyinAccountId, targetKind: "creator" },
    profile: { uid },
    history: {
      headers: ["日期"],
      rows: [{ date: "2026-08-05" }],
      rowCount: 1,
      completeness: "complete",
    },
    recordCount: 1,
  };
}

async function createReadyTerminalSessionRegistry(root, sessions) {
  const registry = createTerminalSessionRegistry({ registryPath: path.join(root, "terminal-session-registry.v1.json") });
  await registry.load();
  for (const session of sessions) {
    await registry.upsertSession({
      containerId: session.containerId,
      label: session.label,
      installationId: "device-1",
      deviceCredential: "credential-1",
      remoteSessionId: session.collectionSessionId,
      state: "ready",
    });
  }
  return registry;
}

function withTimeout(promise, message, timeoutMs = 5_000) {
  let timeout = null;
  const deadline = new Promise((_, reject) => {
    timeout = setTimeout(() => reject(new Error(typeof message === "function" ? message() : message)), timeoutMs);
  });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timeout));
}

function readCollectorRuntimeSource(...names) {
  return names.map((name) => require("node:fs").readFileSync(
    path.join(__dirname, "..", "desktop", "collector", name),
    "utf8"
  )).join("\n");
}

test("v1 页面来源执行默认关闭，不能作为同行采集会话入口", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-v1-gate-"));
  const runtime = createCollectorRuntime({
    agentRoot: root,
    fetchImpl: async () => jsonResponse({}),
  });
  try {
    await assert.rejects(
      runtime.registerSource({
        installationId: "install-1",
        deviceCredential: "local-secret",
        connection: {
          sourceType: "compass",
          roomName: "旧来源",
          accountName: "抖店",
          containerId: "legacy-container",
        },
      }),
      (error) => error.code === "collector_runtime_v1_disabled"
    );
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("Profile lock 阻止两个终端同时接管同一本机配置", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-lock-"));
  const lockPath = path.join(root, "collector-runtime.lock");
  const release = await acquireCollectorProfileLock({
    lockPath,
    processId: 111,
    isProcessRunning: (processId) => processId === 111,
  });
  try {
    await assert.rejects(
      acquireCollectorProfileLock({
        lockPath,
        processId: 222,
        isProcessRunning: (processId) => processId === 111,
      }),
      (error) => error.code === "collector_profile_locked"
    );
  } finally {
    await release();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("旧协议待重报记录会被忽略，不阻塞终端重启", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-legacy-pending-"));
  const pendingReportPath = path.join(root, "collector-runtime-pending-reports.v2.json");
  await fs.writeFile(
    pendingReportPath,
    JSON.stringify({
      version: 1,
      reports: [{
        runId: 91,
        claimToken: "legacy-claim",
        status: "failed",
        session: {
          collectionSessionId: 7,
          label: "旧会话",
          containerId: "legacy-container",
          installationId: "legacy-installation",
          deviceCredential: "local-only",
          protocolVersion: 2,
        },
      }],
    }),
    "utf8"
  );
  try {
    const reports = await readPendingCollectionReports({ pendingReportPath });
    assert.equal(reports.size, 0);
    const saved = JSON.parse(await fs.readFile(pendingReportPath, "utf8"));
    assert.equal(saved.reports.length, 1);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("终端创建抖店会话只落本机注册表，不由 Web 直接登记远端会话", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-terminal-session-"));
  const createdContainers = [];
  const requests = [];
  const runtime = createCollectorRuntime({
    agentRoot: root,
    createContainerId: () => "isolated-doudian-1",
    browserLauncher: {
      async createContainer(input) {
        createdContainers.push(input);
      },
      async openContainer() {},
    },
    fetchImpl: async (url, options = {}) => {
      requests.push({ url, body: options.body ? JSON.parse(options.body) : null });
      return jsonResponse({});
    },
  });
  try {
    const created = await runtime.createTerminalSession({ label: "水泵抖店" });
    assert.equal(created.containerId, "isolated-doudian-1");
    assert.equal(created.remoteSessionId, null);
    assert.deepEqual(createdContainers, [{ id: "isolated-doudian-1", label: "水泵抖店", mode: "isolated" }]);

    const [visible] = runtime.getStatus().terminalSessions;
    assert.equal(visible.containerId, "isolated-doudian-1");
    assert.equal(visible.deviceCredential, undefined);
    assert.equal(requests.length, 0);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("登录启动只打开抖店精选联盟入口，并由终端保存确认任务", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-login-"));
  const opened = [];
  const runtime = createCollectorRuntime({
    agentRoot: root,
    createContainerId: () => "isolated-doudian-login",
    browserLauncher: {
      async createContainer() {},
      async openContainer(input) {
        opened.push(input);
      },
    },
    fetchImpl: async () => jsonResponse({}),
  });
  try {
    const created = await runtime.createTerminalSession({ label: "水泵抖店" });
    await runtime.startTerminalSessionLogin(created.containerId);
    assert.equal(opened.length, 1);
    assert.equal(opened[0].containerId, created.containerId);
    assert.match(opened[0].url, /^https:\/\/buyin\.jinritemai\.com\//);
    assert.equal(runtime.getStatus().terminalSessions[0].state, "verifying");
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("企业号查询打开罗盘时会 bootstrap 抖店会话上下文", () => {
  const source = readCollectorRuntimeSource("collection-dispatcher.js");
  const start = source.indexOf("async function claimIdentityLookupForCollectionSession");
  const end = source.indexOf("async function claimForSource", start);
  const body = source.slice(start, end);
  assert.match(body, /platformUrlForIdentityLookup\(\)[\s\S]{0,220}terminalSessionBootstrap:\s*true/);
});

test("扩展升级后，同行采集会话首次打开会请求刷新该独立 Profile", () => {
  const source = readCollectorRuntimeSource("collector-runtime.js", "collection-dispatcher.js");
  assert.match(source, /refreshExtensionBeforeNextCollectionRun/);
  assert.match(source, /async function openCollectionContainer\(session, input = \{\}\)/);
  const start = source.indexOf("async function claimForCollectionSession");
  const end = source.indexOf("async function claimIdentityLookupForCollectionSession", start);
  assert.match(source.slice(start, end), /openCollectionContainer\(session,[\s\S]{0,180}platformUrlForRun\(run\)/);
});

test("独立采集会话在同一轮轮询并行分派，且每个会话只暴露一个 activeWork", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-session-parallel-"));
  const registry = await createReadyTerminalSessionRegistry(root, [
    { collectionSessionId: 11, containerId: "session-11", label: "会话 11" },
    { collectionSessionId: 12, containerId: "session-12", label: "会话 12" },
  ]);
  const opened = [];
  let identityClaims = 0;
  let runClaims = 0;
  let signalInitialDispatch;
  const initialDispatch = new Promise((resolve) => { signalInitialDispatch = resolve; });
  const runtime = createCollectorRuntime({
    agentRoot: root,
    bridgePort: 0,
    terminalSessionRegistry: registry,
    browserLauncher: {
      async openContainer(input) {
        opened.push(input);
        if (opened.length === 2) signalInitialDispatch();
      },
    },
    fetchImpl: async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : {};
      if (url.includes("/identity-lookups/claim")) {
        identityClaims += 1;
        return jsonResponse(Number(body.collectionSessionId) === 11 ? {
          id: 301,
          collectionSessionId: 11,
          claimToken: "identity-301",
          accountName: "同行企业号",
        } : null);
      }
      if (url.includes("/runs/claim")) {
        runClaims += 1;
        return jsonResponse(Number(body.collectionSessionId) === 12 ? {
          id: 302,
          collectionSessionId: 12,
          claimToken: "run-302",
          pageRoute: "buyin",
          targetSnapshot: { targetKind: "creator" },
        } : null);
      }
      return jsonResponse({});
    },
  });
  try {
    await runtime.start();
    await withTimeout(initialDispatch, () => `会话并行分派超时（opened=${opened.length}, identityClaims=${identityClaims}, runClaims=${runClaims}）`);

    assert.deepEqual(opened.map((item) => item.containerId).sort(), ["session-11", "session-12"]);
    const workBySession = new Map(runtime.getStatus().collectionSessions.map((session) => [session.collectionSessionId, session.activeWork]));
    assert.equal(workBySession.get(11).kind, "identity_lookup");
    assert.equal(workBySession.get(12).kind, "collect");
    assert.equal(runtime.getStatus().activeTasks.length, 2);

    const initialClaimCounts = { identityClaims, runClaims };
    await runtime.poll();
    assert.deepEqual(
      { identityClaims, runClaims },
      initialClaimCounts,
      "已有 activeWork 的会话不能在下一轮领取第二个 collect 或 identity lookup"
    );
  } finally {
    await runtime.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("一个会话的待上报结果失败不会阻塞另一个会话领取", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-pending-isolation-"));
  const registry = await createReadyTerminalSessionRegistry(root, [
    { collectionSessionId: 21, containerId: "session-21", label: "会话 21" },
    { collectionSessionId: 22, containerId: "session-22", label: "会话 22" },
  ]);
  const opened = [];
  let allowSecondSessionClaim = false;
  let firstSessionClaimed = false;
  let signalFirstDispatch;
  let signalSecondDispatch;
  const firstDispatch = new Promise((resolve) => { signalFirstDispatch = resolve; });
  const secondDispatch = new Promise((resolve) => { signalSecondDispatch = resolve; });
  const runtime = createCollectorRuntime({
    agentRoot: root,
    bridgePort: 0,
    terminalSessionRegistry: registry,
    browserLauncher: {
      async openContainer(input) {
        opened.push(input);
        if (input.containerId === "session-21") signalFirstDispatch();
        if (input.containerId === "session-22") signalSecondDispatch();
      },
    },
    fetchImpl: async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : {};
      if (url.includes("/identity-lookups/claim")) return jsonResponse(null);
      if (url.includes("/runs/claim")) {
        if (Number(body.collectionSessionId) === 21 && !firstSessionClaimed) {
          firstSessionClaimed = true;
          return jsonResponse({
            id: 401,
            collectionSessionId: 21,
            claimToken: "run-401",
            pageRoute: "buyin",
            targetSnapshot: { douyinAccountId: "40100000001", targetKind: "creator" },
          });
        }
        if (Number(body.collectionSessionId) === 22 && allowSecondSessionClaim) {
          return jsonResponse({
            id: 402,
            collectionSessionId: 22,
            claimToken: "run-402",
            pageRoute: "buyin",
            targetSnapshot: { douyinAccountId: "40200000002", targetKind: "creator" },
          });
        }
        return jsonResponse(null);
      }
      if (url.includes("/runs/401/complete")) return jsonResponse({}, 503);
      return jsonResponse({});
    },
  });
  try {
    await runtime.start();
    await withTimeout(firstDispatch, "首个会话未领取任务");
    const reported = await runtime.completeCollectionTask(401, {
      resultSnapshot: validBuyinResultSnapshot("40100000001", "creator-401"),
      evidenceSnapshot: {},
    });
    assert.equal(reported.status, "report_pending");
    assert.equal(runtime.getStatus().pendingCollectionReports.length, 1);

    allowSecondSessionClaim = true;
    await runtime.poll();
    await withTimeout(secondDispatch, "待上报失败阻塞了另一会话领取");

    assert.equal(opened.some((item) => item.containerId === "session-22"), true);
    const pending = runtime.getStatus().pendingCollectionReports;
    assert.equal(pending.length, 1);
    assert.equal(pending[0].collectionSessionId, 21);
  } finally {
    await runtime.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("采集结果无法落盘时不发送也不释放唯一的内存证据", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-report-persist-failed-"));
  const pendingCollectionReportPath = path.join(root, "pending-collection-reports.json");
  const registry = await createReadyTerminalSessionRegistry(root, [
    { collectionSessionId: 61, containerId: "session-61", label: "会话 61" },
  ]);
  const fileSystem = Object.create(fs);
  fileSystem.rename = async (from, to) => {
    if (to === pendingCollectionReportPath) throw new Error("模拟磁盘写入失败");
    return fs.rename(from, to);
  };
  let claimed = false;
  let completeRequests = 0;
  const runtime = createCollectorRuntime({
    agentRoot: root,
    bridgePort: 0,
    terminalSessionRegistry: registry,
    pendingCollectionReportPath,
    fileSystem,
    browserLauncher: { async openContainer() {} },
    fetchImpl: async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : {};
      if (url.includes("/identity-lookups/claim")) return jsonResponse(null);
      if (url.includes("/runs/claim")) {
        if (claimed || Number(body.collectionSessionId) !== 61) return jsonResponse(null);
        claimed = true;
        return jsonResponse({
          id: 601,
          collectionSessionId: 61,
          claimToken: "run-601",
          pageRoute: "buyin",
          targetSnapshot: { douyinAccountId: "60100000001", targetKind: "creator" },
        });
      }
      if (url.includes("/runs/601/complete")) completeRequests += 1;
      return jsonResponse({});
    },
  });
  try {
    await runtime.start();
    const result = await runtime.completeCollectionTask(601, {
      resultSnapshot: validBuyinResultSnapshot("60100000001", "creator-601"),
    });
    assert.equal(result.status, "report_persist_failed");
    assert.equal(completeRequests, 0, "落盘失败前不得向服务端发送结果");
    const session = runtime.getStatus().collectionSessions.find((item) => item.collectionSessionId === 61);
    assert.equal(session.activeWork.state, "report_persist_failed");
  } finally {
    await runtime.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});

for (const finalConfirmation of [false, true]) test(`定位回执先落盘并重放，finalConfirmation=${finalConfirmation}`, async () => {
  const confirmedProfile = { name: "水泵店", targetKind: "creator", canonicalPlatformUid: "dy-701",
    douyinAccountId: "dy-701", pageUid: "page-701",
    profileUrl: "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=page-701",
    avatar: "https://example.com/avatar.png" };
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-identity-outbox-"));
  const pendingIdentityLookupReportPath = path.join(root, "pending-identity-lookups.json");
  const registry = await createReadyTerminalSessionRegistry(root, [
    { collectionSessionId: 71, containerId: "session-71", label: "会话 71" },
  ]);
  let claimed = false;
  let completeRequests = 0;
  let durableBeforePost = false;
  const runtime = createCollectorRuntime({
    agentRoot: root,
    bridgePort: 0,
    terminalSessionRegistry: registry,
    pendingIdentityLookupReportPath,
    browserLauncher: { async openContainer() {} },
    fetchImpl: async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : {};
      if (url.includes("/identity-lookups/claim")) {
        if (claimed || Number(body.collectionSessionId) !== 71) return jsonResponse(null);
        claimed = true;
        return jsonResponse({
          id: 701,
          collectionSessionId: 71,
          claimToken: "identity-701",
          accountName: "水泵店",
          ...(finalConfirmation ? { purpose: "profile_confirmation", expectedIdentity: {
            targetKind: "creator", canonicalPlatformUid: "dy-701" } } : {}),
        });
      }
      if (url.includes("/runs/claim")) return jsonResponse(null);
      if (url.includes("/identity-lookups/701/complete")) {
        completeRequests += 1;
        const persisted = JSON.parse(await fs.readFile(pendingIdentityLookupReportPath, "utf8"));
        durableBeforePost = persisted.reports.some((report) => report.lookupId === 701 && report.claimToken === "identity-701");
        if (finalConfirmation) {
          assert.deepEqual(body.confirmedProfile, confirmedProfile);
          const restored = await readPendingIdentityLookupReports({ pendingReportPath: pendingIdentityLookupReportPath });
          assert.deepEqual([...restored.values()][0].confirmedProfile, confirmedProfile, "reload preserves homepage and avatar");
        }
        return completeRequests === 1 ? jsonResponse({}, 503) : jsonResponse({ id: 701, status: "succeeded" });
      }
      return jsonResponse({});
    },
  });
  try {
    await runtime.start();
    // Final execution is not enabled yet: inject its receipt to exercise transport only.
    const task = finalConfirmation ? { id: 701 } : await runtime.takeNextIdentityLookupTask({
      collectionSessionId: 71,
      containerId: "session-71",
      pageRoute: "compass",
      protocolVersion: 3,
    });
    assert.equal(task.id, 701);
    if (finalConfirmation) {
      await assert.rejects(runtime.completeIdentityLookupTask(701, { candidates: [] }),
        { code: "collector_runtime_profile_confirmation_mismatch" });
      await assert.rejects(runtime.completeIdentityLookupTask(701, { confirmedProfile: { ...confirmedProfile, canonicalPlatformUid: "wrong" } }),
        { code: "collector_runtime_profile_confirmation_mismatch" });
      assert.equal(completeRequests, 0);
    }
    const reported = await runtime.completeIdentityLookupTask(701, {
      candidates: [{ canonicalPlatformUid: "enterprise-701", name: "水泵店" }],
      ...(finalConfirmation ? { confirmedProfile } : {}),
    });
    assert.equal(reported.status, "report_pending");
    assert.equal(durableBeforePost, true);
    assert.equal(runtime.getStatus().pendingIdentityLookupReports.length, 1);

    await runtime.poll();
    assert.equal(completeRequests, 2);
    assert.equal(runtime.getStatus().pendingIdentityLookupReports.length, 0);
  } finally {
    await runtime.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("服务端确认结果冲突后，终端保留证据但停止无限重报", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-report-conflict-"));
  const registry = await createReadyTerminalSessionRegistry(root, [
    { collectionSessionId: 31, containerId: "session-31", label: "会话 31" },
  ]);
  let claimed = false;
  let completeRequests = 0;
  const runtime = createCollectorRuntime({
    agentRoot: root,
    bridgePort: 0,
    terminalSessionRegistry: registry,
    browserLauncher: { async openContainer() {} },
    fetchImpl: async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : {};
      if (url.includes("/identity-lookups/claim")) return jsonResponse(null);
      if (url.includes("/runs/claim")) {
        if (claimed || Number(body.collectionSessionId) !== 31) return jsonResponse(null);
        claimed = true;
        return jsonResponse({
          id: 551,
          collectionSessionId: 31,
          claimToken: "run-551",
          pageRoute: "buyin",
          targetSnapshot: { douyinAccountId: "55100000001", targetKind: "creator" },
        });
      }
      if (url.includes("/runs/551/complete")) {
        completeRequests += 1;
        return jsonErrorResponse("采集结果与服务端最终状态冲突，请人工核对", "TERMINAL_REPORT_CONFLICT");
      }
      return jsonResponse({});
    },
  });
  try {
    await runtime.start();
    const reported = await runtime.completeCollectionTask(551, {
      resultSnapshot: validBuyinResultSnapshot("55100000001", "creator-551"),
      evidenceSnapshot: { source: "test" },
    });
    assert.equal(reported.status, "report_pending");
    assert.equal(runtime.getStatus().pendingCollectionReports.length, 1);

    await runtime.poll();
    let status = runtime.getStatus();
    assert.equal(status.pendingCollectionReports.length, 0);
    assert.equal(status.collectionReportConflicts.length, 1);
    assert.equal(status.collectionReportConflicts[0].lastErrorCode, "TERMINAL_REPORT_CONFLICT");
    assert.equal(status.lastError.code, "collection_report_conflict");

    await runtime.poll();
    status = runtime.getStatus();
    assert.equal(status.collectionReportConflicts.length, 1);
    assert.equal(completeRequests, 2, "冲突记录只能发送初次回传和一次确认，不得继续重试");
  } finally {
    await runtime.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("服务端拒绝旧成功回执的结果契约时，终端改报失败而不永久冻结", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-contract-rejection-"));
  const registry = await createReadyTerminalSessionRegistry(root, [
    { collectionSessionId: 32, containerId: "session-32", label: "会话 32" },
  ]);
  let claimed = false;
  let completeRequests = 0;
  let failureRequest = null;
  const runtime = createCollectorRuntime({
    agentRoot: root,
    bridgePort: 0,
    terminalSessionRegistry: registry,
    browserLauncher: { async openContainer() {} },
    fetchImpl: async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : {};
      if (url.includes("/identity-lookups/claim")) return jsonResponse(null);
      if (url.includes("/runs/claim")) {
        if (claimed || Number(body.collectionSessionId) !== 32) return jsonResponse(null);
        claimed = true;
        return jsonResponse({
          id: 552,
          collectionSessionId: 32,
          claimToken: "run-552",
          pageRoute: "buyin",
          targetSnapshot: { douyinAccountId: "55200000001", targetKind: "creator" },
        });
      }
      if (url.includes("/runs/552/complete")) {
        completeRequests += 1;
        return jsonErrorResponse("采集结果不符合 v1 契约：history.completeness 必须为 complete", "PARSE_CONTRACT_VIOLATION");
      }
      if (url.includes("/runs/552/fail")) {
        failureRequest = body;
        return jsonResponse({});
      }
      return jsonResponse({});
    },
  });
  try {
    await runtime.start();
    const reported = await runtime.completeCollectionTask(552, {
      resultSnapshot: validBuyinResultSnapshot("55200000001", "creator-552"),
      evidenceSnapshot: { source: "test" },
    });
    assert.equal(reported.status, "report_pending");

    await runtime.poll();
    let status = runtime.getStatus();
    assert.equal(status.collectionReportConflicts.length, 0);
    assert.equal(status.pendingCollectionReports.length, 1);
    assert.equal(status.pendingCollectionReports[0].status, "failed");

    await runtime.poll();
    status = runtime.getStatus();
    assert.equal(status.pendingCollectionReports.length, 0);
    assert.equal(status.collectionReportConflicts.length, 0);
    assert.equal(completeRequests, 2);
    assert.equal(failureRequest.status, "failed");
    assert.equal(failureRequest.errorCode, "PARSE_CONTRACT_VIOLATION");
  } finally {
    await runtime.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("历史契约冲突回执在服务端已有新终态时会清理，不永久显示人工核对", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-frozen-contract-rejection-"));
  const registry = await createReadyTerminalSessionRegistry(root, [
    { collectionSessionId: 33, containerId: "session-33", label: "会话 33" },
  ]);
  let claimed = false;
  const initialRuntime = createCollectorRuntime({
    agentRoot: root,
    bridgePort: 0,
    terminalSessionRegistry: registry,
    browserLauncher: { async openContainer() {} },
    fetchImpl: async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : {};
      if (url.includes("/identity-lookups/claim")) return jsonResponse(null);
      if (url.includes("/runs/claim")) {
        if (claimed || Number(body.collectionSessionId) !== 33) return jsonResponse(null);
        claimed = true;
        return jsonResponse({
          id: 553,
          collectionSessionId: 33,
          claimToken: "run-553",
          pageRoute: "buyin",
          targetSnapshot: { douyinAccountId: "55300000001", targetKind: "creator" },
        });
      }
      if (url.includes("/runs/553/complete")) {
        return jsonErrorResponse("采集结果不符合 v1 契约：history.completeness 必须为 complete", "PARSE_CONTRACT_VIOLATION");
      }
      return jsonResponse({});
    },
  });
  const pendingPath = path.join(root, "collector-runtime-pending-reports.v2.json");
  try {
    await initialRuntime.start();
    await initialRuntime.completeCollectionTask(553, {
      resultSnapshot: validBuyinResultSnapshot("55300000001", "creator-553"),
      evidenceSnapshot: { source: "test" },
    });
    await initialRuntime.stop();

    const persisted = JSON.parse(await fs.readFile(pendingPath, "utf8"));
    persisted.reports[0].deliveryState = "conflict";
    persisted.reports[0].lastErrorCode = "PARSE_CONTRACT_VIOLATION";
    persisted.reports[0].lastError = "采集结果不符合 v1 契约：history.completeness 必须为 complete";
    await fs.writeFile(pendingPath, JSON.stringify(persisted), "utf8");

    let failureRequests = 0;
    const recoveryRuntime = createCollectorRuntime({
      agentRoot: root,
      bridgePort: 0,
      terminalSessionRegistry: registry,
      browserLauncher: { async openContainer() {} },
      fetchImpl: async (url) => {
        if (url.includes("/identity-lookups/claim")) return jsonResponse(null);
        if (url.includes("/runs/553/fail")) {
          failureRequests += 1;
          return jsonErrorResponse("采集结果与服务端最终状态冲突，请人工核对", "TERMINAL_REPORT_CONFLICT");
        }
        return jsonResponse(null);
      },
    });
    try {
      await recoveryRuntime.start();
      await recoveryRuntime.poll();
      const status = recoveryRuntime.getStatus();
      assert.equal(failureRequests, 1);
      assert.equal(status.pendingCollectionReports.length, 0);
      assert.equal(status.collectionReportConflicts.length, 0);
    } finally {
      await recoveryRuntime.stop();
    }
  } finally {
    await initialRuntime.stop().catch(() => {});
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("终端显式确认类目：首次初始化平台目录，后续只读取罗盘店铺叶子类目", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-category-validation-"));
  const opened = [];
  const requests = [];
  let catalogAvailable = false;
  let clock = Date.parse("2026-08-07T00:00:00.000Z");
  const runtime = createCollectorRuntime({
    agentRoot: root,
    now: () => new Date(clock),
    createContainerId: () => "isolated-category-validation",
    browserLauncher: {
      async createContainer() {},
      async openContainer(input) { opened.push(input); },
    },
    fetchImpl: async (url, options = {}) => {
      requests.push({ url, body: options.body ? JSON.parse(options.body) : null });
      if (url.includes("/terminal/sessions/project")) return jsonResponse({ id: 41 });
      if (url.includes("/terminal-containers/project")) return jsonResponse({ id: "isolated-category-validation" });
      if (url.includes("/platform-category-catalog")) {
        assert.equal(options.method, "POST");
        const proof = JSON.parse(options.body);
        assert.ok(proof.installationId);
        assert.ok(proof.deviceCredential);
        assert.ok(!url.includes(proof.deviceCredential));
        return jsonResponse({ available: catalogAvailable });
      }
      if (url.includes("/runs/claim")) return jsonResponse(null);
      return jsonResponse({});
    },
  });
  try {
    const created = await runtime.createTerminalSession({ label: "类目验证抖店" });
    await runtime.flushTerminalSessionOutbox();
    await runtime.startTerminalSessionLogin(created.containerId);
    const loginTask = await runtime.takeNextCollectionSessionValidation({
      containerId: created.containerId,
      pageRoute: "buyin",
      protocolVersion: 3,
    });
    await runtime.finishCollectionSessionValidation({
      attemptId: loginTask.attemptId,
      revision: loginTask.revision,
      evidence: "ready_page",
    });

    await runtime.startTerminalSessionCategoryConfirmation(created.containerId);
    const catalogTask = await runtime.takeNextCollectionSessionValidation({
      containerId: created.containerId,
      pageRoute: "buyin",
      protocolVersion: 3,
    });
    assert.equal(catalogTask.validationStep, "catalog");
    assert.match(opened.at(-1).url, /buyin\.jinritemai\.com/);

    await runtime.finishCollectionSessionValidation({
      attemptId: catalogTask.attemptId,
      revision: catalogTask.revision,
      evidence: "ready_page",
      categoryEvidence: {
        kind: "catalog",
        catalogSnapshot: {
          source: "buyin_daren_square",
          nodes: [
            { id: "7", parentId: null, name: "智能家居", depth: 1 },
            { id: "1000001142", parentId: "7", name: "五金/工具", depth: 2 },
            { id: "1000001145", parentId: "1000001142", name: "机电五金", depth: 3 },
            { id: "1000001345", parentId: "1000001145", name: "泵", depth: 4 },
          ],
        },
      },
    });

    assert.equal(await runtime.takeNextCollectionSessionValidation({
      containerId: created.containerId,
      pageRoute: "buyin",
      protocolVersion: 3,
    }), null);
    const capabilityTask = await runtime.takeNextCollectionSessionValidation({
      containerId: created.containerId,
      pageRoute: "compass",
      protocolVersion: 3,
    });
    assert.equal(capabilityTask.validationStep, "capability");
    assert.match(opened.at(-1).url, /compass\.jinritemai\.com\/shop\/chance\/rank-talent/);

    // 真实故障路径：罗盘 SPA 尚未挂载类目 DOM 时，目录已经完成单独同步，
    // 会话只应保持待确认，而不能把已获取的完整目录一并丢弃。
    await runtime.finishCollectionSessionValidation({
      attemptId: capabilityTask.attemptId,
      revision: capabilityTask.revision,
      state: "failed",
      evidence: "unknown",
      errorCode: "CATEGORY_CAPABILITY_UNAVAILABLE",
      errorMessage: "电商罗盘未读取到店铺类目范围",
    });

    const confirmations = requests.filter((item) => item.url.includes("/collection/sessions/41/validation"));
    assert.equal(confirmations.length, 1);
    assert.equal(confirmations[0].body.loginEvidence.state, "ready");
    assert.equal(confirmations[0].body.catalogSnapshot.nodes.length, 4);
    assert.equal(confirmations[0].body.capabilitySnapshot, undefined);
    assert.ok(confirmations[0].body.terminalRevision > catalogTask.revision, "validation must use the terminal session revision, not the attempt revision");
    assert.equal(runtime.getStatus().terminalSessions[0].categoryConfirmation.state, "unconfirmed");

    // 已有全局目录时，不再重新打开精选联盟或重复上传目录快照。
    catalogAvailable = true;
    await runtime.startTerminalSessionCategoryConfirmation(created.containerId);
    const secondTask = await runtime.takeNextCollectionSessionValidation({
      containerId: created.containerId,
      pageRoute: "compass",
      protocolVersion: 3,
    });
    assert.equal(secondTask.validationStep, "capability");
    await runtime.finishCollectionSessionValidation({
      attemptId: secondTask.attemptId,
      revision: secondTask.revision,
      evidence: "ready_page",
      categoryEvidence: {
        kind: "capability",
        capabilitySnapshot: {
          source: "compass_rank_talent",
          state: "category_confirmed",
          supportedLeafIds: ["1000001345"],
          checkedAt: new Date(clock).toISOString(),
        },
      },
    });
    const secondRoundConfirmations = requests.filter((item) => item.url.includes("/collection/sessions/41/validation"));
    assert.equal(secondRoundConfirmations.length, 2);
    assert.equal(secondRoundConfirmations[1].body.catalogSnapshot, undefined);
    assert.deepEqual(secondRoundConfirmations[1].body.capabilitySnapshot.supportedLeafIds, ["1000001345"]);
    assert.ok(secondRoundConfirmations[1].body.terminalRevision > secondTask.revision, "capability confirmation must use the terminal session revision");
    assert.equal(
      requests.some((item) => item.url.includes("/api/browser-sessions/heartbeat")),
      false,
      "终端会话不能复用插件安装实例心跳"
    );
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("旧协议的终端退役 tombstone 会按当前协议重放", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-retire-protocol-"));
  const registry = createTerminalSessionRegistry({ registryPath: path.join(root, "terminal-session-registry.v1.json") });
  const requests = [];
  try {
    await registry.load();
    await registry.upsertSession({
      containerId: "legacy-container", label: "旧抖店会话", installationId: "device-1", deviceCredential: "credential-1",
      remoteSessionId: 4, state: "ready",
    });
    await registry.retireSession("legacy-container", {
      installationId: "device-1",
      deviceCredential: "credential-1",
      protocolVersion: 2,
    });
    const runtime = createCollectorRuntime({
      agentRoot: root,
      terminalSessionRegistry: registry,
      browserLauncher: { async openContainer() {} },
      fetchImpl: async (url, options = {}) => {
        requests.push({ url, body: options.body ? JSON.parse(options.body) : null });
        return jsonResponse({ outcome: "retired" });
      },
    });

    await runtime.flushTerminalSessionOutbox();

    assert.equal(requests.length, 1);
    assert.match(requests[0].url, /\/sessions\/4\/retire$/);
    assert.equal(requests[0].body.protocolVersion, 3);
    assert.equal(registry.listOutbox().length, 0);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("旧容器回收重试不会阻塞新抖店会话投影", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-outbox-isolation-"));
  const registry = createTerminalSessionRegistry({ registryPath: path.join(root, "terminal-session-registry.v1.json") });
  const requests = [];
  try {
    await registry.load();
    await registry.upsertSession({
      containerId: "old-container", label: "旧会话", installationId: "device-1", deviceCredential: "credential-1",
      remoteSessionId: 4, state: "ready",
    });
    const retired = await registry.retireSession("old-container", { remoteSessionId: 4 });
    await registry.markOutboxFailed(retired.outboxItem.id, {
      retryNotBefore: "2099-01-01T00:00:00.000Z",
      errorMessage: "旧容器已删除",
    });
    await registry.upsertSession({
      containerId: "new-container", label: "新会话", installationId: "device-1", deviceCredential: "credential-1",
      remoteSessionId: null, state: "created",
    }, { outbox: { operation: "projection", payload: { deviceId: "device-1" } } });
    await registry.setSessionState("new-container", "ready", {
      verifiedAt: "2026-08-05T09:10:00.000Z",
      outbox: { operation: "upsert", payload: { deviceId: "device-1", deviceCredential: "credential-1", label: "新会话", state: "ready" } },
    });
    const runtime = createCollectorRuntime({
      agentRoot: root,
      terminalSessionRegistry: registry,
      browserLauncher: { async openContainer() {} },
      fetchImpl: async (url, options = {}) => {
        requests.push({ url, body: options.body ? JSON.parse(options.body) : null });
        return jsonResponse(url.includes("/terminal/sessions/project") ? { id: 19 } : {});
      },
    });

    await runtime.flushTerminalSessionOutbox();

    assert.deepEqual(requests.map((item) => item.url.replace("http://159.75.92.235:27890", "")), [
      "/api/browser-sessions/terminal-containers/project",
      "/api/competitors/collection/terminal/sessions/project",
    ]);
    assert.equal(registry.getSessionByRemoteId(19).containerId, "new-container");
    assert.deepEqual(registry.listOutbox().map((item) => item.operation), ["retire"]);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("旧终端遗留的本机 ready 会话会在启动后自动补登记到服务端", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-ready-session-migration-"));
  const registry = createTerminalSessionRegistry({ registryPath: path.join(root, "terminal-session-registry.v1.json") });
  const requests = [];
  try {
    await registry.load();
    await registry.upsertSession({
      containerId: "69ec06ce-2720-4aab-b3af-a2e299e6ab6b",
      label: "抖店会话 2",
      installationId: "device-1",
      deviceCredential: "credential-1",
      remoteSessionId: null,
      state: "ready",
    });
    const runtime = createCollectorRuntime({
      agentRoot: root,
      terminalSessionRegistry: registry,
      bridgePort: 0,
      browserLauncher: {
        async openContainer() {},
        async listContainers() {
          return [{ id: "69ec06ce-2720-4aab-b3af-a2e299e6ab6b", mode: "isolated" }];
        },
      },
      fetchImpl: async (url, options = {}) => {
        requests.push({ url, body: options.body ? JSON.parse(options.body) : null });
        return jsonResponse(url.includes("/terminal/sessions/project") ? { id: 29 } : {});
      },
    });
    await runtime.start();
    await runtime.flushTerminalSessionOutbox();

    const projection = requests.find((item) => item.url.includes("/terminal/sessions/project"));
    assert.equal(projection.body.containerId, "69ec06ce-2720-4aab-b3af-a2e299e6ab6b");
    assert.equal(projection.body.state, "ready");
    assert.equal(registry.getSessionByRemoteId(29).label, "抖店会话 2");
    await runtime.stop();
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("领取请求悬挂时独立心跳计时器仍能获得确认，stop 清理两个计时器", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-independent-heartbeat-"));
  const registry = await createReadyTerminalSessionRegistry(root, [{ collectionSessionId: 41, containerId: "session-41", label: "抖店" }]);
  const ticks = [];
  const cleared = [];
  let time = new Date("2026-09-07T06:00:00.000Z");
  let block = false;
  let release;
  let heartbeats = 0;
  const runtime = createCollectorRuntime({ agentRoot: root, terminalSessionRegistry: registry, bridgePort: 0,
    now: () => time, browserLauncher: { async openContainer() {} },
    setIntervalFn: (callback) => { ticks.push(callback); return ticks.length; },
    clearIntervalFn: (id) => cleared.push(id),
    fetchImpl: async (url) => {
      if (url.includes("/terminal/sessions/heartbeat")) {
        heartbeats += 1;
        return jsonResponse({ accepted: true, collectionSessionId: 41, containerId: "session-41", receivedAt: time.toISOString() });
      }
      if (block && url.includes("/identity-lookups/claim")) await new Promise((resolve) => { release = resolve; });
      return jsonResponse(null);
    },
  });
  let pending;
  try {
    await runtime.start();
    assert.equal(ticks.length, 2);
    block = true;
    pending = runtime.poll();
    await new Promise(setImmediate);
    assert.equal(typeof release, "function");
    time = new Date("2026-09-07T06:00:30.000Z");
    ticks[0]();
    await new Promise(setImmediate);
    assert.equal(heartbeats, 2);
    assert.equal(runtime.getStatus().terminalSessions[0].connection.receivedAt, time.toISOString());
  } finally {
    block = false;
    release?.();
    await pending;
    await runtime.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
  assert.deepEqual(cleared.sort(), [1, 2]);
});

test("已登记会话每三十秒发送独立心跳，收到正确 ACK 才确认连接", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-terminal-heartbeat-"));
  const registry = await createReadyTerminalSessionRegistry(root, [
    { collectionSessionId: 41, containerId: "session-41", label: "水泵抖店" },
  ]);
  const requests = [];
  let currentTime = new Date("2026-09-03T12:00:00.000Z");
  const runtime = createCollectorRuntime({
    agentRoot: root,
    terminalSessionRegistry: registry,
    bridgePort: 0,
    now: () => currentTime,
    browserLauncher: { async openContainer() {} },
    fetchImpl: async (url, options = {}) => {
      requests.push({ url, body: options.body ? JSON.parse(options.body) : null });
      if (url.includes("/terminal/sessions/heartbeat")) return jsonResponse({ accepted: true, collectionSessionId: 41, containerId: "session-41", receivedAt: currentTime.toISOString() });
      return jsonResponse(null);
    },
  });
  try {
    await runtime.poll();
    const heartbeatRequests = () => requests.filter((item) => item.url.includes("/terminal/sessions/heartbeat"));
    assert.equal(heartbeatRequests().length, 1);
    assert.deepEqual(heartbeatRequests()[0].body, {
      deviceId: "device-1",
      deviceCredential: "credential-1",
      containerId: "session-41",
      collectionSessionId: 41,
      protocolVersion: 3,
    });

    assert.equal(runtime.getStatus().terminalSessions[0].connection.connected, true);
    currentTime = new Date("2026-09-03T12:00:29.000Z");
    await runtime.poll();
    assert.equal(heartbeatRequests().length, 1);

    currentTime = new Date("2026-09-03T12:00:30.000Z");
    await runtime.poll();
    assert.equal(heartbeatRequests().length, 2);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
