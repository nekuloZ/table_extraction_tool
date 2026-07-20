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
  const task = await runtime.takeNextCollectionTask({ collectionSessionId: 44, containerId: "isolated-a" });
  assert.equal(task.id, 91);
  await runtime.completeCollectionTask(91, { resultSnapshot: { snapshotState: "records", records: [{}] }, evidenceSnapshot: { pageRoute: "compass" } });
  assert.equal(requests.at(-1).body.claimToken, "claim-91");
  assert.equal(requests.at(-1).body.deviceCredential, "device-secret");
  await fs.rm(root, { recursive: true, force: true });
});
