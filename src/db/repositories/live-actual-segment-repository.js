const { sheetError } = require("../../services/sheet-errors");
const {
  createAccountIntervalRepository,
} = require("./account-interval-repository");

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

function nonEmptyText(value) {
  const text = String(value ?? "").trim();
  return text || null;
}

function positiveInteger(value) {
  const numeric = Number(value);
  return Number.isInteger(numeric) && numeric > 0 ? numeric : null;
}

function sameText(left, right) {
  const normalizedLeft = nonEmptyText(left);
  const normalizedRight = nonEmptyText(right);
  return normalizedLeft !== null && normalizedLeft === normalizedRight;
}

function inheritedActualStreamer(sourceSheet) {
  const sourceStreamerId = positiveInteger(sourceSheet.actual_streamer_id);
  if (sourceStreamerId !== null) {
    return {
      id: sourceStreamerId,
      name:
        nonEmptyText(sourceSheet.actual_streamer_name_snapshot) ||
        nonEmptyText(sourceSheet.host_name),
    };
  }

  const scheduledStreamerId = positiveInteger(sourceSheet.scheduled_streamer_id);
  const scheduledHostName = nonEmptyText(sourceSheet.scheduled_host_name_snapshot);
  const actualHostName = nonEmptyText(
    jsonObject(sourceSheet.actual_context).host_name
  );
  if (
    scheduledStreamerId === null ||
    !scheduledHostName ||
    !sameText(sourceSheet.host_name, scheduledHostName) ||
    (actualHostName && !sameText(actualHostName, scheduledHostName))
  ) {
    return null;
  }
  return {
    id: scheduledStreamerId,
    name:
      nonEmptyText(sourceSheet.scheduled_streamer_name) || scheduledHostName,
  };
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

async function propagateActualStreamerIdentityToContinuations(
  client,
  sourceSheet
) {
  const streamerId = positiveInteger(sourceSheet.actual_streamer_id);
  const scheduleEntryId = positiveInteger(sourceSheet.schedule_entry_id);
  const sourceSegmentNo = Number(sourceSheet.segment_no || 1);
  const streamerName = nonEmptyText(sourceSheet.actual_streamer_name_snapshot);
  const sourceHostName = nonEmptyText(sourceSheet.host_name);
  if (
    streamerId === null ||
    scheduleEntryId === null ||
    !Number.isInteger(sourceSegmentNo) ||
    sourceSegmentNo < 1 ||
    !streamerName ||
    !sourceHostName
  ) {
    return [];
  }

  const result = await client.query(
    `
      WITH candidates AS (
        SELECT child.*, to_jsonb(child) AS previous_sheet
        FROM live_data_sheets AS child
        WHERE child.schedule_entry_id = $1
          AND child.segment_no > $2
          AND child.actual_streamer_id IS NULL
          AND child.has_actual_input = TRUE
          AND BTRIM(COALESCE(child.host_name, '')) = BTRIM($5)
          AND (
            NULLIF(BTRIM(COALESCE(child.actual_context ->> 'host_name', '')), '') IS NULL
            OR BTRIM(child.actual_context ->> 'host_name') = BTRIM($5)
          )
          AND (
            NULLIF(BTRIM(COALESCE(child.actual_streamer_name_snapshot, '')), '') IS NULL
            OR BTRIM(child.actual_streamer_name_snapshot) = BTRIM($4)
            OR BTRIM(child.actual_streamer_name_snapshot) = BTRIM($5)
          )
          AND NOT EXISTS (
            SELECT 1
            FROM live_data_sheets AS intermediate
            WHERE intermediate.schedule_entry_id = child.schedule_entry_id
              AND intermediate.segment_no > $2
              AND intermediate.segment_no < child.segment_no
              AND intermediate.actual_streamer_id IS NOT NULL
              AND intermediate.actual_streamer_id <> $3
          )
          AND EXISTS (
            SELECT 1
            FROM live_data_sheet_context_versions AS version
            WHERE version.live_data_sheet_id = child.id
              AND version.operation = 'actual_info_update'
              AND version.reason = '新增续播'
          )
          AND NOT EXISTS (
            SELECT 1
            FROM live_data_sheet_context_versions AS version
            WHERE version.live_data_sheet_id = child.id
              AND NULLIF(BTRIM(COALESCE(version.after_snapshot ->> 'actual_streamer_id', '')), '') IS NOT NULL
          )
        FOR UPDATE OF child
      ),
      updated AS (
        UPDATE live_data_sheets AS child
        SET
          actual_streamer_id = $3,
          actual_streamer_name_snapshot = $4,
          updated_at = NOW(),
          revision = child.revision + 1
        FROM candidates
        WHERE child.id = candidates.id
        RETURNING child.*, candidates.previous_sheet
      )
      SELECT * FROM updated
    `,
    [scheduleEntryId, sourceSegmentNo, streamerId, streamerName, sourceHostName]
  );
  for (const child of result.rows) {
    await appendContextVersion(client, {
      previous: jsonObject(child.previous_sheet),
      next: child,
      operation: "actual_info_update",
      reason: "由前序实际主播身份同步",
    });
  }
  return result.rows;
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

async function resolveActualAccount(client, {
  roomId,
  accountId = null,
  accountName = null,
}) {
  const normalizedRoomId = Number(roomId);
  const normalizedAccountId = Number(accountId);
  const normalizedName = String(accountName || "").trim().toLocaleLowerCase("zh-CN");
  if (!Number.isInteger(normalizedRoomId) || normalizedRoomId <= 0) {
    throw repositoryError("实际直播间无法映射到稳定直播间标识", {
      code: "LIVE_ACCOUNT_UNRESOLVED",
    });
  }
  const result = await client.query(
    `
      SELECT account.id, account.display_name
      FROM schedule_room_accounts AS room_account
      JOIN live_accounts AS account ON account.id = room_account.account_id
      WHERE room_account.room_id = $1
        AND account.status = 'confirmed'
        AND account.merged_into_account_id IS NULL
        AND (
          ($2::bigint IS NOT NULL AND account.id = $2)
          OR ($2::bigint IS NULL AND account.normalized_name = $3)
        )
      ORDER BY account.id
      LIMIT 2
    `,
    [
      normalizedRoomId,
      Number.isSafeInteger(normalizedAccountId) && normalizedAccountId > 0
        ? normalizedAccountId
        : null,
      normalizedName,
    ]
  );
  if (result.rows.length === 1) {
    return { ...result.rows[0], confirmed: true };
  }
  // 历史数据单允许保留旧账号名称并继续修正；只有已确认账号才参与跨直播间占用校验。
  return {
    id: null,
    display_name: String(accountName || "").trim(),
    confirmed: false,
  };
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
        -- 已取消排班的历史数据单仅用于审计，不能占用实际直播时段。
        AND occurrence_state <> 'not_started'
        AND NOT (
          schedule_entry_id IS NULL
          AND occurrence_state = 'waiting'
          AND has_actual_input = FALSE
        )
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
      const account = await resolveActualAccount(client, {
        roomId: actualContext.room_id ?? current.room_id,
        accountId: context.account_id ?? current.account_id,
        accountName: context.account_name ?? current.account_name,
      });
      if (account.confirmed) {
        const accountIntervalRepository = createAccountIntervalRepository(client);
        await accountIntervalRepository.assertAvailable({
          actualSheets: [
            {
              id: liveDataSheetId,
              schedule_entry_id: current.schedule_entry_id,
              business_date: current.business_date,
              account_id: account.id,
              start_minute: context.start_minute,
              end_minute: context.end_minute,
              actual_interval_confirmed_at: new Date().toISOString(),
            },
          ],
          excludeScheduleEntryIds: current.schedule_entry_id ? [current.schedule_entry_id] : [],
          excludeLiveDataSheetIds: [liveDataSheetId],
        });
      }
      await assertNoActualSegmentOverlap(client, {
        context: {
          room_id: actualContext.room_id ?? current.room_id,
          account_name: account.display_name || context.account_name || current.account_name,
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
                NULLIF($12::jsonb ->> 'room_id', '')::smallint,
                room_id
              ),
              room_name = $1,
              host_name = $2,
              account_name = $3,
              account_id = $4,
              operator_name = $5,
              product_name = $6,
              start_minute = $7,
              end_minute = $8,
              notes = $9,
              actual_context = $12::jsonb,
              context_overridden = ($12::jsonb <> '{}'::jsonb),
              actual_interval_confirmed_at = NOW(),
              actual_streamer_id = CASE
                WHEN $13::boolean THEN $14::bigint
                ELSE actual_streamer_id
              END,
              actual_streamer_name_snapshot = CASE
                WHEN $13::boolean THEN $15::text
                ELSE actual_streamer_name_snapshot
              END,
              has_actual_input = TRUE,
              actual_input_at = COALESCE(actual_input_at, NOW()),
              locked_at = COALESCE(locked_at, NOW()),
              updated_at = NOW(),
              revision = revision + 1
            WHERE id = $10 AND ($11::bigint IS NULL OR revision = $11)
            RETURNING *
          `,
          [
            context.room_name,
            context.host_name,
            account.display_name || context.account_name || current.account_name,
            account.confirmed ? account.id : null,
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
      const inheritedContinuations =
        positiveInteger(current.actual_streamer_id) === null &&
        positiveInteger(liveSheet.actual_streamer_id) !== null
          ? await propagateActualStreamerIdentityToContinuations(client, liveSheet)
          : [];
      return { liveSheet, inheritedContinuations };
    },

    async createActualSegment({ client, sourceSheetId, range }) {
        const sourceResult = await client.query(
          `
            SELECT
              sheet.*,
              entry.streamer_id AS scheduled_streamer_id,
              streamer.name AS scheduled_streamer_name,
              entry.host_name_snapshot AS scheduled_host_name_snapshot
            FROM live_data_sheets AS sheet
            LEFT JOIN schedule_entries AS entry
              ON entry.id = sheet.schedule_entry_id
            LEFT JOIN schedule_streamers AS streamer
              ON streamer.id = entry.streamer_id
            WHERE sheet.id = $1
            FOR UPDATE OF sheet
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
          context: sourceSheet,
          range,
        });
        if (Number.isSafeInteger(Number(sourceSheet.account_id))) {
          const accountIntervalRepository = createAccountIntervalRepository(client);
          await accountIntervalRepository.assertAvailable({
            actualSheets: [
              {
                schedule_entry_id: sourceSheet.schedule_entry_id,
                business_date: sourceSheet.business_date,
                account_id: sourceSheet.account_id,
                start_minute: range.start_minute,
                end_minute: range.end_minute,
                actual_interval_confirmed_at: new Date().toISOString(),
              },
            ],
            excludeScheduleEntryIds: [sourceSheet.schedule_entry_id],
          });
        }
        const segmentResult = await client.query(
          `
            SELECT COALESCE(MAX(segment_no), 0) + 1 AS next_segment_no
            FROM live_data_sheets
            WHERE schedule_entry_id = $1
          `,
          [sourceSheet.schedule_entry_id]
        );
        const inheritedStreamer = inheritedActualStreamer(sourceSheet);
        const inserted = await client.query(
          `
            INSERT INTO live_data_sheets (
              schedule_entry_id, segment_no, room_id, room_name_snapshot,
              business_date, room_name, host_name, account_name, operator_name,
              account_id, actual_interval_confirmed_at,
              product_name, start_minute, end_minute, schedule_notes,
              schedule_context, actual_context, source_schedule_revision,
              source_schedule_fingerprint, context_overridden, locked_at,
              occurrence_state,
              has_actual_input, actual_input_at, actual_streamer_id,
              actual_streamer_name_snapshot
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW(), $11, $12, $13, $14, $15::jsonb, $16::jsonb, $17, $18, TRUE, NOW(), 'waiting', TRUE, NOW(), $19, $20)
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
            sourceSheet.account_id,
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
              account_id: sourceSheet.account_id,
              operator_name: sourceSheet.operator_name || "",
              start_minute: range.start_minute,
              end_minute: range.end_minute,
              product_name: sourceSheet.product_name || null,
            }),
            Number(sourceSheet.source_schedule_revision || 0),
            sourceSheet.source_schedule_fingerprint || "",
            inheritedStreamer?.id || null,
            inheritedStreamer?.name || null,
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
            )
            OR EXISTS (
              SELECT 1 FROM snapshots AS snapshot
              JOIN qianchuan_data_sheets AS child ON child.id = snapshot.qianchuan_data_sheet_id
              WHERE child.live_data_sheet_id = $1
            ) AS has_facts
          `,
          [current.id]
        );
        if (facts.rows[0]?.has_facts) {
          throw repositoryError("已有指标、版本或截图证据的续播数据单不能删除", {
            code: "SHEET_SEGMENT_HAS_FACTS",
          });
        }
        // 包含删除未完成的子单截图。保留归属直到截图删除收尾，避免重试入口变成 404。
        // 父单行锁也与截图上传/删除的短事务共享锁互斥，避免检查后新挂入备份。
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
