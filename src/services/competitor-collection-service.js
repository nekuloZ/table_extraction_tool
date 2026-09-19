const { toShanghaiDate } = require("../db/time");
const { normalizeLookupProfileConfirmation, resolveTargetProfileConfirmation } = require("../domain/competitor-confirmed-profile");
const collectionPresentation = require("./competitor-collection-presentation");
const {
  validateCollectionResultSnapshot,
} = require("../domain/competitor-collection-result");
const {
  COMPETITOR_COLLECTION_PROTOCOL_VERSION,
  assertRunTransition,
  assertSessionTransition,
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
  positiveInteger,
  retryDeadlineForShanghaiCollection,
  scheduledForShanghaiCollection,
  truncateEvidenceSnapshot,
} = require("../domain/competitor-collection");

const PROJECTION_LEASE_TTL_SECONDS = 5 * 60;

















function createCompetitorCollectionService({
  repository,
  browserSessionContainerService,
  competitorService = null,
  avatarService = null,
  now = () => new Date(),
  claimTtlSeconds = 15 * 60,
} = {}) {
  if (!repository) throw new Error("competitor collection repository is required");
  if (!browserSessionContainerService) {
    throw new Error("competitor collection requires browser session container service");
  }
  // 编排服务只依赖 DTO / 状态翻译契约；序列化细节独立维护，避免任务流修改牵连 Web 输出。
  const {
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
  } = collectionPresentation;

  async function prepareProfileAvatar(lookupId, { targetId = null, target = null } = {}) {
    const lookup = await repository.getIdentityLookup(lookupId);
    if (!lookup || lookup.status !== "succeeded" || lookup.result_valid !== true) {
      throw collectionError("确认结果已失效，请重新确认资料", 409, "PROFILE_CONFIRMATION_EXPIRED");
    }
    // Repository still validates the original receipt, context and CAS. Replays
    // must not depend on the old CDN link or upload another image.
    if (lookup.profile_save_receipt) return null;
    let profile;
    if (targetId) {
      profile = resolveTargetProfileConfirmation(await repository.getCollectionWatchTarget(targetId), lookup);
    } else {
      profile = normalizeLookupProfileConfirmation(lookup, lookup.confirmed_profile);
      if (!profile || lookup.watch_target_id != null || profile.canonicalPlatformUid !== target.canonicalPlatformUid
        || profile.targetKind !== target.targetKind || Number(lookup.collection_session_id) !== Number(target.collectionSessionId)) {
        throw collectionError("确认结果与目标不一致", 409, "PROFILE_CONFIRMATION_CONTEXT_MISMATCH");
      }
    }
    const session = await requireCollectionSession(lookup.collection_session_id);
    if (!lookup.executor_device_id || lookup.executor_device_id !== session.owner_device_id) {
      throw collectionError("确认会话已变化", 409, "PROFILE_CONFIRMATION_CONTEXT_MISMATCH");
    }
    if (!profile.avatar) return null;
    if (!avatarService) throw collectionError("头像存储尚未就绪，请稍后重试", 503, "AVATAR_STORAGE_UNAVAILABLE");
    return avatarService.prepare(profile.avatar);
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

  // 身份查询和采集 run 一样可能在“服务端已落库、响应丢失”后重放。claim token
  // 在查询终态仍保留，因此无需额外表字段即可把同一领取回执收敛为成功。
  function isIdempotentIdentityLookupReport(lookup, { deviceId, claimToken, status }) {
    return rowText(lookup, "status") === status
      && rowText(lookup, "executor_device_id", "executorDeviceId") === String(deviceId)
      && rowText(lookup, "claim_token", "claimToken") === claimToken;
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
        projectionPayloadForCollectionRun(run, run.result_snapshot || run.resultSnapshot || {}),
        (run.target_snapshot || run.targetSnapshot || {}).confirmedProfile || null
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

  async function expireIdentityLookups() {
    if (typeof repository.expireIdentityLookups !== "function") return [];
    return repository.expireIdentityLookups();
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
      await expireIdentityLookups();
      const existing = await repository.getIdentityLookupByRequestId(requestId);
      if (existing) {
        if (existing.expected_profile_identity || Number(existing.collection_session_id) !== collectionSessionId || rowText(existing, "account_name") !== accountName) {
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

    // Internal: the selected identity is only an expectation, never a confirmed result.
    async createNewProfileConfirmation(input = {}) {
      const requestId = normalizeText(input.requestId);
      const accountName = normalizeText(input.accountName);
      const canonicalPlatformUid = normalizeText(input.canonicalPlatformUid);
      const collectionSessionId = positiveInteger(input.collectionSessionId, "采集会话");
      if (![requestId, accountName, canonicalPlatformUid].every(value => value && value.length <= 120)
        || !["creator", "enterprise"].includes(input.targetKind)
        || Object.keys(input).some(key => !["requestId", "accountName", "canonicalPlatformUid", "collectionSessionId", "targetKind"].includes(key))) {
        throw collectionError("请提供明确的账号身份后重新确认", 409, "INVALID_PROFILE_CONFIRMATION_INPUT");
      }
      return serializeIdentityLookup(await repository.createNewProfileConfirmation({
        requestId, accountName, collectionSessionId,
        expectedIdentity: { targetKind: input.targetKind, canonicalPlatformUid },
      }));
    },

    async getIdentityLookup(id) {
      const lookupId = positiveInteger(id, "身份查询 ID");
      await expireIdentityLookups();
      const lookup = await repository.getIdentityLookup(lookupId);
      if (!lookup) throw collectionError("企业号查询不存在", 404, "IDENTITY_LOOKUP_NOT_FOUND");
      return serializeIdentityLookup(lookup);
    },

    async claimNextIdentityLookup(input = {}) {
      const { session, context } = await requireAuthorizedTerminalSessionContext(input);
      await expireIdentityLookups();
      const lookup = await repository.claimNextIdentityLookup({
        deviceId: context.device.id,
        collectionSessionId: session.id,
        claimTtlSeconds,
        supportsProfileConfirmation: Array.isArray(input.terminalCapabilities)
          && input.terminalCapabilities.includes("competitor-profile-confirmation-v1")
          && Array.isArray(input.pluginCapabilities)
          && input.pluginCapabilities.includes("competitor-profile-confirmation-v1"),
      });
      return serializeIdentityLookup(lookup, { includeClaimToken: true });
    },

    async completeIdentityLookup(id, input = {}) {
      const lookupId = positiveInteger(id, "身份查询 ID");
      const claimToken = normalizeText(input.claimToken);
      if (!claimToken) throw collectionError("缺少身份查询领取凭据", 409, "STALE_IDENTITY_LOOKUP_CLAIM");
      const { session, context } = await requireAuthorizedTerminalSessionContext(input);
      await expireIdentityLookups();
      const current = await repository.getIdentityLookup(lookupId);
      if (!current) throw collectionError("企业号查询不存在", 404, "IDENTITY_LOOKUP_NOT_FOUND");
      if (rowNumber(current, "collection_session_id") !== Number(session.id)) {
        throw collectionError("身份查询不属于当前同行采集会话", 409, "STALE_IDENTITY_LOOKUP_CLAIM");
      }
      if (isIdempotentIdentityLookupReport(current, {
        deviceId: context.device.id,
        claimToken,
        status: "succeeded",
      })) return serializeIdentityLookup(current);
      const confirmedProfile = normalizeLookupProfileConfirmation(current, input.confirmedProfile);
      const saved = await repository.completeIdentityLookup({
        id: lookupId,
        deviceId: context.device.id,
        claimToken,
        candidates: confirmedProfile ? [] : normalizeIdentityCandidates(input.candidates),
        confirmedProfile,
      });
      if (!saved) {
        const settled = await repository.getIdentityLookup(lookupId);
        if (isIdempotentIdentityLookupReport(settled, {
          deviceId: context.device.id,
          claimToken,
          status: "succeeded",
        })) return serializeIdentityLookup(settled);
        throw collectionError("身份查询已过期或不属于当前终端", 409, "STALE_IDENTITY_LOOKUP_CLAIM");
      }
      return serializeIdentityLookup(saved);
    },

    async failIdentityLookup(id, input = {}) {
      const lookupId = positiveInteger(id, "身份查询 ID");
      const claimToken = normalizeText(input.claimToken);
      if (!claimToken) throw collectionError("缺少身份查询领取凭据", 409, "STALE_IDENTITY_LOOKUP_CLAIM");
      const { session, context } = await requireAuthorizedTerminalSessionContext(input);
      await expireIdentityLookups();
      const current = await repository.getIdentityLookup(lookupId);
      if (!current) throw collectionError("企业号查询不存在", 404, "IDENTITY_LOOKUP_NOT_FOUND");
      if (rowNumber(current, "collection_session_id") !== Number(session.id)) {
        throw collectionError("身份查询不属于当前同行采集会话", 409, "STALE_IDENTITY_LOOKUP_CLAIM");
      }
      if (isIdempotentIdentityLookupReport(current, {
        deviceId: context.device.id,
        claimToken,
        status: "failed",
      })) return serializeIdentityLookup(current);
      const saved = await repository.failIdentityLookup({
        id: lookupId,
        deviceId: context.device.id,
        claimToken,
        errorCode: normalizeText(input.errorCode).slice(0, 80) || "IDENTITY_LOOKUP_FAILED",
        errorMessage: normalizeText(input.errorMessage).slice(0, 1000) || "企业号查询失败",
      });
      if (!saved) {
        const settled = await repository.getIdentityLookup(lookupId);
        if (isIdempotentIdentityLookupReport(settled, {
          deviceId: context.device.id,
          claimToken,
          status: "failed",
        })) return serializeIdentityLookup(settled);
        throw collectionError("身份查询已过期或不属于当前终端", 409, "STALE_IDENTITY_LOOKUP_CLAIM");
      }
      return serializeIdentityLookup(saved);
    },

    async getPlatformCategoryCatalogStatus(input = {}) {
      await browserSessionContainerService.getAuthorizedTerminalDeviceContext({
        deviceId: input.deviceId || input.installationId,
        deviceCredential: input.deviceCredential,
      });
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

    async heartbeatTerminalSession(input = {}) {
      const { session, context } = await requireAuthorizedTerminalSessionContext(input);
      const containerId = normalizeText(input.containerId);
      if (!containerId || containerId !== rowText(session, "container_id")) {
        throw collectionError("终端会话容器不匹配", 409, "SESSION_CONTAINER_MISMATCH");
      }
      // 在线事实与登录结论、配置 revision 独立；条件更新防止并发退役被复活。
      const accepted = await repository.heartbeatCollectionSession({
        id: session.id, deviceId: context.device.id, containerId,
      });
      if (!accepted) throw collectionError("会话已停用或退役", 409, "SESSION_UNAVAILABLE");
      return { accepted: true, collectionSessionId: Number(accepted.id), containerId: accepted.container_id, receivedAt: accepted.last_heartbeat_at };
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

    async createTargetProfileConfirmation(id, input = {}) {
      const targetId = positiveInteger(id, "同行目标 ID");
      const requestId = normalizeText(input.requestId);
      if (!requestId || requestId.length > 120 || Object.keys(input).some(key => key !== "requestId")) {
        throw collectionError("请重新发起资料确认", 409, "INVALID_PROFILE_CONFIRMATION_INPUT");
      }
      return serializeIdentityLookup(await repository.createTargetProfileConfirmation({ targetId, requestId }));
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

    // Internal until final-page reporting and old projection guards are ready.
    // Save only a server-confirmed lookup reference, never client profile metadata.
    async createWatchTargetFromConfirmation(input = {}, confirmation = {}) {
      const lookupId = positiveInteger(confirmation.lookupId, "主页确认结果 ID");
      if (!Number.isSafeInteger(confirmation.expectedRevision) || confirmation.expectedRevision < 0
        || Object.keys(confirmation).some(key => !["lookupId", "expectedRevision"].includes(key))) {
        throw collectionError("确认结果或版本不正确", 409, "INVALID_PROFILE_SAVE_INPUT");
      }
      const target = normalizeWatchTargetInput(input);
      const session = await requireCollectionSession(target.collectionSessionId, { requireReady: true });
      const normalizedTarget = await bindTargetCategoryToSession(target, session);
      try {
          const avatarAsset = await prepareProfileAvatar(lookupId, { target: normalizedTarget });
          return await repository.createConfirmedWatchTarget(normalizedTarget, { lookupId, expectedRevision: confirmation.expectedRevision, avatarAsset });
      } catch (error) {
        if (error?.code === "23505") throw collectionError("该账号已有同行目标，请更新原目标", 409, "duplicate_competitor_target");
        throw error;
      }
    },

    async saveTargetProfile(id, input = {}) {
      const targetId = positiveInteger(id, "同行目标 ID");
      const lookupId = positiveInteger(input.lookupId, "主页确认结果 ID");
      if (!Object.prototype.hasOwnProperty.call(input, "expectedProfileUid")
        || !Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0
        || Object.keys(input).some(key => !["lookupId", "expectedProfileUid", "expectedRevision"].includes(key))) {
        throw collectionError("只可提交确认结果与资料版本，请刷新后重试", 409, "INVALID_PROFILE_SAVE_INPUT");
      }
      const avatarAsset = await prepareProfileAvatar(lookupId, { targetId });
      return repository.saveConfirmedTargetProfile({ targetId, lookupId,
        expectedProfileUid: input.expectedProfileUid, expectedRevision: input.expectedRevision, avatarAsset });
    },

    async getProfileAvatar(profileUid) {
      if (typeof profileUid !== "string" || !profileUid.trim() || profileUid.length > 1024 || /[\u0000-\u001f]/.test(profileUid)) {
        throw collectionError("头像资料标识不正确", 400, "INVALID_PROFILE_UID");
      }
      if (!avatarService) throw collectionError("头像存储尚未就绪", 503, "AVATAR_STORAGE_UNAVAILABLE");
      return avatarService.read(await repository.getProfileAvatarAsset(profileUid));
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

    // 历史任务不会随当前账本一并拉取。按目标 cursor 分页既避免“最近 50 条”
    // 把旧目标挤掉，也让工作台刷新只读取当前事实。
    async listTargetRuns(targetId, query = {}) {
      const normalizedTargetId = positiveInteger(targetId, "同行目标 ID");
      const limit = Math.max(1, Math.min(200, Number(query.limit) || 50));
      const rows = await repository.listCollectionRuns({
        targetId: normalizedTargetId,
        beforeId: query.cursor ? positiveInteger(query.cursor, "任务游标") : null,
        limit: limit + 1,
      });
      const hasMore = rows.length > limit;
      const runs = rows.slice(0, limit).map(serializeCollectionRun);
      return {
        runs,
        nextCursor: hasMore ? String(runs[runs.length - 1]?.id || "") || null : null,
      };
    },

    async listDailyHealth({ businessDate = toShanghaiDate(now()) } = {}) {
      const [rows, manualRows] = await Promise.all([
        repository.listCollectionHealth({ businessDate }),
        typeof repository.countCollectionManualRuns === "function"
          ? repository.countCollectionManualRuns({ businessDate })
          : Promise.resolve([]),
      ]);
      return serializeDailyCollectionHealth({
        businessDate,
        rows,
        manualRows,
        computedAt: now().toISOString(),
      });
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
      await requireCollectionSession(target.collection_session_id);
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
          supportsDirectProfile: [input.terminalCapabilities, input.pluginCapabilities]
            .every(capabilities => Array.isArray(capabilities) && capabilities.includes("competitor-profile-direct-v1")),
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
      const resultContract = validateCollectionResultSnapshot({
        run: currentRun,
        resultSnapshot: input.resultSnapshot,
        snapshotState:
          input.snapshotState ||
          input.resultSnapshot?.snapshotState ||
          input.resultSnapshot?.snapshot_state,
      });
      if (!resultContract.ok) {
        throw collectionError(resultContract.message, 409, resultContract.code);
      }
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
      const hasEvidenceSnapshot = input.evidenceSnapshot
        && typeof input.evidenceSnapshot === "object"
        && !Array.isArray(input.evidenceSnapshot)
        && Object.keys(input.evidenceSnapshot).length > 0;
      const evidence = hasEvidenceSnapshot ? truncateEvidenceSnapshot(input.evidenceSnapshot) : null;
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
        evidenceSnapshot: evidence?.snapshot,
        evidenceState: evidence?.state,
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
          evidenceState: evidence?.state,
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
  projectionPayloadForCollectionRun: collectionPresentation.projectionPayloadForCollectionRun,
  serializeCollectionRun: collectionPresentation.serializeCollectionRun,
  serializeCollectionSession: collectionPresentation.serializeCollectionSession,
  serializeWatchTarget: collectionPresentation.serializeWatchTarget,
  serializeDailyCollectionHealth: collectionPresentation.serializeDailyCollectionHealth,
};
