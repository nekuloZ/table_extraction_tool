const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const {
  acquireCollectorProfileLock,
  createCollectorRuntime,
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
