const fsPromises = require("node:fs/promises");
const path = require("node:path");
// Packaged scripts/extension is also the Native Host's shared module location.
const collectionDiagnosticsPath = require('node:fs').existsSync(path.join(__dirname, '../../scripts/extension/collection-request-diagnostics.js'))
  ? '../../scripts/extension/collection-request-diagnostics' : '../../extensions/qianchuan-material-capture/collection-request-diagnostics';
const collectionRequestDiagnostics = require(collectionDiagnosticsPath);
const { randomUUID } = require("node:crypto");
const { parsePersistentProfileUrl, MAX_PROFILE_UID_LENGTH } = require("../../extensions/qianchuan-material-capture/competitor-profile-url");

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
  createCollectionDispatcher,
} = require("./collection-dispatcher");
const {
  createCollectionReportOutbox,
} = require("./collection-report-outbox");
const {
  createIdentityLookupReportOutbox,
} = require("./identity-lookup-report-outbox");
const {
  createCollectorRuntimeBridge,
} = require("./collector-runtime-bridge");
const {
  createCollectorRuntimeStorage,
} = require("./collector-runtime-storage");
const {
  createCollectorRuntimeRecovery,
} = require("./collector-runtime-recovery");
const {
  createCollectorRuntimePolling,
} = require("./collector-runtime-polling");
const {
  nextDefaultTerminalSessionLabel,
  toTerminalSessionView,
} = require("./terminal-session-presentation");
const {
  createTerminalSessionController,
} = require("./terminal-session-controller");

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
const { createCollectionHeartbeat } = require("./collection-heartbeat");
const SUPPORTED_COLLECTOR_SOURCE_TYPES = new Set(["buyin", "compass"]);
const COLLECTION_SESSION_PROTOCOL_VERSION = 3;
const BUYIN_CATEGORY_CATALOG_URL = "https://buyin.jinritemai.com/dashboard/servicehall/daren-square";
const COMPASS_CATEGORY_CAPABILITY_URL = "https://compass.jinritemai.com/shop/chance/rank-talent";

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

function defaultPendingIdentityLookupReportPath({ agentRoot = defaultBrowserSessionAgentRoot() } = {}) {
  return path.join(agentRoot, "collector-runtime-pending-identity-lookups.v1.json");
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

function pendingCollectionReportKey(report = {}) {
  return [
    Number(report.collectionSessionId),
    Number(report.runId),
    normalizeText(report.claimToken),
  ].join("\u001f");
}

function normalizeCollectionReportDeliveryState(value) {
  const state = normalizeText(value).toLowerCase();
  if (["conflict", "persist_failed"].includes(state)) return state;
  return "pending";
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
    lastErrorCode: normalizeText(input.lastErrorCode).slice(0, 80),
    deliveryState: normalizeCollectionReportDeliveryState(input.deliveryState),
    conflictAt: normalizeText(input.conflictAt) || null,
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
    lastErrorCode: normalized.lastErrorCode || null,
    deliveryState: normalized.deliveryState,
    conflictAt: normalized.conflictAt,
  };
}

function platformUrlForRun(run = {}) {
  const pageRoute = normalizeText(run.pageRoute || run.page_route).toLowerCase();
    const target = run.targetSnapshot || run.target_snapshot || {};
    if (target.confirmedProfile) {
      const profile = parsePersistentProfileUrl(target.confirmedProfile.profileUrl);
      if (!profile) throw collectorRuntimeError("保存的主页无效，请更新资料", "PROFILE_DIRECT_INVALID_SNAPSHOT");
      return profile.profileUrl;
    }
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

function pendingIdentityLookupReportKey(report = {}) {
  return [
    Number(report.collectionSessionId),
    Number(report.lookupId),
    normalizeText(report.claimToken),
  ].join("\u001f");
}

function normalizePendingIdentityLookupReport(input = {}) {
  const lookupId = Number(input.lookupId);
  const status = normalizeText(input.status).toLowerCase();
  if (!Number.isInteger(lookupId) || lookupId <= 0) {
    throw collectorRuntimeError("待重报企业号查询 ID 不正确", "collector_runtime_invalid_pending_identity_lookup_report");
  }
  if (!normalizeText(input.claimToken)) {
    throw collectorRuntimeError("待重报企业号查询缺少领取凭据", "collector_runtime_invalid_pending_identity_lookup_report");
  }
  if (!["succeeded", "failed"].includes(status)) {
    throw collectorRuntimeError("待重报企业号查询状态不正确", "collector_runtime_invalid_pending_identity_lookup_report");
  }
  const session = normalizeCollectionSession(input.session);
  const candidates = Array.isArray(input.candidates) ? input.candidates : [];
  if (candidates.length > 20 || candidates.some((candidate) => !candidate || typeof candidate !== "object" || Array.isArray(candidate))) {
    throw collectorRuntimeError("待重报企业号查询候选不正确", "collector_runtime_invalid_pending_identity_lookup_report");
  }
  return {
    lookupId,
    collectionSessionId: session.collectionSessionId,
    session,
    claimToken: normalizeText(input.claimToken),
    status,
    candidates: status === "succeeded" ? candidates : [],
    ...(status === "succeeded" && input.confirmedProfile != null
      ? { confirmedProfile: normalizePendingProfileFields(input.confirmedProfile) } : {}),
    errorCode: normalizeText(input.errorCode).slice(0, 80),
    errorMessage: normalizeText(input.errorMessage).slice(0, 1000),
    createdAt: normalizeText(input.createdAt) || new Date().toISOString(),
    retryCount: Math.max(0, Number(input.retryCount) || 0),
    lastError: normalizeText(input.lastError).slice(0, 1000),
    lastErrorCode: normalizeText(input.lastErrorCode).slice(0, 80),
    deliveryState: normalizeCollectionReportDeliveryState(input.deliveryState),
    conflictAt: normalizeText(input.conflictAt) || null,
  };
}

// Transport validation only; the server remains responsible for final URL/identity validation.
function normalizePendingProfileFields(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw collectorRuntimeError("最终主页回执不正确", "collector_runtime_invalid_profile_report");
  }
  const fields = {};
  for (const key of ["name", "targetKind", "canonicalPlatformUid", "douyinAccountId", "pageUid", "profileUrl", "avatar"]) {
    const item = value[key] ?? "";
    const maxLength = key === "pageUid" ? MAX_PROFILE_UID_LENGTH : (["profileUrl", "avatar"].includes(key) ? 2048 : 120);
    if (typeof item !== "string" || item.length > maxLength) {
      throw collectorRuntimeError("最终主页回执字段不正确", "collector_runtime_invalid_profile_report");
    }
    fields[key] = item;
  }
  return fields;
}

function serializePendingIdentityLookupReport(report = {}) {
  const normalized = normalizePendingIdentityLookupReport(report);
  return {
    lookupId: normalized.lookupId,
    collectionSessionId: normalized.collectionSessionId,
    status: normalized.status,
    createdAt: normalized.createdAt,
    retryCount: normalized.retryCount,
    lastError: normalized.lastError || null,
    lastErrorCode: normalized.lastErrorCode || null,
    deliveryState: normalized.deliveryState,
    conflictAt: normalized.conflictAt,
  };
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

// 兼容既有模块导出；真正的文件读写统一委托给 storage，runtime 不再持有
// JSON 文件格式与原子写入细节。
function runtimeStorage({ fileSystem = fsPromises } = {}) {
  return createCollectorRuntimeStorage({
    fileSystem,
    normalizeCollectorSource,
    normalizeCollectionSession,
    normalizePendingCollectionReport,
    normalizePendingIdentityLookupReport,
    sourceKey,
    pendingCollectionReportKey,
    pendingIdentityLookupReportKey,
    collectorRuntimeError,
    collectionSessionProtocolVersion: COLLECTION_SESSION_PROTOCOL_VERSION,
  });
}

async function readCollectorSources({ sourcePath, fileSystem = fsPromises } = {}) {
  return runtimeStorage({ fileSystem }).readSources({ sourcePath });
}

async function writeCollectorSources({ sourcePath, sources, fileSystem = fsPromises } = {}) {
  return runtimeStorage({ fileSystem }).writeSources({ sourcePath, sources });
}

async function readCollectionSessions({ sessionPath, fileSystem = fsPromises } = {}) {
  return runtimeStorage({ fileSystem }).readCollectionSessions({ sessionPath });
}

async function writeCollectionSessions({ sessionPath, sessions, fileSystem = fsPromises } = {}) {
  return runtimeStorage({ fileSystem }).writeCollectionSessions({ sessionPath, sessions });
}

async function readPendingCollectionReports({ pendingReportPath, fileSystem = fsPromises } = {}) {
  return runtimeStorage({ fileSystem }).readPendingCollectionReports({ pendingReportPath });
}

async function writePendingCollectionReports({ pendingReportPath, reports, fileSystem = fsPromises } = {}) {
  return runtimeStorage({ fileSystem }).writePendingCollectionReports({ pendingReportPath, reports });
}

async function readPendingIdentityLookupReports({ pendingReportPath, fileSystem = fsPromises } = {}) {
  return runtimeStorage({ fileSystem }).readPendingIdentityLookupReports({ pendingReportPath });
}

async function writePendingIdentityLookupReports({ pendingReportPath, reports, fileSystem = fsPromises } = {}) {
  return runtimeStorage({ fileSystem }).writePendingIdentityLookupReports({ pendingReportPath, reports });
}

function createCollectorRuntime({
  apiBaseUrl = process.env.COLLECTOR_WORKBENCH_URL || DEFAULT_COLLECTOR_API_BASE_URL,
  agentRoot = defaultBrowserSessionAgentRoot(),
  sourcePath = defaultCollectorSourcePath({ agentRoot }),
  collectionSessionPath = defaultCollectionSessionPath({ agentRoot }),
  terminalSessionRegistryPath = defaultTerminalSessionRegistryPath({ agentRoot }),
  pendingCollectionReportPath = defaultPendingCollectionReportPath({ agentRoot }),
  pendingIdentityLookupReportPath = defaultPendingIdentityLookupReportPath({ agentRoot }),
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
  // Electron 启动时发现内置扩展已更新，会在每个独立会话的下一次同行采集前
  // 关闭并重开该 Profile，使 Chromium 真正加载新扩展代码（不会删除登录态）。
  refreshExtensionBeforeNextCollectionRun = false,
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
  const storage = createCollectorRuntimeStorage({
    fileSystem,
    normalizeCollectorSource,
    normalizeCollectionSession,
    normalizePendingCollectionReport,
    normalizePendingIdentityLookupReport,
    sourceKey,
    pendingCollectionReportKey,
    pendingIdentityLookupReportKey,
    collectorRuntimeError,
    collectionSessionProtocolVersion: COLLECTION_SESSION_PROTOCOL_VERSION,
  });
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
  const pendingIdentityLookupReports = new Map();
  const activeTasks = new Map();
  // 每个独立浏览器 Profile 只有一个执行单元；不同 Profile 可以并行。
  // 不把 collect / identity lookup / validation 分成三套状态，避免 UI 或清理
  // 路径遗漏其中一种工作而错误地把会话显示为空闲。
  const activeSessionWork = new Map();
  const activeTerminalConfirmations = new Map();
  const recentTasks = [];
  const recentCollectionDiagnostics = collectionRequestDiagnostics.createRecent({ now: () => now().getTime() });
  let started = false;
  let pollingController = null;
  let pollTimer = null;
  let heartbeatTimer = null;
  let releaseProfileLock = null;
  let endpoint = null;
  let lastError = null;
  let sessionRegistryLoaded = false;
  const extensionRefreshPendingSessions = new Set();

  async function openCollectionContainer(session, input = {}) {
    const containerId = session?.containerId;
    const refreshExtension = Boolean(
      refreshExtensionBeforeNextCollectionRun &&
      containerId &&
      !extensionRefreshPendingSessions.has(containerId)
    );
    if (refreshExtension) extensionRefreshPendingSessions.add(containerId);
    try {
      return await browserLauncher.openContainer({
        ...input,
        containerId,
        ...(refreshExtension ? { refreshExtension: true } : {}),
      });
    } catch (error) {
      if (refreshExtension) extensionRefreshPendingSessions.delete(containerId);
      throw error;
    }
  }

  function notify() {
    onStateChange(getStatus());
  }

  function pushRecent(task) {
    recentTasks.unshift(serializeTask(task));
    if (recentTasks.length > 20) recentTasks.pop();
  }

  function collectionSessionWorkKey(sessionOrId) {
    const value = sessionOrId && typeof sessionOrId === "object"
      ? sessionOrId.collectionSessionId
      : sessionOrId;
    return String(Number(value));
  }

  function getActiveSessionWork(sessionOrId) {
    return activeSessionWork.get(collectionSessionWorkKey(sessionOrId)) || null;
  }

  function setActiveSessionWork(task) {
    activeSessionWork.set(collectionSessionWorkKey(task.session), task);
    return task;
  }

  function clearActiveSessionWork(task) {
    const key = collectionSessionWorkKey(task?.session);
    if (activeSessionWork.get(key) === task) activeSessionWork.delete(key);
  }

  function findActiveSessionWork(predicate) {
    return Array.from(activeSessionWork.values()).find(predicate) || null;
  }

  function serializeSessionWork(task) {
    if (!task) return null;
    const kind = normalizeText(task.kind);
    return {
      kind,
      runId: kind === "collect" ? Number(task.run?.id) : null,
      identityLookupId: kind === "identity_lookup" ? Number(task.lookup?.id) : null,
      state: normalizeText(task.state),
      startedAt: task.startedAt || null,
      deadlineAt: task.deadlineAt || null,
      errorCode: normalizeText(task.errorCode) || null,
      errorMessage: normalizeText(task.errorMessage) || null,
    };
  }

  function serializeActiveSessionWork(task) {
    const work = serializeSessionWork(task);
    if (work.kind === "collect") {
      return {
        ...serializeTask(task),
        kind: work.kind,
        collectionSessionId: Number(task.session.collectionSessionId),
      };
    }
    if (work.kind === "identity_lookup") {
      return {
        id: work.identityLookupId,
        kind: work.kind,
        collectionSessionId: Number(task.session.collectionSessionId),
        accountName: task.lookup?.accountName,
        state: work.state,
        startedAt: work.startedAt,
        deadlineAt: work.deadlineAt,
        errorCode: work.errorCode,
        errorMessage: work.errorMessage,
      };
    }
    return {
      id: task.attempt?.id || null,
      kind: work.kind,
      collectionSessionId: Number(task.session.collectionSessionId),
      state: work.state,
      startedAt: work.startedAt,
      deadlineAt: work.deadlineAt,
      errorCode: work.errorCode,
      errorMessage: work.errorMessage,
    };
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
      collectionSessions: Array.from(collectionSessions.values()).map((session) => {
        const activeWork = getActiveSessionWork(session);
        return {
          ...serializeCollectionSession(session),
          reconciliation: collectionSessionReconciliation.get(String(session.collectionSessionId)) || null,
          activeWork: serializeSessionWork(activeWork),
          // 保留旧字段，给尚未升级的终端状态消费者一个平滑过渡期。
          validationTask: activeWork?.kind === "validation"
            ? { state: activeWork.state, startedAt: activeWork.startedAt }
            : null,
          activeTask: activeWork?.kind === "collect" ? serializeTask(activeWork) : null,
        };
      }),
      activeTasks: [
        ...Array.from(activeTasks.values()).map(serializeTask),
        ...Array.from(activeSessionWork.values()).map(serializeActiveSessionWork),
      ],
      pendingCollectionReports: Array.from(pendingCollectionReports.values())
        .filter((report) => report.deliveryState !== "conflict")
        .map(serializePendingCollectionReport),
      collectionReportConflicts: Array.from(pendingCollectionReports.values())
        .filter((report) => report.deliveryState === "conflict")
        .map(serializePendingCollectionReport),
      pendingIdentityLookupReports: Array.from(pendingIdentityLookupReports.values())
        .filter((report) => report.deliveryState !== "conflict")
        .map(serializePendingIdentityLookupReport),
      identityLookupReportConflicts: Array.from(pendingIdentityLookupReports.values())
        .filter((report) => report.deliveryState === "conflict")
        .map(serializePendingIdentityLookupReport),
      recentTasks: [...recentTasks],
      collectionRequestDiagnostics: recentCollectionDiagnostics.read(),
      lastPollAt: pollingController?.getLastPollAt() || null,
      lastError,
      sessionRegistryRepairRequired: registryStatus.repairRequired,
      pendingCollectionAttempts: registryStatus.attempts,
      pendingTerminalSessionOutbox: registryStatus.outboxCount,
      terminalSessions: registryStatus.sessions
        .filter((session) => !["retiring", "retired"].includes(session.state))
        .map((session) => ({ ...session, connection: collectionHeartbeat.status(session.containerId), display: toTerminalSessionView(session) })),
    };
  }

  async function request(pathname, { method = "POST", body, signal } = {}) {
    let response;
    try {
      response = await fetchImpl(normalizedApiBaseUrl + pathname, {
        method,
        signal,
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
    await storage.writeSources({ sourcePath, sources });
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

  const collectionHeartbeat = createCollectionHeartbeat({
    listSessions: () => sessionRegistry.listExecutionSessions().map((session) => ({ ...session, protocolVersion: COLLECTION_SESSION_PROTOCOL_VERSION })),
    request, now, notify,
  });
  async function refreshTerminalCollectionSessionHeartbeats() {
    await ensureSessionRegistryLoaded();
    await collectionHeartbeat.poll();
  }

  // runtime 只装配跨模块依赖；三个 controller 不直接持有全局运行状态。
  let terminalSessionController;
  let collectionDispatcher;
  let collectionReportOutbox;
  let identityLookupReportOutbox;
  let recoveryController;
  const setRuntimeLastError = (value) => {
    lastError = value;
  };
  const dispatchCollectionSessionValidation = (...args) => collectionDispatcher.dispatchCollectionSessionValidation(...args);
  const clearDispatchConfirm = (...args) => collectionDispatcher.clearDispatchConfirm(...args);
  const armDispatchConfirm = (...args) => collectionDispatcher.armDispatchConfirm(...args);
  const finishTerminalSessionConfirmation = (...args) => terminalSessionController.finishTerminalSessionConfirmation(...args);
  const requireTerminalSession = (...args) => terminalSessionController.requireTerminalSession(...args);
  const terminalConfirmationMatches = (...args) => terminalSessionController.terminalConfirmationMatches(...args);
  const finishCollectionSessionValidation = (...args) => collectionDispatcher.finishCollectionSessionValidation(...args);
  const reportCollectionProgress = (...args) => collectionReportOutbox.reportCollectionProgress(...args);
  const persistPendingCollectionReports = (...args) => collectionReportOutbox.persistPendingCollectionReports(...args);
  const sendCollectionReport = (...args) => collectionReportOutbox.sendCollectionReport(...args);
  const flushPendingCollectionReports = (...args) => collectionReportOutbox.flushPendingCollectionReports(...args);
  const finishCollectionTask = (...args) => collectionReportOutbox.finishCollectionTask(...args);
  const completeCollectionTask = (...args) => collectionReportOutbox.completeCollectionTask(...args);
  const failCollectionTask = (...args) => collectionReportOutbox.failCollectionTask(...args);
  const persistPendingIdentityLookupReports = (...args) => identityLookupReportOutbox.persistPendingIdentityLookupReports(...args);
  const sendIdentityLookupReport = (...args) => identityLookupReportOutbox.sendIdentityLookupReport(...args);
  const flushPendingIdentityLookupReports = (...args) => identityLookupReportOutbox.flushPendingIdentityLookupReports(...args);
  const finishIdentityLookupTask = (...args) => identityLookupReportOutbox.finishIdentityLookupTask(...args);
  const completeIdentityLookupTask = (...args) => identityLookupReportOutbox.completeIdentityLookupTask(...args);
  const failIdentityLookupTask = (...args) => identityLookupReportOutbox.failIdentityLookupTask(...args);
  const expireTimedOutTasks = (...args) => recoveryController.expireTimedOutTasks(...args);
  const flushTerminalSessionOutbox = (...args) => recoveryController.flushTerminalSessionOutbox(...args);

  collectionReportOutbox = createCollectionReportOutbox({
    pendingCollectionReports,
    pendingReportPath: pendingCollectionReportPath,
    writePendingCollectionReports: storage.writePendingCollectionReports,
    fileSystem,
    request,
    collectionSessionRequestContext,
    now,
    normalizeText,
    dispatchCollectionSessionValidation,
    setLastError: setRuntimeLastError,
    getLastError: () => lastError,
    normalizePendingCollectionReport,
    pendingCollectionReportKey,
    findActiveSessionWork,
    executionCoordinator,
    clearDispatchConfirm,
    clearActiveSessionWork,
    pushRecent,
    notify,
  });

  identityLookupReportOutbox = createIdentityLookupReportOutbox({
    pendingIdentityLookupReports,
    pendingReportPath: pendingIdentityLookupReportPath,
    writePendingIdentityLookupReports: storage.writePendingIdentityLookupReports,
    fileSystem,
    request,
    collectionSessionRequestContext,
    now,
    normalizeText,
    setLastError: setRuntimeLastError,
    getLastError: () => lastError,
    normalizePendingIdentityLookupReport,
    pendingIdentityLookupReportKey,
    findActiveSessionWork,
    executionCoordinator,
    clearActiveSessionWork,
    pushRecent,
    notify,
  });

  recoveryController = createCollectorRuntimeRecovery({
    isContainerRunning: browserLauncher.isContainerRunning?.bind(browserLauncher),
    now,
    activeTasks,
    activeSessionWork,
    activeTerminalConfirmations,
    failTask,
    failCollectionTask,
    failIdentityLookupTask,
    finishCollectionSessionValidation,
    finishTerminalSessionConfirmation,
    ensureSessionRegistryLoaded,
    sessionRegistry,
    request,
    normalizeText,
    collectorRuntimeError,
    normalizeCollectionSessionRetirement,
    collectionSessionProtocolVersion: COLLECTION_SESSION_PROTOCOL_VERSION,
    refreshTerminalCollectionSession,
    collectionSessionReconciliation,
    terminalOutboxRetryMs,
    setLastError: setRuntimeLastError,
  });

  terminalSessionController = createTerminalSessionController({
    ensureSessionRegistryLoaded,
    sessionRegistry,
    requireText,
    collectorRuntimeError,
    activeTerminalConfirmations,
    activeSessionWork,
    activeTasks,
    now,
    executionCoordinator,
    terminalSessionConfirmationMs,
    browserLauncher,
    platformUrlForSessionValidation,
    terminalSessionProjectionPayload,
    normalizeText,
    flushTerminalSessionOutbox,
    notify,
    refreshTerminalCollectionSession,
    serializeCollectionSession,
    loadWorkstationIdentity,
    createContainerId,
    nextDefaultTerminalSessionLabel,
    terminalContainerProjectionPayload,
    dispatchCollectionSessionValidation,
    request,
    collectionSessionFromTerminalSession,
    collectionSessions,
    collectionSessionReconciliation,
    collectionSessionProtocolVersion: COLLECTION_SESSION_PROTOCOL_VERSION,
  });

  collectionDispatcher = createCollectionDispatcher({
    observeCollectionRequest: (trace, context) => recentCollectionDiagnostics.add(trace, context),
    getActiveSessionWork,
    setActiveSessionWork,
    clearActiveSessionWork,
    findActiveSessionWork,
    activeSessionWork,
    activeTasks,
    activeTerminalConfirmations,
    browserLauncher,
    executionCoordinator,
    terminalSessionConfirmationMs,
    taskTimeoutMs,
    dispatchConfirmMs,
    collectionSessionProtocolVersion: COLLECTION_SESSION_PROTOCOL_VERSION,
    collectionSessionValidationRetryMs: COLLECTION_SESSION_VALIDATION_RETRY_MS,
    ensureSessionRegistryLoaded,
    notify,
    now,
    platformUrlForCollectionValidationStep,
    platformUrlForRun,
    platformUrlForIdentityLookup,
    normalizeText,
    normalizeCollectionValidationState,
    collectorRuntimeError,
    request,
    collectionSessionRequestContext,
    requireTerminalSession,
    terminalConfirmationMatches,
    finishTerminalSessionConfirmation,
    persistCollectionSessions,
    sessionRegistry,
    setLastError: setRuntimeLastError,
    openCollectionContainer,
    serializeTask,
    failCollectionTask,
    reportCollectionProgress,
    completeIdentityLookupTask,
    failIdentityLookupTask,
    pushRecent,
  });

  const {
    createTerminalSession,
    startTerminalSessionLogin,
    startTerminalSessionCategoryConfirmation,
    openTerminalSession,
    renameTerminalSession,
    reportTerminalSessionVerification,
    deleteTerminalSession,
  } = terminalSessionController;
  const {
    takeNextCollectionSessionValidation,
    claimForCollectionSession,
    claimIdentityLookupForCollectionSession,
    takeNextCollectionTask,
    takeNextIdentityLookupTask,
  } = collectionDispatcher;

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

  pollingController = createCollectorRuntimePolling({
    getStatus,
    now,
    expireTimedOutTasks,
    flushTerminalSessionOutbox,
    refreshTerminalCollectionSessionHeartbeats,
    flushPendingCollectionReports,
    flushPendingIdentityLookupReports,
    sources,
    activeSessionWork,
    activeTasks,
    v1ExecutionEnabled,
    claimForSource,
    collectionSessions,
    getActiveSessionWork,
    claimIdentityLookupForCollectionSession,
    claimForCollectionSession,
    hasPendingReports: () => pendingCollectionReports.size || pendingIdentityLookupReports.size,
    setLastError: setRuntimeLastError,
    clearLastError: () => { lastError = null; },
    notify,
  });
  const poll = (...args) => pollingController.poll(...args);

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
        const savedSources = await storage.readSources({ sourcePath });
        for (const [key, source] of savedSources) sources.set(key, source);
        await ensureSessionRegistryLoaded();
        await executionCoordinator.recover();
        hydrateCollectionSessionsFromRegistry();
        await enqueueLegacyReadyTerminalSessionProjections();
        await reconcileTerminalSessionProfilesAtStartup();
        const savedReports = await storage.readPendingCollectionReports({ pendingReportPath: pendingCollectionReportPath });
        for (const [key, report] of savedReports) pendingCollectionReports.set(key, report);
        const savedIdentityLookupReports = await storage.readPendingIdentityLookupReports({
          pendingReportPath: pendingIdentityLookupReportPath,
        });
        for (const [key, report] of savedIdentityLookupReports) pendingIdentityLookupReports.set(key, report);
        endpoint = await bridge.listen(bridgePort);
        started = true;
        collectionHeartbeat.reset();
        await refreshTerminalCollectionSessionHeartbeats();
        heartbeatTimer = setIntervalFn(() => {
          void refreshTerminalCollectionSessionHeartbeats().catch((error) => {
            lastError = { code: "HEARTBEAT_FAILED", message: error.message, at: now().toISOString() };
            notify();
          });
        }, 5_000);
        if (typeof heartbeatTimer?.unref === "function") heartbeatTimer.unref();
        // 启动承诺应包含首轮恢复和领取；否则 stop/临时目录清理可能与仍在运行的
        // 首轮 poll 交错，留下悬挂的本机写入或错误的“已启动”状态。
        await poll();
        pollTimer = setIntervalFn(() => {
          poll().catch(() => {});
        }, pollIntervalMs);
        if (typeof pollTimer?.unref === "function") pollTimer.unref();
        notify();
        return getStatus();
      } catch (error) {
        if (releaseProfileLock) await releaseProfileLock();
        if (heartbeatTimer) clearIntervalFn(heartbeatTimer);
        heartbeatTimer = null;
        releaseProfileLock = null;
        throw error;
      }
    },
    async stop() {
      if (!started) return;
      if (pollTimer) clearIntervalFn(pollTimer);
      if (heartbeatTimer) clearIntervalFn(heartbeatTimer);
      heartbeatTimer = null;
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
      for (const task of Array.from(activeSessionWork.values())) {
        if (task.kind === "collect") {
          if (task.state === "report_persist_failed") continue;
          try {
            await failCollectionTask(Number(task.run.id), {
              status: "retrying",
              errorCode: "RUNTIME_UNAVAILABLE",
              errorMessage: "采集终端已停止",
            });
          } catch (_error) {
            // 领取 TTL 会阻止停止后的旧任务覆盖新尝试。
          }
          continue;
        }
        if (task.kind === "validation") {
          await finishCollectionSessionValidation({
            state: "failed",
            errorCode: "VALIDATION_RUNTIME_STOPPED",
            errorMessage: "采集终端已停止，会话验证将在下次启动后恢复",
            attemptId: task.attempt.id,
            revision: task.attempt.revision,
          }).catch(() => {});
          continue;
        }
        if (task.kind === "identity_lookup") {
          if (task.state === "identity_report_persist_failed") continue;
          await failIdentityLookupTask(Number(task.lookup.id), {
            errorCode: "IDENTITY_LOOKUP_RUNTIME_STOPPED",
            errorMessage: "采集终端已停止",
          }).catch(() => {});
        }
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
  defaultPendingIdentityLookupReportPath,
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
  readPendingIdentityLookupReports,
  serializeCollectionSession,
  serializePendingCollectionReport,
  serializePendingIdentityLookupReport,
  serializeSource,
  sourceKey,
  writeCollectorSources,
  writeCollectionSessions,
  writePendingCollectionReports,
  writePendingIdentityLookupReports,
};
