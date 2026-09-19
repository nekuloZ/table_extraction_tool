const fsPromises = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { setTimeout: delay } = require("node:timers/promises");

const TERMINAL_SESSION_REGISTRY_VERSION = 1;
const TERMINAL_SESSION_STATES = new Set([
  "created",
  "login_required",
  "verifying",
  "ready",
  "busy",
  "needs_login",
  "retiring",
  "retired",
]);
const TERMINAL_OUTBOX_OPERATIONS = new Set(["projection", "upsert", "retire"]);
const TERMINAL_ATTEMPT_STATES = new Set(["issued", "dispatched", "accepted", "finalized", "expired"]);
const ACTIVE_ATTEMPT_STATES = new Set(["issued", "dispatched", "accepted"]);

function registryError(message, code = "terminal_session_registry_error") {
  const error = new Error(message);
  error.code = code;
  error.expose = true;
  return error;
}

function text(value) {
  return String(value || "").trim();
}

function requiredText(value, label, maxLength = 240) {
  const normalized = text(value);
  if (!normalized || normalized.length > maxLength) {
    throw registryError(`${label}不正确`, "terminal_session_registry_invalid_input");
  }
  return normalized;
}

function optionalIsoTimestamp(value) {
  const normalized = text(value);
  if (!normalized) return null;
  if (!Number.isFinite(Date.parse(normalized))) {
    throw registryError("时间格式不正确", "terminal_session_registry_invalid_input");
  }
  return new Date(normalized).toISOString();
}

function positiveIntegerOrNull(value) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : null;
}

function normalizeConfirmation(input = {}) {
  const phase = text(input.phase).toLowerCase() || "idle";
  if (!new Set(["idle", "confirming", "unconfirmed"]).has(phase)) {
    throw registryError("终端会话确认状态不正确", "terminal_session_registry_invalid_session");
  }
  return {
    phase,
    previousState: phase === "idle" ? null : normalizeState(input.previousState || "created"),
    lastErrorCode: text(input.lastErrorCode).slice(0, 120) || null,
    updatedAt: optionalIsoTimestamp(input.updatedAt),
  };
}

function normalizeDeletion(input = {}) {
  const phase = text(input.phase).toLowerCase() || "idle";
  if (!new Set(["idle", "deleting", "failed"]).has(phase)) {
    throw registryError("终端会话删除状态不正确", "terminal_session_registry_invalid_session");
  }
  return {
    phase,
    lastErrorCode: text(input.lastErrorCode).slice(0, 120) || null,
    updatedAt: optionalIsoTimestamp(input.updatedAt),
  };
}

function normalizeCategoryConfirmation(input = {}) {
  const state = text(input.state).toLowerCase() || "unconfirmed";
  if (!new Set(["unconfirmed", "confirming", "confirmed"]).has(state)) {
    throw registryError("会话类目确认状态不正确", "terminal_session_registry_invalid_session");
  }
  const leafIds = Array.isArray(input.leafIds)
    ? [...new Set(input.leafIds.map((value) => text(value)).filter(Boolean))]
    : [];
  return {
    state,
    leafIds,
    updatedAt: optionalIsoTimestamp(input.updatedAt),
    lastErrorCode: text(input.lastErrorCode).slice(0, 120) || null,
  };
}

function defaultTerminalSessionRegistryPath({ agentRoot }) {
  return path.join(requiredText(agentRoot, "终端目录", 600), "terminal-session-registry.v1.json");
}

function defaultRegistryState() {
  return {
    version: TERMINAL_SESSION_REGISTRY_VERSION,
    sessions: [],
    attempts: [],
    outbox: [],
    migrations: {},
  };
}

function normalizeState(value, fallback = "created") {
  const normalized = text(value).toLowerCase() || fallback;
  if (!TERMINAL_SESSION_STATES.has(normalized)) {
    throw registryError("终端会话状态不正确", "terminal_session_registry_invalid_session");
  }
  return normalized;
}

function normalizeSession(input = {}) {
  const containerId = requiredText(input.containerId, "浏览器容器", 160);
  const remoteSessionId = positiveIntegerOrNull(input.remoteSessionId ?? input.collectionSessionId);
  return {
    id: requiredText(input.id || containerId, "终端会话 ID", 200),
    containerId,
    platform: text(input.platform || "doudian").toLowerCase() || "doudian",
    label: requiredText(input.label, "会话名称", 120),
    installationId: requiredText(input.installationId, "浏览器安装实例", 160),
    remoteSessionId,
    state: normalizeState(input.state),
    verifiedAt: optionalIsoTimestamp(input.verifiedAt ?? input.verification?.verifiedAt),
    confirmation: normalizeConfirmation(input.confirmation),
    categoryConfirmation: normalizeCategoryConfirmation(input.categoryConfirmation),
    deletion: normalizeDeletion(input.deletion),
    revision: Math.max(0, Number(input.revision) || 0),
    createdAt: optionalIsoTimestamp(input.createdAt ?? input.registeredAt) || new Date().toISOString(),
    updatedAt: optionalIsoTimestamp(input.updatedAt) || new Date().toISOString(),
    // 永不经 list() 暴露；仅终端协调器可读取并代服务端请求使用。
    deviceCredential: requiredText(input.deviceCredential, "电脑凭据", 256),
  };
}

function serializeSession(session) {
  const { deviceCredential: _deviceCredential, ...serialized } = session;
  return serialized;
}

function normalizeOutboxItem(input = {}) {
  const operation = text(input.operation).toLowerCase();
  if (!TERMINAL_OUTBOX_OPERATIONS.has(operation)) {
    throw registryError("终端同步操作不正确", "terminal_session_registry_invalid_outbox");
  }
  const revision = Number(input.revision);
  if (!Number.isInteger(revision) || revision < 1) {
    throw registryError("终端同步版本不正确", "terminal_session_registry_invalid_outbox");
  }
  return {
    id: requiredText(input.id || randomUUID(), "终端同步 ID", 120),
    operation,
    containerId: requiredText(input.containerId, "浏览器容器", 160),
    revision,
    payload: input.payload && typeof input.payload === "object" ? input.payload : {},
    createdAt: optionalIsoTimestamp(input.createdAt) || new Date().toISOString(),
    retryCount: Math.max(0, Number(input.retryCount) || 0),
    retryNotBefore: optionalIsoTimestamp(input.retryNotBefore),
    lastError: text(input.lastError).slice(0, 360) || null,
  };
}

function normalizeAttempt(input = {}) {
  const state = text(input.state).toLowerCase() || "issued";
  if (!TERMINAL_ATTEMPT_STATES.has(state)) {
    throw registryError("终端执行租约状态不正确", "terminal_session_registry_invalid_attempt");
  }
  const revision = Number(input.revision);
  if (!Number.isInteger(revision) || revision < 1) {
    throw registryError("终端执行租约版本不正确", "terminal_session_registry_invalid_attempt");
  }
  const issuedAt = optionalIsoTimestamp(input.issuedAt);
  const expiresAt = optionalIsoTimestamp(input.expiresAt);
  if (!issuedAt || !expiresAt || Date.parse(expiresAt) <= Date.parse(issuedAt)) {
    throw registryError("终端执行租约有效期不正确", "terminal_session_registry_invalid_attempt");
  }
  return {
    id: requiredText(input.id || input.attemptId || randomUUID(), "终端执行租约 ID", 120),
    containerId: requiredText(input.containerId, "浏览器容器", 160),
    remoteSessionId: positiveIntegerOrNull(input.remoteSessionId),
    runId: positiveIntegerOrNull(input.runId),
    kind: requiredText(input.kind, "终端执行租约类型", 40),
    revision,
    state,
    issuedAt,
    expiresAt,
    updatedAt: optionalIsoTimestamp(input.updatedAt) || issuedAt,
  };
}

function canTransitionAttempt(from, to) {
  if (from === to) return true;
  return {
    issued: new Set(["dispatched", "accepted", "finalized", "expired"]),
    dispatched: new Set(["accepted", "finalized", "expired"]),
    accepted: new Set(["finalized", "expired"]),
    finalized: new Set(),
    expired: new Set(),
  }[from]?.has(to) || false;
}

function legacySessionToRegistrySession(input = {}) {
  const legacyState = text(input.validation?.state).toLowerCase();
  return {
    id: text(input.containerId),
    containerId: input.containerId,
    platform: "doudian",
    label: input.label,
    installationId: input.installationId,
    remoteSessionId: input.collectionSessionId,
    state: legacyState === "needs_login" ? "needs_login" : legacyState === "ready" ? "ready" : "created",
    verifiedAt: input.verification?.verifiedAt,
    revision: 1,
    createdAt: input.registeredAt,
    updatedAt: input.registeredAt,
    deviceCredential: input.deviceCredential,
  };
}

async function writeAtomic(fileSystem, destination, contents) {
  await fileSystem.mkdir(path.dirname(destination), { recursive: true });
  const temporary = `${destination}.tmp`;
  await fileSystem.writeFile(temporary, contents, "utf8");
  // 文件替换可能被短暂占用；只重试替换，不删除原文件或重写快照。
  const retryDelays = [25, 50, 100, 200];
  for (let attempt = 0; ; attempt += 1) {
    try {
      await fileSystem.rename(temporary, destination);
      return;
    } catch (error) {
      if (!["EPERM", "EBUSY"].includes(error?.code) || attempt >= retryDelays.length) throw error;
      await delay(retryDelays[attempt]);
    }
  }
}

function createTerminalSessionRegistry({
  registryPath,
  legacySessionPath = null,
  fileSystem = fsPromises,
  now = () => new Date(),
} = {}) {
  const targetPath = requiredText(registryPath, "终端会话注册表路径", 600);
  let state = defaultRegistryState();
  let loaded = false;
  let repairRequired = null;
  let pendingWrite = Promise.resolve();

  function timestamp() {
    return now().toISOString();
  }

  function indexSessions() {
    const indexed = new Map();
    for (const rawSession of state.sessions) {
      const session = normalizeSession(rawSession);
      if (indexed.has(session.containerId)) {
        throw registryError("终端会话注册表存在重复容器", "terminal_session_registry_invalid_data");
      }
      indexed.set(session.containerId, session);
    }
    return indexed;
  }

  async function persist() {
    const contents = JSON.stringify(state, null, 2) + "\n";
    // 按调用顺序保存快照，避免等待 rename 时后续保存覆盖同一个 .tmp。
    const writing = pendingWrite.then(() => writeAtomic(fileSystem, targetPath, contents));
    pendingWrite = writing.catch(() => {});
    await writing;
  }

  async function migrateLegacy() {
    if (!legacySessionPath) return false;
    let contents;
    try {
      contents = await fileSystem.readFile(legacySessionPath, "utf8");
    } catch (error) {
      if (error?.code === "ENOENT") return false;
      throw error;
    }
    let legacy;
    try {
      legacy = JSON.parse(contents);
    } catch (_error) {
      repairRequired = {
        code: "terminal_session_registry_legacy_repair_required",
        message: "旧同行采集会话配置损坏，请先修复或保留原文件后联系管理员。",
      };
      return false;
    }
    if (Number(legacy?.version) !== 2 || !Array.isArray(legacy?.sessions)) {
      repairRequired = {
        code: "terminal_session_registry_legacy_repair_required",
        message: "旧同行采集会话配置版本无法迁移，请先修复。",
      };
      return false;
    }
    const sessions = legacy.sessions.map(legacySessionToRegistrySession).map(normalizeSession);
    const containers = new Set();
    for (const session of sessions) {
      if (containers.has(session.containerId)) {
        repairRequired = {
          code: "terminal_session_registry_legacy_repair_required",
          message: "旧同行采集会话存在重复容器，请先修复。",
        };
        return false;
      }
      containers.add(session.containerId);
    }
    const backupPath = `${legacySessionPath}.v2.backup`;
    try {
      await fileSystem.readFile(backupPath, "utf8");
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
      await writeAtomic(fileSystem, backupPath, contents);
    }
    state = {
      ...defaultRegistryState(),
      sessions,
      migrations: {
        legacyCollectionSessionsV2: {
          completedAt: timestamp(),
          sourcePath: legacySessionPath,
          backupPath,
        },
      },
    };
    await persist();
    return true;
  }

  async function load() {
    if (loaded) return getStatus();
    try {
      const parsed = JSON.parse(await fileSystem.readFile(targetPath, "utf8"));
      if (Number(parsed?.version) !== TERMINAL_SESSION_REGISTRY_VERSION) {
        repairRequired = {
          code: "terminal_session_registry_repair_required",
          message: "终端会话注册表版本无法读取，请先修复。",
        };
      } else {
        state = {
          ...defaultRegistryState(),
          ...parsed,
          sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
          attempts: Array.isArray(parsed.attempts) ? parsed.attempts : [],
          outbox: Array.isArray(parsed.outbox) ? parsed.outbox : [],
          migrations: parsed.migrations && typeof parsed.migrations === "object" ? parsed.migrations : {},
        };
        indexSessions();
      }
    } catch (error) {
      if (error?.code === "ENOENT") await migrateLegacy();
      else if (error?.name === "SyntaxError") {
        repairRequired = {
          code: "terminal_session_registry_repair_required",
          message: "终端会话注册表损坏，请先修复。",
        };
      } else {
        throw error;
      }
    }
    loaded = true;
    return getStatus();
  }

  function assertWritable() {
    if (!loaded) throw registryError("终端会话注册表尚未加载", "terminal_session_registry_not_loaded");
    if (repairRequired) throw registryError(repairRequired.message, repairRequired.code);
  }

  async function upsertSession(input = {}, options = {}) {
    assertWritable();
    const sessions = indexSessions();
    const existing = sessions.get(text(input.containerId));
    const session = normalizeSession({
      ...existing,
      ...input,
      id: existing?.id || input.id || input.containerId,
      revision: existing ? existing.revision + 1 : Math.max(1, Number(input.revision) || 1),
      createdAt: existing?.createdAt || input.createdAt || timestamp(),
      updatedAt: timestamp(),
    });
    sessions.set(session.containerId, session);
    state.sessions = Array.from(sessions.values());
    if (options.outbox) {
      state.outbox.push(normalizeOutboxItem({
        ...options.outbox,
        containerId: session.containerId,
        revision: session.revision,
        createdAt: timestamp(),
      }));
    }
    await persist();
    return serializeSession(session);
  }

  async function replaceExecutionSessions(inputs = []) {
    assertWritable();
    if (!Array.isArray(inputs)) {
      throw registryError("终端会话清单不正确", "terminal_session_registry_invalid_input");
    }
    const existing = indexSessions();
    const next = new Map();
    for (const input of inputs) {
      const previous = existing.get(text(input?.containerId));
      const session = normalizeSession({
        ...previous,
        ...input,
        id: input?.id || previous?.id || input?.containerId,
        revision: Math.max(1, Number(input?.revision) || previous?.revision || 1),
        createdAt: input?.createdAt || previous?.createdAt || timestamp(),
        updatedAt: input?.updatedAt || previous?.updatedAt || timestamp(),
      });
      if (next.has(session.containerId)) {
        throw registryError("终端会话存在重复容器", "terminal_session_registry_invalid_session");
      }
      next.set(session.containerId, session);
    }
    // 执行会话镜像只管理可调度的本地会话；退役 tombstone 不能被一次普通
    // 持久化覆盖掉，否则断网时会丢失“先退役、后删除”的恢复依据。
    for (const session of existing.values()) {
      if (["retiring", "retired"].includes(session.state) && !next.has(session.containerId)) {
        next.set(session.containerId, session);
      }
    }
    state.sessions = Array.from(next.values());
    await persist();
  }

  async function retireSession(containerId, payload = {}) {
    assertWritable();
    const sessions = indexSessions();
    const existing = sessions.get(requiredText(containerId, "浏览器容器", 160));
    if (!existing) return null;
    const pending = state.outbox
      .map(normalizeOutboxItem)
      .find((item) => item.operation === "retire" && item.containerId === existing.containerId);
    if (pending) {
      return { session: serializeSession(existing), outboxItem: { ...pending, payload: { ...pending.payload } } };
    }
    const retired = {
      ...existing,
      state: "retiring",
      deletion: normalizeDeletion({ phase: "idle" }),
      revision: existing.revision + 1,
      updatedAt: timestamp(),
    };
    sessions.set(retired.containerId, retired);
    state.sessions = Array.from(sessions.values());
    const outboxItem = normalizeOutboxItem({
      operation: "retire",
      containerId: retired.containerId,
      revision: retired.revision,
      payload: {
        ...payload,
        remoteSessionId: retired.remoteSessionId,
      },
      createdAt: timestamp(),
    });
    // 已删除的 Profile 不得再因断网期间遗留的投影/状态消息被远端重新创建。
    // retire 是该容器的最终意图，保留它并丢弃之前尚未送达的中间意图。
    state.outbox = state.outbox.filter((item) => {
      const normalized = normalizeOutboxItem(item);
      return normalized.containerId !== retired.containerId || normalized.operation === "retire";
    });
    state.outbox.push(outboxItem);
    await persist();
    return { session: serializeSession(retired), outboxItem };
  }

  async function setSessionState(containerId, nextState, options = {}) {
    assertWritable();
    const sessions = indexSessions();
    const existing = sessions.get(requiredText(containerId, "浏览器容器", 160));
    if (!existing) return null;
    const stateTarget = normalizeState(nextState);
    const updated = {
      ...existing,
      state: stateTarget,
      // 登录确认时间是终端的本机事实；不能只写入 outbox 而在下一次刷新时丢失。
      verifiedAt: options.verifiedAt === undefined
        ? existing.verifiedAt
        : optionalIsoTimestamp(options.verifiedAt),
      revision: existing.revision + 1,
      updatedAt: timestamp(),
    };
    sessions.set(existing.containerId, updated);
    state.sessions = Array.from(sessions.values());
    if (options.outbox) {
      state.outbox.push(normalizeOutboxItem({
        ...options.outbox,
        containerId: updated.containerId,
        revision: updated.revision,
        createdAt: timestamp(),
      }));
    }
    await persist();
    return serializeSession(updated);
  }

  async function setSessionConfirmation(containerId, input = {}) {
    assertWritable();
    const sessions = indexSessions();
    const existing = sessions.get(requiredText(containerId, "浏览器容器", 160));
    if (!existing) return null;
    const confirmation = normalizeConfirmation({ ...input, updatedAt: timestamp() });
    const updated = { ...existing, confirmation, updatedAt: timestamp() };
    sessions.set(existing.containerId, updated);
    state.sessions = Array.from(sessions.values());
    await persist();
    return serializeSession(updated);
  }

  async function setSessionCategoryConfirmation(containerId, input = {}) {
    assertWritable();
    const sessions = indexSessions();
    const existing = sessions.get(requiredText(containerId, "浏览器容器", 160));
    if (!existing) return null;
    const categoryConfirmation = normalizeCategoryConfirmation({ ...input, updatedAt: timestamp() });
    const updated = { ...existing, categoryConfirmation, updatedAt: timestamp() };
    sessions.set(existing.containerId, updated);
    state.sessions = Array.from(sessions.values());
    await persist();
    return serializeSession(updated);
  }

  async function setSessionDeletion(containerId, input = {}) {
    assertWritable();
    const sessions = indexSessions();
    const existing = sessions.get(requiredText(containerId, "浏览器容器", 160));
    if (!existing) return null;
    const deletion = normalizeDeletion({ ...input, updatedAt: timestamp() });
    const updated = { ...existing, deletion, updatedAt: timestamp() };
    sessions.set(existing.containerId, updated);
    state.sessions = Array.from(sessions.values());
    await persist();
    return serializeSession(updated);
  }

  async function renameSession(containerId, label, options = {}) {
    assertWritable();
    const sessions = indexSessions();
    const existing = sessions.get(requiredText(containerId, "浏览器容器", 160));
    if (!existing) return null;
    const updated = {
      ...existing,
      label: requiredText(label, "会话名称", 120),
      revision: existing.revision + 1,
      updatedAt: timestamp(),
    };
    sessions.set(existing.containerId, updated);
    state.sessions = Array.from(sessions.values());
    if (options.outbox) {
      state.outbox.push(normalizeOutboxItem({
        ...options.outbox,
        containerId: updated.containerId,
        revision: updated.revision,
        createdAt: timestamp(),
      }));
    }
    await persist();
    return serializeSession(updated);
  }

  async function discardUnregisteredSession(containerId) {
    assertWritable();
    const normalizedContainerId = requiredText(containerId, "浏览器容器", 160);
    const sessions = indexSessions();
    const existing = sessions.get(normalizedContainerId);
    if (!existing) return false;
    if (existing.remoteSessionId) {
      throw registryError("已登记会话必须先退役，不能直接删除", "terminal_session_registry_retirement_required");
    }
    sessions.delete(normalizedContainerId);
    state.sessions = Array.from(sessions.values());
    state.outbox = state.outbox.filter((item) => text(item.containerId) !== normalizedContainerId);
    await persist();
    return true;
  }

  async function enqueue(input = {}) {
    assertWritable();
    const item = normalizeOutboxItem({ ...input, createdAt: input.createdAt || timestamp() });
    state.outbox.push(item);
    await persist();
    return item;
  }

  async function issueAttempt(input = {}) {
    assertWritable();
    // 常驻终端签发前回收目标容器的过期锁，不能只依赖重启恢复。
    await expireAttempts(now(), { containerId: requiredText(input.containerId, "浏览器容器", 160) });
    const active = state.attempts
      .map(normalizeAttempt)
      .find((attempt) => attempt.containerId === text(input.containerId) && ACTIVE_ATTEMPT_STATES.has(attempt.state));
    if (active) {
      throw registryError("该浏览器容器已有进行中的执行租约", "terminal_session_registry_attempt_active");
    }
    const priorRevision = state.attempts
      .map(normalizeAttempt)
      .filter((attempt) => attempt.containerId === text(input.containerId))
      .reduce((maximum, attempt) => Math.max(maximum, attempt.revision), 0);
    const issuedAt = input.issuedAt || timestamp();
    const sessions = indexSessions();
    const session = sessions.get(requiredText(input.containerId, "浏览器容器", 160));
    if (!session) {
      throw registryError("终端执行租约缺少本机会话", "terminal_session_registry_attempt_session_missing");
    }
    const sessionState = normalizeState(input.sessionState || (text(input.kind) === "validation" ? "verifying" : "busy"));
    const attempt = normalizeAttempt({
      ...input,
      id: input.id || randomUUID(),
      revision: priorRevision + 1,
      state: "issued",
      issuedAt,
      updatedAt: issuedAt,
    });
    state.attempts.push(attempt);
    sessions.set(session.containerId, {
      ...session,
      state: sessionState,
      revision: session.revision + 1,
      updatedAt: issuedAt,
    });
    state.sessions = Array.from(sessions.values());
    await persist();
    return { ...attempt };
  }

  async function transitionAttempt(input = {}) {
    assertWritable();
    const attemptId = requiredText(input.attemptId || input.id, "终端执行租约 ID", 120);
    const revision = Number(input.revision);
    const stateTarget = text(input.state).toLowerCase();
    const index = state.attempts.findIndex((item) => text(item.id) === attemptId);
    if (index < 0) return { accepted: false, reason: "missing" };
    const current = normalizeAttempt(state.attempts[index]);
    if (!Number.isInteger(revision) || revision !== current.revision) {
      return { accepted: false, reason: "stale", attempt: { ...current } };
    }
    if (!TERMINAL_ATTEMPT_STATES.has(stateTarget) || !canTransitionAttempt(current.state, stateTarget)) {
      return { accepted: false, reason: "invalid_transition", attempt: { ...current } };
    }
    const updated = normalizeAttempt({ ...current, state: stateTarget, updatedAt: timestamp() });
    state.attempts[index] = updated;
    if (["finalized", "expired"].includes(updated.state)) {
      const sessions = indexSessions();
      const session = sessions.get(updated.containerId);
      if (session && ["busy", "verifying"].includes(session.state)) {
        sessions.set(session.containerId, {
          ...session,
          state: "ready",
          revision: session.revision + 1,
          updatedAt: updated.updatedAt,
        });
        state.sessions = Array.from(sessions.values());
      }
    }
    await persist();
    return { accepted: true, attempt: { ...updated } };
  }

  async function expireAttempts(referenceTime = now(), { containerId = "" } = {}) {
    assertWritable();
    const reference = referenceTime instanceof Date ? referenceTime : new Date(referenceTime);
    if (!Number.isFinite(reference.getTime())) {
      throw registryError("终端执行租约检查时间不正确", "terminal_session_registry_invalid_attempt");
    }
    const expired = [];
    for (let index = 0; index < state.attempts.length; index += 1) {
      const current = normalizeAttempt(state.attempts[index]);
      if (containerId && current.containerId !== containerId) continue;
      if (!ACTIVE_ATTEMPT_STATES.has(current.state) || Date.parse(current.expiresAt) > reference.getTime()) continue;
      const updated = normalizeAttempt({ ...current, state: "expired", updatedAt: timestamp() });
      state.attempts[index] = updated;
      const sessions = indexSessions();
      const session = sessions.get(updated.containerId);
      if (session && ["busy", "verifying"].includes(session.state)) {
        sessions.set(session.containerId, {
          ...session,
          state: "ready",
          revision: session.revision + 1,
          updatedAt: updated.updatedAt,
        });
        state.sessions = Array.from(sessions.values());
      }
      expired.push({ ...updated });
    }
    if (expired.length) await persist();
    return expired;
  }

  async function acknowledgeOutbox(id) {
    assertWritable();
    const normalizedId = requiredText(id, "终端同步 ID", 120);
    state.outbox = state.outbox.filter((item) => item.id !== normalizedId);
    await persist();
  }

  async function acknowledgeSessionProjection({ containerId, outboxId, remoteSessionId } = {}) {
    assertWritable();
    const normalizedContainerId = requiredText(containerId, "浏览器容器", 160);
    const normalizedOutboxId = requiredText(outboxId, "终端同步 ID", 120);
    const normalizedRemoteSessionId = positiveIntegerOrNull(remoteSessionId);
    if (!normalizedRemoteSessionId) {
      throw registryError("远端同行采集会话 ID 不正确", "terminal_session_registry_invalid_outbox");
    }
    const outboxItem = state.outbox
      .map(normalizeOutboxItem)
      .find((item) => item.id === normalizedOutboxId && item.operation === "upsert");
    if (!outboxItem || outboxItem.containerId !== normalizedContainerId) return false;
    const sessions = indexSessions();
    const session = sessions.get(normalizedContainerId);
    if (!session || ["retiring", "retired"].includes(session.state)) return false;
    // remoteSessionId 是服务端投影的回执，不是新的本机业务状态；不递增
    // revision，避免仅回写 ID 又触发一条冗余 upsert。
    sessions.set(normalizedContainerId, { ...session, remoteSessionId: normalizedRemoteSessionId });
    state.sessions = Array.from(sessions.values());
    state.outbox = state.outbox.filter((item) => text(item.id) !== normalizedOutboxId);
    await persist();
    return true;
  }

  function listOutbox() {
    return state.outbox.map(normalizeOutboxItem).map((item) => ({
      ...item,
      payload: { ...item.payload },
    }));
  }

  async function markOutboxFailed(id, { retryNotBefore, errorMessage } = {}) {
    assertWritable();
    const normalizedId = requiredText(id, "终端同步 ID", 120);
    const index = state.outbox.findIndex((item) => text(item.id) === normalizedId);
    if (index < 0) return null;
    const current = normalizeOutboxItem(state.outbox[index]);
    state.outbox[index] = normalizeOutboxItem({
      ...current,
      retryCount: current.retryCount + 1,
      retryNotBefore,
      lastError: errorMessage,
    });
    await persist();
    return { ...state.outbox[index], payload: { ...state.outbox[index].payload } };
  }

  async function finalizeRetirement({ containerId, outboxId } = {}) {
    assertWritable();
    const normalizedContainerId = requiredText(containerId, "浏览器容器", 160);
    const normalizedOutboxId = requiredText(outboxId, "终端同步 ID", 120);
    const outboxItem = state.outbox
      .map(normalizeOutboxItem)
      .find((item) => item.id === normalizedOutboxId && item.operation === "retire");
    if (!outboxItem || outboxItem.containerId !== normalizedContainerId) return false;
    const sessions = indexSessions();
    // 远端退役确认后，本机 Profile 已删除，不再保留无操作入口的“已回收”会话行。
    sessions.delete(normalizedContainerId);
    state.sessions = Array.from(sessions.values());
    state.outbox = state.outbox.filter((item) => text(item.id) !== normalizedOutboxId);
    await persist();
    return true;
  }

  function getSessionByRemoteId(remoteSessionId) {
    const target = positiveIntegerOrNull(remoteSessionId);
    if (!target) return null;
    const session = Array.from(indexSessions().values()).find((item) => item.remoteSessionId === target);
    return session ? serializeSession(session) : null;
  }

  function listSessions() {
    return Array.from(indexSessions().values()).map(serializeSession);
  }

  function listExecutionSessions() {
    return Array.from(indexSessions().values()).map((session) => ({ ...session }));
  }

  function getExecutionSessionByContainer(containerId) {
    const session = indexSessions().get(text(containerId));
    return session ? { ...session } : null;
  }

  function listAttempts() {
    return state.attempts.map(normalizeAttempt).map((attempt) => ({ ...attempt }));
  }

  function getStatus() {
    return {
      repairRequired,
      sessions: loaded && !repairRequired ? listSessions() : [],
      attempts: loaded && !repairRequired ? listAttempts() : [],
      outboxCount: loaded ? state.outbox.length : 0,
      migrations: state.migrations,
    };
  }

  return {
    load,
    getStatus,
    listSessions,
    listExecutionSessions,
    getExecutionSessionByContainer,
    getSessionByRemoteId,
    upsertSession,
    replaceExecutionSessions,
    retireSession,
    setSessionState,
    setSessionConfirmation,
    setSessionCategoryConfirmation,
    setSessionDeletion,
    renameSession,
    discardUnregisteredSession,
    enqueue,
    listOutbox,
    acknowledgeOutbox,
    acknowledgeSessionProjection,
    markOutboxFailed,
    finalizeRetirement,
    issueAttempt,
    transitionAttempt,
    expireAttempts,
    listAttempts,
  };
}

module.exports = {
  TERMINAL_SESSION_REGISTRY_VERSION,
  TERMINAL_ATTEMPT_STATES,
  createTerminalSessionRegistry,
  defaultTerminalSessionRegistryPath,
  registryError,
};
