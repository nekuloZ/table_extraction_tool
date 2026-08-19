const { Pool } = require("pg");
const {
  createQianchuanDataSheetRepository,
} = require("../src/db/repositories/qianchuan-data-sheet-repository");
const {
  createSheetMetricVersionRepository,
} = require("../src/db/repositories/sheet-metric-version-repository");
const {
  createQianchuanDataSheetService,
} = require("../src/services/qianchuan-data-sheet-service");

function readOption(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? String(process.argv[index + 1] || "").trim() : "";
}

function compactResult(result, key) {
  return {
    range: `${result.startDate} ~ ${result.endDate}`,
    inspected: result.inspected,
    [key]: (result[key] || []).map((item) => ({
      sheetId: item.sheetId,
      predecessorSheetId: item.predecessorSheetId,
      changedMetricKeys: item.changedMetricKeys,
    })),
    unchanged: (result.unchanged || []).map((item) => item.sheetId),
    skipped: (result.skipped || []).map((item) => ({
      sheetId: item.sheetId,
      reason: item.reason,
    })),
  };
}

async function main() {
  const startDate = readOption("--start-date");
  const endDate = readOption("--end-date") || startDate;
  const apply = process.argv.includes("--apply");
  if (!startDate || !endDate) {
    throw new Error(
      "Usage: node scripts/repair-qianchuan-hourly-metrics.js --start-date YYYY-MM-DD --end-date YYYY-MM-DD [--apply]"
    );
  }
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required");
  }

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const service = createQianchuanDataSheetService({
      pool,
      repository: createQianchuanDataSheetRepository(pool),
      scheduleRepository: {},
      versionRepository: createSheetMetricVersionRepository(pool),
    });
    const input = { startDate, endDate };
    if (!apply) {
      const preview = await service.inspectHistoricalHourlyMetricRepairs(input);
      console.log(JSON.stringify(compactResult(preview, "candidates"), null, 2));
      console.log("Dry run only. Re-run with --apply after reviewing the candidate list.");
      return;
    }
    const result = await service.repairHistoricalHourlyMetrics(input);
    console.log(JSON.stringify(compactResult(result, "repaired"), null, 2));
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

module.exports = { compactResult, main, readOption };
