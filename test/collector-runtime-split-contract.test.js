const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const { createCollectorRuntimeBridge } = require("../desktop/collector/collector-runtime-bridge");
const { createCollectorRuntimePolling } = require("../desktop/collector/collector-runtime-polling");
const { createCollectorRuntimeStorage } = require("../desktop/collector/collector-runtime-storage");

function runtimeError(message, code = "runtime_error", status = 400) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  return error;
}

test("runtime bridge 独立保持本机状态 HTTP 合同", async () => {
  const bridge = createCollectorRuntimeBridge({
    runtime: { getStatus: () => ({ status: "running", pendingTerminalSessionOutbox: 0 }) },
  });
  const endpoint = await bridge.listen(0);
  try {
    const response = await fetch(`http://${endpoint.host}:${endpoint.port}/v1/status`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { data: { status: "running", pendingTerminalSessionOutbox: 0 } });
  } finally {
    await bridge.close();
  }
});

test("runtime storage 原子保存来源并用注入的协议规范化读取", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collector-runtime-storage-"));
  const sourcePath = path.join(root, "sources.json");
  const storage = createCollectorRuntimeStorage({
    normalizeCollectorSource: (value) => value,
    normalizeCollectionSession: (value) => value,
    normalizePendingCollectionReport: (value) => value,
    normalizePendingIdentityLookupReport: (value) => value,
    sourceKey: (value) => value.id,
    pendingCollectionReportKey: (value) => value.id,
    pendingIdentityLookupReportKey: (value) => value.id,
    collectorRuntimeError: runtimeError,
    collectionSessionProtocolVersion: 3,
  });

  try {
    await storage.writeSources({ sourcePath, sources: new Map([["source-a", { id: "source-a", sourceType: "buyin" }]]) });
    const sources = await storage.readSources({ sourcePath });
    assert.deepEqual([...sources.entries()], [["source-a", { id: "source-a", sourceType: "buyin" }]]);
    assert.equal(await fs.access(sourcePath).then(() => true), true);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("runtime polling 保持恢复优先且阻止同一轮重入", async () => {
  const calls = [];
  let releaseExpire;
  const expireGate = new Promise((resolve) => { releaseExpire = resolve; });
  const polling = createCollectorRuntimePolling({
    getStatus: () => ({ status: "running" }),
    now: () => new Date("2026-08-10T04:00:00.000Z"),
    expireTimedOutTasks: async () => { calls.push("expire"); await expireGate; },
    flushTerminalSessionOutbox: async () => { calls.push("terminal-outbox"); },
    refreshTerminalCollectionSessionHeartbeats: async () => { calls.push("terminal-heartbeat"); },
    flushPendingCollectionReports: async () => { calls.push("collection-outbox"); },
    flushPendingIdentityLookupReports: async () => { calls.push("identity-outbox"); },
    sources: new Map(),
    activeSessionWork: new Map(),
    activeTasks: new Map(),
    v1ExecutionEnabled: false,
    claimForSource: async () => null,
    collectionSessions: new Map(),
    getActiveSessionWork: () => null,
    claimIdentityLookupForCollectionSession: async () => null,
    claimForCollectionSession: async () => null,
    hasPendingReports: () => false,
    setLastError: () => {},
    clearLastError: () => {},
    notify: () => calls.push("notify"),
  });

  const first = polling.poll();
  await polling.poll();
  assert.deepEqual(calls, ["terminal-heartbeat", "expire"]);
  releaseExpire();
  await first;
  assert.deepEqual(calls, ["terminal-heartbeat", "expire", "terminal-outbox", "collection-outbox", "identity-outbox", "notify"]);
  assert.equal(polling.getLastPollAt(), "2026-08-10T04:00:00.000Z");
});
