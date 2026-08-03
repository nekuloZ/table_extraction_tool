const TARGET_KINDS = new Set(["creator", "enterprise"]);
const ACCESS_ACCOUNT_STATUSES = new Set(["active", "disabled"]);
const COLLECTION_SESSION_STATUSES = new Set([
  "unbound",
  "ready",
  "offline",
  "needs_login",
  "disabled",
]);
const SESSION_VALIDATION_STATES = new Set(["ready", "needs_login", "access_restricted"]);
const RUN_FAILURE_STATUSES = new Set(["failed", "login_required", "retrying"]);
const COMPETITOR_COLLECTION_PROTOCOL_VERSION = 2;
const EVIDENCE_SNAPSHOT_MAX_BYTES = 256 * 1024;
const COLLECTION_SCHEDULE_HOUR = 12;
const COLLECTION_SCHEDULE_WINDOW_MINUTES = 15;

const ERROR_CATALOG = Object.freeze({
  TERMINAL_OFFLINE: { retryable: true, terminal: false, userAction: false },
  RUNTIME_UNAVAILABLE: { retryable: true, terminal: false, userAction: false },
  EXECUTOR_UNAVAILABLE: { retryable: true, terminal: false, userAction: false },
  NETWORK_TIMEOUT: { retryable: true, terminal: false, userAction: false },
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
  DOM_ADAPTER_UNVERIFIED: { retryable: false, terminal: true, userAction: true },
  PARSE_FAILED: { retryable: false, terminal: true, userAction: false },
  SESSION_PROTOCOL_MISMATCH: { retryable: false, terminal: true, userAction: true },
  SESSION_ACCOUNT_CONFLICT: { retryable: false, terminal: true, userAction: true },
  STALE_CLAIM_TOKEN: { retryable: false, terminal: true, userAction: false },
  EVIDENCE_TRUNCATED: { retryable: false, terminal: false, userAction: false },
});

const RUN_TRANSITIONS = Object.freeze({
  queued: new Set(["claimed", "missed", "cancelled", "paused_for_login"]),
  claimed: new Set(["running", "succeeded", "failed", "retrying", "login_required", "missed"]),
  running: new Set(["succeeded", "failed", "retrying", "login_required", "missed"]),
  retrying: new Set(["claimed", "missed", "cancelled", "paused_for_login"]),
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
  "parse_failed",
  "executor_unavailable",
  "network_timeout",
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
  PARSE_FAILED: "parse_failed",
  DOM_ADAPTER_UNVERIFIED: "parse_failed",
  EXECUTOR_UNAVAILABLE: "executor_unavailable",
  RUNTIME_UNAVAILABLE: "executor_unavailable",
  TERMINAL_OFFLINE: "executor_unavailable",
  PLUGIN_UNAVAILABLE: "executor_unavailable",
  NETWORK_TIMEOUT: "network_timeout",
});

const OUTCOME_BY_SNAPSHOT_STATE = Object.freeze({
  records: "completed",
  no_data: "completed",
  auth_required: "blocked",
  needs_upgrade: "blocked",
  route_unavailable: "failed",
  parse_failed: "failed",
  adapter_unclassified_failure: "failed",
  executor_unavailable: "retryable",
  network_timeout: "retryable",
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
  const outcome = status === "login_required"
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

function normalizeCategories(value) {
  const source = Array.isArray(value) ? value : [];
  const seen = new Set();
  const categories = [];
  for (const item of source) {
    const category = requireText(item, "品类", 80);
    const key = category.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    categories.push(category);
  }
  if (categories.length > 20) throw collectionError("品类数量不能超过 20 个");
  return categories;
}

function pageRouteForTargetKind(targetKind) {
  return targetKind === "creator" ? "buyin" : "compass";
}

function normalizeAccessAccountInput(input = {}) {
  const status = normalizeText(input.status || "active").toLowerCase();
  if (!ACCESS_ACCOUNT_STATUSES.has(status)) {
    throw collectionError("访问账号状态不正确");
  }
  return {
    name: requireText(input.name, "抖店访问账号名称", 120),
    status,
    categories: normalizeCategories(input.categories),
  };
}

function normalizeWatchTargetInput(input = {}) {
  const targetKind = requireText(input.targetKind, "同行类型", 30).toLowerCase();
  if (!TARGET_KINDS.has(targetKind)) {
    throw collectionError("同行类型只支持 creator 或 enterprise");
  }
  const primaryCategory = normalizeText(input.primaryCategory);
  if (!primaryCategory) {
    throw collectionError("同行目标必须选择一个品类");
  }
  if (primaryCategory.length > 80) throw collectionError("主品类过长");
  // 行业与细分品类是同行分析的归属维度；主品类仍保留为抖店查询的既有口径。
  // 允许旧终端和历史目标不携带这两个字段，避免一次 UI 升级阻断既有采集任务。
  const industry = normalizeText(input.industry);
  const subCategory = normalizeText(input.subCategory);
  if (industry.length > 80) throw collectionError("行业过长");
  if (subCategory.length > 80) throw collectionError("细分品类过长");
  const name = normalizeText(input.name);
  if (name.length > 120) throw collectionError("账号名过长");
  if (targetKind === "enterprise" && !name) {
    throw collectionError("企业号需要填写与罗盘达人榜单一致的账号名");
  }
  return {
    douyinAccountId: requireText(input.douyinAccountId, "抖音号", 120),
    name,
    targetKind,
    industry,
    primaryCategory,
    subCategory,
    // 新流程以独立浏览器会话作为登录态唯一事实。访问账号仅保留给历史记录，
    // 不再是创建同行目标或会话的前置条件。
    accessAccountId: optionalPositiveInteger(input.accessAccountId, "抖店访问账号"),
    collectionSessionId: positiveInteger(input.collectionSessionId, "抖店同行采集会话"),
  };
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

function normalizeSessionRegistration(input = {}) {
  return {
    accessAccountId: optionalPositiveInteger(input.accessAccountId, "抖店访问账号"),
    containerId: requireText(input.containerId, "浏览器容器", 160),
    label: requireText(input.label, "同行采集会话名称", 120),
    protocolVersion: normalizeProtocolVersion(input.protocolVersion),
    verification: normalizeVerification(input.verification),
    legacySourceScope:
      input.legacySourceScope && typeof input.legacySourceScope === "object"
        ? input.legacySourceScope
        : {},
  };
}

function normalizeSessionPatch(input = {}) {
  const patch = {};
  if (input.label !== undefined) patch.label = requireText(input.label, "同行采集会话名称", 120);
  if (input.status !== undefined) {
    throw collectionError("会话状态只能由采集电脑验证或服务端健康检查更新", 409);
  }
  if (!Object.keys(patch).length) throw collectionError("没有可更新的会话字段");
  return patch;
}

// 仅允许已绑定的本机采集终端上报非侵入式验证结论；登录凭据与 Cookie 不经过此接口。
function normalizeSessionValidation(input = {}) {
  const state = normalizeText(input.state).toLowerCase();
  if (!SESSION_VALIDATION_STATES.has(state)) {
    throw collectionError("抖店会话验证状态不正确");
  }
  return { state };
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
  ACCESS_ACCOUNT_STATUSES,
  COLLECTION_SCHEDULE_HOUR,
  COLLECTION_SCHEDULE_WINDOW_MINUTES,
  COLLECTION_SESSION_STATUSES,
  COMPETITOR_COLLECTION_PROTOCOL_VERSION,
  DEFAULT_AVG_EXECUTION_SECONDS,
  ERROR_CATALOG,
  EVIDENCE_SNAPSHOT_MAX_BYTES,
  OUTCOME_BY_SNAPSHOT_STATE,
  RUN_FAILURE_STATUSES,
  RUN_OUTCOMES,
  SESSION_TRANSITIONS,
  SESSION_VALIDATION_STATES,
  SNAPSHOT_STATES,
  TARGET_KINDS,
  assertRunTransition,
  assertSessionTransition,
  collectionError,
  collectionScheduleWindow,
  isShanghaiBeforeCollectionWindow,
  isShanghaiCollectionWindow,
  normalizeAccessAccountInput,
  normalizeAvgExecutionSeconds,
  normalizeProtocolVersion,
  normalizeRunCompletion,
  normalizeRunFailure,
  normalizeSessionValidation,
  normalizeSessionPatch,
  normalizeSessionRegistration,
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
