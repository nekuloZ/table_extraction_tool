function jsonObject(value) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value
    : {};
}

async function resolveActualRoomContext(pool, input) {
  const actualContext = { ...jsonObject(input.actual_context) };
  if (!Object.prototype.hasOwnProperty.call(actualContext, "room_name")) {
    return actualContext;
  }
  const result = await pool.query(
    `
      SELECT slot_index
      FROM schedule_rooms
      WHERE LOWER(BTRIM(name)) = LOWER(BTRIM($1))
      LIMIT 1
    `,
    [actualContext.room_name]
  );
  if (!result.rows[0]) {
    const error = new Error("实际直播间不在直播间字典中，请先在排班模块维护直播间");
    error.status = 409;
    error.expose = true;
    throw error;
  }
  actualContext.room_id = Number(result.rows[0].slot_index);
  return actualContext;
}

function createLiveDataSheetRepository(pool) {
  return {
    withClient(client) {
      return createLiveDataSheetRepository(client);
    },
    async listByBusinessDate(businessDate) {
      const result = await pool.query(
        `
          SELECT *
          FROM live_data_sheets
          WHERE business_date = $1
          ORDER BY start_minute, room_name, id
        `,
        [businessDate]
      );
      return result.rows;
    },

    async listByDateRange(startDate, endDate) {
      const result = await pool.query(
        `
          SELECT *
          FROM live_data_sheets
          WHERE business_date >= $1::date
            AND business_date <= $2::date
          ORDER BY business_date, start_minute, room_name, id
        `,
        [startDate, endDate]
      );
      return result.rows;
    },

    async listComparisonRange({ startDate, endDate, roomId, streamerId = null }) {
      const result = await pool.query(
        `
          SELECT
            sheet.*,
            entry.streamer_id,
            entry.host_name_snapshot AS schedule_host_name_snapshot
          FROM live_data_sheets AS sheet
          LEFT JOIN schedule_entries AS entry
            ON entry.id = sheet.schedule_entry_id
          WHERE sheet.business_date >= $1::date
            AND sheet.business_date <= $2::date
            AND sheet.room_id = $3::smallint
            AND ($4::bigint IS NULL OR entry.streamer_id = $4::bigint)
          ORDER BY sheet.business_date, sheet.start_minute, sheet.end_minute, sheet.id
        `,
        [startDate, endDate, roomId, streamerId]
      );
      return result.rows;
    },

    async listByHostName(hostName, options = {}) {
      const params = [hostName];
      let dateFilter = "";
      if (options.startDate && options.endDate) {
        params.push(options.startDate, options.endDate);
        dateFilter = `
            AND business_date >= $2::date
            AND business_date <= $3::date`;
      }
      const result = await pool.query(
        `
          SELECT *
          FROM live_data_sheets
          WHERE host_name = $1${dateFilter}
          ORDER BY business_date DESC, start_minute DESC, room_name, id DESC
        `,
        params
      );
      return result.rows;
    },

    async listContinuationCandidates(businessDate) {
      const result = await pool.query(
        `
          SELECT *
          FROM live_data_sheets
          WHERE business_date >= ($1::date - INTERVAL '1 day')::date
            AND business_date <= $1::date
          ORDER BY business_date, start_minute, room_name, id
        `,
        [businessDate]
      );
      return result.rows;
    },

    async getSheet(id) {
      const result = await pool.query(
        `
          SELECT *
          FROM live_data_sheets
          WHERE id = $1
          LIMIT 1
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async getSheetForUpdate(id) {
      const result = await pool.query(
        `
          SELECT *
          FROM live_data_sheets
          WHERE id = $1
          FOR UPDATE
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async listByScheduleEntryId(scheduleEntryId) {
      const result = await pool.query(
        `
          SELECT *
          FROM live_data_sheets
          WHERE schedule_entry_id = $1
          ORDER BY segment_no, id
        `,
        [scheduleEntryId]
      );
      return result.rows;
    },

    async listNeedingReview({ limit = 100 } = {}) {
      const boundedLimit = Math.max(1, Math.min(Number(limit) || 100, 200));
      const result = await pool.query(
        `
          SELECT *
          FROM live_data_sheets
          WHERE status = 'needs_review'
          ORDER BY business_date DESC, start_minute DESC, id DESC
          LIMIT $1
        `,
        [boundedLimit]
      );
      return result.rows;
    },

    async listByIds(ids = []) {
      const normalizedIds = [...new Set(ids.map(Number).filter(Number.isSafeInteger))];
      if (!normalizedIds.length) return [];
      const result = await pool.query(
        `
          SELECT *
          FROM live_data_sheets
          WHERE id = ANY($1::bigint[])
          ORDER BY id
        `,
        [normalizedIds]
      );
      return result.rows;
    },

    async deleteSheet(id) {
      await pool.query(
        `
          DELETE FROM live_data_sheets
          WHERE id = $1
        `,
        [id]
      );
    },

    async createFromSchedule(snapshot) {
      const result = await pool.query(
        `
          INSERT INTO live_data_sheets (
            schedule_entry_id, segment_no, room_id, room_name_snapshot,
            business_date, room_name, host_name, account_name, operator_name,
            start_minute, end_minute, schedule_notes, schedule_context,
            source_schedule_revision, source_schedule_fingerprint
          )
          VALUES ($1, 1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13, $14)
          ON CONFLICT (schedule_entry_id, segment_no)
            WHERE schedule_entry_id IS NOT NULL
          DO NOTHING
          RETURNING *
        `,
        [
          snapshot.schedule_entry_id,
          snapshot.room_id,
          snapshot.room_name_snapshot || snapshot.room_name,
          snapshot.business_date,
          snapshot.room_name,
          snapshot.host_name,
          snapshot.account_name,
          snapshot.operator_name || null,
          snapshot.start_minute,
          snapshot.end_minute,
          snapshot.schedule_notes || null,
          JSON.stringify(snapshot.schedule_context || {}),
          Number(snapshot.schedule_revision || 0),
          snapshot.schedule_fingerprint || "",
        ]
      );
      if (result.rows[0]) return result.rows[0];
      const existing = await pool.query(
        `
          SELECT *
          FROM live_data_sheets
          WHERE schedule_entry_id = $1
            AND segment_no = 1
          LIMIT 1
        `,
        [snapshot.schedule_entry_id]
      );
      return existing.rows[0] || null;
    },

    async updateFromSchedule(id, snapshot) {
      const result = await pool.query(
        `
          UPDATE live_data_sheets
          SET
            business_date = $1,
            room_id = COALESCE(
              NULLIF(actual_context ->> 'room_id', '')::smallint,
              $2::smallint
            ),
            room_name = COALESCE(actual_context ->> 'room_name', $3),
            host_name = COALESCE(actual_context ->> 'host_name', $4),
            account_name = COALESCE(actual_context ->> 'account_name', $5),
            operator_name = COALESCE(actual_context ->> 'operator_name', $6),
            start_minute = COALESCE(
              NULLIF(actual_context ->> 'start_minute', '')::smallint,
              $7::smallint
            ),
            end_minute = COALESCE(
              NULLIF(actual_context ->> 'end_minute', '')::smallint,
              $8::smallint
            ),
            schedule_notes = $9,
            room_name_snapshot = $3,
            schedule_context = $10::jsonb,
            source_schedule_revision = $11,
            source_schedule_fingerprint = $12,
            context_overridden = (actual_context <> '{}'::jsonb),
            updated_at = NOW(), revision = revision + 1
          WHERE id = $13
          RETURNING *
        `,
        [
          snapshot.business_date,
          snapshot.room_id,
          snapshot.room_name,
          snapshot.host_name,
          snapshot.account_name,
          snapshot.operator_name || null,
          snapshot.start_minute,
          snapshot.end_minute,
          snapshot.schedule_notes || null,
          JSON.stringify(snapshot.schedule_context || {}),
          Number(snapshot.schedule_revision || 0),
          snapshot.schedule_fingerprint || "",
          id,
        ]
      );
      return result.rows[0] || null;
    },

    async updateContinuation(id, predecessorSheetId) {
      const result = await pool.query(
        `
          UPDATE live_data_sheets
          SET predecessor_sheet_id = $1, updated_at = NOW(), revision = revision + 1
          WHERE id = $2 AND continuation_mode = 'auto'
          RETURNING *
        `,
        [predecessorSheetId, id]
      );
      return result.rows[0] || null;
    },

    async markProcessing(id) {
      const result = await pool.query(
        `
          UPDATE live_data_sheets
          SET
            status = 'processing',
            locked_at = COALESCE(locked_at, NOW()),
            error_message = NULL,
            updated_at = NOW(), revision = revision + 1
          WHERE id = $1
          RETURNING *
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async claimDashboardImport(id, submissionKey) {
      const result = await pool.query(
        `
          UPDATE live_data_sheets
          SET
            dashboard_import_key = $2,
            dashboard_import_status = 'processing',
            dashboard_import_error = NULL,
            updated_at = NOW(), revision = revision + 1
          WHERE id = $1
            AND status <> 'completed'
            AND COALESCE(dashboard_import_status, 'pending') IN ('pending', 'failed')
            AND (dashboard_import_key IS NULL OR dashboard_import_key = $2)
          RETURNING *
        `,
        [id, submissionKey]
      );
      return result.rows[0] || null;
    },

    async markDashboardImportImported(id) {
      const result = await pool.query(
        `
          UPDATE live_data_sheets
          SET
            dashboard_import_status = 'imported',
            dashboard_import_error = NULL,
            dashboard_imported_at = NOW(),
            updated_at = NOW(), revision = revision + 1
          WHERE id = $1
          RETURNING *
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async markDashboardImportFailed(id, errorMessage) {
      const result = await pool.query(
        `
          UPDATE live_data_sheets
          SET
            dashboard_import_status = 'failed',
            dashboard_import_error = $2,
            updated_at = NOW(), revision = revision + 1
          WHERE id = $1
          RETURNING *
        `,
        [id, errorMessage]
      );
      return result.rows[0] || null;
    },

    async saveRecognition(id, input) {
      const result = await pool.query(
        `
          UPDATE live_data_sheets
          SET
            current_snapshot_id = $1,
            product_name = COALESCE($2, product_name),
            raw_metrics = $3,
            normalized_metrics = $4,
            calculated_metrics = $5,
            final_metrics = $6,
            manual_overrides = $7,
            calculation_warnings = $8::jsonb,
            upstream_changed = $9,
            status = $10,
            error_message = NULL,
            updated_at = NOW(), revision = revision + 1
          WHERE id = $11
          RETURNING *
        `,
        [
          input.current_snapshot_id,
          input.product_name || null,
          input.raw_metrics || {},
          input.normalized_metrics || {},
          input.calculated_metrics || {},
          input.final_metrics || {},
          input.manual_overrides || {},
          JSON.stringify(input.calculation_warnings || []),
          Boolean(input.upstream_changed),
          input.status,
          id,
        ]
      );
      return result.rows[0] || null;
    },

    async saveSnapshotVersions(id, snapshotVersions) {
      const result = await pool.query(
        `
          UPDATE live_data_sheets
          SET snapshot_versions = $1::jsonb,
              updated_at = NOW(), revision = revision + 1
          WHERE id = $2
          RETURNING *
        `,
        [JSON.stringify(snapshotVersions || {}), id]
      );
      return result.rows[0] || null;
    },

    async markFailed(id, message) {
      const result = await pool.query(
        `
          UPDATE live_data_sheets
          SET status = 'failed', error_message = $1, updated_at = NOW(), revision = revision + 1
          WHERE id = $2
          RETURNING *
        `,
        [message, id]
      );
      return result.rows[0] || null;
    },

    async resetSheet(id) {
      const result = await pool.query(
        `
          UPDATE live_data_sheets
          SET
            product_name = NULL,
            raw_metrics = '{}'::jsonb,
            normalized_metrics = '{}'::jsonb,
            calculated_metrics = '{}'::jsonb,
            final_metrics = '{}'::jsonb,
            manual_overrides = '{}'::jsonb,
            calculation_warnings = '[]'::jsonb,
            upstream_changed = FALSE,
            status = 'pending',
            error_message = NULL,
            not_started_reason = NULL,
            confirmed_at = NULL,
            locked_at = NULL,
            dashboard_import_key = NULL,
            dashboard_import_status = 'pending',
            dashboard_import_error = NULL,
            dashboard_imported_at = NULL,
            updated_at = NOW(), revision = revision + 1
          WHERE id = $1
          RETURNING *
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async confirmSheet(id, input) {
      const result = await pool.query(
        `
          UPDATE live_data_sheets
          SET
            manual_overrides = $1,
            final_metrics = $2,
            raw_metrics = COALESCE($3::jsonb, raw_metrics),
            calculated_metrics = COALESCE($4::jsonb, calculated_metrics),
            notes = $5,
            upstream_changed = $6,
            status = 'completed',
            confirmed_at = NOW(),
            locked_at = COALESCE(locked_at, NOW()),
            updated_at = NOW(), revision = revision + 1
          WHERE id = $7 AND ($8::bigint IS NULL OR revision = $8)
          RETURNING *
        `,
        [
          input.manual_overrides || {},
          input.final_metrics || {},
          input.raw_metrics || null,
          input.calculated_metrics || null,
          input.notes || null,
          Boolean(input.upstream_changed),
          id,
          input.expected_revision ?? null,
        ]
      );
      return result.rows[0] || null;
    },
    async markNotStarted(id, input) {
      const result = await pool.query(
        `
          UPDATE live_data_sheets
          SET
            status = 'not_started',
            not_started_reason = $1,
            notes = $2,
            final_metrics = '{}'::jsonb,
            locked_at = COALESCE(locked_at, NOW()),
            confirmed_at = NOW(),
            updated_at = NOW(), revision = revision + 1
          WHERE id = $3
          RETURNING *
        `,
        [input.not_started_reason, input.notes || null, id]
      );
      return result.rows[0] || null;
    },

    async listDependents(id) {
      const result = await pool.query(
        `
          SELECT *
          FROM live_data_sheets
          WHERE predecessor_sheet_id = $1
          ORDER BY business_date, start_minute, id
        `,
        [id]
      );
      return result.rows;
    },

    async saveRecalculation(id, input) {
      const result = await pool.query(
        `
          UPDATE live_data_sheets
          SET
            calculated_metrics = $1,
            calculation_warnings = $2::jsonb,
            final_metrics = $3,
            upstream_changed = $4,
            status = $5,
            updated_at = NOW(), revision = revision + 1
          WHERE id = $6
          RETURNING *
        `,
        [
          input.calculated_metrics || {},
          JSON.stringify(input.calculation_warnings || []),
          input.final_metrics || {},
          Boolean(input.upstream_changed),
          input.status,
          id,
        ]
      );
      return result.rows[0] || null;
    },

    // 输入候选也会影响 /review 的可操作状态；单独递增 revision，避免创建候选后采用请求拿到旧版本。
    async touchReviewRevision(id) {
      const result = await pool.query(
        `
          UPDATE live_data_sheets
          SET updated_at = NOW(), revision = revision + 1
          WHERE id = $1
          RETURNING *
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async markUpstreamChanged(id) {
      const result = await pool.query(
        `
          UPDATE live_data_sheets
          SET
            upstream_changed = TRUE,
            status = 'needs_review',
            updated_at = NOW(), revision = revision + 1
          WHERE id = $1
          RETURNING *
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async updateActualInfo(id, input) {
      const actualContext = await resolveActualRoomContext(pool, input);
      const result = await pool.query(
        `
          UPDATE live_data_sheets
          SET
            room_id = COALESCE(
              NULLIF($11::jsonb ->> 'room_id', '')::smallint,
              room_id
            ),
            room_name = $1,
            host_name = $2,
            account_name = $3,
            operator_name = $4,
            product_name = $5,
            start_minute = $6,
            end_minute = $7,
            notes = $8,
            continuation_mode = $9,
            predecessor_sheet_id = $10,
            actual_context = $11::jsonb,
            context_overridden = ($11::jsonb <> '{}'::jsonb),
            locked_at = COALESCE(locked_at, NOW()),
            updated_at = NOW(), revision = revision + 1
          WHERE id = $12 AND ($13::bigint IS NULL OR revision = $13)
          RETURNING *
        `,
        [
          input.room_name,
          input.host_name,
          input.account_name,
          input.operator_name || null,
          input.product_name || null,
          input.start_minute,
          input.end_minute,
          input.notes || null,
          input.continuation_mode,
          input.predecessor_sheet_id,
          JSON.stringify(actualContext),
          id,
          input.expected_revision ?? null,
        ]
      );
      return result.rows[0] || null;
    },
    async updateContext(id, input) {
      const actualContext = await resolveActualRoomContext(pool, input);
      const result = await pool.query(
        `
          UPDATE live_data_sheets
          SET
            room_id = COALESCE(
              NULLIF($9::jsonb ->> 'room_id', '')::smallint,
              room_id
            ),
            room_name = $1,
            host_name = $2,
            account_name = $3,
            operator_name = $4,
            product_name = $5,
            start_minute = $6,
            end_minute = $7,
            notes = $8,
            actual_context = $9::jsonb,
            context_overridden = ($9::jsonb <> '{}'::jsonb),
            locked_at = COALESCE(locked_at, NOW()),
            updated_at = NOW(), revision = revision + 1
          WHERE id = $10 AND ($11::bigint IS NULL OR revision = $11)
          RETURNING *
        `,
        [
          input.room_name,
          input.host_name,
          input.account_name,
          input.operator_name || null,
          input.product_name || null,
          input.start_minute,
          input.end_minute,
          input.notes || null,
          JSON.stringify(actualContext),
          id,
          input.expected_revision ?? null,
        ]
      );
      return result.rows[0] || null;
    },

    async setContinuation(id, mode, predecessorSheetId, expectedRevision = null) {
      const result = await pool.query(
        `
          UPDATE live_data_sheets
          SET
            continuation_mode = $1,
            predecessor_sheet_id = $2,
            updated_at = NOW(), revision = revision + 1
          WHERE id = $3 AND ($4::bigint IS NULL OR revision = $4)
          RETURNING *
        `,
        [mode, predecessorSheetId, id, expectedRevision]
      );
      return result.rows[0] || null;
    },
  };
}


module.exports = {
  createLiveDataSheetRepository,
};
