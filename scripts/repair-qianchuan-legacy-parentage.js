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

const STAGES = new Set(["migrate-deterministic", "create-missing"]);

function readOption(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? String(process.argv[index + 1] || "").trim() : "";
}

function readLimit() {
  const value = Number(readOption("--limit") || 1000);
  if (!Number.isSafeInteger(value) || value < 1 || value > 1000) {
    throw new Error("--limit 必须是 1 至 1000 的整数");
  }
  return value;
}

function readStage() {
  const stage = readOption("--stage");
  if (!STAGES.has(stage)) {
    throw new Error("--stage 只能是 migrate-deterministic 或 create-missing");
  }
  return stage;
}

function readId(row, field = "id") {
  const value = Number(row?.[field]);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function isActiveLiveSheet(sheet) {
  return Boolean(sheet) &&
    String(sheet.status || "") !== "not_started" &&
    String(sheet.status || "") !== "processing" &&
    String(sheet.occurrence_state || sheet.occurrenceState || "") !== "not_started";
}

function isActiveQianchuanSheet(sheet) {
  return Boolean(sheet) &&
    String(sheet.status || "") !== "not_started" &&
    String(sheet.status || "") !== "processing";
}

function buildLegacyMigrationPlan({ qianchuanSheet, candidateLiveSheets, existingChild }) {
  const qianchuanDataSheetId = readId(qianchuanSheet);
  const candidateIds = (candidateLiveSheets || []).map((sheet) => readId(sheet)).filter(Boolean);
  const scheduleEntryId = readId(qianchuanSheet, "schedule_entry_id");
  const reasons = [];
  if (!isActiveQianchuanSheet(qianchuanSheet)) reasons.push("qianchuan_sheet_not_active");
  if (readId(qianchuanSheet, "live_data_sheet_id")) reasons.push("qianchuan_already_has_live_parent");
  if (!scheduleEntryId) reasons.push("legacy_schedule_reference_missing");
  if (!candidateIds.length) reasons.push("active_live_parent_missing");
  if (candidateIds.length > 1) reasons.push("multiple_active_live_parents");
  if (existingChild) reasons.push("live_parent_already_has_qianchuan_child");
  const canApply = reasons.length === 0;
  return {
    qianchuanDataSheetId,
    legacyScheduleEntryId: scheduleEntryId,
    candidateLiveDataSheetIds: candidateIds,
    action: canApply
      ? "migrate_legacy_child"
      : candidateIds.length > 1
        ? "manual_parent_choice_required"
        : "retain_history_read_only",
    canApply,
    reasons,
  };
}

function buildMissingChildPlan({ liveSheet, existingChild, legacyQianchuanSheets }) {
  const liveDataSheetId = readId(liveSheet);
  const legacyIds = (legacyQianchuanSheets || []).map((sheet) => readId(sheet)).filter(Boolean);
  const reasons = [];
  if (!isActiveLiveSheet(liveSheet)) reasons.push("live_sheet_not_active");
  if (existingChild) reasons.push("live_parent_already_has_qianchuan_child");
  if (legacyIds.length) reasons.push("legacy_qianchuan_candidate_exists");
  return {
    liveDataSheetId,
    action: reasons.length === 0 ? "create_missing_child" : "skip_create",
    canApply: reasons.length === 0,
    reasons,
  };
}

async function listStageTargetIds(pool, stage, limit) {
  if (stage === "migrate-deterministic") {
    const result = await pool.query(
      `
        SELECT legacy.id
        FROM qianchuan_data_sheets AS legacy
        WHERE legacy.status NOT IN ('not_started', 'processing')
          AND legacy.live_data_sheet_id IS NULL
          AND legacy.schedule_entry_id IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM live_data_sheets AS live
            WHERE live.schedule_entry_id = legacy.schedule_entry_id
              AND live.status NOT IN ('not_started', 'processing')
              AND live.occurrence_state <> 'not_started'
          )
        ORDER BY legacy.id
        LIMIT $1
      `,
      [limit]
    );
    return result.rows.map((row) => Number(row.id));
  }

  const result = await pool.query(
    `
      SELECT live.id
      FROM live_data_sheets AS live
      WHERE live.status NOT IN ('not_started', 'processing')
        AND live.occurrence_state <> 'not_started'
        AND NOT EXISTS (
          SELECT 1
          FROM qianchuan_data_sheets AS child
          WHERE child.live_data_sheet_id = live.id
        )
        AND NOT EXISTS (
          SELECT 1
          FROM qianchuan_data_sheets AS legacy
          WHERE legacy.status NOT IN ('not_started', 'processing')
            AND legacy.live_data_sheet_id IS NULL
            AND legacy.schedule_entry_id = live.schedule_entry_id
        )
      ORDER BY live.id
      LIMIT $1
    `,
    [limit]
  );
  return result.rows.map((row) => Number(row.id));
}

async function listActiveLivesForSchedule(client, scheduleEntryId) {
  if (!Number.isSafeInteger(Number(scheduleEntryId))) return [];
  const result = await client.query(
    `
      SELECT *
      FROM live_data_sheets
      WHERE schedule_entry_id = $1
        AND status NOT IN ('not_started', 'processing')
        AND occurrence_state <> 'not_started'
      ORDER BY id
      FOR UPDATE
    `,
    [scheduleEntryId]
  );
  return result.rows;
}

async function listActiveLegacyQianchuanForSchedule(client, scheduleEntryId) {
  if (!Number.isSafeInteger(Number(scheduleEntryId))) return [];
  const result = await client.query(
    `
      SELECT *
      FROM qianchuan_data_sheets
      WHERE schedule_entry_id = $1
        AND live_data_sheet_id IS NULL
        AND status NOT IN ('not_started', 'processing')
      ORDER BY id
      FOR UPDATE
    `,
    [scheduleEntryId]
  );
  return result.rows;
}

async function migrateLegacyChild({ pool, repositories, qianchuanService, qianchuanDataSheetId }) {
  return withTransaction(pool, async (client) => {
    const qianchuanRepository = repositories.qianchuan.withClient(client);
    const legacy = await qianchuanRepository.getSheetForUpdate(qianchuanDataSheetId);
    const liveCandidates = await listActiveLivesForSchedule(client, legacy?.schedule_entry_id);
    const existingChild = liveCandidates.length === 1
      ? await qianchuanRepository.getByLiveDataSheetIdForUpdate(liveCandidates[0].id)
      : null;
    const plan = buildLegacyMigrationPlan({
      qianchuanSheet: legacy,
      candidateLiveSheets: liveCandidates,
      existingChild,
    });
    if (!plan.canApply) return plan;
    const liveSheet = liveCandidates[0];
    const migrated = await qianchuanRepository.migrateLegacyScheduleChildToLive({
      qianchuanDataSheetId: legacy.id,
      liveDataSheetId: liveSheet.id,
      expectedScheduleEntryId: legacy.schedule_entry_id,
    });
    if (!migrated) {
      return { ...plan, action: "stale_or_conflicting", canApply: false, reasons: ["concurrent_change"] };
    }
    const synchronized = await qianchuanService.syncFromLiveDataSheet({
      client,
      liveSheet,
      linkedSheet: migrated,
      activeRepository: qianchuanRepository,
    });
    return {
      ...plan,
      applied: true,
      liveDataSheetId: Number(liveSheet.id),
      qianchuanDataSheetId: Number(synchronized.id),
    };
  });
}

async function createMissingChild({ pool, repositories, qianchuanService, liveDataSheetId }) {
  return withTransaction(pool, async (client) => {
    const liveRepository = repositories.live.withClient(client);
    const qianchuanRepository = repositories.qianchuan.withClient(client);
    const liveSheet = await liveRepository.getSheetForUpdate(liveDataSheetId);
    const existingChild = liveSheet
      ? await qianchuanRepository.getByLiveDataSheetIdForUpdate(liveSheet.id)
      : null;
    const legacyQianchuanSheets = await listActiveLegacyQianchuanForSchedule(
      client,
      liveSheet?.schedule_entry_id
    );
    const plan = buildMissingChildPlan({ liveSheet, existingChild, legacyQianchuanSheets });
    if (!plan.canApply) return plan;
    const created = await qianchuanService.syncFromLiveDataSheet({
      client,
      liveSheet,
      linkedSheet: null,
      activeRepository: qianchuanRepository,
    });
    return {
      ...plan,
      applied: true,
      qianchuanDataSheetId: Number(created.id),
    };
  });
}

function summarize(results) {
  return results.reduce((summary, result) => {
    const key = result.applied ? "applied" : result.action;
    summary[key] = (summary[key] || 0) + 1;
    return summary;
  }, {});
}

async function main() {
  const stage = readStage();
  const shouldApply = process.argv.includes("--apply");
  const limit = readLimit();
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const repositories = {
    live: createLiveDataSheetRepository(pool),
    qianchuan: createQianchuanDataSheetRepository(pool),
  };
  const qianchuanService = createQianchuanDataSheetService({
    pool,
    repository: repositories.qianchuan,
    scheduleRepository: {},
    versionRepository: createSheetMetricVersionRepository(pool),
  });
  try {
    const targetIds = await listStageTargetIds(pool, stage, limit);
    const runOne = stage === "migrate-deterministic"
      ? (id) => migrateLegacyChild({
          pool,
          repositories,
          qianchuanService,
          qianchuanDataSheetId: id,
        })
      : (id) => createMissingChild({
          pool,
          repositories,
          qianchuanService,
          liveDataSheetId: id,
        });
    const results = [];
    for (const id of targetIds) {
      results.push(shouldApply ? await runOne(id) : { id, dryRun: true });
    }
    console.log(JSON.stringify({
      stage,
      apply: shouldApply,
      selected: targetIds.length,
      summary: summarize(results),
      samples: results.slice(0, 25),
    }, null, 2));
    if (!shouldApply) {
      console.log("Dry run only. Add --apply after reviewing the selected count.");
    }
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
  buildLegacyMigrationPlan,
  buildMissingChildPlan,
  isActiveLiveSheet,
  isActiveQianchuanSheet,
};
