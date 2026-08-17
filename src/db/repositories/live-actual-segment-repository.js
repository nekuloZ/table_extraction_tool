const { sheetError } = require("../../services/sheet-errors");

function repositoryError(message, { status = 409, code = "SHEET_INVALID_REQUEST" } = {}) {
  return sheetError(message, { status, code });
}

function jsonObject(value) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value
    : {};
}

async function resolveActualRoomContext(client, context, fallbackRoomId) {
  const actualContext = { ...jsonObject(context.actual_context) };
  if (!Object.prototype.hasOwnProperty.call(actualContext, "room_name")) {
    return actualContext;
  }
  const result = await client.query(
    `
      SELECT slot_index
      FROM schedule_rooms
      WHERE LOWER(BTRIM(name)) = LOWER(BTRIM($1))
    `,
    [actualContext.room_name]
  );
  const room = result.rows.length === 1 ? result.rows[0] : null;
  if (!room) {
    throw repositoryError("实际直播间无法唯一映射到直播间字典", {
      code: "SHEET_PREDECESSOR_INVALID",
    });
  }
  actualContext.room_id = Number(room.slot_index ?? fallbackRoomId);
  return actualContext;
}

async function upsertQianchuanContext(client, liveSheet) {
  const result = await client.query(
    `
      INSERT INTO qianchuan_data_sheets (
        schedule_entry_id, live_data_sheet_id, room_id, room_name_snapshot,
        business_date, room_name, host_name, account_name, operator_name,
        start_minute, end_minute, schedule_context, actual_context,
        source_schedule_revision, source_schedule_fingerprint,
        context_overridden
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb, $14, $15, $16)
      ON CONFLICT (live_data_sheet_id)
      DO UPDATE SET
        room_id = EXCLUDED.room_id,
        room_name_snapshot = EXCLUDED.room_name_snapshot,
        business_date = EXCLUDED.business_date,
        room_name = EXCLUDED.room_name,
        host_name = EXCLUDED.host_name,
        account_name = EXCLUDED.account_name,
        operator_name = EXCLUDED.operator_name,
        start_minute = EXCLUDED.start_minute,
        end_minute = EXCLUDED.end_minute,
        schedule_context = EXCLUDED.schedule_context,
        actual_context = EXCLUDED.actual_context,
        source_schedule_revision = EXCLUDED.source_schedule_revision,
        source_schedule_fingerprint = EXCLUDED.source_schedule_fingerprint,
        context_overridden = EXCLUDED.context_overridden,
        updated_at = NOW(),
        revision = qianchuan_data_sheets.revision + 1
      RETURNING *
    `,
    [
      liveSheet.schedule_entry_id,
      liveSheet.id,
      liveSheet.room_id,
      liveSheet.room_name_snapshot || liveSheet.room_name,
      liveSheet.business_date,
      liveSheet.room_name,
      liveSheet.host_name,
      liveSheet.account_name,
      liveSheet.operator_name || null,
      liveSheet.start_minute,
      liveSheet.end_minute,
      JSON.stringify(liveSheet.schedule_context || {}),
      JSON.stringify(liveSheet.actual_context || {}),
      Number(liveSheet.source_schedule_revision || 0),
      liveSheet.source_schedule_fingerprint || "",
      Object.keys(jsonObject(liveSheet.actual_context)).length > 0,
    ]
  );
  return result.rows[0];
}

async function assertNoActualSegmentOverlap(
  client,
  { scheduleEntryId, range, excludeLiveDataSheetId = null }
) {
  if (scheduleEntryId === null || scheduleEntryId === undefined) return;
  const overlap = await client.query(
    `
      SELECT id
      FROM live_data_sheets
      WHERE schedule_entry_id = $1
        AND start_minute < $3
        AND end_minute > $2
        AND ($4::bigint IS NULL OR id <> $4)
      LIMIT 1
    `,
    [scheduleEntryId, range.start_minute, range.end_minute, excludeLiveDataSheetId]
  );
  if (overlap.rows[0]) {
    throw repositoryError("实际直播时段不能与同一排班的已有数据单重叠");
  }
}

function createLiveActualSegmentRepository() {
  return {
    async syncQianchuanContext({ client, liveSheet }) {
      return upsertQianchuanContext(client, liveSheet);
    },

    async resolveActualContext({ client, context, fallbackRoomId }) {
      return resolveActualRoomContext(client, context, fallbackRoomId);
    },

    async updateLiveContext({
      client,
      liveDataSheetId,
      context,
      continuation = null,
    }) {
      const currentResult = await client.query(
          `
            SELECT *
            FROM live_data_sheets
            WHERE id = $1 AND ($2::bigint IS NULL OR revision = $2)
            FOR UPDATE
          `,
          [liveDataSheetId, context.expected_revision ?? null]
        );
      const current = currentResult.rows[0] || null;
      if (!current) return null;
      await assertNoActualSegmentOverlap(client, {
        scheduleEntryId: current.schedule_entry_id,
        range: context,
        excludeLiveDataSheetId: liveDataSheetId,
      });
      const actualContext = await resolveActualRoomContext(
        client,
        context,
        current.room_id
      );
      const updated = await client.query(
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
              actual_context = $11::jsonb,
              context_overridden = ($11::jsonb <> '{}'::jsonb),
              continuation_mode = COALESCE($12, continuation_mode),
              predecessor_sheet_id = CASE
                WHEN $12::text IS NULL THEN predecessor_sheet_id
                ELSE $13
              END,
              locked_at = COALESCE(locked_at, NOW()),
              updated_at = NOW(),
              revision = revision + 1
            WHERE id = $9 AND ($10::bigint IS NULL OR revision = $10)
            RETURNING *
          `,
          [
            context.room_name,
            context.host_name,
            context.account_name,
            context.operator_name || null,
            context.product_name || null,
            context.start_minute,
            context.end_minute,
            context.notes || null,
            liveDataSheetId,
            context.expected_revision ?? null,
            JSON.stringify(actualContext),
            continuation?.mode || null,
            continuation?.predecessorSheetId ?? null,
          ]
        );
      const liveSheet = updated.rows[0] || null;
      if (!liveSheet) return null;
      const qianchuanSheet = await upsertQianchuanContext(client, liveSheet);
      return { liveSheet, qianchuanSheet };
    },

    async createActualSegment({ client, sourceSheetId, range }) {
        const sourceResult = await client.query(
          `
            SELECT *
            FROM live_data_sheets
            WHERE id = $1
            FOR UPDATE
          `,
          [sourceSheetId]
        );
        const sourceSheet = sourceResult.rows[0] || null;
        if (!sourceSheet) return null;
        if (sourceSheet.schedule_entry_id === null) {
          throw repositoryError("对应排班已删除，不能新增实际直播数据单");
        }
        if (Number(range.start_minute) < Number(sourceSheet.end_minute)) {
          throw repositoryError("续播开始时间必须不早于前一段实际结束时间", {
            code: "SHEET_PREDECESSOR_INVALID",
          });
        }

        await assertNoActualSegmentOverlap(client, {
          scheduleEntryId: sourceSheet.schedule_entry_id,
          range,
        });
        const segmentResult = await client.query(
          `
            SELECT COALESCE(MAX(segment_no), 0) + 1 AS next_segment_no
            FROM live_data_sheets
            WHERE schedule_entry_id = $1
          `,
          [sourceSheet.schedule_entry_id]
        );
        const inserted = await client.query(
          `
            INSERT INTO live_data_sheets (
              schedule_entry_id, segment_no, room_id, room_name_snapshot,
              business_date, room_name, host_name, account_name, operator_name,
              product_name, start_minute, end_minute, schedule_notes,
              schedule_context, actual_context, source_schedule_revision,
              source_schedule_fingerprint, context_overridden, locked_at,
              continuation_mode, predecessor_sheet_id
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15::jsonb, $16, $17, TRUE, NOW(), 'manual_yes', $18)
            RETURNING *
          `,
          [
            sourceSheet.schedule_entry_id,
            Number(segmentResult.rows[0].next_segment_no),
            sourceSheet.room_id,
            sourceSheet.room_name_snapshot || sourceSheet.room_name,
            sourceSheet.business_date,
            sourceSheet.room_name,
            sourceSheet.host_name,
            sourceSheet.account_name,
            sourceSheet.operator_name || null,
            sourceSheet.product_name || null,
            range.start_minute,
            range.end_minute,
            sourceSheet.schedule_notes || null,
            JSON.stringify(sourceSheet.schedule_context || {}),
            JSON.stringify({
              ...jsonObject(sourceSheet.actual_context),
              room_id: sourceSheet.room_id,
              room_name: sourceSheet.room_name,
              host_name: sourceSheet.host_name,
              account_name: sourceSheet.account_name,
              operator_name: sourceSheet.operator_name || "",
              start_minute: range.start_minute,
              end_minute: range.end_minute,
              product_name: sourceSheet.product_name || null,
            }),
            Number(sourceSheet.source_schedule_revision || 0),
            sourceSheet.source_schedule_fingerprint || "",
            sourceSheet.id,
          ]
        );
        const liveSheet = inserted.rows[0];
        const qianchuanSheet = await upsertQianchuanContext(client, liveSheet);
        return { liveSheet, qianchuanSheet };
    },

    async deleteActualSegment({ client, liveDataSheetId }) {
        const currentResult = await client.query(
          `
            SELECT *
            FROM live_data_sheets
            WHERE id = $1
            FOR UPDATE
          `,
          [liveDataSheetId]
        );
        const current = currentResult.rows[0] || null;
        if (!current) return null;
        if (Number(current.segment_no || 1) <= 1) {
          throw repositoryError("排班生成的主数据单不能删除", {
            code: "SHEET_SEGMENT_HAS_FACTS",
          });
        }
        const facts = await client.query(
          `
            SELECT EXISTS (
              SELECT 1
              FROM live_data_sheets AS sheet
              WHERE sheet.id = $1
                AND (
                  sheet.current_snapshot_id IS NOT NULL
                  OR sheet.current_version_id IS NOT NULL
                  OR sheet.confirmed_version_id IS NOT NULL
                  OR sheet.raw_metrics <> '{}'::jsonb
                  OR sheet.normalized_metrics <> '{}'::jsonb
                  OR sheet.calculated_metrics <> '{}'::jsonb
                  OR sheet.final_metrics <> '{}'::jsonb
                  OR sheet.manual_overrides <> '{}'::jsonb
                )
            )
            OR EXISTS (
              SELECT 1 FROM snapshots WHERE live_data_sheet_id = $1
            ) AS has_facts
          `,
          [current.id]
        );
        if (facts.rows[0]?.has_facts) {
          throw repositoryError("已有指标、版本或截图证据的续播数据单不能删除", {
            code: "SHEET_SEGMENT_HAS_FACTS",
          });
        }
        const liveDependent = await client.query(
          `
            SELECT id
            FROM live_data_sheets
            WHERE predecessor_sheet_id = $1
            LIMIT 1
          `,
          [current.id]
        );
        if (liveDependent.rows[0]) {
          throw repositoryError("该续播数据单仍被后续数据单引用，请先处理后续续播", {
            code: "SHEET_SEGMENT_HAS_FACTS",
          });
        }

        const qianchuanDependent = await client.query(
          `
            SELECT child.id
            FROM qianchuan_data_sheets AS child
            JOIN qianchuan_data_sheets AS current_qianchuan
              ON current_qianchuan.id = child.predecessor_sheet_id
            WHERE current_qianchuan.live_data_sheet_id = $1
            LIMIT 1
          `,
          [current.id]
        );
        if (qianchuanDependent.rows[0]) {
          throw repositoryError("该续播数据单仍被后续千川数据引用，请先处理后续续播", {
            code: "SHEET_SEGMENT_HAS_FACTS",
          });
        }

        // 千川数据单由这条续播数据单派生；先删派生数据，避免外键置空后留下孤儿记录。
        await client.query(
          `
            DELETE FROM qianchuan_data_sheets
            WHERE live_data_sheet_id = $1
          `,
          [current.id]
        );
        const deleted = await client.query(
          `
            DELETE FROM live_data_sheets
            WHERE id = $1
            RETURNING *
          `,
          [current.id]
        );
        return deleted.rows[0] || null;
    },
  };
}

module.exports = {
  createLiveActualSegmentRepository,
};
