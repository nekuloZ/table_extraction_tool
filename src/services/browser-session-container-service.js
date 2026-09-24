const {
  connectionScopeMatchesSheet,
  normalizeConnection,
  normalizeConnectionScope,
  normalizeContainer,
  normalizeInstallation,
  normalizeRuntimePageUrl,
  usesSharedCaptureBinding,
} = require("../domain/browser-session-container");
const {
  browserSessionCredentialMatches,
  hashBrowserSessionCredential,
  normalizeBrowserSessionDevice,
} = require("../domain/browser-session-device");
const {
  validateSessionConnectionBinding,
} = require("./browser-session-connection-policy");
const { randomUUID } = require("node:crypto");

const DEFAULT_CONNECTION_LEASE_TTL_MS = 2 * 60 * 1000;
const TERMINAL_CONTAINER_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function browserSessionError(message, status = 400, code = "") {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  if (code) error.code = code;
  return error;
}

function normalizeInstallationId(value) {
  const id = String(value || "").trim();
  if (!id) throw browserSessionError("缺少插件安装实例 ID");
  return id;
}

function normalizeDeviceId(value) {
  const id = String(value || "").trim();
  if (!id) throw browserSessionError("缺少电脑 ID");
  return id;
}

function normalizeCapabilities(value) {
  const source = Array.isArray(value) ? value : [];
  return [...new Set(source
    .map((item) => String(item || "").trim())
    .filter((item) => /^[a-z0-9_]{2,80}$/i.test(item)))].sort();
}

function hasCapability(installation, capability) {
  return normalizeCapabilities(installation?.capabilities).includes(capability);
}

function serializeContainer(row) {
  if (!row) return null;
  return {
    id: String(row.id || ""),
    label: String(row.label || ""),
    mode: String(row.mode || ""),
  };
}

function serializeInstallation(row) {
  if (!row) return null;
  const deviceId = String(row.device_id || row.deviceId || "");
  const capabilities = Array.isArray(row.capabilities)
    ? row.capabilities.map((value) => String(value || "").trim()).filter(Boolean)
    : [];
  return {
    id: String(row.id || ""),
    containerId: String(row.container_id || row.containerId || ""),
    ...(deviceId ? { deviceId } : {}),
    extensionVersion: String(
      row.extension_version || row.extensionVersion || ""
    ),
    ...(capabilities.length ? { capabilities } : {}),
    ...(row.capabilities_reported_at || row.capabilitiesReportedAt
      ? { capabilitiesReportedAt: row.capabilities_reported_at || row.capabilitiesReportedAt }
      : {}),
  };
}

function isBrowserSessionOnline(lastSeenAt, nowMs) {
  const lastSeenMs = lastSeenAt ? new Date(lastSeenAt).getTime() : NaN;
  return (
    Number.isFinite(lastSeenMs) &&
    Number.isFinite(nowMs) &&
    nowMs - lastSeenMs <= 2 * 60 * 1000
  );
}

function serializeDevice(row, { now = () => new Date() } = {}) {
  if (!row) return null;
  const lastSeenAt = row.last_seen_at || row.lastSeenAt || null;
  const nowMs = now().getTime();
  let rawInstances = row.instances || [];
  if (typeof rawInstances === "string") {
    try {
      rawInstances = JSON.parse(rawInstances);
    } catch {
      rawInstances = [];
    }
  }
  const instances = (Array.isArray(rawInstances) ? rawInstances : []).map(
    (instance) => {
      const instanceLastSeenAt =
        instance.last_seen_at || instance.lastSeenAt || null;
      return {
        id: String(instance.id || ""),
        containerId: String(
          instance.container_id || instance.containerId || ""
        ),
        containerLabel: String(
          instance.container_label || instance.containerLabel || ""
        ),
        containerMode: String(
          instance.container_mode || instance.containerMode || ""
        ),
        extensionVersion: String(
          instance.extension_version || instance.extensionVersion || ""
        ),
        capabilities: Array.isArray(instance.capabilities)
          ? instance.capabilities.map((value) => String(value || "").trim()).filter(Boolean)
          : [],
        lastSeenAt: instanceLastSeenAt,
        isOnline: isBrowserSessionOnline(instanceLastSeenAt, nowMs),
      };
    }
  );
  return {
    id: String(row.id || ""),
    label: String(row.label || ""),
    status: String(row.status || "pending"),
    authorizedAt: row.authorized_at || row.authorizedAt || null,
    lastSeenAt,
    isOnline: isBrowserSessionOnline(lastSeenAt, nowMs),
    instanceCount: Number(
      row.instance_count ?? row.instanceCount ?? instances.length
    ),
    instances,
  };
}

function serializeLease(row, status) {
  if (!row) return null;
  return {
    status: String(status || "acquire"),
    expiresAt: row.expires_at || row.expiresAt || null,
    containerId: String(row.container_id || row.containerId || ""),
  };
}

function serializeConnection(row) {
  if (!row) return null;
  const connectionId = Number(row.connection_id ?? row.connectionId);
  const containerId = String(row.container_id || row.containerId || "");
  const ownerDeviceId = String(row.owner_device_id || row.ownerDeviceId || "");
  const accountId = Number(row.account_id ?? row.accountId);
  const accountDisplayName = String(
    row.account_display_name ?? row.accountDisplayName ?? ""
  ).trim();
  const supersededByConnectionId = Number(
    row.superseded_by_connection_id ?? row.supersededByConnectionId
  );
  const lifecycleState = String(row.lifecycle_state || row.lifecycleState || "").trim();
  const availableRoomNames = Array.isArray(row.available_room_names ?? row.availableRoomNames)
    ? (row.available_room_names ?? row.availableRoomNames)
        .map((name) => String(name || "").trim())
        .filter(Boolean)
    : [];
  const leaseExpiresAt = row.lease_expires_at || row.leaseExpiresAt || null;
  const leaseActive = Number.isFinite(new Date(leaseExpiresAt || "").getTime()) &&
    new Date(leaseExpiresAt).getTime() > Date.now();
  const channelOwner = String(row.lease_device_id || row.leaseDeviceId || "") === ownerDeviceId &&
    String(row.lease_container_id || row.leaseContainerId || "") === containerId;
  return {
    ...(Number.isInteger(connectionId) && connectionId > 0 ? { connectionId } : {}),
    sourceType: String(row.source_type || row.sourceType || ""),
    roomName: String(row.room_name || row.roomName || ""),
    accountName: String(row.account_name || row.accountName || ""),
    ...(Number.isSafeInteger(accountId) && accountId > 0 ? { accountId } : {}),
    ...(accountDisplayName ? { accountDisplayName } : {}),
    ...(lifecycleState ? { lifecycleState } : {}),
    ...(Number.isSafeInteger(supersededByConnectionId) && supersededByConnectionId > 0
      ? { supersededByConnectionId }
      : {}),
    ...((row.superseded_at || row.supersededAt)
      ? { supersededAt: row.superseded_at || row.supersededAt }
      : {}),
    availableRoomNames,
    containerId,
    primaryBinding: !row.canonical_container_id ||
      String(row.canonical_container_id) === containerId,
    ...(ownerDeviceId ? { ownerDeviceId } : {}),
    bindingStatus: containerId ? "bound" : "unbound",
    pageUrl: String(row.page_url || row.pageUrl || ""),
    pageUpdatedAt: row.page_updated_at || row.pageUpdatedAt || null,
    ...(("lease_expires_at" in row || "leaseExpiresAt" in row) ? {
      captureChannel: {
        status: leaseActive ? (channelOwner ? "active" : "occupied") : "available",
        expiresAt: leaseActive ? leaseExpiresAt : null,
        ...(leaseActive && !channelOwner ? {
          occupiedBy: [String(row.lease_device_label || ""), String(row.lease_container_label || "")]
            .filter(Boolean).join(" · ") || "其他会话",
        } : {}),
      },
    } : {}),
    ...((row.rebound_at || row.reboundAt)
      ? { reboundAt: row.rebound_at || row.reboundAt }
      : {}),
    ...((row.account_target_smoke_at || row.accountTargetSmokeAt)
      ? { accountTargetSmokeAt: row.account_target_smoke_at || row.accountTargetSmokeAt }
      : {}),
    container: containerId
      ? {
          id: containerId,
          label: String(row.container_label || row.containerLabel || ""),
          mode: String(row.container_mode || row.containerMode || ""),
        }
      : null,
  };
}

function normalizeOptionalConnectionId(value) {
  if (value === null || value === undefined || value === "") return null;
  const connectionId = Number(value);
  if (!Number.isInteger(connectionId) || connectionId <= 0) {
    throw browserSessionError("连接 ID 不正确");
  }
  return connectionId;
}

function connectionIdentityMatches(saved, connection, { allowUnboundContainer = false } = {}) {
  const requestedContainerId = String(connection?.containerId || "");
  const savedContainerId = String(saved?.container_id || saved?.containerId || "");
  return (
    String(saved?.source_type || saved?.sourceType || "") === connection.sourceType &&
    (!requestedContainerId || savedContainerId === requestedContainerId ||
      (allowUnboundContainer && !savedContainerId)) &&
    (connection.accountId === undefined ||
      Number(saved?.account_id ?? saved?.accountId) === Number(connection.accountId))
  );
}

function normalizeOptionalAccountId(value) {
  if (value === null || value === undefined || value === "") return null;
  const accountId = Number(value);
  if (!Number.isInteger(accountId) || accountId <= 0) {
    throw browserSessionError("直播账号标识不正确");
  }
  return accountId;
}

function connectionLifecycleState(row) {
  return String(row?.lifecycle_state || row?.lifecycleState || "active").trim() || "active";
}

function normalizeMigrationOperationId(value) {
  const operationId = String(value || "").trim();
  if (!UUID_PATTERN.test(operationId)) {
    throw browserSessionError("迁移操作 ID 必须是 UUID");
  }
  return operationId;
}

function normalizeMigrationPreviewRevision(value) {
  const revision = String(value || "").trim();
  if (!revision || revision.length > 500) {
    throw browserSessionError("迁移预览版本不正确");
  }
  return revision;
}

function normalizeMigrationTargetAccountId(value) {
  const accountId = Number(value);
  if (!Number.isSafeInteger(accountId) || accountId <= 0) {
    throw browserSessionError("请选择全局账号");
  }
  return accountId;
}

function normalizeMigrationSourceConnectionIds(value) {
  const source = Array.isArray(value) ? value : [];
  const connectionIds = [...new Set(source.map((item) => Number(item)))]
    .filter((connectionId) => Number.isSafeInteger(connectionId) && connectionId > 0)
    .sort((left, right) => left - right);
  if (!connectionIds.length) {
    throw browserSessionError("至少选择一个待迁移的数据连接");
  }
  return connectionIds;
}

function connectionScopeFromRow(row, fallback = {}) {
  const connectionId = Number(row?.connection_id ?? row?.connectionId);
  const accountId = Number(row?.account_id ?? row?.accountId);
  return {
    sourceType: String(row?.source_type || row?.sourceType || fallback.sourceType || ""),
    roomName: String(row?.room_name || row?.roomName || fallback.roomName || ""),
    accountName: String(row?.account_name || row?.accountName || fallback.accountName || ""),
    containerId: String(row?.container_id || row?.containerId || fallback.containerId || ""),
    ...(Number.isSafeInteger(connectionId) && connectionId > 0 ? { connectionId } : {}),
    ...(Number.isSafeInteger(accountId) && accountId > 0 ? { accountId } : {}),
  };
}

const UPLOAD_ATTEMPT_STATUSES = new Set([
  "attempting",
  "waiting_snapshot",
  "pending",
  "submitted",
  "protected",
  "succeeded",
  "failed",
]);

function uploadAttemptText(value, maxLength = 500) {
  return String(value || "").trim().slice(0, maxLength);
}

function serializeUploadAttempt(row) {
  if (!row) return null;
  const scheduleEntryId = Number(row.schedule_entry_id ?? row.scheduleEntryId);
  const connectionId = Number(row.connection_id ?? row.connectionId);
  const accountId = Number(row.account_id ?? row.accountId);
  const targetSheetId = Number(row.target_sheet_id ?? row.targetSheetId);
  return {
    id: Number(row.id) || null,
    installationId: String(row.installation_id || row.installationId || ""),
    deviceId: String(row.device_id || row.deviceId || ""),
    executorInstanceId: String(row.executor_instance_id || row.executorInstanceId || ""),
    profileId: String(row.profile_id || row.profileId || ""),
    roomName: String(row.room_name || row.roomName || ""),
    accountName: String(row.account_name || row.accountName || ""),
    ...(Number.isSafeInteger(connectionId) && connectionId > 0 ? { connectionId } : {}),
    ...(Number.isSafeInteger(accountId) && accountId > 0 ? { accountId } : {}),
    ...(Number.isSafeInteger(targetSheetId) && targetSheetId > 0 ? { targetSheetId } : {}),
    targetRevision: Number.isInteger(Number(row.target_revision ?? row.targetRevision))
      ? Number(row.target_revision ?? row.targetRevision)
      : null,
    matchBasis: String(row.match_basis || row.matchBasis || ""),
    selectionMode: String(row.selection_mode || row.selectionMode || ""),
    capturedAt: row.captured_at || row.capturedAt || null,
    scheduleEntryId: Number.isInteger(scheduleEntryId) && scheduleEntryId > 0
      ? scheduleEntryId
      : null,
    triggerType: String(row.trigger_type || row.triggerType || ""),
    status: String(row.status || ""),
    failureNode: String(row.failure_node || row.failureNode || ""),
    errorMessage: String(row.error_message || row.errorMessage || ""),
    extensionVersion: String(row.extension_version || row.extensionVersion || ""),
    attemptedAt: row.attempted_at || row.attemptedAt || null,
    details: row.details && typeof row.details === "object" ? row.details : {},
  };
}

function normalizedUploadAttemptStatus(value) {
  const status = uploadAttemptText(value, 40);
  if (!UPLOAD_ATTEMPT_STATUSES.has(status)) {
    throw browserSessionError("上传日志状态不正确");
  }
  return status;
}

function createBrowserSessionContainerService({
  repository,
  collectionSessionRepository = null,
  now = () => new Date(),
  connectionLeaseTtlMs = DEFAULT_CONNECTION_LEASE_TTL_MS,
}) {
  if (!repository) throw new Error("browser session repository is required");

  async function getContainerConnections(containerId) {
    if (typeof repository.listConnectionsByContainer === "function") {
      return repository.listConnectionsByContainer(containerId);
    }
    if (typeof repository.listConnections !== "function") return [];
    const connections = await repository.listConnections();
    return connections.filter(
      (connection) => String(connection.container_id || connection.containerId || "") === containerId
    );
  }

  function connectionBindingDecision(container, existingConnections, candidate) {
    return validateSessionConnectionBinding({
      existingConnections,
      candidate,
      containerMode: String(container.mode || container.container_mode || ""),
    });
  }

  function throwConnectionBindingPolicyError(decision) {
    const messages = {
      compass_session_limit: "\u4e00\u4e2a\u6d4f\u89c8\u5668\u4f1a\u8bdd\u53ea\u80fd\u7ed1\u5b9a\u4e00\u4e2a\u6296\u97f3\u7f57\u76d8\u8fde\u63a5",
      shop_requires_isolated: "\u6296\u5e97\u5fc5\u987b\u4f7f\u7528\u72ec\u7acb\u6d4f\u89c8\u5668\u4f1a\u8bdd",
      shop_session_exclusive: "\u6296\u5e97\u4f1a\u8bdd\u4e0d\u80fd\u4e0e\u7f57\u76d8\u6216\u5343\u5ddd\u8fde\u63a5\u6df7\u7528",
      unsupported_source_type: "\u4e0d\u652f\u6301\u7684\u6570\u636e\u6765\u6e90",
    };
    throw browserSessionError(messages[decision.code] || "\u8fde\u63a5\u7ed1\u5b9a\u4e0d\u7b26\u5408\u4f1a\u8bdd\u89c4\u5219", 409, decision.code);
  }

  async function assertConnectionBindingAllowed(containerId, candidate) {
    const container = await repository.getContainer(containerId);
    if (!container) {
      throw browserSessionError("浏览器容器不存在", 404);
    }
    const existingConnections = await getContainerConnections(containerId);
    const decision = connectionBindingDecision(container, existingConnections, candidate);
    if (decision.ok) return;
    throwConnectionBindingPolicyError(decision);
  }

  async function assertContainerHasNoCollectionSession(containerId, deviceId) {
    if (!collectionSessionRepository || !deviceId) return;
    const session = await collectionSessionRepository.getCollectionSessionByContainer({
      deviceId: String(deviceId),
      containerId: String(containerId),
    });
    if (session) {
      throw browserSessionError(
        "同行采集专用会话不能绑定罗盘或千川数据连接",
        409,
        "collection_session_container_reserved"
      );
    }
  }

  async function requireInstallationForContainer(installationId, containerId) {
    const installation = await repository.getInstallation(installationId);
    if (!installation) {
      throw browserSessionError("当前浏览器插件尚未登记会话容器", 409);
    }
    if (String(installation.container_id || installation.containerId || "") !== containerId) {
      throw browserSessionError("当前插件安装实例不属于此浏览器容器", 409);
    }
    return installation;
  }

  async function requireAuthorizedDevice(installation, deviceCredential, { required = false } = {}) {
    if (!String(deviceCredential || "").trim()) {
      if (required) {
        throw browserSessionError("当前电脑缺少授权凭据，请重新连接当前页面", 409);
      }
      return null;
    }
    const deviceId = String(installation.device_id || installation.deviceId || "").trim();
    if (!deviceId) {
      if (required) {
        throw browserSessionError("当前电脑尚未登记", 409);
      }
      return null;
    }
    const device = await repository.getDevice(deviceId);
    if (!device) {
      throw browserSessionError("当前电脑尚未登记", 409);
    }
    if (!browserSessionCredentialMatches(deviceCredential, device.credential_hash || device.credentialHash)) {
      throw browserSessionError("当前电脑授权凭据无效", 401);
    }
    if (String(device.status || "pending") === "pending") {
      throw browserSessionError("当前电脑等待运营授权", 409);
    }
    if (String(device.status) !== "authorized") {
      throw browserSessionError("当前电脑授权已被撤销", 409);
    }
    return device;
  }

  async function requireOwnedConnection(connection, device = null) {
    const saved = connection.connectionId && usesSharedCaptureBinding(connection.sourceType) &&
      typeof repository.getConnectionBinding === "function"
      ? await repository.getConnectionBinding({
        connectionId: connection.connectionId,
        containerId: connection.containerId,
        deviceId: device?.id || "",
      })
      : await repository.getConnection(connection);
    if (!saved) {
      throw browserSessionError("当前数据连接尚未归属浏览器容器", 409);
    }
    if (String(saved.container_id || saved.containerId || "") !== connection.containerId) {
      throw browserSessionError("当前浏览器容器不属于此数据连接", 409);
    }
    const ownerDeviceId = String(saved.owner_device_id || saved.ownerDeviceId || "");
    if (device && ownerDeviceId && ownerDeviceId !== String(device.id)) {
      throw browserSessionError("当前数据连接属于另一台电脑", 409);
    }
    return saved;
  }

  async function resolveConnectionIdentity(
    input,
    connection,
    { requireExisting = false, allowUnboundContainer = false, allowSharedBinding = false } = {}
  ) {
    const connectionId = normalizeOptionalConnectionId(input.connectionId);
    if (!connectionId && !requireExisting) return connection;
    const canonical = connectionId
      ? await (typeof repository.getConnectionById === "function"
        ? repository.getConnectionById(connectionId)
        : null)
      : await (typeof repository.getConnection === "function"
        ? repository.getConnection(connection)
        : null);
    const saved = connectionId && requireExisting && usesSharedCaptureBinding(connection.sourceType) &&
      typeof repository.getConnectionBinding === "function"
      ? await repository.getConnectionBinding({
        connectionId,
        containerId: connection.containerId,
      })
      : canonical;
    if (!saved) {
      if (!connectionId) return connection;
      throw browserSessionError("浏览器数据连接不存在", 404, "connection_not_found");
    }
    if (connectionLifecycleState(saved) !== "active") {
      const error = browserSessionError(
        "该数据连接已迁移，请在目标电脑重新绑定后再上传",
        409,
        "CONNECTION_REBIND_REQUIRED"
      );
      const targetConnectionId = Number(
        saved.superseded_by_connection_id ?? saved.supersededByConnectionId
      );
      if (Number.isSafeInteger(targetConnectionId) && targetConnectionId > 0) {
        error.targetConnectionId = targetConnectionId;
      }
      throw error;
    }
    if (!connectionIdentityMatches(saved,
      allowSharedBinding ? { ...connection, containerId: "" } : connection,
      { allowUnboundContainer })) {
      throw browserSessionError(
        "连接 ID 与平台、全局账号或当前浏览器容器不一致；当前浏览器容器不属于此数据连接，请刷新连接后重试",
        409,
        "CONNECTION_IDENTITY_CONFLICT"
      );
    }
    return {
      ...connectionScopeFromRow(saved, connection),
      ...(allowSharedBinding ? { containerId: connection.containerId } : {}),
    };
  }

  async function requireActiveLease(connection, device) {
    if (!device) {
      throw browserSessionError("当前电脑尚未授权", 409);
    }
    const isCanonical = Number.isSafeInteger(Number(connection.connectionId)) &&
      Number(connection.connectionId) > 0 &&
      Number.isSafeInteger(Number(connection.accountId)) && Number(connection.accountId) > 0 &&
      typeof repository.getConnectionLeaseV2 === "function";
    const lease = isCanonical
      ? await repository.getConnectionLeaseV2({ connectionId: connection.connectionId })
      : await repository.getConnectionLease(connection);
    const expiresAt = new Date(lease?.expires_at || lease?.expiresAt || "");
    const isActive = Number.isFinite(expiresAt.getTime()) && expiresAt.getTime() > now().getTime();
    const ownerId = String(lease?.device_id || lease?.deviceId || "");
    const ownerContainerId = String(lease?.container_id || lease?.containerId || "");
    if (!isActive || ownerId !== String(device.id) ||
        (isCanonical && ownerContainerId !== String(connection.containerId || ""))) {
      throw browserSessionError("当前电脑没有有效采集租约，请重新连接当前页面", 409);
    }
    return lease;
  }

  async function acquireOwnedConnectionLease(connection, device) {
    if (!device) {
      throw browserSessionError("当前电脑尚未授权", 409);
    }
    await requireOwnedConnection(connection, device);
    const isCanonical = Number.isSafeInteger(Number(connection.connectionId)) &&
      Number(connection.connectionId) > 0 &&
      Number.isSafeInteger(Number(connection.accountId)) && Number(connection.accountId) > 0 &&
      typeof repository.acquireCanonicalConnectionLease === "function";
    const result = isCanonical
      ? await repository.acquireCanonicalConnectionLease({
        connectionId: connection.connectionId,
        deviceId: String(device.id),
        containerId: String(connection.containerId),
        now: now(),
        ttlMs: connectionLeaseTtlMs,
      })
      : await repository.acquireConnectionLease({
        connection,
        deviceId: String(device.id),
        now: now(),
        ttlMs: connectionLeaseTtlMs,
      });
    if (result.status === "binding_missing") {
      throw browserSessionError("当前会话已解除账号绑定，请重新选择数据连接", 409, "CONNECTION_BINDING_MISSING");
    }
    if (result.status === "conflict") {
      throw browserSessionError(
        `该连接的采集通道已被其他会话占用，租约至 ${result.expiresAt || "稍后"}`,
        409,
        "CAPTURE_CHANNEL_OCCUPIED"
      );
    }
    return result;
  }

  async function assertStructuredSubmission({ captureContext, sheet, sourceType }) {
    if (!captureContext || typeof captureContext !== "object") {
      throw browserSessionError("结构化导入缺少浏览器会话上下文", 409);
    }
    const installationId = normalizeInstallationId(captureContext.installationId);
    const connection = await resolveConnectionIdentity(
      captureContext,
      normalizeConnection(captureContext),
      { requireExisting: true }
    );
    if (connection.sourceType !== sourceType) {
      const sourceLabel = sourceType === "compass" ? "罗盘" : "千川";
      throw browserSessionError(`结构化导入只接受${sourceLabel}浏览器会话上下文`, 409);
    }
    const installation = await requireInstallationForContainer(installationId, connection.containerId);
    const device = await requireAuthorizedDevice(installation, captureContext.deviceCredential, { required: true });
    const connectionAccountId = Number(connection.accountId);
    const sheetAccountId = Number(sheet?.account_id ?? sheet?.accountId);
    const sameConfirmedAccount =
      Number.isSafeInteger(connectionAccountId) && connectionAccountId > 0 &&
      connectionAccountId === sheetAccountId;
    if (!sameConfirmedAccount && !connectionScopeMatchesSheet(connection, sheet)) {
      throw browserSessionError("浏览器连接与目标数据单范围不一致", 409);
    }
    const saved = await requireOwnedConnection(connection, device);
    const lease = await requireActiveLease(connection, device);
    return {
      installation: serializeInstallation(installation),
      device: serializeDevice(device, { now }),
      lease: serializeLease(lease, "active"),
      connection: serializeConnection(saved),
    };
  }

  async function accountTargetReadiness() {
    if (typeof repository.listAccountTargetDevices !== "function") {
      return { requiredDeviceCount: 2, devices: [], ready: false, reason: "unavailable" };
    }
    const rows = await repository.listAccountTargetDevices();
    const devices = new Map();
    for (const row of rows) {
      const deviceId = String(row.device_id || row.deviceId || "").trim();
      if (!deviceId) continue;
      const current = devices.get(deviceId) || {
        deviceId,
        capabilityReported: false,
        rebound: false,
        smokePassed: false,
        installationIds: [],
        connectionIds: [],
      };
      const capabilities = normalizeCapabilities(row.capabilities);
      current.capabilityReported = current.capabilityReported || capabilities.includes("account_target_v1");
      if (row.installation_id || row.installationId) {
        current.installationIds.push(String(row.installation_id || row.installationId));
      }
      const connectionId = Number(row.connection_id ?? row.connectionId);
      if (Number.isSafeInteger(connectionId) && connectionId > 0) {
        current.connectionIds.push(connectionId);
      }
      const accountId = Number(row.account_id ?? row.accountId);
      current.rebound = current.rebound || (
        Number.isSafeInteger(accountId) && accountId > 0 &&
        Boolean(row.rebound_at || row.reboundAt)
      );
      current.smokePassed = current.smokePassed || Boolean(
        row.account_target_smoke_at || row.accountTargetSmokeAt
      );
      devices.set(deviceId, current);
    }
    const list = [...devices.values()].map((device) => {
      const connectionIds = [...new Set(device.connectionIds)];
      return {
        ...device,
        installationIds: [...new Set(device.installationIds)],
        connectionIds,
        // 灰度只影响拥有数据连接、实际负责上传的设备。单纯被授权的旧电脑
        // 不应阻塞切换；上传成功记录则作为切换后的观测结果，而非前置条件。
        uploadResponsible: connectionIds.length > 0,
        ready: device.capabilityReported && device.rebound,
      };
    });
    const uploadDevices = list.filter((device) => device.uploadResponsible);
    const ready = uploadDevices.length > 0 && uploadDevices.every((device) => device.ready);
    return {
      requiredDeviceCount: uploadDevices.length,
      uploadDeviceCount: uploadDevices.length,
      devices: list,
      ready,
      reason: uploadDevices.length === 0
        ? "no_upload_device"
        : ready
          ? "ready"
          : "upload_device_incomplete",
    };
  }

  async function getAccountTargetRollout() {
    const row = typeof repository.getAccountTargetRollout === "function"
      ? await repository.getAccountTargetRollout()
      : { enabled: false };
    const readiness = await accountTargetReadiness();
    return {
      enabled: Boolean(row?.enabled),
      enabledAt: row?.enabled_at || row?.enabledAt || null,
      readiness,
    };
  }

  async function getAccountTargetContext(input = {}, { renewLease = false } = {}) {
    const installationId = normalizeInstallationId(input.installationId);
    const connectionId = normalizeOptionalConnectionId(input.connectionId);
    if (!connectionId) {
      throw browserSessionError("插件需要重新绑定确认账号后才能上传", 409, "PLUGIN_ACCOUNT_REBIND_REQUIRED");
    }
    const installation = await repository.getInstallation(installationId);
    if (!installation) throw browserSessionError("当前浏览器插件尚未登记会话容器", 409);
    const device = await requireAuthorizedDevice(installation, input.deviceCredential, { required: true });
    const connection = await repository.getConnectionById(connectionId);
    if (!connection) throw browserSessionError("浏览器数据连接不存在", 404, "connection_not_found");
    if (connectionLifecycleState(connection) !== "active") {
      throw browserSessionError("该数据连接已迁移，请在当前电脑重新绑定后再上传", 409, "CONNECTION_REBIND_REQUIRED");
    }
    if (String(connection.source_type || connection.sourceType || "") !== "compass") {
      throw browserSessionError("插件账号目标只支持罗盘直播大屏", 409, "PLUGIN_TARGET_SOURCE_UNSUPPORTED");
    }
    const bound = typeof repository.getConnectionBinding === "function"
      ? await repository.getConnectionBinding({
        connectionId,
        containerId: String(installation.container_id || installation.containerId || ""),
        deviceId: String(device.id),
      })
      : connection;
    if (!bound || String(bound.container_id || bound.containerId || "") !== String(installation.container_id || installation.containerId || "")) {
      throw browserSessionError("当前浏览器容器不属于此数据连接", 409, "connection_identity_mismatch");
    }
    if (String(bound.owner_device_id || bound.ownerDeviceId || "") !== String(device.id)) {
      throw browserSessionError("当前数据连接属于另一台电脑", 409, "connection_reserved_by_another_device");
    }
    const accountId = Number(connection.account_id ?? connection.accountId);
    if (!Number.isSafeInteger(accountId) || accountId <= 0 || !connection.rebound_at && !connection.reboundAt) {
      throw browserSessionError("当前数据连接尚未重新绑定确认账号", 409, "PLUGIN_ACCOUNT_REBIND_REQUIRED");
    }
    if (!hasCapability(installation, "account_target_v1")) {
      throw browserSessionError("当前插件版本过旧，请更新并重新绑定账号", 409, "PLUGIN_CLIENT_OUTDATED");
    }
    const scope = connectionScopeFromRow(bound);
    const lease = renewLease
      ? (await acquireOwnedConnectionLease(scope, device)).lease
      : await requireActiveLease(scope, device);
    return {
      installation: serializeInstallation(installation),
      device: serializeDevice(device, { now }),
      connection: serializeConnection(bound),
      lease: serializeLease(lease, renewLease ? "renew" : "active"),
      rollout: await getAccountTargetRollout(),
    };
  }

  async function getAuthorizedTerminalDeviceContext(input = {}) {
    const deviceId = normalizeDeviceId(input.deviceId);
    const credential = String(input.deviceCredential || "").trim();
    if (!credential) {
      throw browserSessionError("当前电脑缺少授权凭据，请重新连接采集终端", 409);
    }
    const device = await repository.getDevice(deviceId);
    if (!device) throw browserSessionError("当前电脑尚未登记", 409);
    if (!browserSessionCredentialMatches(credential, device.credential_hash || device.credentialHash)) {
      throw browserSessionError("当前电脑授权凭据无效", 401);
    }
    if (String(device.status || "pending") !== "authorized") {
      throw browserSessionError(
        String(device.status || "pending") === "revoked"
          ? "当前电脑授权已被撤销"
          : "当前电脑等待运营授权",
        409
      );
    }
    await repository.touchDevice(deviceId);
    return { device: serializeDevice(device, { now }) };
  }

  return {
    async listBindingCatalog(input = {}) {
      const { device } = await getAuthorizedTerminalDeviceContext(input);
      const rows = await repository.listBindingCatalog({
        deviceId: device.id, credentialHash: hashBrowserSessionCredential(String(input.deviceCredential || "").trim()),
      });
      if (!rows) throw browserSessionError("当前电脑授权已变化，请重新连接采集终端", 409);
      const accounts = new Map(), rooms = new Map();
      for (const row of rows) {
        const id = Number(row.account_id), roomId = Number(row.room_id);
        if (!Number.isSafeInteger(id) || id <= 0) continue;
        if (!accounts.has(id)) accounts.set(id, {
          id, displayName: row.display_name, status: "confirmed", roomIds: [], roomNames: [],
        });
        const account = accounts.get(id);
        if (!Number.isSafeInteger(roomId) || roomId <= 0 || !row.room_name) continue;
        if (!account.roomIds.includes(roomId)) {
          account.roomIds.push(roomId); account.roomNames.push(row.room_name);
        }
        if (!rooms.has(roomId)) rooms.set(roomId, { slotIndex: roomId, name: row.room_name, accounts: [], accountNames: [] });
        const room = rooms.get(roomId);
        if (!room.accounts.some(item => item.id === id)) {
          room.accounts.push({ id, displayName: row.display_name, status: "confirmed" });
          room.accountNames.push(row.display_name);
        }
      }
      return { accounts: [...accounts.values()], rooms: [...rooms.values()].sort((a,b) => a.slotIndex - b.slotIndex) };
    },

    async registerInstallation(input = {}) {
      const container = normalizeContainer(input.container);
      const installation = normalizeInstallation(input.installation);
      if (installation.containerId !== container.id) {
        throw browserSessionError("插件安装实例与浏览器容器不匹配");
      }
      const device = normalizeBrowserSessionDevice({
        ...input.device,
        id: String(input.device?.id || "").trim() || installation.id,
      });
      const previousProof = String(input.previousDeviceCredential || "").trim();
      const saved = await repository.registerAuthenticatedInstallation({
        container,
        installation: { ...installation, capabilities: normalizeCapabilities(input.installation?.capabilities) },
        device: { id: device.id, label: device.label, credentialHash: hashBrowserSessionCredential(device.credential) },
        previousCredentialHash: previousProof ? hashBrowserSessionCredential(previousProof) : "",
      });
      const registrationErrors = {
        credential_conflict: "当前电脑凭据与已登记电脑不一致，请核查会话代理",
        ownership_conflict: "插件安装实例归属不一致，请人工核查，不要更换实例 ID 重试",
        migration_proof_required: "旧设备凭据缺失或不匹配，无法迁移授权，请人工核查",
        device_revoked: "当前或旧设备授权已被撤销，不能通过注册恢复授权",
        migration_requires_review: "旧设备仍有关联会话或未完成采集，请先人工核查迁移",
      };
      if (saved.status !== "registered") {
        throw browserSessionError(registrationErrors[saved.status] || "设备登记失败", 409);
      }
      return {
        container: serializeContainer(saved.container),
        installation: serializeInstallation(saved.installation),
        device: serializeDevice(saved.device, { now }),
      };
    },

    async heartbeat({ installationId, deviceCredential } = {}) {
      const id = normalizeInstallationId(installationId);
      const installation = await repository.getInstallation(id);
      if (!installation) {
        throw browserSessionError("浏览器会话插件安装实例不存在", 404);
      }
      // Installation IDs are identifiers, not authentication. Validate before updating either clock.
      const device = await requireAuthorizedDevice(installation, deviceCredential, { required: true });
      const touched = await repository.touchInstallation(id);
      if (!touched) {
        throw browserSessionError("浏览器会话插件安装实例不存在", 404);
      }
      await repository.touchDevice(String(device.id));
      return {
        installation: serializeInstallation(touched),
      };
    },

    async recordUploadAttempt(input = {}) {
      const installationId = normalizeInstallationId(input.installationId);
      const installation = await repository.getInstallation(installationId);
      if (!installation) {
        throw browserSessionError("当前浏览器插件尚未登记会话容器", 409);
      }
      const device = await requireAuthorizedDevice(
        installation,
        input.deviceCredential,
        { required: true }
      );
      if (typeof repository.recordUploadAttempt !== "function") {
        throw browserSessionError("上传日志存储尚未启用", 503);
      }
      const requestedVersion = uploadAttemptText(input.extensionVersion, 40);
      const registeredVersion = String(
        installation.extension_version || installation.extensionVersion || ""
      );
      const attemptedDate = new Date(input.attemptedAt || now());
      const scheduleEntryId = Number(input.scheduleEntryId);
      const connectionId = Number(input.connectionId);
      const accountId = Number(input.accountId);
      const targetSheetId = Number(input.targetSheetId);
      const targetRevision = Number(input.targetRevision);
      const details = input.details && typeof input.details === "object"
        ? { ...input.details }
        : {};
      if (requestedVersion && registeredVersion && requestedVersion !== registeredVersion) {
        details.registeredExtensionVersion = registeredVersion;
        details.versionMismatch = true;
      }
      const saved = await repository.recordUploadAttempt({
        installationId,
        deviceId: String(device.id),
        executorInstanceId: uploadAttemptText(input.executorInstanceId, 160),
        profileId: uploadAttemptText(input.profileId, 80),
        roomName: uploadAttemptText(input.roomName, 120),
        accountName: uploadAttemptText(input.accountName, 120),
        scheduleEntryId: Number.isInteger(scheduleEntryId) && scheduleEntryId > 0
          ? scheduleEntryId
          : null,
        connectionId: Number.isSafeInteger(connectionId) && connectionId > 0
          ? connectionId
          : null,
        accountId: Number.isSafeInteger(accountId) && accountId > 0
          ? accountId
          : null,
        targetSheetId: Number.isSafeInteger(targetSheetId) && targetSheetId > 0
          ? targetSheetId
          : null,
        targetRevision: Number.isSafeInteger(targetRevision) && targetRevision >= 0
          ? targetRevision
          : null,
        matchBasis: uploadAttemptText(input.matchBasis, 60),
        selectionMode: uploadAttemptText(input.selectionMode, 60),
        capturedAt: (() => {
          const value = new Date(input.capturedAt || "");
          return Number.isFinite(value.getTime()) ? value : null;
        })(),
        triggerType: uploadAttemptText(input.triggerType, 60),
        status: normalizedUploadAttemptStatus(input.status),
        failureNode: uploadAttemptText(input.failureNode, 80),
        errorMessage: uploadAttemptText(input.errorMessage, 1000),
        extensionVersion: requestedVersion || registeredVersion,
        attemptedAt: Number.isFinite(attemptedDate.getTime()) ? attemptedDate : now(),
        details,
      });
      return serializeUploadAttempt(saved);
    },

    async listUploadAttempts(input = {}) {
      if (typeof repository.listUploadAttempts !== "function") return [];
      const rows = await repository.listUploadAttempts(input.limit);
      return rows.map(serializeUploadAttempt);
    },

    async getAccountTargetRollout() {
      return getAccountTargetRollout();
    },

    async setAccountTargetRolloutEnabled({ enabled } = {}) {
      if (typeof repository.setAccountTargetRolloutEnabled !== "function") {
        throw browserSessionError("插件账号目标灰度尚未启用", 503);
      }
      if (Boolean(enabled)) {
        const readiness = await accountTargetReadiness();
        if (!readiness.ready) {
          throw browserSessionError(
            "负责数据上传的电脑尚未完成插件能力上报或账号重绑，不能启用新归属规则",
            409,
            "account_target_rollout_not_ready"
          );
        }
      }
      await repository.setAccountTargetRolloutEnabled(Boolean(enabled));
      return getAccountTargetRollout();
    },

    getAccountTargetContext,

    async markAccountTargetSmoke({ connectionId, deviceId } = {}) {
      const normalizedConnectionId = normalizeOptionalConnectionId(connectionId);
      const normalizedDeviceId = normalizeDeviceId(deviceId);
      if (typeof repository.markAccountTargetSmoke !== "function") {
        throw browserSessionError("插件账号目标上传验证尚未启用", 503);
      }
      const saved = await repository.markAccountTargetSmoke({
        connectionId: normalizedConnectionId,
        deviceId: normalizedDeviceId,
      });
      if (!saved) {
        throw browserSessionError("当前连接不能记录账号目标上传验证", 409);
      }
      return serializeConnection(saved);
    },

    async listDevices() {
      const rows = await repository.listDevices();
      return rows.map((row) => serializeDevice(row, { now }));
    },

    async authorizeDevice({ deviceId } = {}) {
      const saved = await repository.authorizeDevice(normalizeDeviceId(deviceId));
      if (!saved) throw browserSessionError("电脑不存在", 404);
      return serializeDevice(saved, { now });
    },

    async revokeDevice({ deviceId } = {}) {
      const saved = await repository.revokeDevice(normalizeDeviceId(deviceId));
      if (!saved) throw browserSessionError("电脑不存在", 404);
      return serializeDevice(saved, { now });
    },

    async deleteDevice({ deviceId } = {}) {
      const deleted = await repository.deleteDevice(normalizeDeviceId(deviceId));
      if (!deleted) throw browserSessionError("电脑不存在", 404);
      return serializeDevice(deleted, { now });
    },

    async listConnections({ includeSuperseded = false } = {}) {
      const rows = await repository.listConnections({ includeSuperseded: Boolean(includeSuperseded) });
      return rows.map(serializeConnection);
    },

    async getConnectionIdentityAudit() {
      if (typeof repository.getConnectionIdentityAudit !== "function") {
        throw browserSessionError("浏览器连接身份对账尚未启用", 503);
      }
      const row = await repository.getConnectionIdentityAudit();
      const total = Math.max(0, Number(row?.total) || 0);
      const assigned = Math.min(total, Math.max(0, Number(row?.assigned) || 0));
      const uniqueIds = Math.min(assigned, Math.max(0, Number(row?.unique_ids ?? row?.uniqueIds) || 0));
      const missing = total - assigned;
      const duplicates = assigned - uniqueIds;
      return {
        total,
        assigned,
        uniqueIds,
        missing,
        duplicates,
        isReady: missing === 0 && duplicates === 0,
      };
    },

    async previewConnectionIdentityMigrations(input = {}) {
      if (typeof repository.previewIdentityMigrations !== "function") {
        throw browserSessionError("数据连接迁移中心尚未启用", 503);
      }
      const sourceConnectionIds = normalizeMigrationSourceConnectionIds(
        input.sourceConnectionIds || input.connectionIds
      );
      const rows = await repository.previewIdentityMigrations({ sourceConnectionIds });
      const rowsById = new Map(rows.map((row) => [Number(row.connection_id ?? row.connectionId), row]));
      return {
        sourceConnectionIds,
        items: sourceConnectionIds.map((connectionId) => {
          const row = rowsById.get(connectionId);
          if (!row) return { connectionId, status: "not_found" };
          const lifecycleState = connectionLifecycleState(row);
          const leaseExpiresAt = new Date(row.lease_expires_at || row.leaseExpiresAt || "");
          const leaseActive = Number.isFinite(leaseExpiresAt.getTime()) && leaseExpiresAt > now();
          const pendingCaptureCount = Math.max(0, Number(row.pending_capture_count ?? row.pendingCaptureCount) || 0);
          const candidateAccounts = Array.isArray(row.candidate_accounts ?? row.candidateAccounts)
            ? (row.candidate_accounts ?? row.candidateAccounts)
            : [];
          return {
            connection: serializeConnection(row),
            previewRevision: String(row.preview_revision || row.previewRevision || ""),
            lifecycleState,
            candidateAccounts,
            pendingCaptureCount,
            leaseActive,
            status: lifecycleState === "superseded"
              ? "already_migrated"
              : lifecycleState === "migration_pending_rebind"
                ? "target_rebind_required"
                : pendingCaptureCount > 0
                  ? "pending_capture"
                  : leaseActive
                    ? "active_lease"
                    : "ready",
          };
        }),
      };
    },

    async applyConnectionIdentityMigration(input = {}) {
      if (typeof repository.applyIdentityMigration !== "function") {
        throw browserSessionError("数据连接迁移中心尚未启用", 503);
      }
      const sourceConnectionId = normalizeOptionalConnectionId(input.sourceConnectionId || input.connectionId);
      if (!sourceConnectionId) throw browserSessionError("请选择待迁移的数据连接");
      const result = await repository.applyIdentityMigration({
        sourceConnectionId,
        targetAccountId: normalizeMigrationTargetAccountId(input.targetAccountId),
        operationId: normalizeMigrationOperationId(input.operationId),
        previewRevision: normalizeMigrationPreviewRevision(input.previewRevision),
        now: now(),
      });
      if (result.status === "not_found" || result.status === "target_account_not_found") {
        throw browserSessionError(
          result.status === "not_found" ? "待迁移的数据连接不存在" : "所选全局账号不存在",
          404,
          result.status
        );
      }
      if (result.status === "stale_preview") {
        throw browserSessionError("迁移预览已过期，请重新预览后再执行", 409, "MIGRATION_PREVIEW_STALE");
      }
      if (result.status === "active_lease") {
        throw browserSessionError("该数据连接正在采集，不能迁移", 409, "MIGRATION_BLOCKED_ACTIVE_LEASE");
      }
      if (result.status === "pending_capture") {
        throw browserSessionError("该数据连接仍有待处理采集，不能迁移", 409, "MIGRATION_BLOCKED_PENDING_CAPTURE");
      }
      if (result.status === "target_conflict") {
        throw browserSessionError("目标账号连接当前不能接管，请先完成已有迁移", 409, "MIGRATION_TARGET_CONFLICT");
      }
      return {
        status: result.status,
        source: serializeConnection(result.source),
        target: serializeConnection(result.target),
        requiresRebind: result.status === "target_rebind_required",
      };
    },

    async rebindConnectionIdentity(input = {}) {
      if (input.confirmed !== true) {
        throw browserSessionError("请在当前电脑确认所选账号后再重新绑定", 400);
      }
      if (typeof repository.rebindIdentityConnection !== "function") {
        throw browserSessionError("数据连接重新绑定尚未启用", 503);
      }
      const requestedConnectionId = normalizeOptionalConnectionId(input.connectionId);
      const requestedConnection = await repository.getConnectionById(requestedConnectionId);
      if (!requestedConnection) throw browserSessionError("浏览器数据连接不存在", 404, "connection_not_found");
      const supersedingConnectionId = Number(
        requestedConnection.superseded_by_connection_id ?? requestedConnection.supersededByConnectionId
      );
      // 工作台合并账号后，旧连接会进入 migration_pending_rebind。插件本地仍会
      // 保存旧 ID；只在用户明确确认重新绑定时，才沿着这条受控引用找到规范连接。
      const connectionId = connectionLifecycleState(requestedConnection) === "active"
        ? requestedConnectionId
        : Number.isSafeInteger(supersedingConnectionId) && supersedingConnectionId > 0
          ? supersedingConnectionId
          : requestedConnectionId;
      const connection = connectionId === requestedConnectionId
        ? requestedConnection
        : await repository.getConnectionById(connectionId);
      if (!connection || connectionLifecycleState(connection) !== "active" || !Number(connection.account_id ?? connection.accountId)) {
        throw browserSessionError("该数据连接需要先在工作台完成账号迁移", 409, "CONNECTION_REBIND_REQUIRED");
      }
      const selectedAccountId = normalizeOptionalAccountId(input.accountId);
      const canonicalAccountId = Number(connection.account_id ?? connection.accountId);
      if (selectedAccountId && selectedAccountId !== canonicalAccountId) {
        throw browserSessionError("所选全局账号与待重新绑定的数据连接不一致", 409, "CONNECTION_IDENTITY_CONFLICT");
      }
      const selectedSourceType = String(input.sourceType || "").trim();
      if (selectedSourceType && selectedSourceType !== String(connection.source_type || connection.sourceType || "")) {
        throw browserSessionError("所选平台与待重新绑定的数据连接不一致", 409, "CONNECTION_IDENTITY_CONFLICT");
      }
      const containerId = String(input.containerId || "").trim();
      if (!containerId) throw browserSessionError("缺少当前浏览器容器");
      const installation = await requireInstallationForContainer(
        normalizeInstallationId(input.installationId),
        containerId
      );
      const device = await requireAuthorizedDevice(installation, input.deviceCredential, { required: true });
      const pageUrl = normalizeRuntimePageUrl(connection.source_type || connection.sourceType, input.pageUrl);
      const candidate = { ...connectionScopeFromRow(connection), containerId };
      await assertContainerHasNoCollectionSession(containerId, device.id);
      const result = await repository.rebindIdentityConnection({
        connectionId,
        containerId,
        deviceId: String(device.id),
        pageUrl,
        now: now(),
        validateBinding: ({ container, existingConnections }) =>
          connectionBindingDecision(container, existingConnections, candidate),
      });
      if (result.status === "container_missing") {
        throw browserSessionError("当前浏览器容器不存在", 404);
      }
      if (result.status === "not_found") {
        throw browserSessionError("浏览器数据连接不存在", 404, "connection_not_found");
      }
      if (result.status === "rebind_required") {
        throw browserSessionError("该数据连接需要先在工作台完成账号迁移", 409, "CONNECTION_REBIND_REQUIRED");
      }
      if (result.status === "policy_conflict") {
        throwConnectionBindingPolicyError({ ok: false, code: result.policyCode });
      }
      if (result.status === "active_lease") {
        throw browserSessionError("该数据连接正在采集，不能重新绑定", 409, "MIGRATION_BLOCKED_ACTIVE_LEASE");
      }
      return {
        status: result.status,
        connection: serializeConnection(result.connection),
        ...(connectionId !== requestedConnectionId ? { reboundFromConnectionId: requestedConnectionId } : {}),
        cleanedConnections: (result.superseded || []).map(serializeConnection),
      };
    },

    async deleteConnection(input = {}) {
      const requestedConnectionId = normalizeOptionalConnectionId(input.connectionId);
      if (!requestedConnectionId && typeof repository.deleteCanonicalConnection === "function") {
        throw browserSessionError(
          "旧版账号名称不能删除唯一连接，请重新绑定后通过连接 ID 操作",
          409,
          "CONNECTION_MIGRATION_REBIND_REQUIRED"
        );
      }
      const connection = await resolveConnectionIdentity(
        input,
        normalizeConnectionScope(input),
        { requireExisting: true }
      );
      if (typeof repository.deleteCanonicalConnection === "function") {
        const result = await repository.deleteCanonicalConnection({ connectionId: connection.connectionId });
        if (result.status === "blocked") {
          throw browserSessionError(
            "该唯一账号连接仍被别名或排班/数据单引用，不能直接删除",
            409,
            "CONNECTION_CANONICAL_DELETE_BLOCKED"
          );
        }
        if (!result.connection) throw browserSessionError("浏览器数据连接不存在", 404);
        return serializeConnection(result.connection);
      }
      const deleted = await repository.deleteConnection(connection);
      if (!deleted) throw browserSessionError("浏览器数据连接不存在", 404);
      return serializeConnection(deleted);
    },

    async listConnectionsForDevice(input = {}) {
      if (input.deviceId) {
        const { device } = await getAuthorizedTerminalDeviceContext(input);
        const rows = typeof repository.listConnectionBindingsByDevice === "function"
          ? await repository.listConnectionBindingsByDevice(device.id)
          : await repository.listConnectionsByDevice(device.id, { activeOnly: true });
        return rows.map(serializeConnection);
      }
      const installationId = normalizeInstallationId(input.installationId);
      const installation = await repository.getInstallation(installationId);
      if (!installation) {
        throw browserSessionError("当前浏览器插件尚未登记会话容器", 409);
      }
      const device = await requireAuthorizedDevice(installation, input.deviceCredential, { required: true });
      const rows = typeof repository.listConnectionBindingsByDevice === "function"
        ? await repository.listConnectionBindingsByDevice(String(device.id))
        : await repository.listConnectionsByDevice(String(device.id), { activeOnly: true });
      return rows.map(serializeConnection);
    },

    async reserveConnection(input = {}) {
      const connection = await resolveConnectionIdentity(
        input,
        normalizeConnectionScope(input)
      );
      const installationId = normalizeInstallationId(input.installationId);
      const installation = await repository.getInstallation(installationId);
      if (!installation) {
        throw browserSessionError("当前浏览器插件尚未登记会话容器", 409);
      }
      const device = await requireAuthorizedDevice(installation, input.deviceCredential, { required: true });
      const reservationToken = randomUUID();
      const result = await repository.reserveConnection({
        ...connection,
        deviceId: String(device.id),
        reservationToken,
      });
      if (result.status === "conflict") {
        throw browserSessionError(
          result.reason === "owned_by_another_device"
            ? "该数据连接已由另一台电脑预留，请在原电脑继续绑定或先删除旧连接"
            : "该数据连接已绑定浏览器会话，请先解绑后再创建独立会话",
          409,
          result.reason === "owned_by_another_device"
            ? "connection_reserved_by_another_device"
            : "connection_already_bound"
        );
      }
      if (result.status === "shared_reserved") {
        return {
          ...serializeConnection(result.connection),
          containerId: "",
          container: null,
          bindingStatus: "unbound",
          status: "reserved",
          reservationToken,
        };
      }
      return {
        ...serializeConnection(result.connection),
        status: "reserved",
        reservationToken,
      };
    },

    async cancelConnectionReservation(input = {}) {
      const connection = await resolveConnectionIdentity(
        input,
        normalizeConnectionScope(input)
      );
      const installationId = normalizeInstallationId(input.installationId);
      const installation = await repository.getInstallation(installationId);
      if (!installation) {
        throw browserSessionError("当前浏览器插件尚未登记会话容器", 409);
      }
      const device = await requireAuthorizedDevice(installation, input.deviceCredential, { required: true });
      const result = await repository.cancelConnectionReservation({
        ...connection,
        deviceId: String(device.id),
        reservationToken: String(input.reservationToken || "").trim(),
      });
      if (result.status === "bound") {
        // A shared binding reservation is intentionally ephemeral: cancellation
        // must not remove the first operator's already-bound connection.
        if (String(input.reservationToken || "").trim() && Number(input.accountId) > 0) {
          return { status: "cancelled", cancelled: true, connection: serializeConnection(result.connection) };
        }
        throw browserSessionError(
          "该数据连接已经正式绑定，请先解绑后再删除账号会话",
          409,
          "connection_already_bound"
        );
      }
      if (result.status === "owned_by_another_device") {
        throw browserSessionError(
          "该数据连接由另一台电脑预留，当前电脑不能取消",
          409,
          "connection_reserved_by_another_device"
        );
      }
      if (["stale_reservation", "reservation_token_required"].includes(result.status)) {
        throw browserSessionError(
          "本次数据连接预留已更新，请重新读取绑定状态后再操作",
          409,
          "connection_reservation_expired"
        );
      }
      return {
        status: result.status === "cancelled" ? "cancelled" : "already_absent",
        cancelled: result.status === "cancelled",
        connection: serializeConnection(result.connection),
      };
    },

    async claimConnection(input = {}) {
      const installationId = normalizeInstallationId(input.installationId);
      const sharedBinding = input.allowSharedBinding === true;
      const connection = await resolveConnectionIdentity(
        input,
        normalizeConnection(input),
        { allowUnboundContainer: true, allowSharedBinding: sharedBinding }
      );
      const installation = await requireInstallationForContainer(installationId, connection.containerId);
      const device = await requireAuthorizedDevice(installation, input.deviceCredential, { required: true });
      await assertContainerHasNoCollectionSession(connection.containerId, device?.id);
      const claimInput = {
        ...connection,
        deviceId: device?.id || "",
        reservationToken: String(input.reservationToken || "").trim(),
      };
      const claimWithPolicy = sharedBinding && connection.accountId &&
        usesSharedCaptureBinding(connection.sourceType) &&
        typeof repository.claimSharedAccountConnectionWithBindingPolicy === "function"
        ? repository.claimSharedAccountConnectionWithBindingPolicy
        : repository.claimConnectionWithBindingPolicy;
      const result = typeof claimWithPolicy === "function"
        ? await claimWithPolicy({
          ...claimInput,
          validateBinding: ({ container, existingConnections }) =>
            connectionBindingDecision(container, existingConnections, connection),
        })
        : await (async () => {
          await assertConnectionBindingAllowed(connection.containerId, connection);
          return repository.claimConnection(claimInput);
        })();
      if (result.status === "container_missing") {
        throw browserSessionError("浏览器容器不存在", 404);
      }
      if (result.status === "policy_conflict") {
        throwConnectionBindingPolicyError({ ok: false, code: result.policyCode });
      }
      if (result.status === "conflict") {
        throw browserSessionError("该数据连接已归属另一台电脑或浏览器会话", 409);
      }
      if (result.status === "rebind_required") {
        throw browserSessionError(
          "该数据连接已迁移，请在当前电脑完成重新绑定",
          409,
          "CONNECTION_REBIND_REQUIRED"
        );
      }
      if (result.status === "reservation_expired") {
        throw browserSessionError(
          "本次数据连接预留已失效，请重新开始绑定",
          409,
          "connection_reservation_expired"
        );
      }
      if (result.status === "reservation_required") {
        throw browserSessionError(
          "本次数据连接必须使用预留凭据，请取消后重新开始绑定",
          409,
          "connection_reservation_required"
        );
      }
      return {
        ...serializeConnection(result.connection),
        status: "claimed",
      };
    },

    async acquireConnectionLease(input = {}) {
      const installationId = normalizeInstallationId(input.installationId);
      const connection = await resolveConnectionIdentity(
        input,
        normalizeConnection(input),
        { requireExisting: true }
      );
      const installation = await requireInstallationForContainer(installationId, connection.containerId);
      const device = await requireAuthorizedDevice(installation, input.deviceCredential, { required: true });
      if (!device) {
        throw browserSessionError("当前插件尚未取得电脑授权凭据", 409);
      }
      const result = await acquireOwnedConnectionLease(connection, device);
      return serializeLease(result.lease, result.status);
    },

    async releaseConnectionLease(input = {}) {
      const connection = await resolveConnectionIdentity(
        input, normalizeConnection(input), { requireExisting: true }
      );
      const installation = await requireInstallationForContainer(
        normalizeInstallationId(input.installationId), connection.containerId
      );
      const device = await requireAuthorizedDevice(installation, input.deviceCredential, { required: true });
      await requireOwnedConnection(connection, device);
      const released = await repository.releaseCanonicalConnectionLease({
        connectionId: connection.connectionId,
        deviceId: device.id,
        containerId: connection.containerId,
      });
      return { status: released ? "released" : "not_owner" };
    },

    // 同行采集只复用“设备 + 容器归属”验证，不创建或续租页面级数据连接。
    async getAuthorizedContainerContext(input = {}) {
      const installationId = normalizeInstallationId(input.installationId);
      const containerId = String(input.containerId || "").trim();
      if (!containerId) {
        throw browserSessionError("缺少浏览器容器 ID");
      }
      const installation = await requireInstallationForContainer(installationId, containerId);
      const device = await requireAuthorizedDevice(installation, input.deviceCredential, {
        required: true,
      });
      const container = await repository.getContainer(containerId);
      if (!container) {
        throw browserSessionError("浏览器容器不存在", 404);
      }
      return {
        installation: serializeInstallation(installation),
        device: serializeDevice(device, { now }),
        container: serializeContainer(container),
        // 同行采集会话不能与任何页面级实时数据连接共用容器；这里故意不按设备过滤。
        connections: await getContainerConnections(containerId),
      };
    },

    // 终端投影不依赖插件安装实例。设备凭据只保存在本机终端/Native Host；
    // Web 与插件都不能借此修改容器归属或登录态。
    async getAuthorizedTerminalContainerContext(input = {}) {
      const { device } = await getAuthorizedTerminalDeviceContext(input);
      const containerId = String(input.containerId || "").trim();
      if (!containerId) throw browserSessionError("缺少浏览器容器 ID");
      const container = await repository.getContainer(containerId);
      if (!container) throw browserSessionError("浏览器容器尚未投影到服务端", 409);
      return {
        device,
        container: serializeContainer(container),
        connections: await getContainerConnections(containerId),
      };
    },

    // tombstone 与任务回传由本机终端负责；它们只校验电脑归属，不能反向
    // 依赖已经删除的 Chrome 容器或插件安装实例。
    getAuthorizedTerminalDeviceContext,

    async projectTerminalContainer(input = {}) {
      const deviceId = normalizeDeviceId(input.deviceId);
      const credential = String(input.deviceCredential || "").trim();
      if (!credential) {
        throw browserSessionError("当前电脑缺少授权凭据，请重新连接采集终端", 409);
      }
      const device = await repository.getDevice(deviceId);
      if (!device) throw browserSessionError("当前电脑尚未登记", 409);
      if (!browserSessionCredentialMatches(credential, device.credential_hash || device.credentialHash)) {
        throw browserSessionError("当前电脑授权凭据无效", 401);
      }
      if (String(device.status || "pending") !== "authorized") {
        throw browserSessionError("当前电脑尚未获得授权", 409);
      }
      if (typeof repository.upsertTerminalContainer !== "function") {
        throw browserSessionError("服务端尚不支持终端容器投影", 503);
      }
      const container = normalizeContainer(input.container);
      if (!TERMINAL_CONTAINER_ID_PATTERN.test(container.id)) {
        throw browserSessionError("终端浏览器容器 ID 必须是全局 UUID", 409, "invalid_terminal_container_id");
      }
      if (container.mode !== "isolated") {
        throw browserSessionError("抖店终端会话必须使用独立浏览器容器", 409, "terminal_container_requires_isolated");
      }
      const existing = await repository.getContainer(container.id);
      if (existing) {
        const connections = await getContainerConnections(container.id);
        if (connections.length || String(existing.mode || "") !== "isolated") {
          throw browserSessionError("已有数据连接的浏览器容器不能转为终端会话", 409, "terminal_container_reserved");
        }
      }
      const saved = await repository.upsertTerminalContainer(container);
      await repository.touchDevice(deviceId);
      return {
        device: serializeDevice(device, { now }),
        container: serializeContainer(saved),
      };
    },

    async updateConnectionPage(input = {}) {
      const installationId = normalizeInstallationId(input.installationId);
      const connection = await resolveConnectionIdentity(
        input,
        normalizeConnection(input),
        { requireExisting: true }
      );
      const pageUrl = normalizeRuntimePageUrl(connection.sourceType, input.pageUrl);
      const installation = await requireInstallationForContainer(installationId, connection.containerId);
      const device = await requireAuthorizedDevice(installation, input.deviceCredential, { required: true });
      await requireOwnedConnection(connection, device);
      const updatePage = connection.connectionId && usesSharedCaptureBinding(connection.sourceType) &&
        typeof repository.updateConnectionBindingPage === "function"
        ? repository.updateConnectionBindingPage
        : repository.updateConnectionPage;
      const saved = await updatePage({
        ...connection,
        pageUrl,
        deviceId: device?.id || "",
      });
      if (!saved) {
        throw browserSessionError("当前浏览器容器不属于此数据连接", 409);
      }
      return serializeConnection(saved);
    },

    async unbindConnection(input = {}) {
      if (input.deviceId) {
        const { device } = await getAuthorizedTerminalDeviceContext(input);
        const connectionId = normalizeOptionalConnectionId(input.connectionId);
        if (!connectionId) throw browserSessionError("请选择明确的数据连接 ID", 400);
        const current = await repository.getConnectionById(connectionId);
        if (!current) throw browserSessionError("数据连接不存在", 404);
        if (connectionLifecycleState(current) !== "active") {
          throw browserSessionError("连接已迁移，请刷新后选择当前连接", 409);
        }
        const containerId = String(input.expectedContainerId || "");
        const binding = usesSharedCaptureBinding(current.source_type) &&
          typeof repository.getConnectionBinding === "function" && containerId
          ? await repository.getConnectionBinding({ connectionId, containerId, deviceId: device.id })
          : current;
        if (!binding || String(binding.owner_device_id || "") !== String(device.id)) {
          throw browserSessionError("只能解绑当前已授权电脑所属的数据连接", 403);
        }
        if (!containerId || containerId !== String(binding.container_id || "")) {
          throw browserSessionError("连接归属已变化，请刷新后重新确认", 409);
        }
        const unbind = usesSharedCaptureBinding(current.source_type) &&
          typeof repository.unbindConnectionBinding === "function"
          ? repository.unbindConnectionBinding : repository.unbindOwnedConnection;
        const saved = await unbind({ connectionId, deviceId: device.id, containerId });
        if (!saved) throw browserSessionError("连接归属已变化，请刷新后重新确认", 409);
        return serializeConnection(saved);
      }
      if (!normalizeOptionalConnectionId(input.connectionId) && typeof repository.getConnectionAlias === "function") {
        throw browserSessionError(
          "旧版账号名称不能解绑唯一连接，请重新绑定后通过连接 ID 操作",
          409,
          "CONNECTION_MIGRATION_REBIND_REQUIRED"
        );
      }
      const installationId = normalizeInstallationId(input.installationId);
      const connection = await resolveConnectionIdentity(
        input,
        normalizeConnection(input),
        { requireExisting: true }
      );
      const installation = await requireInstallationForContainer(installationId, connection.containerId);
      const device = await requireAuthorizedDevice(installation, input.deviceCredential, { required: true });
      await requireOwnedConnection(connection, device);
      const unbind = connection.connectionId && usesSharedCaptureBinding(connection.sourceType) &&
        typeof repository.unbindConnectionBinding === "function"
        ? repository.unbindConnectionBinding : repository.unbindOwnedConnection;
      const saved = await unbind({
        connectionId: connection.connectionId,
        containerId: connection.containerId,
        deviceId: device.id,
      });
      if (!saved) {
        throw browserSessionError("\u5f53\u524d\u6d4f\u89c8\u5668\u4f1a\u8bdd\u4e0d\u5c5e\u4e8e\u6b64\u6570\u636e\u8fde\u63a5", 409);
      }
      return serializeConnection(saved);
    },

    async assertCompassSubmission({ captureContext, sheet } = {}) {
      return assertStructuredSubmission({ captureContext, sheet, sourceType: "compass" });
    },

    async assertQianchuanSubmission({ captureContext, sheet } = {}) {
      return assertStructuredSubmission({ captureContext, sheet, sourceType: "qianchuan" });
    },
  };
}

module.exports = {
  DEFAULT_CONNECTION_LEASE_TTL_MS,
  browserSessionError,
  createBrowserSessionContainerService,
  serializeConnection,
  serializeContainer,
  serializeDevice,
  serializeInstallation,
  serializeLease,
  serializeUploadAttempt,
};
