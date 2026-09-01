const { createHash, randomUUID } = require("node:crypto");
const { toShanghaiDate } = require("../db/time");
const { resolveControlShift } = require("../domain/control-shift-resolver");
const { addDays, normalizeDate, scheduleError } = require("./schedule-core");
const {
  formatDayScheduleCard,
  formatDayScheduleMessage,
  shareTargetKey,
} = require("./schedule-share");

const MAX_LIST_LIMIT = 100;
const DEFAULT_LIST_LIMIT = 50;
const DEFAULT_RANGE_DAYS = 30;
const MAX_RANGE_DAYS = 365;

function normalizeRequestId(value) {
  const requestId = String(value || "").trim();
  if (!requestId || requestId.length > 200) {
    throw scheduleError("requestId 缺失或无效", 400, "INVALID_REQUEST_ID");
  }
  return requestId;
}

function normalizeRoomId(value) {
  const roomId = Number(value);
  if (!Number.isInteger(roomId) || roomId < 1 || roomId > 5) {
    throw scheduleError("roomId 无效", 400, "INVALID_ROOM_ID");
  }
  return roomId;
}

function normalizeSendConfigId(value) {
  const sendConfigId = Number(value);
  if (!Number.isSafeInteger(sendConfigId) || sendConfigId < 1) {
    throw scheduleError("sendConfigId 无效", 400, "INVALID_SEND_CONFIG_ID");
  }
  return sendConfigId;
}

function normalizeExpectedRooms(value) {
  if (!Array.isArray(value) || !value.length) {
    throw scheduleError("expectedRooms 缺失或无效", 400, "INVALID_EXPECTED_CONFIG_ROOMS");
  }
  const rooms = value.map((room) => ({
    roomId: normalizeRoomId(room?.roomId),
    roomRevision: normalizeRevision(
      room?.roomRevision,
      "expectedRooms.roomRevision",
      "INVALID_EXPECTED_CONFIG_ROOMS"
    ),
    scopeGeneration: normalizeRevision(
      room?.scopeGeneration,
      "expectedRooms.scopeGeneration",
      "INVALID_EXPECTED_CONFIG_ROOMS"
    ),
  }));
  if (new Set(rooms.map((room) => room.roomId)).size !== rooms.length) {
    throw scheduleError("expectedRooms 存在重复直播间", 400, "INVALID_EXPECTED_CONFIG_ROOMS");
  }
  return rooms.sort((left, right) => left.roomId - right.roomId);
}

function normalizeRecordId(value) {
  const recordId = Number(value);
  if (!Number.isSafeInteger(recordId) || recordId < 1) {
    throw scheduleError("外发记录 ID 无效", 400, "INVALID_SHARE_RECORD_ID");
  }
  return recordId;
}

function normalizeRevision(value, fieldName, code) {
  const revision = Number(value);
  if (!Number.isSafeInteger(revision) || revision < 0) {
    throw scheduleError(`${fieldName}缺失或无效`, 400, code);
  }
  return revision;
}

function dateFrom(value) {
  return value instanceof Date && !Number.isNaN(value.getTime())
    ? toShanghaiDate(value)
    : String(value || "").slice(0, 10);
}

function entrySnapshot(row) {
  return {
    id: Number(row.id),
    scheduleDate: dateFrom(row.schedule_date),
    roomId: Number(row.room_id),
    roomName: String(row.room_name || ""),
    roomNameSnapshot: String(row.room_name_snapshot || ""),
    startMinute: Number(row.start_minute),
    endMinute: Number(row.end_minute),
    hostNames: Array.isArray(row.host_names) ? row.host_names : [],
    accountName: row.account_name || "",
    operatorName: row.operator_name || "",
    notes: row.notes || "",
  };
}

function redactedDelivery(delivery) {
  return {
    id: delivery.id,
    attemptNo: delivery.attemptNo,
    status: delivery.sendStatus,
    messageId: delivery.messageId || null,
    attemptCount: delivery.attemptCount,
    dispatchDeadlineAt: delivery.dispatchDeadlineAt,
    sentAt: delivery.sentAt,
    errorCode: delivery.errorCode,
    error: delivery.errorMessage,
    retryRequestId: delivery.retryRequestId,
    revokeStatus: delivery.revokeStatus,
    revokeRequestId: delivery.revokeRequestId,
    revokeAttemptCount: delivery.revokeAttemptCount,
    revokedAt: delivery.revokedAt,
    revokeErrorCode: delivery.revokeErrorCode,
    revokeError: delivery.revokeErrorMessage,
  };
}

function summarizeDeliveries(deliveries = []) {
  const statuses = deliveries.map((delivery) => delivery.sendStatus);
  if (statuses.some((status) => status === "unknown")) return "unknown";
  if (statuses.some((status) => ["pending", "sending"].includes(status))) {
    return "pending";
  }
  if (statuses.length && statuses.every((status) => status === "sent")) return "sent";
  if (statuses.some((status) => status === "sent")) return "partial";
  return "failed";
}

function statusFromDeliverySummary(summary = {}) {
  const total = Number(summary.total || 0);
  if (Number(summary.unknown || 0) > 0) return "unknown";
  if (Number(summary.pending || 0) > 0) return "pending";
  if (total > 0 && Number(summary.sent || 0) === total) return "sent";
  if (Number(summary.sent || 0) > 0) return "partial";
  return "failed";
}

function redactedRecord(record, deliveries, { includeSnapshot = false } = {}) {
  return {
    id: record.id,
    scheduleDate: record.scheduleDate,
    roomId: record.roomId,
    roomNameSnapshot: record.roomNameSnapshot,
    roomRevision: record.roomRevision,
    scopeGeneration: record.scopeGeneration,
    sendConfigId: record.sendConfigId || null,
    sendConfigNameSnapshot: record.sendConfigNameSnapshot || null,
    sendConfigRevision: record.sendConfigRevision || null,
    status: summarizeDeliveries(deliveries),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    ...(includeSnapshot ? { scheduleSnapshot: record.scheduleSnapshot } : {}),
    ...(includeSnapshot ? { deliveries: deliveries.map(redactedDelivery) } : {}),
  };
}

function encodeCursor(record) {
  return Buffer.from(
    JSON.stringify({ createdAt: record.createdAt, id: record.id }),
    "utf8"
  ).toString("base64url");
}

function decodeCursor(value) {
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.from(String(value), "base64url").toString("utf8"));
    if (!parsed?.createdAt || !Number.isSafeInteger(Number(parsed.id))) throw new Error();
    return { createdAt: parsed.createdAt, id: Number(parsed.id) };
  } catch {
    throw scheduleError("cursor 无效", 400, "INVALID_CURSOR");
  }
}

function daysBetween(start, end) {
  return Math.round(
    (new Date(`${end}T12:00:00Z`) - new Date(`${start}T12:00:00Z`)) /
      (24 * 60 * 60 * 1000)
  );
}

function createScheduleShareService({
  repository,
  messenger,
  now = () => new Date(),
  createUuid = randomUUID,
  dispatchWindowMs = 55 * 60 * 1000,
  requestDeliveryDrain = null,
} = {}) {
  if (!repository) throw new Error("schedule share service requires repository");

  function assertMessengerConfigured() {
    if (!messenger?.sendInteractiveMessage || messenger.isConfigured === false) {
      throw scheduleError("未配置飞书发送服务", 503, "LARK_NOT_CONFIGURED");
    }
  }

  function normalizeCreateInput(input = {}) {
    if (
      Object.prototype.hasOwnProperty.call(input, "target") ||
      Object.prototype.hasOwnProperty.call(input, "chatId") ||
      Object.prototype.hasOwnProperty.call(input, "chat_id")
    ) {
      throw scheduleError(
        "外发目标只能由直播间配置决定",
        400,
        "INVALID_SHARE_TARGET_OVERRIDE"
      );
    }
    const common = {
      requestId: normalizeRequestId(input.requestId),
      scheduleDate: normalizeDate(input.date || input.scheduleDate),
    };
    if (Object.prototype.hasOwnProperty.call(input, "sendConfigId")) {
      if (
        Object.prototype.hasOwnProperty.call(input, "roomId") ||
        Object.prototype.hasOwnProperty.call(input, "expectedGeneration") ||
        Object.prototype.hasOwnProperty.call(input, "expectedRoomRevision")
      ) {
        throw scheduleError("发送配置外发不能混用单直播间参数", 400, "INVALID_SHARE_SCOPE");
      }
      return {
        ...common,
        scope: "send_config",
        sendConfigId: normalizeSendConfigId(input.sendConfigId),
        expectedConfigRevision: normalizeRevision(
          input.expectedConfigRevision,
          "expectedConfigRevision",
          "INVALID_EXPECTED_CONFIG_REVISION"
        ),
        expectedRooms: normalizeExpectedRooms(input.expectedRooms),
      };
    }
    return {
      ...common,
      scope: "room_legacy",
      roomId: normalizeRoomId(input.roomId),
      expectedGeneration: normalizeRevision(
        input.expectedGeneration,
        "expectedGeneration",
        "INVALID_EXPECTED_GENERATION"
      ),
      expectedRoomRevision: normalizeRevision(
        input.expectedRoomRevision,
        "expectedRoomRevision",
        "INVALID_EXPECTED_ROOM_REVISION"
      ),
    };
  }

  async function buildSnapshot({
    room,
    generation,
    sendConfig = null,
    roomSnapshots = null,
    entries,
    targetSnapshot,
    controlShiftSnapshot,
    controlShiftOverride,
    date,
  }) {
    const scheduleEntries = entries.map(entrySnapshot);
    const controlShift = resolveControlShift({
      date,
      scheduleEntries,
      snapshot: controlShiftSnapshot,
      override: controlShiftOverride,
    });
    const roomName = String(room?.name || "");
    const payloadSnapshot = {
      text: formatDayScheduleMessage(date, scheduleEntries, { controlShift }),
      card: formatDayScheduleCard(date, scheduleEntries, { controlShift }),
    };
    const scheduleSnapshot = sendConfig
      ? {
          date,
          sendConfigId: Number(sendConfig.id),
          sendConfigName: String(sendConfig.name || ""),
          sendConfigRevision: Number(sendConfig.revision || 0),
          rooms: (roomSnapshots || []).map((item) => ({
            roomId: Number(item.roomId),
            roomName: String(item.roomName || ""),
            roomRevision: Number(item.roomRevision || 0),
            scopeGeneration: Number(item.scopeGeneration || 0),
          })),
          entries: scheduleEntries,
          controlShift,
        }
      : {
          date,
          roomId: Number(room.slot_index),
          roomName,
          generation,
          entries: scheduleEntries,
          controlShift,
        };
    const targetKey = createHash("sha256")
      .update(shareTargetKey(targetSnapshot))
      .digest("hex");
    return { scheduleSnapshot, payloadSnapshot, targetKey };
  }

  async function drainRecord(recordId) {
    if (typeof requestDeliveryDrain !== "function") return null;
    const deadlineAt = new Date(now().getTime() + 3_000);
    try {
      return await requestDeliveryDrain({ recordId, limit: 2, deadlineAt });
    } catch {
      return null;
    }
  }

  async function getDetail(recordId) {
    const result = await repository.getShareRecord(normalizeRecordId(recordId));
    if (!result) throw scheduleError("外发记录不存在", 404, "SHARE_RECORD_NOT_FOUND");
    return redactedRecord(result.record, result.deliveries, { includeSnapshot: true });
  }

  return {
    async create(input = {}) {
      assertMessengerConfigured();
      const command = normalizeCreateInput(input);
      const createdAt = now();
      const request = {
        ...command,
        idempotencyKey: createUuid(),
        dispatchDeadlineAt: new Date(createdAt.getTime() + dispatchWindowMs),
        buildSnapshot: (context) => buildSnapshot({ ...context, date: command.scheduleDate }),
      };
      const result = command.scope === "send_config"
        ? await repository.createSendConfigShareRecord(request)
        : await repository.createShareRecord(request);
      if (!result.duplicate) await drainRecord(result.record.id);
      return getDetail(result.record.id);
    },

    async readiness(input = {}) {
      if (typeof repository.getSendConfigReadiness !== "function") {
        throw scheduleError("当前存储层不支持发送配置外发", 503, "SEND_CONFIG_SHARE_UNAVAILABLE");
      }
      const sendConfigId = normalizeSendConfigId(input.sendConfigId);
      const scheduleDate = normalizeDate(input.date || input.scheduleDate);
      return repository.getSendConfigReadiness({
        sendConfigId,
        scheduleDate,
        now: now(),
      });
    },

    async get(recordId) {
      return getDetail(recordId);
    },

    async list(input = {}) {
      const roomId = normalizeRoomId(input.roomId);
      const defaultTo = toShanghaiDate(now());
      const from = input.from ? normalizeDate(input.from) : addDays(defaultTo, -(DEFAULT_RANGE_DAYS - 1));
      const to = input.to ? normalizeDate(input.to) : addDays(defaultTo, 1);
      if (to <= from || daysBetween(from, to) > MAX_RANGE_DAYS) {
        throw scheduleError("外发记录查询范围无效", 400, "INVALID_SHARE_RANGE");
      }
      const requestedLimit = input.limit === undefined ? DEFAULT_LIST_LIMIT : Number(input.limit);
      if (!Number.isSafeInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > MAX_LIST_LIMIT) {
        throw scheduleError("limit 必须在 1 到 100 之间", 400, "INVALID_SHARE_LIMIT");
      }
      const rows = await repository.listShareRecords({
        roomId,
        from,
        to,
        limit: requestedLimit + 1,
        cursor: decodeCursor(input.cursor),
      });
      const page = rows.slice(0, requestedLimit);
      return {
        records: page.map((record) => ({
          ...redactedRecord(record, [], { includeSnapshot: false }),
          status: statusFromDeliverySummary(record.deliverySummary),
          deliverySummary: record.deliverySummary,
        })),
        nextCursor: rows.length > requestedLimit ? encodeCursor(page.at(-1)) : null,
      };
    },

    async retry(recordId, input = {}) {
      assertMessengerConfigured();
      const result = await repository.retryFailedDeliveries({
        recordId: normalizeRecordId(recordId),
        requestId: normalizeRequestId(input.requestId),
        idempotencyKey: createUuid(),
        dispatchDeadlineAt: new Date(now().getTime() + dispatchWindowMs),
      });
      if (!result.duplicate) await drainRecord(result.recordId);
      return getDetail(result.recordId);
    },

    async revoke(recordId, input = {}) {
      if (!messenger?.revokeMessage || messenger.isConfigured === false) {
        throw scheduleError("未配置飞书撤回服务", 503, "LARK_NOT_CONFIGURED");
      }
      const result = await repository.requestRevoke({
        recordId: normalizeRecordId(recordId),
        requestId: normalizeRequestId(input.requestId),
        confirmedMessagePresent: input.confirmedMessagePresent === true,
      });
      if (!result.duplicate) await drainRecord(result.recordId);
      return getDetail(result.recordId);
    },
  };
}

module.exports = {
  createScheduleShareService,
  decodeCursor,
  encodeCursor,
  normalizeRecordId,
  redactedDelivery,
  redactedRecord,
  statusFromDeliverySummary,
  summarizeDeliveries,
};
