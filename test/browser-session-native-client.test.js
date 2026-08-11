const assert = require("node:assert/strict");
const test = require("node:test");

const {
  BROWSER_SESSION_NATIVE_HOST_NAME,
  createBrowserSessionAgentClient,
} = require("../extensions/qianchuan-material-capture/browser-session-launcher-client.js");

test("插件优先通过 Native Messaging 管理本机账号会话", async () => {
  const requests = [];
  const client = createBrowserSessionAgentClient({
    chromeApi: {
      runtime: {
        sendNativeMessage(hostName, message, callback) {
          requests.push({ hostName, message });
          callback({ id: message.id, ok: true, data: { status: "ok", agent: { transport: "native_messaging" } } });
        },
      },
    },
  });

  const health = await client.health();
  assert.equal(BROWSER_SESSION_NATIVE_HOST_NAME, "com.jarvis.browser_session_agent");
  assert.equal(client.transport, "native_messaging");
  assert.equal(health.status, "ok");
  assert.equal(requests[0].hostName, BROWSER_SESSION_NATIVE_HOST_NAME);
  assert.equal(requests[0].message.action, "health");
});

test("插件通过 Native Messaging 读取整台电脑的稳定身份", async () => {
  const requests = [];
  const workstation = {
    id: "workstation-office",
    label: "OPS-PC",
    credential: "workstation-secret",
  };
  const client = createBrowserSessionAgentClient({
    chromeApi: {
      runtime: {
        sendNativeMessage(_hostName, message, callback) {
          requests.push(message);
          callback({ id: message.id, ok: true, data: workstation });
        },
      },
    },
  });

  assert.deepEqual(await client.getWorkstationIdentity(), workstation);
  assert.equal(requests[0].action, "getWorkstationIdentity");
});

test("Native Host 未安装时插件明确提示安装浏览器会话代理", async () => {
  const chromeApi = {
    runtime: {
      lastError: null,
      sendNativeMessage(_hostName, _message, callback) {
        chromeApi.runtime.lastError = { message: "Specified native messaging host not found." };
        callback();
        chromeApi.runtime.lastError = null;
      },
    },
  };
  const client = createBrowserSessionAgentClient({ chromeApi });
  await assert.rejects(
    () => client.health(),
    (error) => error.code === "browser_session_agent_not_installed" && /安装浏览器会话代理/.test(error.message)
  );
});


test("插件通过 Native Messaging 删除独立账号会话", async () => {
  const requests = [];
  const client = createBrowserSessionAgentClient({
    chromeApi: {
      runtime: {
        sendNativeMessage(_hostName, message, callback) {
          requests.push(message);
          callback({
            id: message.id,
            ok: true,
            data: { id: "session-pump-small", label: "水泵小号", mode: "isolated" },
          });
        },
      },
    },
  });

  assert.deepEqual(await client.deleteContainer({ containerId: "session-pump-small" }), {
    id: "session-pump-small",
    label: "水泵小号",
    mode: "isolated",
  });
  assert.equal(requests[0].action, "deleteContainer");
  assert.deepEqual(requests[0].payload, { containerId: "session-pump-small" });
});

test("插件通过 Native Messaging 清理已关闭独立会话的可再生缓存", async () => {
  const requests = [];
  const client = createBrowserSessionAgentClient({
    chromeApi: {
      runtime: {
        sendNativeMessage(_hostName, message, callback) {
          requests.push(message);
          callback({
            id: message.id,
            ok: true,
            data: {
              container: { id: "session-pump-small", label: "水泵小号", mode: "isolated" },
              clearedBytes: 1048576,
              clearedDirectories: ["Default/Cache"],
            },
          });
        },
      },
    },
  });

  assert.deepEqual(await client.clearContainerCache({ containerId: "session-pump-small" }), {
    container: { id: "session-pump-small", label: "水泵小号", mode: "isolated" },
    clearedBytes: 1048576,
    clearedDirectories: ["Default/Cache"],
  });
  assert.equal(requests[0].action, "clearContainerCache");
  assert.deepEqual(requests[0].payload, { containerId: "session-pump-small" });
});

test("插件通过 Native Messaging 发起并确认独立账号会话配对", async () => {
  const requests = [];
  const client = createBrowserSessionAgentClient({
    chromeApi: {
      runtime: {
        sendNativeMessage(_hostName, message, callback) {
          requests.push(message);
          callback({
            id: message.id,
            ok: true,
            data: { id: "session-pump-small", label: "水泵小号", mode: "isolated" },
          });
        },
      },
    },
  });

  await client.beginPairing({
    containerId: "session-pump-small",
    targetUrl: "https://compass.jinritemai.com/",
    site: "compass",
  });
  assert.deepEqual(await client.verifyPairing({ containerId: "session-pump-small", code: "once-code" }), {
    id: "session-pump-small",
    label: "水泵小号",
    mode: "isolated",
  });
  assert.deepEqual(requests.map((item) => item.action), ["beginPairing", "verifyPairing"]);
  assert.equal(requests[0].payload.targetUrl, "https://compass.jinritemai.com/");
  assert.equal(requests[0].payload.site, "compass");
});
test("旧版 Native Host 返回不支持动作时提示升级本机代理", async () => {
  const client = createBrowserSessionAgentClient({
    chromeApi: {
      runtime: {
        sendNativeMessage(_hostName, message, callback) {
          callback({ id: message.id, ok: false, error: "不支持的浏览器会话代理动作" });
        },
      },
    },
  });

  await assert.rejects(
    () => client.beginPairing({ containerId: "session-pump-small" }),
    (error) => error.code === "browser_session_agent_outdated" && /install-browser-session-agent\.cmd/.test(error.message)
  );
});

test("插件通过 Native Messaging 只把同行任务交给本机采集运行时", async () => {
  const requests = [];
  const client = createBrowserSessionAgentClient({
    chromeApi: {
      runtime: {
        sendNativeMessage(_hostName, message, callback) {
          requests.push(message);
          callback({ id: message.id, ok: true, data: { ok: true } });
        },
      },
    },
  });

  await client.registerCollectorSource({
    installationId: "install-1",
    deviceCredential: "local-only-credential",
    connection: {
      sourceType: "buyin",
      roomName: "competitor-source:1:device:container",
      accountName: "抖店账号 A",
      containerId: "container-a",
    },
  });
  await client.takeCollectorTask({
    connection: {
      sourceType: "buyin",
      roomName: "competitor-source:1:device:container",
      accountName: "抖店账号 A",
      containerId: "container-a",
    },
  });
  await client.completeCollectorTask({ runId: 18, resultSnapshot: { schemaVersion: 1 } });
  await client.failCollectorTask({ runId: 19, status: "login_required", errorCode: "login_required" });
  await client.reportTerminalSessionVerification({
    containerId: "container-a",
    state: "ready",
    observedAt: "2026-08-03T10:00:00.000Z",
  });

  assert.deepEqual(requests.map((item) => item.action), [
    "registerCollectorSource",
    "takeCollectorTask",
    "completeCollectorTask",
    "failCollectorTask",
    "reportTerminalSessionVerification",
  ]);
  assert.deepEqual(requests[0].payload, {
    captureContext: {
      installationId: "install-1",
      deviceCredential: "local-only-credential",
      connection: {
        sourceType: "buyin",
        roomName: "competitor-source:1:device:container",
        accountName: "抖店账号 A",
        containerId: "container-a",
      },
    },
  });
  assert.equal(requests[2].payload.runId, 18);
  assert.deepEqual(requests[2].payload.resultSnapshot, { schemaVersion: 1 });
  assert.deepEqual(requests[3].payload, {
    runId: 19,
    status: "login_required",
    errorCode: "login_required",
    errorMessage: "",
  });
  assert.deepEqual(requests[4].payload, {
    containerId: "container-a",
    verification: {
      state: "ready",
      observedAt: "2026-08-03T10:00:00.000Z",
    },
  });
});

test("新版同行失败回传保留最小搜索诊断证据", async () => {
  const requests = [];
  const client = createBrowserSessionAgentClient({
    chromeApi: {
      runtime: {
        sendNativeMessage(_hostName, message, callback) {
          requests.push(message);
          callback({ id: message.id, ok: true, data: { ok: true } });
        },
      },
    },
  });

  await client.failCollectionTask({
    runId: 73,
    status: "retrying",
    errorCode: "SEARCH_RESULT_EMPTY_UNCONFIRMED",
    errorMessage: "搜索结果仍为空",
    evidenceSnapshot: { sourceType: "buyin", searches: { primary: { empty: true } } },
  });

  assert.deepEqual(requests[0].payload, {
    runId: 73,
    status: "retrying",
    errorCode: "SEARCH_RESULT_EMPTY_UNCONFIRMED",
    errorMessage: "搜索结果仍为空",
    evidenceSnapshot: { sourceType: "buyin", searches: { primary: { empty: true } } },
  });
});
