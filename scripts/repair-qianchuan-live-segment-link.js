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

function buildRepairPlan({
  liveSheet,
  qianchuanSheet = null,
  scheduledQianchuanSheet = null,
  auditLinkedQianchuanSheets = [],
}) {
  const liveDataSheetId = readNumber(liveSheet, "id", "id");
  const scheduleEntryId = readNumber(liveSheet, "schedule_entry_id", "scheduleEntryId");
  const segmentNo = readNumber(liveSheet, "segment_no", "segmentNo", 1);
  const hasActualInput =
    liveSheet?.has_actual_input === true || liveSheet?.hasActualInput === true;
  const auditLinkedSheets = Array.isArray(auditLinkedQianchuanSheets)
    ? auditLinkedQianchuanSheets
    : [];
  const auditLinkedQianchuanSheet =
    auditLinkedSheets.length === 1 ? auditLinkedSheets[0] : null;
  const existingQianchuanDataSheetId = readNumber(
    qianchuanSheet || scheduledQianchuanSheet || auditLinkedQianchuanSheet,
    "id",
    "id"
  );
  const reasons = [];
  let action = null;
  if (!liveSheet) reasons.push("live_sheet_not_found");
  if (liveSheet && !scheduleEntryId) reasons.push("schedule_entry_missing");
  if (liveSheet && !hasActualInput) reasons.push("actual_input_missing");
  if (qianchuanSheet) reasons.push("qianchuan_sheet_already_linked");
  if (!reasons.length && segmentNo > 1) {
    if (auditLinkedSheets.length > 1) {
      reasons.push("orphaned_link_audit_ambiguous");
    } else if (auditLinkedQianchuanSheet) {
      action = "restore_continuation_qianchuan_link";
    } else {
      action = "create_continuation_qianchuan_sheet";
    }
  } else if (!reasons.length && segmentNo === 1) {
    if (!scheduledQianchuanSheet) {
      reasons.push("scheduled_qianchuan_sheet_not_found");
    } else if (readNumber(scheduledQianchuanSheet, "live_data_sheet_id", "liveDataSheetId")) {
      reasons.push("scheduled_qianchuan_sheet_already_bound");
    } else {
      action = "link_primary_qianchuan_sheet";
    }
  } else if (liveSheet && segmentNo < 1) {
    reasons.push("invalid_segment_no");
  }
  return {
    liveDataSheetId,
    scheduleEntryId,
    segmentNo,
    businessDate: dateText(liveSheet?.business_date ?? liveSheet?.businessDate),
    range: {
      startMinute: readNumber(liveSheet, "start_minute", "startMinute"),
      endMinute: readNumber(liveSheet, "end_minute", "endMinute"),
    },
    existingQianchuanDataSheetId,
    auditLinkedQianchuanDataSheetIds: auditLinkedSheets.map((sheet) =>
      readNumber(sheet, "id", "id")
    ),
    action,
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
  const segmentNo = readNumber(liveSheet, "segment_no", "segmentNo", 1);
  const scheduleEntryId = readNumber(liveSheet, "schedule_entry_id", "scheduleEntryId");
  const scheduledQianchuanSheet =
    liveSheet &&
    !qianchuanSheet &&
    segmentNo === 1 &&
    scheduleEntryId &&
    typeof qianchuanRepository.getByScheduleEntryId === "function"
      ? await qianchuanRepository.getByScheduleEntryId(scheduleEntryId)
      : null;
  const auditLinkedQianchuanSheets =
    liveSheet &&
    !qianchuanSheet &&
    typeof qianchuanRepository.listUnboundByLiveDataSheetLinkAudit === "function"
      ? await qianchuanRepository.listUnboundByLiveDataSheetLinkAudit(liveDataSheetId)
      : [];
  return buildRepairPlan({
    liveSheet,
    qianchuanSheet,
    scheduledQianchuanSheet,
    auditLinkedQianchuanSheets,
  });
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
    const segmentNo = readNumber(liveSheet, "segment_no", "segmentNo", 1);
    const scheduleEntryId = readNumber(liveSheet, "schedule_entry_id", "scheduleEntryId");
    const scheduledQianchuanSheet =
      liveSheet &&
      !qianchuanSheet &&
      segmentNo === 1 &&
      scheduleEntryId &&
      typeof transactionQianchuanRepository.getByScheduleEntryIdForUpdate === "function"
        ? await transactionQianchuanRepository.getByScheduleEntryIdForUpdate(scheduleEntryId)
        : null;
    const auditLinkedQianchuanSheets =
      liveSheet &&
      !qianchuanSheet &&
      typeof transactionQianchuanRepository.listUnboundByLiveDataSheetLinkAuditForUpdate === "function"
        ? await transactionQianchuanRepository.listUnboundByLiveDataSheetLinkAuditForUpdate(
            liveDataSheetId
          )
        : [];
    const plan = buildRepairPlan({
      liveSheet,
      qianchuanSheet,
      scheduledQianchuanSheet,
      auditLinkedQianchuanSheets,
    });
    if (!plan.canApply) {
      throw new Error(`千川直播关联恢复条件不满足: ${plan.reasons.join(", ")}`);
    }
    let repaired;
    if (plan.action === "create_continuation_qianchuan_sheet") {
      repaired = await qianchuanService.createForLiveActualSegment({ client, liveSheet });
    } else if (plan.action === "restore_continuation_qianchuan_link") {
      const restored = await transactionQianchuanRepository.bindLiveDataSheet({
        qianchuanDataSheetId: auditLinkedQianchuanSheets[0].id,
        liveDataSheetId,
        reason: "按历史关联审计恢复实际直播续播绑定",
      });
      if (restored.status !== "bound" || !restored.sheet) {
        throw new Error(`千川直播关联审计恢复失败: ${restored.status}`);
      }
      repaired = await qianchuanService.syncFromLiveDataSheet({
        client,
        liveSheet,
        linkedSheet: restored.sheet,
        activeRepository: transactionQianchuanRepository,
      });
    } else {
      repaired = await qianchuanService.syncFromLiveDataSheet({ client, liveSheet });
    }
    if (!repaired) throw new Error("千川直播关联恢复未返回目标数据单");
    return {
      ...plan,
      applied: true,
      qianchuanDataSheetId: Number(repaired.id),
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
