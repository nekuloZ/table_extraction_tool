const { toShanghaiDate } = require("../db/time");
const {
  collectionError,
  normalizeAccessAccountInput,
  normalizeRunFailure,
  normalizeText,
  normalizeWatchTargetInput,
  positiveInteger,
} = require("../domain/competitor-collection");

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
    createdAt: row.created_at || row.createdAt || null,
    updatedAt: row.updated_at || row.updatedAt || null,
  };
}

function serializeWatchTarget(row) {
  if (!row) return null;
  return {
    id: rowNumber(row, "id"),
    douyinAccountId: rowText(row, "douyin_account_id", "douyinAccountId"),
    targetKind: rowText(row, "target_kind", "targetKind"),
    primaryCategory: rowText(row, "primary_category", "primaryCategory"),
    accessAccountId: rowNumber(row, "access_account_id", "accessAccountId"),
    accessAccountName: rowText(row, "access_account_name", "accessAccountName"),
    sourceType: rowText(row, "source_type", "sourceType"),
    deviceId: rowText(row, "device_id", "deviceId"),
    containerId: rowText(row, "container_id", "containerId"),
    browserConnection: {
      sourceType: rowText(row, "connection_source_type", "connectionSourceType"),
      roomName: rowText(row, "connection_room_name", "connectionRoomName"),
      accountName: rowText(row, "connection_account_name", "connectionAccountName"),
    },
    deletedAt: row.deleted_at || row.deletedAt || null,
    createdAt: row.created_at || row.createdAt || null,
    updatedAt: row.updated_at || row.updatedAt || null,
  };
}

function serializeCollectionRun(row) {
  if (!row) return null;
  return {
    id: rowNumber(row, "id"),
    watchTargetId: rowNumber(row, "watch_target_id", "watchTargetId"),
    triggerType: rowText(row, "trigger_type", "triggerType"),
    scheduledFor: row.scheduled_for || row.scheduledFor || null,
    businessDate: rowText(row, "business_date", "businessDate"),
    status: rowText(row, "status"),
    executorDeviceId: rowText(row, "executor_device_id", "executorDeviceId"),
    targetSnapshot: row.target_snapshot || row.targetSnapshot || {},
    sourceSnapshot: row.source_snapshot || row.sourceSnapshot || {},
    resultSnapshot: row.result_snapshot || row.resultSnapshot || {},
    errorCode: rowText(row, "error_code", "errorCode"),
    errorMessage: rowText(row, "error_message", "errorMessage"),
    claimedAt: row.claimed_at || row.claimedAt || null,
    claimExpiresAt: row.claim_expires_at || row.claimExpiresAt || null,
    capturedAt: row.captured_at || row.capturedAt || null,
    finishedAt: row.finished_at || row.finishedAt || null,
    createdAt: row.created_at || row.createdAt || null,
    updatedAt: row.updated_at || row.updatedAt || null,
  };
}

function categoriesOf(account) {
  return Array.isArray(account?.categories) ? account.categories : [];
}

function assertEnterpriseCategory(account, target) {
  if (target.targetKind !== "enterprise") return;
  const available = new Set(categoriesOf(account).map((item) => String(item).trim().toLowerCase()));
  if (!available.has(target.primaryCategory.toLowerCase())) {
    throw collectionError("该抖店访问账号未配置同行目标的主品类", 409);
  }
}

function targetInputFromRow(row, input = {}) {
  return {
    douyinAccountId: input.douyinAccountId ?? row.douyin_account_id,
    targetKind: input.targetKind ?? row.target_kind,
    primaryCategory: input.primaryCategory ?? row.primary_category,
    accessAccountId: input.accessAccountId ?? row.access_account_id,
    sourceType: input.sourceType ?? row.source_type,
    deviceId: input.deviceId ?? row.device_id,
    containerId: input.containerId ?? row.container_id,
    browserConnection: input.browserConnection || input.connection || {
      sourceType: row.connection_source_type,
      roomName: row.connection_room_name,
      accountName: row.connection_account_name,
    },
  };
}

function collectionContext(input = {}) {
  const connection = input.connection && typeof input.connection === "object"
    ? input.connection
    : input;
  return {
    installationId: normalizeText(input.installationId),
    deviceCredential: normalizeText(input.deviceCredential),
    sourceType: normalizeText(connection.sourceType).toLowerCase(),
    roomName: normalizeText(connection.roomName),
    accountName: normalizeText(connection.accountName),
    containerId: normalizeText(connection.containerId),
  };
}

function createCompetitorCollectionService({
  repository,
  browserSessionContainerService,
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

  async function assertCompatibleSource(target) {
    const source = await repository.getCollectionBrowserConnection({
      sourceType: target.browserConnection.sourceType,
      roomName: target.browserConnection.roomName,
      accountName: target.browserConnection.accountName,
    });
    if (!source) throw collectionError("同行查询浏览器连接不存在", 409);
    if (
      rowText(source, "container_id") !== target.containerId ||
      rowText(source, "owner_device_id") !== target.deviceId
    ) {
      throw collectionError("同行查询浏览器连接与固定设备或容器不匹配", 409);
    }
    if (rowText(source, "source_type") !== target.sourceType) {
      throw collectionError("同行查询浏览器连接来源不匹配", 409);
    }
    if (source.realtime_connection_exists) {
      throw collectionError("实时直播数据容器不能用于同行采集", 409, "realtime_container_reserved");
    }
    if (rowText(source, "device_status") !== "authorized") {
      throw collectionError("同行查询设备尚未授权", 409);
    }
    return source;
  }

  async function acquireContextLease(input) {
    const context = collectionContext(input);
    if (!context.installationId || !context.deviceCredential) {
      throw collectionError("同行采集终端缺少安装实例或设备凭据", 409);
    }
    const lease = await browserSessionContainerService.acquireConnectionLease({
      installationId: context.installationId,
      deviceCredential: context.deviceCredential,
      sourceType: context.sourceType,
      roomName: context.roomName,
      accountName: context.accountName,
      containerId: context.containerId,
    });
    return {
      context,
      deviceId: rowText(lease, "device_id", "deviceId"),
    };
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

    async listWatchTargets({ includeDeleted = false } = {}) {
      return (await repository.listCollectionWatchTargets({ includeDeleted })).map(
        serializeWatchTarget
      );
    },

    async createWatchTarget(input = {}) {
      const target = normalizeWatchTargetInput(input);
      const account = await requireAccessAccount(target.accessAccountId, { activeOnly: true });
      assertEnterpriseCategory(account, target);
      await assertCompatibleSource(target);
      return serializeWatchTarget(await repository.createCollectionWatchTarget(target));
    },

    async updateWatchTarget(id, input = {}) {
      const targetId = positiveInteger(id, "同行目标 ID");
      const current = await repository.getCollectionWatchTarget(targetId, { includeDeleted: true });
      if (!current) throw collectionError("同行目标不存在", 404);
      if (current.deleted_at) throw collectionError("已删除同行目标不能修改", 409);
      const target = normalizeWatchTargetInput(targetInputFromRow(current, input));
      const account = await requireAccessAccount(target.accessAccountId, { activeOnly: true });
      assertEnterpriseCategory(account, target);
      await assertCompatibleSource(target);
      return serializeWatchTarget(await repository.updateCollectionWatchTarget(targetId, target));
    },

    async deleteWatchTarget(id) {
      const targetId = positiveInteger(id, "同行目标 ID");
      const deleted = await repository.softDeleteCollectionWatchTarget(targetId);
      if (!deleted) throw collectionError("同行目标不存在", 404);
      return { id: targetId, deleted: true };
    },

    async listRuns({ limit } = {}) {
      return (await repository.listCollectionRuns({ limit })).map(serializeCollectionRun);
    },

    async dispatchScheduledRuns({ scheduledFor = now() } = {}) {
      const date = new Date(scheduledFor);
      if (!Number.isFinite(date.getTime())) throw collectionError("定时采集时间不正确");
      const rows = await repository.createScheduledCollectionRuns({
        scheduledFor: date,
        businessDate: toShanghaiDate(date),
        now: now(),
      });
      return rows.map(serializeCollectionRun);
    },

    async createManualRun(targetId) {
      const normalizedTargetId = positiveInteger(targetId, "同行目标 ID");
      const target = await repository.getCollectionWatchTarget(normalizedTargetId);
      if (!target || target.deleted_at) throw collectionError("同行目标不存在", 404);
      await requireAccessAccount(target.access_account_id, { activeOnly: true });
      const availability = await repository.getCollectionTargetAvailability(normalizedTargetId, {
        now: now(),
      });
      if (!availability?.ready) {
        throw collectionError("当前固定来源未在线或没有有效采集租约，不能补抓", 409);
      }
      return serializeCollectionRun(
        await repository.createManualCollectionRun({
          watchTargetId: normalizedTargetId,
          scheduledFor: now(),
          businessDate: toShanghaiDate(now()),
        })
      );
    },

    async claimNextRun(input = {}) {
      const { context, deviceId } = await acquireContextLease(input);
      const row = await repository.claimNextCollectionRun({
        deviceId,
        sourceType: context.sourceType,
        roomName: context.roomName,
        accountName: context.accountName,
        claimTtlSeconds,
        now: now(),
      });
      return serializeCollectionRun(row);
    },

    async completeRun(id, input = {}) {
      const runId = positiveInteger(id, "采集任务 ID");
      const { context, deviceId } = await acquireContextLease(input);
      const row = await repository.completeCollectionRun({
        runId,
        deviceId,
        sourceType: context.sourceType,
        roomName: context.roomName,
        accountName: context.accountName,
        resultSnapshot: input.resultSnapshot || {},
        capturedAt: input.capturedAt || now(),
      });
      if (!row) throw collectionError("采集任务不存在、已过期或不属于当前终端", 409);
      return serializeCollectionRun(row);
    },

    async failRun(id, input = {}) {
      const runId = positiveInteger(id, "采集任务 ID");
      const failure = normalizeRunFailure(input);
      const { context, deviceId } = await acquireContextLease(input);
      const row = await repository.failCollectionRun({
        runId,
        deviceId,
        sourceType: context.sourceType,
        roomName: context.roomName,
        accountName: context.accountName,
        ...failure,
      });
      if (!row) throw collectionError("采集任务不存在、已过期或不属于当前终端", 409);
      if (failure.status === "login_required") {
        await repository.pauseCollectionSourceQueue({
          accessAccountId: row.access_account_id,
          deviceId: row.device_id,
          containerId: row.container_id,
          errorCode: failure.errorCode || "login_required",
          errorMessage: failure.errorMessage || "平台登录已失效",
        });
      }
      return serializeCollectionRun(row);
    },
  };
}

module.exports = {
  createCompetitorCollectionService,
  serializeAccessAccount,
  serializeCollectionRun,
  serializeWatchTarget,
};
