const { withTransaction } = require("../db/repositories/transaction");
const { dayLockKey } = require("../db/repositories/schedule-mutation-repository");
const {
  dateText,
  isScheduleContextOverridden,
  normalizeDate,
  scheduleContextChanged,
  scheduleSnapshot: createScheduleSnapshot,
} = require("./sheet-workflow");
const { classifySheetFact } = require("./sheet-fact-classifier");

const PROJECTION_TYPE = "data_sheets";
const FACTUAL_CONFLICT_CODE = "SHEET_PROJECTION_FACTUAL_CONFLICT";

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
    // 排班只更新基础场次；后续续播是实际数据，不允许投影覆盖。
    if (!id || segmentNo !== 1) continue;
    result.set(id, row);
  }
  return result;
}

function isWaitingWithoutActualInput(row = {}) {
  const occurrenceState = String(
    row.occurrence_state ?? row.occurrenceState ?? "waiting"
  );
  return occurrenceState === "waiting" && !Boolean(
    row.has_actual_input ?? row.hasActualInput
  );
}


function shouldArchiveDeletedScheduleSheet(row = {}, activeScheduleIds = new Set()) {
  const id = scheduleEntryId(row);
  return Boolean(
    (id && !activeScheduleIds.has(id)) ||
    (id === null && isWaitingWithoutActualInput(row))
  );
}
function taskIdentityMatches(task, { generation, claimToken }) {
  return (
    task &&
    String(task.status) === "claimed" &&
    Number(task.generation) === Number(generation) &&
    String(task.claim_token || "") === String(claimToken || "")
  );
}

function qianchuanSnapshotFromSchedule(
  scheduleSnapshot = {},
  { liveDataSheetId = null } = {}
) {
  return {
    // 千川指标与实际上下文独立；此处仅用排班快照创建其自身预填上下文，
    // 再以 live_data_sheet_id 关联到对应的实际直播单。
    // 千川只通过 live_data_sheet_id 绑定；排班号仅留在父直播单作追溯。
    schedule_entry_id: null,
    live_data_sheet_id: normalizedId(liveDataSheetId),
    room_id: normalizedId(scheduleSnapshot.room_id ?? scheduleSnapshot.roomId),
    room_name_snapshot: String(
      scheduleSnapshot.room_name_snapshot ?? scheduleSnapshot.roomNameSnapshot ?? scheduleSnapshot.room_name ?? scheduleSnapshot.roomName ?? ""
    ),
    business_date: dateText(scheduleSnapshot.business_date ?? scheduleSnapshot.businessDate),
    room_name: String(scheduleSnapshot.room_name ?? scheduleSnapshot.roomName ?? ""),
    host_name: String(scheduleSnapshot.host_name ?? scheduleSnapshot.hostName ?? ""),
    account_name: String(scheduleSnapshot.account_name ?? scheduleSnapshot.accountName ?? ""),
    operator_name: String(scheduleSnapshot.operator_name ?? scheduleSnapshot.operatorName ?? ""),
    start_minute: Number(scheduleSnapshot.start_minute ?? scheduleSnapshot.startMinute),
    end_minute: Number(scheduleSnapshot.end_minute ?? scheduleSnapshot.endMinute),
    schedule_context: scheduleSnapshot.schedule_context ?? scheduleSnapshot.scheduleContext ?? {},
    actual_context: {},
    schedule_revision: Number(
      scheduleSnapshot.schedule_revision ?? scheduleSnapshot.scheduleRevision ?? 0
    ),
    schedule_fingerprint:
      scheduleSnapshot.schedule_fingerprint ?? scheduleSnapshot.scheduleFingerprint ?? "",
  };
}

function qianchuanSnapshotFromLiveDataSheet(liveSheet = {}) {
  return {
    schedule_entry_id: null,
    live_data_sheet_id: normalizedId(liveSheet.id),
    room_id: normalizedId(liveSheet.room_id),
    room_name_snapshot: String(liveSheet.room_name_snapshot || liveSheet.room_name || ""),
    business_date: dateText(liveSheet.business_date),
    room_name: String(liveSheet.room_name || ""),
    host_name: String(liveSheet.host_name || ""),
    account_name: String(liveSheet.account_name || ""),
    operator_name: String(liveSheet.operator_name || ""),
    start_minute: Number(liveSheet.start_minute),
    end_minute: Number(liveSheet.end_minute),
    schedule_context: liveSheet.schedule_context || {},
    actual_context: liveSheet.actual_context || {},
    schedule_revision: Number(liveSheet.source_schedule_revision || 0),
    schedule_fingerprint: liveSheet.source_schedule_fingerprint || "",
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

function resolveScheduleProjectionChange({ snapshot, existing }) {
  if (!existing) return { snapshot, existing: null, operation: "create" };

  const scheduleIdentityChanged =
    isWaitingWithoutActualInput(existing) &&
    !isScheduleContextOverridden(existing) &&
    normalizedId(existing.actual_streamer_id ?? existing.actualStreamerId) !==
      normalizedId(snapshot.streamer_id ?? snapshot.streamerId);
  const liveChanged = scheduleIdentityChanged || scheduleContextChanged(existing, snapshot, {
    compareScheduleNotes: true,
  });
  if (!liveChanged) {
    return { snapshot, existing, operation: "none" };
  }

  const facts = [];
  const liveFact = classifySheetFact(existing);
  if (liveFact.isFactual) {
    facts.push(preservedFactItem("live", existing, liveFact.signals));
  }
  if (facts.length) {
    return {
      snapshot,
      existing,
      operation: "preserve",
      preserved: {
        scheduleEntryId: scheduleEntryId(existing),
        liveSheetId: Number(existing.id),
        facts,
      },
    };
  }

  return {
    snapshot,
    existing,
    operation: isWaitingWithoutActualInput(existing) && liveChanged ? "update" : "none",
  };
}

function conflictItem({ domain, sheet, signals }) {
  return {
    domain,
    sheetId: Number(sheet.id),
    revision: Number(sheet.revision || 1),
    scheduleEntryId: scheduleEntryId(sheet),
    signals,
  };
}

function projectionError(message, { status = 409, code, details = null } = {}) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  if (details) error.details = details;
  return error;
}

function objectValue(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function revisionMap(value, fieldName) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw projectionError(`${fieldName}缺失，请刷新后重试`, {
      code: "SHEET_PROJECTION_RESOLUTION_STALE",
    });
  }
  const result = new Map();
  for (const [idText, revisionValue] of Object.entries(value)) {
    const id = normalizedId(idText);
    const revision = Number(revisionValue);
    if (!id || !Number.isSafeInteger(revision) || revision < 1) {
      throw projectionError(`${fieldName}无效，请刷新后重试`, {
        code: "SHEET_PROJECTION_RESOLUTION_STALE",
      });
    }
    result.set(id, revision);
  }
  return result;
}

function parseTaskDetails(value) {
  if (!value) return {};
  if (typeof value === "string") {
    try {
      return objectValue(JSON.parse(value));
    } catch {
      return {};
    }
  }
  return objectValue(value);
}

function assertRevisionMapMatches(rows, expected, fieldName) {
  const ids = [...new Set(rows.map((row) => normalizedId(row.id)).filter(Boolean))].sort(
    (left, right) => left - right
  );
  if (expected.size !== ids.length || ids.some((id) => !expected.has(id))) {
    throw projectionError(`${fieldName}已变化，请刷新后重试`, {
      code: "SHEET_PROJECTION_RESOLUTION_STALE",
    });
  }
  for (const row of rows) {
    const id = normalizedId(row.id);
    if (expected.get(id) !== Number(row.revision || 1)) {
      throw projectionError(`${fieldName}已变化，请刷新后重试`, {
        code: "SHEET_PROJECTION_RESOLUTION_STALE",
        details: { sheetId: id, actualRevision: Number(row.revision || 1) },
      });
    }
  }
}

async function loadResolutionRows(client, scheduleIds) {
  const liveResult = await client.query(
    `
      SELECT *
      FROM live_data_sheets
      WHERE schedule_entry_id = ANY($1::bigint[])
      ORDER BY id
      FOR UPDATE
    `,
    [scheduleIds]
  );
  const liveRows = liveResult.rows;
  const qianResult = await client.query(
    `
      SELECT *
      FROM qianchuan_data_sheets
      WHERE schedule_entry_id = ANY($1::bigint[])
      ORDER BY id
      FOR UPDATE
    `,
    [scheduleIds]
  );
  return { liveRows, qianchuanRows: qianResult.rows };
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

async function listQianchuanRowsForProjection(client, businessDate, liveDataSheetIds) {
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
    [businessDate, liveDataSheetIds]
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

async function blockTaskForConflict(client, task, conflicts) {
  const details = { conflicts };
  const result = await client.query(
    `
      UPDATE schedule_projection_tasks
      SET status = 'blocked',
          last_error = '排班变更会覆盖已存在的数据事实',
          last_error_code = $5,
          last_error_details = $6::jsonb,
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
    [
      task.business_date,
      task.projection_type,
      task.generation,
      task.claim_token,
      FACTUAL_CONFLICT_CODE,
      JSON.stringify(details),
    ]
  );
  return result.rows[0] ? { status: "blocked", code: FACTUAL_CONFLICT_CODE, details } : { status: "stale" };
}

async function archiveDeletedScheduleSheets(client, rows, activeScheduleIds) {
  const ids = rows
    .filter((row) => shouldArchiveDeletedScheduleSheet(row, activeScheduleIds))
    .map((row) => Number(row.id));
  if (!ids.length) return { live: 0, qianchuan: 0 };
  const result = await client.query(
    `
      UPDATE live_data_sheets
      SET status = 'not_started',
          occurrence_state = 'not_started',
          not_started_reason = '对应排班已删除，数据单仅保留历史核对',
          error_message = NULL,
          updated_at = NOW(),
          revision = revision + 1
      WHERE id = ANY($1::bigint[])
        AND occurrence_state <> 'not_started'
      RETURNING id
    `,
    [ids]
  );
  const liveIds = ids;
  const qianchuan = await client.query(
    `
      UPDATE qianchuan_data_sheets
      SET status = 'not_started',
          error_message = NULL,
          updated_at = NOW(),
          revision = revision + 1
      WHERE live_data_sheet_id = ANY($1::bigint[])
        AND status <> 'not_started'
      RETURNING id
    `,
    [liveIds]
  );
  return { live: result.rowCount, qianchuan: qianchuan.rowCount };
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
    async preserveFactsAndReproject({
      businessDate,
      projectionType = PROJECTION_TYPE,
      generation,
      scheduleRevisions,
      sheetRevisions,
    } = {}) {
      if (projectionType !== PROJECTION_TYPE) {
        throw projectionError("数据单投影类型无效", {
          status: 400,
          code: "SHEET_PROJECTION_RESOLUTION_INVALID",
        });
      }
      const date = normalizeDate(businessDate);
      const expectedGeneration = Number(generation);
      if (!Number.isSafeInteger(expectedGeneration) || expectedGeneration < 1) {
        throw projectionError("冲突投影版本缺失，请刷新后重试", {
          code: "SHEET_PROJECTION_RESOLUTION_STALE",
        });
      }
      const expectedScheduleRevisions = revisionMap(scheduleRevisions, "当前排班 revision");
      const expectedLiveRevisions = revisionMap(
        objectValue(sheetRevisions).live,
        "直播数据单 revision"
      );
      const expectedQianchuanRevisions = revisionMap(
        objectValue(sheetRevisions).qianchuan,
        "千川数据单 revision"
      );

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
        if (
          !task ||
          String(task.status) !== "blocked" ||
          Number(task.generation) !== expectedGeneration ||
          String(task.last_error_code || "") !== FACTUAL_CONFLICT_CODE
        ) {
          throw projectionError("投影冲突状态已变化，请刷新后重试", {
            code: "SHEET_PROJECTION_RESOLUTION_STALE",
          });
        }

        const conflicts = parseTaskDetails(task.last_error_details).conflicts;
        if (!Array.isArray(conflicts) || !conflicts.length) {
          throw projectionError("投影冲突上下文缺失，不能解除", {
            code: "SHEET_PROJECTION_RESOLUTION_INVALID",
          });
        }
        const scheduleIds = [
          ...new Set(conflicts.map((item) => normalizedId(item.scheduleEntryId)).filter(Boolean)),
        ].sort((left, right) => left - right);
        if (!scheduleIds.length) {
          throw projectionError("投影冲突缺少排班身份，不能解除", {
            code: "SHEET_PROJECTION_RESOLUTION_INVALID",
          });
        }
        const scheduleResult = await client.query(
          `
            SELECT id, revision
            FROM schedule_entries
            WHERE schedule_date = $1::date
              AND id = ANY($2::bigint[])
            ORDER BY id
            FOR UPDATE
          `,
          [date, scheduleIds]
        );
        assertRevisionMapMatches(
          scheduleResult.rows,
          expectedScheduleRevisions,
          "当前排班"
        );

        const { liveRows, qianchuanRows } = await loadResolutionRows(client, scheduleIds);
        if (!liveRows.length) {
          throw projectionError("冲突数据单已变化，请刷新后重试", {
            code: "SHEET_PROJECTION_RESOLUTION_STALE",
          });
        }
        assertRevisionMapMatches(liveRows, expectedLiveRevisions, "直播数据单");
        assertRevisionMapMatches(qianchuanRows, expectedQianchuanRevisions, "千川数据单");

        // 实际数据单仍保留排班关联作追溯；解除投影阻断只允许重新排队，
        // 不能把既有实际事实改成没有来源的孤儿记录。
        const preservedLiveSheetIds = liveRows.map((row) => Number(row.id));
        const requeued = await client.query(
          `
            UPDATE schedule_projection_tasks
            SET status = 'pending',
                generation = generation + 1,
                attempt_count = 0,
                last_error = NULL,
                last_error_code = NULL,
                last_error_details = NULL,
                next_attempt_at = NOW(),
                claim_token = NULL,
                lease_until = NULL,
                updated_at = NOW()
            WHERE business_date = $1::date
              AND projection_type = $2
              AND generation = $3
              AND status = 'blocked'
              AND last_error_code = $4
            RETURNING *
          `,
          [date, PROJECTION_TYPE, expectedGeneration, FACTUAL_CONFLICT_CODE]
        );
        if (!requeued.rows[0]) {
          throw projectionError("投影冲突状态已变化，请刷新后重试", {
            code: "SHEET_PROJECTION_RESOLUTION_STALE",
          });
        }
        return {
          ...requeued.rows[0],
          archivedLiveSheetIds: [],
          preservedLiveSheetIds,
          preservedQianchuanSheetIds: qianchuanRows.map((row) => Number(row.id)),
        };
      });
    },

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
          liveRows.map((row) => Number(row.id)).filter(Number.isSafeInteger)
        );
        const qianByLiveSheetId = new Map(
          qianRows
            .map((row) => [Number(row.live_data_sheet_id), row])
            .filter(([id]) => id)
        );

        const changes = [];
        const preserved = [];
        for (const scheduleRow of scheduleRows) {
          const snapshot = createScheduleSnapshot(scheduleRow, { includeScheduleNotes: true });
          const existing = liveByScheduleId.get(snapshot.schedule_entry_id) || null;
          const change = resolveScheduleProjectionChange({
            snapshot,
            existing,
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
            if (created) {
              createdLive.push(created);
              liveByScheduleId.set(change.snapshot.schedule_entry_id, created);
            }
            continue;
          }
          if (change.operation === "update") {
            const updated = await liveRepository.updateFromSchedule(change.existing.id, change.snapshot);
            if (updated) {
              updatedLive.push(updated);
              liveByScheduleId.set(change.snapshot.schedule_entry_id, updated);
            }
          }
        }

        const createdQianchuan = [];
        for (const change of changes) {
          if (change.operation === "preserve") continue;
          const liveSheet = liveByScheduleId.get(change.snapshot.schedule_entry_id) || change.existing;
          const existing = qianByLiveSheetId.get(Number(liveSheet?.id)) || null;
          if (!liveSheet) continue;
          const qianSnapshot = qianchuanSnapshotFromLiveDataSheet(liveSheet);
          if (!existing) {
            const created = await qianRepository.createFromSchedule(qianSnapshot);
            if (created) {
              createdQianchuan.push(created);
              qianByLiveSheetId.set(Number(liveSheet.id), created);
            }
            continue;
          }
          // 父直播单是共享场次上下文的唯一来源；同步绝不写入千川自身指标或版本。
          if (typeof qianRepository.syncLiveDataSheetContext === "function") {
            await qianRepository.syncLiveDataSheetContext(existing.id, {
              business_date: qianSnapshot.business_date,
              room_id: qianSnapshot.room_id,
              room_name: qianSnapshot.room_name,
              host_name: qianSnapshot.host_name,
              account_name: qianSnapshot.account_name,
              operator_name: qianSnapshot.operator_name,
              start_minute: qianSnapshot.start_minute,
              end_minute: qianSnapshot.end_minute,
              actual_context: qianSnapshot.actual_context,
            });
          }
        }

        const liveContinuations = 0;
        const qianchuanContinuations = 0;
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
  FACTUAL_CONFLICT_CODE,
  PROJECTION_TYPE,
  createSheetDayProjection,
  projectionBaselineByScheduleId,
  isWaitingWithoutActualInput,
  qianchuanSnapshotFromSchedule,
  qianchuanSnapshotFromLiveDataSheet,
  resolveScheduleProjectionChange,
  taskIdentityMatches,
  shouldArchiveDeletedScheduleSheet,
};
