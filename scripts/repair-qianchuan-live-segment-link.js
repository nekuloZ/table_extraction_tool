const { Pool } = require("pg");
const { withTransaction } = require("../src/db/repositories/transaction");
const {
  createLiveDataSheetRepository,
} = require("../src/db/repositories/live-data-sheet-repository");
const {
  createQianchuanDataSheetRepository,
} = require("../src/db/repositories/qianchuan-data-sheet-repository");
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

function buildRepairPlan({ liveSheet, qianchuanSheet }) {
  const liveDataSheetId = readNumber(liveSheet, "id", "id");
  const scheduleEntryId = readNumber(liveSheet, "schedule_entry_id", "scheduleEntryId");
  const segmentNo = readNumber(liveSheet, "segment_no", "segmentNo", 1);
  const hasActualInput =
    liveSheet?.has_actual_input === true || liveSheet?.hasActualInput === true;
  const existingQianchuanDataSheetId = readNumber(qianchuanSheet, "id", "id");
  const reasons = [];
  if (!liveSheet) reasons.push("live_sheet_not_found");
  if (liveSheet && !scheduleEntryId) reasons.push("schedule_entry_missing");
  if (liveSheet && segmentNo <= 1) reasons.push("not_continuation_segment");
  if (liveSheet && !hasActualInput) reasons.push("actual_input_missing");
  if (qianchuanSheet) reasons.push("qianchuan_sheet_already_linked");
  return {
    liveDataSheetId,
    scheduleEntryId,
    segmentNo,
    businessDate: String(liveSheet?.business_date ?? liveSheet?.businessDate ?? ""),
    range: {
      startMinute: readNumber(liveSheet, "start_minute", "startMinute"),
      endMinute: readNumber(liveSheet, "end_minute", "endMinute"),
    },
    existingQianchuanDataSheetId,
    canApply: reasons.length === 0,
    reasons,
  };
}

async function inspect({
  liveRepository,
  qianchuanRepository,
  liveDataSheetId,
}) {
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
      throw new Error(`千川续播关联恢复条件不满足: ${plan.reasons.join(", ")}`);
    }
    const created = await qianchuanService.createForLiveActualSegment({
      client,
      liveSheet,
    });
    return {
      ...plan,
      applied: true,
      qianchuanDataSheetId: Number(created.id),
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
  parseLiveSheetId,
};
