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

    // 保留选中业务日的全部记录，以及同真实账号/房间连续相接的前序证据。
    // UNION 去重使循环数据也能终止；统计集合仍由业务日和经营品单独限定。
    async listComparisonEvidenceIds({ startDate, endDate, roomId = null, accountName = null }) {
      const result = await pool.query(`
        WITH RECURSIVE nodes AS NOT MATERIALIZED (
          SELECT s.id, s.business_date, s.room_id, s.account_name,
            s.business_date + s.start_minute * INTERVAL '1 minute' AS start_at,
            s.business_date + s.end_minute * INTERVAL '1 minute' AS end_at,
            CASE WHEN COALESCE(s.account_id, c.live_account_id) IS NOT NULL
              THEN 'account:' || COALESCE(s.account_id, c.live_account_id)::text
              WHEN a.account_id IS NOT NULL THEN 'legacy:' || a.account_id::text
              ELSE 'name:' || COALESCE(s.account_name, '') END AS identity_key
          FROM live_data_sheets s
          LEFT JOIN comparison_account_aliases a ON a.room_id = s.room_id
            AND a.source = 'live' AND a.alias_key = LOWER(BTRIM(s.account_name))
          LEFT JOIN comparison_accounts c ON c.id = a.account_id
          WHERE s.occurrence_state = 'recorded'
        ), evidence(id) AS (
          SELECT id FROM nodes WHERE business_date BETWEEN $1::date AND $2::date
            AND ($3::smallint IS NULL OR room_id = $3::smallint)
            AND ($4::text IS NULL OR account_name = $4::text)
          UNION
          SELECT p.id FROM evidence e JOIN nodes n ON n.id = e.id
            JOIN nodes p ON p.room_id = n.room_id AND p.identity_key = n.identity_key
              AND p.end_at = n.start_at AND p.start_at < p.end_at AND n.start_at < n.end_at
        ) SELECT id FROM evidence ORDER BY id`, [startDate, endDate, roomId, accountName]);
      return result.rows.map(row => row.id);
    },
    async listComparisonRange({ startDate, endDate, roomId = null, accountName = null, evidenceIds }) {
      const result = await pool.query(
        `
          SELECT
            sheet.*,
            alias.account_id AS comparison_account_id,
            comparison.live_account_id AS mapped_live_account_id,
            live_account.display_name AS live_account_name,
            comparison.primary_display_name AS comparison_account_name,
            sheet.actual_streamer_id AS streamer_id,
            COALESCE(
              sheet.actual_streamer_name_snapshot,
              sheet.host_name
            ) AS actual_host_name_snapshot
          FROM live_data_sheets AS sheet
          LEFT JOIN comparison_account_aliases AS alias
            ON alias.room_id = sheet.room_id
           AND alias.source = 'live'
           AND alias.alias_key = LOWER(BTRIM(sheet.account_name))
          LEFT JOIN comparison_accounts AS comparison
            ON comparison.id = alias.account_id
          LEFT JOIN live_accounts AS live_account
            ON live_account.id = COALESCE(sheet.account_id, comparison.live_account_id)
          WHERE ${evidenceIds ? `sheet.id = ANY($5::bigint[])
            AND ($1::date IS NULL OR TRUE) AND ($2::date IS NULL OR TRUE)
            AND ($3::smallint IS NULL OR TRUE) AND ($4::text IS NULL OR TRUE)` : `sheet.business_date >= $1::date
            AND sheet.business_date <= $2::date
            AND ($3::smallint IS NULL OR sheet.room_id = $3::smallint)
            AND ($4::text IS NULL OR sheet.account_name = $4::text)`}
            AND sheet.occurrence_state = 'recorded'
          ORDER BY sheet.business_date, sheet.start_minute, sheet.end_minute, sheet.id
        `,
        evidenceIds ? [startDate, endDate, roomId, accountName, evidenceIds] : [startDate, endDate, roomId, accountName]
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

    // 插件账号目标只读取实际数据单；前后一个业务日足以覆盖跨日直播，
    // 绝不在这里回查 schedule_entries。
    async listPluginTargetCandidates({ accountId, businessDate }) {
      const result = await pool.query(
        `
          SELECT *
          FROM live_data_sheets
          WHERE account_id = $1
            AND business_date >= ($2::date - INTERVAL '1 day')::date
            AND business_date <= $2::date
            AND status NOT IN ('not_started', 'completed')
          ORDER BY business_date, start_minute, end_minute, segment_no, id
        `,
        [accountId, businessDate]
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
            account_id,
            start_minute, end_minute, schedule_notes, schedule_context,
            source_schedule_revision, source_schedule_fingerprint,
            actual_streamer_id, actual_streamer_name_snapshot
          )
          VALUES ($1, 1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14, $15, $16, $17)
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
          snapshot.account_id ?? null,
          snapshot.start_minute,
          snapshot.end_minute,
          snapshot.schedule_notes || null,
          JSON.stringify(snapshot.schedule_context || {}),
          Number(snapshot.schedule_revision || 0),
          snapshot.schedule_fingerprint || "",
          snapshot.streamer_id ?? null,
          snapshot.streamer_id ? snapshot.host_name : null,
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
            account_id = COALESCE(
              NULLIF(actual_context ->> 'account_id', '')::bigint,
              $6::bigint
            ),
            operator_name = COALESCE(actual_context ->> 'operator_name', $7),
            start_minute = COALESCE(
              NULLIF(actual_context ->> 'start_minute', '')::smallint,
              $8::smallint
            ),
            end_minute = COALESCE(
              NULLIF(actual_context ->> 'end_minute', '')::smallint,
              $9::smallint
            ),
            schedule_notes = $10,
            room_name_snapshot = $3,
            schedule_context = $11::jsonb,
            source_schedule_revision = $12,
            source_schedule_fingerprint = $13,
            context_overridden = (actual_context <> '{}'::jsonb),
            actual_streamer_id = CASE
              WHEN occurrence_state = 'waiting'
                AND has_actual_input = FALSE
                AND actual_context = '{}'::jsonb
              THEN $14::bigint
              ELSE actual_streamer_id
            END,
            actual_streamer_name_snapshot = CASE
              WHEN occurrence_state = 'waiting'
                AND has_actual_input = FALSE
                AND actual_context = '{}'::jsonb
              THEN $15::text
              ELSE actual_streamer_name_snapshot
            END,
            updated_at = NOW(), revision = revision + 1
          WHERE id = $16
          RETURNING *
        `,
        [
          snapshot.business_date,
          snapshot.room_id,
          snapshot.room_name,
          snapshot.host_name,
          snapshot.account_name,
          snapshot.account_id ?? null,
          snapshot.operator_name || null,
          snapshot.start_minute,
          snapshot.end_minute,
          snapshot.schedule_notes || null,
          JSON.stringify(snapshot.schedule_context || {}),
          Number(snapshot.schedule_revision || 0),
          snapshot.schedule_fingerprint || "",
          snapshot.streamer_id ?? null,
          snapshot.streamer_id ? snapshot.host_name : null,
          id,
        ]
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
            occurrence_state = 'waiting',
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
            occurrence_state = 'recorded',
            confirmed_at = NOW(),
            locked_at = COALESCE(locked_at, NOW()),
            updated_at = NOW(), revision = revision + 1
          WHERE id = $7
            -- 已完成场次补录或恢复新指标版本后会回到 needs_review，
            -- 但仍保留 recorded 作为实际直播链事实，允许复核后再次确认。
            AND occurrence_state IN ('waiting', 'recorded')
            AND status = 'needs_review'
            AND ($8::bigint IS NULL OR revision = $8)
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
            occurrence_state = 'not_started',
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
          SET
            has_actual_input = TRUE,
            actual_input_at = COALESCE(actual_input_at, NOW()),
            updated_at = NOW(),
            revision = revision + 1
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
            actual_streamer_id = CASE
              WHEN $12::boolean THEN $13::bigint
              ELSE actual_streamer_id
            END,
            actual_streamer_name_snapshot = CASE
              WHEN $12::boolean THEN $14::text
              ELSE actual_streamer_name_snapshot
            END,
            has_actual_input = TRUE,
            actual_input_at = COALESCE(actual_input_at, NOW()),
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
          Object.prototype.hasOwnProperty.call(input, "actual_streamer_id"),
          input.actual_streamer_id ?? null,
          input.actual_streamer_name_snapshot ?? null,
        ]
      );
      return result.rows[0] || null;
    },

    async listContextVersions(id) {
      const result = await pool.query(
        `
          SELECT *
          FROM live_data_sheet_context_versions
          WHERE live_data_sheet_id = $1
          ORDER BY version_no DESC
        `,
        [id]
      );
      return result.rows;
    },

    async listActualTopologyCandidates(businessDate) {
      const result = await pool.query(
        `
          SELECT *
          FROM live_data_sheets
          WHERE business_date >= ($1::date - INTERVAL '1 day')::date
            AND business_date <= ($1::date + INTERVAL '1 day')::date
            AND (
              occurrence_state = 'recorded'
              OR (occurrence_state = 'waiting' AND has_actual_input = TRUE)
            )
          ORDER BY business_date, start_minute, end_minute, id
        `,
        [businessDate]
      );
      return result.rows;
    },

  };
}


module.exports = {
  createLiveDataSheetRepository,
};
