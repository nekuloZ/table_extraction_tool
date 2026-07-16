const assert = require("node:assert/strict");
const test = require("node:test");

const {
  BROWSER_SESSION_NATIVE_HOST_NAME,
  createBrowserSessionNativeHost,
  decodeNativeMessage,
  encodeNativeMessage,
} = require("../scripts/browser-session-native-host");

test("浏览器会话 Native Host 只暴露本机账号会话管理动作", async () => {
  const calls = [];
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
  });

  assert.equal(BROWSER_SESSION_NATIVE_HOST_NAME, "com.jarvis.browser_session_agent");
  const health = await host.dispatch({ action: "health" });
  assert.equal(health.agent.protocolVersion, "3");
  assert.ok(health.agent.actions.includes("beginPairing"));
  assert.ok(health.agent.actions.includes("getWorkstationIdentity"));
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
    await host.dispatch({ action: "verifyPairing", payload: { containerId: "session-pump-main", code: "once" } }),
    { id: "session-pump-main", label: "水泵大号", mode: "isolated" }
  );
  await assert.rejects(() => host.dispatch({ action: "deleteProfile" }), /不支持/);
  assert.deepEqual(calls, [
    ["create", { id: "session-pump-main", label: "水泵大号" }],
    ["open", { containerId: "session-pump-main", url: "https://compass.jinritemai.com/" }],
    "list",
    ["delete", "session-pump-main"],
    ["beginPairing", {
      containerId: "session-pump-main",
      targetUrl: "https://compass.jinritemai.com/",
      site: "compass",
    }],
    ["verifyPairing", { containerId: "session-pump-main", code: "once" }],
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
