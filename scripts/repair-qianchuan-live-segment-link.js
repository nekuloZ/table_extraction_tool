const { Pool } = require("pg");
const { withTransaction } = require("../src/db/repositories/transaction");
const {
  createLiveDataSheetRepository,
} = require("../src/db/repositories/live-data-sheet-repository");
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

function parseLiveSheetId(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new Error("--live-sheet-id 必须是正整数");
  }
  return id;
}

function readNumber(row, snake, camel, fallback = null) {
  const value = row?.[snake] ?? row?.[camel];
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : fallback;
}

function dateText(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  return String(value || "").slice(0, 10);
}

// 此脚本只能为有效直播父单补建其缺失的千川子单；绝不能把遗留千川单重绑回来。
function buildRepairPlan({ liveSheet, qianchuanSheet = null }) {
  const liveDataSheetId = readNumber(liveSheet, "id", "id");
  const status = String(liveSheet?.status || "");
  const occurrenceState = String(
    liveSheet?.occurrence_state ?? liveSheet?.occurrenceState ?? ""
  );
  const reasons = [];
  if (!liveSheet) reasons.push("live_sheet_not_found");
  if (status === "not_started" || occurrenceState === "not_started") {
    reasons.push("live_sheet_not_started");
  }
  return {
    liveDataSheetId,
    businessDate: dateText(liveSheet?.business_date ?? liveSheet?.businessDate),
    range: {
      startMinute: readNumber(liveSheet, "start_minute", "startMinute"),
      endMinute: readNumber(liveSheet, "end_minute", "endMinute"),
    },
    existingQianchuanDataSheetId: readNumber(qianchuanSheet, "id", "id"),
    action: qianchuanSheet ? "synchronize_existing_child" : "create_missing_child",
    canApply: reasons.length === 0,
    reasons,
  };
}

async function inspect({ liveRepository, qianchuanRepository, liveDataSheetId }) {
  const liveSheet = await liveRepository.getSheet(liveDataSheetId);
  const qianchuanSheet = liveSheet
    ? await qianchuanRepository.getByLiveDataSheetId(liveDataSheetId)
    : null;
  return buildRepairPlan({ liveSheet, qianchuanSheet });
}

async function apply({
  pool,
  liveRepository,
  qianchuanRepository,
  qianchuanService,
  liveDataSheetId,
}) {
  return withTransaction(pool, async (client) => {
    const transactionLiveRepository = liveRepository.withClient(client);
    const transactionQianchuanRepository = qianchuanRepository.withClient(client);
    const liveSheet = await transactionLiveRepository.getSheetForUpdate(liveDataSheetId);
    const qianchuanSheet = liveSheet
      ? await transactionQianchuanRepository.getByLiveDataSheetIdForUpdate(liveDataSheetId)
      : null;
    const plan = buildRepairPlan({ liveSheet, qianchuanSheet });
    if (!plan.canApply) {
      throw new Error(`千川子单补建条件不满足: ${plan.reasons.join(", ")}`);
    }
    const synchronized = await qianchuanService.syncFromLiveDataSheet({
      client,
      liveSheet,
      linkedSheet: qianchuanSheet,
      activeRepository: transactionQianchuanRepository,
    });
    if (!synchronized) throw new Error("千川子单补建未返回目标数据单");
    return {
      ...plan,
      applied: true,
      qianchuanDataSheetId: Number(synchronized.id),
    };
  });
}

async function main() {
  const liveDataSheetId = parseLiveSheetId(readOption("--live-sheet-id"));
  const shouldApply = process.argv.includes("--apply");
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const liveRepository = createLiveDataSheetRepository(pool);
  const qianchuanRepository = createQianchuanDataSheetRepository(pool);
  const qianchuanService = createQianchuanDataSheetService({
    pool,
    repository: qianchuanRepository,
    scheduleRepository: {},
    versionRepository: createSheetMetricVersionRepository(pool),
  });
  try {
    const result = shouldApply
      ? await apply({
          pool,
          liveRepository,
          qianchuanRepository,
          qianchuanService,
          liveDataSheetId,
        })
      : await inspect({
          liveRepository,
          qianchuanRepository,
          liveDataSheetId,
        });
    console.log(JSON.stringify(result, null, 2));
    if (!shouldApply) {
      console.log("Dry run only. Use --apply only when canApply is true.");
    }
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
  dateText,
  parseLiveSheetId,
};
