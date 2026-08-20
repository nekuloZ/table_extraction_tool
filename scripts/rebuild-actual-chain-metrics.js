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

function compactPlan(plan) {
  return {
    range: `${plan.startDate} ~ ${plan.endDate}`,
    topologyRange: plan.topologyRange,
    inspectedSheetCount: plan.inspectedSheetCount,
    recordedSheetCount: plan.recordedSheetCount,
    excludedNonRecordedSheetCount: plan.excludedNonRecordedSheetCount,
    chainCount: plan.chainCount,
    readyChainCount: plan.readyChainCount,
    skippedChainCount: plan.skippedChainCount,
    chains: plan.chains.map((chain) => ({
      chainId: chain.chainId,
      sheetIds: chain.sheetIds,
      businessDates: chain.businessDates,
      topologyStatus: chain.topologyStatus,
      status: chain.status,
      reasons: chain.reasons,
    })),
  };
}

async function main() {
  const startDate = readOption("--start-date");
  const endDate = readOption("--end-date") || startDate;
  const apply = process.argv.includes("--apply");
  if (!startDate || !endDate) {
    throw new Error(
      "Usage: node scripts/rebuild-actual-chain-metrics.js --start-date YYYY-MM-DD --end-date YYYY-MM-DD [--apply]"
    );
  }
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const service = createLiveDataSheetService({
      pool,
      repository: createLiveDataSheetRepository(pool),
      scheduleRepository: {},
      versionRepository: createSheetMetricVersionRepository(pool),
    });
    const input = { startDate, endDate };
    if (!apply) {
      const plan = await service.inspectActualChainMetricRebuild(input);
      console.log(JSON.stringify(compactPlan(plan), null, 2));
      console.log("Dry run only. Resolve every skipped chain before re-running with --apply.");
      if (plan.skippedChainCount) process.exitCode = 2;
      return;
    }
    const result = await service.rebuildActualChainMetrics(input);
    console.log(JSON.stringify({
      ...compactPlan(result),
      rebuiltChainCount: result.rebuiltChainCount,
      rebuilt: result.rebuilt,
    }, null, 2));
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
  compactPlan,
  main,
  readOption,
};
