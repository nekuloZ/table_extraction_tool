const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const {
  BROWSER_SESSION_NATIVE_HOST_NAME,
  createBrowserSessionNativeHost,
  decodeNativeMessage,
  encodeNativeMessage,
} = require("../scripts/browser-session-native-host");

test("浏览器会话 Native Host 暴露本机账号会话与采集运行时桥接动作", async () => {
  const calls = [];
  const collectorCalls = [];
  const host = createBrowserSessionNativeHost({
    createLauncher() {
      return {
        async listContainers() {
          calls.push("list");
          return [{ id: "session-pump-main", label: "水泵大号", mode: "isolated" }];
        },
        async createContainer(input) {
          calls.push(["create", input]);
          return { id: input.id, label: input.label, mode: "isolated" };
        },
        async registerSharedContainer(input) {
          calls.push(["shared", input]);
          return { id: input.id, label: input.label, mode: "shared" };
        },
        async openContainer(input) {
          calls.push(["open", input]);
          return { container: { id: input.containerId }, launchedAt: "2026-07-12T00:00:00.000Z" };
        },
        async deleteContainer(containerId) {
          calls.push(["delete", containerId]);
          return { id: containerId, label: "水泵大号", mode: "isolated" };
        },
        async clearContainerCache(containerId) {
          calls.push(["clearCache", containerId]);
          return { container: { id: containerId }, clearedBytes: 3145728, clearedDirectories: ["Default/Cache"] };
        },
        async beginPairing(input) {
          calls.push(["beginPairing", input]);
          return { container: { id: input.containerId }, pairingUrl: input.targetUrl + "?__jarvis_pairing_code=once" };
        },
        async verifyPairing(input) {
          calls.push(["verifyPairing", input]);
          return { id: input.containerId, label: "水泵大号", mode: "isolated" };
        },
      };
    },
    async loadWorkstationIdentity() {
      return { id: "workstation-office", label: "OPS-PC", credential: "secret" };
    },
    collectorRuntimeClient: {
      async getStatus() {
        collectorCalls.push("status");
        return { status: "running" };
      },
      async registerSource(input) {
        collectorCalls.push(["register", input]);
        return { sourceType: "compass" };
      },
      async takeNextTask(input) {
        collectorCalls.push(["take", input]);
        return { id: 8 };
      },
      async completeTask(runId, input) {
        collectorCalls.push(["complete", runId, input]);
        return { id: runId, status: "succeeded" };
      },
      async failTask(runId, input) {
        collectorCalls.push(["fail", runId, input]);
        return { id: runId, status: "failed" };
      },
    },
  });

  assert.equal(BROWSER_SESSION_NATIVE_HOST_NAME, "com.jarvis.browser_session_agent");
  const health = await host.dispatch({ action: "health" });
  assert.equal(health.agent.protocolVersion, "10");
  assert.equal(health.agent.capabilities.profileBootstrap, true);
  assert.equal(health.agent.capabilities.profileCacheCleanup, true);
  assert.equal(health.agent.capabilities.terminalOwnedRetirement, true);
  assert.equal(health.agent.capabilities.collectionSessionReconciliation, true);
  assert.ok(health.agent.actions.includes("beginPairing"));
  assert.ok(health.agent.actions.includes("clearContainerCache"));
  assert.ok(health.agent.actions.includes("getWorkstationIdentity"));
  assert.ok(health.agent.actions.includes("takeCollectorTask"));
  assert.ok(health.agent.actions.includes("registerCollectionSession"));
  assert.ok(health.agent.actions.includes("takeNextCollectionTask"));
  assert.ok(health.agent.actions.includes("reconcileCollectionSessions"));
  assert.deepEqual(await host.dispatch({ action: "getWorkstationIdentity" }), {
    id: "workstation-office", label: "OPS-PC", credential: "secret",
  });

  assert.deepEqual(
    await host.dispatch({ action: "createContainer", payload: { id: "session-pump-main", label: "水泵大号" } }),
    { id: "session-pump-main", label: "水泵大号", mode: "isolated" }
  );
  assert.deepEqual(
    await host.dispatch({ action: "openContainer", payload: { containerId: "session-pump-main", url: "https://compass.jinritemai.com/" } }),
    { container: { id: "session-pump-main" }, launchedAt: "2026-07-12T00:00:00.000Z" }
  );
  assert.deepEqual(await host.dispatch({ action: "listContainers" }), [
    { id: "session-pump-main", label: "水泵大号", mode: "isolated" },
  ]);
  assert.deepEqual(
    await host.dispatch({ action: "deleteContainer", payload: { containerId: "session-pump-main" } }),
    { id: "session-pump-main", label: "水泵大号", mode: "isolated" }
  );
  assert.deepEqual(
    await host.dispatch({ action: "clearContainerCache", payload: { containerId: "session-pump-main" } }),
    { container: { id: "session-pump-main" }, clearedBytes: 3145728, clearedDirectories: ["Default/Cache"] }
  );
  assert.equal(
    (await host.dispatch({
      action: "beginPairing",
      payload: {
        containerId: "session-pump-main",
        targetUrl: "https://compass.jinritemai.com/",
        site: "compass",
      },
    })).container.id,
    "session-pump-main"
  );
  assert.deepEqual(
    await host.dispatch({ action: "verifyPairing", payload: { containerId: "session-pump-main", code: "once", purpose: "profile_bootstrap" } }),
    { id: "session-pump-main", label: "水泵大号", mode: "isolated" }
  );
  assert.deepEqual(await host.dispatch({ action: "getCollectorRuntimeStatus" }), { status: "running" });
  assert.deepEqual(
    await host.dispatch({
      action: "registerCollectorSource",
      payload: { captureContext: { installationId: "install-1" } },
    }),
    { sourceType: "compass" }
  );
  assert.deepEqual(
    await host.dispatch({ action: "takeCollectorTask", payload: { connection: { sourceType: "compass" } } }),
    { id: 8 }
  );
  assert.deepEqual(
    await host.dispatch({
      action: "completeCollectorTask",
      payload: { runId: 8, resultSnapshot: { records: [] }, capturedAt: "2026-07-19T00:00:00.000Z" },
    }),
    { id: 8, status: "succeeded" }
  );
  assert.deepEqual(
    await host.dispatch({
      action: "failCollectorTask",
      payload: { runId: 9, status: "failed", errorCode: "timeout", errorMessage: "页面超时" },
    }),
    { id: 9, status: "failed" }
  );
  await assert.rejects(() => host.dispatch({ action: "deleteProfile" }), /不支持/);
  assert.deepEqual(calls, [
    ["create", { id: "session-pump-main", label: "水泵大号" }],
    ["open", { containerId: "session-pump-main", url: "https://compass.jinritemai.com/" }],
    "list",
    ["delete", "session-pump-main"],
    ["clearCache", "session-pump-main"],
    ["beginPairing", {
      containerId: "session-pump-main",
      targetUrl: "https://compass.jinritemai.com/",
      site: "compass",
    }],
    ["verifyPairing", { containerId: "session-pump-main", code: "once", purpose: "profile_bootstrap" }],
  ]);
  assert.deepEqual(collectorCalls, [
    "status",
    "status",
    "status",
    ["register", { installationId: "install-1" }],
    ["take", { sourceType: "compass" }],
    ["complete", 8, { resultSnapshot: { records: [] }, capturedAt: "2026-07-19T00:00:00.000Z" }],
    ["fail", 9, { status: "failed", errorCode: "timeout", errorMessage: "页面超时" }],
  ]);
});

test("Native Messaging 协议使用长度前缀 JSON，拒绝无效消息", () => {
  const encoded = encodeNativeMessage({ id: "request-1", ok: true, data: { status: "ok" } });
  assert.equal(encoded.readUInt32LE(0), encoded.length - 4);
  assert.deepEqual(decodeNativeMessage(encoded.subarray(4)), {
    id: "request-1",
    ok: true,
    data: { status: "ok" },
  });
  assert.throws(() => decodeNativeMessage(Buffer.from("not-json")), /JSON/);
});

test("Native Host 先请求终端写入退役 tombstone，再删除本地容器", async () => {
  const calls = [];
  const host = createBrowserSessionNativeHost({
    createLauncher() {
      return {
        async deleteContainer(containerId) {
          calls.push(["delete", containerId]);
          return { id: containerId, label: "吹风机", mode: "isolated" };
        },
      };
    },
    collectorRuntimeClient: {
      async retireCollectionSession(sessionId, input) {
        calls.push(["retire", sessionId, input]);
        return { outcome: "retirement_queued", pending: true };
      },
    },
  });
  const deleted = await host.dispatch({
      action: "deleteContainer",
      payload: {
        containerId: "container-old",
        retirement: {
          collectionSessionId: 12,
          expectedContainerId: "container-old",
          installationId: "install-a",
          deviceCredential: "credential-a",
          protocolVersion: 2,
        },
      },
    });
  assert.equal(deleted.retirementPending, true);
  assert.deepEqual(calls, [
    ["retire", 12, {
      collectionSessionId: 12,
      expectedContainerId: "container-old",
      installationId: "install-a",
      deviceCredential: "credential-a",
      protocolVersion: 2,
    }],
    ["delete", "container-old"],
  ]);
});

test("Native Host 将新版同行失败证据转交给终端运行时", async () => {
  const calls = [];
  const host = createBrowserSessionNativeHost({
    createLauncher() { return {}; },
    collectorRuntimeClient: {
      async failCollectionTask(runId, input) {
        calls.push({ runId, input });
        return { id: runId, status: input.status };
      },
    },
  });

  const result = await host.dispatch({
    action: "failCollectionTask",
    payload: {
      runId: 74,
      status: "retrying",
      errorCode: "SEARCH_RESULT_EMPTY_UNCONFIRMED",
      errorMessage: "搜索结果仍为空",
      evidenceSnapshot: { sourceType: "buyin", searches: { primary: { empty: true } } },
    },
  });

  assert.deepEqual(result, { id: 74, status: "retrying" });
  assert.deepEqual(calls, [{
    runId: 74,
    input: {
      status: "retrying",
      errorCode: "SEARCH_RESULT_EMPTY_UNCONFIRMED",
      errorMessage: "搜索结果仍为空",
      evidenceSnapshot: { sourceType: "buyin", searches: { primary: { empty: true } } },
    },
  }]);
});

test("Native Host 健康检查以实际独立容器清单自动触发同行会话对账", async () => {
  const reconciliations = [];
  const host = createBrowserSessionNativeHost({
    createLauncher() {
      return {
        async listContainers() {
          return [
            { id: "container-live", label: "吹风机", mode: "isolated" },
            { id: "shared", label: "默认浏览器", mode: "shared" },
          ];
        },
      };
    },
    collectorRuntimeClient: {
      async reconcileCollectionSessions(input) {
        reconciliations.push(input);
        return { checkedCount: 3, missingCount: 2, retiredCount: 2, pendingCount: 0, failures: [] };
      },
    },
  });

  const health = await host.dispatch({ action: "health" });
  const result = health.collectionSessionReconciliation;
  assert.equal(result.retiredCount, 2);
  assert.deepEqual(reconciliations, [{ containerIds: ["container-live"] }]);
});
