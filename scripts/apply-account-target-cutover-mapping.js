const path = require("node:path");
const { Pool } = require("pg");
const { withTransaction } = require("../src/db/repositories/transaction");

if (!process.env.DATABASE_URL) {
  require("dotenv").config({ path: path.join(process.cwd(), ".env") });
}

function readOptions(argv = process.argv.slice(2)) {
  const effectiveFromIndex = argv.indexOf("--effective-from");
  const effectiveFrom = effectiveFromIndex >= 0
    ? String(argv[effectiveFromIndex + 1] || "").trim()
    : "2026-09-01";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom)) {
    throw new Error("--effective-from 必须是 YYYY-MM-DD");
  }
  return {
    apply: argv.includes("--apply"),
    effectiveFrom,
  };
}

async function preview(pool, effectiveFrom) {
  const result = await pool.query(
    `
      WITH mappings AS (
        SELECT effective_from, room_id, legacy_account_name, account_id, match_basis
        FROM account_target_cutover_mappings
        WHERE effective_from = $1::date
      )
      SELECT
        (SELECT COUNT(*)::int FROM mappings) AS mapping_count,
        (
          SELECT COUNT(*)::int
          FROM schedule_entries AS entry
          JOIN mappings
            ON mappings.room_id = entry.room_id
           AND mappings.legacy_account_name = entry.account_name
          WHERE entry.schedule_date >= mappings.effective_from
            AND entry.account_id IS NULL
        ) AS schedule_candidate_count,
        (
          SELECT COUNT(*)::int
          FROM live_data_sheets AS sheet
          JOIN mappings
            ON mappings.room_id = sheet.room_id
           AND mappings.legacy_account_name = sheet.account_name
          WHERE sheet.business_date >= mappings.effective_from
            AND sheet.account_id IS NULL
        ) AS sheet_candidate_count
    `,
    [effectiveFrom]
  );
  return {
    effectiveFrom,
    mappingCount: Number(result.rows[0]?.mapping_count) || 0,
    scheduleCandidateCount: Number(result.rows[0]?.schedule_candidate_count) || 0,
    sheetCandidateCount: Number(result.rows[0]?.sheet_candidate_count) || 0,
  };
}

async function applyMapping(pool, effectiveFrom) {
  return withTransaction(pool, async (client) => {
    const schedules = await client.query(
      `
        UPDATE schedule_entries AS entry
        SET account_id = mapping.account_id,
            updated_at = NOW()
        FROM account_target_cutover_mappings AS mapping
        WHERE mapping.effective_from = $1::date
          AND entry.schedule_date >= mapping.effective_from
          AND entry.room_id = mapping.room_id
          AND entry.account_name = mapping.legacy_account_name
          AND entry.account_id IS NULL
        RETURNING entry.id
      `,
      [effectiveFrom]
    );
    const sheets = await client.query(
      `
        UPDATE live_data_sheets AS sheet
        SET account_id = mapping.account_id,
            updated_at = NOW()
        FROM account_target_cutover_mappings AS mapping
        WHERE mapping.effective_from = $1::date
          AND sheet.business_date >= mapping.effective_from
          AND sheet.room_id = mapping.room_id
          AND sheet.account_name = mapping.legacy_account_name
          AND sheet.account_id IS NULL
        RETURNING sheet.id
      `,
      [effectiveFrom]
    );
    return {
      effectiveFrom,
      scheduleEntryIds: schedules.rows.map((row) => Number(row.id)),
      liveDataSheetIds: sheets.rows.map((row) => Number(row.id)),
    };
  });
}

async function main() {
  const { apply, effectiveFrom } = readOptions();
  if (!process.env.DATABASE_URL) throw new Error("缺少 DATABASE_URL");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
  try {
    const before = await preview(pool, effectiveFrom);
    if (!apply) {
      console.log(JSON.stringify({ mode: "dry_run", ...before }, null, 2));
      return;
    }
    const applied = await applyMapping(pool, effectiveFrom);
    console.log(JSON.stringify({ mode: "applied", before, applied }, null, 2));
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

module.exports = { applyMapping, preview, readOptions };
