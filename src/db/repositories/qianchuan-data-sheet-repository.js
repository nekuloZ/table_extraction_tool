function jsonObject(value) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value
    : {};
}

// 场次身份只读父单；指标和审核状态仍来自千川子单。
const LIVE_SOURCE_FIELDS = `
  source.schedule_entry_id AS live_source_schedule_entry_id,
  source.status AS live_source_status,
  source.occurrence_state AS live_source_occurrence_state,
  source.has_actual_input AS live_source_has_actual_input,
  source.segment_no AS segment_no,
  source.account_id AS account_id,
  (source.id IS NULL AND sheet.live_data_sheet_id IS NOT NULL) AS live_source_missing
`;

function createQianchuanDataSheetRepository(pool) {
  return {
    withClient(client) {
      return createQianchuanDataSheetRepository(client);
    },
    async listByBusinessDate(businessDate) {
      const result = await pool.query(
        `
          SELECT sheet.*, ${LIVE_SOURCE_FIELDS}
          FROM qianchuan_data_sheets AS sheet
          LEFT JOIN live_data_sheets AS source ON source.id = sheet.live_data_sheet_id
          WHERE sheet.business_date = $1
          ORDER BY sheet.start_minute, sheet.room_name, sheet.id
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

    async listComparisonRange({ startDate, endDate, roomId = null, accountName = null, evidenceIds }) {
      const result = await pool.query(
        `
          SELECT
            sheet.*,
            source.account_id AS account_id,
            alias.account_id AS comparison_account_id,
            comparison.live_account_id AS mapped_live_account_id,
            live_account.display_name AS live_account_name,
            comparison.primary_display_name AS comparison_account_name,
            source.id AS live_data_sheet_id,
            source.business_date,
            source.room_id,
            source.room_name_snapshot,
            source.room_name,
            source.account_name,
            source.start_minute,
            source.end_minute,
            source.occurrence_state,
            source.actual_streamer_id AS streamer_id,
            COALESCE(
              source.actual_streamer_name_snapshot,
              source.host_name
            ) AS actual_streamer_name_snapshot
          FROM qianchuan_data_sheets AS sheet
          INNER JOIN live_data_sheets AS source
            ON source.id = sheet.live_data_sheet_id
          LEFT JOIN comparison_account_aliases AS alias
            ON alias.room_id = source.room_id
           AND alias.source = 'live'
           AND alias.alias_key = LOWER(BTRIM(source.account_name))
          LEFT JOIN comparison_accounts AS comparison
            ON comparison.id = alias.account_id
          LEFT JOIN live_accounts AS live_account
            ON live_account.id = COALESCE(source.account_id, comparison.live_account_id)
          WHERE ${evidenceIds ? `source.id = ANY($5::bigint[])
            AND ($1::date IS NULL OR TRUE) AND ($2::date IS NULL OR TRUE)
            AND ($3::smallint IS NULL OR TRUE) AND ($4::text IS NULL OR TRUE)` : `source.business_date >= $1::date
            AND source.business_date <= $2::date
            AND ($3::smallint IS NULL OR source.room_id = $3::smallint)
            AND ($4::text IS NULL OR source.account_name = $4::text)`}
            AND source.occurrence_state = 'recorded'
          ORDER BY source.business_date, source.start_minute, source.end_minute, sheet.id
        `,
        evidenceIds ? [startDate, endDate, roomId, accountName, evidenceIds] : [startDate, endDate, roomId, accountName]
      );
      return result.rows;
    },

    async getSheet(id) {
      const result = await pool.query(
        `
          SELECT
            sheet.*,
            source.occurrence_state,
            source.has_actual_input,
            ${LIVE_SOURCE_FIELDS}
          FROM qianchuan_data_sheets AS sheet
          LEFT JOIN live_data_sheets AS source
            ON source.id = sheet.live_data_sheet_id
          WHERE sheet.id = $1
          LIMIT 1
        `,
        [id]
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

    async listActualTopologyCandidates(businessDate) {
      const result = await pool.query(
        `
          SELECT
            sheet.*,
            source.occurrence_state,
            source.has_actual_input
          FROM qianchuan_data_sheets AS sheet
          INNER JOIN live_data_sheets AS source
            ON source.id = sheet.live_data_sheet_id
          WHERE source.business_date >= ($1::date - INTERVAL '1 day')::date
            AND source.business_date <= $1::date
          ORDER BY sheet.business_date, sheet.start_minute, sheet.end_minute, sheet.id
        `,
        [businessDate]
      );
      return result.rows;
    },

    async getByLiveDataSheetIdForUpdate(liveDataSheetId) {
      const result = await pool.query(
        `
          SELECT *
          FROM qianchuan_data_sheets
          WHERE live_data_sheet_id = $1
          LIMIT 1
          FOR UPDATE
        `,
        [liveDataSheetId]
      );
      return result.rows[0] || null;
    },

    // 只供离线历史迁移脚本使用：原始 schedule_entry_id 是旧模型留下的
    // 可审计证据。这里不对外暴露通用“关联/重绑”能力，且只接受无父单的
    // 千川记录，防止任何业务流程把已冻结或已关联的数据重新接回主链。
    async migrateLegacyScheduleChildToLive({
      qianchuanDataSheetId,
      liveDataSheetId,
      expectedScheduleEntryId,
    }) {
      const result = await pool.query(
        `
          UPDATE qianchuan_data_sheets AS legacy
          SET
            live_data_sheet_id = $2,
            schedule_entry_id = NULL,
            updated_at = NOW(),
            revision = revision + 1
          WHERE legacy.id = $1
            AND legacy.live_data_sheet_id IS NULL
            AND legacy.schedule_entry_id = $3
            AND legacy.status <> 'not_started'
            AND NOT EXISTS (
              SELECT 1
              FROM qianchuan_data_sheets AS existing
              WHERE existing.live_data_sheet_id = $2
            )
          RETURNING legacy.*
        `,
        [qianchuanDataSheetId, liveDataSheetId, expectedScheduleEntryId]
      );
      return result.rows[0] || null;
    },

    async getSheetForUpdate(id) {
      const result = await pool.query(
        `
          SELECT
            sheet.*,
            ${LIVE_SOURCE_FIELDS}
          FROM qianchuan_data_sheets AS sheet
          LEFT JOIN live_data_sheets AS source
            ON source.id = sheet.live_data_sheet_id
          WHERE sheet.id = $1
          FOR UPDATE OF sheet
        `,
        [id]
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

    async listNeedingReview({ limit = 100 } = {}) {
      const boundedLimit = Math.max(1, Math.min(Number(limit) || 100, 200));
      const result = await pool.query(
        `
          SELECT *
          FROM qianchuan_data_sheets
          WHERE status = 'needs_review'
          ORDER BY business_date DESC, start_minute DESC, id DESC
          LIMIT $1
        `,
        [boundedLimit]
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
            schedule_entry_id, live_data_sheet_id, room_id, room_name_snapshot,
            business_date, room_name, host_name, account_name, operator_name,
            start_minute, end_minute, schedule_context, actual_context,
            source_schedule_revision, source_schedule_fingerprint,
            context_overridden
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb, $14, $15, $16)
          RETURNING *
        `,
        [
          snapshot.schedule_entry_id,
          snapshot.live_data_sheet_id ?? null,
          snapshot.room_id,
          snapshot.room_name_snapshot || snapshot.room_name,
          snapshot.business_date,
          snapshot.room_name,
          snapshot.host_name,
          snapshot.account_name,
          snapshot.operator_name || null,
          snapshot.start_minute,
          snapshot.end_minute,
          JSON.stringify(snapshot.schedule_context || {}),
          JSON.stringify(snapshot.actual_context || {}),
          Number(snapshot.schedule_revision || 0),
          snapshot.schedule_fingerprint || "",
          Object.keys(jsonObject(snapshot.actual_context)).length > 0,
        ]
      );
      if (result.rows[0]) return result.rows[0];
      return null;
    },

    async updateFromSchedule(id, snapshot) {
      const result = await pool.query(
        `
          UPDATE qianchuan_data_sheets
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
            room_name_snapshot = $3,
            schedule_context = $9::jsonb,
            source_schedule_revision = $10,
            source_schedule_fingerprint = $11,
            context_overridden = (actual_context <> '{}'::jsonb),
            updated_at = NOW(), revision = revision + 1
          WHERE id = $12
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
          JSON.stringify(snapshot.schedule_context || {}),
          Number(snapshot.schedule_revision || 0),
          snapshot.schedule_fingerprint || "",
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

    // 父单停用只同步场次状态，保留千川指标、确认时间、备注和所有版本证据。
    async markNotStartedFromLive(id, reason) {
      const result = await pool.query(
        `UPDATE qianchuan_data_sheets
         SET status = 'not_started', not_started_reason = $2,
             updated_at = NOW(), revision = revision + 1
         WHERE id = $1
         RETURNING *`,
        [id, reason]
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
    async syncLiveDataSheetContext(id, context) {
      const result = await pool.query(
        `
          UPDATE qianchuan_data_sheets
          SET
            business_date = $1::date,
            room_id = $2::smallint,
            room_name = $3,
            host_name = $4,
            account_name = $5,
            operator_name = $6,
            start_minute = $7::smallint,
            end_minute = $8::smallint,
            actual_context = $9::jsonb,
            context_overridden = TRUE,
            updated_at = NOW(), revision = revision + 1
          WHERE id = $10
          RETURNING *
        `,
        [
          context.business_date,
          context.room_id,
          context.room_name,
          context.host_name,
          context.account_name,
          context.operator_name || null,
          context.start_minute,
          context.end_minute,
          JSON.stringify(context.actual_context || {}),
          id,
        ]
      );
      return result.rows[0] || null;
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

    // 输入候选也会影响 /review 的可操作状态；单独递增 revision，避免创建候选后采用请求拿到旧版本。
    async touchReviewRevision(id) {
      const result = await pool.query(
        `
          UPDATE qianchuan_data_sheets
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

  };
}


module.exports = {
  createQianchuanDataSheetRepository,
};
