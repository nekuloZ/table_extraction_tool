const fsPromises = require("node:fs/promises");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const {
  createBrowserSessionLauncher,
} = require("../../scripts/browser-session-launcher");
const {
  defaultBrowserSessionAgentRoot,
} = require("../../scripts/browser-session-agent");
const {
  loadOrCreateBrowserSessionWorkstationIdentity,
} = require("../../scripts/browser-session-workstation");
const {
  createTerminalSessionRegistry,
  defaultTerminalSessionRegistryPath,
} = require("./terminal-session-registry");
const {
  createCollectionExecutionCoordinator,
} = require("./collection-execution-coordinator");
const {
  nextDefaultTerminalSessionLabel,
  toTerminalSessionView,
} = require("./terminal-session-presentation");

const DEFAULT_COLLECTOR_API_BASE_URL = "http://159.75.92.235:27890";
const DEFAULT_COLLECTOR_BRIDGE_PORT = 17892;
const DEFAULT_COLLECTOR_POLL_INTERVAL_MS = 5_000;
const DEFAULT_COLLECTOR_TASK_TIMEOUT_MS = 12 * 60 * 1000;
// 管理器模型：领取任务后，执行器（插件）必须在该时限内接入，否则终端负责恢复。
const DEFAULT_COLLECTION_DISPATCH_CONFIRM_MS = 90 * 1000;
const TERMINAL_SESSION_CONFIRMATION_MS = 120 * 1000;
const COLLECTION_DISPATCH_RECOVERIES = 1;
const COLLECTION_SESSION_VALIDATION_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
const COLLECTION_SESSION_VALIDATION_RETRY_MS = 15 * 60 * 1000;
const TERMINAL_OUTBOX_RETRY_MS = 5 * 60 * 1000;
const SUPPORTED_COLLECTOR_SOURCE_TYPES = new Set(["buyin", "compass"]);
const COLLECTION_SESSION_PROTOCOL_VERSION = 3;
const BUYIN_CATEGORY_CATALOG_URL = "https://buyin.jinritemai.com/dashboard/servicehall/daren-square";
const COMPASS_CATEGORY_CAPABILITY_URL = "https://compass.jinritemai.com/shop/chance/rank-talent";
const PENDING_COLLECTION_REPORT_VERSION = 1;

function collectorRuntimeError(message, code = "collector_runtime_error", status = 400) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  error.expose = true;
  return error;
}

function normalizeText(value) {
  return String(value || "").trim();
}

function normalizeOptionalTimestamp(value) {
  const text = normalizeText(value);
  if (!text || !Number.isFinite(Date.parse(text))) return null;
  return new Date(text).toISOString();
}

function normalizeCollectionValidationState(value, fallback = "ready") {
  const state = normalizeText(value).toLowerCase() || fallback;
  if (!["ready", "needs_login", "failed"].includes(state)) {
    throw collectorRuntimeError("同行会话验证状态不正确", "collector_runtime_invalid_validation");
  }
  return state;
}

function requireText(value, label, maxLength = 240) {
  const text = normalizeText(value);
  if (!text) throw collectorRuntimeError(`缺少${label}`, "collector_runtime_invalid_input");
  if (text.length > maxLength) {
    throw collectorRuntimeError(`${label}过长`, "collector_runtime_invalid_input");
  }
  return text;
}

function normalizeApiBaseUrl(value = DEFAULT_COLLECTOR_API_BASE_URL) {
  let url;
  try {
    url = new URL(requireText(value, "工作台地址"));
  } catch (_error) {
    throw collectorRuntimeError("工作台地址不正确", "collector_runtime_invalid_api_url");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw collectorRuntimeError("工作台地址必须使用 HTTP 或 HTTPS", "collector_runtime_invalid_api_url");
  }
  return url.toString().replace(/\/$/, "");
}

function normalizeSourceScope(input = {}) {
  const connection = input.connection && typeof input.connection === "object"
    ? input.connection
    : input;
  const sourceType = requireText(connection.sourceType, "浏览器连接来源", 30).toLowerCase();
  if (!SUPPORTED_COLLECTOR_SOURCE_TYPES.has(sourceType)) {
    throw collectorRuntimeError("同行采集只支持 Buyin 或罗盘来源", "collector_runtime_invalid_source");
  }
  const connectionId = Number(connection.connectionId);
  return {
    ...(Number.isInteger(connectionId) && connectionId > 0 ? { connectionId } : {}),
    sourceType,
    roomName: requireText(connection.roomName, "浏览器连接标识", 200),
    accountName: requireText(connection.accountName, "浏览器连接账号", 160),
    containerId: requireText(connection.containerId, "浏览器容器", 160),
  };
}

function normalizeCollectorSource(input = {}) {
  const scope = normalizeSourceScope(input);
  return {
    ...scope,
    installationId: requireText(input.installationId, "浏览器安装实例", 160),
    deviceCredential: requireText(input.deviceCredential, "电脑凭据", 256),
    registeredAt: normalizeText(input.registeredAt) || new Date().toISOString(),
  };
}

function sourceKey(source = {}) {
  const scope = normalizeSourceScope(source);
  if (scope.connectionId) return ["connection", scope.connectionId, scope.containerId].join("\u001f");
  return [scope.sourceType, scope.roomName, scope.accountName, scope.containerId].join("\u001f");
}

function serializeSource(source = {}) {
  const scope = normalizeSourceScope(source);
  return {
    ...scope,
    registeredAt: normalizeText(source.registeredAt) || null,
  };
}

function defaultCollectorSourcePath({ agentRoot = defaultBrowserSessionAgentRoot() } = {}) {
  return path.join(agentRoot, "collector-runtime-sources.json");
}

// v1 页面来源和 v2 抖店同行会话必须使用独立文件，避免安装升级时猜测字段含义。
function defaultCollectionSessionPath({ agentRoot = defaultBrowserSessionAgentRoot() } = {}) {
  return path.join(agentRoot, "collector-runtime-sessions.v2.json");
}

function defaultPendingCollectionReportPath({ agentRoot = defaultBrowserSessionAgentRoot() } = {}) {
  return path.join(agentRoot, "collector-runtime-pending-reports.v2.json");
}

function normalizeCollectionSession(input = {}) {
  const verification = input.verification && typeof input.verification === "object" ? input.verification : {};
  const collectionSessionId = Number(input.collectionSessionId);
  const protocolVersion = Number(input.protocolVersion || COLLECTION_SESSION_PROTOCOL_VERSION);
  if (!Number.isInteger(collectionSessionId) || collectionSessionId <= 0) {
    throw collectorRuntimeError("同行采集会话 ID 不正确", "collector_runtime_invalid_session");
  }
  if (protocolVersion !== COLLECTION_SESSION_PROTOCOL_VERSION) {
    throw collectorRuntimeError("同行采集终端需要升级", "SESSION_PROTOCOL_MISMATCH", 409);
  }
  return {
    collectionSessionId,
    label: requireText(input.label, "同行采集会话名称", 120),
    containerId: requireText(input.containerId, "浏览器容器", 160),
    installationId: requireText(input.installationId, "浏览器安装实例", 160),
    deviceCredential: requireText(input.deviceCredential, "电脑凭据", 256),
    protocolVersion,
    verification: {
      verifiedAt: requireText(verification.verifiedAt, "抖店登录验证时间", 80),
      identityFingerprint: normalizeText(verification.identityFingerprint).slice(0, 240) || null,
    },
    validation: {
      state: normalizeCollectionValidationState(input.validation?.state),
      retryNotBefore: normalizeOptionalTimestamp(input.validation?.retryNotBefore),
    },
    registeredAt: normalizeText(input.registeredAt) || new Date().toISOString(),
  };
}

function normalizeCollectionSessionRetirement(input = {}) {
  const collectionSessionId = Number(input.collectionSessionId);
  const protocolVersion = Number(input.protocolVersion || COLLECTION_SESSION_PROTOCOL_VERSION);
  if (!Number.isInteger(collectionSessionId) || collectionSessionId <= 0) {
    throw collectorRuntimeError("同行采集会话 ID 不正确", "collector_runtime_invalid_retirement");
  }
  if (protocolVersion !== COLLECTION_SESSION_PROTOCOL_VERSION) {
    throw collectorRuntimeError("同行采集终端需要升级", "SESSION_PROTOCOL_MISMATCH", 409);
  }
  return {
    collectionSessionId,
    expectedContainerId: requireText(input.expectedContainerId, "待清理浏览器容器", 160),
    installationId: requireText(input.installationId, "浏览器安装实例", 160),
    deviceCredential: requireText(input.deviceCredential, "电脑凭据", 256),
    protocolVersion,
  };
}

function serializeCollectionSession(session = {}) {
  const normalized = normalizeCollectionSession(session);
  return {
    collectionSessionId: normalized.collectionSessionId,
    label: normalized.label,
    containerId: normalized.containerId,
    protocolVersion: normalized.protocolVersion,
    verifiedAt: normalized.verification.verifiedAt,
    validation: normalized.validation,
    registeredAt: normalized.registeredAt,
  };
}

function defaultCollectorProfileLockPath({ agentRoot = defaultBrowserSessionAgentRoot() } = {}) {
  return path.join(agentRoot, "collector-runtime.lock");
}

function defaultIsProcessRunning(processId) {
  if (!Number.isInteger(processId) || processId <= 0) return false;
  try {
    process.kill(processId, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

async function acquireCollectorProfileLock({
  lockPath,
  fileSystem = fsPromises,
  processId = process.pid,
  isProcessRunning = defaultIsProcessRunning,
  now = () => new Date(),
} = {}) {
  const normalizedPath = requireText(lockPath, "运行时锁路径", 600);
  await fileSystem.mkdir(path.dirname(normalizedPath), { recursive: true });
  const contents = JSON.stringify({ processId, startedAt: now().toISOString() }) + "\n";

  async function create() {
    await fileSystem.writeFile(normalizedPath, contents, { encoding: "utf8", flag: "wx" });
  }

  try {
    await create();
  } catch (error) {
    if (error?.code !== "EEXIST") throw error;
    let existing = {};
    try {
      existing = JSON.parse(await fileSystem.readFile(normalizedPath, "utf8"));
    } catch (_error) {
      existing = {};
    }
    if (isProcessRunning(Number(existing.processId))) {
      throw collectorRuntimeError(
        "采集终端已在控制该浏览器 Profile，请关闭已有终端后重试",
        "collector_profile_locked",
        409
      );
    }
    await fileSystem.unlink(normalizedPath);
    await create();
  }

  let released = false;
  return async function releaseCollectorProfileLock() {
    if (released) return;
    released = true;
    try {
      const saved = JSON.parse(await fileSystem.readFile(normalizedPath, "utf8"));
      if (Number(saved.processId) !== Number(processId)) return;
      await fileSystem.unlink(normalizedPath);
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
  };
}

async function readCollectorSources({ sourcePath, fileSystem = fsPromises } = {}) {
  try {
    const parsed = JSON.parse(await fileSystem.readFile(sourcePath, "utf8"));
    const entries = Array.isArray(parsed?.sources) ? parsed.sources : [];
    const sources = new Map();
    for (const item of entries) {
      const source = normalizeCollectorSource(item);
      sources.set(sourceKey(source), source);
    }
    return sources;
  } catch (error) {
    if (error?.code === "ENOENT") return new Map();
    if (error?.name === "SyntaxError" || error?.code === "collector_runtime_invalid_input") {
      throw collectorRuntimeError(
        "采集终端来源配置损坏，请重新在已登录会话中绑定",
        "collector_runtime_sources_invalid"
      );
    }
    throw error;
  }
}

async function writeCollectorSources({ sourcePath, sources, fileSystem = fsPromises } = {}) {
  await fileSystem.mkdir(path.dirname(sourcePath), { recursive: true });
  const contents = JSON.stringify(
    {
      version: 1,
      sources: Array.from(sources.values()),
    },
    null,
    2
  ) + "\n";
  const temporaryPath = `${sourcePath}.tmp`;
  await fileSystem.writeFile(temporaryPath, contents, "utf8");
  await fileSystem.rename(temporaryPath, sourcePath);
}

async function readCollectionSessions({ sessionPath, fileSystem = fsPromises } = {}) {
  try {
    const parsed = JSON.parse(await fileSystem.readFile(sessionPath, "utf8"));
    if (Number(parsed?.version) !== COLLECTION_SESSION_PROTOCOL_VERSION) {
      throw collectorRuntimeError("同行采集会话配置版本不兼容，请重新绑定", "SESSION_PROTOCOL_MISMATCH", 409);
    }
    const entries = Array.isArray(parsed?.sessions) ? parsed.sessions : [];
    const sessions = new Map();
    for (const item of entries) {
      const session = normalizeCollectionSession(item);
      sessions.set(String(session.collectionSessionId), session);
    }
    return sessions;
  } catch (error) {
    if (error?.code === "ENOENT") return new Map();
    if (error?.name === "SyntaxError" || error?.code === "collector_runtime_invalid_session") {
      throw collectorRuntimeError("同行采集会话配置损坏，请重新在已登录会话中绑定", "collector_runtime_sessions_invalid");
    }
    throw error;
  }
}

async function writeCollectionSessions({ sessionPath, sessions, fileSystem = fsPromises } = {}) {
  await fileSystem.mkdir(path.dirname(sessionPath), { recursive: true });
  const contents = JSON.stringify(
    { version: COLLECTION_SESSION_PROTOCOL_VERSION, sessions: Array.from(sessions.values()) },
    null,
    2
  ) + "\n";
  const temporaryPath = `${sessionPath}.tmp`;
  await fileSystem.writeFile(temporaryPath, contents, "utf8");
  await fileSystem.rename(temporaryPath, sessionPath);
}

function pendingCollectionReportKey(report = {}) {
  return [
    Number(report.collectionSessionId),
    Number(report.runId),
    normalizeText(report.claimToken),
  ].join("\u001f");
}

function normalizePendingCollectionReport(input = {}) {
  const runId = Number(input.runId);
  const status = normalizeText(input.status).toLowerCase();
  if (!Number.isInteger(runId) || runId <= 0) {
    throw collectorRuntimeError("待重报同行任务 ID 不正确", "collector_runtime_invalid_pending_report");
  }
  if (!normalizeText(input.claimToken)) {
    throw collectorRuntimeError("待重报同行任务缺少领取凭据", "collector_runtime_invalid_pending_report");
  }
  if (!['succeeded', 'failed', 'login_required', 'retrying'].includes(status)) {
    throw collectorRuntimeError("待重报同行任务状态不正确", "collector_runtime_invalid_pending_report");
  }
  const session = normalizeCollectionSession(input.session);
  return {
    runId,
    collectionSessionId: session.collectionSessionId,
    session,
    claimToken: normalizeText(input.claimToken),
    status,
    resultSnapshot: status === "succeeded" ? asSafeResultSnapshot(input.resultSnapshot) : {},
    evidenceSnapshot: asSafeEvidenceSnapshot(input.evidenceSnapshot),
    capturedAt: input.capturedAt || null,
    errorCode: normalizeText(input.errorCode).slice(0, 80),
    errorMessage: normalizeText(input.errorMessage).slice(0, 1000),
    createdAt: normalizeText(input.createdAt) || new Date().toISOString(),
    retryCount: Math.max(0, Number(input.retryCount) || 0),
    lastError: normalizeText(input.lastError).slice(0, 1000),
  };
}

function serializePendingCollectionReport(report = {}) {
  const normalized = normalizePendingCollectionReport(report);
  return {
    runId: normalized.runId,
    collectionSessionId: normalized.collectionSessionId,
    status: normalized.status,
    createdAt: normalized.createdAt,
    retryCount: normalized.retryCount,
    lastError: normalized.lastError || null,
  };
}

async function readPendingCollectionReports({ pendingReportPath, fileSystem = fsPromises } = {}) {
  try {
    const parsed = JSON.parse(await fileSystem.readFile(pendingReportPath, "utf8"));
    if (Number(parsed?.version) !== PENDING_COLLECTION_REPORT_VERSION) {
      throw collectorRuntimeError("待重报同行任务版本不兼容", "collector_runtime_pending_reports_invalid");
    }
    const reports = new Map();
    for (const item of Array.isArray(parsed?.reports) ? parsed.reports : []) {
      try {
        const report = normalizePendingCollectionReport(item);
        reports.set(pendingCollectionReportKey(report), report);
      } catch (error) {
        // 待重报结果携带旧会话协议时，claim 和会话身份都已不能安全复用。
        // 它只能作为历史残留被忽略，绝不能阻塞本机终端重新启动。
        // 不在启动阶段改写文件，避免旧终端仍退出中时发生 Windows 文件锁冲突。
        if (error?.code === "SESSION_PROTOCOL_MISMATCH") {
          continue;
        }
        throw error;
      }
    }
    return reports;
  } catch (error) {
    if (error?.code === "ENOENT") return new Map();
    if (error?.name === "SyntaxError" || error?.code === "collector_runtime_invalid_pending_report") {
      throw collectorRuntimeError("待重报同行任务文件损坏，请检查采集终端目录", "collector_runtime_pending_reports_invalid");
    }
    throw error;
  }
}

async function writePendingCollectionReports({ pendingReportPath, reports, fileSystem = fsPromises } = {}) {
  await fileSystem.mkdir(path.dirname(pendingReportPath), { recursive: true });
  const contents = JSON.stringify(
    { version: PENDING_COLLECTION_REPORT_VERSION, reports: Array.from(reports.values()) },
    null,
    2
  ) + "\n";
  const temporaryPath = `${pendingReportPath}.tmp`;
  await fileSystem.writeFile(temporaryPath, contents, "utf8");
  await fileSystem.rename(temporaryPath, pendingReportPath);
}

function platformUrlForRun(run = {}) {
  const pageRoute = normalizeText(run.pageRoute || run.page_route).toLowerCase();
  const target = run.targetSnapshot || run.target_snapshot || {};
  const targetKind = normalizeText(target.targetKind || target.target_kind).toLowerCase();
  const douyinAccountId = normalizeText(target.douyinAccountId || target.douyin_account_id);

  if (pageRoute === "buyin" || targetKind === "creator") {
    // 达人号统一进入达人广场搜索，不拿抖音号直接拼详情页 uid。
    // 避免把用户输入的抖音号（可能是昵称/短 ID）误当成 Buyin 内部 uid 打开错误达人。
    return "https://buyin.jinritemai.com/dashboard/servicehall/daren-square";
  }
  if (pageRoute === "compass" || targetKind === "enterprise") {
    return "https://compass.jinritemai.com/shop/chance/rank-talent";
  }
  throw collectorRuntimeError("同行任务缺少可识别的目标类型", "collector_runtime_invalid_run");
}

function platformUrlForSessionValidation() {
  // 终端登录确认只需要一个稳定的抖店入口；不会读取或导出 Cookie。
  return BUYIN_CATEGORY_CATALOG_URL;
}

function platformUrlForIdentityLookup() {
  return "https://compass.jinritemai.com/shop/chance/rank-talent";
}

function platformUrlForCollectionValidationStep(step) {
  if (step === "catalog") return BUYIN_CATEGORY_CATALOG_URL;
  if (step === "capability") return COMPASS_CATEGORY_CAPABILITY_URL;
  throw collectorRuntimeError("同行会话类目验证步骤不正确", "collector_runtime_invalid_validation_step");
}

function isCollectionSessionValidationDue(session = {}, current = new Date()) {
  if (normalizeCollectionValidationState(session.validation?.state) !== "ready") return false;
  const retryNotBefore = Date.parse(session.validation?.retryNotBefore || "");
  if (Number.isFinite(retryNotBefore) && retryNotBefore > current.getTime()) return false;
  const verifiedAt = Date.parse(session.verification?.verifiedAt || "");
  return !Number.isFinite(verifiedAt)
    || current.getTime() - verifiedAt >= COLLECTION_SESSION_VALIDATION_INTERVAL_MS;
}

function serializeTask(task = {}) {
  const run = task.run || {};
  return {
    id: Number(run.id),
    status: normalizeText(run.status),
    triggerType: normalizeText(run.triggerType || run.trigger_type),
    scheduledFor: run.scheduledFor || run.scheduled_for || null,
    target: run.targetSnapshot || run.target_snapshot || {},
    state: normalizeText(task.state),
    startedAt: task.startedAt || null,
    deadlineAt: task.deadlineAt || null,
    errorCode: normalizeText(task.errorCode) || null,
    errorMessage: normalizeText(task.errorMessage) || null,
  };
}

function asSafeResultSnapshot(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw collectorRuntimeError("采集结果必须是对象", "collector_runtime_invalid_result");
  }
  return value;
}

function asSafeEvidenceSnapshot(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

async function readJsonBody(request, maxBytes = 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) throw collectorRuntimeError("本机采集桥接请求过大", "collector_runtime_request_too_large", 413);
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch (_error) {
    throw collectorRuntimeError("本机采集桥接请求不是有效 JSON", "collector_runtime_invalid_json");
  }
}

function sendJson(response, status, body) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  response.end(JSON.stringify(body));
}

function createCollectorRuntimeBridge({ runtime } = {}) {
  if (!runtime) throw new Error("collector runtime bridge requires runtime");
  let server = null;

  async function handle(request, response) {
    try {
      const url = new URL(request.url || "/", "http://127.0.0.1");
      if (request.method === "GET" && url.pathname === "/health") {
        sendJson(response, 200, { data: { status: "ok", runtime: runtime.getStatus() } });
        return;
      }
      if (request.method === "GET" && url.pathname === "/v1/status") {
        sendJson(response, 200, { data: runtime.getStatus() });
        return;
      }
      if (request.method === "POST" && url.pathname === "/v1/sources") {
        sendJson(response, 201, { data: await runtime.registerSource(await readJsonBody(request)) });
        return;
      }
      const collectionRetireMatch = url.pathname.match(/^\/v2\/collection-sessions\/(\d+)\/retire$/);
      if (request.method === "POST" && collectionRetireMatch) {
        sendJson(response, 200, {
          data: await runtime.retireCollectionSession(Number(collectionRetireMatch[1]), await readJsonBody(request)),
        });
        return;
      }
      if (request.method === "POST" && url.pathname === "/v2/terminal-sessions") {
        sendJson(response, 201, { data: await runtime.createTerminalSession(await readJsonBody(request)) });
        return;
      }
      const terminalSessionMatch = url.pathname.match(/^\/v2\/terminal-sessions\/([^/]+)$/);
      if (request.method === "POST" && terminalSessionMatch && url.searchParams.get("action") === "login") {
        sendJson(response, 200, { data: await runtime.startTerminalSessionLogin(decodeURIComponent(terminalSessionMatch[1])) });
        return;
      }
      if (request.method === "POST" && terminalSessionMatch && url.searchParams.get("action") === "open") {
        sendJson(response, 200, { data: await runtime.openTerminalSession(decodeURIComponent(terminalSessionMatch[1])) });
        return;
      }
      if (request.method === "POST" && terminalSessionMatch && url.searchParams.get("action") === "verification") {
        sendJson(response, 200, {
          data: await runtime.reportTerminalSessionVerification(
            decodeURIComponent(terminalSessionMatch[1]),
            await readJsonBody(request)
          ),
        });
        return;
      }
      if (request.method === "PATCH" && terminalSessionMatch) {
        sendJson(response, 200, { data: await runtime.renameTerminalSession(decodeURIComponent(terminalSessionMatch[1]), await readJsonBody(request)) });
        return;
      }
      if (request.method === "DELETE" && terminalSessionMatch) {
        sendJson(response, 200, { data: await runtime.deleteTerminalSession(decodeURIComponent(terminalSessionMatch[1])) });
        return;
      }
      if (request.method === "POST" && url.pathname === "/v2/terminal-session-outbox/flush") {
        const completed = await runtime.flushTerminalSessionOutbox();
        sendJson(response, 200, {
          data: {
            flushedCount: completed.size,
            pendingCount: runtime.getStatus().pendingTerminalSessionOutbox,
          },
        });
        return;
      }
      if (request.method === "POST" && url.pathname === "/v2/collection-tasks/next") {
        sendJson(response, 200, { data: await runtime.takeNextCollectionTask(await readJsonBody(request)) });
        return;
      }
      if (request.method === "POST" && url.pathname === "/v2/identity-lookups/next") {
        sendJson(response, 200, { data: await runtime.takeNextIdentityLookupTask(await readJsonBody(request)) });
        return;
      }
      if (request.method === "POST" && url.pathname === "/v2/collection-sessions/validation/next") {
        sendJson(response, 200, { data: await runtime.takeNextCollectionSessionValidation(await readJsonBody(request)) });
        return;
      }
      if (request.method === "POST" && url.pathname === "/v2/collection-sessions/validation/complete") {
        sendJson(response, 200, { data: await runtime.finishCollectionSessionValidation(await readJsonBody(request)) });
        return;
      }
      const collectionCompleteMatch = url.pathname.match(/^\/v2\/collection-tasks\/(\d+)\/complete$/);
      if (request.method === "POST" && collectionCompleteMatch) {
        sendJson(response, 200, {
          data: await runtime.completeCollectionTask(Number(collectionCompleteMatch[1]), await readJsonBody(request)),
        });
        return;
      }
      const collectionFailMatch = url.pathname.match(/^\/v2\/collection-tasks\/(\d+)\/fail$/);
      if (request.method === "POST" && collectionFailMatch) {
        sendJson(response, 200, {
          data: await runtime.failCollectionTask(Number(collectionFailMatch[1]), await readJsonBody(request)),
        });
        return;
      }
      const identityCompleteMatch = url.pathname.match(/^\/v2\/identity-lookups\/(\d+)\/complete$/);
      if (request.method === "POST" && identityCompleteMatch) {
        sendJson(response, 200, {
          data: await runtime.completeIdentityLookupTask(Number(identityCompleteMatch[1]), await readJsonBody(request)),
        });
        return;
      }
      const identityFailMatch = url.pathname.match(/^\/v2\/identity-lookups\/(\d+)\/fail$/);
      if (request.method === "POST" && identityFailMatch) {
        sendJson(response, 200, {
          data: await runtime.failIdentityLookupTask(Number(identityFailMatch[1]), await readJsonBody(request)),
        });
        return;
      }
      if (request.method === "POST" && url.pathname === "/v1/tasks/next") {
        sendJson(response, 200, { data: await runtime.takeNextTask(await readJsonBody(request)) });
        return;
      }
      const completeMatch = url.pathname.match(/^\/v1\/tasks\/(\d+)\/complete$/);
      if (request.method === "POST" && completeMatch) {
        sendJson(response, 200, {
          data: await runtime.completeTask(Number(completeMatch[1]), await readJsonBody(request)),
        });
        return;
      }
      const failMatch = url.pathname.match(/^\/v1\/tasks\/(\d+)\/fail$/);
      if (request.method === "POST" && failMatch) {
        sendJson(response, 200, {
          data: await runtime.failTask(Number(failMatch[1]), await readJsonBody(request)),
        });
        return;
      }
      sendJson(response, 404, { error: "本机采集桥接接口不存在", errorCode: "collector_runtime_not_found" });
    } catch (error) {
      sendJson(response, error.status || 500, {
        error: error.expose ? error.message : "本机采集终端执行失败",
        errorCode: normalizeText(error.code) || "collector_runtime_failed",
      });
    }
  }

  return {
    async listen(port = DEFAULT_COLLECTOR_BRIDGE_PORT) {
      if (server) {
        const address = server.address();
        return { host: "127.0.0.1", port: address?.port || port };
      }
      server = http.createServer(handle);
      return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, "127.0.0.1", () => {
          server.off("error", reject);
          const address = server.address();
          resolve({ host: "127.0.0.1", port: address?.port || port });
        });
      });
    },
    async close() {
      if (!server) return;
      const active = server;
      server = null;
      await new Promise((resolve, reject) => active.close((error) => (error ? reject(error) : resolve())));
    },
  };
}

function createCollectorRuntime({
  apiBaseUrl = process.env.COLLECTOR_WORKBENCH_URL || DEFAULT_COLLECTOR_API_BASE_URL,
  agentRoot = defaultBrowserSessionAgentRoot(),
  sourcePath = defaultCollectorSourcePath({ agentRoot }),
  collectionSessionPath = defaultCollectionSessionPath({ agentRoot }),
  terminalSessionRegistryPath = defaultTerminalSessionRegistryPath({ agentRoot }),
  pendingCollectionReportPath = defaultPendingCollectionReportPath({ agentRoot }),
  profileLockPath = defaultCollectorProfileLockPath({ agentRoot }),
  browserLauncher = createBrowserSessionLauncher({
    configPath: path.join(agentRoot, "browser-session-containers.json"),
    profileRoot: path.join(agentRoot, "profiles"),
  }),
  fetchImpl = globalThis.fetch,
  fileSystem = fsPromises,
  now = () => new Date(),
  pollIntervalMs = DEFAULT_COLLECTOR_POLL_INTERVAL_MS,
  taskTimeoutMs = DEFAULT_COLLECTOR_TASK_TIMEOUT_MS,
  dispatchConfirmMs = DEFAULT_COLLECTION_DISPATCH_CONFIRM_MS,
  terminalSessionConfirmationMs = TERMINAL_SESSION_CONFIRMATION_MS,
  bridgePort = DEFAULT_COLLECTOR_BRIDGE_PORT,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
  acquireLock = acquireCollectorProfileLock,
  terminalSessionRegistry = null,
  terminalOutboxRetryMs = TERMINAL_OUTBOX_RETRY_MS,
  loadWorkstationIdentity = loadOrCreateBrowserSessionWorkstationIdentity,
  createContainerId = randomUUID,
  onStateChange = () => {},
  // 目标架构 §12.1：v1 source 执行链路默认关闭（任务领取/tab 监听），
  // 仅保留历史可读与迁移/清理能力；需要回滚时设 COMPETITOR_V1_EXECUTION=on。
  v1ExecutionEnabled = String(process.env.COMPETITOR_V1_EXECUTION || "").toLowerCase() === "on",
} = {}) {
  if (typeof fetchImpl !== "function") throw new Error("collector runtime requires fetch");
  if (!browserLauncher || typeof browserLauncher.openContainer !== "function") {
    throw new Error("collector runtime requires browser launcher");
  }
  if (!Number.isFinite(terminalSessionConfirmationMs) || terminalSessionConfirmationMs <= 0) {
    throw new Error("collector runtime requires a positive terminal session confirmation timeout");
  }

  const normalizedApiBaseUrl = normalizeApiBaseUrl(apiBaseUrl);
  const sessionRegistry = terminalSessionRegistry || createTerminalSessionRegistry({
    registryPath: terminalSessionRegistryPath,
    legacySessionPath: collectionSessionPath,
    fileSystem,
    now,
  });
  const executionCoordinator = createCollectionExecutionCoordinator({ registry: sessionRegistry, now });
  const sources = new Map();
  const collectionSessions = new Map();
  const collectionSessionReconciliation = new Map();
  const pendingCollectionReports = new Map();
  const activeTasks = new Map();
  let activeCollectionTask = null;
  let activeIdentityLookupTask = null;
  let activeCollectionValidation = null;
  const activeTerminalConfirmations = new Map();
  const recentTasks = [];
  let started = false;
  let polling = false;
  let pollTimer = null;
  let releaseProfileLock = null;
  let endpoint = null;
  let lastPollAt = null;
  let lastError = null;
  let sessionRegistryLoaded = false;

  function notify() {
    onStateChange(getStatus());
  }

  function pushRecent(task) {
    recentTasks.unshift(serializeTask(task));
    if (recentTasks.length > 20) recentTasks.pop();
  }

  function getStatus() {
    const registryStatus = sessionRegistry.getStatus();
    return {
      status: started ? "running" : "stopped",
      apiBaseUrl: normalizedApiBaseUrl,
      endpoint,
      sources: Array.from(sources.values()).map((source) => ({
        ...serializeSource(source),
        activeTask: activeTasks.has(sourceKey(source))
          ? serializeTask(activeTasks.get(sourceKey(source)))
          : null,
      })),
      collectionSessions: Array.from(collectionSessions.values()).map((session) => ({
        ...serializeCollectionSession(session),
        reconciliation: collectionSessionReconciliation.get(String(session.collectionSessionId)) || null,
        validationTask:
          activeCollectionValidation && Number(activeCollectionValidation.session.collectionSessionId) === Number(session.collectionSessionId)
            ? { state: activeCollectionValidation.state, startedAt: activeCollectionValidation.startedAt }
            : null,
        activeTask:
          activeCollectionTask && Number(activeCollectionTask.session.collectionSessionId) === Number(session.collectionSessionId)
            ? serializeTask(activeCollectionTask)
            : null,
      })),
      activeTasks: [
        ...Array.from(activeTasks.values()).map(serializeTask),
        ...(activeCollectionTask ? [serializeTask(activeCollectionTask)] : []),
        ...(activeIdentityLookupTask ? [{
          id: Number(activeIdentityLookupTask.lookup.id),
          kind: "identity_lookup",
          accountName: activeIdentityLookupTask.lookup.accountName,
          state: activeIdentityLookupTask.state,
          startedAt: activeIdentityLookupTask.startedAt,
          deadlineAt: activeIdentityLookupTask.deadlineAt,
        }] : []),
      ],
      pendingCollectionReports: Array.from(pendingCollectionReports.values()).map(
        serializePendingCollectionReport
      ),
      recentTasks: [...recentTasks],
      lastPollAt,
      lastError,
      sessionRegistryRepairRequired: registryStatus.repairRequired,
      pendingCollectionAttempts: registryStatus.attempts,
      pendingTerminalSessionOutbox: registryStatus.outboxCount,
      terminalSessions: registryStatus.sessions
        .filter((session) => !["retiring", "retired"].includes(session.state))
        .map((session) => ({ ...session, display: toTerminalSessionView(session) })),
    };
  }

  async function request(pathname, { method = "POST", body } = {}) {
    let response;
    try {
      response = await fetchImpl(normalizedApiBaseUrl + pathname, {
        method,
        headers: body ? { "content-type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (_error) {
      throw collectorRuntimeError("工作台不可访问，采集终端将稍后重试", "collector_runtime_api_offline", 503);
    }
    let payload = {};
    try {
      payload = await response.json();
    } catch (_error) {
      throw collectorRuntimeError("工作台返回内容无效", "collector_runtime_api_invalid", 502);
    }
    if (!response.ok) {
      throw collectorRuntimeError(
        normalizeText(payload.error) || "工作台拒绝采集终端请求",
        normalizeText(payload.code) || "collector_runtime_api_rejected",
        response.status
      );
    }
    return payload.data;
  }

  function requestContext(source) {
    return {
      installationId: source.installationId,
      deviceCredential: source.deviceCredential,
      connection: {
        ...(source.connectionId ? { connectionId: source.connectionId } : {}),
        sourceType: source.sourceType,
        roomName: source.roomName,
        accountName: source.accountName,
        containerId: source.containerId,
      },
    };
  }

  function collectionSessionRequestContext(session) {
    return {
      installationId: session.installationId,
      deviceCredential: session.deviceCredential,
      containerId: session.containerId,
      collectionSessionId: session.collectionSessionId,
      protocolVersion: session.protocolVersion,
    };
  }

  async function persistSources() {
    await writeCollectorSources({ sourcePath, sources, fileSystem });
  }

  async function persistCollectionSessions() {
    await ensureSessionRegistryLoaded();
    // collectionSessions 是兼容期的执行读取视图，不是本机会话目录。
    // 禁止整表 replace：它会在旧会话验证/回传时删掉刚由终端创建、尚未
    // 进入旧视图的新会话。注册表只接受按 containerId 的单条更新。
    for (const session of collectionSessions.values()) {
      if (session.terminalOwned) continue;
      await sessionRegistry.upsertSession({
        ...session,
        id: session.containerId,
        remoteSessionId: session.collectionSessionId,
        platform: "doudian",
        state: session.validation?.state === "needs_login" ? "needs_login" : "ready",
        verifiedAt: session.verification?.verifiedAt,
        createdAt: session.registeredAt,
        updatedAt: now().toISOString(),
      });
    }
  }

  function terminalContainerProjectionPayload(session) {
    return {
      deviceId: session.installationId,
      deviceCredential: session.deviceCredential,
      container: {
        id: session.containerId,
        label: session.label,
        mode: "isolated",
      },
    };
  }

  function terminalSessionProjectionPayload(session) {
    return {
      deviceId: session.installationId,
      deviceCredential: session.deviceCredential,
      containerId: session.containerId,
      label: session.label,
      state: session.state,
      verifiedAt: session.verifiedAt || undefined,
      protocolVersion: COLLECTION_SESSION_PROTOCOL_VERSION,
    };
  }

  async function ensureSessionRegistryLoaded() {
    if (sessionRegistryLoaded) return;
    const status = await sessionRegistry.load();
    sessionRegistryLoaded = true;
    if (status.repairRequired) {
      throw collectorRuntimeError(status.repairRequired.message, status.repairRequired.code, 409);
    }
    hydrateCollectionSessionsFromRegistry();
  }

  function hydrateCollectionSessionsFromRegistry() {
    for (const stored of sessionRegistry.listExecutionSessions()) {
      const session = collectionSessionFromTerminalSession(stored);
      if (session) collectionSessions.set(String(session.collectionSessionId), session);
    }
  }

  async function enqueueLegacyReadyTerminalSessionProjections() {
    const pendingUpsertContainers = new Set(
      sessionRegistry.listOutbox()
        .filter((item) => item.operation === "upsert")
        .map((item) => item.containerId)
    );
    for (const session of sessionRegistry.listExecutionSessions()) {
      // 旧终端曾经只落本机 ready 状态，没有为服务端创建同行会话。
      // 仅补投影已经确认过登录的会话；created/verifying 必须继续等待正常登录流程。
      if (
        session.remoteSessionId ||
        pendingUpsertContainers.has(session.containerId) ||
        !["ready", "needs_login"].includes(session.state)
      ) {
        continue;
      }
      await sessionRegistry.setSessionState(session.containerId, session.state, {
        outbox: {
          operation: "upsert",
          payload: terminalSessionProjectionPayload(session),
        },
      });
    }
  }

  function collectionSessionFromTerminalSession(stored) {
    if (!stored?.remoteSessionId || ["retiring", "retired"].includes(stored.state)) return null;
    const validationState = stored.state === "ready" ? "ready" : "needs_login";
    return {
      ...normalizeCollectionSession({
        ...stored,
        collectionSessionId: stored.remoteSessionId,
        registeredAt: stored.createdAt,
        verification: { verifiedAt: stored.verifiedAt || stored.updatedAt || stored.createdAt },
        validation: { state: validationState },
      }),
      // 仅内存执行视图；禁止任何兼容持久化路径把它反写成另一份本机会话。
      terminalOwned: true,
    };
  }

  function refreshTerminalCollectionSession(containerId) {
    const stored = sessionRegistry.getExecutionSessionByContainer(containerId);
    if (!stored) return null;
    for (const [key, session] of collectionSessions) {
      if (session.terminalOwned && session.containerId === stored.containerId) collectionSessions.delete(key);
    }
    const session = collectionSessionFromTerminalSession(stored);
    if (session) collectionSessions.set(String(session.collectionSessionId), session);
    return session;
  }

  async function persistPendingCollectionReports() {
    await writePendingCollectionReports({
      pendingReportPath: pendingCollectionReportPath,
      reports: pendingCollectionReports,
      fileSystem,
    });
  }

  async function expireTimedOutTasks() {
    const currentTime = now().getTime();
    const timedOut = Array.from(activeTasks.values()).filter(
      (task) => task.deadlineAt && Date.parse(task.deadlineAt) <= currentTime
    );
    for (const task of timedOut) {
      await failTask(Number(task.run.id), {
        status: "failed",
        errorCode: "timeout",
        errorMessage: "采集终端等待页面采集结果超时",
      });
    }
    if (
      activeCollectionTask?.deadlineAt &&
      Date.parse(activeCollectionTask.deadlineAt) <= currentTime
    ) {
      await failCollectionTask(Number(activeCollectionTask.run.id), {
        status: "retrying",
        errorCode: "RUNTIME_UNAVAILABLE",
        errorMessage: "采集终端等待页面采集结果超时",
      });
    }
    if (
      activeCollectionValidation?.deadlineAt &&
      Date.parse(activeCollectionValidation.deadlineAt) <= currentTime
    ) {
      await finishCollectionSessionValidation({
        state: "failed",
        errorCode: "VALIDATION_EXECUTOR_UNAVAILABLE",
        errorMessage: "会话验证页面未被采集插件确认，稍后再试",
        attemptId: activeCollectionValidation.attempt.id,
        revision: activeCollectionValidation.attempt.revision,
      });
    }
    if (activeIdentityLookupTask?.deadlineAt && Date.parse(activeIdentityLookupTask.deadlineAt) <= currentTime) {
      await failIdentityLookupTask(Number(activeIdentityLookupTask.lookup.id), {
        errorCode: "IDENTITY_LOOKUP_TIMEOUT",
        errorMessage: "采集终端等待罗盘候选查询结果超时",
      });
    }
    for (const task of Array.from(activeTerminalConfirmations.values())) {
      if (Date.parse(task.deadlineAt) > currentTime) continue;
      await finishTerminalSessionConfirmation(task, {
        attemptId: task.attempt.id,
        revision: task.attempt.revision,
        evidence: "unknown",
        errorCode: "terminal_session_confirmation_timeout",
      });
    }
  }

  // ===== 本机管理器：执行器分派确认与恢复 =====
  // 终端是任务的负责人：领取后必须确认执行器（插件）在时限内接入；
  // 超时先重开执行环境一次，仍无响应立即快速失败，不再干等总任务超时。
  // 这里是执行器接口的接缝：插件执行器走桥接领取，未来 CDP 执行器复用同一确认机制。

  function clearDispatchConfirm(task) {
    if (task?.dispatch?.timer) clearTimeout(task.dispatch.timer);
    if (task?.dispatch) task.dispatch.timer = null;
  }

  function armDispatchConfirm(task) {
    clearDispatchConfirm(task);
    task.dispatch.timer = setTimeout(() => {
      void onDispatchConfirmTimeout(task).catch((error) => {
        // 兜底失败也必须可见：上报失败写入终端状态，等待 12 分钟总超时清扫。
        lastError = {
          code: "dispatch_confirm_failed",
          message: normalizeText(error?.message) || "分派确认处理失败",
          at: now().toISOString(),
        };
        notify();
      });
    }, dispatchConfirmMs);
    if (typeof task.dispatch.timer.unref === "function") task.dispatch.timer.unref();
  }

  async function onDispatchConfirmTimeout(task) {
    if (activeCollectionTask !== task || task.state !== "ready") return;
    if ((task.dispatch?.recoveries ?? 0) > 0) {
      task.dispatch.recoveries -= 1;
      try {
        await browserLauncher.openContainer({
          containerId: task.session.containerId,
          url: platformUrlForRun(task.run),
        });
        armDispatchConfirm(task);
        return;
      } catch (_error) {
        // 重开失败直接落入快速失败。
      }
    }
    await failCollectionTask(Number(task.run.id), {
      status: "retrying",
      errorCode: "EXECUTOR_UNAVAILABLE",
      errorMessage: "采集插件未在时限内接入（窗口被关闭或插件未运行），重开执行环境后仍无响应",
    });
  }

  async function reportCollectionProgress(task, progress, executorInfo = {}) {
    const claimToken = normalizeText(task?.run?.claimToken || task?.run?.claim_token);
    if (!claimToken) return;
    try {
      await request(`/api/competitors/collection/runs/${Number(task.run.id)}/progress`, {
        body: {
          ...collectionSessionRequestContext(task.session),
          claimToken,
          progress,
          executorInfo,
        },
      });
    } catch (_error) {
      // 进度回报是观测旁路，失败绝不影响采集主流程。
    }
  }

  async function sendCollectionReport(report) {
    const context = collectionSessionRequestContext(report.session);
    if (report.status === "succeeded") {
      return request(`/api/competitors/collection/runs/${report.runId}/complete`, {
        body: {
          ...context,
          claimToken: report.claimToken,
          resultSnapshot: report.resultSnapshot,
          evidenceSnapshot: report.evidenceSnapshot,
          capturedAt: report.capturedAt || now().toISOString(),
        },
      });
    }
    return request(`/api/competitors/collection/runs/${report.runId}/fail`, {
      body: {
        ...context,
        claimToken: report.claimToken,
        status: report.status,
        errorCode: report.errorCode,
        errorMessage: report.errorMessage,
      },
    });
  }

  function shouldValidateSessionAfterRun(report) {
    return report?.status === "login_required" && normalizeText(report?.errorCode).toUpperCase() === "SESSION_AUTH_EXPIRED";
  }

  function isOrphanedCollectionReport(report, error) {
    // 会话已退役后，旧任务报告无法再被服务端归属；继续重报只会永久阻塞终端轮询。
    return Number(error?.status) === 404
      && /抖店同行采集会话不存在/.test(normalizeText(error?.message))
      && Number(report?.collectionSessionId) > 0;
  }

  async function flushPendingCollectionReports() {
    let allReported = true;
    let changed = false;
    for (const [key, report] of pendingCollectionReports) {
      try {
        await sendCollectionReport(report);
        pendingCollectionReports.delete(key);
        if (shouldValidateSessionAfterRun(report)) await dispatchCollectionSessionValidation(report.session);
        changed = true;
      } catch (error) {
        if (isOrphanedCollectionReport(report, error)) {
          pendingCollectionReports.delete(key);
          changed = true;
          continue;
        }
        allReported = false;
        report.retryCount += 1;
        report.lastError = normalizeText(error?.message) || "同行采集结果上报失败";
        changed = true;
        lastError = {
          code: "collection_report_pending",
          message: report.lastError,
          at: now().toISOString(),
        };
      }
    }
    if (!pendingCollectionReports.size && lastError?.code === "collection_report_pending") {
      lastError = null;
    }
    if (changed) await persistPendingCollectionReports();
    return allReported;
  }

  async function flushTerminalSessionOutbox() {
    await ensureSessionRegistryLoaded();
    const completed = new Map();
    const blockedContainers = new Set();
    for (const item of sessionRegistry.listOutbox()) {
      // 同一容器必须按写入顺序重放；但一个已删除容器的 tombstone 不能阻塞
      // 另一独立会话的首次投影，否则本机已登录状态永远无法同步到工作台。
      if (blockedContainers.has(item.containerId)) continue;
      const retryNotBefore = Date.parse(item.retryNotBefore || "");
      if (Number.isFinite(retryNotBefore) && retryNotBefore > now().getTime()) {
        blockedContainers.add(item.containerId);
        continue;
      }
      try {
        if (item.operation === "projection") {
          const result = await request("/api/browser-sessions/terminal-containers/project", {
            body: item.payload,
          });
          await sessionRegistry.acknowledgeOutbox(item.id);
          completed.set(item.id, result);
          continue;
        }
        if (item.operation === "upsert") {
          const result = await request("/api/competitors/collection/terminal/sessions/project", {
            body: {
              ...item.payload,
              containerId: item.containerId,
              revision: item.revision,
            },
          });
          const remoteSessionId = Number(result?.id);
          const acknowledged = await sessionRegistry.acknowledgeSessionProjection({
            containerId: item.containerId,
            outboxId: item.id,
            remoteSessionId,
          });
          if (!acknowledged) {
            throw collectorRuntimeError("本机会话已变更，拒绝写入过期的远端会话回执", "collector_runtime_stale_terminal_projection", 409);
          }
          refreshTerminalCollectionSession(item.containerId);
          completed.set(item.id, result);
          continue;
        }
        if (item.operation !== "retire") break;
        const retirement = normalizeCollectionSessionRetirement({
          ...item.payload,
          // 旧 v2 tombstone 的职责仍然只是退役本机已删除的容器；不能因为
          // 终端已升级而永久卡在“采集器需要升级”。发送时统一到当前协议。
          protocolVersion: COLLECTION_SESSION_PROTOCOL_VERSION,
          collectionSessionId: item.payload?.remoteSessionId,
          expectedContainerId: item.containerId,
        });
        let result;
        try {
          result = await request(`/api/competitors/collection/sessions/${retirement.collectionSessionId}/retire`, {
            body: retirement,
          });
        } catch (error) {
          // 删除是幂等终结操作：远端记录已被清理时，当前 tombstone 的目标已经达成。
          // 不能把 404 留在 outbox 中无限重试并永久显示“正在回收”。
          if (Number(error?.status) !== 404) throw error;
          result = { outcome: "already_absent" };
        }
        await sessionRegistry.finalizeRetirement({ containerId: item.containerId, outboxId: item.id });
        collectionSessionReconciliation.delete(String(retirement.collectionSessionId));
        completed.set(item.id, result);
      } catch (error) {
        const errorMessage = normalizeText(error?.message) || "缺失容器退役确认失败";
        await sessionRegistry.markOutboxFailed(item.id, {
          retryNotBefore: new Date(now().getTime() + terminalOutboxRetryMs).toISOString(),
          errorMessage,
        });
        lastError = {
          code: normalizeText(error?.code) || "terminal_session_outbox_pending",
          message: errorMessage,
          at: now().toISOString(),
        };
        blockedContainers.add(item.containerId);
      }
    }
    return completed;
  }

  async function requireTerminalSession(containerId) {
    await ensureSessionRegistryLoaded();
    const session = sessionRegistry.getExecutionSessionByContainer(requireText(containerId, "浏览器容器", 160));
    if (!session) throw collectorRuntimeError("本机会话不存在", "collector_runtime_terminal_session_missing", 404);
    if (["retiring", "retired"].includes(session.state)) {
      throw collectorRuntimeError("本机会话正在回收，不能继续操作", "collector_runtime_terminal_session_retiring", 409);
    }
    return session;
  }

  function terminalConfirmationMatches(task, input = {}) {
    return task
      && normalizeText(input.attemptId) === task.attempt.id
      && Number(input.revision) === Number(task.attempt.revision);
  }

  function terminalSessionIsBusy(containerId) {
    return activeTerminalConfirmations.has(containerId)
      || activeCollectionValidation?.session?.containerId === containerId
      || activeCollectionTask?.session?.containerId === containerId
      || Array.from(activeTasks.values()).some((task) => task?.source?.containerId === containerId);
  }

  function terminalPageEvidence(input = {}) {
    const evidence = normalizeText(input.evidence).toLowerCase();
    if (evidence === "login_page") return { kind: "login_page", nextState: "needs_login" };
    if (evidence === "ready_page") return { kind: "ready_page", nextState: "ready" };
    return { kind: "unknown", nextState: null };
  }

  async function beginTerminalSessionConfirmation(session, { open = true } = {}) {
    const active = activeTerminalConfirmations.get(session.containerId);
    if (active && Date.parse(active.deadlineAt) > now().getTime()) return active;
    if (active) activeTerminalConfirmations.delete(session.containerId);
    const attempt = await executionCoordinator.issue({
      containerId: session.containerId,
      kind: "terminal_login_confirmation",
      sessionState: "verifying",
      attemptTtlMs: terminalSessionConfirmationMs,
    });
    const task = {
      session: { ...session },
      attempt,
      state: "opening",
      startedAt: now().toISOString(),
      deadlineAt: attempt.expiresAt,
    };
    activeTerminalConfirmations.set(session.containerId, task);
    await sessionRegistry.setSessionConfirmation(session.containerId, {
      phase: "confirming",
      previousState: session.state,
      lastErrorCode: "",
    });
    if (!open) return task;
    try {
      await browserLauncher.openContainer({
        containerId: session.containerId,
        url: platformUrlForSessionValidation(),
        terminalSessionBootstrap: true,
      });
      task.state = "ready";
      await executionCoordinator.dispatch({ attemptId: attempt.id, revision: attempt.revision });
      notify();
      return task;
    } catch (error) {
      activeTerminalConfirmations.delete(session.containerId);
      await executionCoordinator.finalize({ attemptId: attempt.id, revision: attempt.revision });
      await sessionRegistry.setSessionState(session.containerId, session.state);
      await sessionRegistry.setSessionConfirmation(session.containerId, {
        phase: "unconfirmed",
        previousState: session.state,
        lastErrorCode: normalizeText(error?.code) || "terminal_session_open_failed",
      });
      notify();
      throw error;
    }
  }

  async function finishTerminalSessionConfirmation(task, input = {}) {
    if (!terminalConfirmationMatches(task, input)) {
      return { accepted: false, reason: "stale" };
    }
    const evidence = terminalPageEvidence(input);
    const previousState = task.loginPageSeen ? "needs_login" : task.session.state;
    if (evidence.kind === "login_page") {
      task.loginPageSeen = true;
      const current = await requireTerminalSession(task.session.containerId);
      await sessionRegistry.setSessionState(current.containerId, "needs_login", {
        outbox: {
          operation: "upsert",
          payload: terminalSessionProjectionPayload({ ...current, state: "needs_login" }),
        },
      });
      await sessionRegistry.setSessionConfirmation(current.containerId, {
        phase: "confirming",
        previousState,
        lastErrorCode: "",
      });
      await sessionRegistry.setSessionCategoryConfirmation(current.containerId, {
        state: "unconfirmed",
        lastErrorCode: "SESSION_AUTH_EXPIRED",
      });
      // 用户已经看到真实登录页时，Web 也要立即进入相同状态；不能等待下一轮调度轮询。
      await flushTerminalSessionOutbox();
      notify();
      return { accepted: true, state: "needs_login", waitingForLogin: true };
    }
    activeTerminalConfirmations.delete(task.session.containerId);
    await executionCoordinator.finalize({ attemptId: task.attempt.id, revision: task.attempt.revision });
    if (!evidence.nextState) {
      await sessionRegistry.setSessionState(task.session.containerId, previousState);
      await sessionRegistry.setSessionConfirmation(task.session.containerId, {
        phase: "unconfirmed",
        previousState,
        lastErrorCode: normalizeText(input.errorCode) || "terminal_session_unconfirmed",
      });
      notify();
      return { accepted: true, state: "unconfirmed" };
    }
    const current = await requireTerminalSession(task.session.containerId);
    const verifiedAt = evidence.nextState === "ready" ? now().toISOString() : current.verifiedAt;
    await sessionRegistry.setSessionState(current.containerId, evidence.nextState, {
      verifiedAt,
      outbox: {
        operation: "upsert",
        payload: terminalSessionProjectionPayload({ ...current, state: evidence.nextState, verifiedAt }),
      },
    });
    await sessionRegistry.setSessionConfirmation(current.containerId, { phase: "idle" });
    if (evidence.nextState === "ready") {
      // 重新登录后店铺身份可能已切换，旧的罗盘类目确认不能继续冒充当前能力。
      await sessionRegistry.setSessionCategoryConfirmation(current.containerId, { state: "unconfirmed", lastErrorCode: "" });
    }
    const projected = refreshTerminalCollectionSession(current.containerId);
    // 登录确认是用户直接触发的状态变化，必须在本次回传内投影到 Web。
    // outbox 失败仍会保留并由后续轮询重试，不让本机已确认状态回滚。
    await flushTerminalSessionOutbox();
    notify();
    return {
      accepted: true,
      state: evidence.nextState,
      session: projected ? serializeCollectionSession(projected) : null,
    };
  }

  async function createTerminalSession(input = {}) {
    await ensureSessionRegistryLoaded();
    if (typeof browserLauncher.createContainer !== "function") {
      throw collectorRuntimeError("采集终端缺少创建浏览器容器能力", "collector_runtime_launcher_unsupported", 503);
    }
    const label = normalizeText(input.label) || nextDefaultTerminalSessionLabel(sessionRegistry.listSessions());
    const identity = await loadWorkstationIdentity();
    const containerId = String(createContainerId() || "").trim();
    if (!containerId) throw collectorRuntimeError("无法生成浏览器容器 ID", "collector_runtime_container_id_failed", 500);
    await browserLauncher.createContainer({ id: containerId, label, mode: "isolated" });
    try {
      const created = await sessionRegistry.upsertSession({
        id: containerId,
        containerId,
        platform: "doudian",
        label,
        installationId: identity.id,
        deviceCredential: identity.credential,
        remoteSessionId: null,
        state: "created",
      }, {
        outbox: {
          operation: "projection",
          payload: terminalContainerProjectionPayload({
            containerId,
            label,
            installationId: identity.id,
            deviceCredential: identity.credential,
          }),
        },
      });
      notify();
      return created;
    } catch (error) {
      if (typeof browserLauncher.deleteContainer === "function") {
        await browserLauncher.deleteContainer(containerId).catch(() => {});
      }
      throw error;
    }
  }

  async function startTerminalSessionLogin(containerId) {
    const session = await requireTerminalSession(containerId);
    if (typeof browserLauncher.openContainer !== "function") {
      throw collectorRuntimeError("采集终端缺少打开浏览器容器能力", "collector_runtime_launcher_unsupported", 503);
    }
    if (session.deletion?.phase === "deleting") {
      throw collectorRuntimeError("本机会话正在删除，不能启动登录", "collector_runtime_terminal_session_deleting", 409);
    }
    await beginTerminalSessionConfirmation(session);
    return sessionRegistry.listSessions().find((item) => item.containerId === session.containerId) || null;
  }

  async function reportTerminalSessionVerification(containerId, input = {}) {
    const session = await requireTerminalSession(containerId);
    const task = activeTerminalConfirmations.get(session.containerId);
    if (!task) return { accepted: false, reason: "no_active_confirmation" };
    return finishTerminalSessionConfirmation(task, input);
  }

  async function openTerminalSession(containerId) {
    const session = await requireTerminalSession(containerId);
    await browserLauncher.openContainer({
      containerId: session.containerId,
      url: platformUrlForSessionValidation(),
      terminalSessionBootstrap: true,
    });
    return sessionRegistry.listSessions().find((item) => item.containerId === session.containerId) || null;
  }

  async function startTerminalSessionCategoryConfirmation(containerId) {
    const terminalSession = await requireTerminalSession(containerId);
    if (terminalSession.state !== "ready") {
      throw collectorRuntimeError("请先完成抖店登录确认，再确认可采集类目", "collector_runtime_terminal_session_not_ready", 409);
    }
    if (terminalSessionIsBusy(terminalSession.containerId)) {
      throw collectorRuntimeError("会话正在处理，暂时不能确认类目", "collector_runtime_terminal_session_busy", 409);
    }
    // 新会话必须先取得服务端投影 ID；不让用户在终端与 Web 两边猜状态。
    await flushTerminalSessionOutbox();
    const current = await requireTerminalSession(terminalSession.containerId);
    if (!current.remoteSessionId) {
      throw collectorRuntimeError("会话正在登记到工作台，请稍后刷新后重试", "collector_runtime_terminal_session_unprojected", 409);
    }
    const session = collectionSessionFromTerminalSession(current);
    const catalog = await request("/api/competitors/collection/platform-category-catalog", { method: "GET" });
    await sessionRegistry.setSessionCategoryConfirmation(current.containerId, { state: "confirming", lastErrorCode: "" });
    notify();
    return dispatchCollectionSessionValidation(session, {
      phase: catalog?.available ? "capability" : "catalog",
      background: false,
      closeAfterSuccess: false,
    });
  }

  async function renameTerminalSession(containerId, input = {}) {
    const session = await requireTerminalSession(containerId);
    const label = requireText(input.label, "会话名称", 120);
    const renamed = await sessionRegistry.renameSession(containerId, label, {
      outbox: {
        operation: "upsert",
        payload: terminalSessionProjectionPayload({ ...session, label }),
      },
    });
    notify();
    return renamed;
  }

  async function deleteTerminalSession(containerId) {
    const session = await requireTerminalSession(containerId);
    if (typeof browserLauncher.deleteContainer !== "function") {
      throw collectorRuntimeError("采集终端缺少删除浏览器容器能力", "collector_runtime_launcher_unsupported", 503);
    }
    if (terminalSessionIsBusy(session.containerId)) {
      throw collectorRuntimeError("会话正在确认或采集，暂时不能删除", "collector_runtime_terminal_session_busy", 409);
    }
    await sessionRegistry.setSessionDeletion(session.containerId, { phase: "deleting" });
    notify();
    let deleted;
    try {
      deleted = await browserLauncher.deleteContainer(session.containerId);
    } catch (error) {
      await sessionRegistry.setSessionDeletion(session.containerId, {
        phase: "failed",
        lastErrorCode: normalizeText(error?.code) || "terminal_session_delete_failed",
      });
      notify();
      throw error;
    }
    if (session.remoteSessionId) {
      const retirement = await sessionRegistry.retireSession(session.containerId, {
        expectedContainerId: session.containerId,
        installationId: session.installationId,
        deviceCredential: session.deviceCredential,
        protocolVersion: COLLECTION_SESSION_PROTOCOL_VERSION,
      });
      collectionSessions.delete(String(session.remoteSessionId));
      collectionSessionReconciliation.set(String(session.remoteSessionId), {
        state: "retirement_queued",
        detectedAt: now().toISOString(),
        errorMessage: "",
      });
      notify();
      const completed = await flushTerminalSessionOutbox();
      return { ...deleted, retirementPending: !completed.has(retirement.outboxItem.id) };
    }
    await sessionRegistry.discardUnregisteredSession(session.containerId);
    notify();
    return deleted;
  }

  async function dispatchCollectionSessionValidation(session, {
    phase = "catalog",
    background = true,
    closeAfterSuccess = true,
  } = {}) {
    if (activeCollectionValidation || activeCollectionTask || activeTasks.size) return null;
    await ensureSessionRegistryLoaded();
    const attempt = await executionCoordinator.issue({
      containerId: session.containerId,
      remoteSessionId: session.collectionSessionId,
      kind: "validation",
      attemptTtlMs: terminalSessionConfirmationMs,
    });
    const task = {
      session,
      attempt,
      phase,
      categoryEvidence: {},
      state: "opening",
      background,
      closeAfterSuccess,
      startedAt: now().toISOString(),
      deadlineAt: attempt.expiresAt,
    };
    activeCollectionValidation = task;
    notify();
    try {
      await browserLauncher.openContainer({
        containerId: session.containerId,
        url: platformUrlForCollectionValidationStep(task.phase),
        background: task.background,
        terminalSessionBootstrap: true,
      });
      task.state = "ready";
      notify();
      return {
        collectionSessionId: session.collectionSessionId,
        state: task.state,
        phase: task.phase,
        attemptId: attempt.id,
        revision: attempt.revision,
      };
    } catch (error) {
      await finishCollectionSessionValidation({
        state: "failed",
        errorCode: "VALIDATION_RUNTIME_UNAVAILABLE",
        errorMessage: normalizeText(error?.message) || "无法打开抖店会话进行验证",
      });
      return null;
    }
  }

  async function takeNextCollectionSessionValidation(input = {}) {
    const requestedContainerId = normalizeText(input.containerId);
    const reportedProtocol = Number(input.protocolVersion);
    if (Number.isFinite(reportedProtocol) && reportedProtocol !== COLLECTION_SESSION_PROTOCOL_VERSION) {
      throw collectorRuntimeError(
        `采集插件协议版本 v${reportedProtocol} 与终端要求的 v${COLLECTION_SESSION_PROTOCOL_VERSION} 不符，请升级采集插件后重试`,
        "SESSION_PROTOCOL_MISMATCH",
        409
      );
    }
    const terminalTask = activeTerminalConfirmations.get(requestedContainerId);
    if (terminalTask && ["ready", "validating"].includes(terminalTask.state)) {
      if (terminalTask.state === "ready") {
        const accepted = await executionCoordinator.accept({
          attemptId: terminalTask.attempt.id,
          revision: terminalTask.attempt.revision,
        });
        if (!accepted.accepted) return null;
        terminalTask.state = "validating";
      }
      notify();
      return {
        containerId: terminalTask.session.containerId,
        state: "validating",
        kind: "terminal_login_confirmation",
        closeAfterSuccess: false,
        attemptId: terminalTask.attempt.id,
        revision: terminalTask.attempt.revision,
      };
    }
    const task = activeCollectionValidation;
    if (!task || task.state !== "ready") return null;
    const requestedSessionId = Number(input.collectionSessionId);
    if (
      (Number.isInteger(requestedSessionId) && requestedSessionId !== Number(task.session.collectionSessionId)) ||
      (requestedContainerId && requestedContainerId !== task.session.containerId)
    ) return null;
    const requestedPageRoute = normalizeText(input.pageRoute).toLowerCase();
    const expectedPageRoute = task.phase === "catalog" ? "buyin" : "compass";
    if (requestedPageRoute && requestedPageRoute !== expectedPageRoute) return null;
    task.state = "validating";
    const accepted = await executionCoordinator.accept({
      attemptId: task.attempt.id,
      revision: task.attempt.revision,
    });
    if (!accepted.accepted) return null;
    notify();
    return {
      collectionSessionId: task.session.collectionSessionId,
      containerId: task.session.containerId,
      state: task.state,
      kind: "collection_session_category_validation",
      validationStep: task.phase,
      closeAfterSuccess: task.closeAfterSuccess,
      attemptId: task.attempt.id,
      revision: task.attempt.revision,
    };
  }

  async function openCollectionSessionCapabilityValidation(task) {
    const attempt = await executionCoordinator.issue({
      containerId: task.session.containerId,
      remoteSessionId: task.session.collectionSessionId,
      kind: "validation",
      attemptTtlMs: terminalSessionConfirmationMs,
    });
    task.attempt = attempt;
    task.phase = "capability";
    task.state = "opening";
    task.deadlineAt = attempt.expiresAt;
    try {
      await browserLauncher.openContainer({
        containerId: task.session.containerId,
        url: platformUrlForCollectionValidationStep(task.phase),
        background: task.background,
        terminalSessionBootstrap: true,
      });
      task.state = "ready";
      notify();
      return true;
    } catch (error) {
      await finishCollectionSessionValidation({
        state: "failed",
        errorCode: "VALIDATION_RUNTIME_UNAVAILABLE",
        errorMessage: normalizeText(error?.message) || "无法打开电商罗盘确认店铺类目范围",
        attemptId: attempt.id,
        revision: attempt.revision,
      });
      return false;
    }
  }

  async function finishCollectionSessionValidation({ state, errorCode = "", errorMessage = "", attemptId, revision, evidence, categoryEvidence } = {}) {
    const terminalTask = activeTerminalConfirmations.get(
      Array.from(activeTerminalConfirmations.values()).find((task) => (
        normalizeText(attemptId) === task.attempt.id && Number(revision) === Number(task.attempt.revision)
      ))?.session.containerId || ""
    );
    if (terminalTask) {
      return finishTerminalSessionConfirmation(terminalTask, { attemptId, revision, evidence, errorCode, errorMessage, state });
    }
    const task = activeCollectionValidation;
    if (!task) return null;
    if (!terminalConfirmationMatches(task, { attemptId, revision })) return { accepted: false, reason: "stale" };
    const normalizedState = evidence === "ready_page"
      ? "ready"
      : evidence === "login_page"
        ? "needs_login"
        : evidence === "unknown"
          ? "failed"
          : normalizeCollectionValidationState(state, "failed");
    const session = task.session;
    try {
      await executionCoordinator.finalize({
        attemptId: task.attempt.id,
        revision: task.attempt.revision,
      });
      // 远端以终端会话 revision 做幂等栅栏；attempt.revision 只在本次执行
      // 租约内递增，二者不能混用。否则会话已经投影到较新 revision 时，
      // 服务端会把类目确认误判为旧消息，而终端仍会把 HTTP 200 当作成功。
      const currentTerminalSession = await requireTerminalSession(session.containerId);
      const terminalRevision = currentTerminalSession.revision;
      if (normalizedState === "ready" && task.phase === "catalog") {
        if (categoryEvidence?.kind !== "catalog" || !categoryEvidence.catalogSnapshot) {
          throw collectorRuntimeError("精选联盟类目目录读取失败", "CATEGORY_CATALOG_UNAVAILABLE");
        }
        // 目录是全平台公共数据，先单独落库。这样罗盘下一页暂未渲染或读取失败时，
        // 已成功取得的完整目录不会跟着整次确认一起丢失。
        const reported = await request(`/api/competitors/collection/sessions/${Number(session.collectionSessionId)}/validation`, {
          body: {
            ...collectionSessionRequestContext(session),
            terminalRevision,
            confirmationAttemptId: task.attempt.id,
            loginEvidence: { state: "ready", evidence: evidence || "ready_page" },
            catalogSnapshot: categoryEvidence.catalogSnapshot,
          },
        });
        if (reported?.confirmation?.outcome === "stale") {
          throw collectorRuntimeError("工作台拒绝了过期的类目目录确认，请重新确认可采集类目", "CATEGORY_CONFIRMATION_STALE", 409);
        }
        task.categoryEvidence = {};
        const opened = await openCollectionSessionCapabilityValidation(task);
        return {
          collectionSessionId: session.collectionSessionId,
          state: opened ? "waiting_capability" : "failed",
        };
      }
      if (normalizedState === "ready" && task.phase === "capability") {
        if (categoryEvidence?.kind !== "capability" || !categoryEvidence.capabilitySnapshot) {
          throw collectorRuntimeError("电商罗盘店铺类目范围读取失败", "CATEGORY_CAPABILITY_UNAVAILABLE");
        }
        task.categoryEvidence.capabilitySnapshot = categoryEvidence.capabilitySnapshot;
      }
      activeCollectionValidation = null;
      if (normalizedState === "ready" || normalizedState === "needs_login") {
        const reported = await request(`/api/competitors/collection/sessions/${Number(session.collectionSessionId)}/validation`, {
          body: {
            ...collectionSessionRequestContext(session),
            terminalRevision,
            confirmationAttemptId: task.attempt.id,
            loginEvidence: { state: normalizedState, evidence },
            ...(normalizedState === "ready" ? task.categoryEvidence : {}),
          },
        });
        if (reported?.confirmation?.outcome === "stale") {
          throw collectorRuntimeError("工作台拒绝了过期的类目确认，请重新确认可采集类目", "CATEGORY_CONFIRMATION_STALE", 409);
        }
      }
      session.validation = {
        state: normalizedState,
        retryNotBefore: normalizedState === "failed"
          ? new Date(now().getTime() + COLLECTION_SESSION_VALIDATION_RETRY_MS).toISOString()
          : null,
      };
      if (normalizedState === "ready") session.verification.verifiedAt = now().toISOString();
      if (normalizedState === "ready") {
        await sessionRegistry.setSessionCategoryConfirmation(session.containerId, {
          state: "confirmed",
          leafIds: task.categoryEvidence.capabilitySnapshot?.supportedLeafIds || [],
          lastErrorCode: "",
        });
      } else {
        await sessionRegistry.setSessionCategoryConfirmation(session.containerId, {
          state: "unconfirmed",
          lastErrorCode: normalizedState === "needs_login" ? "SESSION_AUTH_EXPIRED" : errorCode,
        });
      }
      await persistCollectionSessions();
      lastError = normalizedState === "failed" ? {
        code: errorCode || "collector_session_validation_failed",
        message: errorMessage || "抖店会话验证失败",
        at: now().toISOString(),
      } : null;
      notify();
      return { collectionSessionId: session.collectionSessionId, state: normalizedState };
    } catch (error) {
      activeCollectionValidation = null;
      await sessionRegistry.setSessionCategoryConfirmation(session.containerId, {
        state: "unconfirmed",
        lastErrorCode: normalizeText(error?.code) || "CATEGORY_CONFIRMATION_FAILED",
      });
      session.validation = {
        state: "failed",
        retryNotBefore: new Date(now().getTime() + COLLECTION_SESSION_VALIDATION_RETRY_MS).toISOString(),
      };
      await persistCollectionSessions();
      lastError = {
        code: normalizeText(error?.code) || "collector_session_validation_report_failed",
        message: normalizeText(error?.message) || "抖店会话验证结果上报失败",
        at: now().toISOString(),
      };
      notify();
      throw error;
    }
  }

  async function claimForCollectionSession(session) {
    if (activeCollectionTask || activeIdentityLookupTask || activeTasks.size) return null;
    const run = await request("/api/competitors/collection/runs/claim", {
      body: collectionSessionRequestContext(session),
    });
    if (!run) return null;
    if (
      Number(run.collectionSessionId || run.collection_session_id) !== Number(session.collectionSessionId) ||
      !normalizeText(run.claimToken || run.claim_token)
    ) {
      throw collectorRuntimeError("工作台返回的同行任务会话或领取凭据不匹配", "collector_runtime_session_mismatch", 409);
    }
    await ensureSessionRegistryLoaded();
    const attempt = await executionCoordinator.issue({
      containerId: session.containerId,
      remoteSessionId: session.collectionSessionId,
      runId: Number(run.id),
      kind: "collect",
    });
    const task = {
      run,
      session,
      attempt,
      state: "opening",
      startedAt: now().toISOString(),
      deadlineAt: new Date(now().getTime() + taskTimeoutMs).toISOString(),
    };
    activeCollectionTask = task;
    notify();
    try {
      await browserLauncher.openContainer({
        containerId: session.containerId,
        url: platformUrlForRun(run),
      });
      task.state = "ready";
      task.dispatch = { recoveries: COLLECTION_DISPATCH_RECOVERIES, timer: null };
      armDispatchConfirm(task);
      notify();
      void reportCollectionProgress(task, "environment_ready");
      return serializeTask(task);
    } catch (error) {
      task.errorCode = "RUNTIME_UNAVAILABLE";
      task.errorMessage = normalizeText(error?.message) || "无法打开同行采集会话";
      await failCollectionTask(Number(run.id), {
        status: "retrying",
        errorCode: task.errorCode,
        errorMessage: task.errorMessage,
      });
      return null;
    }
  }

  async function claimIdentityLookupForCollectionSession(session) {
    if (activeCollectionTask || activeIdentityLookupTask || activeTasks.size) return null;
    const lookup = await request("/api/competitors/collection/identity-lookups/claim", {
      body: collectionSessionRequestContext(session),
    });
    if (!lookup) return null;
    if (Number(lookup.collectionSessionId) !== Number(session.collectionSessionId) || !normalizeText(lookup.claimToken)) {
      throw collectorRuntimeError("工作台返回的身份查询会话或领取凭据不匹配", "collector_runtime_identity_lookup_mismatch", 409);
    }
    await ensureSessionRegistryLoaded();
    const attempt = await executionCoordinator.issue({
      containerId: session.containerId,
      remoteSessionId: session.collectionSessionId,
      runId: Number(lookup.id),
      kind: "identity_lookup",
    });
    const task = {
      lookup,
      session,
      attempt,
      state: "opening",
      startedAt: now().toISOString(),
      deadlineAt: new Date(now().getTime() + taskTimeoutMs).toISOString(),
    };
    activeIdentityLookupTask = task;
    notify();
    try {
      // 企业号查询同样必须显式 bootstrap 容器上下文；否则新开的罗盘页里的插件
      // 不知道自己属于哪个抖店会话，任务会一直停在“已领取”。
      await browserLauncher.openContainer({
        containerId: session.containerId,
        url: platformUrlForIdentityLookup(),
        terminalSessionBootstrap: true,
      });
      task.state = "ready";
      notify();
      return task;
    } catch (error) {
      await failIdentityLookupTask(Number(lookup.id), {
        errorCode: "RUNTIME_UNAVAILABLE",
        errorMessage: normalizeText(error?.message) || "无法打开罗盘企业号查询页面",
      });
      return null;
    }
  }

  async function claimForSource(source) {
    const key = sourceKey(source);
    if (activeTasks.has(key)) return null;
    const run = await request("/api/competitors/collection/runs/claim", {
      body: requestContext(source),
    });
    if (!run) return null;
    const expected = run.sourceSnapshot || run.source_snapshot || {};
    const expectedConnection = expected.browserConnection || expected.browser_connection || {};
    if (
      normalizeText(expected.sourceType || expected.source_type) !== source.sourceType ||
      normalizeText(expected.containerId || expected.container_id) !== source.containerId ||
      normalizeText(expectedConnection.roomName || expectedConnection.room_name) !== source.roomName ||
      normalizeText(expectedConnection.accountName || expectedConnection.account_name) !== source.accountName
    ) {
      await request(`/api/competitors/collection/runs/${Number(run.id)}/fail`, {
        body: {
          ...requestContext(source),
          status: "failed",
          errorCode: "source_mismatch",
          errorMessage: "工作台任务来源与本机固定会话不匹配",
        },
      });
      return null;
    }

    const task = {
      run,
      source,
      state: "opening",
      startedAt: now().toISOString(),
      deadlineAt: new Date(now().getTime() + taskTimeoutMs).toISOString(),
    };
    activeTasks.set(key, task);
    notify();
    try {
      await browserLauncher.openContainer({
        containerId: source.containerId,
        url: platformUrlForRun(run),
      });
      task.state = "ready";
      notify();
      return serializeTask(task);
    } catch (error) {
      task.errorCode = "page_context_lost";
      task.errorMessage = normalizeText(error?.message) || "无法打开固定浏览器会话";
      await failTask(Number(run.id), {
        status: "failed",
        errorCode: task.errorCode,
        errorMessage: task.errorMessage,
      });
      return null;
    }
  }

  async function poll() {
    if (polling) return getStatus();
    polling = true;
    try {
      await expireTimedOutTasks();
      await flushTerminalSessionOutbox();
      if (!(await flushPendingCollectionReports())) {
        lastPollAt = now().toISOString();
        return getStatus();
      }
      // 类目确认是用户在终端显式发起的动作；轮询不再自动打开抖店 / 罗盘页面。
      if (!activeCollectionValidation && !activeCollectionTask && !activeTasks.size && v1ExecutionEnabled) {
        for (const source of sources.values()) {
          if (await claimForSource(source)) break;
        }
      }
      if (!activeCollectionValidation && !activeCollectionTask && !activeIdentityLookupTask && !activeTasks.size) {
        for (const session of collectionSessions.values()) {
          if (await claimIdentityLookupForCollectionSession(session)) break;
          if (await claimForCollectionSession(session)) break;
        }
      }
      lastPollAt = now().toISOString();
      lastError = null;
    } catch (error) {
      lastError = {
        code: normalizeText(error?.code) || "collector_runtime_poll_failed",
        message: normalizeText(error?.message) || "采集终端轮询失败",
        at: now().toISOString(),
      };
    } finally {
      polling = false;
      notify();
    }
    return getStatus();
  }

  async function registerSource(input = {}) {
    if (!v1ExecutionEnabled) {
      throw collectorRuntimeError(
        "v1 页面来源执行链路已停用，请使用同行采集会话（v2）绑定执行",
        "collector_runtime_v1_disabled",
        409
      );
    }
    const source = normalizeCollectorSource({ ...input, registeredAt: now().toISOString() });
    sources.set(sourceKey(source), source);
    await persistSources();
    notify();
    return serializeSource(source);
  }

  async function retireCollectionSession(sessionId, input = {}) {
    await ensureSessionRegistryLoaded();
    const retirement = normalizeCollectionSessionRetirement({
      ...input,
      collectionSessionId: sessionId,
    });
    const local = collectionSessions.get(String(retirement.collectionSessionId));
    if (local && local.containerId === retirement.expectedContainerId) {
      const retired = await sessionRegistry.retireSession(local.containerId, retirement);
      if (!retired) {
        throw collectorRuntimeError("本机同行采集会话不存在，无法安全退役", "collector_runtime_missing_local_session", 409);
      }
      // tombstone 已经落盘后立即停止调度该会话；远端确认失败不应使一个已被
      // 删除的 Profile 重新进入采集候选。
      collectionSessions.delete(String(retirement.collectionSessionId));
      collectionSessionReconciliation.set(String(retirement.collectionSessionId), {
        state: "retirement_queued",
        detectedAt: now().toISOString(),
        errorMessage: "",
      });
      notify();
      const completed = await flushTerminalSessionOutbox();
      return completed.get(retired.outboxItem.id) || {
        outcome: "retirement_queued",
        pending: true,
      };
    }
    // 兼容旧桥接调用：没有本地登记就不伪造 tombstone，只保留原有的直接退役。
    return request(`/api/competitors/collection/sessions/${retirement.collectionSessionId}/retire`, {
      body: retirement,
    });
  }

  async function reconcileCollectionSessions(input = {}) {
    if (!Array.isArray(input.containerIds)) {
      throw collectorRuntimeError("浏览器容器清单不正确", "collector_runtime_invalid_reconciliation");
    }
    const containerIds = new Set(
      input.containerIds
        .map((item) => normalizeText(item))
        .filter((item) => item && item.length <= 160)
    );
    const missing = Array.from(collectionSessions.values()).filter(
      (session) => !containerIds.has(session.containerId)
    );
    const checkedCount = collectionSessions.size;
    const failures = [];
    let retiredCount = 0;
    let pendingCount = 0;
    for (const session of missing) {
      const key = String(session.collectionSessionId);
      collectionSessionReconciliation.set(key, {
        state: "retiring",
        detectedAt: now().toISOString(),
        errorMessage: "",
      });
      notify();
      try {
        const result = await retireCollectionSession(session.collectionSessionId, {
          expectedContainerId: session.containerId,
          installationId: session.installationId,
          deviceCredential: session.deviceCredential,
          protocolVersion: session.protocolVersion,
        });
        if (result?.pending) pendingCount += 1;
        else retiredCount += 1;
      } catch (error) {
        const errorMessage = normalizeText(error?.message) || "缺失容器退役确认失败";
        collectionSessionReconciliation.set(key, {
          state: "pending_retirement",
          detectedAt: now().toISOString(),
          errorMessage,
        });
        failures.push({ collectionSessionId: session.collectionSessionId, errorMessage });
        pendingCount += 1;
      }
    }
    notify();
    return {
      checkedCount,
      missingCount: missing.length,
      retiredCount,
      pendingCount,
      failures,
    };
  }

  async function takeNextTask(input = {}) {
    if (!v1ExecutionEnabled) return null;
    const key = sourceKey(input);
    const task = activeTasks.get(key);
    if (!task || task.state !== "ready") return null;
    task.state = "collecting";
    notify();
    return serializeTask(task);
  }

  async function takeNextCollectionTask(input = {}) {
    const task = activeCollectionTask;
    if (!task || task.state !== "ready") return null;
    const requestedSessionId = Number(input.collectionSessionId);
    const requestedContainerId = normalizeText(input.containerId);
    if (
      (Number.isInteger(requestedSessionId) && requestedSessionId !== Number(task.session.collectionSessionId)) ||
      (requestedContainerId && requestedContainerId !== task.session.containerId)
    ) {
      return null;
    }
    // 同一独立会话会同时打开 Buyin 与罗盘。任务必须由对应页面领取，
    // 不能让先轮询到的页面抢走另一条路由的任务。
    const requestedPageRoute = normalizeText(input.pageRoute).toLowerCase();
    const taskPageRoute = normalizeText(task.run.pageRoute || task.run.page_route).toLowerCase();
    if (requestedPageRoute && taskPageRoute && requestedPageRoute !== taskPageRoute) return null;
    // 执行器版本与协议管理：协议明确不符时拒绝分派并标记升级；缺省按未知版本宽容放行（灰度期）。
    const reportedProtocol = Number(input.protocolVersion);
    const executorInfo = {
      pluginVersion: normalizeText(input.pluginVersion),
      protocolVersion: Number.isFinite(reportedProtocol) ? reportedProtocol : null,
    };
    if (Number.isFinite(reportedProtocol) && reportedProtocol !== COLLECTION_SESSION_PROTOCOL_VERSION) {
      await failCollectionTask(Number(task.run.id), {
        status: "failed",
        errorCode: "needs_upgrade",
        errorMessage: `采集插件协议版本 v${reportedProtocol} 与终端要求的 v${COLLECTION_SESSION_PROTOCOL_VERSION} 不符，请升级采集插件后重试`,
      });
      return null;
    }
    task.executorInfo = executorInfo;
    const accepted = await executionCoordinator.accept({
      attemptId: task.attempt.id,
      revision: task.attempt.revision,
    });
    if (!accepted.accepted) return null;
    clearDispatchConfirm(task);
    task.state = "collecting";
    notify();
    void reportCollectionProgress(task, "dispatched", executorInfo);
    return {
      ...serializeTask(task),
      attemptId: task.attempt.id,
      revision: task.attempt.revision,
    };
  }

  async function takeNextIdentityLookupTask(input = {}) {
    const task = activeIdentityLookupTask;
    if (!task || task.state !== "ready") return null;
    const requestedSessionId = Number(input.collectionSessionId);
    const requestedContainerId = normalizeText(input.containerId);
    const reportedProtocol = Number(input.protocolVersion);
    if (
      (Number.isInteger(requestedSessionId) && requestedSessionId !== Number(task.session.collectionSessionId)) ||
      (requestedContainerId && requestedContainerId !== task.session.containerId) ||
      normalizeText(input.pageRoute).toLowerCase() !== "compass"
    ) return null;
    if (Number.isFinite(reportedProtocol) && reportedProtocol !== COLLECTION_SESSION_PROTOCOL_VERSION) {
      await failIdentityLookupTask(Number(task.lookup.id), {
        errorCode: "needs_upgrade",
        errorMessage: `采集插件协议版本 v${reportedProtocol} 与终端要求的 v${COLLECTION_SESSION_PROTOCOL_VERSION} 不符，请升级采集插件后重试`,
      });
      return null;
    }
    const accepted = await executionCoordinator.accept({ attemptId: task.attempt.id, revision: task.attempt.revision });
    if (!accepted.accepted) return null;
    task.state = "collecting";
    notify();
    return { ...task.lookup, attemptId: task.attempt.id, revision: task.attempt.revision };
  }

  async function completeIdentityLookupTask(lookupId, input = {}) {
    const task = activeIdentityLookupTask;
    if (!task || Number(task.lookup.id) !== Number(lookupId)) {
      throw collectorRuntimeError("企业号查询不存在或已结束", "collector_runtime_identity_lookup_not_found", 404);
    }
    await executionCoordinator.finalize({ attemptId: task.attempt.id, revision: task.attempt.revision });
    const saved = await request(`/api/competitors/collection/identity-lookups/${Number(lookupId)}/complete`, {
      body: {
        ...collectionSessionRequestContext(task.session),
        claimToken: task.lookup.claimToken,
      candidates: Array.isArray(input.candidates) ? input.candidates : [],
    },
    });
    activeIdentityLookupTask = null;
    task.state = "succeeded";
    pushRecent({ run: task.lookup, ...task });
    notify();
    return saved;
  }

  async function failIdentityLookupTask(lookupId, input = {}) {
    const task = activeIdentityLookupTask;
    if (!task || Number(task.lookup.id) !== Number(lookupId)) return null;
    await executionCoordinator.finalize({ attemptId: task.attempt.id, revision: task.attempt.revision });
    const saved = await request(`/api/competitors/collection/identity-lookups/${Number(lookupId)}/fail`, {
      body: {
        ...collectionSessionRequestContext(task.session),
        claimToken: task.lookup.claimToken,
        errorCode: normalizeText(input.errorCode) || "IDENTITY_LOOKUP_FAILED",
      errorMessage: normalizeText(input.errorMessage) || "企业号查询失败",
    },
    });
    activeIdentityLookupTask = null;
    task.state = "failed";
    pushRecent({ run: task.lookup, ...task });
    notify();
    return saved;
  }

  async function reconcileTerminalSessionProfilesAtStartup() {
    if (typeof browserLauncher.listContainers !== "function") return null;
    const containers = await browserLauncher.listContainers();
    const containerIds = (Array.isArray(containers) ? containers : [])
      .filter((container) => normalizeText(container?.mode) === "isolated")
      .map((container) => normalizeText(container?.id))
      .filter(Boolean);
    return reconcileCollectionSessions({ containerIds });
  }

  async function finishTask(runId, { status, resultSnapshot, errorCode = "", errorMessage = "", capturedAt } = {}) {
    const id = Number(runId);
    const task = Array.from(activeTasks.values()).find((item) => Number(item.run.id) === id);
    if (!task) {
      throw collectorRuntimeError("采集任务不存在或已结束", "collector_runtime_task_not_found", 404);
    }
    const source = task.source;
    const context = requestContext(source);
    let saved;
    if (status === "succeeded") {
      saved = await request(`/api/competitors/collection/runs/${id}/complete`, {
        body: {
          ...context,
          resultSnapshot: asSafeResultSnapshot(resultSnapshot),
          capturedAt: capturedAt || now().toISOString(),
        },
      });
    } else {
      saved = await request(`/api/competitors/collection/runs/${id}/fail`, {
        body: {
          ...context,
          status,
          errorCode: normalizeText(errorCode).slice(0, 80),
          errorMessage: normalizeText(errorMessage).slice(0, 1000),
        },
      });
    }
    task.state = status;
    task.errorCode = errorCode;
    task.errorMessage = errorMessage;
    activeTasks.delete(sourceKey(source));
    pushRecent(task);
    notify();
    return saved;
  }

  async function completeTask(runId, input = {}) {
    return finishTask(runId, {
      status: "succeeded",
      resultSnapshot: input.resultSnapshot || {},
      capturedAt: input.capturedAt,
    });
  }

  async function finishCollectionTask(runId, {
    status,
    resultSnapshot,
    evidenceSnapshot,
    errorCode = "",
    errorMessage = "",
    capturedAt,
  } = {}) {
    const id = Number(runId);
    const task = activeCollectionTask;
    if (!task || Number(task.run.id) !== id) {
      throw collectorRuntimeError("同行采集任务不存在或已结束", "collector_runtime_task_not_found", 404);
    }
    const report = normalizePendingCollectionReport({
      runId: id,
      session: task.session,
      claimToken: normalizeText(task.run.claimToken || task.run.claim_token),
      status,
      resultSnapshot,
      evidenceSnapshot,
      capturedAt,
      errorCode,
      errorMessage,
      createdAt: now().toISOString(),
    });
    task.errorCode = errorCode;
    task.errorMessage = errorMessage;
    await executionCoordinator.finalize({
      attemptId: task.attempt.id,
      revision: task.attempt.revision,
    });
    clearDispatchConfirm(task);
    activeCollectionTask = null;
    try {
      const saved = await sendCollectionReport(report);
      task.state = status;
      pushRecent(task);
      notify();
      // 采集完成不再自动弹出验证页面；登录和类目确认都由终端用户主动触发。
      return saved;
    } catch (error) {
      task.state = "report_pending";
      pendingCollectionReports.set(pendingCollectionReportKey(report), report);
      let persisted = true;
      try {
        await persistPendingCollectionReports();
      } catch (persistError) {
        persisted = false;
        lastError = {
          code: "collection_report_persist_failed",
          message: normalizeText(persistError?.message) || "同行采集结果无法写入待重报文件",
          at: now().toISOString(),
        };
      }
      if (persisted) {
        lastError = {
          code: "collection_report_pending",
          message: normalizeText(error?.message) || "同行采集结果上报失败，终端将稍后重报",
          at: now().toISOString(),
        };
      }
      pushRecent(task);
      notify();
      return { id, status: "report_pending" };
    }
  }

  async function completeCollectionTask(runId, input = {}) {
    return finishCollectionTask(runId, {
      status: "succeeded",
      resultSnapshot: input.resultSnapshot || {},
      evidenceSnapshot: input.evidenceSnapshot || {},
      capturedAt: input.capturedAt,
    });
  }

  async function failCollectionTask(runId, input = {}) {
    const status = normalizeText(input.status || "failed").toLowerCase();
    if (!["failed", "login_required", "retrying"].includes(status)) {
      throw collectorRuntimeError("同行采集失败状态不正确", "collector_runtime_invalid_failure");
    }
    return finishCollectionTask(runId, {
      status,
      errorCode: input.errorCode,
      errorMessage: input.errorMessage,
    });
  }

  async function failTask(runId, input = {}) {
    const status = normalizeText(input.status || "failed").toLowerCase();
    if (status !== "failed" && status !== "login_required") {
      throw collectorRuntimeError("采集失败状态不正确", "collector_runtime_invalid_failure");
    }
    return finishTask(runId, {
      status,
      errorCode: input.errorCode,
      errorMessage: input.errorMessage,
    });
  }

  const runtime = {
    getStatus,
    registerSource,
    createTerminalSession,
    startTerminalSessionLogin,
    startTerminalSessionCategoryConfirmation,
    openTerminalSession,
    renameTerminalSession,
    reportTerminalSessionVerification,
    deleteTerminalSession,
    retireCollectionSession,
    reconcileCollectionSessions,
    reconcileTerminalSessionProfilesAtStartup,
    flushTerminalSessionOutbox,
    takeNextTask,
    takeNextCollectionTask,
    takeNextIdentityLookupTask,
    takeNextCollectionSessionValidation,
    completeTask,
    completeCollectionTask,
    completeIdentityLookupTask,
    failTask,
    failCollectionTask,
    failIdentityLookupTask,
    finishCollectionSessionValidation,
    poll,
    async start() {
      if (started) return getStatus();
      releaseProfileLock = await acquireLock({
        lockPath: profileLockPath,
        fileSystem,
        now,
      });
      try {
        const savedSources = await readCollectorSources({ sourcePath, fileSystem });
        for (const [key, source] of savedSources) sources.set(key, source);
        await ensureSessionRegistryLoaded();
        await executionCoordinator.recover();
        hydrateCollectionSessionsFromRegistry();
        await enqueueLegacyReadyTerminalSessionProjections();
        await reconcileTerminalSessionProfilesAtStartup();
        const savedReports = await readPendingCollectionReports({ pendingReportPath: pendingCollectionReportPath, fileSystem });
        for (const [key, report] of savedReports) pendingCollectionReports.set(key, report);
        endpoint = await bridge.listen(bridgePort);
        started = true;
        poll().catch(() => {});
        pollTimer = setIntervalFn(() => {
          poll().catch(() => {});
        }, pollIntervalMs);
        if (typeof pollTimer?.unref === "function") pollTimer.unref();
        notify();
        return getStatus();
      } catch (error) {
        if (releaseProfileLock) await releaseProfileLock();
        releaseProfileLock = null;
        throw error;
      }
    },
    async stop() {
      if (!started) return;
      if (pollTimer) clearIntervalFn(pollTimer);
      pollTimer = null;
      const pending = Array.from(activeTasks.values());
      for (const task of pending) {
        try {
          await failTask(Number(task.run.id), {
            status: "failed",
            errorCode: "collector_stopped",
            errorMessage: "采集终端已停止",
          });
        } catch (_error) {
          // Server availability is independent from local shutdown; the claim TTL still prevents a stale writer.
        }
      }
      if (activeCollectionTask) {
        try {
          await failCollectionTask(Number(activeCollectionTask.run.id), {
            status: "retrying",
            errorCode: "RUNTIME_UNAVAILABLE",
            errorMessage: "采集终端已停止",
          });
        } catch (_error) {
          // 领取 TTL 会阻止停止后的旧任务覆盖新尝试。
        }
      }
      if (activeCollectionValidation) {
        await finishCollectionSessionValidation({
          state: "failed",
          errorCode: "VALIDATION_RUNTIME_STOPPED",
          errorMessage: "采集终端已停止，会话验证将在下次启动后恢复",
          attemptId: activeCollectionValidation.attempt.id,
          revision: activeCollectionValidation.attempt.revision,
        }).catch(() => {});
      }
      for (const task of Array.from(activeTerminalConfirmations.values())) {
        await finishTerminalSessionConfirmation(task, {
          attemptId: task.attempt.id,
          revision: task.attempt.revision,
          evidence: "unknown",
          errorCode: "terminal_session_confirmation_stopped",
        }).catch(() => {});
      }
      await bridge.close();
      endpoint = null;
      started = false;
      if (releaseProfileLock) await releaseProfileLock();
      releaseProfileLock = null;
      notify();
    },
  };
  const bridge = createCollectorRuntimeBridge({ runtime });
  return runtime;
}

module.exports = {
  DEFAULT_COLLECTOR_API_BASE_URL,
  DEFAULT_COLLECTOR_BRIDGE_PORT,
  DEFAULT_COLLECTOR_POLL_INTERVAL_MS,
  DEFAULT_COLLECTOR_TASK_TIMEOUT_MS,
  DEFAULT_COLLECTION_DISPATCH_CONFIRM_MS,
  TERMINAL_SESSION_CONFIRMATION_MS,
  COLLECTION_SESSION_PROTOCOL_VERSION,
  SUPPORTED_COLLECTOR_SOURCE_TYPES,
  acquireCollectorProfileLock,
  collectorRuntimeError,
  createCollectorRuntime,
  createCollectorRuntimeBridge,
  defaultCollectorProfileLockPath,
  defaultPendingCollectionReportPath,
  defaultCollectionSessionPath,
  defaultCollectorSourcePath,
  normalizeApiBaseUrl,
  normalizeCollectorSource,
  normalizeCollectionSession,
  normalizeCollectionSessionRetirement,
  normalizeSourceScope,
  platformUrlForRun,
  readCollectorSources,
  readCollectionSessions,
  readPendingCollectionReports,
  serializeCollectionSession,
  serializePendingCollectionReport,
  serializeSource,
  sourceKey,
  writeCollectorSources,
  writeCollectionSessions,
  writePendingCollectionReports,
};
