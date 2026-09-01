const { withTransaction } = require("./transaction");
const { dayLockKey } = require("./schedule-mutation-repository");
const { toShanghaiDate } = require("../time");
const { addDays } = require("../../services/schedule-core");
const {
  loadScheduleReadinessContext,
} = require("./schedule-readiness-repository");
const {
  compareIssues,
  evaluateScheduleReadiness,
} = require("../../services/schedule-readiness");

function repositoryError(message, code, status = 409, details = undefined) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  error.code = code;
  if (details !== undefined) error.details = details;
  return error;
}

function normalizeDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return toShanghaiDate(value);
  }
  return String(value || "").slice(0, 10);
}

function serializeRecord(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    requestId: row.request_id,
    scheduleDate: normalizeDate(row.schedule_date),
    roomId: row.room_id === null || row.room_id === undefined ? null : Number(row.room_id),
    roomNameSnapshot: row.room_name_snapshot || null,
    roomRevision: row.room_revision === null || row.room_revision === undefined ? null : Number(row.room_revision),
    scopeGeneration: row.scope_generation === null || row.scope_generation === undefined ? null : Number(row.scope_generation),
    sendConfigId: row.send_config_id === null || row.send_config_id === undefined ? null : Number(row.send_config_id),
    sendConfigNameSnapshot: row.send_config_name_snapshot || null,
    sendConfigRevision: row.send_config_revision === null || row.send_config_revision === undefined
      ? null
      : Number(row.send_config_revision),
    scheduleSnapshot: row.schedule_snapshot || {},
    payloadSnapshot: row.payload_snapshot || {},
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function serializeDelivery(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    recordId: Number(row.record_id),
    attemptNo: Number(row.attempt_no),
    targetKey: row.target_key,
    targetSnapshot: row.target_snapshot || {},
    payloadSnapshot: row.payload_snapshot || {},
    idempotencyKey: row.idempotency_key,
    dispatchDeadlineAt: row.dispatch_deadline_at,
    sendStatus: row.send_status,
    messageId: row.message_id || null,
    attemptCount: Number(row.attempt_count || 0),
    nextAttemptAt: row.next_attempt_at || null,
    leaseToken: row.lease_token || null,
    leaseUntil: row.lease_until || null,
    dispatchToken: row.dispatch_token || null,
    dispatchGrantedAt: row.dispatch_granted_at || null,
    sentAt: row.sent_at || null,
    errorCode: row.error_code || null,
    errorMessage: row.error_message || null,
    errorDetail: row.error_detail || null,
    retryRequestId: row.retry_request_id || null,
    revokeStatus: row.revoke_status || "none",
    revokeRequestId: row.revoke_request_id || null,
    revokeAttemptCount: Number(row.revoke_attempt_count || 0),
    revokeLeaseToken: row.revoke_lease_token || null,
    revokeLeaseUntil: row.revoke_lease_until || null,
    revokeDispatchToken: row.revoke_dispatch_token || null,
    revokedAt: row.revoked_at || null,
    revokeErrorCode: row.revoke_error_code || null,
    revokeErrorMessage: row.revoke_error_message || null,
    revokeErrorDetail: row.revoke_error_detail || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function getRecord(client, recordId, { forUpdate = false } = {}) {
  const result = await client.query(
    `
      SELECT *
      FROM schedule_share_records
      WHERE id = $1
      LIMIT 1
      ${forUpdate ? "FOR UPDATE" : ""}
    `,
    [recordId]
  );
  return result.rows[0] || null;
}

async function getDeliveries(client, recordId) {
  const result = await client.query(
    `
      SELECT *
      FROM schedule_share_deliveries
      WHERE record_id = $1
      ORDER BY attempt_no, id
    `,
    [recordId]
  );
  return result.rows;
}

function serializeSendConfig(config, rooms = []) {
  if (!config) return null;
  return {
    id: Number(config.id),
    name: String(config.name || ""),
    enabled: Boolean(config.enabled),
    revision: Number(config.revision || 0),
    rooms: rooms.map((room) => ({
      roomId: Number(room.slot_index),
      roomName: String(room.name || ""),
      roomRevision: Number(room.revision || 0),
    })),
  };
}

async function loadSendConfig(client, sendConfigId, { forUpdate = false } = {}) {
  const configResult = await client.query(
    `
      SELECT id, name, chat_id, enabled, revision
      FROM schedule_send_configs
      WHERE id = $1
      LIMIT 1
      ${forUpdate ? "FOR UPDATE" : ""}
    `,
    [sendConfigId]
  );
  const config = configResult.rows[0] || null;
  if (!config) return { config: null, rooms: [] };
  const roomsResult = await client.query(
    `
      SELECT room.slot_index, room.name, room.revision
      FROM schedule_send_config_rooms AS config_room
      JOIN schedule_rooms AS room ON room.slot_index = config_room.room_id
      WHERE config_room.config_id = $1
      ORDER BY room.slot_index
      ${forUpdate ? "FOR UPDATE OF room" : ""}
    `,
    [sendConfigId]
  );
  return { config, rooms: roomsResult.rows };
}

function sendConfigIssue({ ruleCode, sendConfigId, date, message, action }) {
  return {
    issueKey: `${ruleCode}:${sendConfigId}:${date}`,
    ruleCode,
    severity: "blocking",
    roomId: 0,
    date,
    message,
    action,
  };
}

async function loadSendConfigReadiness(
  client,
  { sendConfigId, scheduleDate, now = new Date(), lockRooms = false } = {}
) {
  const { config, rooms } = await loadSendConfig(client, sendConfigId, { forUpdate: lockRooms });
  if (!config) return { config: null, rooms: [], entries: [], issues: [], isReady: false };

  const issues = [];
  if (!config.enabled) {
    issues.push(
      sendConfigIssue({
        ruleCode: "SEND_CONFIG_DISABLED",
        sendConfigId,
        date: scheduleDate,
        message: "当前发送配置已停用，请先启用后再发送。",
        action: { type: "configure_send_config", sendConfigId },
      })
    );
  }
  if (!String(config.chat_id || "").trim()) {
    issues.push(
      sendConfigIssue({
        ruleCode: "SEND_CONFIG_TARGET_MISSING",
        sendConfigId,
        date: scheduleDate,
        message: "当前发送配置缺少飞书群 chat_id，请先补齐。",
        action: { type: "configure_send_config", sendConfigId },
      })
    );
  }
  if (!rooms.length) {
    issues.push(
      sendConfigIssue({
        ruleCode: "SEND_CONFIG_ROOMS_MISSING",
        sendConfigId,
        date: scheduleDate,
        message: "当前发送配置未关联直播间，请先补齐。",
        action: { type: "configure_send_config", sendConfigId },
      })
    );
  }

  const roomReadiness = [];
  const entries = [];
  for (const configuredRoom of rooms) {
    const roomId = Number(configuredRoom.slot_index);
    const context = await loadScheduleReadinessContext(client, {
      roomId,
      from: scheduleDate,
      to: addDays(scheduleDate, 1),
      lockRoom: lockRooms,
    });
    if (!context.room) {
      issues.push(
        sendConfigIssue({
          ruleCode: "SEND_CONFIG_ROOM_MISSING",
          sendConfigId,
          date: scheduleDate,
          message: "发送配置引用的直播间不存在，请重新保存配置。",
          action: { type: "configure_send_config", sendConfigId },
        })
      );
      continue;
    }
    const readiness = evaluateScheduleReadiness({
      ...context,
      roomId,
      from: scheduleDate,
      to: addDays(scheduleDate, 1),
      now,
      requireRoomTarget: false,
    });
    const scopeGeneration = Number(
      context.scopeGenerations.find(
        (row) => normalizeDate(row.schedule_date) === scheduleDate
      )?.generation || 0
    );
    roomReadiness.push({
      roomId,
      roomName: String(context.room.name || ""),
      roomRevision: Number(context.room.revision || 0),
      scopeGeneration,
      entryCount: context.entries.length,
      issues: readiness.issues,
    });
    entries.push(...context.entries);
    issues.push(...readiness.issues);
  }
  const deduplicatedIssues = [
    ...new Map(issues.map((issue) => [issue.issueKey, issue])).values(),
  ].sort(compareIssues);
  return {
    config,
    rooms: roomReadiness,
    entries,
    issues: deduplicatedIssues,
    isReady: !deduplicatedIssues.some((issue) => issue.severity === "blocking"),
  };
}

function createScheduleShareRepository(pool) {
  return {
    async createShareRecord({
      requestId,
      roomId,
      scheduleDate,
      expectedGeneration,
      expectedRoomRevision,
      idempotencyKey,
      dispatchDeadlineAt,
      buildSnapshot,
    }) {
      return withTransaction(pool, async (client) => {
        const existing = await client.query(
          "SELECT * FROM schedule_share_records WHERE request_id = $1 LIMIT 1 FOR UPDATE",
          [requestId]
        );
        if (existing.rows[0]) {
          return {
            duplicate: true,
            record: serializeRecord(existing.rows[0]),
            deliveries: (await getDeliveries(client, existing.rows[0].id)).map(serializeDelivery),
          };
        }

        const lockDates = [addDays(scheduleDate, -1), scheduleDate].sort();
        for (const lockDate of lockDates) {
          await client.query(
            "SELECT pg_advisory_xact_lock($1::integer, $2::integer)",
            [roomId, dayLockKey(lockDate)]
          );
        }
        const repeated = await client.query(
          "SELECT * FROM schedule_share_records WHERE request_id = $1 LIMIT 1 FOR UPDATE",
          [requestId]
        );
        if (repeated.rows[0]) {
          return {
            duplicate: true,
            record: serializeRecord(repeated.rows[0]),
            deliveries: (await getDeliveries(client, repeated.rows[0].id)).map(serializeDelivery),
          };
        }

        await client.query(
          `
            INSERT INTO schedule_scope_revisions (
              room_id, schedule_date, generation, updated_at
            )
            VALUES ($1, $2, 0, NOW())
            ON CONFLICT (room_id, schedule_date) DO NOTHING
          `,
          [roomId, scheduleDate]
        );
        const readinessContext = await loadScheduleReadinessContext(client, {
          roomId,
          from: scheduleDate,
          to: addDays(scheduleDate, 1),
          lockRoom: true,
        });
        const room = readinessContext.room;
        if (!room) throw repositoryError("直播间不存在", "ROOM_NOT_FOUND", 404);
        if (Number(room.revision) !== Number(expectedRoomRevision)) {
          throw repositoryError("直播间配置已变化，请重新确认发送", "ROOM_CHANGED");
        }
        const generation = Number(
          readinessContext.scopeGenerations.find(
            (row) => normalizeDate(row.schedule_date) === scheduleDate
          )?.generation || 0
        );
        if (generation !== Number(expectedGeneration)) {
          throw repositoryError("排班已变化，请刷新后重新确认发送", "SCHEDULE_CHANGED");
        }
        const readiness = evaluateScheduleReadiness({
          ...readinessContext,
          roomId,
          from: scheduleDate,
          to: addDays(scheduleDate, 1),
        });
        if (!readiness.isReady) {
          throw repositoryError(
            "排班尚未就绪，请先处理待处理项",
            "SCHEDULE_NOT_READY",
            409,
            { issues: readiness.issues }
          );
        }
        const controlSnapshotResult = await client.query(
          `
            SELECT *
            FROM control_shift_snapshots
            WHERE schedule_date = $1::date
            LIMIT 1
          `,
          [scheduleDate]
        );
        const controlOverrideResult = await client.query(
          `
            SELECT *
            FROM control_shift_overrides
            WHERE schedule_date = $1::date
            LIMIT 1
          `,
          [scheduleDate]
        );
        const targetSnapshot = {
          chatId: String(room.lark_chat_id).trim(),
          receiveIdType: "chat_id",
        };
        const snapshot = await buildSnapshot({
          room,
          generation,
          entries: readinessContext.entries,
          targetSnapshot,
          controlShiftSnapshot: controlSnapshotResult.rows[0] || null,
          controlShiftOverride: controlOverrideResult.rows[0] || null,
        });
        let recordResult;
        try {
          recordResult = await client.query(
            `
              INSERT INTO schedule_share_records (
                request_id, schedule_date, room_id, room_name_snapshot,
                room_revision, scope_generation, schedule_snapshot, payload_snapshot
              )
              VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb)
              RETURNING *
            `,
            [
              requestId,
              scheduleDate,
              roomId,
              String(room.name || ""),
              Number(room.revision),
              generation,
              JSON.stringify(snapshot.scheduleSnapshot || {}),
              JSON.stringify(snapshot.payloadSnapshot || {}),
            ]
          );
        } catch (error) {
          if (error?.code !== "23505") throw error;
          const concurrent = await client.query(
            "SELECT * FROM schedule_share_records WHERE request_id = $1 LIMIT 1",
            [requestId]
          );
          if (!concurrent.rows[0]) throw error;
          return {
            duplicate: true,
            record: serializeRecord(concurrent.rows[0]),
            deliveries: (await getDeliveries(client, concurrent.rows[0].id)).map(serializeDelivery),
          };
        }
        const record = recordResult.rows[0];
        const deliveryResult = await client.query(
          `
            INSERT INTO schedule_share_deliveries (
              record_id, attempt_no, target_key, target_snapshot, payload_snapshot,
              idempotency_key, dispatch_deadline_at, send_status, next_attempt_at
            )
            VALUES ($1, 1, $2, $3::jsonb, $4::jsonb, $5::uuid, $6, 'pending', NOW())
            RETURNING *
          `,
          [
            record.id,
            snapshot.targetKey,
            JSON.stringify(targetSnapshot),
            JSON.stringify(snapshot.payloadSnapshot || {}),
            idempotencyKey,
            dispatchDeadlineAt,
          ]
        );
        return {
          duplicate: false,
          record: serializeRecord(record),
          deliveries: deliveryResult.rows.map(serializeDelivery),
        };
      });
    },

    async getSendConfigReadiness({ sendConfigId, scheduleDate, now = new Date() }) {
      const result = await loadSendConfigReadiness(pool, {
        sendConfigId,
        scheduleDate,
        now,
      });
      if (!result.config) {
        throw repositoryError("发送配置不存在", "SEND_CONFIG_NOT_FOUND", 404);
      }
      return {
        sendConfig: serializeSendConfig(result.config, result.rooms.map((room) => ({
          slot_index: room.roomId,
          name: room.roomName,
          revision: room.roomRevision,
        }))),
        rooms: result.rooms,
        entryCount: result.entries.length,
        issues: result.issues,
        isReady: result.isReady,
      };
    },

    async createSendConfigShareRecord({
      requestId,
      sendConfigId,
      scheduleDate,
      expectedConfigRevision,
      expectedRooms,
      idempotencyKey,
      dispatchDeadlineAt,
      buildSnapshot,
    }) {
      return withTransaction(pool, async (client) => {
        const existing = await client.query(
          "SELECT * FROM schedule_share_records WHERE request_id = $1 LIMIT 1 FOR UPDATE",
          [requestId]
        );
        if (existing.rows[0]) {
          return {
            duplicate: true,
            record: serializeRecord(existing.rows[0]),
            deliveries: (await getDeliveries(client, existing.rows[0].id)).map(serializeDelivery),
          };
        }

        const lockedConfig = await loadSendConfig(client, sendConfigId, { forUpdate: true });
        if (!lockedConfig.config) {
          throw repositoryError("发送配置不存在", "SEND_CONFIG_NOT_FOUND", 404);
        }
        const lockDates = [addDays(scheduleDate, -1), scheduleDate].sort();
        for (const room of lockedConfig.rooms) {
          for (const lockDate of lockDates) {
            await client.query(
              "SELECT pg_advisory_xact_lock($1::integer, $2::integer)",
              [Number(room.slot_index), dayLockKey(lockDate)]
            );
          }
        }
        const repeated = await client.query(
          "SELECT * FROM schedule_share_records WHERE request_id = $1 LIMIT 1 FOR UPDATE",
          [requestId]
        );
        if (repeated.rows[0]) {
          return {
            duplicate: true,
            record: serializeRecord(repeated.rows[0]),
            deliveries: (await getDeliveries(client, repeated.rows[0].id)).map(serializeDelivery),
          };
        }

        for (const room of lockedConfig.rooms) {
          await client.query(
            `
              INSERT INTO schedule_scope_revisions (
                room_id, schedule_date, generation, updated_at
              )
              VALUES ($1, $2, 0, NOW())
              ON CONFLICT (room_id, schedule_date) DO NOTHING
            `,
            [Number(room.slot_index), scheduleDate]
          );
        }
        const readiness = await loadSendConfigReadiness(client, {
          sendConfigId,
          scheduleDate,
          now: new Date(),
          lockRooms: true,
        });
        if (!readiness.config) {
          throw repositoryError("发送配置不存在", "SEND_CONFIG_NOT_FOUND", 404);
        }
        if (Number(readiness.config.revision) !== Number(expectedConfigRevision)) {
          throw repositoryError("发送配置已变化，请重新确认发送", "SEND_CONFIG_CHANGED");
        }
        const expectedByRoomId = new Map(
          expectedRooms.map((room) => [Number(room.roomId), room])
        );
        if (
          expectedByRoomId.size !== readiness.rooms.length ||
          readiness.rooms.some((room) => {
            const expected = expectedByRoomId.get(room.roomId);
            return !expected ||
              Number(expected.roomRevision) !== Number(room.roomRevision) ||
              Number(expected.scopeGeneration) !== Number(room.scopeGeneration);
          })
        ) {
          throw repositoryError("发送范围或排班已变化，请重新确认发送", "SEND_CONFIG_SCOPE_CHANGED");
        }
        if (!readiness.isReady) {
          throw repositoryError(
            "排班尚未就绪，请先处理待处理项",
            "SCHEDULE_NOT_READY",
            409,
            { issues: readiness.issues }
          );
        }
        const controlSnapshotResult = await client.query(
          `
            SELECT *
            FROM control_shift_snapshots
            WHERE schedule_date = $1::date
            LIMIT 1
          `,
          [scheduleDate]
        );
        const controlOverrideResult = await client.query(
          `
            SELECT *
            FROM control_shift_overrides
            WHERE schedule_date = $1::date
            LIMIT 1
          `,
          [scheduleDate]
        );
        const targetSnapshot = {
          chatId: String(readiness.config.chat_id).trim(),
          receiveIdType: "chat_id",
        };
        const snapshot = await buildSnapshot({
          sendConfig: serializeSendConfig(readiness.config, readiness.rooms.map((room) => ({
            slot_index: room.roomId,
            name: room.roomName,
            revision: room.roomRevision,
          }))),
          roomSnapshots: readiness.rooms,
          entries: readiness.entries,
          targetSnapshot,
          controlShiftSnapshot: controlSnapshotResult.rows[0] || null,
          controlShiftOverride: controlOverrideResult.rows[0] || null,
        });
        let recordResult;
        try {
          recordResult = await client.query(
            `
              INSERT INTO schedule_share_records (
                request_id, schedule_date, room_id, room_name_snapshot,
                room_revision, scope_generation, send_config_id,
                send_config_name_snapshot, send_config_revision,
                schedule_snapshot, payload_snapshot
              )
              VALUES ($1, $2, NULL, NULL, NULL, NULL, $3, $4, $5, $6::jsonb, $7::jsonb)
              RETURNING *
            `,
            [
              requestId,
              scheduleDate,
              Number(readiness.config.id),
              String(readiness.config.name || ""),
              Number(readiness.config.revision),
              JSON.stringify(snapshot.scheduleSnapshot || {}),
              JSON.stringify(snapshot.payloadSnapshot || {}),
            ]
          );
        } catch (error) {
          if (error?.code !== "23505") throw error;
          const concurrent = await client.query(
            "SELECT * FROM schedule_share_records WHERE request_id = $1 LIMIT 1",
            [requestId]
          );
          if (!concurrent.rows[0]) throw error;
          return {
            duplicate: true,
            record: serializeRecord(concurrent.rows[0]),
            deliveries: (await getDeliveries(client, concurrent.rows[0].id)).map(serializeDelivery),
          };
        }
        const record = recordResult.rows[0];
        const deliveryResult = await client.query(
          `
            INSERT INTO schedule_share_deliveries (
              record_id, attempt_no, target_key, target_snapshot, payload_snapshot,
              idempotency_key, dispatch_deadline_at, send_status, next_attempt_at
            )
            VALUES ($1, 1, $2, $3::jsonb, $4::jsonb, $5::uuid, $6, 'pending', NOW())
            RETURNING *
          `,
          [
            record.id,
            snapshot.targetKey,
            JSON.stringify(targetSnapshot),
            JSON.stringify(snapshot.payloadSnapshot || {}),
            idempotencyKey,
            dispatchDeadlineAt,
          ]
        );
        return {
          duplicate: false,
          record: serializeRecord(record),
          deliveries: deliveryResult.rows.map(serializeDelivery),
        };
      });
    },

    async getShareRecord(recordId) {
      const recordResult = await pool.query(
        "SELECT * FROM schedule_share_records WHERE id = $1 LIMIT 1",
        [recordId]
      );
      const record = recordResult.rows[0];
      if (!record) return null;
      return {
        record: serializeRecord(record),
        deliveries: (await getDeliveries(pool, record.id)).map(serializeDelivery),
      };
    },

    async listShareRecords({ roomId, from, to, limit, cursor = null }) {
      const result = await pool.query(
        `
          SELECT
            record.*,
            COUNT(delivery.id)::integer AS delivery_count,
            COUNT(delivery.id) FILTER (WHERE delivery.send_status = 'sent')::integer AS sent_count,
            COUNT(delivery.id) FILTER (WHERE delivery.send_status = 'failed')::integer AS failed_count,
            COUNT(delivery.id) FILTER (WHERE delivery.send_status = 'unknown')::integer AS unknown_count,
            COUNT(delivery.id) FILTER (WHERE delivery.send_status IN ('pending', 'sending'))::integer AS pending_count
          FROM schedule_share_records record
          LEFT JOIN schedule_share_deliveries delivery ON delivery.record_id = record.id
          WHERE (
            record.room_id = $1
            OR EXISTS (
              SELECT 1
              FROM jsonb_array_elements(
                COALESCE(record.schedule_snapshot -> 'rooms', '[]'::jsonb)
              ) AS snapshot_room
              WHERE (snapshot_room ->> 'roomId')::smallint = $1
            )
          )
            AND record.created_at >= ($2::date::timestamp AT TIME ZONE 'Asia/Shanghai')
            AND record.created_at < ($3::date::timestamp AT TIME ZONE 'Asia/Shanghai')
            AND (
              $4::timestamptz IS NULL
              OR (record.created_at, record.id) < ($4::timestamptz, $5::bigint)
            )
          GROUP BY record.id
          ORDER BY record.created_at DESC, record.id DESC
          LIMIT $6
        `,
        [roomId, from, to, cursor?.createdAt || null, cursor?.id || null, limit]
      );
      return result.rows.map((row) => ({
        ...serializeRecord(row),
        deliverySummary: {
          total: Number(row.delivery_count || 0),
          sent: Number(row.sent_count || 0),
          failed: Number(row.failed_count || 0),
          unknown: Number(row.unknown_count || 0),
          pending: Number(row.pending_count || 0),
        },
      }));
    },

    async retryFailedDeliveries({ recordId, requestId, idempotencyKey, dispatchDeadlineAt }) {
      return withTransaction(pool, async (client) => {
        const existing = await client.query(
          `
            SELECT record_id
            FROM schedule_share_deliveries
            WHERE retry_request_id = $1
            LIMIT 1
            FOR UPDATE
          `,
          [requestId]
        );
        if (existing.rows[0]) {
          return { duplicate: true, recordId: Number(existing.rows[0].record_id) };
        }
        const record = await getRecord(client, recordId, { forUpdate: true });
        if (!record) throw repositoryError("外发记录不存在", "SHARE_RECORD_NOT_FOUND", 404);
        const repeated = await client.query(
          `
            SELECT record_id
            FROM schedule_share_deliveries
            WHERE retry_request_id = $1
            LIMIT 1
            FOR UPDATE
          `,
          [requestId]
        );
        if (repeated.rows[0]) {
          return { duplicate: true, recordId: Number(repeated.rows[0].record_id) };
        }
        const failedResult = await client.query(
          `
            SELECT delivery.*
            FROM schedule_share_deliveries delivery
            WHERE delivery.record_id = $1
              AND delivery.send_status = 'failed'
              AND NOT EXISTS (
                SELECT 1
                FROM schedule_share_deliveries later_attempt
                WHERE later_attempt.record_id = delivery.record_id
                  AND later_attempt.target_key = delivery.target_key
                  AND later_attempt.attempt_no > delivery.attempt_no
              )
            ORDER BY delivery.attempt_no DESC, delivery.id DESC
            LIMIT 1
            FOR UPDATE
          `,
          [recordId]
        );
        const failed = failedResult.rows[0];
        if (!failed) {
          throw repositoryError("没有可自动重试的失败投递", "RETRY_NOT_AVAILABLE");
        }
        let inserted;
        try {
          inserted = await client.query(
            `
              INSERT INTO schedule_share_deliveries (
                record_id, attempt_no, target_key, target_snapshot, payload_snapshot,
                idempotency_key, dispatch_deadline_at, send_status, next_attempt_at,
                retry_request_id
              )
              VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6::uuid, $7, 'pending', NOW(), $8)
              RETURNING *
            `,
            [
              recordId,
              Number(failed.attempt_no) + 1,
              failed.target_key,
              JSON.stringify(failed.target_snapshot),
              JSON.stringify(failed.payload_snapshot),
              idempotencyKey,
              dispatchDeadlineAt,
              requestId,
            ]
          );
        } catch (error) {
          if (error?.code !== "23505") throw error;
          const concurrent = await client.query(
            "SELECT record_id FROM schedule_share_deliveries WHERE retry_request_id = $1 LIMIT 1",
            [requestId]
          );
          if (!concurrent.rows[0]) throw error;
          return { duplicate: true, recordId: Number(concurrent.rows[0].record_id) };
        }
        return { duplicate: false, recordId: Number(recordId), delivery: serializeDelivery(inserted.rows[0]) };
      });
    },

    async requestRevoke({ recordId, requestId, confirmedMessagePresent = false }) {
      return withTransaction(pool, async (client) => {
        const existing = await client.query(
          `
            SELECT record_id
            FROM schedule_share_deliveries
            WHERE revoke_request_id = $1
            LIMIT 1
            FOR UPDATE
          `,
          [requestId]
        );
        if (existing.rows[0]) {
          return { duplicate: true, recordId: Number(existing.rows[0].record_id) };
        }
        const record = await getRecord(client, recordId, { forUpdate: true });
        if (!record) throw repositoryError("外发记录不存在", "SHARE_RECORD_NOT_FOUND", 404);
        const repeated = await client.query(
          `
            SELECT record_id
            FROM schedule_share_deliveries
            WHERE revoke_request_id = $1
            LIMIT 1
            FOR UPDATE
          `,
          [requestId]
        );
        if (repeated.rows[0]) {
          return { duplicate: true, recordId: Number(repeated.rows[0].record_id) };
        }
        let updated;
        try {
          updated = await client.query(
            `
              UPDATE schedule_share_deliveries
              SET revoke_status = 'pending',
                  revoke_request_id = $2,
                  revoke_lease_token = NULL,
                  revoke_lease_until = NULL,
                  revoke_dispatch_token = NULL,
                  revoke_error_code = NULL,
                  revoke_error_message = NULL,
                  revoke_error_detail = NULL,
                  updated_at = NOW()
              WHERE record_id = $1
                AND send_status = 'sent'
                AND message_id IS NOT NULL
                AND (
                  revoke_status IN ('none', 'failed')
                  OR ($3::boolean AND revoke_status = 'unknown')
                )
              RETURNING *
            `,
            [recordId, requestId, Boolean(confirmedMessagePresent)]
          );
        } catch (error) {
          if (error?.code !== "23505") throw error;
          const concurrent = await client.query(
            "SELECT record_id FROM schedule_share_deliveries WHERE revoke_request_id = $1 LIMIT 1",
            [requestId]
          );
          if (!concurrent.rows[0]) throw error;
          return { duplicate: true, recordId: Number(concurrent.rows[0].record_id) };
        }
        if (!updated.rows.length) {
          throw repositoryError("没有可撤回的已确认飞书消息", "REVOKE_NOT_AVAILABLE");
        }
        return { duplicate: false, recordId: Number(recordId), deliveries: updated.rows.map(serializeDelivery) };
      });
    },

    async recoverExpiredDeliveries({ now = new Date() } = {}) {
      return withTransaction(pool, async (client) => {
        const unknown = await client.query(
          `
            UPDATE schedule_share_deliveries
            SET send_status = 'unknown',
                lease_token = NULL,
                lease_until = NULL,
                dispatch_token = NULL,
                next_attempt_at = NULL,
                error_code = 'LARK_DISPATCH_WINDOW_EXPIRED',
                error_message = '发送结果待核实，已超过安全重试窗口。',
                error_detail = NULL,
                updated_at = NOW()
            WHERE send_status IN ('pending', 'sending')
              AND dispatch_deadline_at <= $1::timestamptz
            RETURNING *
          `,
          [now]
        );
        const recovered = await client.query(
          `
            UPDATE schedule_share_deliveries
            SET send_status = 'pending',
                lease_token = NULL,
                lease_until = NULL,
                dispatch_token = NULL,
                next_attempt_at = $1::timestamptz,
                updated_at = NOW()
            WHERE send_status = 'sending'
              AND lease_until IS NOT NULL
              AND lease_until <= $1::timestamptz
              AND dispatch_deadline_at > $1::timestamptz
            RETURNING *
          `,
          [now]
        );
        const revokeUnknown = await client.query(
          `
            UPDATE schedule_share_deliveries
            SET revoke_status = 'unknown',
                revoke_lease_token = NULL,
                revoke_lease_until = NULL,
                revoke_dispatch_token = NULL,
                revoke_error_code = 'LARK_REVOKE_RESULT_UNKNOWN',
                revoke_error_message = '撤回结果待人工核实。',
                revoke_error_detail = NULL,
                updated_at = NOW()
            WHERE revoke_status = 'revoking'
              AND revoke_lease_until IS NOT NULL
              AND revoke_lease_until <= $1::timestamptz
            RETURNING *
          `,
          [now]
        );
        return {
          unknown: unknown.rows.map(serializeDelivery),
          recovered: recovered.rows.map(serializeDelivery),
          revokeUnknown: revokeUnknown.rows.map(serializeDelivery),
        };
      });
    },

    async claimNextDelivery({ recordId = null, claimToken, now = new Date(), leaseTtlSeconds = 120 }) {
      const result = await withTransaction(pool, async (client) => {
        const claimed = await client.query(
          `
            WITH candidate AS (
              SELECT id
              FROM schedule_share_deliveries
              WHERE send_status = 'pending'
                AND (next_attempt_at IS NULL OR next_attempt_at <= $1::timestamptz)
                AND dispatch_deadline_at > $1::timestamptz
                AND ($2::bigint IS NULL OR record_id = $2)
              ORDER BY next_attempt_at NULLS FIRST, id
              FOR UPDATE SKIP LOCKED
              LIMIT 1
            )
            UPDATE schedule_share_deliveries delivery
            SET send_status = 'sending',
                lease_token = $3::uuid,
                lease_until = $1::timestamptz + ($4::integer * INTERVAL '1 second'),
                dispatch_token = NULL,
                attempt_count = delivery.attempt_count + 1,
                updated_at = NOW()
            FROM candidate
            WHERE delivery.id = candidate.id
            RETURNING delivery.*
          `,
          [now, recordId, claimToken, leaseTtlSeconds]
        );
        return claimed.rows[0] || null;
      });
      return serializeDelivery(result);
    },

    async acquireDispatchToken({ deliveryId, leaseToken, dispatchToken, now = new Date() }) {
      const result = await pool.query(
        `
          UPDATE schedule_share_deliveries
          SET dispatch_token = $3::uuid,
              dispatch_granted_at = $4::timestamptz,
              updated_at = NOW()
          WHERE id = $1
            AND send_status = 'sending'
            AND lease_token = $2::uuid
            AND lease_until > $4::timestamptz
            AND dispatch_deadline_at > $4::timestamptz
          RETURNING *
        `,
        [deliveryId, leaseToken, dispatchToken, now]
      );
      return serializeDelivery(result.rows[0]);
    },

    async verifyDeliveryDispatch({ deliveryId, leaseToken, dispatchToken, now = new Date() }) {
      const result = await pool.query(
        `
          SELECT *
          FROM schedule_share_deliveries
          WHERE id = $1
            AND send_status = 'sending'
            AND lease_token = $2::uuid
            AND dispatch_token = $3::uuid
            AND lease_until > $4::timestamptz
            AND dispatch_deadline_at > $4::timestamptz
          LIMIT 1
        `,
        [deliveryId, leaseToken, dispatchToken, now]
      );
      return serializeDelivery(result.rows[0]);
    },

    async completeDelivery({ deliveryId, leaseToken, dispatchToken, messageId, now = new Date() }) {
      const result = await pool.query(
        `
          UPDATE schedule_share_deliveries
          SET send_status = 'sent',
              message_id = $4,
              sent_at = $5::timestamptz,
              next_attempt_at = NULL,
              lease_token = NULL,
              lease_until = NULL,
              dispatch_token = NULL,
              error_code = NULL,
              error_message = NULL,
              error_detail = NULL,
              updated_at = NOW()
          WHERE id = $1
            AND send_status = 'sending'
            AND lease_token = $2::uuid
            AND dispatch_token = $3::uuid
          RETURNING *
        `,
        [deliveryId, leaseToken, dispatchToken, messageId, now]
      );
      return serializeDelivery(result.rows[0]);
    },

    async failDelivery({ deliveryId, leaseToken, dispatchToken, status, errorCode, errorMessage, errorDetail = null, nextAttemptAt = null }) {
      const result = await pool.query(
        `
          UPDATE schedule_share_deliveries
          SET send_status = $4,
              next_attempt_at = $8::timestamptz,
              lease_token = NULL,
              lease_until = NULL,
              dispatch_token = NULL,
              error_code = $5,
              error_message = $6,
              error_detail = $7,
              updated_at = NOW()
          WHERE id = $1
            AND send_status = 'sending'
            AND lease_token = $2::uuid
            AND dispatch_token = $3::uuid
          RETURNING *
        `,
        [
          deliveryId,
          leaseToken,
          dispatchToken,
          status,
          String(errorCode || "LARK_DELIVERY_FAILED").slice(0, 120),
          String(errorMessage || "飞书发送失败，请检查配置后重试。").slice(0, 500),
          errorDetail ? String(errorDetail).slice(0, 500) : null,
          nextAttemptAt,
        ]
      );
      return serializeDelivery(result.rows[0]);
    },

    async claimNextRevoke({ recordId = null, claimToken, now = new Date(), leaseTtlSeconds = 120 }) {
      const result = await withTransaction(pool, async (client) => {
        const claimed = await client.query(
          `
            WITH candidate AS (
              SELECT id
              FROM schedule_share_deliveries
              WHERE revoke_status = 'pending'
                AND ($2::bigint IS NULL OR record_id = $2)
              ORDER BY created_at, id
              FOR UPDATE SKIP LOCKED
              LIMIT 1
            )
            UPDATE schedule_share_deliveries delivery
            SET revoke_status = 'revoking',
                revoke_lease_token = $3::uuid,
                revoke_lease_until = $1::timestamptz + ($4::integer * INTERVAL '1 second'),
                revoke_dispatch_token = NULL,
                revoke_attempt_count = delivery.revoke_attempt_count + 1,
                updated_at = NOW()
            FROM candidate
            WHERE delivery.id = candidate.id
            RETURNING delivery.*
          `,
          [now, recordId, claimToken, leaseTtlSeconds]
        );
        return claimed.rows[0] || null;
      });
      return serializeDelivery(result);
    },

    async acquireRevokeDispatchToken({ deliveryId, leaseToken, dispatchToken, now = new Date() }) {
      const result = await pool.query(
        `
          UPDATE schedule_share_deliveries
          SET revoke_dispatch_token = $3::uuid,
              updated_at = NOW()
          WHERE id = $1
            AND revoke_status = 'revoking'
            AND revoke_lease_token = $2::uuid
            AND revoke_lease_until > $4::timestamptz
          RETURNING *
        `,
        [deliveryId, leaseToken, dispatchToken, now]
      );
      return serializeDelivery(result.rows[0]);
    },

    async verifyRevokeDispatch({ deliveryId, leaseToken, dispatchToken, now = new Date() }) {
      const result = await pool.query(
        `
          SELECT *
          FROM schedule_share_deliveries
          WHERE id = $1
            AND revoke_status = 'revoking'
            AND revoke_lease_token = $2::uuid
            AND revoke_dispatch_token = $3::uuid
            AND revoke_lease_until > $4::timestamptz
          LIMIT 1
        `,
        [deliveryId, leaseToken, dispatchToken, now]
      );
      return serializeDelivery(result.rows[0]);
    },

    async completeRevoke({ deliveryId, leaseToken, dispatchToken, now = new Date() }) {
      const result = await pool.query(
        `
          UPDATE schedule_share_deliveries
          SET revoke_status = 'revoked',
              revoked_at = $4::timestamptz,
              revoke_lease_token = NULL,
              revoke_lease_until = NULL,
              revoke_dispatch_token = NULL,
              revoke_error_code = NULL,
              revoke_error_message = NULL,
              revoke_error_detail = NULL,
              updated_at = NOW()
          WHERE id = $1
            AND revoke_status = 'revoking'
            AND revoke_lease_token = $2::uuid
            AND revoke_dispatch_token = $3::uuid
          RETURNING *
        `,
        [deliveryId, leaseToken, dispatchToken, now]
      );
      return serializeDelivery(result.rows[0]);
    },

    async failRevoke({ deliveryId, leaseToken, dispatchToken, status, errorCode, errorMessage, errorDetail = null }) {
      const result = await pool.query(
        `
          UPDATE schedule_share_deliveries
          SET revoke_status = $4,
              revoke_lease_token = NULL,
              revoke_lease_until = NULL,
              revoke_dispatch_token = NULL,
              revoke_error_code = $5,
              revoke_error_message = $6,
              revoke_error_detail = $7,
              updated_at = NOW()
          WHERE id = $1
            AND revoke_status = 'revoking'
            AND revoke_lease_token = $2::uuid
            AND revoke_dispatch_token = $3::uuid
          RETURNING *
        `,
        [
          deliveryId,
          leaseToken,
          dispatchToken,
          status,
          String(errorCode || "LARK_REVOKE_FAILED").slice(0, 120),
          String(errorMessage || "飞书撤回失败，请确认权限后重试。").slice(0, 500),
          errorDetail ? String(errorDetail).slice(0, 500) : null,
        ]
      );
      return serializeDelivery(result.rows[0]);
    },
  };
}

module.exports = {
  createScheduleShareRepository,
  repositoryError,
  serializeDelivery,
  serializeRecord,
};
