const { toShanghaiDate } = require("../db/time");
const {
  COMPETITOR_COLLECTION_PROTOCOL_VERSION,
  assertRunTransition,
  collectionScheduleWindow,
  collectionError,
  isShanghaiBeforeCollectionWindow,
  isShanghaiCollectionWindow,
  normalizeAccessAccountInput,
  normalizeProtocolVersion,
  normalizeRunCompletion,
  normalizeRunFailure,
  normalizeSessionPatch,
  normalizeSessionRegistration,
  normalizeSessionValidation,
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
const COLLECTION_SESSION_VALIDATION_INTERVAL_MS = 5 * 24 * 60 * 60 * 1000;

// 管理器模型的执行进度阶段：终端与插件按此词表回报，Web 据以展示任务卡在哪一环。
const COLLECTION_RUN_PROGRESS_STAGES = new Set([
  "claimed",
  "environment_ready",
  "dispatched",
  "capturing",
  "reported",
]);

function rowText(row, snakeCase, camelCase = "") {
  return String(row?.[snakeCase] ?? row?.[camelCase] ?? "").trim();
}

function rowNumber(row, snakeCase, camelCase = "") {
  const value = Number(row?.[snakeCase] ?? row?.[camelCase]);
  return Number.isFinite(value) ? value : null;
}

function serializeAccessAccount(row) {
  if (!row) return null;
  return {
    id: rowNumber(row, "id"),
    name: rowText(row, "name"),
    status: rowText(row, "status") || "active",
    categories: Array.isArray(row.categories) ? row.categories : [],
    identityVerifiedAt: row.identity_verified_at || row.identityVerifiedAt || null,
    createdAt: row.created_at || row.createdAt || null,
    updatedAt: row.updated_at || row.updatedAt || null,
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
    READY: "none",
  }[state] || "none";
}

function nextSessionValidationAt(verifiedAt, recoveryState) {
  if (recoveryState !== "READY" || !verifiedAt) return null;
  const verified = new Date(verifiedAt);
  if (!Number.isFinite(verified.getTime())) return null;
  return new Date(verified.getTime() + COLLECTION_SESSION_VALIDATION_INTERVAL_MS).toISOString();
}

function serializeCollectionSession(row) {
  if (!row) return null;
  const status = rowText(row, "effective_status") || rowText(row, "status") || "ready";
  const lastErrorCode = rowText(row, "last_error_code", "lastErrorCode");
  const protocolVersion = rowNumber(row, "protocol_version", "protocolVersion");
  const recoveryState = collectionRecoveryState({ status, lastErrorCode, protocolVersion });
  return {
    id: rowNumber(row, "id"),
    accessAccountId: rowNumber(row, "access_account_id", "accessAccountId"),
    accessAccountName: rowText(row, "access_account_name", "accessAccountName"),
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
    name: rowText(row, "name", "targetName") || rowText(row, "target_name", "targetName"),
    targetKind,
    industry: rowText(row, "industry"),
    primaryCategory: rowText(row, "primary_category", "primaryCategory"),
    subCategory: rowText(row, "sub_category", "subCategory"),
    accessAccountId: rowNumber(row, "access_account_id", "accessAccountId"),
    accessAccountName: rowText(row, "access_account_name", "accessAccountName"),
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

function categoriesOf(account) {
  return Array.isArray(account?.categories) ? account.categories : [];
}

function assertTargetCategory(account, target) {
  const available = new Set(categoriesOf(account).map((item) => String(item).trim().toLowerCase()));
  if (!available.has(target.primaryCategory.toLowerCase())) {
    throw collectionError("该抖店访问账号未配置同行目标的品类", 409);
  }
}

function targetInputFromRow(row, input = {}) {
  return {
    douyinAccountId: input.douyinAccountId ?? row.douyin_account_id,
    name: input.name ?? row.name ?? row.target_name,
    targetKind: input.targetKind ?? row.target_kind,
    industry: input.industry ?? row.industry,
    primaryCategory: input.primaryCategory ?? row.primary_category,
    subCategory: input.subCategory ?? row.sub_category,
    accessAccountId: input.accessAccountId ?? row.access_account_id,
    collectionSessionId: input.collectionSessionId ?? row.collection_session_id,
  };
}

function retryAtFor(run, current) {
  const deadline = new Date(run?.retry_deadline_at || run?.retryDeadlineAt || "");
  const attempt = Math.max(0, Number(run?.attempt_count || run?.attemptCount || 1) - 1);
  const delay = RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)];
  const candidate = new Date(current.getTime() + delay);
  if (!Number.isFinite(deadline.getTime()) || candidate.getTime() >= deadline.getTime()) return null;
  return candidate;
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

  async function requireAccessAccount(id, { activeOnly = false } = {}) {
    const account = await repository.getCollectionAccessAccount(id);
    if (!account) throw collectionError("抖店访问账号不存在", 404);
    if (activeOnly && rowText(account, "status") !== "active") {
      throw collectionError("抖店访问账号已停用", 409);
    }
    return account;
  }

  async function requireSessionForAccount(sessionId, accessAccountId, { allowDisabled = false, requireReady = false } = {}) {
    const session = await repository.getCollectionSession(sessionId);
    if (!session) throw collectionError("抖店同行采集会话不存在", 404);
    if (rowNumber(session, "access_account_id") !== Number(accessAccountId)) {
      throw collectionError("同行采集会话与抖店访问账号不匹配", 409);
    }
    const sessionStatus = rowText(session, "effective_status") || rowText(session, "status");
    if (!allowDisabled && ["unbound", "disabled"].includes(sessionStatus)) {
      throw collectionError("同行采集会话当前不可用", 409);
    }
    if (requireReady && sessionStatus !== "ready") {
      throw collectionError("同行采集会话未就绪，请先在采集电脑恢复登录或连接", 409);
    }
    if (rowNumber(session, "protocol_version") !== COMPETITOR_COLLECTION_PROTOCOL_VERSION) {
      throw collectionError("采集器需要升级", 409, "SESSION_PROTOCOL_MISMATCH");
    }
    return session;
  }

  async function requireAuthorizedSessionContext(input = {}) {
    const sessionId = positiveInteger(input.collectionSessionId, "抖店同行采集会话");
    const protocolVersion = normalizeProtocolVersion(input.protocolVersion);
    const session = await repository.getCollectionSession(sessionId);
    if (!session) throw collectionError("抖店同行采集会话不存在", 404);
    if (rowNumber(session, "protocol_version") !== protocolVersion) {
      throw collectionError("采集器需要升级", 409, "SESSION_PROTOCOL_MISMATCH");
    }
    const context = await browserSessionContainerService.getAuthorizedContainerContext({
      installationId: input.installationId,
      deviceCredential: input.deviceCredential,
      containerId: rowText(session, "container_id"),
    });
    if (String(context.device.id) !== rowText(session, "owner_device_id")) {
      throw collectionError("同行采集会话属于另一台电脑", 409);
    }
    return { session, context, protocolVersion };
  }

  // 终端会把网络失败的最终回传落盘后重试。若服务端已经落库、但响应在链路中
  // 丢失，同一 claim 的重放应确认既有结果，而不是把终端永久卡在待回传状态。
  function isIdempotentRunReport(run, { deviceId, claimToken, status }) {
    return rowText(run, "status") === status
      && rowText(run, "executor_device_id", "executorDeviceId") === String(deviceId)
      && rowText(run, "claim_token", "claimToken") === claimToken;
  }

  return {
    async listAccessAccounts() {
      return (await repository.listCollectionAccessAccounts()).map(serializeAccessAccount);
    },

    async createAccessAccount(input = {}) {
      return serializeAccessAccount(
        await repository.createCollectionAccessAccount(normalizeAccessAccountInput(input))
      );
    },

    async updateAccessAccount(id, input = {}) {
      const accountId = positiveInteger(id, "抖店访问账号 ID");
      const current = await requireAccessAccount(accountId);
      const saved = await repository.updateCollectionAccessAccount(
        accountId,
        normalizeAccessAccountInput({
          name: input.name ?? current.name,
          status: input.status ?? current.status,
          categories: input.categories ?? current.categories,
        })
      );
      return serializeAccessAccount(saved);
    },

    async listSessions() {
      return (await repository.listCollectionSessions()).map(serializeCollectionSession);
    },

    async registerSession(input = {}) {
      const registration = normalizeSessionRegistration(input);
      await requireAccessAccount(registration.accessAccountId, { activeOnly: true });
      const context = await browserSessionContainerService.getAuthorizedContainerContext({
        installationId: input.installationId,
        deviceCredential: input.deviceCredential,
        containerId: registration.containerId,
      });
      if (context.container.mode !== "isolated") {
        throw collectionError("同行采集会话必须使用独立浏览器容器", 409, "SESSION_REQUIRES_ISOLATED_CONTAINER");
      }
      if (context.connections.length) {
        throw collectionError("新同行采集会话不能复用已有页面连接容器", 409, "SESSION_CONTAINER_CONNECTED");
      }
      const fingerprint = await repository.ensureCollectionAccountFingerprint({
        accountId: registration.accessAccountId,
        identityFingerprint: registration.verification.identityFingerprint,
        verifiedAt: registration.verification.verifiedAt,
      });
      if (fingerprint.status === "conflict") {
        throw collectionError("此会话已绑定其他抖店账号", 409, "SESSION_ACCOUNT_CONFLICT");
      }
      // 一个抖店访问账号在同一台采集电脑只有一个有效会话。容器重建会改变
      // containerId；此处必须保留原会话 ID 并换绑容器，才能让既有目标与队列
      // 继续指向可用会话，而不是留下一个表面 ready、实际不存在的旧容器。
      return serializeCollectionSession(
        await repository.registerOrRebindCollectionSession({
          accessAccountId: registration.accessAccountId,
          deviceId: context.device.id,
          containerId: registration.containerId,
          label: registration.label,
          protocolVersion: registration.protocolVersion,
          verifiedAt: registration.verification.verifiedAt,
          legacySourceScope: registration.legacySourceScope,
        })
      );
    },

    async updateSession(id, input = {}) {
      const sessionId = positiveInteger(id, "同行采集会话 ID");
      const updated = await repository.updateCollectionSession(sessionId, normalizeSessionPatch(input));
      if (!updated) throw collectionError("抖店同行采集会话不存在", 404);
      return serializeCollectionSession(updated);
    },

    async retireSession(input = {}) {
      const expectedContainerId = normalizeText(input.expectedContainerId);
      if (!expectedContainerId || expectedContainerId.length > 160) {
        throw collectionError("待清理浏览器容器不正确");
      }
      const { session } = await requireAuthorizedSessionContext(input);
      const retired = await repository.retireCollectionSession({
        collectionSessionId: session.id,
        expectedContainerId,
      });
      if (retired.outcome === "missing") throw collectionError("抖店同行采集会话不存在", 404);
      return {
        session: serializeCollectionSession(retired.session),
        pausedRunCount: retired.pausedRunCount,
        outcome: retired.outcome,
        // stale_container 是一个已确认的旧事件，而不是应由终端无限重试的失败。
        errorCode: retired.outcome === "stale_container" ? "STALE_CONTAINER_EVENT" : null,
      };
    },

    async reportSessionValidation(input = {}) {
      const validation = normalizeSessionValidation(input);
      const { session } = await requireAuthorizedSessionContext(input);
      if (validation.state === "ready") {
        const updated = await repository.touchCollectionSession({
          id: session.id,
          protocolVersion: COMPETITOR_COLLECTION_PROTOCOL_VERSION,
          verifiedAt: now().toISOString(),
        });
        return serializeCollectionSession(updated);
      }

      const errorCode = validation.state === "access_restricted" ? "ACCOUNT_PERMISSION_DENIED" : "SESSION_AUTH_EXPIRED";
      await repository.pauseCollectionSessionQueue({
        collectionSessionId: session.id,
        errorCode,
        errorMessage: validation.state === "access_restricted"
          ? "独立会话验证确认当前账号没有精选联盟访问权限，已停止自动验证"
          : "独立会话验证确认抖店登录已失效，已停止自动验证",
      });
      const updated = await repository.touchCollectionSession({
        id: session.id,
        protocolVersion: COMPETITOR_COLLECTION_PROTOCOL_VERSION,
        lastErrorCode: errorCode,
      });
      return serializeCollectionSession(updated);
    },

    async listWatchTargets({ includeDeleted = false } = {}) {
      return (await repository.listCollectionWatchTargets({ includeDeleted })).map(serializeWatchTarget);
    },

    async createWatchTarget(input = {}) {
      const target = normalizeWatchTargetInput(input);
      const account = await requireAccessAccount(target.accessAccountId, { activeOnly: true });
      assertTargetCategory(account, target);
      await requireSessionForAccount(target.collectionSessionId, target.accessAccountId, { requireReady: true });
      return serializeWatchTarget(await repository.createCollectionWatchTarget(target));
    },

    async updateWatchTarget(id, input = {}) {
      const targetId = positiveInteger(id, "同行目标 ID");
      const current = await repository.getCollectionWatchTarget(targetId, { includeDeleted: true });
      if (!current) throw collectionError("同行目标不存在", 404);
      if (current.deleted_at) throw collectionError("已删除同行目标不能修改", 409);
      const target = normalizeWatchTargetInput(targetInputFromRow(current, input));
      const account = await requireAccessAccount(target.accessAccountId, { activeOnly: true });
      assertTargetCategory(account, target);
      await requireSessionForAccount(target.collectionSessionId, target.accessAccountId, { requireReady: true });
      return serializeWatchTarget(await repository.updateCollectionWatchTarget(targetId, target));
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
      if (isShanghaiBeforeCollectionWindow(date)) {
        return { scheduledFor, created: 0, queued: 0, missed: 0 };
      }
      const created = await repository.createScheduledCollectionRuns({
        scheduledFor,
        businessDate: toShanghaiDate(date),
        retryDeadlineAt,
        now: date,
        markMissed: !isShanghaiCollectionWindow(date),
      });
      const expired = await repository.markExpiredCollectionRuns({ now: date });
      return {
        scheduledFor,
        created: created.length,
        queued: created.filter((run) => rowText(run, "status") === "queued").length,
        missed: created.filter((run) => rowText(run, "status") === "missed").length + expired,
      };
    },

    async createManualRun(targetId) {
      const normalizedTargetId = positiveInteger(targetId, "同行目标 ID");
      const target = await repository.getCollectionWatchTarget(normalizedTargetId);
      if (!target || target.deleted_at) throw collectionError("同行目标不存在", 404);
      await requireAccessAccount(target.access_account_id, { activeOnly: true });
      await requireSessionForAccount(target.collection_session_id, target.access_account_id, { requireReady: true });
      const created = await repository.createManualCollectionRun({
        watchTargetId: normalizedTargetId,
        collectionSessionId: target.collection_session_id,
        scheduledFor: now(),
        businessDate: toShanghaiDate(now()),
      });
      if (!created) throw collectionError("同行采集会话当前不可用", 409);
      return serializeCollectionRun(created);
    },

    async claimNextRun(input = {}) {
      const { session, context } = await requireAuthorizedSessionContext(input);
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
      return serializeCollectionRun(claimed, { includeClaimToken: true });
    },

    async completeRun(id, input = {}) {
      const runId = positiveInteger(id, "采集任务 ID");
      const claimToken = normalizeText(input.claimToken);
      if (!claimToken) throw collectionError("缺少任务领取凭据", 409, "STALE_CLAIM_TOKEN");
      const { session, context } = await requireAuthorizedSessionContext(input);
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
        return serializeCollectionRun(currentRun);
      }
      assertRunTransition(rowText(currentRun, "status"), "succeeded");
      // 受控 Outcome（目标架构 §3.2）：completed/records 与 completed/no_data 都是成功完成
      const completion = normalizeRunCompletion({
        ...input,
        snapshotState:
          input.snapshotState ||
          input.resultSnapshot?.snapshotState ||
          input.resultSnapshot?.snapshot_state,
      });
      const evidence = truncateEvidenceSnapshot(input.evidenceSnapshot || {});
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
      });
      if (!row) throw collectionError("采集任务已过期或不属于当前终端", 409, "STALE_CLAIM_TOKEN");
      await repository.touchCollectionSession({
        id: session.id,
        protocolVersion: COMPETITOR_COLLECTION_PROTOCOL_VERSION,
        succeeded: true,
      });
      // no_data 是空结果，不投影到达人库（设计 §4.2）
      if (completion.snapshotState !== "no_data" && competitorService && input.resultSnapshot?.profile) {
        try {
          await competitorService.importPayload({
            keyword: input.resultSnapshot.search?.keyword || input.resultSnapshot.target?.douyinAccountId || "",
            opened: input.resultSnapshot.profile,
            overview: input.resultSnapshot.overview,
            sceneTable: input.resultSnapshot.history,
          });
        } catch (importError) {
          // 导入失败不影响采集任务完成状态，但记录日志便于排查
          console.error("同行采集结果导入达人库失败", importError);
        }
      }
      return serializeCollectionRun(row);
    },

    async failRun(id, input = {}) {
      const runId = positiveInteger(id, "采集任务 ID");
      const claimToken = normalizeText(input.claimToken);
      if (!claimToken) throw collectionError("缺少任务领取凭据", 409, "STALE_CLAIM_TOKEN");
      const failure = normalizeRunFailure(input);
      const currentRun = await repository.getCollectionRun(runId);
      if (!currentRun) throw collectionError("采集任务不存在", 404);
      const { session, context } = await requireAuthorizedSessionContext(input);
      if (rowNumber(currentRun, "collection_session_id") !== Number(session.id)) {
        throw collectionError("采集任务不属于当前同行采集会话", 409, "STALE_CLAIM_TOKEN");
      }
      let status = failure.status;
      const retryAt = status === "retrying" ? retryAtFor(currentRun, now()) : null;
      if (status === "retrying" && !retryAt) status = "missed";
      if (isIdempotentRunReport(currentRun, {
        deviceId: context.device.id,
        claimToken,
        status,
      })) {
        return serializeCollectionRun(currentRun);
      }
      assertRunTransition(rowText(currentRun, "status"), status);
      // missed 是终态（重试窗口已过），不能再标 retryable outcome（eng-review M5）
      const failureOutcome = outcomeForFailure(failure.errorCode, status);
      if (status === "missed") failureOutcome.outcome = "failed";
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
      });
      if (!row) throw collectionError("采集任务已过期或不属于当前终端", 409, "STALE_CLAIM_TOKEN");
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
      const { session, context } = await requireAuthorizedSessionContext(input);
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
      return serializeCollectionRun(row);
    },

    async clearExpiredEvidence({ limit } = {}) {
      return { cleared: await repository.clearExpiredCollectionEvidence({ limit }) };
    },
  };
}

module.exports = {
  createCompetitorCollectionService,
  serializeAccessAccount,
  serializeCollectionRun,
  serializeCollectionSession,
  serializeWatchTarget,
};
