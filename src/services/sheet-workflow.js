function sheetError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}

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

function nullableNumberField(row, snake) {
  const value = readField(row, snake);
  return value === null || value === undefined ? null : Number(value);
}

function metricMap(row, field) {
  return readField(row, field) || {};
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
  return {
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
    predecessorSheetId: nullableNumberField(row, "predecessor_sheet_id"),
    continuationMode: String(readField(row, "continuation_mode") || "auto"),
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
    business_date: dateText(row.schedule_date || row.scheduleDate),
    room_name: String(row.room_name || row.roomName || ""),
    host_name: String(hostNames[0] || "").trim(),
    account_name: accountName,
    operator_name: String(row.operator_name || row.operatorName || ""),
    start_minute: Number(row.start_minute ?? row.startMinute),
    end_minute: Number(row.end_minute ?? row.endMinute),
  };
  if (liveDataSheetId !== undefined) {
    snapshot.live_data_sheet_id = liveDataSheetId || null;
  }
  if (includeScheduleNotes) {
    snapshot.schedule_notes = String(row.notes || "");
  }
  return snapshot;
}

function isScheduleContextOverridden(row) {
  return Boolean(row.context_overridden ?? row.contextOverridden);
}

function scheduleContextChanged(
  row,
  snapshot,
  { compareScheduleNotes = false } = {}
) {
  const baseChanged =
    dateText(row.business_date || row.businessDate) !==
      snapshot.business_date ||
    String(row.room_name || row.roomName || "") !== snapshot.room_name ||
    String(row.host_name || row.hostName || "") !== snapshot.host_name ||
    String(row.account_name || row.accountName || "") !==
      snapshot.account_name ||
    String(row.operator_name || row.operatorName || "") !==
      snapshot.operator_name ||
    Number(row.start_minute ?? row.startMinute) !== snapshot.start_minute ||
    Number(row.end_minute ?? row.endMinute) !== snapshot.end_minute;
  if (baseChanged) return true;
  if (!compareScheduleNotes) return false;
  return (
    String(row.schedule_notes || row.scheduleNotes || "") !==
    String(snapshot.schedule_notes || "")
  );
}

function predecessorMetricsForCalculation(
  predecessor,
  metricsField,
  prepareMetrics = ({ metrics }) => metrics
) {
  if (!predecessor || predecessor.status === "not_started") return null;
  const metrics = readField(predecessor, metricsField) || {};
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
  return hasScheduleEntryReference(row) && sheetScheduleEntryId(row) === null;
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

function hasCurrentSnapshot(row) {
  const value = readField(row, "current_snapshot_id");
  return value !== null && value !== undefined;
}

async function deleteUnsnapshottedOrphanSheets({
  repository,
  existingRows,
  scheduleIds,
}) {
  for (const row of existingRows) {
    const scheduleEntryId = sheetScheduleEntryId(row);
    if (
      !hasCurrentSnapshot(row) &&
      (scheduleEntryId === null || !scheduleIds.has(scheduleEntryId))
    ) {
      await repository.deleteSheet(row.id);
    }
  }
}

function findAutomaticPredecessor(current, candidates) {
  const currentStart = absoluteMinute(current, "start_minute");
  return (
    candidates
      .filter(
        (candidate) =>
          Number(candidate.id) !== Number(current.id) &&
          String(candidate.room_name || candidate.roomName) ===
            String(current.room_name || current.roomName) &&
          String(candidate.account_name || candidate.accountName) ===
            String(current.account_name || current.accountName) &&
          String(candidate.host_name || candidate.hostName) !==
            String(current.host_name || current.hostName) &&
          absoluteMinute(candidate, "end_minute") === currentStart
      )
      .sort(
        (left, right) =>
          absoluteMinute(right, "end_minute") -
          absoluteMinute(left, "end_minute")
      )[0] || null
  );
}

async function syncAutomaticContinuationLinks({
  repository,
  rows,
  candidates,
  onChanged = async () => {},
}) {
  for (const row of rows) {
    const mode = String(row.continuation_mode || row.continuationMode || "auto");
    if (mode !== "auto") continue;
    const previousPredecessorId =
      row.predecessor_sheet_id ?? row.predecessorSheetId ?? null;
    const predecessor = findAutomaticPredecessor(row, candidates);
    const updated = await repository.updateContinuation(
      row.id,
      predecessor?.id || null
    );
    const newPredecessorId =
      updated?.predecessor_sheet_id ??
      updated?.predecessorSheetId ??
      predecessor?.id ??
      null;
    if (
      Number(previousPredecessorId || 0) !== Number(newPredecessorId || 0)
    ) {
      await onChanged({
        row,
        updated,
        predecessor,
        previousPredecessorId,
        newPredecessorId,
      });
    }
  }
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
    throw sheetError("前序接播数据尚未确认，当前数据单暂不能保存");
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
  if (!updated) {
    throw sheetError("此数据单已被其他人更新，请先同步后再保存", 409);
  }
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
  if (!updated) {
    throw sheetError("此数据单已被其他人更新，请先同步后再保存", 409);
  }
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
  if (!updated) {
    throw sheetError("此数据单已被其他人更新，请先同步后再保存", 409);
  }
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
    context.start_minute >= 1440 ||
    context.end_minute <= context.start_minute ||
    context.end_minute > 2880
  ) {
    throw sheetError("数据单时段无效");
  }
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
  return {
    mode,
    predecessorSheetId:
      findAutomaticPredecessor(sheet, candidates)?.id || null,
  };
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
  const updated = await repository.setContinuation(
    sheet.id,
    mode,
    predecessorSheetId,
    input.expectedRevision
  );
  if (!updated) {
    throw sheetError("此数据单已被其他人更新，请先同步后再保存", 409);
  }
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
            metrics: readField(dependent, sourceMetricsField) || {},
          }),
          isContinuation
            ? predecessorMetricsForCalculation(
                predecessor,
                predecessorMetricsField,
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
  absoluteMinute,
  assertSheetCanAcceptUpdates,
  applySheetConfirmation,
  applySheetContextUpdate,
  applySheetActualInfoUpdate,
  applySheetContinuationSetting,
  applySheetRecognition,
  applySheetRecognitionUpdate,
  calculateSheetResult,
  confirmSheetWithMetrics,
  dateText,
  deleteUnsnapshottedOrphanSheets,
  durationMinutes,
  findAutomaticPredecessor,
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
  scheduleSnapshot,
  serializeSheetBase,
  sheetError,
  sortSheetsByStartAndRoom,
  statusAfterCalculation,
  syncAutomaticContinuationLinks,
};
