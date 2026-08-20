const { Pool } = require("pg");
const { withTransaction } = require("../src/db/repositories/transaction");
const {
  createSheetMetricVersionRepository,
} = require("../src/db/repositories/sheet-metric-version-repository");
const { metricVersionBaseMetrics } = require("../src/services/sheet-metric-version-values");
const { buildVersionPayload } = require("../src/services/sheet-snapshot-versions");

function readOption(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? String(process.argv[index + 1] || "").trim() : "";
}

function parseSheetId(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new Error("--sheet-id 必须是正整数");
  }
  return id;
}

function sourceMetricCount(sheet) {
  const rawMetrics = sheet?.raw_metrics || sheet?.rawMetrics || {};
  const normalizedMetrics = sheet?.normalized_metrics || sheet?.normalizedMetrics || {};
  return Math.max(Object.keys(rawMetrics).length, Object.keys(normalizedMetrics).length);
}

function buildRepairPlan({ sheet, currentVersion }) {
  const reasons = [];
  if (!sheet) reasons.push("sheet_not_found");
  if (!currentVersion) reasons.push("current_version_not_found");
  if (currentVersion && Object.keys(metricVersionBaseMetrics(currentVersion)).length) {
    reasons.push("current_version_already_complete");
  }
  if (sheet && sourceMetricCount(sheet) === 0) reasons.push("source_metrics_missing");
  return {
    sheetId: Number(sheet?.id || 0) || null,
    currentVersionId: Number(currentVersion?.id || 0) || null,
    sourceMetricCount: sourceMetricCount(sheet),
    status: String(sheet?.status || ""),
    occurrenceState: String(sheet?.occurrence_state || sheet?.occurrenceState || ""),
    canApply: reasons.length === 0,
    reasons,
  };
}

async function loadLockedSheet(client, sheetId) {
  const result = await client.query(
    "SELECT * FROM live_data_sheets WHERE id = $1 FOR UPDATE",
    [sheetId]
  );
  return result.rows[0] || null;
}

async function inspect({ pool, versionRepository, sheetId }) {
  const result = await pool.query(
    "SELECT * FROM live_data_sheets WHERE id = $1",
    [sheetId]
  );
  const sheet = result.rows[0] || null;
  const currentVersion = sheet
    ? await versionRepository.findCurrentVersion({ sheetType: "live", sheetId })
    : null;
  return buildRepairPlan({ sheet, currentVersion });
}

async function apply({ pool, versionRepository, sheetId }) {
  return withTransaction(pool, async (client) => {
    const sheet = await loadLockedSheet(client, sheetId);
    const currentVersion = sheet
      ? await versionRepository.findCurrentVersion({ client, sheetType: "live", sheetId })
      : null;
    const plan = buildRepairPlan({ sheet, currentVersion });
    if (!plan.canApply) {
      throw new Error(`当前指标版本恢复条件不满足: ${plan.reasons.join(", ")}`);
    }
    const versionData = {
      ...buildVersionPayload(sheet, null),
      // 恢复版本取数据单已保存的来源、计算、最终值，不覆盖任一旧版本。
      recoveryReason: "current_metric_version_empty",
      recoveredFromMetricVersionId: Number(currentVersion.id),
    };
    const saved = await versionRepository.appendCurrentVersion({
      client,
      sheetType: "live",
      sheetId,
      snapshotId: sheet.current_snapshot_id || null,
      ocrRequestId: "no_ocr",
      origin: "recovery",
      calculationVersion: "metric-version-recovery-v1",
      versionData,
      causedByMetricVersionId: Number(currentVersion.id),
      sheetStatus: String(sheet.status || "needs_review"),
      markConfirmed: sheet.occurrence_state === "recorded",
    });
    return {
      ...plan,
      applied: true,
      replacementVersionId: Number(saved.version.id),
    };
  });
}

async function main() {
  const sheetId = parseSheetId(readOption("--sheet-id"));
  const shouldApply = process.argv.includes("--apply");
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const versionRepository = createSheetMetricVersionRepository(pool);
  try {
    const result = shouldApply
      ? await apply({ pool, versionRepository, sheetId })
      : await inspect({ pool, versionRepository, sheetId });
    console.log(JSON.stringify(result, null, 2));
    if (!shouldApply) console.log("Dry run only. Use --apply only when canApply is true.");
    if (!result.canApply) process.exitCode = 2;
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.stack || error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  buildRepairPlan,
  parseSheetId,
  sourceMetricCount,
};
