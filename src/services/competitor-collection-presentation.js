const {
  COMPETITOR_COLLECTION_PROTOCOL_VERSION,
  collectionError,
  collectionScheduleWindow,
  normalizeProtocolVersion,
  normalizeText,
  pageRouteForTargetKind,
  positiveInteger,
} = require("../domain/competitor-collection");

const RETRY_DELAYS_MS = [60_000, 3 * 60_000, 5 * 60_000];
const PROJECTION_RETRY_DELAYS_MS = [60_000, 3 * 60_000, 5 * 60_000];
const COLLECTION_SESSION_VALIDATION_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
const COLLECTION_RUN_PROGRESS_STAGES = new Set(["claimed", "environment_ready", "dispatched", "capturing", "reported"]);
const TERMINAL_SESSION_STATES = new Set(["created", "login_required", "verifying", "ready", "busy", "needs_login"]);
const TERMINAL_CONTAINER_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function rowText(row, snakeCase, camelCase = "") {
  return String(row?.[snakeCase] ?? row?.[camelCase] ?? "").trim();
}

function rowNumber(row, snakeCase, camelCase = "") {
  const value = Number(row?.[snakeCase] ?? row?.[camelCase]);
  return Number.isFinite(value) ? value : null;
}

function projectionPayloadForCollectionRun(run = {}, resultSnapshot = {}) {
  const target = run?.target_snapshot || run?.targetSnapshot || {};
  const targetDouyinAccountId = rowText(target, "douyinAccountId", "douyinAccountId");
  const profile = resultSnapshot?.profile && typeof resultSnapshot.profile === "object" ? resultSnapshot.profile : {};
  const search = resultSnapshot?.search && typeof resultSnapshot.search === "object" ? resultSnapshot.search : {};
  return {
    keyword: targetDouyinAccountId || rowText(search, "keyword") || rowText(resultSnapshot?.target, "douyinAccountId"),
    opened: targetDouyinAccountId ? { ...profile, douyinAccountId: targetDouyinAccountId } : profile,
    overview: resultSnapshot?.overview || {},
    sceneTable: resultSnapshot?.history || {},
  };
}

function collectionRecoveryState({ status, lastErrorCode, protocolVersion }) {
  const errorCode = String(lastErrorCode || "").toUpperCase();
  if (Number(protocolVersion) !== COMPETITOR_COLLECTION_PROTOCOL_VERSION) return "VERSION_UNSUPPORTED";
  if (status === "offline") return "OFFLINE";
  if (status === "ready") return "READY";
  if (["ACCESS_RESTRICTED", "ACCOUNT_PERMISSION_DENIED"].includes(errorCode)) return "ACCESS_RESTRICTED";
  if (["ROUTE_UNAVAILABLE", "TARGET_ROUTE_UNAVAILABLE", "IDENTITY_MISMATCH"].includes(errorCode)) return errorCode === "TARGET_ROUTE_UNAVAILABLE" ? "ROUTE_UNAVAILABLE" : errorCode;
  if (status === "needs_login" || ["LOGIN_REQUIRED", "SESSION_AUTH_EXPIRED", "AUTH_REQUIRED"].includes(errorCode)) return "AUTH_REQUIRED";
  return "READY";
}

function recoveryActionFor(state) {
  return ({ AUTH_REQUIRED: "reauthenticate", IDENTITY_MISMATCH: "switch_account", ACCESS_RESTRICTED: "review_access", ROUTE_UNAVAILABLE: "review_route", OFFLINE: "check_terminal", VERSION_UNSUPPORTED: "update_terminal", CATEGORY_UNAVAILABLE: "select_another_session", CATEGORY_CONFIRMING: "wait_for_confirmation", READY: "none" })[state] || "none";
}

function nextSessionValidationAt(verifiedAt, recoveryState) {
  if (recoveryState !== "READY" || !verifiedAt) return null;
  const verified = new Date(verifiedAt);
  if (!Number.isFinite(verified.getTime())) return null;
  return new Date(verified.getTime() + COLLECTION_SESSION_VALIDATION_INTERVAL_MS).toISOString();
}

function collectionSessionReadiness(row) {
  const status = rowText(row, "effective_status") || rowText(row, "status");
  const protocolVersion = rowNumber(row, "protocol_version", "protocolVersion");
  const capabilityState = rowText(row, "capability_state", "capabilityState");
  const supportedLeafIds = row?.supported_leaf_ids ?? row?.supportedLeafIds ?? [];
  const leafCount = Array.isArray(supportedLeafIds) ? supportedLeafIds.length : 0;
  if (protocolVersion !== COMPETITOR_COLLECTION_PROTOCOL_VERSION) return { isReady: false, code: "needs_upgrade", leafCount };
  if (status !== "ready") return { isReady: false, code: status === "needs_login" ? "login_required" : "session_not_ready", leafCount };
  if (capabilityState === "category_confirmed" && leafCount > 0) return { isReady: true, code: "ready", leafCount };
  if (capabilityState === "category_unavailable") return { isReady: false, code: "category_unavailable", leafCount };
  return { isReady: false, code: "category_confirming", leafCount };
}

function normalizeTerminalSessionProjection(input = {}) {
  const localState = normalizeText(input.state).toLowerCase();
  if (!TERMINAL_SESSION_STATES.has(localState)) throw collectionError("终端会话状态不正确", 409, "INVALID_TERMINAL_SESSION_STATE");
  const revision = positiveInteger(input.revision, "终端会话版本");
  const containerId = normalizeText(input.containerId);
  if (!TERMINAL_CONTAINER_ID_PATTERN.test(containerId)) throw collectionError("终端浏览器容器 ID 必须是全局 UUID", 409, "INVALID_TERMINAL_CONTAINER_ID");
  return {
    containerId,
    label: normalizeText(input.label),
    localState,
    status: ["ready", "busy"].includes(localState) ? "ready" : ["login_required", "needs_login"].includes(localState) ? "needs_login" : null,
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
  const recoveryState = readiness.code === "category_unavailable" ? "CATEGORY_UNAVAILABLE" : readiness.code === "category_confirming" ? "CATEGORY_CONFIRMING" : collectionRecoveryState({ status, lastErrorCode, protocolVersion });
  return {
    id: rowNumber(row, "id"), label: rowText(row, "label"), deviceId: rowText(row, "owner_device_id", "ownerDeviceId"), deviceLabel: rowText(row, "device_label", "deviceLabel"), containerId: rowText(row, "container_id", "containerId"), containerLabel: rowText(row, "container_label", "containerLabel"), status, protocolVersion,
    verifiedAt: row.verified_at || row.verifiedAt || null, lastHeartbeatAt: row.last_heartbeat_at || row.lastHeartbeatAt || null, lastSuccessAt: row.last_success_at || row.lastSuccessAt || null, lastErrorCode, displayBusy: Boolean(row.display_busy ?? row.displayBusy),
    readiness: { isReady: readiness.isReady, code: readiness.code },
    canRequestCollection: protocolVersion === COMPETITOR_COLLECTION_PROTOCOL_VERSION && !["unbound", "disabled"].includes(status),
    connection: { online: Boolean(row.terminal_online), lastReceivedAt: row.last_heartbeat_at || row.lastHeartbeatAt || null },
    capability: { catalogVersion: rowText(row, "capability_catalog_version", "capabilityCatalogVersion") || null, state: rowText(row, "capability_state", "capabilityState") || "category_failed", revision: rowNumber(row, "capability_revision", "capabilityRevision") || 0, checkedAt: row.capability_checked_at || row.capabilityCheckedAt || null, supportedLeafCount: readiness.leafCount, failureCode: rowText(row, "capability_failure_code", "capabilityFailureCode") || null },
    createdAt: row.created_at || row.createdAt || null, updatedAt: row.updated_at || row.updatedAt || null,
    validation: { intervalHours: COLLECTION_SESSION_VALIDATION_INTERVAL_MS / (60 * 60 * 1000), lastValidatedAt: row.verified_at || row.verifiedAt || null, nextValidationAt: nextSessionValidationAt(row.verified_at || row.verifiedAt || null, recoveryState) },
    recovery: { state: recoveryState, action: recoveryActionFor(recoveryState), diagnosticCode: recoveryState === "READY" ? null : lastErrorCode || null, identityVerifiedAt: row.verified_at || row.verifiedAt || null, terminal: { deviceLabel: rowText(row, "device_label", "deviceLabel"), status: rowText(row, "device_status", "deviceStatus") || "unknown", lastHeartbeatAt: row.last_heartbeat_at || row.lastHeartbeatAt || null, protocolVersion, requiredProtocolVersion: COMPETITOR_COLLECTION_PROTOCOL_VERSION } },
  };
}

function serializeWatchTarget(row) {
  if (!row) return null;
  const targetKind = rowText(row, "target_kind", "targetKind");
  return { confirmedProfile: row.profile_uid ? { profileUid: row.profile_uid, revision: String(row.profile_revision), profileUrl: row.confirmed_profile_url || "", avatar: row.confirmed_profile_avatar || "" } : null, id: rowNumber(row, "id"), douyinAccountId: rowText(row, "douyin_account_id", "douyinAccountId"), canonicalPlatformUid: rowText(row, "canonical_platform_uid", "canonicalPlatformUid") || rowText(row, "douyin_account_id", "douyinAccountId"), name: rowText(row, "name", "targetName") || rowText(row, "target_name", "targetName"), targetKind, platformCategoryPath: row.platform_category_path || row.platformCategoryPath || {}, analysisSegment: rowText(row, "analysis_segment", "analysisSegment"), collectionSessionId: rowNumber(row, "collection_session_id", "collectionSessionId"), collectionSessionLabel: rowText(row, "collection_session_label", "collectionSessionLabel"), collectionSessionStatus: rowText(row, "collection_session_status", "collectionSessionStatus"), pageRoute: targetKind ? pageRouteForTargetKind(targetKind) : "", deletedAt: row.deleted_at || row.deletedAt || null, createdAt: row.created_at || row.createdAt || null, updatedAt: row.updated_at || row.updatedAt || null };
}

function serializeCollectionRun(row, { includeClaimToken = false } = {}) {
  if (!row) return null;
  const serialized = {
    id: rowNumber(row, "id"), watchTargetId: rowNumber(row, "watch_target_id", "watchTargetId"), collectionSessionId: rowNumber(row, "collection_session_id", "collectionSessionId"), collectionSessionLabel: rowText(row, "collection_session_label", "collectionSessionLabel"), pageRoute: rowText(row, "page_route", "pageRoute"), triggerType: rowText(row, "trigger_type", "triggerType"), scheduledFor: row.scheduled_for || row.scheduledFor || null, businessDate: rowText(row, "business_date", "businessDate"), status: rowText(row, "status"), attemptCount: rowNumber(row, "attempt_count", "attemptCount") || 0, nextAttemptAt: row.next_attempt_at || row.nextAttemptAt || null, retryDeadlineAt: row.retry_deadline_at || row.retryDeadlineAt || null, executorDeviceId: rowText(row, "executor_device_id", "executorDeviceId"), targetSnapshot: row.target_snapshot || row.targetSnapshot || {}, sourceSnapshot: row.source_snapshot || row.sourceSnapshot || {}, resultSnapshot: row.result_snapshot || row.resultSnapshot || {}, evidenceState: rowText(row, "evidence_state", "evidenceState") || "none", outcome: rowText(row, "outcome"), snapshotState: rowText(row, "snapshot_state", "snapshotState"), projectionStatus: rowText(row, "projection_status", "projectionStatus"), projectionError: rowText(row, "projection_error", "projectionError"), projectionAttemptCount: rowNumber(row, "projection_attempt_count", "projectionAttemptCount") || 0, projectionRetryAfter: row.projection_retry_after || row.projectionRetryAfter || null, projectionLeaseExpiresAt: row.projection_lease_expires_at || row.projectionLeaseExpiresAt || null, queueEnteredAt: row.queue_entered_at || row.queueEnteredAt || null, executionSlaAt: row.execution_sla_at || row.executionSlaAt || null, errorCode: rowText(row, "error_code", "errorCode"), errorMessage: rowText(row, "error_message", "errorMessage"), progress: rowText(row, "progress"), executorInfo: row.executor_info && typeof row.executor_info === "object" ? row.executor_info : row.executorInfo || {}, claimedAt: row.claimed_at || row.claimedAt || null, claimExpiresAt: row.claim_expires_at || row.claimExpiresAt || null, capturedAt: row.captured_at || row.capturedAt || null, finishedAt: row.finished_at || row.finishedAt || null, createdAt: row.created_at || row.createdAt || null, updatedAt: row.updated_at || row.updatedAt || null,
  };
  if (includeClaimToken) serialized.claimToken = rowText(row, "claim_token", "claimToken");
  return serialized;
}

function targetInputFromRow(row, input = {}) {
  return { canonicalPlatformUid: input.canonicalPlatformUid ?? input.douyinAccountId ?? row.canonical_platform_uid ?? row.douyin_account_id, name: input.name ?? row.name ?? row.target_name, targetKind: input.targetKind ?? row.target_kind, platformCategoryPath: input.platformCategoryPath ?? row.platform_category_path, analysisSegment: input.analysisSegment ?? row.analysis_segment, collectionSessionId: input.collectionSessionId ?? row.collection_session_id };
}

function serializeIdentityLookup(row, { includeClaimToken = false } = {}) {
  if (!row) return null;
  const serialized = { id: rowNumber(row, "id"), requestId: rowText(row, "request_id", "requestId"), collectionSessionId: rowNumber(row, "collection_session_id", "collectionSessionId"), accountName: rowText(row, "account_name", "accountName"), status: rowText(row, "status"), candidates: Array.isArray(row.candidates) ? row.candidates : [], errorCode: rowText(row, "error_code", "errorCode") || null, errorMessage: rowText(row, "error_message", "errorMessage") || null, expiresAt: row.expires_at || row.expiresAt || null, completedAt: row.completed_at || row.completedAt || null, createdAt: row.created_at || row.createdAt || null, updatedAt: row.updated_at || row.updatedAt || null };
  if (includeClaimToken) serialized.claimToken = rowText(row, "claim_token", "claimToken");
  if (row.expected_profile_identity) {
    serialized.purpose = "profile_confirmation";
    serialized.watchTargetId = rowNumber(row, "watch_target_id");
    serialized.expectedIdentity = row.expected_profile_identity;
    serialized.confirmedProfile = row.confirmed_profile || null;
  }
  return serialized;
}

function normalizeIdentityCandidates(value) {
  if (!Array.isArray(value) || value.length > 20) throw collectionError("企业号候选结果不正确", 409, "INVALID_IDENTITY_CANDIDATES");
  const seen = new Set();
  return value.map((candidate, index) => {
    const item = candidate && typeof candidate === "object" ? candidate : {};
    const canonicalPlatformUid = normalizeText(item.canonicalPlatformUid).slice(0, 120);
    const name = normalizeText(item.name).slice(0, 120);
    if (!canonicalPlatformUid || !name) throw collectionError(`企业号候选 ${index + 1} 缺少稳定 UID 或名称`, 409, "INVALID_IDENTITY_CANDIDATE");
    if (seen.has(canonicalPlatformUid)) return null;
    seen.add(canonicalPlatformUid);
    return { canonicalPlatformUid, name, followerCount: normalizeText(item.followerCount).slice(0, 60), shortId: normalizeText(item.shortId).slice(0, 60), brand: normalizeText(item.brand).slice(0, 120), organization: normalizeText(item.organization).slice(0, 120), profileUrl: normalizeText(item.profileUrl).slice(0, 500) };
  }).filter(Boolean);
}

function retryAtFor(run, current) {
  if (rowText(run, "trigger_type", "triggerType") === "manual") {
    const claimedAttempts = Math.max(0, rowNumber(run, "attempt_count", "attemptCount"));
    if (claimedAttempts >= 2) return null;
    const attempt = Math.max(0, claimedAttempts - 1);
    return new Date(current.getTime() + RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)]);
  }
  const deadline = new Date(run?.retry_deadline_at || run?.retryDeadlineAt || "");
  const attempt = Math.max(0, Number(run?.attempt_count || run?.attemptCount || 1) - 1);
  const candidate = new Date(current.getTime() + RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)]);
  return !Number.isFinite(deadline.getTime()) || candidate.getTime() >= deadline.getTime() ? null : candidate;
}

function projectionRetryAtFor(run, current) {
  const attempt = Math.max(1, rowNumber(run, "projection_attempt_count", "projectionAttemptCount") || 1);
  return new Date(current.getTime() + PROJECTION_RETRY_DELAYS_MS[Math.min(attempt - 1, PROJECTION_RETRY_DELAYS_MS.length - 1)]).toISOString();
}

function hasProjectionPayload(run = {}) {
  const resultSnapshot = run.result_snapshot || run.resultSnapshot || {};
  return Boolean(resultSnapshot.profile && typeof resultSnapshot.profile === "object" && Object.keys(resultSnapshot.profile).length);
}

function healthState(row) {
  const status = rowText(row, "run_status", "runStatus");
  const sessionStatus = rowText(row, "session_status", "sessionStatus");
  if (sessionStatus === "needs_login" || status === "login_required" || status === "paused_for_login") return "needs_login";
  if (Number(row.protocol_version ?? row.protocolVersion) !== COMPETITOR_COLLECTION_PROTOCOL_VERSION) return "needs_upgrade";
  if (status === "succeeded") return "succeeded";
  return !status || status === "missed" || status === "failed" ? "missing" : "pending";
}

function serializeDailyCollectionHealth({ businessDate, rows = [], manualRows = [], computedAt = null } = {}) {
  const targets = rows.map((row) => ({ watchTargetId: rowNumber(row, "watch_target_id"), douyinAccountId: rowText(row, "douyin_account_id"), targetKind: rowText(row, "target_kind"), primaryCategory: rowText(row, "primary_category"), collectionSessionId: rowNumber(row, "collection_session_id"), collectionSessionLabel: rowText(row, "collection_session_label"), state: healthState(row), runId: rowNumber(row, "run_id"), runStatus: rowText(row, "run_status"), errorCode: rowText(row, "error_code"), errorMessage: rowText(row, "error_message"), scheduledFor: row.scheduled_for || null, finishedAt: row.finished_at || null }));
  const counts = targets.reduce((summary, item) => ({ ...summary, [item.state]: (summary[item.state] || 0) + 1 }), {});
  const manualCounts = manualRows.reduce((summary, row) => ({ ...summary, [rowText(row, "status") || "unknown"]: Number(row?.count || 0) }), {});
  return { businessDate, scheduleWindow: collectionScheduleWindow(), computedAt: computedAt || null, scheduled: { counts, targets }, manual: { counts: manualCounts }, counts, targets };
}

module.exports = {
  COLLECTION_RUN_PROGRESS_STAGES,
  collectionRecoveryState,
  collectionSessionReadiness,
  hasProjectionPayload,
  normalizeIdentityCandidates,
  normalizeTerminalSessionProjection,
  projectionPayloadForCollectionRun,
  projectionRetryAtFor,
  recoveryActionFor,
  retryAtFor,
  rowNumber,
  rowText,
  serializeCollectionRun,
  serializeCollectionSession,
  serializeDailyCollectionHealth,
  serializeIdentityLookup,
  serializeWatchTarget,
  targetInputFromRow,
};
