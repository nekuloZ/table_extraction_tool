const TARGET_KINDS = new Set(["creator", "enterprise"]);
const COLLECTION_SESSION_STATUSES = new Set([
  "unbound",
  "ready",
  "offline",
  "needs_login",
  "disabled",
]);
// 远端登录态只能由终端观察到的明确页面证据改变。未知、受限、DOM 变更等
// 都是终端本地诊断，不能把共享会话错误降级为 needs_login。
const SESSION_VALIDATION_STATES = new Set(["ready", "needs_login"]);
const SESSION_VALIDATION_EVIDENCE = Object.freeze({
  ready: "ready_page",
  needs_login: "login_page",
});
const SESSION_CAPABILITY_STATES = new Set([
  "category_confirmed",
  "category_unavailable",
  "category_failed",
]);
const CATEGORY_CATALOG_SOURCE = "buyin_daren_square";
const CATEGORY_CAPABILITY_SOURCE = "compass_rank_talent";
// 真实精选联盟完整目录当前约 7,651 个节点；上限只用于防御异常响应，
// 不能低于平台的完整公开目录，否则会把有效目录误判为无效。
const MAX_CATEGORY_CATALOG_NODES = 10000;
const MAX_CATEGORY_CAPABILITY_LEAVES = 1000;
const RUN_FAILURE_STATUSES = new Set(["failed", "login_required", "retrying"]);
const COMPETITOR_COLLECTION_PROTOCOL_VERSION = 3;
const EVIDENCE_SNAPSHOT_MAX_BYTES = 256 * 1024;
const COLLECTION_SCHEDULE_HOUR = 12;
const COLLECTION_SCHEDULE_WINDOW_MINUTES = 15;

const ERROR_CATALOG = Object.freeze({
  TERMINAL_OFFLINE: { retryable: true, terminal: false, userAction: false },
  RUNTIME_UNAVAILABLE: { retryable: true, terminal: false, userAction: false },
  EXECUTOR_UNAVAILABLE: { retryable: true, terminal: false, userAction: false },
  NETWORK_TIMEOUT: { retryable: true, terminal: false, userAction: false },
  HISTORY_PAGINATION_INCOMPLETE: { retryable: true, terminal: false, userAction: false },
  SEARCH_PAGE_NOT_READY: { retryable: true, terminal: false, userAction: false },
  PAGE_CONTEXT_NOT_READY: { retryable: true, terminal: false, userAction: false },
  SEARCH_RESULT_EMPTY_UNCONFIRMED: { retryable: true, terminal: false, userAction: false },
  LOGIN_REQUIRED: { retryable: false, terminal: true, userAction: true },
  SESSION_AUTH_EXPIRED: { retryable: false, terminal: true, userAction: true },
  AUTH_REQUIRED: { retryable: false, terminal: true, userAction: true },
  IDENTITY_MISMATCH: { retryable: false, terminal: true, userAction: true },
  ACCESS_RESTRICTED: { retryable: false, terminal: true, userAction: true },
  ACCOUNT_PERMISSION_DENIED: { retryable: false, terminal: true, userAction: true },
  NEEDS_UPGRADE: { retryable: false, terminal: false, userAction: true },
  ROUTE_UNAVAILABLE: { retryable: false, terminal: true, userAction: true },
  TARGET_ROUTE_UNAVAILABLE: { retryable: false, terminal: true, userAction: true },
  PLUGIN_UNAVAILABLE: { retryable: true, terminal: false, userAction: true },
  TARGET_NOT_FOUND: { retryable: false, terminal: true, userAction: true },
  TARGET_KIND_MISMATCH: { retryable: false, terminal: true, userAction: true },
  TARGET_IDENTITY_UNCONFIRMED: { retryable: false, terminal: true, userAction: true },
  CATEGORY_SCOPE_MISMATCH: { retryable: false, terminal: true, userAction: true },
  DOM_ADAPTER_UNVERIFIED: { retryable: false, terminal: true, userAction: true },
  PARSE_FAILED: { retryable: false, terminal: true, userAction: false },
  PARSE_CONTRACT_VIOLATION: { retryable: false, terminal: true, userAction: false },
  SESSION_PROTOCOL_MISMATCH: { retryable: false, terminal: true, userAction: true },
  SESSION_ACCOUNT_CONFLICT: { retryable: false, terminal: true, userAction: true },
  STALE_CLAIM_TOKEN: { retryable: false, terminal: true, userAction: false },
  EVIDENCE_TRUNCATED: { retryable: false, terminal: false, userAction: false },
});

const RUN_TRANSITIONS = Object.freeze({
  queued: new Set(["claimed", "failed", "missed", "cancelled", "paused_for_login"]),
  claimed: new Set(["running", "succeeded", "failed", "retrying", "login_required", "missed"]),
  running: new Set(["succeeded", "failed", "retrying", "login_required", "missed"]),
  retrying: new Set(["claimed", "failed", "missed", "cancelled", "paused_for_login"]),
  succeeded: new Set(),
  failed: new Set(),
  missed: new Set(),
  login_required: new Set(),
  paused_for_login: new Set(["queued", "cancelled"]),
  cancelled: new Set(),
});

// 受控 Outcome（目标架构 §3.2）：adapter 只能返回目录内 code；
// 不识别的 code 显式归入 adapter_unclassified_failure，禁止静默回退 PARSE_FAILED。
const SNAPSHOT_STATES = new Set([
  "records",
  "no_data",
  "auth_required",
  "needs_upgrade",
  "route_unavailable",
  "target_kind_mismatch",
  "category_scope_mismatch",
  "parse_failed",
  "executor_unavailable",
  "network_timeout",
  "history_incomplete",
  "adapter_unclassified_failure",
]);

const RUN_OUTCOMES = new Set(["completed", "blocked", "failed", "retryable"]);

const SNAPSHOT_STATE_BY_ERROR_CODE = Object.freeze({
  LOGIN_REQUIRED: "auth_required",
  SESSION_AUTH_EXPIRED: "auth_required",
  AUTH_REQUIRED: "auth_required",
  NEEDS_UPGRADE: "needs_upgrade",
  SESSION_PROTOCOL_MISMATCH: "needs_upgrade",
  ROUTE_UNAVAILABLE: "route_unavailable",
  TARGET_ROUTE_UNAVAILABLE: "route_unavailable",
  TARGET_KIND_MISMATCH: "target_kind_mismatch",
  CATEGORY_SCOPE_MISMATCH: "category_scope_mismatch",
  PARSE_FAILED: "parse_failed",
  PARSE_CONTRACT_VIOLATION: "parse_failed",
  DOM_ADAPTER_UNVERIFIED: "parse_failed",
  EXECUTOR_UNAVAILABLE: "executor_unavailable",
  RUNTIME_UNAVAILABLE: "executor_unavailable",
  TERMINAL_OFFLINE: "executor_unavailable",
  PLUGIN_UNAVAILABLE: "executor_unavailable",
  NETWORK_TIMEOUT: "network_timeout",
  HISTORY_PAGINATION_INCOMPLETE: "history_incomplete",
  SEARCH_PAGE_NOT_READY: "network_timeout",
  PAGE_CONTEXT_NOT_READY: "network_timeout",
  SEARCH_RESULT_EMPTY_UNCONFIRMED: "network_timeout",
  TARGET_IDENTITY_UNCONFIRMED: "target_kind_mismatch",
});

const OUTCOME_BY_SNAPSHOT_STATE = Object.freeze({
  records: "completed",
  no_data: "completed",
  auth_required: "blocked",
  needs_upgrade: "blocked",
  route_unavailable: "failed",
  target_kind_mismatch: "failed",
  category_scope_mismatch: "failed",
  parse_failed: "failed",
  adapter_unclassified_failure: "failed",
  executor_unavailable: "retryable",
  network_timeout: "retryable",
  history_incomplete: "retryable",
});

function snapshotStateForErrorCode(errorCode) {
  return SNAPSHOT_STATE_BY_ERROR_CODE[errorCode] || "adapter_unclassified_failure";
}

// 把 adapter 的完成/失败上报归一化为 { status, outcome, snapshotState }。
// "无数据"是成功完成的业务结果（completed/no_data），不再伪装为采集失败。
function normalizeRunCompletion(input = {}) {
  const requestedState = normalizeText(input.snapshotState || input.snapshot_state).toLowerCase();
  const snapshotState = SNAPSHOT_STATES.has(requestedState) ? requestedState : "records";
  if (snapshotState !== "records" && snapshotState !== "no_data") {
    throw collectionError("采集完成结果只支持 records 或 no_data", 409);
  }
  return {
    status: "succeeded",
    outcome: "completed",
    snapshotState,
  };
}

function outcomeForFailure(errorCode, status) {
  const snapshotState = snapshotStateForErrorCode(errorCode);
  // 状态机终态优先于错误目录：例如 TERMINAL_OFFLINE 本身可重试，
  // 但预算耗尽或人工已将 run 收敛为 failed/missed 时，工作台不能再显示 retryable。
  const outcome = ["failed", "missed"].includes(status)
    ? "failed"
    : status === "login_required"
      ? "blocked"
      : OUTCOME_BY_SNAPSHOT_STATE[snapshotState] || "failed";
  return { outcome, snapshotState };
}

// 会话健康状态机（目标架构 §3.1）：转换只能经过这里断言，
// repository、route、runtime 不得各自手写状态条件。
// - 只有绑定容器所属的、已授权设备能上报验证结果；
// - 只有真实登录验证成功才能恢复 ready；
// - 单条 run 的页面错误不得直接改写共享会话。
const SESSION_TRANSITIONS = Object.freeze({
  unbound: new Set(["ready"]),
  ready: new Set(["offline", "needs_login", "disabled", "unbound"]),
  offline: new Set(["ready", "disabled", "unbound"]),
  needs_login: new Set(["ready", "disabled", "unbound"]),
  disabled: new Set(["ready", "unbound"]),
});

function assertSessionTransition(fromStatus, toStatus) {
  const from = normalizeText(fromStatus).toLowerCase();
  const to = normalizeText(toStatus).toLowerCase();
  if (!COLLECTION_SESSION_STATUSES.has(from) || !COLLECTION_SESSION_STATUSES.has(to)) {
    throw collectionError("同行采集会话状态不正确", 409, "INVALID_SESSION_STATE");
  }
  if (from === to) return to;
  if (!SESSION_TRANSITIONS[from]?.has(to)) {
    throw collectionError(
      `同行采集会话状态不能从 ${from} 直接变为 ${to}`,
      409,
      "INVALID_SESSION_TRANSITION"
    );
  }
  return to;
}

// ===== SLA 队列策略（目标架构 §7）=====
// 12:00 是 run 的 businessDate 与计划创建时间，不是所有任务的硬失败线。
// 每个会话按队列长度、近期执行耗时和自己的 execution SLA 计算预计完成与超时。
const DEFAULT_AVG_EXECUTION_SECONDS = 5 * 60;
const MIN_AVG_EXECUTION_SECONDS = 60;
const MAX_AVG_EXECUTION_SECONDS = 30 * 60;

function normalizeAvgExecutionSeconds(value) {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return DEFAULT_AVG_EXECUTION_SECONDS;
  return Math.min(Math.max(Math.round(seconds), MIN_AVG_EXECUTION_SECONDS), MAX_AVG_EXECUTION_SECONDS);
}

// 某条 run 在会话队列里的执行截止：入队时间 + 队位 × 平均执行耗时。
function sessionExecutionSlaAt({ queueEnteredAt, position = 1, avgExecutionSeconds }) {
  const enteredAt = new Date(queueEnteredAt);
  if (!Number.isFinite(enteredAt.getTime())) return null;
  const avg = normalizeAvgExecutionSeconds(avgExecutionSeconds);
  const slot = Math.max(Number(position) || 1, 1);
  return new Date(enteredAt.getTime() + slot * avg * 1000);
}

// 预计完成时间：与 SLA 同源，用于工作台“排队中 / 第 N 位 / 预计完成”。
function sessionEstimatedFinishAt({ queueEnteredAt, position = 1, avgExecutionSeconds }) {
  return sessionExecutionSlaAt({ queueEnteredAt, position, avgExecutionSeconds });
}

function collectionError(message, status = 400, code = "") {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  if (code) error.code = code;
  return error;
}

function normalizeText(value) {
  return String(value || "").trim();
}

function requireText(value, label, maxLength = 160) {
  const text = normalizeText(value);
  if (!text) throw collectionError(`缺少${label}`);
  if (text.length > maxLength) throw collectionError(`${label}过长`);
  return text;
}

function positiveInteger(value, label) {
  const number = Number(value);
  if (!Number.isInteger(number) || number <= 0) {
    throw collectionError(`${label}不正确`);
  }
  return number;
}

function optionalPositiveInteger(value, label) {
  if (value === undefined || value === null || value === "") return null;
  return positiveInteger(value, label);
}

function normalizeProtocolVersion(value, { required = true } = {}) {
  if (value === undefined || value === null || value === "") {
    if (required) throw collectionError("缺少同行采集协议版本", 409);
    return COMPETITOR_COLLECTION_PROTOCOL_VERSION;
  }
  const version = Number(value);
  if (!Number.isInteger(version) || version <= 0) {
    throw collectionError("同行采集协议版本不正确");
  }
  if (version !== COMPETITOR_COLLECTION_PROTOCOL_VERSION) {
    throw collectionError("采集器需要升级", 409, "SESSION_PROTOCOL_MISMATCH");
  }
  return version;
}

function pageRouteForTargetKind(targetKind) {
  return targetKind === "creator" ? "buyin" : "compass";
}

function normalizeWatchTargetInput(input = {}) {
  const targetKind = requireText(input.targetKind, "同行类型", 30).toLowerCase();
  if (!TARGET_KINDS.has(targetKind)) {
    throw collectionError("同行类型只支持 creator 或 enterprise");
  }
  const name = normalizeText(input.name);
  if (name.length > 120) throw collectionError("账号名过长");
  if (targetKind === "enterprise" && !name) {
    throw collectionError("企业号需要填写与罗盘达人榜单一致的账号名");
  }
  return {
    canonicalPlatformUid: requireText(input.canonicalPlatformUid || input.douyinAccountId, "实际抖音账号", 120),
    name,
    targetKind,
    platformCategoryPath: normalizePlatformCategoryPath(input.platformCategoryPath),
    analysisSegment: normalizeText(input.analysisSegment).slice(0, 120),
    collectionSessionId: positiveInteger(input.collectionSessionId, "抖店同行采集会话"),
  };
}

function normalizeCategoryNode(value = {}, index = 0) {
  const node = value && typeof value === "object" ? value : {};
  const id = requireText(node.id, `目录节点 ${index + 1} ID`, 120);
  const parentId = normalizeText(node.parentId);
  const name = requireText(node.name, `目录节点 ${index + 1} 名称`, 120);
  const level = positiveInteger(node.level, `目录节点 ${index + 1} 层级`);
  return { id, parentId: parentId || null, name, level };
}

function normalizeCategoryCatalogSnapshot(value = {}) {
  const snapshot = value && typeof value === "object" ? value : {};
  if (normalizeText(snapshot.source) !== CATEGORY_CATALOG_SOURCE) {
    throw collectionError("平台类目目录来源不正确", 409, "INVALID_CATEGORY_CATALOG_SOURCE");
  }
  if (!Array.isArray(snapshot.nodes) || !snapshot.nodes.length || snapshot.nodes.length > MAX_CATEGORY_CATALOG_NODES) {
    throw collectionError("平台类目目录节点数量不正确", 409, "INVALID_CATEGORY_CATALOG");
  }
  const nodes = snapshot.nodes.map(normalizeCategoryNode);
  const byId = new Map();
  for (const node of nodes) {
    if (byId.has(node.id)) throw collectionError("平台类目目录存在重复节点", 409, "DUPLICATE_CATEGORY_NODE");
    byId.set(node.id, node);
  }
  for (const node of nodes) {
    if (node.parentId && !byId.has(node.parentId)) {
      throw collectionError("平台类目目录父节点不存在", 409, "INVALID_CATEGORY_PARENT");
    }
  }
  return { source: CATEGORY_CATALOG_SOURCE, nodes };
}

function normalizeCategoryCapabilitySnapshot(value = {}) {
  const snapshot = value && typeof value === "object" ? value : {};
  if (normalizeText(snapshot.source) !== CATEGORY_CAPABILITY_SOURCE) {
    throw collectionError("会话类目范围来源不正确", 409, "INVALID_CATEGORY_CAPABILITY_SOURCE");
  }
  const state = normalizeText(snapshot.state).toLowerCase();
  if (!SESSION_CAPABILITY_STATES.has(state)) {
    throw collectionError("会话类目范围状态不正确", 409, "INVALID_CATEGORY_CAPABILITY_STATE");
  }
  const leaves = Array.isArray(snapshot.supportedLeafIds) ? snapshot.supportedLeafIds : [];
  if (leaves.length > MAX_CATEGORY_CAPABILITY_LEAVES) {
    throw collectionError("会话可用类目过多", 409, "INVALID_CATEGORY_CAPABILITY");
  }
  const supportedLeafIds = [...new Set(leaves.map((item) => requireText(item, "可用类目 ID", 120)))];
  if (state === "category_confirmed" && !supportedLeafIds.length) {
    throw collectionError("已确认的会话必须至少包含一个可用类目", 409, "INVALID_CATEGORY_CAPABILITY");
  }
  if (state !== "category_confirmed" && supportedLeafIds.length) {
    throw collectionError("未确认的会话不能携带可用类目", 409, "INVALID_CATEGORY_CAPABILITY");
  }
  const checkedAt = new Date(snapshot.checkedAt);
  if (!Number.isFinite(checkedAt.getTime())) {
    throw collectionError("会话类目确认时间不正确", 409, "INVALID_CATEGORY_CAPABILITY");
  }
  return { source: CATEGORY_CAPABILITY_SOURCE, state, supportedLeafIds, checkedAt };
}

function normalizePlatformCategoryPath(value = {}) {
  const path = value && typeof value === "object" ? value : {};
  const catalogVersion = requireText(path.catalogVersion, "平台类目目录版本", 160);
  if (!Array.isArray(path.nodes) || !path.nodes.length) {
    throw collectionError("同行目标必须选择一个平台类目", 409, "MISSING_PLATFORM_CATEGORY");
  }
  const nodes = path.nodes.map(normalizeCategoryNode);
  const leafId = requireText(path.leafId, "平台类目叶子节点", 120);
  if (nodes[nodes.length - 1]?.id !== leafId) {
    throw collectionError("平台类目叶子节点不正确", 409, "INVALID_PLATFORM_CATEGORY_PATH");
  }
  const confirmedAt = new Date(path.confirmedAt);
  if (!Number.isFinite(confirmedAt.getTime())) {
    throw collectionError("平台类目确认时间不正确", 409, "INVALID_PLATFORM_CATEGORY_PATH");
  }
  return { catalogVersion, nodes, leafId, confirmedAt };
}

function normalizeVerification(value = {}) {
  const verification = value && typeof value === "object" ? value : {};
  const verifiedAt = new Date(verification.verifiedAt);
  if (!Number.isFinite(verifiedAt.getTime())) {
    throw collectionError("抖店登录验证时间不正确", 409);
  }
  return {
    verifiedAt,
    identityFingerprint: normalizeText(verification.identityFingerprint).slice(0, 240),
    errorCode: normalizeText(verification.errorCode).slice(0, 80),
  };
}

// 仅允许已绑定的本机采集终端上报非侵入式验证结论；登录凭据与 Cookie 不经过此接口。
function normalizeSessionValidation(input = {}) {
  const source = input.loginEvidence && typeof input.loginEvidence === "object" ? input.loginEvidence : input;
  const state = normalizeText(source.state).toLowerCase();
  if (!SESSION_VALIDATION_STATES.has(state)) {
    throw collectionError("抖店会话验证状态不正确");
  }
  const evidence = normalizeText(source.evidence).toLowerCase();
  if (evidence !== SESSION_VALIDATION_EVIDENCE[state]) {
    throw collectionError("抖店会话验证缺少匹配的页面证据", 409, "INVALID_SESSION_VALIDATION_EVIDENCE");
  }
  return { state, evidence };
}

function normalizeSessionConfirmation(input = {}) {
  const validation = normalizeSessionValidation(input);
  const terminalRevision = positiveInteger(input.terminalRevision, "终端确认版本");
  const confirmationAttemptId = requireText(input.confirmationAttemptId, "确认请求 ID", 120);
  if (validation.state === "needs_login") {
    return { validation, terminalRevision, confirmationAttemptId, catalogSnapshot: null, capabilitySnapshot: null };
  }
  // 精选联盟目录是平台级公共数据，不再要求每一个抖店会话重复上报。
  // 首次初始化目录时仍可携带快照，随后会话只确认自身罗盘叶子类目。
  const hasCatalogSnapshot = input.catalogSnapshot && typeof input.catalogSnapshot === "object";
  const catalogSnapshot = hasCatalogSnapshot ? normalizeCategoryCatalogSnapshot(input.catalogSnapshot) : null;
  // 首次确认分为两个真实页面步骤：先在精选联盟同步平台公共目录，再在罗盘
  // 确认当前店铺的叶子类目。目录同步不能因为第二页暂未渲染而被回滚丢失。
  const hasCapabilitySnapshot = input.capabilitySnapshot && typeof input.capabilitySnapshot === "object";
  if (!hasCapabilitySnapshot && !catalogSnapshot) {
    throw collectionError("登录确认需要平台类目目录或店铺类目范围");
  }
  const capabilitySnapshot = hasCapabilitySnapshot ? normalizeCategoryCapabilitySnapshot(input.capabilitySnapshot) : null;
  return {
    validation,
    terminalRevision,
    confirmationAttemptId,
    catalogSnapshot,
    capabilitySnapshot,
  };
}

function normalizeRunFailure(input = {}) {
  const errorCode = normalizeText(input.errorCode).toUpperCase().slice(0, 80) || "PARSE_FAILED";
  const metadata = ERROR_CATALOG[errorCode] || ERROR_CATALOG.PARSE_FAILED;
  const requestedStatus = normalizeText(input.status || "").toLowerCase();
  const status = requestedStatus || (["LOGIN_REQUIRED", "SESSION_AUTH_EXPIRED"].includes(errorCode) ? "login_required" : metadata.retryable ? "retrying" : "failed");
  if (!RUN_FAILURE_STATUSES.has(status)) {
    throw collectionError("采集失败状态不正确");
  }
  if (status === "retrying" && !metadata.retryable) {
    throw collectionError("该错误不能自动重试", 409);
  }
  return {
    status,
    errorCode,
    errorMessage: normalizeText(input.errorMessage).slice(0, 1000),
    retryable: metadata.retryable,
  };
}

function assertRunTransition(fromStatus, toStatus) {
  const current = normalizeText(fromStatus).toLowerCase();
  if (!RUN_TRANSITIONS[current]?.has(toStatus)) {
    throw collectionError("采集任务状态迁移不正确", 409, "INVALID_RUN_TRANSITION");
  }
  return toStatus;
}

function truncateEvidenceSnapshot(value) {
  const raw = JSON.stringify(value && typeof value === "object" ? value : {});
  if (Buffer.byteLength(raw, "utf8") <= EVIDENCE_SNAPSHOT_MAX_BYTES) {
    return { snapshot: JSON.parse(raw), state: "available", errorCode: "" };
  }
  return {
    snapshot: {
      truncated: true,
      byteLength: Buffer.byteLength(raw, "utf8"),
      message: "排障证据超过大小上限，已截断",
    },
    state: "truncated",
    errorCode: "EVIDENCE_TRUNCATED",
  };
}

function shanghaiParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  return Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );
}

function collectionScheduleWindow() {
  const start = String(COLLECTION_SCHEDULE_HOUR).padStart(2, "0") + ":00";
  const endMinute = COLLECTION_SCHEDULE_WINDOW_MINUTES;
  const end = String(COLLECTION_SCHEDULE_HOUR).padStart(2, "0") + ":" + String(endMinute).padStart(2, "0");
  return { start, end, label: `${start}–${end}`, timeZone: "Asia/Shanghai" };
}

function scheduledForShanghaiCollection(date = new Date()) {
  const parts = shanghaiParts(date);
  return new Date(`${parts.year}-${parts.month}-${parts.day}T${String(COLLECTION_SCHEDULE_HOUR).padStart(2, "0")}:00:00+08:00`);
}

function retryDeadlineForShanghaiCollection(date = new Date()) {
  const parts = shanghaiParts(date);
  return new Date(`${parts.year}-${parts.month}-${parts.day}T${String(COLLECTION_SCHEDULE_HOUR).padStart(2, "0")}:${String(COLLECTION_SCHEDULE_WINDOW_MINUTES).padStart(2, "0")}:00+08:00`);
}

function isShanghaiCollectionWindow(date = new Date()) {
  const parts = shanghaiParts(date);
  return Number(parts.hour) === COLLECTION_SCHEDULE_HOUR
    && Number(parts.minute) < COLLECTION_SCHEDULE_WINDOW_MINUTES;
}

function isShanghaiBeforeCollectionWindow(date = new Date()) {
  const parts = shanghaiParts(date);
  return Number(parts.hour) < COLLECTION_SCHEDULE_HOUR;
}

module.exports = {
  COLLECTION_SCHEDULE_HOUR,
  COLLECTION_SCHEDULE_WINDOW_MINUTES,
  CATEGORY_CAPABILITY_SOURCE,
  CATEGORY_CATALOG_SOURCE,
  COLLECTION_SESSION_STATUSES,
  COMPETITOR_COLLECTION_PROTOCOL_VERSION,
  DEFAULT_AVG_EXECUTION_SECONDS,
  ERROR_CATALOG,
  EVIDENCE_SNAPSHOT_MAX_BYTES,
  OUTCOME_BY_SNAPSHOT_STATE,
  RUN_FAILURE_STATUSES,
  RUN_OUTCOMES,
  SESSION_TRANSITIONS,
  SESSION_CAPABILITY_STATES,
  SESSION_VALIDATION_STATES,
  SESSION_VALIDATION_EVIDENCE,
  SNAPSHOT_STATES,
  TARGET_KINDS,
  assertRunTransition,
  assertSessionTransition,
  collectionError,
  collectionScheduleWindow,
  isShanghaiBeforeCollectionWindow,
  isShanghaiCollectionWindow,
  normalizeAvgExecutionSeconds,
  normalizeCategoryCapabilitySnapshot,
  normalizeCategoryCatalogSnapshot,
  normalizeProtocolVersion,
  normalizePlatformCategoryPath,
  normalizeSessionConfirmation,
  normalizeRunCompletion,
  normalizeRunFailure,
  normalizeSessionValidation,
  normalizeText,
  normalizeWatchTargetInput,
  outcomeForFailure,
  pageRouteForTargetKind,
  positiveInteger,
  retryDeadlineForShanghaiCollection,
  scheduledForShanghaiCollection,
  sessionEstimatedFinishAt,
  sessionExecutionSlaAt,
  snapshotStateForErrorCode,
  truncateEvidenceSnapshot,
};
