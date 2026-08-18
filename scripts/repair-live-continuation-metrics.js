const { Pool } = require("pg");
const {
  createLiveDataSheetRepository,
} = require("../src/db/repositories/live-data-sheet-repository");
const {
  createSheetMetricVersionRepository,
} = require("../src/db/repositories/sheet-metric-version-repository");
const {
  createLiveDataSheetService,
} = require("../src/services/live-data-sheet-service");

function readOption(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? String(process.argv[index + 1] || "").trim() : "";
}

function compactPreview(result) {
  return {
    range: `${result.startDate} ~ ${result.endDate}`,
    inspected: result.inspected,
    candidates: (result.candidates || []).map((item) => ({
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

function compactApply(result) {
  return {
    range: `${result.startDate} ~ ${result.endDate}`,
    inspected: result.inspected,
    repaired: (result.repaired || []).map((item) => ({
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
      "Usage: node scripts/repair-live-continuation-metrics.js --start-date YYYY-MM-DD --end-date YYYY-MM-DD [--apply]"
    );
  }
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required");
  }

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const repository = createLiveDataSheetRepository(pool);
    const service = createLiveDataSheetService({
      pool,
      repository,
      scheduleRepository: {},
      versionRepository: createSheetMetricVersionRepository(pool),
    });
    const input = { startDate, endDate };
    if (!apply) {
      const preview = await service.inspectHistoricalContinuationRepairs(input);
      console.log(JSON.stringify(compactPreview(preview), null, 2));
      console.log("Dry run only. Re-run with --apply after reviewing the candidate list.");
      return;
    }
    const result = await service.repairHistoricalContinuationMetrics(input);
    console.log(JSON.stringify(compactApply(result), null, 2));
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

module.exports = { compactApply, compactPreview, main, readOption };
