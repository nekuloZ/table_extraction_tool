const { withTransaction } = require("./transaction");
const {
  buildScheduleLockScopes,
  projectionTaskKeys,
} = require("../../domain/schedule-mutation");

function dayLockKey(businessDate) {
  const date = new Date(`${businessDate}T12:00:00Z`);
  const epoch = new Date("2000-01-01T12:00:00Z");
  return Math.round((date - epoch) / (24 * 60 * 60 * 1000));
}

function scheduleOverlapError() {
  const error = new Error("该直播间已有重叠排班");
  error.status = 409;
  error.expose = true;
  error.code = "SCHEDULE_OVERLAP";
  return error;
}

function entryParams(entry) {
  return [
    entry.scheduleDate,
    entry.roomId,
    null,
    entry.roomNameSnapshot || entry.roomName,
    entry.streamerId ?? null,
    entry.hostNameSnapshot || null,
    entry.startMinute,
    entry.endMinute,
    JSON.stringify(entry.hostNames || []),
    entry.accountName || null,
    entry.operatorName || null,
    entry.operatorHandoffMinute ?? null,
    entry.handoffOperatorName || null,
    entry.notes || null,
    entry.source || "manual",
  ];
}

async function lockEntryIds(client, entryIds = []) {
  const ids = [...new Set(entryIds.map(Number).filter(Number.isSafeInteger))].sort(
    (left, right) => left - right
  );
  for (const id of ids) {
    await client.query("SELECT pg_advisory_xact_lock($1::bigint)", [-id]);
  }
}

async function lockScheduleScopes(client, entries) {
  const scopes = buildScheduleLockScopes(entries);
  for (const scope of scopes) {
    await client.query(
      "SELECT pg_advisory_xact_lock($1::integer, $2::integer)",
      [scope.roomId, dayLockKey(scope.businessDate)]
    );
  }
}

async function loadEntriesForScope(client, entryIds = []) {
  if (!entryIds.length) return [];
  const result = await client.query(
    `
      SELECT entries.*
      FROM schedule_entries entries
      WHERE entries.id = ANY($1::bigint[])
    `,
    [entryIds]
  );
  return result.rows;
}

function createScheduleMutationRepository(pool) {
  return {
    async executeScheduleMutation(
      { entries = [], entryIds = [] } = {},
      operation
    ) {
      try {
        return await withTransaction(pool, async (client) => {
          const initialEntries = await loadEntriesForScope(client, entryIds);
          await lockEntryIds(client, entryIds);
          await lockScheduleScopes(client, [...entries, ...initialEntries]);

          const commands = {
          async getEntry(id) {
            const result = await client.query(
              `
                SELECT entries.*
                FROM schedule_entries entries
                WHERE entries.id = $1
                FOR UPDATE OF entries
              `,
              [id]
            );
            return result.rows[0] || null;
          },

          async listEntries(scheduleDate) {
            const result = await client.query(
              `
                SELECT entries.*
                FROM schedule_entries entries
                WHERE entries.schedule_date = $1
                  AND entries.cancelled_at IS NULL
                ORDER BY entries.room_id, entries.start_minute,
                  entries.end_minute, entries.id
                FOR UPDATE OF entries
              `,
              [scheduleDate]
            );
            return result.rows;
          },

          async deleteEntriesForGroup(scheduleDate, roomId) {
            const result = await client.query(
              `
                DELETE FROM schedule_entries entries
                WHERE entries.schedule_date = $1
                  AND entries.room_id = $2
                  AND entries.cancelled_at IS NULL
                RETURNING *
              `,
              [scheduleDate, roomId]
            );
            return result.rows;
          },

          async deleteEntriesForDate(scheduleDate) {
            const result = await client.query(
              `
                DELETE FROM schedule_entries
                WHERE schedule_date = $1
                  AND cancelled_at IS NULL
                RETURNING *
              `,
              [scheduleDate]
            );
            return result.rows;
          },

          async findOverlap(entry, excludeId = null) {
            const result = await client.query(
              `
                SELECT entries.id
                FROM schedule_entries entries
                WHERE entries.room_id = $1
                  AND entries.schedule_date = $2
                  AND entries.cancelled_at IS NULL
                  AND entries.start_minute < $3
                  AND entries.end_minute > $4
                  AND ($5::bigint IS NULL OR entries.id <> $5)
                LIMIT 1
                FOR UPDATE OF entries
              `,
              [
                entry.roomId,
                entry.scheduleDate,
                entry.endMinute,
                entry.startMinute,
                excludeId,
              ]
            );
            return result.rows[0] || null;
          },

          async createEntry(entry) {
            const result = await client.query(
              `
                INSERT INTO schedule_entries (
                  schedule_date, room_id, room_name, room_name_snapshot,
                  streamer_id, host_name_snapshot,
                  start_minute, end_minute, host_names, account_name,
                  operator_name, operator_handoff_minute, handoff_operator_name,
                  notes, source
                )
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
                RETURNING *
              `,
              entryParams(entry)
            );
            return result.rows[0] || null;
          },

          async updateEntry(id, entry, expectedRevision) {
            const result = await client.query(
              `
                UPDATE schedule_entries
                SET
                  schedule_date = $1,
                  room_id = $2,
                  room_name = NULL,
                  room_name_snapshot = $3,
                  streamer_id = $4,
                  host_name_snapshot = $5,
                  start_minute = $6,
                  end_minute = $7,
                  host_names = $8,
                  account_name = $9,
                  operator_name = $10,
                  operator_handoff_minute = $11,
                  handoff_operator_name = $12,
                  notes = $13,
                  source = $14,
                  updated_at = NOW(),
                  revision = revision + 1
                WHERE id = $15 AND revision = $16
                  AND cancelled_at IS NULL
                RETURNING *
              `,
              [
                entry.scheduleDate,
                entry.roomId,
                entry.roomNameSnapshot || entry.roomName,
                entry.streamerId ?? null,
                entry.hostNameSnapshot || null,
                entry.startMinute,
                entry.endMinute,
                JSON.stringify(entry.hostNames || []),
                entry.accountName || null,
                entry.operatorName || null,
                entry.operatorHandoffMinute ?? null,
                entry.handoffOperatorName || null,
                entry.notes || null,
                entry.source || "manual",
                id,
                expectedRevision,
              ]
            );
            return result.rows[0] || null;
          },

          async deleteEntry(id, expectedRevision) {
            const result = await client.query(
              `
                DELETE FROM schedule_entries
                WHERE id = $1 AND revision = $2 AND cancelled_at IS NULL
                RETURNING *
              `,
              [id, expectedRevision]
            );
            return result.rows[0] || null;
          },

          async listCancellationSheets(scheduleEntryId) {
            const liveResult = await client.query(
              `
                SELECT
                  sheet.*,
                  EXISTS (
                    SELECT 1 FROM sheet_metric_versions AS version
                    WHERE version.live_data_sheet_id = sheet.id
                      AND (
                        COALESCE(version.version_data -> 'baseMetrics', '{}'::jsonb) <> '{}'::jsonb
                        OR COALESCE(version.version_data -> 'rawMetrics', '{}'::jsonb) <> '{}'::jsonb
                        OR COALESCE(version.version_data -> 'normalizedMetrics', '{}'::jsonb) <> '{}'::jsonb
                        OR COALESCE(version.version_data -> 'calculatedMetrics', '{}'::jsonb) <> '{}'::jsonb
                        OR COALESCE(version.version_data -> 'finalMetrics', '{}'::jsonb) <> '{}'::jsonb
                        OR COALESCE(version.version_data -> 'manualOverrides', '{}'::jsonb) <> '{}'::jsonb
                      )
                  )::int AS metric_version_count,
                  EXISTS (
                    SELECT 1 FROM sheet_input_versions AS input
                    WHERE input.live_data_sheet_id = sheet.id
                  )::int AS input_version_count
                FROM live_data_sheets AS sheet
                WHERE sheet.schedule_entry_id = $1
                ORDER BY sheet.id
                FOR UPDATE OF sheet
              `,
              [scheduleEntryId]
            );
            const liveSheets = liveResult.rows;
            const liveSheetIds = liveSheets.map((sheet) => Number(sheet.id));
            const qianchuanResult = await client.query(
              `
                SELECT
                  sheet.*,
                  EXISTS (
                    SELECT 1 FROM sheet_metric_versions AS version
                    WHERE version.qianchuan_data_sheet_id = sheet.id
                      AND (
                        COALESCE(version.version_data -> 'baseMetrics', '{}'::jsonb) <> '{}'::jsonb
                        OR COALESCE(version.version_data -> 'rawMetrics', '{}'::jsonb) <> '{}'::jsonb
                        OR COALESCE(version.version_data -> 'normalizedMetrics', '{}'::jsonb) <> '{}'::jsonb
                        OR COALESCE(version.version_data -> 'calculatedMetrics', '{}'::jsonb) <> '{}'::jsonb
                        OR COALESCE(version.version_data -> 'finalMetrics', '{}'::jsonb) <> '{}'::jsonb
                        OR COALESCE(version.version_data -> 'manualOverrides', '{}'::jsonb) <> '{}'::jsonb
                      )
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
                WHERE sheet.schedule_entry_id = $1
                  OR (
                    cardinality($2::bigint[]) > 0
                    AND sheet.live_data_sheet_id = ANY($2::bigint[])
                  )
                ORDER BY sheet.id
                FOR UPDATE OF sheet
              `,
              [scheduleEntryId, liveSheetIds]
            );
            return {
              liveSheets,
              qianchuanSheets: qianchuanResult.rows,
            };
          },

          async cancelEntry(id, expectedRevision, cancellationReason) {
            const cancelledResult = await client.query(
              `
                UPDATE schedule_entries
                SET
                  cancelled_at = NOW(),
                  cancellation_reason = $1,
                  locked_at = COALESCE(locked_at, NOW()),
                  updated_at = NOW(),
                  revision = revision + 1
                WHERE id = $2
                  AND revision = $3
                  AND cancelled_at IS NULL
                RETURNING *
              `,
              [cancellationReason, id, expectedRevision]
            );
            const entry = cancelledResult.rows[0] || null;
            if (!entry) return null;

            const liveResult = await client.query(
              `
                UPDATE live_data_sheets
                SET
                  schedule_entry_id = NULL,
                  status = 'not_started',
                  not_started_reason = $1,
                  final_metrics = '{}'::jsonb,
                  error_message = NULL,
                  locked_at = COALESCE(locked_at, NOW()),
                  confirmed_at = NOW(),
                  updated_at = NOW(),
                  revision = revision + 1
                WHERE schedule_entry_id = $2
                RETURNING id
              `,
              [cancellationReason, id]
            );
            const liveSheetIds = liveResult.rows.map((sheet) => Number(sheet.id));
            const qianchuanResult = await client.query(
              `
                UPDATE qianchuan_data_sheets
                SET
                  schedule_entry_id = NULL,
                  status = 'not_started',
                  not_started_reason = $1,
                  final_metrics = '{}'::jsonb,
                  error_message = NULL,
                  confirmed_at = NOW(),
                  updated_at = NOW(),
                  revision = revision + 1
                WHERE schedule_entry_id = $2
                  OR (
                    cardinality($3::bigint[]) > 0
                    AND live_data_sheet_id = ANY($3::bigint[])
                  )
                RETURNING id
              `,
              [cancellationReason, id, liveSheetIds]
            );
            return {
              entry,
              liveSheetIds,
              qianchuanSheetIds: qianchuanResult.rows.map((sheet) => Number(sheet.id)),
            };
          },

          async correctEntry(id, { entry, revision, reason, snapshot }) {
            const current = await commands.getEntry(id);
            if (!current || Number(current.revision ?? 1) !== Number(revision)) {
              return null;
            }

            if (snapshot) {
              await client.query(
                `
                  INSERT INTO control_shift_snapshots (
                    schedule_date, start_minute, end_minute, handoff_minute,
                    early_operator, late_operator
                  )
                  VALUES ($1, $2, $3, $4, $5, $6)
                  ON CONFLICT (schedule_date) DO NOTHING
                `,
                [
                  snapshot.date,
                  snapshot.startMinute,
                  snapshot.endMinute,
                  snapshot.handoffMinute,
                  snapshot.earlyOperator,
                  snapshot.lateOperator,
                ]
              );
            }

            const updatedResult = await client.query(
              `
                UPDATE schedule_entries
                SET
                  schedule_date = $1,
                  room_id = $2,
                  room_name = NULL,
                  room_name_snapshot = $3,
                  streamer_id = $4,
                  host_name_snapshot = $5,
                  start_minute = $6,
                  end_minute = $7,
                  host_names = $8,
                  account_name = $9,
                  notes = $10,
                  locked_at = COALESCE(locked_at, NOW()),
                  correction_count = correction_count + 1,
                  updated_at = NOW(),
                  revision = revision + 1
                WHERE id = $11 AND revision = $12
                  AND cancelled_at IS NULL
                RETURNING *
              `,
              [
                entry.scheduleDate,
                entry.roomId,
                entry.roomNameSnapshot || entry.roomName,
                entry.streamerId ?? null,
                entry.hostNameSnapshot || null,
                entry.startMinute,
                entry.endMinute,
                JSON.stringify(entry.hostNames || []),
                entry.accountName || null,
                entry.notes || null,
                id,
                revision,
              ]
            );
            const updated = updatedResult.rows[0] || null;
            if (!updated) return null;

            const correctionResult = await client.query(
              `
                INSERT INTO schedule_entry_corrections (
                  schedule_entry_id, base_revision, correction_revision,
                  reason, before_snapshot, after_snapshot
                )
                VALUES ($1, $2, $3, $4, $5, $6)
                RETURNING *
              `,
              [
                id,
                Number(current.revision ?? 1),
                Number(updated.revision),
                reason,
                JSON.stringify(current),
                JSON.stringify(updated),
              ]
            );
            return { entry: updated, correction: correctionResult.rows[0] };
          },

          async replaceGroup(group) {
            const removed = await commands.deleteEntriesForGroup(
              group.scheduleDate,
              group.roomId
            );
            const rows = [];
            for (const entry of group.entries) {
              rows.push(await commands.createEntry(entry));
            }
            return { removed, rows };
          },

          async bumpScopeGenerations(affectedEntries) {
            const scopeRevisions = [];
            for (const scope of buildScheduleLockScopes(affectedEntries)) {
              const result = await client.query(
                `
                  INSERT INTO schedule_scope_revisions (
                    room_id, schedule_date, generation, updated_at
                  )
                  VALUES ($1, $2, 1, NOW())
                  ON CONFLICT (room_id, schedule_date) DO UPDATE SET
                    generation = schedule_scope_revisions.generation + 1,
                    updated_at = NOW()
                  RETURNING *
                `,
                [scope.roomId, scope.businessDate]
              );
              scopeRevisions.push(result.rows[0] || null);
            }
            return scopeRevisions.filter(Boolean);
          },

          async enqueueProjectionTasks(affectedEntries) {
            await commands.bumpScopeGenerations(affectedEntries);
            const tasks = [];
            for (const task of projectionTaskKeys(affectedEntries)) {
              const result = await client.query(
                `
                  INSERT INTO schedule_projection_tasks (
                    business_date, projection_type, generation, status,
                    attempt_count, last_error, next_attempt_at,
                    claim_token, lease_until
                  )
                  VALUES ($1, $2, 1, 'pending', 0, NULL, NULL, NULL, NULL)
                  ON CONFLICT (business_date, projection_type) DO UPDATE SET
                    generation = schedule_projection_tasks.generation + 1,
                    status = 'pending',
                    last_error = NULL,
                    next_attempt_at = NULL,
                    claim_token = NULL,
                    lease_until = NULL,
                    updated_at = NOW()
                  RETURNING *
                `,
                [task.businessDate, task.projectionType]
              );
              tasks.push(result.rows[0] || null);
            }
            return tasks.filter(Boolean);
          },
        };

          return operation(commands);
        });
      } catch (error) {
        if (error?.code === "23P01") throw scheduleOverlapError();
        throw error;
      }
    },
  };
}

module.exports = {
  createScheduleMutationRepository,
  dayLockKey,
  scheduleOverlapError,
};
