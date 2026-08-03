const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const {
  acquireCollectorProfileLock,
  createCollectorRuntime,
} = require("../desktop/collector/collector-runtime");

function jsonResponse(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return { data };
    },
  };
}

function sourceInput() {
  return {
    installationId: "install-1",
    deviceCredential: "local-device-secret",
    connection: {
      connectionId: 17,
      sourceType: "compass",
      roomName: "同行查询来源",
      accountName: "抖店账号 A",
      containerId: "competitor-container-a",
    },
  };
}

test("采集终端登记本机来源、领取任务、打开固定会话并回传结果", async () => {
  const requests = [];
  const opened = [];
  const current = new Date("2026-07-19T00:01:00.000Z");
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-source-"));
  const runtime = createCollectorRuntime({
    // v1 来源链路默认关闭，本用例验证其在回滚开关下仍可用
    v1ExecutionEnabled: true,
    agentRoot: root,
    sourcePath: path.join(root, "collector-runtime-sources.json"),
    profileLockPath: path.join(root, "collector-runtime.lock"),
    now: () => current,
    browserLauncher: {
      async openContainer(input) {
        opened.push(input);
      },
    },
    fetchImpl: async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : {};
      requests.push({ url, body });
      if (url.endsWith("/runs/claim")) {
        return jsonResponse({
          id: 91,
          status: "claimed",
          triggerType: "scheduled",
          targetSnapshot: {
            douyinAccountId: "douyin-1",
            targetKind: "enterprise",
            primaryCategory: "智能家居",
          },
          sourceSnapshot: {
            sourceType: "compass",
            containerId: "competitor-container-a",
            browserConnection: {
              roomName: "同行查询来源",
              accountName: "抖店账号 A",
            },
          },
        });
      }
      if (url.endsWith("/runs/91/complete")) {
        return jsonResponse({ id: 91, status: "succeeded" });
      }
      throw new Error(`unexpected request: ${url}`);
    },
  });

  await runtime.registerSource(sourceInput());
  await runtime.poll();

  assert.deepEqual(opened, [{
    containerId: "competitor-container-a",
    url: "https://compass.jinritemai.com/shop/chance/rank-talent",
  }]);
  assert.equal(runtime.getStatus().sources[0].deviceCredential, undefined);
  assert.equal(runtime.getStatus().activeTasks[0].state, "ready");

  const task = await runtime.takeNextTask(sourceInput().connection);
  assert.equal(task.id, 91);
  assert.equal(task.target.primaryCategory, "智能家居");

  await runtime.completeTask(91, {
    resultSnapshot: { records: [{ liveKey: "live-1" }] },
    capturedAt: "2026-07-19T00:02:00.000Z",
  });

  assert.equal(runtime.getStatus().activeTasks.length, 0);
  assert.equal(runtime.getStatus().recentTasks[0].id, 91);
  assert.deepEqual(requests[0].body, sourceInput());
  assert.equal(requests[1].body.deviceCredential, "local-device-secret");
  assert.deepEqual(requests[1].body.resultSnapshot, { records: [{ liveKey: "live-1" }] });
  await fs.rm(root, { recursive: true, force: true });
});

test("v1 来源执行链路默认关闭：注册拒绝、领取为空", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-v1-gate-"));
  const runtime = createCollectorRuntime({
    agentRoot: root,
    sourcePath: path.join(root, "collector-runtime-sources.json"),
    profileLockPath: path.join(root, "collector-runtime.lock"),
    now: () => new Date("2026-07-19T00:01:00.000Z"),
    browserLauncher: { async openContainer() {} },
    fetchImpl: async () => jsonResponse({}),
  });

  await assert.rejects(
    runtime.registerSource(sourceInput()),
    (error) => error.code === "collector_runtime_v1_disabled"
  );
  assert.equal(await runtime.takeNextTask(sourceInput()), null);
  await fs.rm(root, { recursive: true, force: true });
});

test("Profile lock 拒绝第二个运行时接管，释放后可以恢复", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-lock-"));
  const lockPath = path.join(root, "collector-runtime.lock");
  const release = await acquireCollectorProfileLock({
    lockPath,
    processId: 111,
    isProcessRunning: (processId) => processId === 111,
  });

  await assert.rejects(
    acquireCollectorProfileLock({
      lockPath,
      processId: 222,
      isProcessRunning: (processId) => processId === 111,
    }),
    (error) => error.code === "collector_profile_locked"
  );

  await release();
  const secondRelease = await acquireCollectorProfileLock({
    lockPath,
    processId: 222,
    isProcessRunning: () => false,
  });
  await secondRelease();
  await fs.rm(root, { recursive: true, force: true });
});

test("v2 抖店会话和 v1 页面来源隔离，任务按 token 回传", async () => {
  const requests = [];
  const opened = [];
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-session-"));
  const runtime = createCollectorRuntime({
    agentRoot: root,
    collectionSessionPath: path.join(root, "collector-runtime-sessions.v2.json"),
    now: () => new Date("2026-07-19T00:01:00.000Z"),
    browserLauncher: { async openContainer(input) { opened.push(input); } },
    fetchImpl: async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : {};
      requests.push({ url, body });
      if (url.endsWith("/api/competitors/collection/sessions")) return jsonResponse({ id: 44 });
      if (url.endsWith("/runs/claim")) return jsonResponse({
        id: 91, status: "claimed", collectionSessionId: 44, claimToken: "claim-91", pageRoute: "compass",
        targetSnapshot: { douyinAccountId: "enterprise-1", targetKind: "enterprise", primaryCategory: "智能家居" },
      });
      if (url.endsWith("/runs/91/complete")) return jsonResponse({ id: 91, status: "succeeded" });
      throw new Error(`unexpected request: ${url}`);
    },
  });
  const session = await runtime.registerCollectionSession({
    accessAccountId: 7, label: "运营电脑 A", containerId: "isolated-a", installationId: "install-a", deviceCredential: "device-secret", protocolVersion: 2,
    verification: { verifiedAt: "2026-07-19T00:00:00.000Z", identityFingerprint: "account-a" },
  });
  assert.equal(session.collectionSessionId, 44);
  await runtime.poll();
  assert.deepEqual(opened, [{ containerId: "isolated-a", url: "https://compass.jinritemai.com/shop/chance/rank-talent" }]);
  assert.equal(runtime.getStatus().collectionSessions[0].deviceCredential, undefined);
  assert.equal(await runtime.takeNextCollectionTask({ collectionSessionId: 44, containerId: "isolated-a", pageRoute: "buyin" }), null);
  const task = await runtime.takeNextCollectionTask({ collectionSessionId: 44, containerId: "isolated-a", pageRoute: "compass" });
  assert.equal(task.id, 91);
  assert.ok(task.attemptId);
  assert.equal(task.revision, 1);
  await runtime.completeCollectionTask(91, { resultSnapshot: { snapshotState: "records", records: [{}] }, evidenceSnapshot: { pageRoute: "compass" } });
  assert.equal(requests.at(-1).body.claimToken, "claim-91");
  assert.equal(requests.at(-1).body.deviceCredential, "device-secret");
  assert.equal(runtime.getStatus().pendingCollectionAttempts[0].state, "finalized");
  await fs.rm(root, { recursive: true, force: true });
});

test("新抖店同行会话只保存容器与登录验证，不再要求访问账号或页面身份指纹", async () => {
  const requests = [];
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-session-owner-"));
  const runtime = createCollectorRuntime({
    agentRoot: root,
    fetchImpl: async (url, options = {}) => {
      requests.push({ url, body: options.body ? JSON.parse(options.body) : {} });
      if (url.endsWith("/api/competitors/collection/sessions")) return jsonResponse({ id: 45 });
      throw new Error(`unexpected request: ${url}`);
    },
  });
  try {
    const session = await runtime.registerCollectionSession({
      label: "抖店采集会话",
      containerId: "isolated-doudian",
      installationId: "install-a",
      deviceCredential: "device-secret",
      protocolVersion: 2,
      verification: { verifiedAt: "2026-08-03T00:00:00.000Z" },
    });
    assert.equal(session.collectionSessionId, 45);
    assert.equal(session.accessAccountId, undefined);
    assert.equal(requests[0].body.accessAccountId, undefined);
    assert.equal(requests[0].body.verification.identityFingerprint, null);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("终端启动时一次迁移旧 v2 会话到注册表，后续运行不再写回旧文件", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-registry-migration-"));
  const legacyPath = path.join(root, "collector-runtime-sessions.v2.json");
  const legacy = {
    version: 2,
    sessions: [{
      collectionSessionId: 46,
      label: "旧抖店会话",
      containerId: "isolated-legacy",
      installationId: "install-legacy",
      deviceCredential: "device-secret",
      protocolVersion: 2,
      verification: { verifiedAt: "2026-07-19T00:00:00.000Z" },
      validation: { state: "ready" },
      registeredAt: "2026-07-19T00:00:00.000Z",
    }],
  };
  await fs.writeFile(legacyPath, JSON.stringify(legacy), "utf8");
  const runtime = createCollectorRuntime({
    agentRoot: root,
    collectionSessionPath: legacyPath,
    bridgePort: 0,
    now: () => new Date("2026-07-20T00:00:00.000Z"),
    browserLauncher: { async openContainer() {} },
    fetchImpl: async (url) => {
      if (url.endsWith("/api/competitors/collection/sessions")) return jsonResponse({ id: 47 });
      if (url.endsWith("/api/browser-sessions/heartbeat")) return jsonResponse({});
      if (url.endsWith("/runs/claim")) return jsonResponse(null);
      throw new Error(`unexpected request: ${url}`);
    },
  });
  try {
    await runtime.start();
    await runtime.poll();
    assert.equal(runtime.getStatus().collectionSessions[0].collectionSessionId, 46);
    assert.equal(await fs.readFile(`${legacyPath}.v2.backup`, "utf8"), JSON.stringify(legacy));
    const registry = JSON.parse(await fs.readFile(path.join(root, "terminal-session-registry.v1.json"), "utf8"));
    assert.equal(registry.sessions[0].remoteSessionId, 46);

    await runtime.registerCollectionSession({
      label: "新抖店会话",
      containerId: "isolated-new",
      installationId: "install-new",
      deviceCredential: "device-secret",
      protocolVersion: 2,
      verification: { verifiedAt: "2026-07-20T00:00:00.000Z" },
    });
    assert.equal(await fs.readFile(legacyPath, "utf8"), JSON.stringify(legacy));
  } finally {
    await runtime.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("采集终端把已持久化的容器退役请求转发到工作台，且不泄露本机凭据到状态", async () => {
  const requests = [];
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-retire-"));
  const runtime = createCollectorRuntime({
    agentRoot: root,
    fetchImpl: async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : {};
      requests.push({ url, body });
      if (url.endsWith("/sessions/44/retire")) return jsonResponse({ outcome: "retired" });
      throw new Error(`unexpected request: ${url}`);
    },
  });
  try {
    const retired = await runtime.retireCollectionSession(44, {
      expectedContainerId: "isolated-old",
      installationId: "install-a",
      deviceCredential: "device-secret",
      protocolVersion: 2,
    });
    assert.equal(retired.outcome, "retired");
    assert.equal(requests[0].body.expectedContainerId, "isolated-old");
    assert.equal(requests[0].body.deviceCredential, "device-secret");
    assert.equal(JSON.stringify(runtime.getStatus()).includes("device-secret"), false);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("采集终端以 Native Host 的实际容器清单退役遗留同行会话", async () => {
  const requests = [];
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-reconcile-"));
  const runtime = createCollectorRuntime({
    agentRoot: root,
    fetchImpl: async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : {};
      requests.push({ url, body });
      if (url.endsWith("/api/competitors/collection/sessions")) return jsonResponse({ id: 44 });
      if (url.endsWith("/sessions/44/retire")) return jsonResponse({ outcome: "retired" });
      throw new Error(`unexpected request: ${url}`);
    },
  });
  try {
    await runtime.registerCollectionSession({
      accessAccountId: 7,
      label: "遗留水泵会话",
      containerId: "container-missing",
      installationId: "install-a",
      deviceCredential: "device-secret",
      protocolVersion: 2,
      verification: { verifiedAt: "2026-07-24T00:00:00.000Z", identityFingerprint: "account-a" },
    });

    const reconciled = await runtime.reconcileCollectionSessions({ containerIds: ["container-live"] });
    assert.deepEqual(reconciled, {
      checkedCount: 1,
      missingCount: 1,
      retiredCount: 1,
      pendingCount: 0,
      failures: [],
    });
    assert.equal(runtime.getStatus().collectionSessions.length, 0);
    assert.equal(requests.at(-1).body.expectedContainerId, "container-missing");
    assert.equal(requests.at(-1).body.deviceCredential, "device-secret");
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("遗留会话退役暂时失败时停止调度并把 tombstone 留给下次重放", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-reconcile-pending-"));
  let workbenchOnline = false;
  let current = new Date("2026-08-03T00:00:00.000Z");
  const retiredRequests = [];
  const fetchImpl = async (url) => {
      if (url.endsWith("/api/competitors/collection/sessions")) return jsonResponse({ id: 44 });
      if (url.endsWith("/sessions/44/retire")) {
        if (!workbenchOnline) throw new Error("workbench offline");
        retiredRequests.push(url);
        return jsonResponse({ outcome: "retired" });
      }
      throw new Error(`unexpected request: ${url}`);
  };
  const runtime = createCollectorRuntime({
    agentRoot: root,
    fetchImpl,
    now: () => current,
  });
  try {
    await runtime.registerCollectionSession({
      accessAccountId: 7,
      label: "遗留水泵会话",
      containerId: "container-missing",
      installationId: "install-a",
      deviceCredential: "device-secret",
      protocolVersion: 2,
      verification: { verifiedAt: "2026-07-24T00:00:00.000Z", identityFingerprint: "account-a" },
    });

    const reconciled = await runtime.reconcileCollectionSessions({ containerIds: [] });
    assert.equal(reconciled.pendingCount, 1);
    assert.equal(runtime.getStatus().collectionSessions.length, 0);
    assert.equal(runtime.getStatus().pendingTerminalSessionOutbox, 1);
    assert.equal(JSON.stringify(runtime.getStatus()).includes("device-secret"), false);

    // 模拟终端进程退出后重新启动：tombstone 仍可在工作台恢复时按原顺序重放。
    workbenchOnline = true;
    current = new Date(current.getTime() + 5 * 60 * 1000);
    const recoveredRuntime = createCollectorRuntime({ agentRoot: root, fetchImpl, now: () => current });
    await recoveredRuntime.poll();
    assert.equal(retiredRequests.length, 1);
    assert.equal(recoveredRuntime.getStatus().pendingTerminalSessionOutbox, 0);
    const persisted = JSON.parse(await fs.readFile(path.join(root, "terminal-session-registry.v1.json"), "utf8"));
    assert.equal(persisted.sessions.length, 0);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("远端会话已不存在时，终端将退役 tombstone 视为完成并移除本地会话", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-retire-missing-"));
  const runtime = createCollectorRuntime({
    agentRoot: root,
    fetchImpl: async (url) => {
      if (url.endsWith("/api/competitors/collection/sessions")) return jsonResponse({ id: 77 });
      if (url.endsWith("/sessions/77/retire")) {
        return {
          ok: false,
          status: 404,
          async json() {
            return { error: "抖店同行采集会话不存在" };
          },
        };
      }
      throw new Error(`unexpected request: ${url}`);
    },
  });
  try {
    await runtime.registerCollectionSession({
      accessAccountId: 7,
      label: "已清理的旧会话",
      containerId: "container-removed-remotely",
      installationId: "install-a",
      deviceCredential: "device-secret",
      protocolVersion: 2,
      verification: { verifiedAt: "2026-08-03T00:00:00.000Z", identityFingerprint: "account-a" },
    });

    const reconciled = await runtime.reconcileCollectionSessions({ containerIds: [] });
    assert.deepEqual(reconciled, {
      checkedCount: 1,
      missingCount: 1,
      retiredCount: 1,
      pendingCount: 0,
      failures: [],
    });
    assert.equal(runtime.getStatus().pendingTerminalSessionOutbox, 0);
    const persisted = JSON.parse(await fs.readFile(path.join(root, "terminal-session-registry.v1.json"), "utf8"));
    assert.equal(persisted.sessions.length, 0);
  } finally {
    await runtime.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("采集终端在本机创建、启动登录并删除未登记的抖店会话", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-terminal-session-"));
  const actions = [];
  const runtime = createCollectorRuntime({
    agentRoot: root,
    createContainerId: () => "3f41e583-2f5a-4e48-a455-e7b90c508833",
    loadWorkstationIdentity: async () => ({
      id: "workstation-office",
      label: "运营电脑",
      credential: "terminal-device-credential",
    }),
    browserLauncher: {
      async createContainer(input) { actions.push(["create", input]); },
      async openContainer(input) { actions.push(["open", input]); },
      async deleteContainer(containerId) { actions.push(["delete", containerId]); return { id: containerId }; },
    },
    fetchImpl: async (url) => {
      throw new Error(`unexpected request: ${url}`);
    },
  });
  try {
    const created = await runtime.createTerminalSession({ label: "水泵抖店" });
    assert.equal(created.state, "created");
    assert.equal(runtime.getStatus().terminalSessions[0].label, "水泵抖店");
    assert.equal(JSON.stringify(runtime.getStatus()).includes("terminal-device-credential"), false);

    const login = await runtime.startTerminalSessionLogin(created.containerId);
    assert.equal(login.state, "login_required");
    await runtime.deleteTerminalSession(created.containerId);
    assert.equal(runtime.getStatus().terminalSessions.length, 0);
    assert.deepEqual(actions.map(([action]) => action), ["create", "open", "delete"]);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("终端按容器投影、会话投影顺序发布，并以服务端 ID 回写本地注册表", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-terminal-projection-"));
  const requests = [];
  const runtime = createCollectorRuntime({
    agentRoot: root,
    createContainerId: () => "3f41e583-2f5a-4e48-a455-e7b90c508833",
    loadWorkstationIdentity: async () => ({ id: "workstation-office", credential: "terminal-device-credential" }),
    browserLauncher: {
      async createContainer() {},
      async openContainer() {},
    },
    fetchImpl: async (url, options = {}) => {
      requests.push({ url, body: options.body ? JSON.parse(options.body) : {} });
      if (url.endsWith("/api/browser-sessions/terminal-containers/project")) return jsonResponse({ container: { id: "3f41e583-2f5a-4e48-a455-e7b90c508833" } });
      if (url.endsWith("/api/competitors/collection/terminal/sessions/project")) return jsonResponse({ id: 71, status: "needs_login" });
      throw new Error(`unexpected request: ${url}`);
    },
  });
  try {
    const created = await runtime.createTerminalSession({ label: "水泵抖店" });
    await runtime.startTerminalSessionLogin(created.containerId);
    await runtime.flushTerminalSessionOutbox();

    assert.deepEqual(requests.map((item) => item.url.split("/api").at(-1)), [
      "/browser-sessions/terminal-containers/project",
      "/competitors/collection/terminal/sessions/project",
    ]);
    assert.equal(requests[0].body.deviceCredential, "terminal-device-credential");
    assert.equal(requests[1].body.revision, 2);
    assert.equal(runtime.getStatus().terminalSessions[0].remoteSessionId, 71);
    assert.equal(runtime.getStatus().pendingTerminalSessionOutbox, 0);
    assert.equal(JSON.stringify(runtime.getStatus()).includes("terminal-device-credential"), false);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("兼容期旧会话写入不会整表覆盖新建终端会话", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-registry-no-replace-"));
  const runtime = createCollectorRuntime({
    agentRoot: root,
    createContainerId: () => "3f41e583-2f5a-4e48-a455-e7b90c508833",
    loadWorkstationIdentity: async () => ({ id: "workstation-office", credential: "terminal-device-credential" }),
    browserLauncher: { async createContainer() {}, async openContainer() {} },
    fetchImpl: async (url) => {
      if (url.endsWith("/api/competitors/collection/sessions")) return jsonResponse({ id: 44 });
      throw new Error(`unexpected request: ${url}`);
    },
  });
  try {
    await runtime.createTerminalSession({ label: "新抖店会话" });
    await runtime.registerCollectionSession({
      label: "旧抖店会话",
      containerId: "legacy-isolated-container",
      installationId: "legacy-installation",
      deviceCredential: "legacy-device-credential",
      protocolVersion: 2,
      verification: { verifiedAt: "2026-08-03T00:00:00.000Z" },
    });
    assert.deepEqual(
      runtime.getStatus().terminalSessions.map((session) => session.label).sort(),
      ["新抖店会话", "旧抖店会话"]
    );
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("插件只回传容器的登录结论，终端更新本地状态并发布远端投影", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-terminal-verification-"));
  const requests = [];
  const runtime = createCollectorRuntime({
    agentRoot: root,
    createContainerId: () => "3f41e583-2f5a-4e48-a455-e7b90c508833",
    loadWorkstationIdentity: async () => ({ id: "workstation-office", credential: "terminal-device-credential" }),
    browserLauncher: { async createContainer() {}, async openContainer() {} },
    fetchImpl: async (url, options = {}) => {
      requests.push({ url, body: options.body ? JSON.parse(options.body) : {} });
      if (url.endsWith("/api/browser-sessions/terminal-containers/project")) return jsonResponse({});
      if (url.endsWith("/api/competitors/collection/terminal/sessions/project")) return jsonResponse({ id: 71, status: "ready" });
      throw new Error(`unexpected request: ${url}`);
    },
  });
  try {
    const created = await runtime.createTerminalSession({ label: "水泵抖店" });
    await runtime.startTerminalSessionLogin(created.containerId);
    await runtime.flushTerminalSessionOutbox();
    const reported = await runtime.reportTerminalSessionVerification(created.containerId, { state: "ready" });
    assert.equal(reported.collectionSessionId, 71);
    assert.equal(reported.validation.state, "ready");
    await runtime.flushTerminalSessionOutbox();
    assert.equal(runtime.getStatus().terminalSessions[0].state, "ready");
    assert.equal(runtime.getStatus().collectionSessions[0].collectionSessionId, 71);
    assert.equal(requests.at(-1).body.state, "ready");
    assert.equal(requests.at(-1).body.deviceCredential, "terminal-device-credential");
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("抖店会话满七天后由终端最小化打开轻量验证页，插件只回传登录结论", async () => {
  const requests = [];
  const opened = [];
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-validation-"));
  const current = new Date("2026-07-26T00:00:00.000Z");
  const runtime = createCollectorRuntime({
    agentRoot: root,
    collectionSessionPath: path.join(root, "sessions.v2.json"),
    now: () => current,
    browserLauncher: { async openContainer(input) { opened.push(input); } },
    fetchImpl: async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : {};
      requests.push({ url, body });
      if (url.endsWith("/api/competitors/collection/sessions")) return jsonResponse({ id: 44 });
      if (url.endsWith("/api/browser-sessions/heartbeat")) return jsonResponse({});
      if (url.endsWith("/sessions/44/validation")) return jsonResponse({ id: 44, status: body.state });
      if (url.endsWith("/runs/claim")) return jsonResponse(null);
      throw new Error(`unexpected request: ${url}`);
    },
  });
  await runtime.registerCollectionSession(collectionSessionRegistration());
  await runtime.poll();
  assert.deepEqual(opened, [{
    containerId: "isolated-a",
    url: "https://buyin.jinritemai.com/dashboard/servicehall/daren-square",
    background: true,
  }]);

  const validation = await runtime.takeNextCollectionSessionValidation({
    collectionSessionId: 44,
    containerId: "isolated-a",
  });
  assert.equal(validation.state, "validating");
  assert.equal(validation.closeAfterSuccess, true);
  assert.ok(validation.attemptId);
  assert.equal(validation.revision, 1);
  await runtime.finishCollectionSessionValidation({ state: "ready" });

  const report = requests.find(({ url }) => url.endsWith("/sessions/44/validation"));
  assert.equal(report.body.state, "ready");
  assert.equal(report.body.deviceCredential, "device-secret");
  assert.equal(runtime.getStatus().collectionSessions[0].validation.state, "ready");
  assert.equal(runtime.getStatus().collectionSessions[0].deviceCredential, undefined);
  assert.equal(runtime.getStatus().pendingCollectionAttempts[0].state, "finalized");
  await fs.rm(root, { recursive: true, force: true });
});

test("抖店会话未满七天不会因自动验证唤起浏览器", async () => {
  const opened = [];
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-validation-interval-"));
  const runtime = createCollectorRuntime({
    agentRoot: root,
    collectionSessionPath: path.join(root, "sessions.v2.json"),
    now: () => new Date("2026-07-25T00:00:00.000Z"),
    browserLauncher: { async openContainer(input) { opened.push(input); } },
    fetchImpl: async (url) => {
      if (url.endsWith("/api/competitors/collection/sessions")) return jsonResponse({ id: 44 });
      if (url.endsWith("/api/browser-sessions/heartbeat")) return jsonResponse({});
      if (url.endsWith("/runs/claim")) return jsonResponse(null);
      throw new Error(`unexpected request: ${url}`);
    },
  });
  try {
    await runtime.registerCollectionSession(collectionSessionRegistration());
    await runtime.poll();
    assert.deepEqual(opened, []);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("真实登录页回报后立即打开独立验证，不让目标任务直接改共享会话", async () => {
  const requests = [];
  const opened = [];
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-immediate-validation-"));
  const runtime = createCollectorRuntime({
    agentRoot: root,
    collectionSessionPath: path.join(root, "sessions.v2.json"),
    now: () => new Date("2026-07-19T00:01:00.000Z"),
    browserLauncher: { async openContainer(input) { opened.push(input); } },
    fetchImpl: async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : {};
      requests.push({ url, body });
      if (url.endsWith("/api/competitors/collection/sessions")) return jsonResponse({ id: 44 });
      if (url.endsWith("/runs/claim")) return jsonResponse({
        id: 91,
        status: "claimed",
        collectionSessionId: 44,
        claimToken: "claim-91",
        pageRoute: "buyin",
        targetSnapshot: { douyinAccountId: "creator-1", targetKind: "creator", primaryCategory: "智能家居" },
      });
      if (url.endsWith("/runs/91/fail")) return jsonResponse({ id: 91, status: body.status });
      throw new Error(`unexpected request: ${url}`);
    },
  });

  await runtime.registerCollectionSession(collectionSessionRegistration());
  await runtime.poll();
  await runtime.takeNextCollectionTask({ collectionSessionId: 44, containerId: "isolated-a" });
  await runtime.failCollectionTask(91, {
    status: "login_required",
    errorCode: "SESSION_AUTH_EXPIRED",
    errorMessage: "精选联盟要求重新登录",
  });

  assert.equal(opened.length, 2);
  assert.equal(opened[1].url, "https://buyin.jinritemai.com/dashboard/servicehall/daren-square");
  const validation = await runtime.takeNextCollectionSessionValidation({ collectionSessionId: 44, containerId: "isolated-a" });
  assert.equal(validation.state, "validating");
  await fs.rm(root, { recursive: true, force: true });
});

test("同行采集结果上报失败后释放本机任务、持久化并在轮询时重报", async () => {
  const requests = [];
  let reportOnline = false;
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-pending-report-"));
  const pendingReportPath = path.join(root, "pending-reports.v2.json");
  const runtime = createCollectorRuntime({
    agentRoot: root,
    collectionSessionPath: path.join(root, "sessions.v2.json"),
    pendingCollectionReportPath: pendingReportPath,
    now: () => new Date("2026-07-19T00:01:00.000Z"),
    browserLauncher: { async openContainer() {} },
    fetchImpl: async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : {};
      requests.push({ url, body });
      if (url.endsWith("/api/competitors/collection/sessions")) return jsonResponse({ id: 44 });
      if (url.endsWith("/runs/claim")) {
        return jsonResponse(reportOnline ? null : {
          id: 91,
          status: "claimed",
          collectionSessionId: 44,
          claimToken: "claim-91",
          pageRoute: "compass",
          targetSnapshot: { douyinAccountId: "enterprise-1", targetKind: "enterprise" },
        });
      }
      if (url.endsWith("/runs/91/complete")) {
        if (!reportOnline) throw new Error("workbench unavailable");
        return jsonResponse({ id: 91, status: "succeeded" });
      }
      throw new Error(`unexpected request: ${url}`);
    },
  });
  await runtime.registerCollectionSession(collectionSessionRegistration());
  await runtime.poll();
  await runtime.takeNextCollectionTask({ collectionSessionId: 44, containerId: "isolated-a" });

  const result = await runtime.completeCollectionTask(91, { resultSnapshot: { records: [{}] } });

  assert.equal(result.status, "report_pending");
  assert.equal(runtime.getStatus().activeTasks.length, 0, "远端上报失败不能占住本机任务");
  assert.equal(runtime.getStatus().pendingCollectionReports.length, 1);
  assert.equal(runtime.getStatus().lastError.code, "collection_report_pending");
  const persisted = JSON.parse(await fs.readFile(pendingReportPath, "utf8"));
  assert.equal(persisted.reports[0].runId, 91);
  assert.equal(persisted.reports[0].claimToken, "claim-91");

  reportOnline = true;
  await runtime.poll();

  assert.equal(runtime.getStatus().pendingCollectionReports.length, 0);
  assert.equal(requests.filter(({ url }) => url.endsWith("/runs/91/complete")).length, 2);
  await fs.rm(root, { recursive: true, force: true });
});

test("已退役会话的孤儿结果报告停止重试，不阻塞终端轮询", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-orphaned-report-"));
  const pendingReportPath = path.join(root, "pending-reports.v2.json");
  const orphanedSession = {
    ...collectionSessionRegistration(),
    collectionSessionId: 44,
    validation: { state: "ready", retryNotBefore: null },
    registeredAt: "2026-08-03T00:00:00.000Z",
  };
  await fs.writeFile(pendingReportPath, JSON.stringify({
    version: 1,
    reports: [{
      runId: 92,
      collectionSessionId: 44,
      session: orphanedSession,
      claimToken: "claim-92",
      status: "succeeded",
      resultSnapshot: { records: [{}] },
      evidenceSnapshot: {},
      capturedAt: "2026-08-03T00:00:00.000Z",
      errorCode: "",
      errorMessage: "",
      createdAt: "2026-08-03T00:00:00.000Z",
      retryCount: 24172,
      lastError: "抖店同行采集会话不存在",
    }],
  }), "utf8");
  const runtime = createCollectorRuntime({
    agentRoot: root,
    collectionSessionPath: path.join(root, "sessions.v2.json"),
    pendingCollectionReportPath: pendingReportPath,
    bridgePort: 0,
    browserLauncher: { async openContainer() {} },
    fetchImpl: async (url) => {
      if (url.endsWith("/runs/92/complete")) {
        return {
          ok: false,
          status: 404,
          async json() {
            return { error: "抖店同行采集会话不存在" };
          },
        };
      }
      throw new Error(`unexpected request: ${url}`);
    },
  });
  try {
    await runtime.start();
    await sleep(20);

    assert.equal(runtime.getStatus().pendingCollectionReports.length, 0);
    assert.notEqual(runtime.getStatus().lastError?.code, "collection_report_pending");
    const persisted = JSON.parse(await fs.readFile(pendingReportPath, "utf8"));
    assert.equal(persisted.reports.length, 0);
  } finally {
    await runtime.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("同行会话空闲时仍通过安装实例心跳维持终端在线，且不上传凭据", async () => {
  const requests = [];
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-heartbeat-"));
  let current = new Date("2026-07-19T00:01:00.000Z");
  const runtime = createCollectorRuntime({
    agentRoot: root,
    collectionSessionPath: path.join(root, "sessions.v2.json"),
    now: () => current,
    browserLauncher: { async openContainer() {} },
    fetchImpl: async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : {};
      requests.push({ url, body });
      if (url.endsWith("/api/competitors/collection/sessions")) return jsonResponse({ id: 44 });
      if (url.endsWith("/api/browser-sessions/heartbeat")) return jsonResponse({ installation: { id: body.installationId } });
      if (url.endsWith("/runs/claim")) return jsonResponse(null);
      throw new Error(`unexpected request: ${url}`);
    },
  });
  await runtime.registerCollectionSession({
    accessAccountId: 7,
    label: "运营电脑 A",
    containerId: "isolated-a",
    installationId: "install-a",
    deviceCredential: "device-secret",
    protocolVersion: 2,
    verification: { verifiedAt: "2026-07-19T00:00:00.000Z", identityFingerprint: "account-a" },
  });
  await runtime.poll();

  const heartbeat = requests.find(({ url }) => url.endsWith("/api/browser-sessions/heartbeat"));
  assert.deepEqual(heartbeat.body, { installationId: "install-a" });
  assert.equal(heartbeat.body.deviceCredential, undefined);
  assert.ok(runtime.getStatus().lastCollectionHeartbeatAt);
  await runtime.poll();
  assert.equal(requests.filter(({ url }) => url.endsWith("/api/browser-sessions/heartbeat")).length, 1);
  current = new Date("2026-07-19T00:06:00.000Z");
  await runtime.poll();
  assert.equal(requests.filter(({ url }) => url.endsWith("/api/browser-sessions/heartbeat")).length, 2);
  await fs.rm(root, { recursive: true, force: true });
});

function collectionSessionRegistration() {
  return {
    accessAccountId: 7, label: "运营电脑 A", containerId: "isolated-a", installationId: "install-a", deviceCredential: "device-secret", protocolVersion: 2,
    verification: { verifiedAt: "2026-07-19T00:00:00.000Z", identityFingerprint: "account-a" },
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test("管理器模型：执行器超时未接入，重开一次后快速失败 executor_unavailable", async () => {
  const requests = [];
  const opened = [];
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-dispatch-"));
  const runtime = createCollectorRuntime({
    agentRoot: root,
    collectionSessionPath: path.join(root, "sessions.v2.json"),
    now: () => new Date("2026-07-19T00:01:00.000Z"),
    dispatchConfirmMs: 40,
    browserLauncher: { async openContainer(input) { opened.push(input); } },
    fetchImpl: async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : {};
      requests.push({ url, body });
      if (url.endsWith("/api/competitors/collection/sessions")) return jsonResponse({ id: 44 });
      if (url.endsWith("/runs/claim")) return jsonResponse({
        id: 101, status: "claimed", collectionSessionId: 44, claimToken: "claim-101", pageRoute: "buyin",
        targetSnapshot: { douyinAccountId: "douyin-1", targetKind: "creator", primaryCategory: "" },
      });
      if (url.endsWith("/runs/101/progress")) return jsonResponse({ id: 101 });
      if (url.endsWith("/runs/101/fail")) return jsonResponse({ id: 101, status: "retrying" });
      throw new Error(`unexpected request: ${url}`);
    },
  });
  await runtime.registerCollectionSession(collectionSessionRegistration());
  await runtime.poll();
  assert.equal(opened.length, 1);
  await sleep(200);
  // 90s 确认超时 → 重开窗口一次 → 再超时 → 立即失败，不等 12 分钟总超时。
  assert.equal(opened.length, 2);
  const failRequest = requests.find(({ url, body }) => url.endsWith("/fail") && body.errorCode === "EXECUTOR_UNAVAILABLE");
  assert.ok(failRequest, "应上报 EXECUTOR_UNAVAILABLE 快速失败");
  assert.equal(failRequest.body.status, "retrying");
  const environmentReady = requests.find(({ url, body }) => url.endsWith("/progress") && body.progress === "environment_ready");
  assert.ok(environmentReady, "环境就绪后应回写 progress");
  await fs.rm(root, { recursive: true, force: true });
});

test("管理器模型：插件按时接入，版本随领取上报并回写 dispatched", async () => {
  const requests = [];
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-dispatch-"));
  const runtime = createCollectorRuntime({
    agentRoot: root,
    collectionSessionPath: path.join(root, "sessions.v2.json"),
    now: () => new Date("2026-07-19T00:01:00.000Z"),
    dispatchConfirmMs: 5_000,
    browserLauncher: { async openContainer() {} },
    fetchImpl: async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : {};
      requests.push({ url, body });
      if (url.endsWith("/api/competitors/collection/sessions")) return jsonResponse({ id: 44 });
      if (url.endsWith("/runs/claim")) return jsonResponse({
        id: 101, status: "claimed", collectionSessionId: 44, claimToken: "claim-101", pageRoute: "buyin",
        targetSnapshot: { douyinAccountId: "douyin-1", targetKind: "creator", primaryCategory: "" },
      });
      if (url.endsWith("/runs/101/progress")) return jsonResponse({ id: 101 });
      if (url.endsWith("/runs/101/complete")) return jsonResponse({ id: 101, status: "succeeded" });
      throw new Error(`unexpected request: ${url}`);
    },
  });
  await runtime.registerCollectionSession(collectionSessionRegistration());
  await runtime.poll();
  const task = await runtime.takeNextCollectionTask({ collectionSessionId: 44, containerId: "isolated-a", protocolVersion: 2, pluginVersion: "0.1.69" });
  assert.equal(task.id, 101);
  const dispatched = requests.find(({ url, body }) => url.endsWith("/progress") && body.progress === "dispatched");
  assert.ok(dispatched, "插件接入后应回写 dispatched");
  assert.equal(dispatched.body.executorInfo.pluginVersion, "0.1.69");
  assert.equal(dispatched.body.executorInfo.protocolVersion, 2);
  await runtime.completeCollectionTask(101, { resultSnapshot: { records: [{}] } });
  await fs.rm(root, { recursive: true, force: true });
});

test("管理器模型：插件协议版本不符，拒绝分派并标记 needs_upgrade", async () => {
  const requests = [];
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-dispatch-"));
  const runtime = createCollectorRuntime({
    agentRoot: root,
    collectionSessionPath: path.join(root, "sessions.v2.json"),
    now: () => new Date("2026-07-19T00:01:00.000Z"),
    dispatchConfirmMs: 5_000,
    browserLauncher: { async openContainer() {} },
    fetchImpl: async (url, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : {};
      requests.push({ url, body });
      if (url.endsWith("/api/competitors/collection/sessions")) return jsonResponse({ id: 44 });
      if (url.endsWith("/runs/claim")) return jsonResponse({
        id: 101, status: "claimed", collectionSessionId: 44, claimToken: "claim-101", pageRoute: "buyin",
        targetSnapshot: { douyinAccountId: "douyin-1", targetKind: "creator", primaryCategory: "" },
      });
      if (url.endsWith("/runs/101/progress")) return jsonResponse({ id: 101 });
      if (url.endsWith("/runs/101/fail")) return jsonResponse({ id: 101, status: "failed" });
      throw new Error(`unexpected request: ${url}`);
    },
  });
  await runtime.registerCollectionSession(collectionSessionRegistration());
  await runtime.poll();
  const task = await runtime.takeNextCollectionTask({ collectionSessionId: 44, containerId: "isolated-a", protocolVersion: 1, pluginVersion: "0.1.60" });
  assert.equal(task, null);
  const failRequest = requests.find(({ url, body }) => url.endsWith("/fail") && body.errorCode === "needs_upgrade");
  assert.ok(failRequest, "协议不符应上报 needs_upgrade");
  await fs.rm(root, { recursive: true, force: true });
});
