const { createHash } = require("node:crypto");
const { sheetError, sheetRevisionConflict } = require("./sheet-errors");

function normalizeDate(value) {
  const date = String(value || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw sheetError("数据单日期格式应为 YYYY-MM-DD");
  }
  return date;
}

function dateText(value) {
  if (value instanceof Date) {
    return [
      value.getFullYear(),
      String(value.getMonth() + 1).padStart(2, "0"),
      String(value.getDate()).padStart(2, "0"),
    ].join("-");
  }
  return String(value || "").slice(0, 10);
}

function camelField(field) {
  return field.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
}

function readField(row, snake) {
  return row?.[snake] ?? row?.[camelField(snake)];
}

const SCHEDULE_CONTEXT_FIELDS = [
  "room_id",
  "room_name",
  "host_name",
  "account_name",
  "account_id",
  "operator_name",
  "start_minute",
  "end_minute",
];

function jsonObject(value) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value
    : {};
}

function nullableInteger(value) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : null;
}

function fieldContext(row, fields = SCHEDULE_CONTEXT_FIELDS) {
  return Object.fromEntries(
    fields
      .map((field) => [field, readField(row, field)])
      .filter(([, value]) => value !== undefined)
  );
}

function scheduleContextFromSnapshot(snapshot = {}) {
  const context = fieldContext(snapshot);
  context.room_id = nullableInteger(context.room_id);
  context.room_name = String(context.room_name || "").trim();
  context.host_name = String(context.host_name || "").trim();
  context.account_name = String(context.account_name || "").trim();
  context.account_id = nullableInteger(context.account_id);
  context.operator_name = String(context.operator_name || "").trim();
  context.start_minute = Number(context.start_minute);
  context.end_minute = Number(context.end_minute);
  if (Object.prototype.hasOwnProperty.call(snapshot, "schedule_notes")) {
    context.schedule_notes = String(snapshot.schedule_notes || "");
  }
  return context;
}

function scheduleContextForSheet(sheet = {}) {
  const stored = jsonObject(readField(sheet, "schedule_context"));
  return scheduleContextFromSnapshot({
    ...fieldContext(sheet),
    ...stored,
  });
}

function contextValuesEqual(left, right) {
  if (left === null || left === undefined || right === null || right === undefined) {
    return left === right;
  }
  if (typeof left === "number" || typeof right === "number") {
    return Number(left) === Number(right);
  }
  return String(left) === String(right);
}

function hasInput(input, key) {
  return Object.prototype.hasOwnProperty.call(input || {}, key);
}

function actualContextForInput(
  sheet,
  context,
  input = {},
  { includeProductName = false } = {}
) {
  const storedActual = jsonObject(readField(sheet, "actual_context"));
  const legacyActual =
    !Object.keys(storedActual).length &&
    Boolean(readField(sheet, "context_overridden"))
      ? fieldContext(sheet)
      : {};
  const actual = { ...legacyActual, ...storedActual };
  const planned = scheduleContextForSheet(sheet);

  for (const field of SCHEDULE_CONTEXT_FIELDS) {
    if (
      context[field] === undefined &&
      (planned[field] === null || planned[field] === undefined)
    ) {
      delete actual[field];
      continue;
    }
    if (contextValuesEqual(context[field], planned[field])) {
      delete actual[field];
    } else {
      actual[field] = context[field];
    }
  }

  if (includeProductName) {
    if (hasInput(input, "productName") || actual.product_name) {
      actual.product_name = context.product_name || null;
    }
  }
  if (hasInput(input, "notes") || actual.notes) {
    actual.notes = context.notes || "";
  }

  return actual;
}

function scheduleContextFingerprint(snapshot = {}) {
  const context = scheduleContextFromSnapshot(snapshot);
  return createHash("sha256")
    .update(JSON.stringify(context))
    .digest("hex");
}

function nullableNumberField(row, snake) {
  const value = readField(row, snake);
  return value === null || value === undefined ? null : Number(value);
}

function metricMap(row, field) {
  const fields = Array.isArray(field) ? field : [field];
  for (const candidateField of fields) {
    const metrics = readField(row, candidateField) || {};
    if (hasMetricValues(metrics)) return metrics;
  }
  return {};
}

function hasMetricValues(metrics) {
  return Boolean(metrics && Object.keys(metrics).length);
}

function durationMinutes(row) {
  return Number(readField(row, "end_minute")) -
    Number(readField(row, "start_minute"));
}

function serializeSheetBase(row) {
  const calculationWarnings = readField(row, "calculation_warnings");
  const roomId = nullableInteger(readField(row, "room_id"));
  const roomNameSnapshot = String(readField(row, "room_name_snapshot") || "");
  const sourceScheduleRevision = nullableNumberField(
    row,
    "source_schedule_revision"
  );
  const sourceScheduleFingerprint =
    readField(row, "source_schedule_fingerprint") || null;
  const scheduleContext = jsonObject(readField(row, "schedule_context"));
  const actualContext = jsonObject(readField(row, "actual_context"));
  const serialized = {
    id: Number(row.id),
    revision: Number(readField(row, "revision") || 1),
    scheduleEntryId: nullableNumberField(row, "schedule_entry_id"),
    segmentNo: Number(readField(row, "segment_no") || 1),
    isScheduleOrphaned: isScheduleOrphanedSheet(row),
    businessDate: dateText(readField(row, "business_date")),
    roomName: String(readField(row, "room_name") || ""),
    hostName: String(readField(row, "host_name") || ""),
    accountName: String(readField(row, "account_name") || ""),
    accountId: nullableNumberField(row, "account_id"),
    operatorName: String(readField(row, "operator_name") || ""),
    startMinute: Number(readField(row, "start_minute")),
    endMinute: Number(readField(row, "end_minute")),
    status: String(readField(row, "status") || "pending"),
    occurrenceState: String(readField(row, "occurrence_state") || "waiting"),
    hasActualInput: Boolean(readField(row, "has_actual_input")),
    actualInputAt: readField(row, "actual_input_at") || null,
    currentSnapshotId: nullableNumberField(row, "current_snapshot_id"),
    rawMetrics: readField(row, "raw_metrics") || {},
    normalizedMetrics: readField(row, "normalized_metrics") || {},
    finalMetrics: readField(row, "final_metrics") || {},
    manualOverrides: readField(row, "manual_overrides") || {},
    snapshotVersions: readField(row, "snapshot_versions") || {},
    calculationWarnings: Array.isArray(calculationWarnings)
      ? calculationWarnings
      : [],
    upstreamChanged: Boolean(readField(row, "upstream_changed")),
    contextOverridden: Boolean(readField(row, "context_overridden")),
    actualIntervalConfirmedAt:
      readField(row, "actual_interval_confirmed_at") || null,
    notes: readField(row, "notes") || "",
  };
  if (roomId !== null) serialized.roomId = roomId;
  if (roomNameSnapshot) serialized.roomNameSnapshot = roomNameSnapshot;
  if (sourceScheduleRevision !== null) {
    serialized.sourceScheduleRevision = sourceScheduleRevision;
  }
  if (sourceScheduleFingerprint) {
    serialized.sourceScheduleFingerprint = sourceScheduleFingerprint;
  }
  if (Object.keys(scheduleContext).length) serialized.scheduleContext = scheduleContext;
  if (Object.keys(actualContext).length) serialized.actualContext = actualContext;
  const actualStreamerId = nullableNumberField(row, "actual_streamer_id");
  if (actualStreamerId !== null) serialized.actualStreamerId = actualStreamerId;
  const actualStreamerName = String(
    readField(row, "actual_streamer_name_snapshot") || ""
  ).trim();
  if (actualStreamerName) {
    serialized.actualStreamerNameSnapshot = actualStreamerName;
  }
  return serialized;
}

function absoluteMinute(row, field) {
  const date = dateText(readField(row, "business_date"));
  const value = Number(readField(row, field));
  return Math.floor(Date.parse(`${date}T00:00:00Z`) / 60_000) + value;
}

function scheduleSnapshot(
  row,
  { liveDataSheetId = undefined, includeScheduleNotes = false } = {}
) {
  const hostNames = Array.isArray(row.host_names || row.hostNames)
    ? row.host_names || row.hostNames
    : [];
  if (hostNames.length !== 1) {
    throw sheetError("一条排班只能对应一位主播");
  }
  const accountName = String(row.account_name || row.accountName || "").trim();
  if (!accountName) throw sheetError("排班缺少直播账号");
  const streamerId = nullableInteger(row.streamer_id ?? row.streamerId);

  const snapshot = {
    schedule_entry_id: Number(row.id),
    room_id: nullableInteger(row.room_id ?? row.roomId),
    business_date: dateText(row.schedule_date || row.scheduleDate),
    room_name: String(
      row.room_name_snapshot || row.roomNameSnapshot || row.room_name || row.roomName || ""
    ),
    host_name: String(hostNames[0] || "").trim(),
    // 排班身份只用于创建或刷新尚未发生的主数据单；之后由实际数据单自己持有。
    streamer_id: streamerId,
    account_name: accountName,
    account_id: nullableInteger(row.account_id ?? row.accountId),
    start_minute: Number(row.start_minute ?? row.startMinute),
    end_minute: Number(row.end_minute ?? row.endMinute),
    schedule_revision: Number(row.revision ?? row.scheduleRevision ?? 0) || 0,
  };
  snapshot.room_name_snapshot = snapshot.room_name;
  if (liveDataSheetId !== undefined) {
    snapshot.live_data_sheet_id = liveDataSheetId || null;
  }
  if (includeScheduleNotes) {
    snapshot.schedule_notes = String(row.notes || "");
  }
  snapshot.schedule_context = scheduleContextFromSnapshot(snapshot);
  snapshot.schedule_fingerprint = scheduleContextFingerprint(snapshot);
  return snapshot;
}

function isScheduleContextOverridden(row) {
  const actualContext = jsonObject(readField(row, "actual_context"));
  return (
    Object.keys(actualContext).length > 0 ||
    Boolean(row.context_overridden ?? row.contextOverridden)
  );
}

function scheduleContextChanged(
  row,
  snapshot,
  { compareScheduleNotes = false } = {}
) {
  const storedScheduleContext = jsonObject(readField(row, "schedule_context"));
  // 历史行只有整单覆盖标记，缺少可比较的计划快照时继续保持旧行为；
  // Wave 2.b 迁移会把这类行补全为 schedule_context + actual_context。
  if (
    !Object.keys(storedScheduleContext).length &&
    isScheduleContextOverridden(row)
  ) {
    return false;
  }
  const current = Object.keys(storedScheduleContext).length
    ? storedScheduleContext
    : row;
  const baseChanged =
    dateText(current.business_date || current.businessDate || row.business_date || row.businessDate) !==
      snapshot.business_date ||
    nullableInteger(readField(current, "room_id")) !== snapshot.room_id ||
    String(current.room_name || current.roomName || "") !== snapshot.room_name ||
    String(current.host_name || current.hostName || "") !== snapshot.host_name ||
    String(current.account_name || current.accountName || "") !==
      snapshot.account_name ||
    nullableInteger(readField(current, "account_id")) !==
      nullableInteger(snapshot.account_id) ||
    Number(current.start_minute ?? current.startMinute) !== snapshot.start_minute ||
    Number(current.end_minute ?? current.endMinute) !== snapshot.end_minute ||
    (readField(row, "source_schedule_revision") !== null &&
      readField(row, "source_schedule_revision") !== undefined &&
      Number(readField(row, "source_schedule_revision")) !==
        Number(snapshot.schedule_revision)) ||
    (Boolean(readField(row, "source_schedule_fingerprint")) &&
      String(readField(row, "source_schedule_fingerprint")) !==
        String(snapshot.schedule_fingerprint));
  if (baseChanged) return true;
  if (!compareScheduleNotes) return false;
  return (
    String(
      current.schedule_notes || current.scheduleNotes || row.schedule_notes || row.scheduleNotes || ""
    ) !==
    String(snapshot.schedule_notes || "")
  );
}

function sheetScheduleEntryId(row) {
  const value = readField(row, "schedule_entry_id");
  return value === null || value === undefined ? null : Number(value);
}

function hasScheduleEntryReference(row) {
  return (
    Object.prototype.hasOwnProperty.call(row || {}, "schedule_entry_id") ||
    Object.prototype.hasOwnProperty.call(row || {}, "scheduleEntryId")
  );
}

function isScheduleOrphanedSheet(row) {
  return (
    hasScheduleEntryReference(row) &&
    sheetScheduleEntryId(row) === null &&
    !Boolean(readField(row, "has_actual_input"))
  );
}

function assertSheetCanAcceptUpdates(row) {
  if (isScheduleOrphanedSheet(row)) {
    throw sheetError(
      "对应排班已删除，数据单仅保留历史记录，不能继续写入。请重新排班后使用新数据单。",
      409
    );
  }
  return row;
}

function sortSheetsByStartAndRoom(rows) {
  return rows.sort(
    (left, right) =>
      absoluteMinute(left, "start_minute") -
        absoluteMinute(right, "start_minute") ||
      String(left.room_name || left.roomName || "").localeCompare(
        String(right.room_name || right.roomName || ""),
        "zh-CN"
      )
  );
}

function statusAfterCalculation(calculation, keepCompleted = false) {
  if (calculation?.waitingPredecessor) return "waiting_predecessor";
  if (calculation?.needsReview) return "needs_review";
  return keepCompleted ? "completed" : "needs_review";
}

async function runSheetProcessing({ repository, sheet, action }) {
  await repository.markProcessing(sheet.id);
  try {
    return await action();
  } catch (error) {
    await repository.markFailed(sheet.id, error.message);
    throw error;
  }
}

async function applySheetContextUpdate({
  repository,
  sheet,
  input = {},
  includeProductName = false,
  recalculateDependents,
}) {
  const context = normalizeSheetContextInput(sheet, input, {
    includeProductName,
  });
  if (Number.isInteger(input.expectedRevision)) {
    context.expected_revision = input.expectedRevision;
  }
  const updated = await repository.updateContext(sheet.id, context);
  if (!updated) throw sheetRevisionConflict();
  await recalculateDependents(updated);
  return updated;
}

async function resetSheetMetrics({
  repository,
  sheet,
  recalculateDependents,
}) {
  if (!repository?.resetSheet) {
    throw sheetError("数据单重置能力不可用", 503);
  }
  const updated = await repository.resetSheet(sheet.id);
  await recalculateDependents(updated);
  return updated;
}

function normalizeSheetContextInput(
  sheet,
  input = {},
  { includeProductName = false } = {}
) {
  const context = {
    room_name: String(input.roomName || readField(sheet, "room_name") || "").trim(),
    host_name: String(input.hostName || readField(sheet, "host_name") || "").trim(),
    account_name: String(
      input.accountName || readField(sheet, "account_name") || ""
    ).trim(),
    account_id: nullableInteger(
      input.accountId ?? input.account_id ?? readField(sheet, "account_id")
    ),
    operator_name: String(
      input.operatorName ?? readField(sheet, "operator_name") ?? ""
    ).trim(),
    start_minute: Number(input.startMinute ?? readField(sheet, "start_minute")),
    end_minute: Number(input.endMinute ?? readField(sheet, "end_minute")),
    notes: String(input.notes ?? readField(sheet, "notes") ?? ""),
  };
  if (includeProductName) {
    context.product_name = String(
      input.productName ?? readField(sheet, "product_name") ?? ""
    ).trim();
  }
  if (!context.room_name || !context.host_name || !context.account_name) {
    throw sheetError("直播间、主播和账号不能为空");
  }
  if (
    !Number.isInteger(context.start_minute) ||
    !Number.isInteger(context.end_minute) ||
    context.start_minute < 0 ||
    context.start_minute >= 2880 ||
    context.end_minute <= context.start_minute ||
    context.end_minute > 2880
  ) {
    throw sheetError("数据单时段无效");
  }
  context.actual_context = actualContextForInput(sheet, context, input, {
    includeProductName,
  });
  if (hasInput(input, "actualStreamerId")) {
    const actualStreamerId = input.actualStreamerId;
    if (actualStreamerId === null) {
      if (input.markActualStreamerUnresolved !== true) {
        throw sheetError("清空实际主播前请明确标记为身份未确认");
      }
      context.actual_streamer_id = null;
      context.actual_streamer_name_snapshot = null;
    } else if (
      !Number.isInteger(Number(actualStreamerId)) ||
      Number(actualStreamerId) <= 0
    ) {
      throw sheetError("实际主播必须使用主播档案的稳定 ID");
    } else {
      // 名称快照只能由同一事务中的服务端档案查询填充，不能信任客户端名称。
      context.actual_streamer_id = Number(actualStreamerId);
    }
  }
  context.audit_reason = String(input.auditReason ?? "").trim();
  context.actor_id = input.actorId ? String(input.actorId).trim() : null;
  context.actor_name = input.actorName ? String(input.actorName).trim() : null;
  return context;
}

module.exports = {
  SCHEDULE_CONTEXT_FIELDS,
  actualContextForInput,
  absoluteMinute,
  assertSheetCanAcceptUpdates,
  applySheetContextUpdate,
  dateText,
  durationMinutes,
  hasMetricValues,
  isScheduleContextOverridden,
  isScheduleOrphanedSheet,
  metricMap,
  normalizeSheetContextInput,
  normalizeDate,
  readField,
  resetSheetMetrics,
  runSheetProcessing,
  scheduleContextChanged,
  scheduleContextFingerprint,
  scheduleContextForSheet,
  scheduleContextFromSnapshot,
  scheduleSnapshot,
  serializeSheetBase,
  sheetError,
  sortSheetsByStartAndRoom,
  statusAfterCalculation,
};
