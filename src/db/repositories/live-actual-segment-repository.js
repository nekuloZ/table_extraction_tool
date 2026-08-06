const { withTransaction } = require("./transaction");

function repositoryError(message, status = 409) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}

async function upsertQianchuanContext(client, liveSheet) {
  const result = await client.query(
    `
      INSERT INTO qianchuan_data_sheets (
        schedule_entry_id, live_data_sheet_id, business_date, room_name,
        host_name, account_name, operator_name, start_minute, end_minute,
        context_overridden
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, TRUE)
      ON CONFLICT (live_data_sheet_id)
      DO UPDATE SET
        business_date = EXCLUDED.business_date,
        room_name = EXCLUDED.room_name,
        host_name = EXCLUDED.host_name,
        account_name = EXCLUDED.account_name,
        operator_name = EXCLUDED.operator_name,
        start_minute = EXCLUDED.start_minute,
        end_minute = EXCLUDED.end_minute,
        context_overridden = TRUE,
        updated_at = NOW(),
        revision = qianchuan_data_sheets.revision + 1
      RETURNING *
    `,
    [
      liveSheet.schedule_entry_id,
      liveSheet.id,
      liveSheet.business_date,
      liveSheet.room_name,
      liveSheet.host_name,
      liveSheet.account_name,
      liveSheet.operator_name || null,
      liveSheet.start_minute,
      liveSheet.end_minute,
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

function createLiveActualSegmentRepository(pool) {
  return {
    async updateLiveContextAndSyncQianchuan({
      liveDataSheetId,
      context,
      continuation = null,
    }) {
      return withTransaction(pool, async (client) => {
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
        if (current.schedule_entry_id !== null) {
          await client.query("SELECT pg_advisory_xact_lock($1)", [
            Number(current.schedule_entry_id),
          ]);
        }
        await assertNoActualSegmentOverlap(client, {
          scheduleEntryId: current.schedule_entry_id,
          range: context,
          excludeLiveDataSheetId: liveDataSheetId,
        });
        const updated = await client.query(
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
              continuation_mode = COALESCE($11, continuation_mode),
              predecessor_sheet_id = CASE
                WHEN $11::text IS NULL THEN predecessor_sheet_id
                ELSE $12
              END,
              context_overridden = TRUE,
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
            continuation?.mode || null,
            continuation?.predecessorSheetId ?? null,
          ]
        );
        const liveSheet = updated.rows[0] || null;
        if (!liveSheet) return null;
        const qianchuanSheet = await upsertQianchuanContext(client, liveSheet);
        return { liveSheet, qianchuanSheet };
      });
    },

    async createActualSegment({ sourceSheetId, range }) {
      return withTransaction(pool, async (client) => {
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

        // 同一原排班的续播段串行编号，避免并发新增时出现重复段次。
        await client.query("SELECT pg_advisory_xact_lock($1)", [
          Number(sourceSheet.schedule_entry_id),
        ]);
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
              schedule_entry_id, segment_no, business_date, room_name,
              host_name, account_name, operator_name, product_name,
              start_minute, end_minute, schedule_notes, context_overridden,
              locked_at
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, TRUE, NOW())
            RETURNING *
          `,
          [
            sourceSheet.schedule_entry_id,
            Number(segmentResult.rows[0].next_segment_no),
            sourceSheet.business_date,
            sourceSheet.room_name,
            sourceSheet.host_name,
            sourceSheet.account_name,
            sourceSheet.operator_name || null,
            sourceSheet.product_name || null,
            range.start_minute,
            range.end_minute,
            sourceSheet.schedule_notes || null,
          ]
        );
        const liveSheet = inserted.rows[0];
        const qianchuanSheet = await upsertQianchuanContext(client, liveSheet);
        return { liveSheet, qianchuanSheet };
      });
    },

    async deleteActualSegment({ liveDataSheetId }) {
      return withTransaction(pool, async (client) => {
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
          throw repositoryError("排班生成的主数据单不能删除");
        }
        if (current.schedule_entry_id !== null) {
          await client.query("SELECT pg_advisory_xact_lock($1)", [
            Number(current.schedule_entry_id),
          ]);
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
          throw repositoryError("该续播数据单仍被后续数据单引用，请先处理后续续播");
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
          throw repositoryError("该续播数据单仍被后续千川数据引用，请先处理后续续播");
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
      });
    },
  };
}

module.exports = {
  createLiveActualSegmentRepository,
};
