const { sheetError } = require("../../services/sheet-errors");

function repositoryError(message, { status = 409, code = "SHEET_INVALID_REQUEST" } = {}) {
  return sheetError(message, { status, code });
}

function jsonObject(value) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value
    : {};
}

function businessDateText(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? "" : value.toISOString().slice(0, 10);
  }
  return typeof value === "string" ? value.slice(0, 10) : "";
}

function actualContextSnapshot(sheet) {
  return {
    room_id: sheet.room_id ?? null,
    room_name: sheet.room_name ?? "",
    host_name: sheet.host_name ?? "",
    account_name: sheet.account_name ?? "",
    operator_name: sheet.operator_name ?? null,
    product_name: sheet.product_name ?? null,
    start_minute: sheet.start_minute ?? null,
    end_minute: sheet.end_minute ?? null,
    actual_streamer_id: sheet.actual_streamer_id ?? null,
    actual_streamer_name_snapshot:
      sheet.actual_streamer_name_snapshot ?? null,
    actual_context: jsonObject(sheet.actual_context),
  };
}

async function appendContextVersion(
  client,
  { previous, next, operation, reason = "", actorId = null, actorName = null }
) {
  const result = await client.query(
    `
      INSERT INTO live_data_sheet_context_versions (
        live_data_sheet_id, version_no, operation, reason,
        actor_id, actor_name, before_snapshot, after_snapshot
      )
      SELECT
        $1,
        COALESCE(MAX(version_no), 0) + 1,
        $2,
        $3,
        $4,
        $5,
        $6::jsonb,
        $7::jsonb
      FROM live_data_sheet_context_versions
      WHERE live_data_sheet_id = $1
      RETURNING *
    `,
    [
      next.id,
      operation,
      reason,
      actorId,
      actorName,
      JSON.stringify(actualContextSnapshot(previous)),
      JSON.stringify(actualContextSnapshot(next)),
    ]
  );
  return result.rows[0] || null;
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

async function assertNoActualSegmentOverlap(
  client,
  { context, range, excludeLiveDataSheetId = null }
) {
  const roomId = Number(context?.room_id);
  const accountName = String(context?.account_name || "").trim();
  const businessDate = businessDateText(context?.business_date);
  if (!Number.isInteger(roomId) || roomId <= 0 || !accountName || !businessDate) return;
  const overlap = await client.query(
    `
      SELECT id
      FROM live_data_sheets
      WHERE room_id = $1::smallint
        AND account_name = $2::text
        AND business_date >= ($3::date - INTERVAL '1 day')::date
        AND business_date <= ($3::date + INTERVAL '1 day')::date
        AND (business_date::timestamp + start_minute * INTERVAL '1 minute')
          < ($3::date::timestamp + $5 * INTERVAL '1 minute')
        AND (business_date::timestamp + end_minute * INTERVAL '1 minute')
          > ($3::date::timestamp + $4 * INTERVAL '1 minute')
        AND ($6::bigint IS NULL OR id <> $6)
      LIMIT 1
    `,
    [
      roomId,
      accountName,
      businessDate,
      range.start_minute,
      range.end_minute,
      excludeLiveDataSheetId,
    ]
  );
  if (overlap.rows[0]) {
    throw repositoryError("实际直播时段不能与同账号、同直播间的已有数据单重叠");
  }
}

function createLiveActualSegmentRepository() {
  return {
    async resolveActualContext({ client, context, fallbackRoomId }) {
      return resolveActualRoomContext(client, context, fallbackRoomId);
    },

    async updateLiveContext({
      client,
      liveDataSheetId,
      context,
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
      const actualContext = await resolveActualRoomContext(
        client,
        context,
        current.room_id
      );
      await assertNoActualSegmentOverlap(client, {
        context: {
          room_id: actualContext.room_id ?? current.room_id,
          account_name: context.account_name ?? current.account_name,
          business_date: current.business_date,
        },
        range: context,
        excludeLiveDataSheetId: liveDataSheetId,
      });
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
            Object.prototype.hasOwnProperty.call(context, "actual_streamer_id"),
            context.actual_streamer_id ?? null,
            context.actual_streamer_name_snapshot ?? null,
          ]
        );
      const liveSheet = updated.rows[0] || null;
      if (!liveSheet) return null;
      await appendContextVersion(client, {
        previous: current,
        next: liveSheet,
        operation: "actual_info_update",
        reason: String(context.audit_reason || ""),
        actorId: context.actor_id || null,
        actorName: context.actor_name || null,
      });
      return { liveSheet };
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
        if (Number(range.start_minute) < Number(sourceSheet.end_minute)) {
          throw repositoryError("续播开始时间必须不早于前一段实际结束时间", {
            code: "SHEET_PREDECESSOR_INVALID",
          });
        }

        await assertNoActualSegmentOverlap(client, {
          context: sourceSheet,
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
              occurrence_state,
              has_actual_input, actual_input_at, actual_streamer_id,
              actual_streamer_name_snapshot
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15::jsonb, $16, $17, TRUE, NOW(), 'waiting', TRUE, NOW(), $18, $19)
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
            sourceSheet.actual_streamer_id || null,
            sourceSheet.actual_streamer_name_snapshot || sourceSheet.host_name || null,
          ]
        );
        const liveSheet = inserted.rows[0];
        await appendContextVersion(client, {
          previous: {},
          next: liveSheet,
          operation: "actual_info_update",
          reason: "新增续播",
        });
        return { liveSheet };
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
  actualContextSnapshot,
  appendContextVersion,
  createLiveActualSegmentRepository,
};
