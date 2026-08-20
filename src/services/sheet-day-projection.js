const { withTransaction } = require("../db/repositories/transaction");
const { dayLockKey } = require("../db/repositories/schedule-mutation-repository");
const {
  dateText,
  findAutomaticPredecessor,
  normalizeDate,
  scheduleContextChanged,
  scheduleSnapshot: createScheduleSnapshot,
} = require("./sheet-workflow");
const { classifySheetFact } = require("./sheet-fact-classifier");

const PROJECTION_TYPE = "data_sheets";

function normalizedId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function scheduleEntryId(row = {}) {
  return normalizedId(row.schedule_entry_id ?? row.scheduleEntryId);
}

function projectionBaselineByScheduleId(rows = []) {
  const result = new Map();
  for (const row of rows) {
    const id = scheduleEntryId(row);
    const segmentNo = Number(row.segment_no ?? row.segmentNo ?? 1);
    // 排班只能创建和更新第 1 段计划基线。后续段是实际续播，
    // 即使仍关联同一排班，也不允许投影把它当作可覆盖的计划数据。
    if (!id || segmentNo !== 1) continue;
    result.set(id, row);
  }
  return result;
}

function taskIdentityMatches(task, { generation, claimToken }) {
  return (
    task &&
    String(task.status) === "claimed" &&
    Number(task.generation) === Number(generation) &&
    String(task.claim_token || "") === String(claimToken || "")
  );
}

function qianchuanSnapshotFromLive(sheet = {}) {
  return {
    schedule_entry_id: scheduleEntryId(sheet),
    live_data_sheet_id: normalizedId(sheet.id),
    room_id: normalizedId(sheet.room_id ?? sheet.roomId),
    room_name_snapshot: String(
      sheet.room_name_snapshot ?? sheet.roomNameSnapshot ?? sheet.room_name ?? sheet.roomName ?? ""
    ),
    business_date: dateText(sheet.business_date ?? sheet.businessDate),
    room_name: String(sheet.room_name ?? sheet.roomName ?? ""),
    host_name: String(sheet.host_name ?? sheet.hostName ?? ""),
    account_name: String(sheet.account_name ?? sheet.accountName ?? ""),
    operator_name: String(sheet.operator_name ?? sheet.operatorName ?? ""),
    start_minute: Number(sheet.start_minute ?? sheet.startMinute),
    end_minute: Number(sheet.end_minute ?? sheet.endMinute),
    schedule_context: sheet.schedule_context ?? sheet.scheduleContext ?? {},
    actual_context: {},
    schedule_revision: Number(
      sheet.source_schedule_revision ?? sheet.sourceScheduleRevision ?? 0
    ),
    schedule_fingerprint:
      sheet.source_schedule_fingerprint ?? sheet.sourceScheduleFingerprint ?? "",
  };
}

function preservedFactItem(domain, sheet, signals) {
  return {
    domain,
    sheetId: Number(sheet.id),
    scheduleEntryId: scheduleEntryId(sheet),
    signals,
  };
}

// 排班只拥有数据单的计划快照。任何已录入事实的基础单或千川单都冻结这对
// 数据单；本条排班不更新，但同一天其他排班仍会继续投影。
function resolveScheduleProjectionChange({ snapshot, existing, qianchuan = null }) {
  if (!existing) return { snapshot, existing: null, operation: "create" };

  const liveChanged = scheduleContextChanged(existing, snapshot, {
    compareScheduleNotes: true,
  });
  const qianchuanSnapshot = qianchuanSnapshotFromLive(existing);
  const qianchuanChanged = Boolean(
    qianchuan && scheduleContextChanged(qianchuan, qianchuanSnapshot)
  );
  if (!liveChanged && !qianchuanChanged) {
    return { snapshot, existing, operation: "none" };
  }

  const facts = [];
  const liveFact = classifySheetFact(existing);
  if (liveFact.isFactual) {
    facts.push(preservedFactItem("live", existing, liveFact.signals));
  }
  if (qianchuan) {
    const qianchuanFact = classifySheetFact(qianchuan);
    if (qianchuanFact.isFactual) {
      facts.push(preservedFactItem("qianchuan", qianchuan, qianchuanFact.signals));
    }
  }
  if (facts.length) {
    return {
      snapshot,
      existing,
      operation: "preserve",
      preserved: {
        scheduleEntryId: scheduleEntryId(existing),
        liveSheetId: Number(existing.id),
        qianchuanSheetId: qianchuan ? Number(qianchuan.id) : null,
        facts,
      },
    };
  }

  return { snapshot, existing, operation: liveChanged ? "update" : "none" };
}

async function lockContinuityScopes(client, businessDate) {
  const result = await client.query(
    `
      SELECT room_id, business_date
      FROM live_data_sheets
      WHERE business_date >= ($1::date - INTERVAL '1 day')::date
        AND business_date <= $1::date
      UNION
      SELECT room_id, schedule_date AS business_date
      FROM schedule_entries
      WHERE schedule_date = $1::date
        AND cancelled_at IS NULL
    `,
    [businessDate]
  );
  const scopes = new Map();
  for (const row of result.rows) {
    const roomId = normalizedId(row.room_id);
    const date = dateText(row.business_date);
    if (!roomId || !date) continue;
    scopes.set(`${roomId}:${date}`, { roomId, businessDate: date });
  }
  for (const scope of [...scopes.values()].sort(
    (left, right) => left.roomId - right.roomId || left.businessDate.localeCompare(right.businessDate)
  )) {
    await client.query(
      "SELECT pg_advisory_xact_lock($1::integer, $2::integer)",
      [scope.roomId, dayLockKey(scope.businessDate)]
    );
  }
}

async function listLiveRowsForProjection(client, businessDate) {
  const scheduleRows = await client.query(
    `
      SELECT id
      FROM schedule_entries
      WHERE schedule_date = $1::date
        AND cancelled_at IS NULL
    `,
    [businessDate]
  );
  const scheduleIds = scheduleRows.rows.map((row) => Number(row.id));
  const result = await client.query(
    `
      SELECT
        sheet.*,
        EXISTS (
          SELECT 1 FROM sheet_metric_versions AS version
          WHERE version.live_data_sheet_id = sheet.id
        )::int AS metric_version_count,
        EXISTS (
          SELECT 1 FROM sheet_input_versions AS input
          WHERE input.live_data_sheet_id = sheet.id
        )::int AS input_version_count
      FROM live_data_sheets AS sheet
      WHERE sheet.business_date = $1::date
        OR (
          cardinality($2::bigint[]) > 0
          AND sheet.schedule_entry_id = ANY($2::bigint[])
        )
      ORDER BY sheet.id
      FOR UPDATE OF sheet
    `,
    [businessDate, scheduleIds]
  );
  return result.rows;
}

async function listQianchuanRowsForProjection(client, businessDate, liveSheetIds) {
  const result = await client.query(
    `
      SELECT
        sheet.*,
        EXISTS (
          SELECT 1 FROM sheet_metric_versions AS version
          WHERE version.qianchuan_data_sheet_id = sheet.id
        )::int AS metric_version_count,
        EXISTS (
          SELECT 1 FROM sheet_input_versions AS input
          WHERE input.qianchuan_data_sheet_id = sheet.id
        )::int AS input_version_count,
        EXISTS (
          SELECT 1 FROM qianchuan_material_batches AS batch
          WHERE batch.qianchuan_data_sheet_id = sheet.id
        )::int AS material_batch_count
      FROM qianchuan_data_sheets AS sheet
      WHERE sheet.business_date = $1::date
        OR (
          cardinality($2::bigint[]) > 0
          AND sheet.live_data_sheet_id = ANY($2::bigint[])
        )
      ORDER BY sheet.id
      FOR UPDATE OF sheet
    `,
    [businessDate, liveSheetIds]
  );
  return result.rows;
}

async function loadExistingScheduleIds(client, rows) {
  const ids = [...new Set(rows.map(scheduleEntryId).filter(Boolean))];
  if (!ids.length) return new Set();
  const result = await client.query(
    `
      SELECT id
      FROM schedule_entries
      WHERE id = ANY($1::bigint[])
        AND cancelled_at IS NULL
    `,
    [ids]
  );
  return new Set(result.rows.map((row) => Number(row.id)));
}

async function markTaskSucceeded(client, task) {
  const result = await client.query(
    `
      UPDATE schedule_projection_tasks
      SET status = 'succeeded',
          last_error = NULL,
          last_error_code = NULL,
          last_error_details = NULL,
          next_attempt_at = NULL,
          claim_token = NULL,
          lease_until = NULL,
          updated_at = NOW()
      WHERE business_date = $1::date
        AND projection_type = $2
        AND generation = $3
        AND status = 'claimed'
        AND claim_token = $4::uuid
      RETURNING *
    `,
    [task.business_date, task.projection_type, task.generation, task.claim_token]
  );
  return result.rows[0] || null;
}

async function archiveDeletedScheduleSheets(client, rows, activeScheduleIds) {
  const ids = rows
    .filter((row) => {
      const id = scheduleEntryId(row);
      return id && !activeScheduleIds.has(id);
    })
    .map((row) => Number(row.id));
  if (!ids.length) return 0;
  const result = await client.query(
    `
      UPDATE live_data_sheets
      SET schedule_entry_id = NULL,
          updated_at = NOW(),
          revision = revision + 1
      WHERE id = ANY($1::bigint[])
      RETURNING id
    `,
    [ids]
  );
  return result.rowCount;
}

async function updateNewAutomaticContinuations(client, tableName, createdRows, businessDate) {
  if (!createdRows.length) return 0;
  const result = await client.query(
    `
      SELECT *
      FROM ${tableName}
      WHERE business_date >= ($1::date - INTERVAL '1 day')::date
        AND business_date <= $1::date
      ORDER BY business_date, start_minute, room_name, id
    `,
    [businessDate]
  );
  let updated = 0;
  for (const row of createdRows) {
    const predecessor = findAutomaticPredecessor(row, result.rows);
    if (!predecessor) continue;
    const change = await client.query(
      `
        UPDATE ${tableName}
        SET predecessor_sheet_id = $1,
            updated_at = NOW(),
            revision = revision + 1
        WHERE id = $2
          AND continuation_mode = 'auto'
      `,
      [predecessor.id, row.id]
    );
    updated += change.rowCount;
  }
  return updated;
}

function createSheetDayProjection({
  pool,
  liveDataSheetRepository,
  qianchuanDataSheetRepository,
}) {
  if (!pool) throw new Error("sheet day projection requires pool");
  if (!liveDataSheetRepository?.withClient || !qianchuanDataSheetRepository?.withClient) {
    throw new Error("sheet day projection requires transactional data sheet repositories");
  }

  return {
    async projectDay({ businessDate, projectionType = PROJECTION_TYPE, generation, claimToken } = {}) {
      if (projectionType !== PROJECTION_TYPE) {
        throw new Error("sheet day projection requires data_sheets projectionType");
      }
      const date = normalizeDate(businessDate);
      return withTransaction(pool, async (client) => {
        await lockContinuityScopes(client, date);
        const taskResult = await client.query(
          `
            SELECT *
            FROM schedule_projection_tasks
            WHERE business_date = $1::date
              AND projection_type = $2
            FOR UPDATE
          `,
          [date, PROJECTION_TYPE]
        );
        const task = taskResult.rows[0] || null;
        if (!taskIdentityMatches(task, { generation, claimToken })) return { status: "stale" };

        const scheduleResult = await client.query(
          `
            SELECT *
            FROM schedule_entries
            WHERE schedule_date = $1::date
              AND cancelled_at IS NULL
            ORDER BY room_id, start_minute, id
          `,
          [date]
        );
        const scheduleRows = scheduleResult.rows;
        const liveRows = await listLiveRowsForProjection(client, date);
        const liveByScheduleId = projectionBaselineByScheduleId(liveRows);
        const qianRows = await listQianchuanRowsForProjection(
          client,
          date,
          liveRows.map((row) => Number(row.id))
        );
        const qianByLiveId = new Map(
          qianRows
            .map((row) => [normalizedId(row.live_data_sheet_id), row])
            .filter(([id]) => id)
        );

        const changes = [];
        const preserved = [];
        for (const scheduleRow of scheduleRows) {
          const snapshot = createScheduleSnapshot(scheduleRow, { includeScheduleNotes: true });
          const existing = liveByScheduleId.get(snapshot.schedule_entry_id) || null;
          const qian = existing ? qianByLiveId.get(Number(existing.id)) || null : null;
          const change = resolveScheduleProjectionChange({
            snapshot,
            existing,
            qianchuan: qian,
          });
          changes.push(change);
          if (change.preserved) preserved.push(change.preserved);
        }

        const activeScheduleIds = await loadExistingScheduleIds(client, liveRows);
        const archived = await archiveDeletedScheduleSheets(client, liveRows, activeScheduleIds);
        const liveRepository = liveDataSheetRepository.withClient(client);
        const qianRepository = qianchuanDataSheetRepository.withClient(client);
        const createdLive = [];
        const updatedLive = [];
        for (const change of changes) {
          if (change.operation === "create") {
            const created = await liveRepository.createFromSchedule(change.snapshot);
            if (created) createdLive.push(created);
            continue;
          }
          if (change.operation === "update") {
            const updated = await liveRepository.updateFromSchedule(change.existing.id, change.snapshot);
            if (updated) updatedLive.push(updated);
          }
        }

        const createdQianchuan = [];
        for (const liveSheet of [...createdLive, ...updatedLive, ...changes.filter((item) => item.operation === "none").map((item) => item.existing)]) {
          if (!liveSheet) continue;
          const qianSnapshot = qianchuanSnapshotFromLive(liveSheet);
          const existing = qianByLiveId.get(Number(liveSheet.id)) || null;
          if (!existing) {
            const created = await qianRepository.createFromSchedule(qianSnapshot);
            if (created) createdQianchuan.push(created);
            continue;
          }
          if (scheduleContextChanged(existing, qianSnapshot)) {
            await qianRepository.updateFromSchedule(existing.id, qianSnapshot);
          }
        }

        const liveContinuations = await updateNewAutomaticContinuations(
          client,
          "live_data_sheets",
          createdLive,
          date
        );
        const qianchuanContinuations = await updateNewAutomaticContinuations(
          client,
          "qianchuan_data_sheets",
          createdQianchuan,
          date
        );
        const completed = await markTaskSucceeded(client, task);
        if (!completed) return { status: "stale" };
        return {
          status: "succeeded",
          createdLive: createdLive.length,
          updatedLive: updatedLive.length,
          createdQianchuan: createdQianchuan.length,
          archived,
          preserved,
          liveContinuations,
          qianchuanContinuations,
        };
      });
    },
  };
}

module.exports = {
  PROJECTION_TYPE,
  createSheetDayProjection,
  projectionBaselineByScheduleId,
  qianchuanSnapshotFromLive,
  resolveScheduleProjectionChange,
  taskIdentityMatches,
};
