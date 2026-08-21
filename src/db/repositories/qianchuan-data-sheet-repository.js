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

function createQianchuanDataSheetRepository(pool) {
  return {
    withClient(client) {
      return createQianchuanDataSheetRepository(client);
    },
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

    async listComparisonRange({ startDate, endDate, roomId, accountName = null }) {
      const result = await pool.query(
        `
          SELECT
            sheet.*,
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
          WHERE source.business_date >= $1::date
            AND source.business_date <= $2::date
            AND source.room_id = $3::smallint
            AND ($4::text IS NULL OR source.account_name = $4::text)
            AND source.occurrence_state = 'recorded'
          ORDER BY source.business_date, source.start_minute, source.end_minute, sheet.id
        `,
        [startDate, endDate, roomId, accountName]
      );
      return result.rows;
    },

    async getSheet(id) {
      const result = await pool.query(
        `
          SELECT
            sheet.*,
            source.schedule_entry_id AS live_source_schedule_entry_id,
            (source.id IS NULL AND sheet.live_data_sheet_id IS NOT NULL) AS live_source_missing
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

    async listUnboundByLiveDataSheetLinkAudit(liveDataSheetId) {
      const result = await pool.query(
        `
          SELECT sheet.*
          FROM qianchuan_data_sheets AS sheet
          WHERE sheet.live_data_sheet_id IS NULL
            AND EXISTS (
              SELECT 1
              FROM qianchuan_live_sheet_link_versions AS version
              WHERE version.qianchuan_data_sheet_id = sheet.id
                AND version.next_live_data_sheet_id = $1
            )
          ORDER BY sheet.id ASC
        `,
        [liveDataSheetId]
      );
      return result.rows;
    },

    async listUnboundByLiveDataSheetLinkAuditForUpdate(liveDataSheetId) {
      const result = await pool.query(
        `
          SELECT sheet.*
          FROM qianchuan_data_sheets AS sheet
          WHERE sheet.live_data_sheet_id IS NULL
            AND EXISTS (
              SELECT 1
              FROM qianchuan_live_sheet_link_versions AS version
              WHERE version.qianchuan_data_sheet_id = sheet.id
                AND version.next_live_data_sheet_id = $1
            )
          ORDER BY sheet.id ASC
          FOR UPDATE OF sheet
        `,
        [liveDataSheetId]
      );
      return result.rows;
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

    async getByScheduleEntryIdForUpdate(scheduleEntryId) {
      const result = await pool.query(
        `
          SELECT *
          FROM qianchuan_data_sheets
          WHERE schedule_entry_id = $1
          LIMIT 1
          FOR UPDATE
        `,
        [scheduleEntryId]
      );
      return result.rows[0] || null;
    },

    async bindLiveDataSheet({
      qianchuanDataSheetId,
      liveDataSheetId,
      expectedRevision = null,
      reason,
      actorId = null,
      actorName = null,
    }) {
      const current = await pool.query(
        `
          SELECT *
          FROM qianchuan_data_sheets
          WHERE id = $1
          FOR UPDATE
        `,
        [qianchuanDataSheetId]
      );
      const sheet = current.rows[0] || null;
      if (!sheet) return { status: "not_found", sheet: null };
      if (
        expectedRevision !== null &&
        expectedRevision !== undefined &&
        Number(sheet.revision) !== Number(expectedRevision)
      ) {
        return { status: "revision_conflict", sheet };
      }
      const existing = await pool.query(
        `
          SELECT id
          FROM qianchuan_data_sheets
          WHERE live_data_sheet_id = $1
            AND id <> $2
          FOR UPDATE
        `,
        [liveDataSheetId, qianchuanDataSheetId]
      );
      if (existing.rows[0]) {
        return { status: "live_sheet_already_bound", sheet };
      }
      const updated = await pool.query(
        `
          UPDATE qianchuan_data_sheets
          SET
            live_data_sheet_id = $1,
            updated_at = NOW(),
            revision = revision + 1
          WHERE id = $2
          RETURNING *
        `,
        [liveDataSheetId, qianchuanDataSheetId]
      );
      const next = updated.rows[0] || null;
      if (!next) return { status: "not_found", sheet: null };
      await pool.query(
        `
          INSERT INTO qianchuan_live_sheet_link_versions (
            qianchuan_data_sheet_id,
            previous_live_data_sheet_id,
            next_live_data_sheet_id,
            reason,
            actor_id,
            actor_name
          )
          VALUES ($1, $2, $3, $4, $5, $6)
        `,
        [
          qianchuanDataSheetId,
          sheet.live_data_sheet_id || null,
          liveDataSheetId,
          String(reason || "人工关联实际直播数据单"),
          actorId || null,
          actorName || null,
        ]
      );
      return { status: "bound", sheet: next };
    },

    async getSheetForUpdate(id) {
      const result = await pool.query(
        `
          SELECT
            sheet.*,
            source.schedule_entry_id AS live_source_schedule_entry_id,
            (source.id IS NULL AND sheet.live_data_sheet_id IS NOT NULL) AS live_source_missing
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
      const actualContext = await resolveActualRoomContext(pool, input);
      const result = await pool.query(
        `
          UPDATE qianchuan_data_sheets
          SET
            room_id = COALESCE(
              NULLIF($8::jsonb ->> 'room_id', '')::smallint,
              room_id
            ),
            room_name = $1,
            host_name = $2,
            account_name = $3,
            operator_name = $4,
            start_minute = $5,
            end_minute = $6,
            notes = $7,
            actual_context = $8::jsonb,
            context_overridden = ($8::jsonb <> '{}'::jsonb),
            updated_at = NOW(), revision = revision + 1
          WHERE id = $9 AND ($10::bigint IS NULL OR revision = $10)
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
          JSON.stringify(actualContext),
          id,
          input.expected_revision ?? null,
        ]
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
