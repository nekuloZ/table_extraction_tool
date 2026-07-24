const fs = require("node:fs");
const fsPromises = require("node:fs/promises");
const path = require("node:path");

const { createBrowserSessionLauncher } = require("./browser-session-launcher");
const { loadOrCreateBrowserSessionWorkstationIdentity } = require("./browser-session-workstation");
const { createCollectorRuntimeClient } = require("./collector-runtime-client");

const BROWSER_SESSION_AGENT_NAME = "浏览器会话代理";
const BROWSER_SESSION_NATIVE_HOST_NAME = "com.jarvis.browser_session_agent";
const BROWSER_SESSION_AGENT_PROTOCOL_VERSION = "8";
const BROWSER_SESSION_AGENT_CAPABILITIES = Object.freeze({
  profileBootstrap: true,
  collectionRetirement: true,
  collectionSessionReconciliation: true,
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
  "flushPendingCollectionRetires",
  "reconcileCollectionSessions",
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

const PENDING_COLLECTION_RETIRE_VERSION = 1;

function normalizePendingCollectionRetire(input = {}) {
  const collectionSessionId = Number(input.collectionSessionId);
  const protocolVersion = Number(input.protocolVersion);
  const expectedContainerId = String(input.expectedContainerId || "").trim();
  const installationId = String(input.installationId || "").trim();
  const deviceCredential = String(input.deviceCredential || "").trim();
  if (!Number.isInteger(collectionSessionId) || collectionSessionId <= 0
    || protocolVersion !== 2
    || !expectedContainerId
    || !installationId
    || !deviceCredential) {
    throw nativeHostError("同行会话退役信息不完整");
  }
  return {
    collectionSessionId,
    expectedContainerId,
    installationId,
    deviceCredential,
    protocolVersion,
    createdAt: String(input.createdAt || new Date().toISOString()),
    retryCount: Math.max(0, Number(input.retryCount) || 0),
    lastError: String(input.lastError || "").trim().slice(0, 1000),
  };
}

function pendingCollectionRetireKey(item = {}) {
  return `${Number(item.collectionSessionId)}\u001f${String(item.expectedContainerId || "").trim()}`;
}

async function readPendingCollectionRetires({ pendingRetirePath, fileSystem = fsPromises } = {}) {
  try {
    const parsed = JSON.parse(await fileSystem.readFile(pendingRetirePath, "utf8"));
    if (Number(parsed?.version) !== PENDING_COLLECTION_RETIRE_VERSION) {
      throw nativeHostError("同行会话退役待办版本不兼容，请更新浏览器会话代理");
    }
    return (Array.isArray(parsed?.retires) ? parsed.retires : []).map(normalizePendingCollectionRetire);
  } catch (error) {
    if (error?.code === "ENOENT") return [];
    if (error?.expose) throw error;
    throw nativeHostError("同行会话退役待办无法读取");
  }
}

async function writePendingCollectionRetires({ pendingRetirePath, retires, fileSystem = fsPromises } = {}) {
  await fileSystem.mkdir(path.dirname(pendingRetirePath), { recursive: true });
  const temporaryPath = `${pendingRetirePath}.tmp`;
  await fileSystem.writeFile(
    temporaryPath,
    `${JSON.stringify({ version: PENDING_COLLECTION_RETIRE_VERSION, retires }, null, 2)}\n`,
    "utf8"
  );
  await fileSystem.rename(temporaryPath, pendingRetirePath);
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
  pendingRetirePath = path.join(agentRoot, "browser-session-pending-retires.v1.json"),
  fileSystem = fsPromises,
} = {}) {
  const launcher = createLauncher({
    configPath: path.join(agentRoot, "browser-session-containers.json"),
    profileRoot: path.join(agentRoot, "profiles"),
  });

  async function flushPendingCollectionRetires() {
    const retires = await readPendingCollectionRetires({ pendingRetirePath, fileSystem });
    const remaining = [];
    let flushed = 0;
    for (const retire of retires) {
      try {
        if (typeof collectorRuntimeClient.retireCollectionSession !== "function") {
          throw nativeHostError("采集终端版本过旧，无法确认同行会话退役");
        }
        await collectorRuntimeClient.retireCollectionSession(retire.collectionSessionId, retire);
        flushed += 1;
      } catch (error) {
        remaining.push({
          ...retire,
          retryCount: retire.retryCount + 1,
          lastError: String(error?.message || "同行会话退役确认失败").slice(0, 1000),
        });
      }
    }
    if (remaining.length !== retires.length || remaining.some((item, index) => item !== retires[index])) {
      await writePendingCollectionRetires({ pendingRetirePath, retires: remaining, fileSystem });
    }
    return { pendingCount: remaining.length, flushed };
  }

  async function enqueueCollectionRetire(input = {}) {
    const retirement = normalizePendingCollectionRetire(input);
    const retires = await readPendingCollectionRetires({ pendingRetirePath, fileSystem });
    const key = pendingCollectionRetireKey(retirement);
    const next = [...retires.filter((item) => pendingCollectionRetireKey(item) !== key), retirement];
    await writePendingCollectionRetires({ pendingRetirePath, retires: next, fileSystem });
    return flushPendingCollectionRetires();
  }

  async function reconcileCollectionSessions() {
    if (typeof collectorRuntimeClient.reconcileCollectionSessions !== "function") {
      throw nativeHostError("采集终端版本过旧，无法核对同行会话容器");
    }
    const containers = await launcher.listContainers();
    const containerIds = (Array.isArray(containers) ? containers : [])
      .filter((item) => String(item?.mode || "").trim() === "isolated")
      .map((item) => String(item?.id || "").trim())
      .filter(Boolean);
    return collectorRuntimeClient.reconcileCollectionSessions({ containerIds });
  }

  async function dispatch(request = {}) {
    const action = String(request.action || "").trim();
    const payload = request.payload && typeof request.payload === "object" ? request.payload : {};
    if (action === "health") {
      const retirements = await flushPendingCollectionRetires().catch(() => ({ pendingCount: null, flushed: 0 }));
      const reconciliation = await reconcileCollectionSessions().catch((error) => ({
        pendingCount: null,
        error: String(error?.message || "同行会话容器核对失败"),
      }));
      return {
        status: "ok",
        agent: {
          name: BROWSER_SESSION_AGENT_NAME,
          transport: "native_messaging",
          protocolVersion: BROWSER_SESSION_AGENT_PROTOCOL_VERSION,
          actions: BROWSER_SESSION_AGENT_ACTIONS,
          capabilities: BROWSER_SESSION_AGENT_CAPABILITIES,
        },
        pendingCollectionRetires: retirements.pendingCount,
        collectionSessionReconciliation: reconciliation,
      };
    }
    if (action === "getWorkstationIdentity") {
      await flushPendingCollectionRetires().catch(() => {});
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
    if (action === "deleteContainer") {
      const containerId = String(payload.containerId || "").trim();
      let deleted;
      try {
        deleted = await launcher.deleteContainer(containerId);
      } catch (error) {
        // 本机 Profile 已删、但写 pendingRetire 时机器异常的情况下，用户重试删除
        // 仍要能补写远端退役待办，不能因 404 永久留下服务端孤儿会话。
        if (error?.status !== 404 || !payload.retirement || typeof payload.retirement !== "object") throw error;
        deleted = { id: containerId, label: "", mode: "isolated", alreadyDeleted: true };
      }
      if (!payload.retirement || typeof payload.retirement !== "object") return deleted;
      const retirement = await enqueueCollectionRetire({
        ...payload.retirement,
        expectedContainerId: String(payload.retirement.expectedContainerId || deleted.id).trim(),
      });
      return { ...deleted, retirementPending: retirement.pendingCount > 0 };
    }
    if (action === "flushPendingCollectionRetires") {
      const retirements = await flushPendingCollectionRetires();
      await reconcileCollectionSessions().catch(() => {});
      return retirements;
    }
    if (action === "reconcileCollectionSessions") return reconcileCollectionSessions();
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
  normalizePendingCollectionRetire,
  readPendingCollectionRetires,
  runNativeHost,
  writePendingCollectionRetires,
};

if (require.main === module) {
  try {
    runNativeHost();
  } catch (error) {
    process.stderr.write(`${error.message || "浏览器会话代理启动失败"}\n`);
    process.exitCode = 1;
  }
}
