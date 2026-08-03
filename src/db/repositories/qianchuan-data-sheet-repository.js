function createQianchuanDataSheetRepository(pool) {
  return {
    async listByBusinessDate(businessDate) {
      const result = await pool.query(
        `
          SELECT *
          FROM qianchuan_data_sheets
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
          FROM qianchuan_data_sheets
          WHERE business_date >= $1::date
            AND business_date <= $2::date
          ORDER BY business_date, start_minute, room_name, id
        `,
        [startDate, endDate]
      );
      return result.rows;
    },

    async listContinuationCandidates(businessDate) {
      const result = await pool.query(
        `
          SELECT *
          FROM qianchuan_data_sheets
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
          FROM qianchuan_data_sheets
          WHERE id = $1
          LIMIT 1
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async getByScheduleEntryId(scheduleEntryId) {
      const result = await pool.query(
        `
          SELECT *
          FROM qianchuan_data_sheets
          WHERE schedule_entry_id = $1
          LIMIT 1
        `,
        [scheduleEntryId]
      );
      return result.rows[0] || null;
    },

    async getByLiveDataSheetId(liveDataSheetId) {
      const result = await pool.query(
        `
          SELECT *
          FROM qianchuan_data_sheets
          WHERE live_data_sheet_id = $1
          LIMIT 1
        `,
        [liveDataSheetId]
      );
      return result.rows[0] || null;
    },

    async listByLiveDataSheetIds(liveDataSheetIds = []) {
      const ids = [...new Set(liveDataSheetIds.map(Number).filter(Number.isInteger))];
      if (!ids.length) return [];
      const result = await pool.query(
        `
          SELECT *
          FROM qianchuan_data_sheets
          WHERE live_data_sheet_id = ANY($1::bigint[])
        `,
        [ids]
      );
      return result.rows;
    },

    async deleteSheet(id) {
      await pool.query(
        `
          DELETE FROM qianchuan_data_sheets
          WHERE id = $1
        `,
        [id]
      );
    },

    async createFromSchedule(snapshot) {
      const result = await pool.query(
        `
          INSERT INTO qianchuan_data_sheets (
            schedule_entry_id, live_data_sheet_id, business_date, room_name,
            host_name, account_name, operator_name, start_minute, end_minute
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
          ON CONFLICT (live_data_sheet_id) DO NOTHING
          RETURNING *
        `,
        [
          snapshot.schedule_entry_id,
          snapshot.live_data_sheet_id || null,
          snapshot.business_date,
          snapshot.room_name,
          snapshot.host_name,
          snapshot.account_name,
          snapshot.operator_name || null,
          snapshot.start_minute,
          snapshot.end_minute,
        ]
      );
      if (result.rows[0]) return result.rows[0];
      const existing = await pool.query(
        `
          SELECT *
          FROM qianchuan_data_sheets
          WHERE live_data_sheet_id = $1
          LIMIT 1
        `,
        [snapshot.live_data_sheet_id]
      );
      return existing.rows[0] || null;
    },

    async updateFromSchedule(id, snapshot) {
      const result = await pool.query(
        `
          UPDATE qianchuan_data_sheets
          SET
            business_date = $1,
            room_name = $2,
            host_name = $3,
            account_name = $4,
            operator_name = $5,
            start_minute = $6,
            end_minute = $7,
            live_data_sheet_id = COALESCE($8, live_data_sheet_id),
            updated_at = NOW(), revision = revision + 1
          WHERE id = $9
          RETURNING *
        `,
        [
          snapshot.business_date,
          snapshot.room_name,
          snapshot.host_name,
          snapshot.account_name,
          snapshot.operator_name || null,
          snapshot.start_minute,
          snapshot.end_minute,
          snapshot.live_data_sheet_id || null,
          id,
        ]
      );
      return result.rows[0] || null;
    },

    async markProcessing(id) {
      const result = await pool.query(
        `
          UPDATE qianchuan_data_sheets
          SET status = 'processing', error_message = NULL, updated_at = NOW(), revision = revision + 1
          WHERE id = $1
          RETURNING *
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async saveRecognition(id, input) {
      const result = await pool.query(
        `
          UPDATE qianchuan_data_sheets
          SET
            current_snapshot_id = $1,
            raw_metrics = $2,
            normalized_metrics = $3,
            final_metrics = $4,
            manual_overrides = $5,
            calculation_warnings = $6::jsonb,
            error_message = NULL,
            status = $7,
            updated_at = NOW(), revision = revision + 1
          WHERE id = $8 AND ($9::bigint IS NULL OR revision = $9)
          RETURNING *
        `,
        [
          input.current_snapshot_id,
          input.raw_metrics || {},
          input.normalized_metrics || {},
          input.final_metrics || {},
          input.manual_overrides || {},
          JSON.stringify(input.calculation_warnings || []),
          input.status,
          id,
          input.expected_revision ?? null,
        ]
      );
      return result.rows[0] || null;
    },

    async saveSnapshotVersions(id, snapshotVersions) {
      const result = await pool.query(
        `
          UPDATE qianchuan_data_sheets
          SET snapshot_versions = $1::jsonb,
              updated_at = NOW(), revision = revision + 1
          WHERE id = $2
          RETURNING *
        `,
        [JSON.stringify(snapshotVersions || {}), id]
      );
      return result.rows[0] || null;
    },

    async confirmSheet(id, input) {
      const result = await pool.query(
        `
          UPDATE qianchuan_data_sheets
          SET
            manual_overrides = $1,
            final_metrics = $2,
            notes = $3,
            status = 'completed',
            confirmed_at = NOW(),
            updated_at = NOW(), revision = revision + 1
          WHERE id = $4 AND ($5::bigint IS NULL OR revision = $5)
          RETURNING *
        `,
        [
          input.manual_overrides || {},
          input.final_metrics || {},
          input.notes || null,
          id,
          input.expected_revision ?? null,
        ]
      );
      return result.rows[0] || null;
    },

    async confirmWithRawMetrics(id, input) {
      const result = await pool.query(
        `
          UPDATE qianchuan_data_sheets
          SET
            raw_metrics = $1,
            normalized_metrics = $2,
            final_metrics = $3,
            manual_overrides = $4,
            calculation_warnings = $5::jsonb,
            upstream_changed = FALSE,
            status = 'completed',
            confirmed_at = NOW(),
            updated_at = NOW(), revision = revision + 1
          WHERE id = $6 AND ($7::bigint IS NULL OR revision = $7)
          RETURNING *
        `,
        [
          input.raw_metrics || {},
          input.normalized_metrics || {},
          input.final_metrics || {},
          input.manual_overrides || {},
          JSON.stringify(input.calculation_warnings || []),
          id,
          input.expected_revision ?? null,
        ]
      );
      return result.rows[0] || null;
    },
    async markFailed(id, message) {
      const result = await pool.query(
        `
          UPDATE qianchuan_data_sheets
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
          UPDATE qianchuan_data_sheets
          SET
            raw_metrics = '{}'::jsonb,
            normalized_metrics = '{}'::jsonb,
            final_metrics = '{}'::jsonb,
            manual_overrides = '{}'::jsonb,
            calculation_warnings = '[]'::jsonb,
            upstream_changed = FALSE,
            status = 'pending',
            error_message = NULL,
            not_started_reason = NULL,
            confirmed_at = NULL,
            updated_at = NOW(), revision = revision + 1
          WHERE id = $1
          RETURNING *
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async markNotStarted(id, input) {
      const result = await pool.query(
        `
          UPDATE qianchuan_data_sheets
          SET
            status = 'not_started',
            not_started_reason = $1,
            notes = $2,
            final_metrics = '{}'::jsonb,
            confirmed_at = NOW(),
            updated_at = NOW(), revision = revision + 1
          WHERE id = $3
          RETURNING *
        `,
        [input.not_started_reason, input.notes || null, id]
      );
      return result.rows[0] || null;
    },
    async updateContext(id, input) {
      const result = await pool.query(
        `
          UPDATE qianchuan_data_sheets
          SET
            room_name = $1,
            host_name = $2,
            account_name = $3,
            operator_name = $4,
            start_minute = $5,
            end_minute = $6,
            notes = $7,
            context_overridden = TRUE,
            updated_at = NOW(), revision = revision + 1
          WHERE id = $8
          RETURNING *
        `,
        [
          input.room_name,
          input.host_name,
          input.account_name,
          input.operator_name || null,
          input.start_minute,
          input.end_minute,
          input.notes || null,
          id,
          input.expected_revision ?? null,
        ]
      );
      return result.rows[0] || null;
    },

    async updateContinuation(id, predecessorSheetId) {
      const result = await pool.query(
        `
          UPDATE qianchuan_data_sheets
          SET predecessor_sheet_id = $1, updated_at = NOW(), revision = revision + 1
          WHERE id = $2 AND continuation_mode = 'auto'
          RETURNING *
        `,
        [predecessorSheetId, id]
      );
      return result.rows[0] || null;
    },

    async listDependents(id) {
      const result = await pool.query(
        `
          SELECT *
          FROM qianchuan_data_sheets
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
          UPDATE qianchuan_data_sheets
          SET
            normalized_metrics = $1,
            final_metrics = $2,
            calculation_warnings = $3::jsonb,
            upstream_changed = $4,
            status = $5,
            updated_at = NOW(), revision = revision + 1
          WHERE id = $6
          RETURNING *
        `,
        [
          input.normalized_metrics || {},
          input.final_metrics || {},
          JSON.stringify(input.calculation_warnings || []),
          Boolean(input.upstream_changed),
          input.status,
          id,
        ]
      );
      return result.rows[0] || null;
    },

    async markUpstreamChanged(id) {
      const result = await pool.query(
        `
          UPDATE qianchuan_data_sheets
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

    async setContinuation(id, mode, predecessorSheetId, expectedRevision = null) {
      const result = await pool.query(
        `
          UPDATE qianchuan_data_sheets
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
  createQianchuanDataSheetRepository,
};
