const { Pool } = require("pg");
const { MIGRATIONS } = require("./migrations");

function toShanghaiDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );
  return `${values.year}-${values.month}-${values.day}`;
}

function createSnapshotRepository(pool) {
  return {
    async insertSnapshot(snapshot) {
      const result = await pool.query(
        `
          INSERT INTO snapshots (
            business_date, source_ip, image_object_key, original_filename,
            mime_type, image_width, image_height, file_size, status,
            ocr_request_id, ocr_elapsed_ms, metrics, modules, ocr_raw,
            error_message, live_data_sheet_id, qianchuan_data_sheet_id
          )
          VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9,
            $10, $11, $12, $13, $14, $15, $16, $17
          )
          RETURNING *
        `,
        [
          snapshot.businessDate,
          snapshot.sourceIp || null,
          snapshot.imageObjectKey,
          snapshot.originalFilename,
          snapshot.mimeType,
          snapshot.imageWidth,
          snapshot.imageHeight,
          snapshot.fileSize,
          snapshot.status,
          snapshot.ocrRequestId || null,
          snapshot.ocrElapsedMs || null,
          snapshot.metrics || {},
          snapshot.modules || {},
          snapshot.ocrRaw || null,
          snapshot.errorMessage || null,
          snapshot.liveDataSheetId || null,
          snapshot.qianchuanDataSheetId || null,
        ]
      );
      return result.rows[0];
    },

    async getPreviousSnapshot(businessDate, currentId) {
      const result = await pool.query(
        `
          SELECT *
          FROM snapshots
          WHERE business_date = $1
            AND id < $2
            AND status = 'success'
          ORDER BY id DESC
          LIMIT 1
        `,
        [businessDate, currentId]
      );
      return result.rows[0] || null;
    },

    async listSnapshots(businessDate) {
      const result = await pool.query(
        `
          SELECT
            id, uploaded_at, business_date, source_ip, image_object_key,
            original_filename, mime_type, image_width, image_height,
            file_size, status, ocr_request_id, ocr_elapsed_ms,
            metrics, modules, error_message
          FROM snapshots
          WHERE business_date = $1
          ORDER BY id DESC
        `,
        [businessDate]
      );
      return result.rows;
    },

    async getSnapshot(id) {
      const result = await pool.query(
        "SELECT * FROM snapshots WHERE id = $1 LIMIT 1",
        [id]
      );
      return result.rows[0] || null;
    },
  };
}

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
          ON CONFLICT (schedule_entry_id) DO NOTHING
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
          WHERE schedule_entry_id = $1
          LIMIT 1
        `,
        [snapshot.schedule_entry_id]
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
            updated_at = NOW()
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
          SET status = 'processing', error_message = NULL, updated_at = NOW()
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
            updated_at = NOW()
          WHERE id = $8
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
        ]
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
            updated_at = NOW()
          WHERE id = $4
          RETURNING *
        `,
        [
          input.manual_overrides || {},
          input.final_metrics || {},
          input.notes || null,
          id,
        ]
      );
      return result.rows[0] || null;
    },

    async markFailed(id, message) {
      const result = await pool.query(
        `
          UPDATE qianchuan_data_sheets
          SET status = 'failed', error_message = $1, updated_at = NOW()
          WHERE id = $2
          RETURNING *
        `,
        [message, id]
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
            updated_at = NOW()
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
            updated_at = NOW()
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
        ]
      );
      return result.rows[0] || null;
    },

    async updateContinuation(id, predecessorSheetId) {
      const result = await pool.query(
        `
          UPDATE qianchuan_data_sheets
          SET predecessor_sheet_id = $1, updated_at = NOW()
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
            updated_at = NOW()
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
            updated_at = NOW()
          WHERE id = $1
          RETURNING *
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async setContinuation(id, mode, predecessorSheetId) {
      const result = await pool.query(
        `
          UPDATE qianchuan_data_sheets
          SET
            continuation_mode = $1,
            predecessor_sheet_id = $2,
            updated_at = NOW()
          WHERE id = $3
          RETURNING *
        `,
        [mode, predecessorSheetId, id]
      );
      return result.rows[0] || null;
    },
  };
}

function createLiveDataSheetRepository(pool) {
  return {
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

    async getByScheduleEntryId(scheduleEntryId) {
      const result = await pool.query(
        `
          SELECT *
          FROM live_data_sheets
          WHERE schedule_entry_id = $1
          LIMIT 1
        `,
        [scheduleEntryId]
      );
      return result.rows[0] || null;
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
            schedule_entry_id, business_date, room_name, host_name,
            account_name, operator_name, start_minute, end_minute,
            schedule_notes
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
          ON CONFLICT (schedule_entry_id) DO NOTHING
          RETURNING *
        `,
        [
          snapshot.schedule_entry_id,
          snapshot.business_date,
          snapshot.room_name,
          snapshot.host_name,
          snapshot.account_name,
          snapshot.operator_name || null,
          snapshot.start_minute,
          snapshot.end_minute,
          snapshot.schedule_notes || null,
        ]
      );
      if (result.rows[0]) return result.rows[0];
      const existing = await pool.query(
        `
          SELECT *
          FROM live_data_sheets
          WHERE schedule_entry_id = $1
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
            room_name = $2,
            host_name = $3,
            account_name = $4,
            operator_name = $5,
            start_minute = $6,
            end_minute = $7,
            schedule_notes = $8,
            updated_at = NOW()
          WHERE id = $9
            AND context_overridden = FALSE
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
          snapshot.schedule_notes || null,
          id,
        ]
      );
      return result.rows[0] || null;
    },

    async updateContinuation(id, predecessorSheetId) {
      const result = await pool.query(
        `
          UPDATE live_data_sheets
          SET predecessor_sheet_id = $1, updated_at = NOW()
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
            updated_at = NOW()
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
            updated_at = NOW()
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

    async markFailed(id, message) {
      const result = await pool.query(
        `
          UPDATE live_data_sheets
          SET status = 'failed', error_message = $1, updated_at = NOW()
          WHERE id = $2
          RETURNING *
        `,
        [message, id]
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
            notes = $3,
            upstream_changed = $4,
            status = 'completed',
            confirmed_at = NOW(),
            locked_at = COALESCE(locked_at, NOW()),
            updated_at = NOW()
          WHERE id = $5
          RETURNING *
        `,
        [
          input.manual_overrides || {},
          input.final_metrics || {},
          input.notes || null,
          Boolean(input.upstream_changed),
          id,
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
            updated_at = NOW()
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
            updated_at = NOW()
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

    async markUpstreamChanged(id) {
      const result = await pool.query(
        `
          UPDATE live_data_sheets
          SET
            upstream_changed = TRUE,
            status = 'needs_review',
            updated_at = NOW()
          WHERE id = $1
          RETURNING *
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async updateContext(id, input) {
      const result = await pool.query(
        `
          UPDATE live_data_sheets
          SET
            room_name = $1,
            host_name = $2,
            account_name = $3,
            operator_name = $4,
            product_name = $5,
            start_minute = $6,
            end_minute = $7,
            notes = $8,
            context_overridden = TRUE,
            locked_at = COALESCE(locked_at, NOW()),
            updated_at = NOW()
          WHERE id = $9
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
          id,
        ]
      );
      return result.rows[0] || null;
    },

    async setContinuation(id, mode, predecessorSheetId) {
      const result = await pool.query(
        `
          UPDATE live_data_sheets
          SET
            continuation_mode = $1,
            predecessor_sheet_id = $2,
            updated_at = NOW()
          WHERE id = $3
          RETURNING *
        `,
        [mode, predecessorSheetId, id]
      );
      return result.rows[0] || null;
    },
  };
}

function createScheduleRepository(pool) {
  return {
    async listRooms() {
      const result = await pool.query(
        `
          SELECT slot_index, name
          FROM schedule_rooms
          ORDER BY slot_index
        `
      );
      return result.rows;
    },

    async findRoomByName(name) {
      const result = await pool.query(
        `
          SELECT slot_index, name
          FROM schedule_rooms
          WHERE LOWER(name) = LOWER($1)
          LIMIT 1
        `,
        [name]
      );
      return result.rows[0] || null;
    },

    async renameRoom(slotIndex, name) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const current = await client.query(
          `
            SELECT slot_index, name
            FROM schedule_rooms
            WHERE slot_index = $1
            FOR UPDATE
          `,
          [slotIndex]
        );
        if (!current.rows[0]) {
          await client.query("ROLLBACK");
          return null;
        }
        await client.query(
          `
            UPDATE schedule_entries
            SET room_name = $1, updated_at = NOW()
            WHERE room_name = $2
          `,
          [name, current.rows[0].name]
        );
        await client.query(
          `
            UPDATE schedule_streamers
            SET
              room_names = (
                SELECT COALESCE(
                  jsonb_agg(
                    to_jsonb(
                      CASE
                        WHEN room.value = $2 THEN $1
                        ELSE room.value
                      END
                    )
                    ORDER BY room.position
                  ),
                  '[]'::jsonb
                )
                FROM jsonb_array_elements_text(room_names)
                  WITH ORDINALITY AS room(value, position)
              ),
              updated_at = NOW()
            WHERE EXISTS (
              SELECT 1
              FROM jsonb_array_elements_text(room_names) AS used(value)
              WHERE used.value = $2
            )
          `,
          [name, current.rows[0].name]
        );
        const updated = await client.query(
          `
            UPDATE schedule_rooms
            SET name = $1, updated_at = NOW()
            WHERE slot_index = $2
            RETURNING slot_index, name
          `,
          [name, slotIndex]
        );
        await client.query("COMMIT");
        return updated.rows[0];
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },

    async listStreamers() {
      const result = await pool.query(
        `
          SELECT id, name, room_names, is_active
          FROM schedule_streamers
          ORDER BY is_active DESC, name, id
        `
      );
      return result.rows;
    },

    async getStreamer(id) {
      const result = await pool.query(
        `
          SELECT id, name, room_names, is_active
          FROM schedule_streamers
          WHERE id = $1
          LIMIT 1
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async findStreamerByName(name) {
      const result = await pool.query(
        `
          SELECT id, name, room_names, is_active
          FROM schedule_streamers
          WHERE LOWER(name) = LOWER($1)
          LIMIT 1
        `,
        [name]
      );
      return result.rows[0] || null;
    },

    async findStreamersByNames(names) {
      if (!names.length) return [];
      const result = await pool.query(
        `
          SELECT id, name, room_names, is_active
          FROM schedule_streamers
          WHERE LOWER(name) = ANY($1::text[])
        `,
        [names.map((name) => name.toLowerCase())]
      );
      return result.rows;
    },

    async createStreamer(streamer) {
      const result = await pool.query(
        `
          INSERT INTO schedule_streamers (name, room_names, is_active)
          VALUES ($1, $2, $3)
          RETURNING id, name, room_names, is_active
        `,
        [streamer.name, JSON.stringify(streamer.roomNames || []), streamer.isActive]
      );
      return result.rows[0];
    },

    async updateStreamer(id, streamer, previousName) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        if (streamer.name !== previousName) {
          await client.query(
            `
              UPDATE schedule_entries
              SET
                host_names = (
                  SELECT COALESCE(
                    jsonb_agg(
                      to_jsonb(
                        CASE
                          WHEN LOWER(host.value) = LOWER($1) THEN $2
                          ELSE host.value
                        END
                      )
                      ORDER BY host.position
                    ),
                    '[]'::jsonb
                  )
                  FROM jsonb_array_elements_text(host_names)
                    WITH ORDINALITY AS host(value, position)
                ),
                updated_at = NOW()
              WHERE EXISTS (
                SELECT 1
                FROM jsonb_array_elements_text(host_names) AS used(value)
                WHERE LOWER(used.value) = LOWER($1)
              )
            `,
            [previousName, streamer.name]
          );
        }
        const result = await client.query(
          `
            UPDATE schedule_streamers
            SET
              name = $1,
              room_names = $2,
              is_active = $3,
              updated_at = NOW()
            WHERE id = $4
            RETURNING id, name, room_names, is_active
          `,
          [
            streamer.name,
            JSON.stringify(streamer.roomNames || []),
            streamer.isActive,
            id,
          ]
        );
        await client.query("COMMIT");
        return result.rows[0] || null;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },

    async isStreamerUsed(id) {
      const result = await pool.query(
        `
          SELECT 1
          FROM schedule_streamers streamer
          JOIN schedule_entries entry
            ON EXISTS (
              SELECT 1
              FROM jsonb_array_elements_text(entry.host_names) AS host(value)
              WHERE LOWER(host.value) = LOWER(streamer.name)
            )
          WHERE streamer.id = $1
          LIMIT 1
        `,
        [id]
      );
      return Boolean(result.rows[0]);
    },

    async deleteStreamer(id) {
      const result = await pool.query(
        `
          DELETE FROM schedule_streamers
          WHERE id = $1
          RETURNING id
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async listEntries(scheduleDate) {
      const result = await pool.query(
        `
          SELECT *
          FROM schedule_entries
          WHERE schedule_date = $1
          ORDER BY room_name, start_minute, end_minute, id
        `,
        [scheduleDate]
      );
      return result.rows;
    },

    async listEntriesForTimelineDay(scheduleDate) {
      const result = await pool.query(
        `
          SELECT *
          FROM schedule_entries
          WHERE (
              schedule_date + start_minute * INTERVAL '1 minute'
            ) < ($1::date + INTERVAL '1 day')
            AND (
              schedule_date + end_minute * INTERVAL '1 minute'
            ) > $1::date
          ORDER BY room_name, schedule_date, start_minute, end_minute, id
        `,
        [scheduleDate]
      );
      return result.rows;
    },

    async listWeekEntries(startDate, endDate, roomName) {
      const result = await pool.query(
        `
          SELECT *
          FROM schedule_entries
          WHERE room_name = $3
            AND (
              schedule_date + start_minute * INTERVAL '1 minute'
            ) < $2::date
            AND (
              schedule_date + end_minute * INTERVAL '1 minute'
            ) > $1::date
          ORDER BY schedule_date, start_minute, end_minute, id
        `,
        [startDate, endDate, roomName]
      );
      return result.rows;
    },

    async getEntry(id) {
      const result = await pool.query(
        "SELECT * FROM schedule_entries WHERE id = $1 LIMIT 1",
        [id]
      );
      return result.rows[0] || null;
    },

    async findOverlap(entry, excludeId = null) {
      const result = await pool.query(
        `
          SELECT *
          FROM schedule_entries
          WHERE room_name = $2
            AND (
              schedule_date + start_minute * INTERVAL '1 minute'
            ) < (
              $1::date + $4 * INTERVAL '1 minute'
            )
            AND (
              schedule_date + end_minute * INTERVAL '1 minute'
            ) > (
              $1::date + $3 * INTERVAL '1 minute'
            )
            AND ($5::bigint IS NULL OR id <> $5)
          ORDER BY schedule_date, start_minute
          LIMIT 1
        `,
        [
          entry.scheduleDate,
          entry.roomName,
          entry.startMinute,
          entry.endMinute,
          excludeId,
        ]
      );
      return result.rows[0] || null;
    },

    async createEntry(entry) {
      const result = await pool.query(
        `
          INSERT INTO schedule_entries (
            schedule_date, room_name, start_minute, end_minute,
            host_names, account_name, operator_name, notes, source
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
          RETURNING *
        `,
        [
          entry.scheduleDate,
          entry.roomName,
          entry.startMinute,
          entry.endMinute,
          JSON.stringify(entry.hostNames || []),
          entry.accountName || null,
          entry.operatorName || null,
          entry.notes || null,
          entry.source || "manual",
        ]
      );
      return result.rows[0];
    },

    async updateEntry(id, entry) {
      const result = await pool.query(
        `
          UPDATE schedule_entries
          SET
            schedule_date = $1,
            room_name = $2,
            start_minute = $3,
            end_minute = $4,
            host_names = $5,
            account_name = $6,
            operator_name = $7,
            notes = $8,
            updated_at = NOW()
          WHERE id = $9
          RETURNING *
        `,
        [
          entry.scheduleDate,
          entry.roomName,
          entry.startMinute,
          entry.endMinute,
          JSON.stringify(entry.hostNames || []),
          entry.accountName || null,
          entry.operatorName || null,
          entry.notes || null,
          id,
        ]
      );
      return result.rows[0] || null;
    },

    async deleteEntry(id) {
      const result = await pool.query(
        "DELETE FROM schedule_entries WHERE id = $1 RETURNING id",
        [id]
      );
      return result.rows[0] || null;
    },

    async replaceGroup(group) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(
          `
            DELETE FROM schedule_entries
            WHERE schedule_date = $1 AND room_name = $2
          `,
          [group.scheduleDate, group.roomName]
        );
        const rows = [];
        for (const entry of group.entries) {
          const result = await client.query(
            `
              INSERT INTO schedule_entries (
                schedule_date, room_name, start_minute, end_minute,
                host_names, account_name, operator_name, notes, source
              )
              VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'import')
              RETURNING *
            `,
            [
              group.scheduleDate,
              group.roomName,
              entry.startMinute,
              entry.endMinute,
              JSON.stringify(entry.hostNames || []),
              entry.accountName || null,
              entry.operatorName || null,
              entry.notes || null,
            ]
          );
          rows.push(result.rows[0]);
        }
        await client.query("COMMIT");
        return rows;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },

    async copyDay(sourceDate, targetDate) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const source = await client.query(
          `
            SELECT *
            FROM schedule_entries
            WHERE schedule_date = $1
            ORDER BY room_name, start_minute, end_minute, id
          `,
          [sourceDate]
        );
        if (!source.rows.length) {
          await client.query("ROLLBACK");
          return [];
        }
        await client.query(
          "DELETE FROM schedule_entries WHERE schedule_date = $1",
          [targetDate]
        );
        const copied = await client.query(
          `
            INSERT INTO schedule_entries (
              schedule_date, room_name, start_minute, end_minute,
              host_names, account_name, operator_name, notes, source
            )
            SELECT
              $2, room_name, start_minute, end_minute,
              host_names, account_name, operator_name, notes, 'manual'
            FROM schedule_entries
            WHERE schedule_date = $1
            ORDER BY room_name, start_minute, end_minute, id
            RETURNING *
          `,
          [sourceDate, targetDate]
        );
        await client.query("COMMIT");
        return copied.rows;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },

    async copyWeek(sourceStart, targetStart) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const sourceEnd = await client.query(
          "SELECT ($1::date + INTERVAL '7 days')::date AS value",
          [sourceStart]
        );
        const targetEnd = await client.query(
          "SELECT ($1::date + INTERVAL '7 days')::date AS value",
          [targetStart]
        );
        const source = await client.query(
          `
            SELECT 1
            FROM schedule_entries
            WHERE schedule_date >= $1 AND schedule_date < $2
            LIMIT 1
          `,
          [sourceStart, sourceEnd.rows[0].value]
        );
        if (!source.rows.length) {
          await client.query("ROLLBACK");
          return [];
        }
        await client.query(
          `
            DELETE FROM schedule_entries
            WHERE schedule_date >= $1 AND schedule_date < $2
          `,
          [targetStart, targetEnd.rows[0].value]
        );
        const copied = await client.query(
          `
            INSERT INTO schedule_entries (
              schedule_date, room_name, start_minute, end_minute,
              host_names, account_name, operator_name, notes, source
            )
            SELECT
              schedule_date + ($2::date - $1::date),
              room_name, start_minute, end_minute,
              host_names, account_name, operator_name, notes, 'manual'
            FROM schedule_entries
            WHERE schedule_date >= $1 AND schedule_date < $3
            ORDER BY schedule_date, room_name, start_minute, id
            RETURNING *
          `,
          [sourceStart, targetStart, sourceEnd.rows[0].value]
        );
        await client.query("COMMIT");
        return copied.rows;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
  };
}

async function migrate(pool) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const migration of MIGRATIONS) {
      await client.query(migration);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

function createDatabase({ connectionString, pool } = {}) {
  const databasePool =
    pool ||
    new Pool({
      connectionString,
      max: 10,
      idleTimeoutMillis: 30_000,
    });

  return {
    pool: databasePool,
    repository: createSnapshotRepository(databasePool),
    scheduleRepository: createScheduleRepository(databasePool),
    liveDataSheetRepository: createLiveDataSheetRepository(databasePool),
    qianchuanDataSheetRepository: createQianchuanDataSheetRepository(databasePool),
    migrate: () => migrate(databasePool),
    close: () => databasePool.end(),
  };
}

module.exports = {
  MIGRATIONS,
  createDatabase,
  createLiveDataSheetRepository,
  createQianchuanDataSheetRepository,
  createScheduleRepository,
  createSnapshotRepository,
  migrate,
  toShanghaiDate,
};
