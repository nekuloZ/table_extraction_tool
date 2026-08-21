const { readField } = require("./sheet-workflow");
const { metricVersionBaseMetrics } = require("./sheet-metric-version-values");

function jsonObject(value) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value
    : {};
}

function nullableSnapshotId(sheet) {
  const value = readField(sheet, "current_snapshot_id");
  if (value === null || value === undefined || value === "") return null;
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function snapshotVersionKey(snapshot) {
  const snapshotId = Number(snapshot?.id ?? snapshot?.snapshotId);
  if (!Number.isInteger(snapshotId) || snapshotId <= 0) return null;
  const ocrRequestId = String(
    snapshot?.ocrRequestId || snapshot?.ocr_request_id || "no_ocr"
  ).trim();
  return `${snapshotId}:${ocrRequestId || "no_ocr"}`;
}

function snapshotNoOcrKey(snapshotId) {
  const id = Number(snapshotId);
  return Number.isInteger(id) && id > 0 ? `${id}:no_ocr` : null;
}

function buildVersionPayload(sheet, snapshot) {
  const rawMetrics = jsonObject(readField(sheet, "raw_metrics"));
  return {
    snapshotId: Number(snapshot?.id ?? nullableSnapshotId(sheet)),
    ocrRequestId: snapshot?.ocrRequestId || snapshot?.ocr_request_id || null,
    productName: readField(sheet, "product_name") || null,
    // 每个版本都显式固化来源基线；rawMetrics 仅保留兼容读取。
    baseMetrics: rawMetrics,
    rawMetrics,
    normalizedMetrics: jsonObject(readField(sheet, "normalized_metrics")),
    calculatedMetrics: jsonObject(readField(sheet, "calculated_metrics")),
    finalMetrics: jsonObject(readField(sheet, "final_metrics")),
    manualOverrides: jsonObject(readField(sheet, "manual_overrides")),
    calculationWarnings: Array.isArray(readField(sheet, "calculation_warnings"))
      ? readField(sheet, "calculation_warnings")
      : [],
    calculationStates: jsonObject(readField(sheet, "calculation_states")),
    upstreamChanged: Boolean(readField(sheet, "upstream_changed")),
    status: String(readField(sheet, "status") || "pending"),
    notes: readField(sheet, "notes") || "",
    calculationVersion: "legacy-v1",
    savedAt: new Date().toISOString(),
  };
}

async function getSnapshotForVersion(snapshotService, snapshotId) {
  if (!snapshotService || !snapshotId) return null;
  try {
    return (await snapshotService.getSnapshotDetails(snapshotId)).snapshot;
  } catch {
    return null;
  }
}

async function persistCurrentSnapshotVersion({
  repository,
  versionRepository,
  sheetType,
  snapshotService,
  sheet,
  client = null,
  snapshot: suppliedSnapshot = null,
}) {
  const snapshotId = nullableSnapshotId(sheet);
  if (!snapshotId) return sheet;
  const snapshot =
    suppliedSnapshot ||
    (await getSnapshotForVersion(snapshotService, snapshotId));
  const key =
    snapshotVersionKey(snapshot) || snapshotNoOcrKey(snapshotId);
  if (!key) return sheet;
  const version = buildVersionPayload(sheet, snapshot || { id: snapshotId });
  if (versionRepository?.appendCurrentVersion && sheetType) {
    const saved = await versionRepository.appendCurrentVersion({
      client,
      sheetType,
      sheetId: sheet.id,
      snapshotId,
      ocrRequestId: version.ocrRequestId,
      versionData: version,
    });
    return saved.sheet || sheet;
  }
  if (!repository?.saveSnapshotVersions) return sheet;
  const versions = {
    ...jsonObject(readField(sheet, "snapshot_versions")),
    [key]: version,
  };
  return repository.saveSnapshotVersions(sheet.id, versions);
}

async function persistConfirmedVersion({
  versionRepository,
  sheetType,
  sheet,
  client = null,
  sourceInputVersionId = null,
  calculationStates = null,
}) {
  if (!versionRepository?.appendCurrentVersion || !sheetType) return sheet;
  const versionData = {
    ...buildVersionPayload(sheet, null),
    status: "completed",
    ...(sourceInputVersionId
      ? { sourceInputVersionId: Number(sourceInputVersionId) }
      : {}),
    calculationStates: jsonObject(calculationStates),
  };
  const saved = await versionRepository.appendCurrentVersion({
    client,
    sheetType,
    sheetId: sheet.id,
    snapshotId: nullableSnapshotId(sheet),
    ocrRequestId: "no_ocr",
    origin: "confirmation",
    calculationVersion: versionData.calculationVersion,
    versionData,
    markConfirmed: true,
    sheetStatus: "completed",
  });
  return saved.sheet || sheet;
}

function sourceInputVersionId(version) {
  const id = Number(
    version?.input_version_id ||
      version?.inputVersionId ||
      version?.version_data?.sourceInputVersionId ||
      version?.versionData?.sourceInputVersionId
  );
  return Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * Actual-context and continuation edits recalculate the mutable sheet first.
 * Record that result as a new immutable version so the review view, evidence
 * check, and confirmation gate all observe the same calculation.
 */
async function persistSystemRecalculationVersion({
  versionRepository,
  sheetType,
  sheet,
  client = null,
  currentVersion = null,
  calculationVersion: suppliedCalculationVersion = null,
  recalculationReason = null,
  calculationStates = null,
}) {
  if (!versionRepository?.appendCurrentVersion || !sheetType || !sheet) return sheet;
  const current =
    currentVersion ||
    (versionRepository.findCurrentVersion
      ? await versionRepository.findCurrentVersion({
          client,
          sheetType,
          sheetId: sheet.id,
        })
      : null);
  if (!current) return sheet;

  const baseMetrics = metricVersionBaseMetrics(current);
  if (!Object.keys(baseMetrics).length) return sheet;

  const currentData = jsonObject(current.version_data || current.versionData);
  const calculationVersion = String(
    suppliedCalculationVersion ||
      current.calculation_version ||
      current.calculationVersion ||
      currentData.calculationVersion ||
      "system-recalculation-v1"
  );
  const inputVersionId = sourceInputVersionId(current);
  const calculatedMetrics = jsonObject(readField(sheet, "calculated_metrics"));
  const normalizedMetrics = jsonObject(readField(sheet, "normalized_metrics"));
  const versionData = {
    ...buildVersionPayload(sheet, null),
    // The mutable sheet does not retain the adopted input patch. Preserve it
    // from the preceding version to keep confirmation evidence traceable.
    baseMetrics,
    rawMetrics: baseMetrics,
    // 千川数据单将系统计算结果存于 normalized_metrics；不可变版本始终把它
    // 写入 calculatedMetrics，保证 review 和版本表列读取同一结果。
    calculatedMetrics: Object.keys(calculatedMetrics).length
      ? calculatedMetrics
      : normalizedMetrics,
    calculationVersion,
    calculationStates: jsonObject(calculationStates || currentData.calculationStates),
    causedByMetricVersionId: Number(current.id),
    ...(recalculationReason ? { recalculationReason } : {}),
    ...(inputVersionId ? { sourceInputVersionId: inputVersionId } : {}),
    ...(currentData.sourceType ? { sourceType: currentData.sourceType } : {}),
  };
  const saved = await versionRepository.appendCurrentVersion({
    client,
    sheetType,
    sheetId: sheet.id,
    snapshotId: nullableSnapshotId(sheet),
    ocrRequestId: "no_ocr",
    origin: "system_recalculation",
    calculationVersion,
    versionData,
    // An adopted input may only bind one metric version. The source remains
    // in version_data for audit, while this recalculation creates no rebind.
    inputVersionId: null,
    causedByMetricVersionId: Number(current.id),
    sheetStatus: String(readField(sheet, "status") || "needs_review"),
    markConfirmed: String(readField(sheet, "status") || "") === "completed",
  });
  return saved.sheet || sheet;
}

function buildRecoveryVersionPayload(sheet) {
  return {
    ...buildVersionPayload(sheet, null),
    snapshotId: nullableSnapshotId(sheet),
    recoveryReason: "manual_reset",
  };
}

async function findSnapshotVersion({
  sheet,
  snapshot,
  versionRepository,
  sheetType,
}) {
  const snapshotId = Number(snapshot?.id ?? snapshot?.snapshotId);
  if (versionRepository?.findLatestVersion && sheetType && snapshotId > 0) {
    const row = await versionRepository.findLatestVersion({
      sheetType,
      sheetId: sheet.id,
      snapshotId,
      ocrRequestId: snapshot?.ocrRequestId || snapshot?.ocr_request_id,
    });
    if (row?.version_data) return row.version_data;
  }
  const versions = jsonObject(readField(sheet, "snapshot_versions"));
  const exactKey = snapshotVersionKey(snapshot);
  if (exactKey && versions[exactKey]) return versions[exactKey];
  const noOcrKey = snapshotNoOcrKey(snapshot?.id ?? snapshot?.snapshotId);
  return noOcrKey ? versions[noOcrKey] || null : null;
}

async function applySnapshotVersion({
  repository,
  sheet,
  version,
  recalculateDependents,
}) {
  const updated = await repository.saveRecognition(sheet.id, {
    current_snapshot_id: Number(version.snapshotId),
    product_name: version.productName || null,
    raw_metrics: jsonObject(version.rawMetrics),
    normalized_metrics: jsonObject(version.normalizedMetrics),
    calculated_metrics: jsonObject(version.calculatedMetrics),
    final_metrics: jsonObject(version.finalMetrics),
    manual_overrides: jsonObject(version.manualOverrides),
    calculation_warnings: Array.isArray(version.calculationWarnings)
      ? version.calculationWarnings
      : [],
    upstream_changed: Boolean(version.upstreamChanged),
    status: String(version.status || "pending"),
  });
  await recalculateDependents(updated);
  return updated;
}

module.exports = {
  applySnapshotVersion,
  buildRecoveryVersionPayload,
  buildVersionPayload,
  findSnapshotVersion,
  getSnapshotForVersion,
  nullableSnapshotId,
  persistConfirmedVersion,
  persistCurrentSnapshotVersion,
  persistSystemRecalculationVersion,
  snapshotVersionKey,
};
