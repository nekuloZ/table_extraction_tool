const { readField } = require("./sheet-workflow");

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
  return {
    snapshotId: Number(snapshot?.id ?? nullableSnapshotId(sheet)),
    ocrRequestId: snapshot?.ocrRequestId || snapshot?.ocr_request_id || null,
    productName: readField(sheet, "product_name") || null,
    rawMetrics: jsonObject(readField(sheet, "raw_metrics")),
    normalizedMetrics: jsonObject(readField(sheet, "normalized_metrics")),
    calculatedMetrics: jsonObject(readField(sheet, "calculated_metrics")),
    finalMetrics: jsonObject(readField(sheet, "final_metrics")),
    manualOverrides: jsonObject(readField(sheet, "manual_overrides")),
    calculationWarnings: Array.isArray(readField(sheet, "calculation_warnings"))
      ? readField(sheet, "calculation_warnings")
      : [],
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
}) {
  if (!versionRepository?.appendCurrentVersion || !sheetType) return sheet;
  const versionData = {
    ...buildVersionPayload(sheet, null),
    status: "completed",
    ...(sourceInputVersionId
      ? { sourceInputVersionId: Number(sourceInputVersionId) }
      : {}),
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
  snapshotVersionKey,
};
