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
  if (value instanceof Date) return value.toISOString().slice(0, 10);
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

  const snapshot = {
    schedule_entry_id: Number(row.id),
    room_id: nullableInteger(row.room_id ?? row.roomId),
    business_date: dateText(row.schedule_date || row.scheduleDate),
    room_name: String(
      row.room_name_snapshot || row.roomNameSnapshot || row.room_name || row.roomName || ""
    ),
    host_name: String(hostNames[0] || "").trim(),
    account_name: accountName,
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

function predecessorMetricsForCalculation(
  predecessor,
  metricsField,
  metricsOverride = null,
  prepareMetrics = ({ metrics }) => metrics
) {
  if (!predecessor || predecessor.status === "not_started") return null;
  const metrics = hasMetricValues(metricsOverride)
    ? metricsOverride
    : metricMap(predecessor, metricsField);
  return prepareMetrics({ sheet: predecessor, metrics });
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

function findAutomaticPredecessors(current, candidates) {
  const currentStart = absoluteMinute(current, "start_minute");
  const currentRoomId = nullableInteger(readField(current, "room_id"));
  const currentAccount = String(readField(current, "account_name") || "").trim();
  if (!currentRoomId || !currentAccount) return [];
  return candidates
    .filter(
      (candidate) =>
        Number(candidate.id) !== Number(current.id) &&
        nullableInteger(readField(candidate, "room_id")) === currentRoomId &&
        String(readField(candidate, "account_name") || "").trim() ===
          currentAccount &&
        absoluteMinute(candidate, "end_minute") === currentStart
    )
    .sort((left, right) => Number(left.id) - Number(right.id));
}

function findAutomaticPredecessor(current, candidates) {
  const matches = findAutomaticPredecessors(current, candidates);
  return matches.length === 1 ? matches[0] : null;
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

async function calculateSheetResult({
  repository,
  sheet,
  sourceMetrics,
  predecessorMetricsField,
  predecessorMetricsOverride = null,
  calculateMetrics,
  buildOptions = () => ({}),
  prepareSourceMetrics = ({ metrics }) => metrics,
  preparePredecessorMetrics = ({ metrics }) => metrics,
}) {
  const predecessorId =
    sheet.predecessor_sheet_id || sheet.predecessorSheetId || null;
  const predecessor = predecessorId
    ? await repository.getSheet(predecessorId)
    : null;
  const isContinuation =
    Boolean(predecessorId) && predecessor?.status !== "not_started";
  const forceContinuation =
    (sheet.continuation_mode || sheet.continuationMode) === "manual_yes";
  const predecessorReady =
    !isContinuation || predecessor?.status === "completed";
  const effectiveSourceMetrics = prepareSourceMetrics({
    sheet,
    metrics: sourceMetrics,
  });
  return predecessorReady
    ? calculateMetrics(
        effectiveSourceMetrics,
        isContinuation
          ? predecessorMetricsForCalculation(
              predecessor,
              predecessorMetricsField,
              predecessorMetricsOverride,
              preparePredecessorMetrics
            )
          : null,
        buildOptions({ sheet, isContinuation, forceContinuation })
      )
    : {
        metrics: {},
        warnings: [],
        waitingPredecessor: true,
      };
}

function statusAfterCalculation(calculation, keepCompleted = false) {
  if (calculation.waitingPredecessor) return "waiting_predecessor";
  return keepCompleted ? "completed" : "needs_review";
}

async function recalculateSheetMetrics({
  repository,
  sheet,
  calculateMetrics,
  sourceMetricsField,
  predecessorMetricsField,
  saveMetricsField,
  buildOptions = () => ({}),
  prepareSourceMetrics = ({ metrics }) => metrics,
  preparePredecessorMetrics = ({ metrics }) => metrics,
  preserveCompletion = false,
  buildFinalMetricsForCompleted = ({ metrics }) => metrics,
}) {
  const sourceMetrics = metricMap(sheet, sourceMetricsField);
  if (!hasMetricValues(sourceMetrics)) return sheet;

  const calculation = await calculateSheetResult({
    repository,
    sheet,
    sourceMetrics,
    predecessorMetricsField,
    calculateMetrics,
    buildOptions,
    prepareSourceMetrics,
    preparePredecessorMetrics,
  });
  const keepCompleted = preserveCompletion && sheet.status === "completed";
  return repository.saveRecalculation(sheet.id, {
    [saveMetricsField]: calculation.metrics,
    calculation_warnings: calculation.warnings,
    final_metrics: keepCompleted
      ? buildFinalMetricsForCompleted({
          metrics: calculation.metrics,
          manualOverrides: metricMap(sheet, "manual_overrides"),
          sheet,
        })
      : {},
    upstream_changed: false,
    status: statusAfterCalculation(calculation, keepCompleted),
  });
}

async function applySheetRecognition({
  repository,
  sheet,
  sourceMetrics,
  calculateMetrics,
  predecessorMetricsField,
  buildOptions = () => ({}),
  prepareSourceMetrics = ({ metrics }) => metrics,
  preparePredecessorMetrics = ({ metrics }) => metrics,
  buildSaveInput,
}) {
  const calculation = await calculateSheetResult({
    repository,
    sheet,
    sourceMetrics,
    predecessorMetricsField,
    calculateMetrics,
    buildOptions,
    prepareSourceMetrics,
    preparePredecessorMetrics,
  });
  return repository.saveRecognition(sheet.id, {
    ...buildSaveInput(calculation),
    final_metrics: {},
    manual_overrides: {},
    calculation_warnings: calculation.warnings,
    upstream_changed: false,
    status: statusAfterCalculation(calculation),
  });
}

async function applySheetRecognitionUpdate({
  repository,
  sheet,
  sourceMetrics,
  calculateMetrics,
  predecessorMetricsField,
  buildOptions = () => ({}),
  prepareSourceMetrics = ({ metrics }) => metrics,
  preparePredecessorMetrics = ({ metrics }) => metrics,
  buildSaveInput,
  recalculateDependents,
}) {
  const updated = await applySheetRecognition({
    repository,
    sheet,
    sourceMetrics,
    calculateMetrics,
    predecessorMetricsField,
    buildOptions,
    prepareSourceMetrics,
    preparePredecessorMetrics,
    buildSaveInput,
  });
  await recalculateDependents(updated);
  return updated;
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

function metricsForConfirmation(
  sheet,
  metricsField,
  emptyMessage = "请先上传并完成截图识别"
) {
  if (sheet.status === "waiting_predecessor") {
    throw sheetError("前序接播数据尚未确认，当前数据单暂不能保存", {
      status: 409,
      code: "SHEET_PREDECESSOR_PENDING",
    });
  }
  const metrics = metricMap(sheet, metricsField);
  if (!hasMetricValues(metrics)) {
    throw sheetError(emptyMessage);
  }
  return metrics;
}

async function confirmSheetWithMetrics({
  repository,
  sheet,
  input = {},
  metricsField,
  emptyMessage,
  buildFinalMetrics = ({ metrics }) => metrics,
}) {
  const metrics = metricsForConfirmation(sheet, metricsField, emptyMessage);
  const manualOverrides = {
    ...(readField(sheet, "manual_overrides") || {}),
    ...(input.manualOverrides || {}),
  };
  const finalMetrics = await buildFinalMetrics({
    metrics,
    manualOverrides,
    sheet,
  });
  const updated = await repository.confirmSheet(sheet.id, {
    manual_overrides: manualOverrides,
    final_metrics: finalMetrics,
    notes: String(input.notes || readField(sheet, "notes") || ""),
    upstream_changed: false,
    ...(Number.isInteger(input.expectedRevision)
      ? { expected_revision: input.expectedRevision }
      : {}),
  });
  if (!updated) throw sheetRevisionConflict();
  return updated;
}

async function applySheetConfirmation({
  repository,
  sheet,
  input = {},
  metricsField,
  emptyMessage,
  buildFinalMetrics = ({ metrics }) => metrics,
  recalculateDependents,
}) {
  const updated = await confirmSheetWithMetrics({
    repository,
    sheet,
    input,
    metricsField,
    emptyMessage,
    buildFinalMetrics,
  });
  await recalculateDependents(updated);
  return updated;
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

async function applySheetActualInfoUpdate({
  repository,
  sheet,
  input = {},
  includeProductName = false,
  listContinuationCandidates = async () => [],
  recalculateSheet,
  recalculateDependents,
}) {
  if (!repository?.updateActualInfo) {
    throw sheetError("实际信息保存能力不可用", 503);
  }
  const context = normalizeSheetContextInput(sheet, input.context || {}, {
    includeProductName,
  });
  const { mode, predecessorSheetId } = await resolveContinuationSetting({
    sheet: { ...sheet, ...context },
    input: input.continuation || {},
    listContinuationCandidates,
  });
  const updated = await repository.updateActualInfo(sheet.id, {
    ...context,
    continuation_mode: mode,
    predecessor_sheet_id: predecessorSheetId,
    ...(Number.isInteger(input.expectedRevision)
      ? { expected_revision: input.expectedRevision }
      : {}),
  });
  if (!updated) throw sheetRevisionConflict();
  const recalculated = await recalculateSheet(updated);
  await recalculateDependents(recalculated);
  return recalculated;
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
    if (
      actualStreamerId !== null &&
      (!Number.isInteger(Number(actualStreamerId)) || Number(actualStreamerId) <= 0)
    ) {
      throw sheetError("实际主播必须使用主播档案的稳定 ID");
    }
    context.actual_streamer_id =
      actualStreamerId === null ? null : Number(actualStreamerId);
    context.actual_streamer_name_snapshot = String(
      input.actualStreamerName ?? context.host_name
    ).trim();
  }
  context.audit_reason = String(input.auditReason ?? "").trim();
  context.actor_id = input.actorId ? String(input.actorId).trim() : null;
  context.actor_name = input.actorName ? String(input.actorName).trim() : null;
  return context;
}

async function resolveContinuationSetting({
  sheet,
  input = {},
  listContinuationCandidates = async () => [],
}) {
  const mode = String(input.mode || "");
  if (!["auto", "manual_yes", "manual_no"].includes(mode)) {
    throw sheetError("接播设置无效");
  }
  if (mode === "manual_yes") {
    const predecessorSheetId = Number(input.predecessorSheetId);
    if (!Number.isInteger(predecessorSheetId) || predecessorSheetId <= 0) {
      throw sheetError("请选择前序数据单");
    }
    return { mode, predecessorSheetId };
  }
  if (mode === "manual_no") {
    return { mode, predecessorSheetId: null };
  }

  const candidates =
    (await listContinuationCandidates(
      dateText(readField(sheet, "business_date"))
    )) || [];
  const matches = findAutomaticPredecessors(sheet, candidates);
  if (matches.length > 1) {
    throw sheetError("存在多个可自动匹配的前序数据单，请手动指定", {
      status: 409,
      code: "SHEET_PREDECESSOR_AMBIGUOUS",
      details: { candidateSheetIds: matches.map((candidate) => Number(candidate.id)) },
    });
  }
  return {
    mode,
    predecessorSheetId: matches[0]?.id || null,
  };
}

async function assertManualContinuationEdge({ repository, sheet, predecessorSheetId }) {
  const predecessor = await repository.getSheet(predecessorSheetId);
  if (!predecessor) {
    throw sheetError("前序数据单不存在", {
      status: 409,
      code: "SHEET_PREDECESSOR_INVALID",
    });
  }
  const sheetRoomId = nullableInteger(readField(sheet, "room_id"));
  const predecessorRoomId = nullableInteger(readField(predecessor, "room_id"));
  const sheetAccount = String(readField(sheet, "account_name") || "").trim();
  const predecessorAccount = String(
    readField(predecessor, "account_name") || ""
  ).trim();
  if (
    !sheetRoomId ||
    !predecessorRoomId ||
    sheetRoomId !== predecessorRoomId ||
    !sheetAccount ||
    sheetAccount !== predecessorAccount ||
    absoluteMinute(predecessor, "start_minute") >=
      absoluteMinute(sheet, "start_minute")
  ) {
    throw sheetError("前序数据单必须是同直播间、同账号且更早开始的直播", {
      status: 409,
      code: "SHEET_PREDECESSOR_INVALID",
    });
  }
  const visited = new Set([Number(sheet.id)]);
  let current = predecessor;
  while (current) {
    const currentId = Number(current.id);
    if (visited.has(currentId)) {
      throw sheetError("接播关系不能形成循环", {
        status: 409,
        code: "SHEET_PREDECESSOR_CYCLE",
      });
    }
    visited.add(currentId);
    const nextId = nullableInteger(readField(current, "predecessor_sheet_id"));
    current = nextId ? await repository.getSheet(nextId) : null;
  }
  return predecessor;
}

async function applySheetContinuationSetting({
  repository,
  sheet,
  input = {},
  listContinuationCandidates = async () => [],
  recalculateSheet,
  recalculateDependents,
}) {
  const { mode, predecessorSheetId } = await resolveContinuationSetting({
    sheet,
    input,
    listContinuationCandidates,
  });
  if (mode === "manual_yes") {
    await assertManualContinuationEdge({
      repository,
      sheet,
      predecessorSheetId,
    });
  }
  const updated = await repository.setContinuation(
    sheet.id,
    mode,
    predecessorSheetId,
    input.expectedRevision
  );
  if (!updated) throw sheetRevisionConflict();
  const recalculated = await recalculateSheet(updated);
  await recalculateDependents(recalculated);
  return recalculated;
}
async function recalculateDependents({
  repository,
  predecessor,
  calculateMetrics,
  sourceMetricsField,
  predecessorMetricsField,
  saveMetricsField,
  buildOptions = () => ({}),
  prepareSourceMetrics = ({ metrics }) => metrics,
  preparePredecessorMetrics = ({ metrics }) => metrics,
  buildFinalMetricsForCompleted = ({ metrics }) => metrics,
  visited = new Set(),
}) {
  if (!repository.listDependents || visited.has(Number(predecessor.id))) {
    return;
  }
  visited.add(Number(predecessor.id));
  const dependents = await repository.listDependents(predecessor.id);
  for (const dependent of dependents) {
    const manualOverrides =
      dependent.manual_overrides || dependent.manualOverrides || {};
    const needsManualReview = Object.keys(manualOverrides).length > 0;
    const predecessorCompleted =
      predecessor.status === "completed" ||
      predecessor.status === "not_started";
    const isContinuation = predecessor.status !== "not_started";
    const forceContinuation =
      (dependent.continuation_mode || dependent.continuationMode) ===
      "manual_yes";
    const result = predecessorCompleted
      ? calculateMetrics(
          prepareSourceMetrics({
            sheet: dependent,
            metrics: metricMap(dependent, sourceMetricsField),
          }),
          isContinuation
            ? predecessorMetricsForCalculation(
                predecessor,
                predecessorMetricsField,
                null,
                preparePredecessorMetrics
              )
            : null,
          buildOptions({ sheet: dependent, isContinuation, forceContinuation })
        )
      : {
          metrics: {},
          warnings: [],
          waitingPredecessor: true,
        };
    const keepCompleted =
      !needsManualReview && dependent.status === "completed";
    let status = statusAfterCalculation(result, keepCompleted);
    if (!result.waitingPredecessor && needsManualReview) {
      status = "needs_review";
    }
    const updated = await repository.saveRecalculation(dependent.id, {
      [saveMetricsField]: result.metrics,
      calculation_warnings: result.warnings,
      final_metrics: keepCompleted
        ? buildFinalMetricsForCompleted({
            metrics: result.metrics,
            manualOverrides,
            sheet: dependent,
          })
        : {},
      upstream_changed: needsManualReview && !result.waitingPredecessor,
      status,
    });
    if (updated?.status === "completed") {
      await recalculateDependents({
        repository,
        predecessor: updated,
        calculateMetrics,
        sourceMetricsField,
        predecessorMetricsField,
        saveMetricsField,
        buildOptions,
        prepareSourceMetrics,
        preparePredecessorMetrics,
        buildFinalMetricsForCompleted,
        visited,
      });
    }
  }
}

module.exports = {
  SCHEDULE_CONTEXT_FIELDS,
  actualContextForInput,
  absoluteMinute,
  assertSheetCanAcceptUpdates,
  applySheetConfirmation,
  applySheetContextUpdate,
  applySheetActualInfoUpdate,
  assertManualContinuationEdge,
  applySheetContinuationSetting,
  applySheetRecognition,
  applySheetRecognitionUpdate,
  calculateSheetResult,
  confirmSheetWithMetrics,
  dateText,
  durationMinutes,
  findAutomaticPredecessor,
  findAutomaticPredecessors,
  hasMetricValues,
  isScheduleContextOverridden,
  isScheduleOrphanedSheet,
  metricMap,
  metricsForConfirmation,
  normalizeSheetContextInput,
  normalizeDate,
  readField,
  recalculateDependents,
  recalculateSheetMetrics,
  resetSheetMetrics,
  resolveContinuationSetting,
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
