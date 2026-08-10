const { toShanghaiDate } = require("../db/time");
const {
  COMPETITOR_COLLECTION_PROTOCOL_VERSION,
  assertRunTransition,
  assertSessionTransition,
  collectionScheduleWindow,
  collectionError,
  isShanghaiBeforeCollectionWindow,
  isShanghaiCollectionWindow,
  normalizeAvgExecutionSeconds,
  normalizeProtocolVersion,
  normalizeRunCompletion,
  normalizeRunFailure,
  normalizeSessionConfirmation,
  normalizeText,
  normalizeWatchTargetInput,
  outcomeForFailure,
  pageRouteForTargetKind,
  positiveInteger,
  retryDeadlineForShanghaiCollection,
  scheduledForShanghaiCollection,
  truncateEvidenceSnapshot,
} = require("../domain/competitor-collection");

const RETRY_DELAYS_MS = [60_000, 3 * 60_000, 5 * 60_000];
const PROJECTION_RETRY_DELAYS_MS = [60_000, 3 * 60_000, 5 * 60_000];
const PROJECTION_LEASE_TTL_SECONDS = 5 * 60;
// 登录态验证由终端每 7 天触发；服务端只投影这项调度事实，不能另设一套周期。
const COLLECTION_SESSION_VALIDATION_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;

// 管理器模型的执行进度阶段：终端与插件按此词表回报，Web 据以展示任务卡在哪一环。
const COLLECTION_RUN_PROGRESS_STAGES = new Set([
  "claimed",
  "environment_ready",
  "dispatched",
  "capturing",
  "reported",
]);
const TERMINAL_SESSION_STATES = new Set([
  "created",
  "login_required",
  "verifying",
  "ready",
  "busy",
  "needs_login",
]);
const TERMINAL_CONTAINER_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function rowText(row, snakeCase, camelCase = "") {
  return String(row?.[snakeCase] ?? row?.[camelCase] ?? "").trim();
}

function rowNumber(row, snakeCase, camelCase = "") {
  const value = Number(row?.[snakeCase] ?? row?.[camelCase]);
  return Number.isFinite(value) ? value : null;
}

// 采集目标是分类的唯一归属。页面 DOM 返回的抖音号可能为空或滞后，
// 投影时必须以 run 固化的目标身份覆盖，避免资料库只留下展示名而失去分类关联。
function projectionPayloadForCollectionRun(run = {}, resultSnapshot = {}) {
  const target = run?.target_snapshot || run?.targetSnapshot || {};
  const targetDouyinAccountId = rowText(target, "douyinAccountId", "douyinAccountId");
  const profile = resultSnapshot?.profile && typeof resultSnapshot.profile === "object"
    ? resultSnapshot.profile
    : {};
  const search = resultSnapshot?.search && typeof resultSnapshot.search === "object"
    ? resultSnapshot.search
    : {};

  return {
    keyword: targetDouyinAccountId || rowText(search, "keyword") || rowText(resultSnapshot?.target, "douyinAccountId"),
    // 目标已在创建时由用户确认；不能让页面采集到的空值把它冲掉。
    opened: targetDouyinAccountId
      ? { ...profile, douyinAccountId: targetDouyinAccountId }
      : profile,
    overview: resultSnapshot?.overview || {},
    sceneTable: resultSnapshot?.history || {},
  };
}

function collectionRecoveryState({ status, lastErrorCode, protocolVersion }) {
  const errorCode = String(lastErrorCode || "").toUpperCase();
  if (Number(protocolVersion) !== COMPETITOR_COLLECTION_PROTOCOL_VERSION) return "VERSION_UNSUPPORTED";
  if (status === "offline") return "OFFLINE";
  // 当前验证已恢复为 ready 时，历史失败诊断不能继续覆盖当前可执行状态。
  if (status === "ready") return "READY";
  if (["ACCESS_RESTRICTED", "ACCOUNT_PERMISSION_DENIED"].includes(errorCode)) return "ACCESS_RESTRICTED";
  if (["ROUTE_UNAVAILABLE", "TARGET_ROUTE_UNAVAILABLE", "IDENTITY_MISMATCH"].includes(errorCode)) return errorCode === "TARGET_ROUTE_UNAVAILABLE" ? "ROUTE_UNAVAILABLE" : errorCode;
  if (status === "needs_login" || ["LOGIN_REQUIRED", "SESSION_AUTH_EXPIRED", "AUTH_REQUIRED"].includes(errorCode)) return "AUTH_REQUIRED";
  return "READY";
}

function recoveryActionFor(state) {
  return {
    AUTH_REQUIRED: "reauthenticate",
    IDENTITY_MISMATCH: "switch_account",
    ACCESS_RESTRICTED: "review_access",
    ROUTE_UNAVAILABLE: "review_route",
    OFFLINE: "check_terminal",
    VERSION_UNSUPPORTED: "update_terminal",
    CATEGORY_UNAVAILABLE: "select_another_session",
    CATEGORY_CONFIRMING: "wait_for_confirmation",
    READY: "none",
  }[state] || "none";
}

function nextSessionValidationAt(verifiedAt, recoveryState) {
  if (recoveryState !== "READY" || !verifiedAt) return null;
  const verified = new Date(verifiedAt);
  if (!Number.isFinite(verified.getTime())) return null;
  return new Date(verified.getTime() + COLLECTION_SESSION_VALIDATION_INTERVAL_MS).toISOString();
}

// 登录与类目能力各自有独立投影；这里只有服务端可以把二者收敛为可执行结论。
// Web、终端、插件都不得自行通过“最近成功”或展示文本推导 isReady。
function collectionSessionReadiness(row) {
  const status = rowText(row, "effective_status") || rowText(row, "status");
  const protocolVersion = rowNumber(row, "protocol_version", "protocolVersion");
  const capabilityState = rowText(row, "capability_state", "capabilityState");
  const supportedLeafIds = row?.supported_leaf_ids ?? row?.supportedLeafIds ?? [];
  const leafCount = Array.isArray(supportedLeafIds) ? supportedLeafIds.length : 0;
  if (protocolVersion !== COMPETITOR_COLLECTION_PROTOCOL_VERSION) {
    return { isReady: false, code: "needs_upgrade", leafCount };
  }
  if (status !== "ready") {
    return { isReady: false, code: status === "needs_login" ? "login_required" : "session_not_ready", leafCount };
  }
  if (capabilityState === "category_confirmed" && leafCount > 0) {
    return { isReady: true, code: "ready", leafCount };
  }
  if (capabilityState === "category_unavailable") {
    return { isReady: false, code: "category_unavailable", leafCount };
  }
  return { isReady: false, code: "category_confirming", leafCount };
}

function normalizeTerminalSessionProjection(input = {}) {
  const localState = normalizeText(input.state).toLowerCase();
  if (!TERMINAL_SESSION_STATES.has(localState)) {
    throw collectionError("终端会话状态不正确", 409, "INVALID_TERMINAL_SESSION_STATE");
  }
  const revision = positiveInteger(input.revision, "终端会话版本");
  const containerId = normalizeText(input.containerId);
  if (!TERMINAL_CONTAINER_ID_PATTERN.test(containerId)) {
    throw collectionError("终端浏览器容器 ID 必须是全局 UUID", 409, "INVALID_TERMINAL_CONTAINER_ID");
  }
  return {
    containerId,
    label: normalizeText(input.label),
    localState,
    // 远端只保存已经明确的登录结论。创建、验证中和执行中都是终端本地过程，
    // 只能刷新投影版本/心跳，绝不能把既有 ready 会话降级成 needs_login。
    status: ["ready", "busy"].includes(localState)
      ? "ready"
      : ["login_required", "needs_login"].includes(localState)
        ? "needs_login"
        : null,
    revision,
    verifiedAt: input.verifiedAt || null,
    protocolVersion: normalizeProtocolVersion(input.protocolVersion),
  };
}

function serializeCollectionSession(row) {
  if (!row) return null;
  const status = rowText(row, "effective_status") || rowText(row, "status") || "ready";
  const lastErrorCode = rowText(row, "last_error_code", "lastErrorCode");
  const protocolVersion = rowNumber(row, "protocol_version", "protocolVersion");
  const readiness = collectionSessionReadiness(row);
  const recoveryState = readiness.code === "category_unavailable"
    ? "CATEGORY_UNAVAILABLE"
    : readiness.code === "category_confirming"
      ? "CATEGORY_CONFIRMING"
      : collectionRecoveryState({ status, lastErrorCode, protocolVersion });
  return {
    id: rowNumber(row, "id"),
    label: rowText(row, "label"),
    deviceId: rowText(row, "owner_device_id", "ownerDeviceId"),
    deviceLabel: rowText(row, "device_label", "deviceLabel"),
    containerId: rowText(row, "container_id", "containerId"),
    containerLabel: rowText(row, "container_label", "containerLabel"),
    status,
    protocolVersion,
    verifiedAt: row.verified_at || row.verifiedAt || null,
    lastHeartbeatAt: row.last_heartbeat_at || row.lastHeartbeatAt || null,
    lastSuccessAt: row.last_success_at || row.lastSuccessAt || null,
    lastErrorCode,
    displayBusy: Boolean(row.display_busy ?? row.displayBusy),
    readiness: {
      isReady: readiness.isReady,
      code: readiness.code,
    },
    capability: {
      catalogVersion: rowText(row, "capability_catalog_version", "capabilityCatalogVersion") || null,
      state: rowText(row, "capability_state", "capabilityState") || "category_failed",
      revision: rowNumber(row, "capability_revision", "capabilityRevision") || 0,
      checkedAt: row.capability_checked_at || row.capabilityCheckedAt || null,
      supportedLeafCount: readiness.leafCount,
      failureCode: rowText(row, "capability_failure_code", "capabilityFailureCode") || null,
    },
    createdAt: row.created_at || row.createdAt || null,
    updatedAt: row.updated_at || row.updatedAt || null,
    validation: {
      intervalHours: COLLECTION_SESSION_VALIDATION_INTERVAL_MS / (60 * 60 * 1000),
      lastValidatedAt: row.verified_at || row.verifiedAt || null,
      nextValidationAt: nextSessionValidationAt(row.verified_at || row.verifiedAt || null, recoveryState),
    },
    recovery: {
      state: recoveryState,
      action: recoveryActionFor(recoveryState),
      diagnosticCode: recoveryState === "READY" ? null : lastErrorCode || null,
      identityVerifiedAt: row.verified_at || row.verifiedAt || null,
      terminal: {
        deviceLabel: rowText(row, "device_label", "deviceLabel"),
        status: rowText(row, "device_status", "deviceStatus") || "unknown",
        lastHeartbeatAt: row.last_heartbeat_at || row.lastHeartbeatAt || null,
        protocolVersion,
        requiredProtocolVersion: COMPETITOR_COLLECTION_PROTOCOL_VERSION,
      },
    },
  };
}

function serializeWatchTarget(row) {
  if (!row) return null;
  const targetKind = rowText(row, "target_kind", "targetKind");
  return {
    id: rowNumber(row, "id"),
    douyinAccountId: rowText(row, "douyin_account_id", "douyinAccountId"),
    canonicalPlatformUid: rowText(row, "canonical_platform_uid", "canonicalPlatformUid") || rowText(row, "douyin_account_id", "douyinAccountId"),
    name: rowText(row, "name", "targetName") || rowText(row, "target_name", "targetName"),
    targetKind,
    platformCategoryPath: row.platform_category_path || row.platformCategoryPath || {},
    analysisSegment: rowText(row, "analysis_segment", "analysisSegment"),
    collectionSessionId: rowNumber(row, "collection_session_id", "collectionSessionId"),
    collectionSessionLabel: rowText(row, "collection_session_label", "collectionSessionLabel"),
    collectionSessionStatus: rowText(row, "collection_session_status", "collectionSessionStatus"),
    pageRoute: targetKind ? pageRouteForTargetKind(targetKind) : "",
    deletedAt: row.deleted_at || row.deletedAt || null,
    createdAt: row.created_at || row.createdAt || null,
    updatedAt: row.updated_at || row.updatedAt || null,
  };
}

function serializeCollectionRun(row, { includeClaimToken = false } = {}) {
  if (!row) return null;
  const serialized = {
    id: rowNumber(row, "id"),
    watchTargetId: rowNumber(row, "watch_target_id", "watchTargetId"),
    collectionSessionId: rowNumber(row, "collection_session_id", "collectionSessionId"),
    collectionSessionLabel: rowText(row, "collection_session_label", "collectionSessionLabel"),
    pageRoute: rowText(row, "page_route", "pageRoute"),
    triggerType: rowText(row, "trigger_type", "triggerType"),
    scheduledFor: row.scheduled_for || row.scheduledFor || null,
    businessDate: rowText(row, "business_date", "businessDate"),
    status: rowText(row, "status"),
    attemptCount: rowNumber(row, "attempt_count", "attemptCount") || 0,
    nextAttemptAt: row.next_attempt_at || row.nextAttemptAt || null,
    retryDeadlineAt: row.retry_deadline_at || row.retryDeadlineAt || null,
    executorDeviceId: rowText(row, "executor_device_id", "executorDeviceId"),
    targetSnapshot: row.target_snapshot || row.targetSnapshot || {},
    sourceSnapshot: row.source_snapshot || row.sourceSnapshot || {},
    resultSnapshot: row.result_snapshot || row.resultSnapshot || {},
    evidenceState: rowText(row, "evidence_state", "evidenceState") || "none",
    outcome: rowText(row, "outcome"),
    snapshotState: rowText(row, "snapshot_state", "snapshotState"),
    projectionStatus: rowText(row, "projection_status", "projectionStatus"),
    projectionError: rowText(row, "projection_error", "projectionError"),
    projectionAttemptCount: rowNumber(row, "projection_attempt_count", "projectionAttemptCount") || 0,
    projectionRetryAfter: row.projection_retry_after || row.projectionRetryAfter || null,
    projectionLeaseExpiresAt: row.projection_lease_expires_at || row.projectionLeaseExpiresAt || null,
    queueEnteredAt: row.queue_entered_at || row.queueEnteredAt || null,
    executionSlaAt: row.execution_sla_at || row.executionSlaAt || null,
    errorCode: rowText(row, "error_code", "errorCode"),
    errorMessage: rowText(row, "error_message", "errorMessage"),
    progress: rowText(row, "progress"),
    executorInfo: row.executor_info && typeof row.executor_info === "object" ? row.executor_info : row.executorInfo || {},
    claimedAt: row.claimed_at || row.claimedAt || null,
    claimExpiresAt: row.claim_expires_at || row.claimExpiresAt || null,
    capturedAt: row.captured_at || row.capturedAt || null,
    finishedAt: row.finished_at || row.finishedAt || null,
    createdAt: row.created_at || row.createdAt || null,
    updatedAt: row.updated_at || row.updatedAt || null,
  };
  // 领取凭据只交给本机运行器，绝不能经由 Web 列表或详情接口暴露。
  if (includeClaimToken) {
    serialized.claimToken = rowText(row, "claim_token", "claimToken");
  }
  return serialized;
}

function targetInputFromRow(row, input = {}) {
  return {
    canonicalPlatformUid: input.canonicalPlatformUid ?? input.douyinAccountId ?? row.canonical_platform_uid ?? row.douyin_account_id,
    name: input.name ?? row.name ?? row.target_name,
    targetKind: input.targetKind ?? row.target_kind,
    platformCategoryPath: input.platformCategoryPath ?? row.platform_category_path,
    analysisSegment: input.analysisSegment ?? row.analysis_segment,
    collectionSessionId: input.collectionSessionId ?? row.collection_session_id,
  };
}

function serializeIdentityLookup(row, { includeClaimToken = false } = {}) {
  if (!row) return null;
  const serialized = {
    id: rowNumber(row, "id"),
    requestId: rowText(row, "request_id", "requestId"),
    collectionSessionId: rowNumber(row, "collection_session_id", "collectionSessionId"),
    accountName: rowText(row, "account_name", "accountName"),
    status: rowText(row, "status"),
    candidates: Array.isArray(row.candidates) ? row.candidates : [],
    errorCode: rowText(row, "error_code", "errorCode") || null,
    errorMessage: rowText(row, "error_message", "errorMessage") || null,
    expiresAt: row.expires_at || row.expiresAt || null,
    completedAt: row.completed_at || row.completedAt || null,
    createdAt: row.created_at || row.createdAt || null,
    updatedAt: row.updated_at || row.updatedAt || null,
  };
  if (includeClaimToken) serialized.claimToken = rowText(row, "claim_token", "claimToken");
  return serialized;
}

function normalizeIdentityCandidates(value) {
  if (!Array.isArray(value) || value.length > 20) {
    throw collectionError("企业号候选结果不正确", 409, "INVALID_IDENTITY_CANDIDATES");
  }
  const seen = new Set();
  return value.map((candidate, index) => {
    const item = candidate && typeof candidate === "object" ? candidate : {};
    const canonicalPlatformUid = normalizeText(item.canonicalPlatformUid).slice(0, 120);
    const name = normalizeText(item.name).slice(0, 120);
    if (!canonicalPlatformUid || !name) {
      throw collectionError(`企业号候选 ${index + 1} 缺少稳定 UID 或名称`, 409, "INVALID_IDENTITY_CANDIDATE");
    }
    if (seen.has(canonicalPlatformUid)) return null;
    seen.add(canonicalPlatformUid);
    return {
      canonicalPlatformUid,
      name,
      followerCount: normalizeText(item.followerCount).slice(0, 60),
      shortId: normalizeText(item.shortId).slice(0, 60),
      brand: normalizeText(item.brand).slice(0, 120),
      organization: normalizeText(item.organization).slice(0, 120),
      profileUrl: normalizeText(item.profileUrl).slice(0, 500),
    };
  }).filter(Boolean);
}

function retryAtFor(run, current) {
  if (rowText(run, "trigger_type", "triggerType") === "manual") {
    // 手动补抓最多两次领取。下一轮开始时间仍沿用现有退避；repository 再以
    // max(服务器操作时间, nextAttemptAt) + 5 分钟写入独立 claim deadline。
    const claimedAttempts = Math.max(0, rowNumber(run, "attempt_count", "attemptCount"));
    if (claimedAttempts >= 2) return null;
    const attempt = Math.max(0, claimedAttempts - 1);
    const delay = RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)];
    return new Date(current.getTime() + delay);
  }
  const deadline = new Date(run?.retry_deadline_at || run?.retryDeadlineAt || "");
  const attempt = Math.max(0, Number(run?.attempt_count || run?.attemptCount || 1) - 1);
  const delay = RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)];
  const candidate = new Date(current.getTime() + delay);
  if (!Number.isFinite(deadline.getTime()) || candidate.getTime() >= deadline.getTime()) return null;
  return candidate;
}

function projectionRetryAtFor(run, current) {
  const attempt = Math.max(1, rowNumber(run, "projection_attempt_count", "projectionAttemptCount") || 1);
  const delay = PROJECTION_RETRY_DELAYS_MS[Math.min(attempt - 1, PROJECTION_RETRY_DELAYS_MS.length - 1)];
  return new Date(current.getTime() + delay).toISOString();
}

function hasProjectionPayload(run = {}) {
  const resultSnapshot = run.result_snapshot || run.resultSnapshot || {};
  return Boolean(resultSnapshot.profile && typeof resultSnapshot.profile === "object" && Object.keys(resultSnapshot.profile).length);
}

function healthState(row) {
  const status = rowText(row, "run_status", "runStatus");
  const sessionStatus = rowText(row, "session_status", "sessionStatus");
  if (sessionStatus === "needs_login" || status === "login_required" || status === "paused_for_login") {
    return "needs_login";
  }
  if (Number(row.protocol_version ?? row.protocolVersion) !== COMPETITOR_COLLECTION_PROTOCOL_VERSION) {
    return "needs_upgrade";
  }
  if (status === "succeeded") return "succeeded";
  if (!status || status === "missed" || status === "failed") return "missing";
  return "pending";
}

function createCompetitorCollectionService({
  repository,
  browserSessionContainerService,
  competitorService = null,
  now = () => new Date(),
  claimTtlSeconds = 15 * 60,
} = {}) {
  if (!repository) throw new Error("competitor collection repository is required");
  if (!browserSessionContainerService) {
    throw new Error("competitor collection requires browser session container service");
  }

  async function requireCollectionSession(sessionId, { allowDisabled = false, requireReady = false } = {}) {
    const session = await repository.getCollectionSession(sessionId);
    if (!session) throw collectionError("抖店同行采集会话不存在", 404);
    const sessionStatus = rowText(session, "effective_status") || rowText(session, "status");
    if (!allowDisabled && ["unbound", "disabled"].includes(sessionStatus)) {
      throw collectionError("同行采集会话当前不可用", 409);
    }
    const readiness = collectionSessionReadiness(session);
    if (requireReady && !readiness.isReady) {
      const messageByCode = {
        login_required: "同行采集会话需要重新登录",
        category_unavailable: "该抖店账号没有可查询的平台类目",
        category_confirming: "同行采集会话正在确认店铺类目范围",
        needs_upgrade: "采集器需要升级",
      };
      throw collectionError(messageByCode[readiness.code] || "同行采集会话未就绪", 409, readiness.code);
    }
    if (!requireReady && rowNumber(session, "protocol_version") !== COMPETITOR_COLLECTION_PROTOCOL_VERSION) {
      throw collectionError("采集器需要升级", 409, "SESSION_PROTOCOL_MISMATCH");
    }
    return session;
  }

  async function bindTargetCategoryToSession(target, session) {
    const catalogVersion = rowText(session, "capability_catalog_version", "capabilityCatalogVersion");
    const capabilityRevision = rowNumber(session, "capability_revision", "capabilityRevision") || 0;
    const supportedLeafIds = session.supported_leaf_ids ?? session.supportedLeafIds ?? [];
    if (target.platformCategoryPath.catalogVersion !== catalogVersion) {
      throw collectionError("平台类目目录已更新，请重新选择类目", 409, "category_catalog_stale");
    }
    if (!Array.isArray(supportedLeafIds) || !supportedLeafIds.includes(target.platformCategoryPath.leafId)) {
      throw collectionError("当前抖店会话不能查询该平台类目", 409, "category_unavailable");
    }
    if (typeof repository.getPlatformCategoryPath !== "function") {
      throw collectionError("服务端尚不支持平台类目目录", 503);
    }
    const rows = await repository.getPlatformCategoryPath({
      catalogVersion,
      leafId: target.platformCategoryPath.leafId,
    });
    if (!rows.length || rows[rows.length - 1]?.node_id !== target.platformCategoryPath.leafId) {
      throw collectionError("平台类目已不存在，请重新选择", 409, "category_catalog_stale");
    }
    return {
      ...target,
      capabilityRevision,
      platformCategoryPath: {
        catalogVersion,
        confirmedAt: session.capability_checked_at || session.capabilityCheckedAt || now().toISOString(),
        leafId: target.platformCategoryPath.leafId,
        nodes: rows.map((row) => ({
          id: row.node_id,
          parentId: row.parent_node_id || null,
          name: row.name,
          level: Number(row.level),
        })),
      },
    };
  }

  function categoryCatalogDto({ capability, nodes }) {
    const supportedLeafIds = capability?.supported_leaf_ids ?? capability?.supportedLeafIds ?? [];
    const byId = new Map(nodes.map((node) => [String(node.node_id), node]));
    const visibleIds = new Set();
    for (const leafId of supportedLeafIds) {
      let current = byId.get(String(leafId));
      while (current && !visibleIds.has(String(current.node_id))) {
        visibleIds.add(String(current.node_id));
        current = current.parent_node_id ? byId.get(String(current.parent_node_id)) : null;
      }
    }
    return {
      catalogVersion: rowText(capability, "catalog_version", "catalogVersion") || null,
      capabilityRevision: rowNumber(capability, "capability_revision", "capabilityRevision") || 0,
      checkedAt: capability?.checked_at || capability?.checkedAt || null,
      supportedLeafIds: Array.isArray(supportedLeafIds) ? supportedLeafIds : [],
      nodes: nodes
        .filter((node) => visibleIds.has(String(node.node_id)))
        .map((node) => ({
          id: String(node.node_id),
          parentId: node.parent_node_id ? String(node.parent_node_id) : null,
          name: rowText(node, "name"),
          level: Number(node.level),
        })),
    };
  }

  async function requireAuthorizedTerminalSessionContext(input = {}, { allowProtocolUpgrade = false } = {}) {
    const sessionId = positiveInteger(input.collectionSessionId, "抖店同行采集会话");
    const protocolVersion = normalizeProtocolVersion(input.protocolVersion);
    const session = await repository.getCollectionSession(sessionId);
    if (!session) throw collectionError("抖店同行采集会话不存在", 404);
    if (!allowProtocolUpgrade && rowNumber(session, "protocol_version") !== protocolVersion) {
      throw collectionError("采集器需要升级", 409, "SESSION_PROTOCOL_MISMATCH");
    }
    const context = await browserSessionContainerService.getAuthorizedTerminalDeviceContext({
      deviceId: input.deviceId || input.installationId,
      deviceCredential: input.deviceCredential,
    });
    if (String(context.device.id) !== rowText(session, "owner_device_id")) {
      throw collectionError("同行采集会话属于另一台电脑", 409);
    }
    return { session, context, protocolVersion };
  }

  // 终端会把网络失败的最终回传落盘后重试。若服务端已经落库、但响应在链路中
  // 丢失，同一 claim 的重放应确认既有结果，而不是把终端永久卡在待回传状态。
  function isIdempotentRunReport(run, { deviceId, claimToken, status }) {
    if (
      status === "retrying"
      && rowText(run, "status") === "retrying"
      && rowText(run, "executor_device_id", "executorDeviceId") === String(deviceId)
      && rowText(run, "claim_token", "claimToken") === claimToken
    ) return true;
    return rowText(run, "status") === status
      && rowText(run, "executor_device_id", "executorDeviceId") === String(deviceId)
      && rowText(run, "terminal_report_claim_token", "terminalReportClaimToken") === claimToken;
  }

  // 终端已经拿到的任务可能在网络回传前被调度器标记 missed。
  // 同一电脑、同一 claim 的最终结果仍是该次执行的权威事实，应当一次性收敛；
  // 不允许借此恢复 retrying，避免过期任务重新进入调度。
  function isLateMissedRunReport(run, { deviceId, claimToken }) {
    return rowText(run, "status") === "missed"
      && rowText(run, "trigger_type", "triggerType") === "scheduled"
      && rowText(run, "executor_device_id", "executorDeviceId") === String(deviceId)
      && rowText(run, "late_report_claim_token", "lateReportClaimToken") === claimToken;
  }

  function isFinalRunReportConflict(run, { deviceId, claimToken }) {
    return ["succeeded", "failed", "missed", "login_required", "cancelled"].includes(rowText(run, "status"))
      && rowText(run, "executor_device_id", "executorDeviceId") === String(deviceId)
      && rowText(run, "terminal_report_claim_token", "terminalReportClaimToken") === claimToken;
  }

  function isTerminalRun(run) {
    return ["succeeded", "failed", "missed", "login_required", "cancelled"].includes(rowText(run, "status"));
  }

  // run 事件时间线（目标架构 §5.1）：只追加，payload 在此统一脱敏——
  // 只保留业务字段，禁止 Cookie、凭据、页面全文。
  async function emitRunEvent({
    runId = null,
    eventType,
    targetId = null,
    collectionSessionId = null,
    deviceId = "",
    adapter = "",
    outcome = "",
    errorCode = "",
    detail = {},
  }) {
    if (typeof repository.appendRunEvent !== "function") return null;
    const safeDetail = {};
    for (const [key, value] of Object.entries(detail || {})) {
      if (value === undefined || value === null || value === "") continue;
      safeDetail[key] = typeof value === "string" ? value.slice(0, 300) : value;
    }
    try {
      return await repository.appendRunEvent({
        runId,
        eventType,
        occurredAt: now(),
        targetId,
        collectionSessionId,
        deviceId,
        adapter,
        outcome,
        errorCode,
        payload: safeDetail,
      });
    } catch (error) {
      // 事件是观测旁路：写失败绝不影响采集主流程
      console.error("同行采集事件写入失败", error?.message || error);
      return null;
    }
  }

  // SLA 队列（目标架构 §7）：按会话重算待执行队列的执行截止。
  async function recomputeSessionSla(collectionSessionId) {
    if (typeof repository.recomputeCollectionSessionSla !== "function") return;
    const sessionId = Number(collectionSessionId);
    if (!Number.isInteger(sessionId) || sessionId <= 0) return;
    let avg = null;
    if (typeof repository.avgExecutionSecondsForSession === "function") {
      avg = await repository.avgExecutionSecondsForSession({ collectionSessionId: sessionId });
    }
    await repository.recomputeCollectionSessionSla({
      collectionSessionId: sessionId,
      avgExecutionSeconds: normalizeAvgExecutionSeconds(avg),
    });
  }

  async function finalizeClaimedProjection(run) {
    const runId = rowNumber(run, "id");
    const leaseToken = rowText(run, "projection_lease_token", "projectionLeaseToken");
    if (!runId || !leaseToken || typeof repository.finishCollectionRunProjection !== "function") return null;

    try {
      if (!competitorService || typeof competitorService.importPayload !== "function") {
        throw new Error("competitor profile import service is unavailable");
      }
      await competitorService.importPayload(
        projectionPayloadForCollectionRun(run, run.result_snapshot || run.resultSnapshot || {})
      );
      const saved = await repository.finishCollectionRunProjection({
        runId,
        leaseToken,
        projectionStatus: "succeeded",
      });
      if (saved) {
        await emitRunEvent({
          runId,
          eventType: "projection_succeeded",
          targetId: rowNumber(run, "watch_target_id"),
          collectionSessionId: rowNumber(run, "collection_session_id"),
          outcome: "completed",
        });
      }
      return saved;
    } catch (error) {
      const projectionError = String(error?.message || error).slice(0, 500);
      const saved = await repository.finishCollectionRunProjection({
        runId,
        leaseToken,
        projectionStatus: "failed",
        projectionError,
        projectionRetryAfter: projectionRetryAtFor(run, now()),
      });
      if (saved) {
        await emitRunEvent({
          runId,
          eventType: "projection_failed",
          targetId: rowNumber(run, "watch_target_id"),
          collectionSessionId: rowNumber(run, "collection_session_id"),
          outcome: "failed",
          errorCode: error?.code || "PROJECTION_FAILED",
          detail: { message: projectionError },
        });
      }
      return saved;
    }
  }

  async function attemptProjection({ runId = null, force = false } = {}) {
    if (typeof repository.claimNextRepairableProjection !== "function") {
      return { claimed: false, run: runId ? await repository.getCollectionRun(runId) : null };
    }
    const claimed = await repository.claimNextRepairableProjection({
      runId,
      force,
      now: now(),
      leaseTtlSeconds: PROJECTION_LEASE_TTL_SECONDS,
    });
    if (!claimed) return { claimed: false, run: runId ? await repository.getCollectionRun(runId) : null };
    return { claimed: true, run: await finalizeClaimedProjection(claimed) };
  }

  return {
    async listSessions() {
      return (await repository.listCollectionSessions()).map(serializeCollectionSession);
    },

    async createIdentityLookup(input = {}) {
      const requestId = normalizeText(input.requestId).slice(0, 120);
      const accountName = normalizeText(input.accountName).slice(0, 120);
      const collectionSessionId = positiveInteger(input.collectionSessionId, "抖店同行采集会话");
      if (!requestId || !accountName) throw collectionError("请输入企业号账号名后再查询", 409, "IDENTITY_LOOKUP_INPUT_REQUIRED");
      await requireCollectionSession(collectionSessionId, { requireReady: true });
      const existing = await repository.getIdentityLookupByRequestId(requestId);
      if (existing) {
        if (Number(existing.collection_session_id) !== collectionSessionId || rowText(existing, "account_name") !== accountName) {
          throw collectionError("查询请求与原始输入不一致，请重新查询", 409, "IDENTITY_LOOKUP_REQUEST_CONFLICT");
        }
        return serializeIdentityLookup(existing);
      }
      const created = await repository.createIdentityLookup({
        requestId,
        collectionSessionId,
        accountName,
        expiresAt: new Date(now().getTime() + 30 * 60 * 1000).toISOString(),
      });
      return serializeIdentityLookup(created);
    },

    async getIdentityLookup(id) {
      const lookup = await repository.getIdentityLookup(positiveInteger(id, "身份查询 ID"));
      if (!lookup) throw collectionError("企业号查询不存在", 404, "IDENTITY_LOOKUP_NOT_FOUND");
      return serializeIdentityLookup(lookup);
    },

    async claimNextIdentityLookup(input = {}) {
      const { session, context } = await requireAuthorizedTerminalSessionContext(input);
      const lookup = await repository.claimNextIdentityLookup({
        deviceId: context.device.id,
        collectionSessionId: session.id,
        claimTtlSeconds,
        now: now(),
      });
      return serializeIdentityLookup(lookup, { includeClaimToken: true });
    },

    async completeIdentityLookup(id, input = {}) {
      const lookupId = positiveInteger(id, "身份查询 ID");
      const claimToken = normalizeText(input.claimToken);
      if (!claimToken) throw collectionError("缺少身份查询领取凭据", 409, "STALE_IDENTITY_LOOKUP_CLAIM");
      const { context } = await requireAuthorizedTerminalSessionContext(input);
      const saved = await repository.completeIdentityLookup({
        id: lookupId,
        deviceId: context.device.id,
        claimToken,
        candidates: normalizeIdentityCandidates(input.candidates),
      });
      if (!saved) throw collectionError("身份查询已过期或不属于当前终端", 409, "STALE_IDENTITY_LOOKUP_CLAIM");
      return serializeIdentityLookup(saved);
    },

    async failIdentityLookup(id, input = {}) {
      const lookupId = positiveInteger(id, "身份查询 ID");
      const claimToken = normalizeText(input.claimToken);
      const { context } = await requireAuthorizedTerminalSessionContext(input);
      const saved = await repository.failIdentityLookup({
        id: lookupId,
        deviceId: context.device.id,
        claimToken,
        errorCode: normalizeText(input.errorCode).slice(0, 80) || "IDENTITY_LOOKUP_FAILED",
        errorMessage: normalizeText(input.errorMessage).slice(0, 1000) || "企业号查询失败",
      });
      if (!saved) throw collectionError("身份查询已过期或不属于当前终端", 409, "STALE_IDENTITY_LOOKUP_CLAIM");
      return serializeIdentityLookup(saved);
    },

    async getPlatformCategoryCatalogStatus() {
      if (typeof repository.getLatestPlatformCategoryCatalog !== "function") {
        throw collectionError("服务端尚不支持平台类目目录", 503);
      }
      const catalog = await repository.getLatestPlatformCategoryCatalog();
      return {
        available: Boolean(catalog?.catalog_version),
        catalogVersion: rowText(catalog, "catalog_version") || null,
        source: rowText(catalog, "source") || null,
        updatedAt: catalog?.created_at || null,
        nodeCount: Number(catalog?.node_count || 0),
      };
    },

    async getSessionCategoryCatalog(sessionId) {
      const session = await requireCollectionSession(sessionId, { requireReady: true });
      if (typeof repository.getCollectionSessionCategoryCatalog !== "function") {
        throw collectionError("服务端尚不支持平台类目目录", 503);
      }
      const catalog = await repository.getCollectionSessionCategoryCatalog({ collectionSessionId: session.id });
      const dto = categoryCatalogDto(catalog);
      if (!dto.catalogVersion || !dto.nodes.length || !dto.supportedLeafIds.length) {
        throw collectionError("当前会话没有可用的平台类目", 409, "category_unavailable");
      }
      return dto;
    },

    // 终端专用投影：会话是唯一登录态事实；Web 只读，不能重绑或修改它。
    async projectTerminalSession(input = {}) {
      const projection = normalizeTerminalSessionProjection(input);
      if (!projection.containerId || projection.containerId.length > 160) {
        throw collectionError("浏览器容器不正确");
      }
      if (!projection.label || projection.label.length > 120) {
        throw collectionError("会话名称不正确");
      }
      const context = await browserSessionContainerService.getAuthorizedTerminalContainerContext({
        deviceId: input.deviceId,
        deviceCredential: input.deviceCredential,
        containerId: projection.containerId,
      });
      if (context.container.mode !== "isolated") {
        throw collectionError("同行采集会话必须使用独立浏览器容器", 409, "SESSION_REQUIRES_ISOLATED_CONTAINER");
      }
      if (context.connections.length) {
        throw collectionError("同行采集专用会话不能复用数据连接容器", 409, "SESSION_CONTAINER_CONNECTED");
      }
      if (typeof repository.upsertTerminalCollectionSession !== "function") {
        throw collectionError("服务端尚不支持终端会话投影", 503);
      }
      const result = await repository.upsertTerminalCollectionSession({
        deviceId: context.device.id,
        containerId: projection.containerId,
        label: projection.label,
        status: projection.status,
        revision: projection.revision,
        protocolVersion: projection.protocolVersion,
        verifiedAt: projection.status === "ready" ? projection.verifiedAt || now().toISOString() : null,
      });
      if (result.outcome === "owner_conflict") {
        throw collectionError("浏览器容器已由另一台电脑管理", 409, "SESSION_OWNER_CONFLICT");
      }
      if (result.outcome === "retired") {
        throw collectionError("浏览器容器已退役，不能重新登记", 409, "SESSION_CONTAINER_RETIRED");
      }
      if (["stale", "idempotent"].includes(result.outcome)) {
        return serializeCollectionSession(result.session);
      }
      await emitRunEvent({
        eventType: "terminal_session_projected",
        collectionSessionId: rowNumber(result.session, "id"),
        deviceId: context.device.id,
        detail: { containerId: projection.containerId, revision: projection.revision, localState: projection.localState, outcome: result.outcome },
      });
      return serializeCollectionSession(result.session);
    },

    async retireSession(input = {}) {
      const expectedContainerId = normalizeText(input.expectedContainerId);
      if (!expectedContainerId || expectedContainerId.length > 160) {
        throw collectionError("待清理浏览器容器不正确");
      }
      // 退役是本机已删除容器的终结事件。允许 v2 记录由 v3 终端清理，
      // 否则旧协议遗留项会永久停在 outbox 并干扰“可用会话”统计。
      const { session } = await requireAuthorizedTerminalSessionContext(input, { allowProtocolUpgrade: true });
      // 退役是生命周期终结：ready/offline/needs_login → unbound（设计 §3.1）
      assertSessionTransition(
        rowText(session, "effective_status") || rowText(session, "status") || "ready",
        "unbound"
      );
      const retired = await repository.retireCollectionSession({
        collectionSessionId: session.id,
        expectedContainerId,
      });
      if (retired.outcome === "missing") throw collectionError("抖店同行采集会话不存在", 404);
      await emitRunEvent({
        eventType: "session_unbound",
        collectionSessionId: session.id,
        deviceId: rowText(session, "owner_device_id"),
        detail: { action: "retire", pausedRunCount: retired.pausedRunCount },
      });
      return {
        session: serializeCollectionSession(retired.session),
        pausedRunCount: retired.pausedRunCount,
        outcome: retired.outcome,
        // stale_container 是一个已确认的旧事件，而不是应由终端无限重试的失败。
        errorCode: retired.outcome === "stale_container" ? "STALE_CONTAINER_EVENT" : null,
      };
    },

    async reportSessionValidation(input = {}) {
      const confirmation = normalizeSessionConfirmation(input);
      const { session, context } = await requireAuthorizedTerminalSessionContext(input, { allowProtocolUpgrade: true });
      const currentStatus = rowText(session, "effective_status") || rowText(session, "status") || "unbound";
      assertSessionTransition(currentStatus, confirmation.validation.state === "ready" ? "ready" : "needs_login");
      if (typeof repository.confirmCollectionSessionValidation !== "function") {
        throw collectionError("服务端尚不支持同行会话 v3 确认", 503);
      }
      const result = await repository.confirmCollectionSessionValidation({
        collectionSessionId: session.id,
        protocolVersion: COMPETITOR_COLLECTION_PROTOCOL_VERSION,
        terminalRevision: confirmation.terminalRevision,
        confirmationAttemptId: confirmation.confirmationAttemptId,
        validation: confirmation.validation,
        catalogSnapshot: confirmation.catalogSnapshot,
        capabilitySnapshot: confirmation.capabilitySnapshot,
      });
      if (result.outcome === "missing") throw collectionError("抖店同行采集会话不存在", 404);
      if (result.outcome === "catalog_unavailable") {
        throw collectionError("平台类目目录尚未初始化，请在终端重新确认可采集类目", 409, "catalog_unavailable");
      }
      if (result.outcome === "invalid_category_capability") {
        throw collectionError("电商罗盘返回的类目不在当前平台目录中，请重新确认", 409, "invalid_category_capability");
      }
      if (result.outcome === "confirmation_conflict") {
        throw collectionError("同一终端确认版本的数据不一致，请刷新终端状态后重试", 409, "confirmation_conflict");
      }
      if (["confirmed", "idempotent"].includes(result.outcome)) {
        await emitRunEvent({
          eventType: confirmation.validation.state === "ready" ? "session_ready" : "session_needs_login",
          collectionSessionId: session.id,
          deviceId: context.device.id,
          errorCode: confirmation.validation.state === "needs_login" ? "SESSION_AUTH_EXPIRED" : "",
          detail: {
            action: "validation",
            outcome: result.outcome,
            from: currentStatus,
            evidence: confirmation.validation.evidence,
            terminalRevision: confirmation.terminalRevision,
            catalogVersion: result.catalogVersion || "",
            capabilityRevision: result.capabilityRevision || "",
          },
        });
      }
      return { ...serializeCollectionSession(result.session), confirmation: { outcome: result.outcome } };
    },

    async listWatchTargets({ includeDeleted = false } = {}) {
      return (await repository.listCollectionWatchTargets({ includeDeleted })).map(serializeWatchTarget);
    },

    async createWatchTarget(input = {}) {
      const target = normalizeWatchTargetInput(input);
      const session = await requireCollectionSession(target.collectionSessionId, { requireReady: true });
      const normalizedTarget = await bindTargetCategoryToSession(target, session);
      try {
        return serializeWatchTarget(await repository.createCollectionWatchTarget(normalizedTarget));
      } catch (error) {
        if (error?.code === "23505") {
          throw collectionError("该实际抖音账号已有同行目标，请编辑已有目标", 409, "duplicate_competitor_target");
        }
        throw error;
      }
    },

    async updateWatchTarget(id, input = {}) {
      const targetId = positiveInteger(id, "同行目标 ID");
      const current = await repository.getCollectionWatchTarget(targetId, { includeDeleted: true });
      if (!current) throw collectionError("同行目标不存在", 404);
      if (current.deleted_at) throw collectionError("已删除同行目标不能修改", 409);
      const target = normalizeWatchTargetInput(targetInputFromRow(current, input));
      if (Number(target.collectionSessionId) !== rowNumber(current, "collection_session_id")) {
        const active = await repository.hasActiveCollectionRunsForTarget({ targetId });
        if (active) {
          throw collectionError("同行目标有执行中的采集任务，完成后再选择新会话", 409, "TARGET_SESSION_CHANGE_BLOCKED");
        }
      }
      const session = await requireCollectionSession(target.collectionSessionId, { requireReady: true });
      const normalizedTarget = await bindTargetCategoryToSession(target, session);
      try {
        return serializeWatchTarget(await repository.updateCollectionWatchTarget(targetId, normalizedTarget));
      } catch (error) {
        if (error?.code === "23505") {
          throw collectionError("该实际抖音账号已有同行目标，请编辑已有目标", 409, "duplicate_competitor_target");
        }
        throw error;
      }
    },

    async deleteWatchTarget(id) {
      const targetId = positiveInteger(id, "同行目标 ID");
      const deleted = await repository.softDeleteCollectionWatchTarget(targetId);
      if (!deleted) throw collectionError("同行目标不存在", 404);
      return { id: targetId, deleted: true };
    },

    async listRuns({ limit, beforeId } = {}) {
      return (await repository.listCollectionRuns({ limit, beforeId })).map(serializeCollectionRun);
    },

    async listDailyHealth({ businessDate = toShanghaiDate(now()) } = {}) {
      const [rows, manualRows] = await Promise.all([
        repository.listCollectionHealth({ businessDate }),
        typeof repository.countCollectionManualRuns === "function"
          ? repository.countCollectionManualRuns({ businessDate })
          : Promise.resolve([]),
      ]);
      const targets = rows.map((row) => ({
        watchTargetId: rowNumber(row, "watch_target_id"),
        douyinAccountId: rowText(row, "douyin_account_id"),
        targetKind: rowText(row, "target_kind"),
        primaryCategory: rowText(row, "primary_category"),
        collectionSessionId: rowNumber(row, "collection_session_id"),
        collectionSessionLabel: rowText(row, "collection_session_label"),
        state: healthState(row),
        runId: rowNumber(row, "run_id"),
        runStatus: rowText(row, "run_status"),
        errorCode: rowText(row, "error_code"),
        errorMessage: rowText(row, "error_message"),
        scheduledFor: row.scheduled_for || null,
        finishedAt: row.finished_at || null,
      }));
      const counts = targets.reduce((summary, item) => {
        summary[item.state] = (summary[item.state] || 0) + 1;
        return summary;
      }, {});
      const manualCounts = manualRows.reduce((summary, row) => {
        const status = rowText(row, "status") || "unknown";
        summary[status] = Number(row?.count || 0);
        return summary;
      }, {});
      const computedAt = now().toISOString();
      return {
        businessDate,
        scheduleWindow: collectionScheduleWindow(),
        computedAt,
        scheduled: { counts, targets },
        manual: { counts: manualCounts },
        // 保留 v2 既有字段，前端可分批迁移到 scheduled/manual 分组。
        counts,
        targets,
      };
    },

    async reconcileScheduledRuns({ current = now() } = {}) {
      const date = new Date(current);
      if (!Number.isFinite(date.getTime())) throw collectionError("定时采集时间不正确");
      const scheduledFor = scheduledForShanghaiCollection(date);
      const retryDeadlineAt = retryDeadlineForShanghaiCollection(date);
      // 每分钟 tick 在 12:00 之前也必须收敛手动任务；deadline 由 repository
      // 使用数据库时间原子处理，并同时落对应的自动状态事件。
      const beforeReconciliation = typeof repository.reconcileCollectionRunDeadlines === "function"
        ? await repository.reconcileCollectionRunDeadlines()
        : { missed: 0, retrying: 0, failed: 0 };
      if (isShanghaiBeforeCollectionWindow(date)) {
        return {
          scheduledFor,
          created: 0,
          queued: 0,
          missed: beforeReconciliation.missed || 0,
          automaticTransitions: beforeReconciliation,
        };
      }
      // 目标架构 §7：12:00 是建单时间不是硬失败线；12:15 后补建的单正常排队，
      // missed 只由会话级 execution_sla_at 触发（markExpiredCollectionRuns）。
      const created = await repository.createScheduledCollectionRuns({
        scheduledFor,
        businessDate: toShanghaiDate(date),
        retryDeadlineAt,
        now: date,
      });
      for (const run of created) {
        await emitRunEvent({
          runId: rowNumber(run, "id"),
          eventType: "run_queued",
          targetId: rowNumber(run, "watch_target_id"),
          collectionSessionId: rowNumber(run, "collection_session_id"),
          detail: { triggerType: "scheduled", businessDate: toShanghaiDate(date) },
        });
      }
      const sessionIds = new Set(created.map((run) => rowNumber(run, "collection_session_id")).filter(Boolean));
      for (const sessionId of sessionIds) {
        await recomputeSessionSla(sessionId);
      }
      const afterReconciliation = typeof repository.reconcileCollectionRunDeadlines === "function"
        ? await repository.reconcileCollectionRunDeadlines()
        : { missed: await repository.markExpiredCollectionRuns({ now: date }), retrying: 0, failed: 0 };
      return {
        scheduledFor,
        created: created.length,
        queued: created.filter((run) => rowText(run, "status") === "queued").length,
        missed: (beforeReconciliation.missed || 0) + (afterReconciliation.missed || 0),
        automaticTransitions: {
          missed: (beforeReconciliation.missed || 0) + (afterReconciliation.missed || 0),
          retrying: (beforeReconciliation.retrying || 0) + (afterReconciliation.retrying || 0),
          failed: (beforeReconciliation.failed || 0) + (afterReconciliation.failed || 0),
        },
      };
    },

    async repairPendingProjections({ limit = 10, deadlineAt = null } = {}) {
      const max = Math.max(1, Math.min(50, Number(limit) || 10));
      const deadline = deadlineAt ? new Date(deadlineAt) : null;
      let attempted = 0;
      let succeeded = 0;
      let failed = 0;
      let stoppedByDeadline = false;

      while (attempted < max) {
        if (deadline && Number.isFinite(deadline.getTime()) && now().getTime() >= deadline.getTime()) {
          stoppedByDeadline = true;
          break;
        }
        const result = await attemptProjection();
        if (!result.claimed) break;
        attempted += 1;
        const status = rowText(result.run, "projection_status", "projectionStatus");
        if (status === "succeeded") succeeded += 1;
        if (status === "failed") failed += 1;
      }

      return { attempted, succeeded, failed, stoppedByDeadline };
    },

    async createManualRun(targetId) {
      const normalizedTargetId = positiveInteger(targetId, "同行目标 ID");
      const target = await repository.getCollectionWatchTarget(normalizedTargetId);
      if (!target || target.deleted_at) throw collectionError("同行目标不存在", 404);
      await requireCollectionSession(target.collection_session_id, { requireReady: true });
      const creation = await repository.createManualCollectionRun({
        watchTargetId: normalizedTargetId,
        collectionSessionId: target.collection_session_id,
        scheduledFor: now(),
        businessDate: toShanghaiDate(now()),
      });
      // repository 新协议返回 { run, created }，但保留对旧实现/测试替身的兼容。
      const created = creation?.run || creation;
      const inserted = creation?.run ? Boolean(creation.created) : Boolean(created);
      if (!created) throw collectionError("同行采集会话当前不可用", 409);
      await recomputeSessionSla(target.collection_session_id);
      if (inserted) {
        await emitRunEvent({
          runId: rowNumber(created, "id"),
          eventType: "run_queued",
          targetId: normalizedTargetId,
          collectionSessionId: target.collection_session_id,
          detail: { triggerType: "manual", businessDate: toShanghaiDate(now()) },
        });
      }
      return serializeCollectionRun(created);
    },

    async claimNextRun(input = {}) {
      const { session, context } = await requireAuthorizedTerminalSessionContext(input);
      const claimed = await repository.claimNextCollectionRun({
        deviceId: context.device.id,
        collectionSessionId: session.id,
        claimTtlSeconds,
        now: now(),
      });
      if (!claimed) return null;
      await repository.touchCollectionSession({
        id: session.id,
        protocolVersion: COMPETITOR_COLLECTION_PROTOCOL_VERSION,
      });
      await recomputeSessionSla(session.id);
      await emitRunEvent({
        runId: rowNumber(claimed, "id"),
        eventType: "run_claimed",
        targetId: rowNumber(claimed, "watch_target_id"),
        collectionSessionId: session.id,
        deviceId: context.device.id,
        detail: { attemptCount: rowNumber(claimed, "attempt_count") || 1 },
      });
      return serializeCollectionRun(claimed, { includeClaimToken: true });
    },

    async completeRun(id, input = {}) {
      const runId = positiveInteger(id, "采集任务 ID");
      const claimToken = normalizeText(input.claimToken);
      if (!claimToken) throw collectionError("缺少任务领取凭据", 409, "STALE_CLAIM_TOKEN");
      const { session, context } = await requireAuthorizedTerminalSessionContext(input);
      const currentRun = await repository.getCollectionRun(runId);
      if (!currentRun) throw collectionError("采集任务不存在", 404);
      if (rowNumber(currentRun, "collection_session_id") !== Number(session.id)) {
        throw collectionError("采集任务不属于当前同行采集会话", 409, "STALE_CLAIM_TOKEN");
      }
      if (isIdempotentRunReport(currentRun, {
        deviceId: context.device.id,
        claimToken,
        status: "succeeded",
      })) {
        const projection = await attemptProjection({ runId });
        return serializeCollectionRun(projection.run || await repository.getCollectionRun(runId));
      }
      const lateMissedReport = isLateMissedRunReport(currentRun, {
        deviceId: context.device.id,
        claimToken,
      });
      if (!lateMissedReport && isFinalRunReportConflict(currentRun, {
        deviceId: context.device.id,
        claimToken,
      })) {
        throw collectionError("采集结果与服务端最终状态冲突，请人工核对", 409, "TERMINAL_REPORT_CONFLICT");
      }
      if (!lateMissedReport && isTerminalRun(currentRun)) {
        throw collectionError("采集任务已由其它终端或过期领取结果收敛", 409, "STALE_CLAIM_TOKEN");
      }
      if (!lateMissedReport) assertRunTransition(rowText(currentRun, "status"), "succeeded");
      // 受控 Outcome（目标架构 §3.2）：completed/records 与 completed/no_data 都是成功完成
      const completion = normalizeRunCompletion({
        ...input,
        snapshotState:
          input.snapshotState ||
          input.resultSnapshot?.snapshotState ||
          input.resultSnapshot?.snapshot_state,
      });
      const evidence = truncateEvidenceSnapshot(input.evidenceSnapshot || {});
      const willProject = completion.snapshotState !== "no_data" && hasProjectionPayload({ resultSnapshot: input.resultSnapshot || {} });
      const initialProjectionStatus = completion.snapshotState === "no_data"
        ? "skipped_no_data"
        : (willProject ? "pending" : "skipped_no_profile");
      const row = await repository.completeCollectionRun({
        runId,
        deviceId: context.device.id,
        claimToken,
        resultSnapshot: input.resultSnapshot || {},
        evidenceSnapshot: evidence.snapshot,
        evidenceState: evidence.state,
        evidenceErrorCode: evidence.errorCode,
        capturedAt: input.capturedAt || now(),
        outcome: completion.outcome,
        snapshotState: completion.snapshotState,
        projectionStatus: initialProjectionStatus,
        allowLateMissedClaim: lateMissedReport,
      });
      if (!row) throw collectionError("采集任务已过期或不属于当前终端", 409, "STALE_CLAIM_TOKEN");
      const acceptedLateReport = lateMissedReport || (
        rowText(row, "trigger_type", "triggerType") === "scheduled"
        && rowText(row, "late_report_claim_token", "lateReportClaimToken") === claimToken
      );
      await repository.touchCollectionSession({
        id: session.id,
        protocolVersion: COMPETITOR_COLLECTION_PROTOCOL_VERSION,
        succeeded: true,
      });
      await emitRunEvent({
        runId,
        eventType: "run_succeeded",
        targetId: rowNumber(currentRun, "watch_target_id"),
        collectionSessionId: session.id,
        deviceId: context.device.id,
        outcome: "completed",
        detail: { snapshotState: completion.snapshotState, lateReport: acceptedLateReport || undefined },
      });
      // run 成功与资料库投影分离。保存 pending 后再领取 lease，崩溃和重复上报可安全重放。
      const projection = willProject ? await attemptProjection({ runId }) : { run: row };
      await recomputeSessionSla(session.id);
      return serializeCollectionRun(projection.run || await repository.getCollectionRun(runId));
    },

    async retryProjection(id) {
      const runId = positiveInteger(id, "采集任务 ID");
      const run = await repository.getCollectionRun(runId);
      if (!run) throw collectionError("采集任务不存在", 404);
      if (
        rowText(run, "status") !== "succeeded"
        || rowText(run, "projection_status", "projectionStatus") !== "failed"
        || !hasProjectionPayload(run)
      ) {
        throw collectionError("当前任务不能重试资料库投影", 409, "PROJECTION_NOT_RETRYABLE");
      }
      const result = await attemptProjection({ runId, force: true });
      if (!result.claimed) throw collectionError("资料库投影正在由其它任务处理", 409, "PROJECTION_RETRY_IN_PROGRESS");
      return serializeCollectionRun(result.run || await repository.getCollectionRun(runId));
    },

    async failRun(id, input = {}) {
      const runId = positiveInteger(id, "采集任务 ID");
      const claimToken = normalizeText(input.claimToken);
      if (!claimToken) throw collectionError("缺少任务领取凭据", 409, "STALE_CLAIM_TOKEN");
      const failure = normalizeRunFailure(input);
      const currentRun = await repository.getCollectionRun(runId);
      if (!currentRun) throw collectionError("采集任务不存在", 404);
      const { session, context } = await requireAuthorizedTerminalSessionContext(input);
      if (rowNumber(currentRun, "collection_session_id") !== Number(session.id)) {
        throw collectionError("采集任务不属于当前同行采集会话", 409, "STALE_CLAIM_TOKEN");
      }
      let status = failure.status;
      const retryAt = status === "retrying" ? retryAtFor(currentRun, now()) : null;
      if (status === "retrying" && !retryAt) {
        status = rowText(currentRun, "trigger_type", "triggerType") === "manual" ? "failed" : "missed";
      }
      if (isIdempotentRunReport(currentRun, {
        deviceId: context.device.id,
        claimToken,
        status,
      })) {
        return serializeCollectionRun(currentRun);
      }
      const lateMissedReport = status !== "retrying" && isLateMissedRunReport(currentRun, {
        deviceId: context.device.id,
        claimToken,
      });
      if (!lateMissedReport && isFinalRunReportConflict(currentRun, {
        deviceId: context.device.id,
        claimToken,
      })) {
        throw collectionError("采集结果与服务端最终状态冲突，请人工核对", 409, "TERMINAL_REPORT_CONFLICT");
      }
      if (!lateMissedReport && isTerminalRun(currentRun)) {
        throw collectionError("采集任务已由其它终端或过期领取结果收敛", 409, "STALE_CLAIM_TOKEN");
      }
      if (!lateMissedReport) assertRunTransition(rowText(currentRun, "status"), status);
      // failed / missed 是终态，不能再标 retryable outcome。
      const failureOutcome = outcomeForFailure(failure.errorCode, status);
      const row = await repository.failCollectionRun({
        runId,
        deviceId: context.device.id,
        claimToken,
        status,
        errorCode: failure.errorCode,
        errorMessage: failure.errorMessage,
        nextAttemptAt: retryAt,
        outcome: failureOutcome.outcome,
        snapshotState: failureOutcome.snapshotState,
        allowLateMissedClaim: lateMissedReport,
      });
      if (!row) throw collectionError("采集任务已过期或不属于当前终端", 409, "STALE_CLAIM_TOKEN");
      const acceptedLateReport = lateMissedReport || (
        rowText(row, "trigger_type", "triggerType") === "scheduled"
        && rowText(row, "late_report_claim_token", "lateReportClaimToken") === claimToken
      );
      await emitRunEvent({
        runId,
        eventType: status === "retrying" ? "run_retrying" : (status === "missed" ? "run_missed" : "run_failed"),
        targetId: rowNumber(currentRun, "watch_target_id"),
        collectionSessionId: session.id,
        deviceId: context.device.id,
        outcome: failureOutcome.outcome,
        errorCode: failure.errorCode,
        detail: {
          snapshotState: failureOutcome.snapshotState,
          message: failure.errorMessage,
          lateReport: acceptedLateReport || undefined,
        },
      });
      await recomputeSessionSla(session.id);
      // 单目标采集只能记录目标自身的失败证据，不能直接修改共享会话。
      // 真正的登录结论由绑定终端随后执行的独立验证任务上报，避免权限页、路由页
      // 或某个目标页面异常把同一会话的其他成功任务误标为“需要登录”。
      if (failure.errorCode === "NEEDS_UPGRADE") {
        // 执行器版本/协议不符时把会话标记出来，Web 健康摘要与目标行据此提示升级。
        await repository.touchCollectionSession({
          id: session.id,
          protocolVersion: rowNumber(session, "protocol_version") || COMPETITOR_COLLECTION_PROTOCOL_VERSION,
          lastErrorCode: "NEEDS_UPGRADE",
        });
      }
      return serializeCollectionRun(row);
    },

    async reportRunProgress(id, input = {}) {
      const runId = positiveInteger(id, "采集任务 ID");
      const claimToken = normalizeText(input.claimToken);
      if (!claimToken) throw collectionError("缺少任务领取凭据", 409, "STALE_CLAIM_TOKEN");
      const progress = normalizeText(input.progress);
      if (!COLLECTION_RUN_PROGRESS_STAGES.has(progress)) {
        throw collectionError("采集任务进度阶段不正确", 400);
      }
      const currentRun = await repository.getCollectionRun(runId);
      if (!currentRun) throw collectionError("采集任务不存在", 404);
      const { session, context } = await requireAuthorizedTerminalSessionContext(input);
      if (rowNumber(currentRun, "collection_session_id") !== Number(session.id)) {
        throw collectionError("采集任务不属于当前同行采集会话", 409, "STALE_CLAIM_TOKEN");
      }
      const executorInfo = input.executorInfo && typeof input.executorInfo === "object" ? input.executorInfo : {};
      const row = await repository.updateCollectionRunProgress({
        runId,
        deviceId: context.device.id,
        claimToken,
        progress,
        executorInfo,
      });
      if (!row) throw collectionError("采集任务已过期或不属于当前终端", 409, "STALE_CLAIM_TOKEN");
      // 进度事件：还原“领取→打开页面→插件接入→采集→回传”全过程（目标架构 §11）
      await emitRunEvent({
        runId,
        eventType: `progress_${progress}`,
        targetId: rowNumber(currentRun, "watch_target_id"),
        collectionSessionId: session.id,
        deviceId: context.device.id,
        detail: {
          pluginVersion: normalizeText(executorInfo.pluginVersion),
          protocolVersion: executorInfo.protocolVersion || null,
        },
      });
      return serializeCollectionRun(row);
    },

    async clearExpiredEvidence({ limit } = {}) {
      return { cleared: await repository.clearExpiredCollectionEvidence({ limit }) };
    },

    // 事件时间线（目标架构 §5.2）：cursor 分页，cursor = 上一页最后一条事件 id
    async listRunEvents(query = {}) {
      if (typeof repository.listRunEvents !== "function") return { events: [], nextCursor: null };
      const limit = Math.max(1, Math.min(200, Number(query.limit) || 50));
      const rows = await repository.listRunEvents({
        runId: query.runId ? positiveInteger(query.runId, "采集任务 ID") : null,
        targetId: query.targetId ? positiveInteger(query.targetId, "同行目标 ID") : null,
        collectionSessionId: query.collectionSessionId ? positiveInteger(query.collectionSessionId, "同行采集会话") : null,
        beforeId: query.cursor ? positiveInteger(query.cursor, "事件游标") : null,
        limit: limit + 1,
      });
      const hasMore = rows.length > limit;
      const events = rows.slice(0, limit).map((row) => ({
        id: rowNumber(row, "id"),
        runId: rowNumber(row, "run_id"),
        eventType: rowText(row, "event_type"),
        occurredAt: row.occurred_at || null,
        targetId: rowNumber(row, "target_id"),
        collectionSessionId: rowNumber(row, "collection_session_id"),
        deviceId: rowText(row, "device_id"),
        adapter: rowText(row, "adapter"),
        outcome: rowText(row, "outcome"),
        errorCode: rowText(row, "error_code"),
        payload: row.payload && typeof row.payload === "object" ? row.payload : {},
      }));
      return {
        events,
        nextCursor: hasMore ? String(events[events.length - 1]?.id || "") || null : null,
      };
    },
  };
}

module.exports = {
  createCompetitorCollectionService,
  projectionPayloadForCollectionRun,
  serializeCollectionRun,
  serializeCollectionSession,
  serializeWatchTarget,
};
