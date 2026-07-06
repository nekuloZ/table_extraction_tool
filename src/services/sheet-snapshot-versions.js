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
  snapshotService,
  sheet,
}) {
  if (!repository?.saveSnapshotVersions) return sheet;
  const snapshotId = nullableSnapshotId(sheet);
  if (!snapshotId) return sheet;
  const snapshot = await getSnapshotForVersion(snapshotService, snapshotId);
  const key =
    snapshotVersionKey(snapshot) || snapshotNoOcrKey(snapshotId);
  if (!key) return sheet;
  const versions = {
    ...jsonObject(readField(sheet, "snapshot_versions")),
    [key]: buildVersionPayload(sheet, snapshot || { id: snapshotId }),
  };
  return repository.saveSnapshotVersions(sheet.id, versions);
}

function findSnapshotVersion(sheet, snapshot) {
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
  findSnapshotVersion,
  persistCurrentSnapshotVersion,
  snapshotVersionKey,
};
