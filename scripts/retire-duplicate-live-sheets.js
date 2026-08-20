const { Pool } = require("pg");
const { withTransaction } = require("../src/db/repositories/transaction");
const {
  createSheetMetricVersionRepository,
} = require("../src/db/repositories/sheet-metric-version-repository");
const { buildVersionPayload } = require("../src/services/sheet-snapshot-versions");

function readOption(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? String(process.argv[index + 1] || "").trim() : "";
}

function parseSheetIds(value) {
  const ids = [...new Set(String(value || "").split(",").map((item) => Number(item.trim())))]
    .filter((id) => Number.isSafeInteger(id) && id > 0)
    .sort((left, right) => left - right);
  if (!ids.length) throw new Error("--sheet-ids 必须提供至少一个正整数，以逗号分隔");
  return ids;
}

function buildRetirementPlan({ rows, requestedIds }) {
  const rowsById = new Map(rows.map((row) => [Number(row.id), row]));
  const missingSheetIds = requestedIds.filter((id) => !rowsById.has(id));
  const recordedSheetIds = rows
    .filter((row) => String(row.occurrence_state || row.occurrenceState || "") === "recorded")
    .map((row) => Number(row.id));
  return {
    requestedSheetIds: requestedIds,
    foundSheetIds: rows.map((row) => Number(row.id)),
    missingSheetIds,
    recordedSheetIds,
    canApply: missingSheetIds.length === 0 && recordedSheetIds.length === 0,
  };
}

async function loadSheets(pool, sheetIds, lock = false) {
  const result = await pool.query(
    `SELECT * FROM live_data_sheets WHERE id = ANY($1::bigint[]) ORDER BY id${lock ? " FOR UPDATE" : ""}`,
    [sheetIds]
  );
  return result.rows;
}

async function inspect({ pool, sheetIds }) {
  return buildRetirementPlan({ rows: await loadSheets(pool, sheetIds), requestedIds: sheetIds });
}

async function apply({ pool, versionRepository, sheetIds, reason }) {
  return withTransaction(pool, async (client) => {
    const rows = await loadSheets(client, sheetIds, true);
    const plan = buildRetirementPlan({ rows, requestedIds: sheetIds });
    if (!plan.canApply) {
      throw new Error(`错误数据单归档条件不满足: ${JSON.stringify(plan)}`);
    }
    const retired = [];
    for (const sheet of rows) {
      const versionData = {
        ...buildVersionPayload(sheet, null),
        recoveryReason: "historical_duplicate_sheet",
        retirementReason: reason,
      };
      const version = await versionRepository.appendCurrentVersion({
        client,
        sheetType: "live",
        sheetId: Number(sheet.id),
        snapshotId: sheet.current_snapshot_id || null,
        ocrRequestId: "no_ocr",
        origin: "recovery",
        calculationVersion: "historical-sheet-retirement-v1",
        versionData,
        sheetStatus: String(sheet.status || "needs_review"),
      });
      const archivedNote = `[历史纠错] ${reason}`;
      const updated = await client.query(
        `
          UPDATE live_data_sheets
          SET status = 'not_started',
              occurrence_state = 'not_started',
              not_started_reason = $1,
              notes = CASE
                WHEN COALESCE(notes, '') = '' THEN $2
                ELSE notes || E'\\n' || $2
              END,
              updated_at = NOW(),
              revision = revision + 1
          WHERE id = $3
          RETURNING id, status, occurrence_state, current_version_id
        `,
        [reason, archivedNote, sheet.id]
      );
      retired.push({
        sheetId: Number(sheet.id),
        recoveryVersionId: Number(version.version.id),
        status: updated.rows[0]?.status || null,
        occurrenceState: updated.rows[0]?.occurrence_state || null,
      });
    }
    return { ...plan, applied: true, retired };
  });
}

async function main() {
  const sheetIds = parseSheetIds(readOption("--sheet-ids"));
  const reason = readOption("--reason");
  const shouldApply = process.argv.includes("--apply");
  if (!reason) throw new Error("--reason 不能为空");
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const result = shouldApply
      ? await apply({
          pool,
          versionRepository: createSheetMetricVersionRepository(pool),
          sheetIds,
          reason,
        })
      : await inspect({ pool, sheetIds });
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
  buildRetirementPlan,
  parseSheetIds,
};
