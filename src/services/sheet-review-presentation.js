const {
  CUMULATIVE_METRIC_KEYS: LIVE_CUMULATIVE_METRIC_KEYS,
} = require("../domain/live-data-sheet-metrics");
const {
  CUMULATIVE_METRIC_KEYS: QIANCHUAN_CUMULATIVE_METRIC_KEYS,
} = require("../domain/qianchuan-sheet-metrics");

const CUMULATIVE_METRIC_KEYS_BY_SHEET_TYPE = {
  live: LIVE_CUMULATIVE_METRIC_KEYS,
  qianchuan: QIANCHUAN_CUMULATIVE_METRIC_KEYS,
};

function object(value) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value
    : {};
}

function value(row, snake) {
  const camel = snake.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
  return row?.[snake] ?? row?.[camel];
}

function inputStatus(input = {}) {
  if (value(input, "adopted_metric_version_id")) return "adopted";
  if (value(input, "ignored_review_event_id")) return "ignored";
  return "pending";
}

function metricMap(version, field) {
  const versionData = object(value(version, "version_data"));
  const aliases = {
    base_metrics: ["baseMetrics", "rawMetrics"],
    calculated_metrics: ["calculatedMetrics", "normalizedMetrics"],
    final_metrics: ["finalMetrics"],
  };
  const direct = object(value(version, field));
  if (Object.keys(direct).length) return direct;
  for (const key of aliases[field] || []) {
    const candidate = object(versionData[key]);
    if (Object.keys(candidate).length) return candidate;
  }
  return {};
}

function versionStatus(version, fallback) {
  return String(value(version, "version_data")?.status || fallback || "pending");
}

function serializeMetricVersion(version, fallbackStatus = "pending") {
  if (!version) return null;
  const versionData = object(value(version, "version_data"));
  return {
    id: Number(value(version, "id")),
    origin: String(value(version, "origin") || "legacy_snapshot"),
    createdAt: value(version, "created_at") || null,
    sourceInputVersionId: Number(value(version, "input_version_id")) ||
      Number(versionData.sourceInputVersionId) ||
      null,
    causedByMetricVersionId: Number(value(version, "caused_by_metric_version_id")) ||
      Number(versionData.causedByMetricVersionId) ||
      null,
    status: versionStatus(version, fallbackStatus),
    baseMetrics: metricMap(version, "base_metrics"),
    calculatedMetrics: metricMap(version, "calculated_metrics"),
    finalMetrics: metricMap(version, "final_metrics"),
    calculationWarnings: Array.isArray(value(version, "calculation_warnings"))
      ? value(version, "calculation_warnings")
      : Array.isArray(versionData.calculationWarnings)
        ? versionData.calculationWarnings
        : [],
  };
}

function serializeInput(input = {}) {
  const sourceMetadata = object(value(input, "source_metadata"));
  const rawPayload = object(value(input, "raw_payload"));
  return {
    id: Number(value(input, "id")),
    sourceType: String(value(input, "source_type") || "unknown"),
    inputSchemaVersion: String(value(input, "input_schema_version") || ""),
    reviewReasonCode: value(input, "review_reason_code") || null,
    createdAt: value(input, "created_at") || null,
    capturedAt: value(input, "captured_at") || null,
    status: inputStatus(input),
    ignoredReason: value(input, "ignored_review_reason") || null,
    basePatch: object(value(input, "base_patch")),
    originalBasePatch: object(rawPayload.ocrMetrics),
    evidence: Array.isArray(value(input, "evidence")) ? value(input, "evidence") : [],
    sourceMetadata: {
      ocrRaw: sourceMetadata.ocrRaw ?? null,
      ocrStatus: sourceMetadata.ocrStatus ?? null,
      pluginVersion: sourceMetadata.pluginVersion ?? null,
      calculationReason: sourceMetadata.calculationReason ?? null,
    },
  };
}

function hasVersionMetrics(version) {
  return [version?.baseMetrics, version?.calculatedMetrics, version?.finalMetrics]
    .some((metrics) => Object.keys(object(metrics)).length > 0);
}

function auditValue(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return auditValue(value.value);
  }
  return value;
}

function hasAuditValue(value) {
  const candidate = auditValue(value);
  return candidate !== null && candidate !== undefined && candidate !== "";
}

function sameAuditValue(left, right) {
  const first = auditValue(left);
  const second = auditValue(right);
  if (!hasAuditValue(first) || !hasAuditValue(second)) return false;
  const firstNumber = Number(first);
  const secondNumber = Number(second);
  if (Number.isFinite(firstNumber) && Number.isFinite(secondNumber)) {
    return Math.abs(firstNumber - secondNumber) < 0.000001;
  }
  return String(first) === String(second);
}

function legacyCorrectionAudits(sheet, currentVersion, predecessorVersion) {
  const rawMetrics = object(value(sheet, "raw_metrics"));
  const manualOverrides = object(value(sheet, "manual_overrides"));
  const versionFinalMetrics = object(currentVersion?.finalMetrics);
  const currentFinalMetrics = Object.keys(versionFinalMetrics).length
    ? versionFinalMetrics
    : object(value(sheet, "final_metrics"));
  const predecessorBaseMetrics = predecessorVersion?.baseMetrics || {};
  return Object.fromEntries(
    Object.entries(manualOverrides)
      .filter(([field, correctedValue]) =>
        hasAuditValue(rawMetrics[field]) &&
        hasAuditValue(correctedValue) &&
        !sameAuditValue(rawMetrics[field], correctedValue)
      )
      .map(([field, correctedValue]) => [field, {
        sourceType: "legacy_ocr_correction",
        originalValue: rawMetrics[field],
        correctedValue,
        predecessorValue: predecessorBaseMetrics[field] ?? null,
        calculatedValue: currentFinalMetrics[field] ?? null,
      }])
  );
}

function baseMetricsForAudit(sheet, version) {
  const versionBaseMetrics = object(version?.baseMetrics);
  return Object.keys(versionBaseMetrics).length
    ? versionBaseMetrics
    : object(value(sheet, "raw_metrics"));
}

function calculatedMetricsForAudit(sheet, version) {
  const finalMetrics = object(version?.finalMetrics);
  const calculatedMetrics = object(version?.calculatedMetrics);
  const sheetFinalMetrics = object(value(sheet, "final_metrics"));
  return { finalMetrics, calculatedMetrics, sheetFinalMetrics };
}

function continuationDeltaApplied(sourceValue, predecessorValue, calculatedValue) {
  const source = Number(auditValue(sourceValue));
  const predecessor = Number(auditValue(predecessorValue));
  const calculated = Number(auditValue(calculatedValue));
  return [source, predecessor, calculated].every(Number.isFinite) &&
    Math.abs(calculated - (source - predecessor)) < 0.000001;
}

function continuationAudits(sheetType, sheet, currentVersion, predecessorVersion) {
  const cumulativeKeys = CUMULATIVE_METRIC_KEYS_BY_SHEET_TYPE[sheetType];
  if (!cumulativeKeys || !predecessorVersion) return {};
  const currentBaseMetrics = baseMetricsForAudit(sheet, currentVersion);
  const predecessorBaseMetrics = baseMetricsForAudit(null, predecessorVersion);
  const { finalMetrics, calculatedMetrics, sheetFinalMetrics } =
    calculatedMetricsForAudit(sheet, currentVersion);

  return Object.fromEntries(
    [...cumulativeKeys]
      .map((field) => {
        const calculatedValue =
          calculatedMetrics[field] ??
          finalMetrics[field] ??
          sheetFinalMetrics[field] ??
          null;
        return [field, {
          sourceType: "continuation",
          sourceValue: currentBaseMetrics[field],
          predecessorValue: predecessorBaseMetrics[field],
          calculatedValue,
        }];
      })
      .filter(([, audit]) =>
        hasAuditValue(audit.sourceValue) &&
        hasAuditValue(audit.predecessorValue) &&
        continuationDeltaApplied(
          audit.sourceValue,
          audit.predecessorValue,
          audit.calculatedValue
        )
      )
  );
}

function displaySheet(sheet, currentVersion) {
  if (!currentVersion) return sheet;
  const next = { ...sheet, currentVersionId: currentVersion.id };
  const emptyLegacySnapshot = currentVersion.origin === "legacy_snapshot" &&
    !hasVersionMetrics(currentVersion);
  if (currentVersion.status !== "completed" && !emptyLegacySnapshot) {
    next.rawMetrics = currentVersion.baseMetrics;
    next.normalizedMetrics = currentVersion.calculatedMetrics;
    next.calculatedMetrics = currentVersion.calculatedMetrics;
    next.finalMetrics = {};
    next.calculationWarnings = currentVersion.calculationWarnings;
  }
  return next;
}

function hasResettableSheetData(sheet = {}) {
  return (
    String(value(sheet, "status") || "pending") !== "pending" ||
    ["raw_metrics", "normalized_metrics", "calculated_metrics", "final_metrics"]
      .some((field) => Object.keys(object(value(sheet, field))).length > 0)
  );
}

function calculationKind(currentVersion) {
  if (!currentVersion) return "none";
  if (currentVersion.origin === "input_adoption") return "input_adoption";
  if (currentVersion.origin === "legacy_snapshot") return "legacy_snapshot";
  return "recalculation_only";
}

function adoptedInputForVersion(version, inputById) {
  const inputVersionId = Number(version?.sourceInputVersionId);
  if (!Number.isInteger(inputVersionId) || inputVersionId <= 0) return null;
  const input = inputById.get(inputVersionId) || null;
  return input?.status === "adopted" ? input : null;
}

function resolveSource({ currentVersion, metricVersions, inputVersions }) {
  const inputById = new Map(
    (inputVersions || []).map((input) => [Number(input.id), input])
  );
  const directInputId = Number(currentVersion?.sourceInputVersionId);
  const directInput = adoptedInputForVersion(currentVersion, inputById);
  if (directInput) {
    return {
      state: "adopted_input",
      inputVersionId: Number(directInput.id),
      sourceType: directInput.sourceType,
    };
  }
  if (Number.isInteger(directInputId) && directInputId > 0) {
    return { state: "unknown", inputVersionId: directInputId, sourceType: null };
  }

  for (const version of metricVersions || []) {
    const input = adoptedInputForVersion(version, inputById);
    if (!input) continue;
    return {
      state: "adopted_input",
      inputVersionId: Number(input.id),
      sourceType: input.sourceType,
    };
  }

  if (["legacy_snapshot", "recovery"].includes(currentVersion?.origin)) {
    return { state: "unknown", inputVersionId: null, sourceType: null };
  }
  return { state: "awaiting_input", inputVersionId: null, sourceType: null };
}

function buildWorkflow({ sheet, displayed, currentVersion, completionBlockers, readOnlyReason }) {
  const status = String(value(sheet, "status") || "pending");
  const readOnly = Boolean(readOnlyReason || displayed.isScheduleOrphaned);
  const inputLocked = readOnly || ["processing", "not_started"].includes(status);
  const hasCalculatedMetrics = Object.keys(
    object(currentVersion?.calculatedMetrics || displayed.calculatedMetrics)
  ).length > 0;
  return {
    status,
    canRecordInput: !inputLocked,
    canAdopt: !inputLocked,
    canConfirm:
      !inputLocked &&
      !["completed", "waiting_predecessor"].includes(status) &&
      completionBlockers.length === 0 &&
      hasCalculatedMetrics,
    canReset:
      !readOnly && status !== "processing" && hasResettableSheetData(displayed),
    canRestore: !inputLocked,
  };
}

async function listCompletedClosure(repository, rootSheet) {
  if (!repository?.listDependents) return [];
  const visited = new Set([Number(rootSheet.id)]);
  const rows = [];
  async function visit(sheetId) {
    const dependents = await repository.listDependents(sheetId);
    for (const item of dependents || []) {
      const id = Number(item.id);
      if (!Number.isInteger(id) || visited.has(id)) continue;
      visited.add(id);
      rows.push(item);
      await visit(id);
    }
  }
  await visit(rootSheet.id);
  return rows
    .filter((item) => String(value(item, "status")) === "completed")
    .map((item) => ({
      id: Number(item.id),
      revision: Number(value(item, "revision") || 0),
      hostName: String(value(item, "host_name") || ""),
      roomName: String(value(item, "room_name") || ""),
      startMinute: Number(value(item, "start_minute") || 0),
      endMinute: Number(value(item, "end_minute") || 0),
      role: "downstream",
    }));
}

async function buildSheetReviewPresentation({
  sheetType,
  sheet,
  versionRepository = null,
  inputVersionRepository = null,
  metricRegistry = null,
  readOnlyReason = null,
  repository = null,
}) {
  const [currentRaw, confirmedRaw, inputRows, metricVersionRows] = await Promise.all([
    versionRepository?.findCurrentVersion
      ? versionRepository.findCurrentVersion({ sheetType, sheetId: sheet.id })
      : null,
    versionRepository?.findConfirmedVersion
      ? versionRepository.findConfirmedVersion({ sheetType, sheetId: sheet.id })
      : null,
    inputVersionRepository?.listInputsForSheet
      ? inputVersionRepository.listInputsForSheet({ sheetType, sheetId: sheet.id })
      : [],
    versionRepository?.listVersionsForSheet
      ? versionRepository.listVersionsForSheet({ sheetType, sheetId: sheet.id })
      : [],
  ]);
  const currentVersion = serializeMetricVersion(currentRaw, sheet.status);
  const confirmedVersion = serializeMetricVersion(confirmedRaw, "completed");
  const displayed = displaySheet(sheet, currentVersion);
  const currentVersionBaseMetrics = object(currentVersion?.baseMetrics);
  const currentBaseMetrics = Object.keys(currentVersionBaseMetrics).length
    ? currentVersionBaseMetrics
    : displayed.rawMetrics || {};
  const completionBlockers =
    metricRegistry?.completionBlockers && displayed.status !== "completed"
      ? metricRegistry.completionBlockers(currentBaseMetrics)
      : [];
  displayed.readOnlyReason = readOnlyReason || null;
  displayed.completionBlockers = completionBlockers;
  const predecessorSheetId = Number(value(sheet, "predecessor_sheet_id"));
  const predecessorSheet =
    Number.isInteger(predecessorSheetId) && predecessorSheetId > 0 && repository?.getSheet
      ? await repository.getSheet(predecessorSheetId)
      : null;
  const predecessorVersion = predecessorSheet && versionRepository?.findCurrentVersion
    ? serializeMetricVersion(
      await versionRepository.findCurrentVersion({
        sheetType,
        sheetId: predecessorSheetId,
      }),
      value(predecessorSheet, "status")
    )
    : null;
  const completedDownstream = await listCompletedClosure(repository, sheet);
  const completedSheets = [
    ...(displayed.status === "completed"
      ? [{
          id: Number(displayed.id),
          revision: Number(displayed.revision || 0),
          hostName: displayed.hostName,
          roomName: displayed.roomName,
          startMinute: Number(displayed.startMinute || 0),
          endMinute: Number(displayed.endMinute || 0),
          role: "current",
        }]
      : []),
    ...completedDownstream,
  ];
  const metricVersions = (metricVersionRows || []).map((version) =>
    serializeMetricVersion(version, sheet.status)
  );
  const inputVersions = (inputRows || []).map(serializeInput);
  const workflow = buildWorkflow({
    sheet,
    displayed,
    currentVersion,
    completionBlockers,
    readOnlyReason,
  });

  return {
    sheet: displayed,
    readOnlyReason: readOnlyReason || null,
    currentVersion,
    confirmedVersion,
    predecessorVersion,
    workflow,
    source: resolveSource({ currentVersion, metricVersions, inputVersions }),
    calculation: {
      kind: calculationKind(currentVersion),
      currentVersionId: currentVersion?.id || null,
    },
    legacyCorrectionAudits: legacyCorrectionAudits(
      sheet,
      currentVersion,
      predecessorVersion
    ),
    continuationAudits: continuationAudits(
      sheetType,
      sheet,
      currentVersion,
      predecessorVersion
    ),
    metricVersions,
    inputVersions,
    completionBlockers,
    metricRegistry: metricRegistry?.toApiMetadata
      ? metricRegistry.toApiMetadata()
      : null,
    reopenPlan: {
      required: completedSheets.length > 0,
      completedSheets,
    },
  };
}

module.exports = {
  buildSheetReviewPresentation,
  serializeInput,
  serializeMetricVersion,
};
