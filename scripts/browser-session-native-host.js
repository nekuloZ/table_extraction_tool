const fs = require("node:fs");
const path = require("node:path");

const { createBrowserSessionLauncher } = require("./browser-session-launcher");
const { loadOrCreateBrowserSessionWorkstationIdentity } = require("./browser-session-workstation");
const { createCollectorRuntimeClient } = require("./collector-runtime-client");

const BROWSER_SESSION_AGENT_NAME = "浏览器会话代理";
const BROWSER_SESSION_NATIVE_HOST_NAME = "com.jarvis.browser_session_agent";
const BROWSER_SESSION_AGENT_PROTOCOL_VERSION = "6";
const BROWSER_SESSION_AGENT_CAPABILITIES = Object.freeze({
  profileBootstrap: true,
});
const MAX_NATIVE_MESSAGE_BYTES = 1024 * 1024;
const BROWSER_SESSION_AGENT_ACTIONS = [
  "health",
  "getWorkstationIdentity",
  "listContainers",
  "createContainer",
  "registerSharedContainer",
  "openContainer",
  "deleteContainer",
  "beginPairing",
  "verifyPairing",
  "getBindingWizardStatus",
  "updateBindingIntent",
  "cancelBindingIntent",
  "getCollectorRuntimeStatus",
  "registerCollectorSource",
  "takeCollectorTask",
  "completeCollectorTask",
  "failCollectorTask",
  "registerCollectionSession",
  "takeNextCollectionTask",
  "takeNextCollectionSessionValidation",
  "completeCollectionSessionValidation",
  "completeCollectionTask",
  "failCollectionTask",
];

function nativeHostError(message) {
  const error = new Error(message);
  error.expose = true;
  return error;
}

function encodeNativeMessage(value) {
  const body = Buffer.from(JSON.stringify(value), "utf8");
  const prefix = Buffer.alloc(4);
  prefix.writeUInt32LE(body.length, 0);
  return Buffer.concat([prefix, body]);
}

function decodeNativeMessage(body) {
  try {
    const value = JSON.parse(Buffer.from(body).toString("utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw nativeHostError("Native Messaging 请求格式无效");
    }
    return value;
  } catch (error) {
    if (error.expose) throw error;
    throw nativeHostError("Native Messaging 请求不是有效 JSON");
  }
}

function createBrowserSessionNativeHost({
  agentRoot = __dirname,
  createLauncher = createBrowserSessionLauncher,
  loadWorkstationIdentity = loadOrCreateBrowserSessionWorkstationIdentity,
  collectorRuntimeClient = createCollectorRuntimeClient(),
} = {}) {
  const launcher = createLauncher({
    configPath: path.join(agentRoot, "browser-session-containers.json"),
    profileRoot: path.join(agentRoot, "profiles"),
  });

  async function dispatch(request = {}) {
    const action = String(request.action || "").trim();
    const payload = request.payload && typeof request.payload === "object" ? request.payload : {};
    if (action === "health") {
      return {
        status: "ok",
        agent: {
          name: BROWSER_SESSION_AGENT_NAME,
          transport: "native_messaging",
          protocolVersion: BROWSER_SESSION_AGENT_PROTOCOL_VERSION,
          actions: BROWSER_SESSION_AGENT_ACTIONS,
          capabilities: BROWSER_SESSION_AGENT_CAPABILITIES,
        },
      };
    }
    if (action === "getWorkstationIdentity") {
      try {
        return await loadWorkstationIdentity({
          identityPath: path.join(agentRoot, "workstation-identity.json"),
        });
      } catch (error) {
        throw nativeHostError(error?.message || "无法读取电脑身份");
      }
    }
    if (action === "listContainers") return launcher.listContainers();
    if (action === "createContainer") return launcher.createContainer(payload);
    if (action === "registerSharedContainer") return launcher.registerSharedContainer(payload);
    if (action === "openContainer") return launcher.openContainer(payload);
    if (action === "deleteContainer") return launcher.deleteContainer(String(payload.containerId || "").trim());
    if (action === "beginPairing") {
      const pairingInput = {
        containerId: String(payload.containerId || "").trim(),
        targetUrl: String(payload.targetUrl || "").trim(),
        site: String(payload.site || "").trim(),
      };
      if (payload.bindingIntent && typeof payload.bindingIntent === "object") {
        pairingInput.bindingIntent = payload.bindingIntent;
      }
      if (payload.retryPairing === true) pairingInput.retryPairing = true;
      const pairingBaseUrl = String(payload.pairingBaseUrl || "").trim();
      if (pairingBaseUrl) pairingInput.pairingBaseUrl = pairingBaseUrl;
      return launcher.beginPairing(pairingInput);
    }
    if (action === "verifyPairing") {
      return launcher.verifyPairing({
        containerId: String(payload.containerId || "").trim(),
        code: String(payload.code || "").trim(),
        purpose: String(payload.purpose || "").trim(),
      });
    }
    if (action === "getBindingWizardStatus") {
      return launcher.getBindingWizardStatus({
        containerId: String(payload.containerId || "").trim(),
      });
    }
    if (action === "updateBindingIntent") return launcher.updateBindingIntent(payload);
    if (action === "cancelBindingIntent") {
      return launcher.cancelBindingIntent({
        containerId: String(payload.containerId || "").trim(),
      });
    }
    if (action === "getCollectorRuntimeStatus") return collectorRuntimeClient.getStatus();
    if (action === "registerCollectorSource") {
      return collectorRuntimeClient.registerSource(payload.captureContext || payload);
    }
    if (action === "takeCollectorTask") {
      return collectorRuntimeClient.takeNextTask(payload.connection || payload);
    }
    if (action === "completeCollectorTask") {
      return collectorRuntimeClient.completeTask(payload.runId, {
        resultSnapshot: payload.resultSnapshot || {},
        capturedAt: payload.capturedAt,
      });
    }
    if (action === "failCollectorTask") {
      return collectorRuntimeClient.failTask(payload.runId, {
        status: payload.status,
        errorCode: payload.errorCode,
        errorMessage: payload.errorMessage,
      });
    }
    if (action === "registerCollectionSession") {
      return collectorRuntimeClient.registerCollectionSession(payload.session || payload);
    }
    if (action === "takeNextCollectionTask") {
      return collectorRuntimeClient.takeNextCollectionTask(payload.session || payload);
    }
    if (action === "takeNextCollectionSessionValidation") {
      return collectorRuntimeClient.takeNextCollectionSessionValidation(payload.session || payload);
    }
    if (action === "completeCollectionSessionValidation") {
      return collectorRuntimeClient.completeCollectionSessionValidation(payload.validation || payload);
    }
    if (action === "completeCollectionTask") {
      return collectorRuntimeClient.completeCollectionTask(payload.runId, {
        resultSnapshot: payload.resultSnapshot || {},
        evidenceSnapshot: payload.evidenceSnapshot || {},
        capturedAt: payload.capturedAt,
      });
    }
    if (action === "failCollectionTask") {
      return collectorRuntimeClient.failCollectionTask(payload.runId, {
        status: payload.status,
        errorCode: payload.errorCode,
        errorMessage: payload.errorMessage,
      });
    }
    throw nativeHostError("不支持的浏览器会话代理动作");
  }

  async function handle(request = {}) {
    try {
      return { id: request.id || null, ok: true, data: await dispatch(request) };
    } catch (error) {
      return {
        id: request.id || null,
        ok: false,
        error: error?.expose ? error.message : "浏览器会话代理执行失败",
        errorCode: String(error?.code || ""),
      };
    }
  }

  return { dispatch, handle };
}

function attachNativeMessageProtocol({ input = process.stdin, output = process.stdout, host } = {}) {
  if (!host || typeof host.handle !== "function") {
    throw nativeHostError("Native Messaging 宿主未初始化");
  }
  let pending = Buffer.alloc(0);
  let processing = Promise.resolve();

  function write(value) {
    output.write(encodeNativeMessage(value));
  }

  async function drain() {
    while (pending.length >= 4) {
      const length = pending.readUInt32LE(0);
      if (!length || length > MAX_NATIVE_MESSAGE_BYTES) {
        pending = Buffer.alloc(0);
        write({ id: null, ok: false, error: "Native Messaging 请求长度无效" });
        return;
      }
      if (pending.length < length + 4) return;
      const body = pending.subarray(4, length + 4);
      pending = pending.subarray(length + 4);
      let request;
      try {
        request = decodeNativeMessage(body);
      } catch (error) {
        write({ id: null, ok: false, error: error.message });
        continue;
      }
      write(await host.handle(request));
    }
  }

  input.on("data", (chunk) => {
    pending = Buffer.concat([pending, Buffer.from(chunk)]);
    processing = processing.then(drain).catch((error) => {
      write({ id: null, ok: false, error: error?.message || "浏览器会话代理执行失败" });
    });
  });
  input.resume();
}

function runNativeHost() {
  attachNativeMessageProtocol({ host: createBrowserSessionNativeHost() });
}

module.exports = {
  BROWSER_SESSION_AGENT_ACTIONS,
  BROWSER_SESSION_AGENT_CAPABILITIES,
  BROWSER_SESSION_AGENT_PROTOCOL_VERSION,
  BROWSER_SESSION_AGENT_NAME,
  BROWSER_SESSION_NATIVE_HOST_NAME,
  MAX_NATIVE_MESSAGE_BYTES,
  attachNativeMessageProtocol,
  createBrowserSessionNativeHost,
  decodeNativeMessage,
  encodeNativeMessage,
  nativeHostError,
  runNativeHost,
};

if (require.main === module) {
  try {
    runNativeHost();
  } catch (error) {
    process.stderr.write(`${error.message || "浏览器会话代理启动失败"}\n`);
    process.exitCode = 1;
  }
}
