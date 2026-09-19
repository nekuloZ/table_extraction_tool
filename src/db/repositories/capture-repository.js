const { withTransaction } = require("./transaction");

// No name-only or legacy-owner fallback. These joins also exclude revoked devices.
const executorOwnershipJoin = `
  JOIN browser_session_devices device ON device.id = executor.device_id AND device.status = 'authorized'
  JOIN browser_session_connections connection ON connection.connection_id = executor.connection_id
    AND connection.owner_device_id = device.id AND connection.container_id = executor.container_id
    AND connection.lifecycle_state = 'active' AND connection.account_id IS NOT NULL
    AND connection.source_type = CASE WHEN executor.executor_type = 'live_console' THEN 'compass' ELSE 'qianchuan' END
`;
const taskAccountJoins = `
  LEFT JOIN live_data_sheets live_sheet ON task.target_type = 'live_data_sheet' AND live_sheet.id = task.target_id
  LEFT JOIN qianchuan_data_sheets qc_sheet ON task.target_type IN ('qianchuan_data_sheet', 'qianchuan_material_sheet') AND qc_sheet.id = task.target_id
  LEFT JOIN live_data_sheets qc_source ON qc_source.id = qc_sheet.live_data_sheet_id
`;

function createCaptureRepository(pool) {
  return {
    async getMaterialTargetAccountId(sheetId) {
      const result = await pool.query(`
        SELECT source.account_id FROM qianchuan_data_sheets sheet
        JOIN live_data_sheets source ON source.id = sheet.live_data_sheet_id
        WHERE sheet.id = $1`, [sheetId]);
      return result.rows[0]?.account_id || null;
    },
    async listExecutors() {
      const result = await pool.query(
        `
          SELECT executor.*
          FROM capture_executors executor
          ORDER BY executor.updated_at DESC, executor.id DESC
        `
      );
      return result.rows;
    },

    async createExecutor(input) {
      const result = await pool.query(
        `
          INSERT INTO capture_executors (
            name, executor_type, room_name, account_name, page_kind,
            capabilities, secret_hash, status, last_seen_url, last_seen_title,
            heartbeat_at, device_id, connection_id, container_id
          )
          SELECT
            $1, $2, $3, $4, $5,
            $6::jsonb, $7, 'idle', $8, $9,
            NOW(), device.id, connection.connection_id, connection.container_id
          FROM browser_session_devices device
          JOIN browser_session_connections connection ON connection.owner_device_id = device.id
          WHERE device.id = $10 AND device.credential_hash = $11 AND device.status = 'authorized'
            AND connection.connection_id = $12 AND connection.lifecycle_state = 'active'
            AND connection.container_id IS NOT NULL AND connection.account_id IS NOT NULL
            AND connection.source_type = CASE WHEN $2 = 'live_console' THEN 'compass' ELSE 'qianchuan' END
            AND connection.account_name = $4
          RETURNING *
        `,
        [
          input.name,
          input.executorType,
          input.roomName,
          input.accountName,
          input.pageKind,
          JSON.stringify(input.capabilities || []),
          input.secretHash,
          input.lastSeenUrl || null,
          input.lastSeenTitle || null,
          input.deviceId,
          input.deviceCredentialHash,
          input.connectionId,
        ]
      );
      return result.rows[0] || null;
    },

    async getExecutorByCredential({ executorId, secretHash, deviceId, deviceCredentialHash }) {
      const result = await pool.query(
        `
          SELECT executor.*, connection.account_id AS authorized_account_id
          FROM capture_executors executor
          ${executorOwnershipJoin}
          WHERE executor.id = $1 AND executor.secret_hash = $2
            AND device.id = $3 AND device.credential_hash = $4
          LIMIT 1
        `,
        [executorId, secretHash, deviceId, deviceCredentialHash]
      );
      return result.rows[0] || null;
    },

    async updateExecutorHeartbeat(input) {
      const result = await pool.query(
        `
          UPDATE capture_executors
          SET status = $1,
              last_seen_url = $2,
              last_seen_title = $3,
              last_error_code = $4,
              heartbeat_at = NOW(),
              updated_at = NOW()
          WHERE id = $5
          RETURNING *
        `,
        [
          input.status,
          input.lastSeenUrl || null,
          input.lastSeenTitle || null,
          input.lastErrorCode || null,
          input.executorId,
        ]
      );
      return result.rows[0] || null;
    },

    async findMatchingExecutor({ executorType, roomName, accountName, accountId }) {
      const result = await pool.query(
        `
          SELECT executor.*
          FROM capture_executors executor
          ${executorOwnershipJoin}
          WHERE executor.executor_type = $1
            AND LOWER(executor.room_name) = LOWER($2)
            AND LOWER(executor.account_name) = LOWER($3)
            AND connection.account_id = $4
            AND executor.heartbeat_at > NOW() - INTERVAL '5 minutes'
            AND executor.status IN ('online', 'idle', 'running')
          ORDER BY executor.heartbeat_at DESC, executor.id DESC
          LIMIT 1
        `,
        [executorType, roomName, accountName, accountId || null]
      );
      return result.rows[0] || null;
    },

    async createTask(input) {
      const result = await pool.query(
        `
          INSERT INTO capture_tasks (
            target_type, target_id, executor_id, business_date,
            room_name, account_name, host_name, capture_method, trigger_type,
            status, run_after, expires_at, idempotency_key, payload
          )
          VALUES (
            $1, $2, $3, $4,
            $5, $6, $7, $8, $9,
            $10, COALESCE($11, NOW()), $12, $13, $14::jsonb
          )
          ON CONFLICT (idempotency_key)
          DO UPDATE SET
            executor_id = COALESCE(capture_tasks.executor_id, EXCLUDED.executor_id),
            payload = capture_tasks.payload || EXCLUDED.payload,
            updated_at = NOW()
          RETURNING *
        `,
        [
          input.targetType,
          input.targetId,
          input.executorId || null,
          input.businessDate,
          input.roomName,
          input.accountName,
          input.hostName || null,
          input.captureMethod,
          input.triggerType,
          input.status || "pending",
          input.runAfter || null,
          input.expiresAt,
          input.idempotencyKey,
          JSON.stringify(input.payload || {}),
        ]
      );
      return result.rows[0] || null;
    },

    async listTasks(filters = {}) {
      const values = [];
      const where = [];
      if (filters.businessDate) {
        values.push(filters.businessDate);
        where.push(`business_date = $${values.length}`);
      }
      if (filters.targetType) {
        values.push(filters.targetType);
        where.push(`target_type = $${values.length}`);
      }
      const result = await pool.query(
        `
          SELECT task.*, executor.name AS executor_name
          FROM capture_tasks task
          LEFT JOIN capture_executors executor ON executor.id = task.executor_id
          ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
          ORDER BY task.run_after DESC, task.id DESC
          LIMIT 200
        `,
        values
      );
      return result.rows;
    },

    async getTask(id) {
      const result = await pool.query(
        `
          SELECT task.*, COALESCE(live_sheet.account_id, qc_source.account_id) AS target_account_id
          FROM capture_tasks task
          ${taskAccountJoins}
          WHERE task.id = $1
          LIMIT 1
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async claimNextTask(executorId) {
      return withTransaction(pool, async (client) => {
        const result = await client.query(
          `
            SELECT task.*
            FROM capture_tasks task
            JOIN capture_executors executor ON executor.id = $1
            ${executorOwnershipJoin}
            ${taskAccountJoins}
            WHERE task.status IN ('pending', 'assigned')
              AND COALESCE(live_sheet.account_id, qc_source.account_id) = connection.account_id
              AND task.expires_at > NOW()
              AND task.run_after <= NOW()
              AND task.room_name = executor.room_name
              AND task.account_name = executor.account_name
              AND task.target_type = CASE
                WHEN executor.executor_type = 'qianchuan_material'
                  THEN 'qianchuan_material_sheet'
                WHEN executor.executor_type = 'qianchuan_detail'
                  THEN 'qianchuan_data_sheet'
                ELSE 'live_data_sheet'
              END
              AND (task.executor_id IS NULL OR task.executor_id = executor.id)
            ORDER BY
              CASE WHEN task.trigger_type = 'manual' THEN 0 ELSE 1 END,
              task.run_after ASC,
              task.id ASC
            LIMIT 1
            FOR UPDATE OF task SKIP LOCKED
          `,
          [executorId]
        );
        const task = result.rows[0];
        if (!task) return null;
        const updated = await client.query(
          `
            UPDATE capture_tasks
            SET status = 'running',
                executor_id = $1,
                attempt_count = attempt_count + 1,
                started_at = NOW(),
                updated_at = NOW()
            WHERE id = $2
            RETURNING *
          `,
          [executorId, task.id]
        );
        await client.query(
          `
            UPDATE capture_executors
            SET status = 'running',
                heartbeat_at = NOW(),
                updated_at = NOW()
            WHERE id = $1
          `,
          [executorId]
        );
        return updated.rows[0] || null;
      });
    },

    async markTaskCompleted(id) {
      const result = await pool.query(
        `
          UPDATE capture_tasks
          SET status = 'succeeded',
              error_code = NULL,
              error_message = NULL,
              finished_at = NOW(),
              updated_at = NOW()
          WHERE id = $1
          RETURNING *
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async markTaskFailed({ id, errorCode, errorMessage }) {
      const result = await pool.query(
        `
          UPDATE capture_tasks
          SET status = 'failed',
              error_code = $1,
              error_message = $2,
              finished_at = NOW(),
              updated_at = NOW()
          WHERE id = $3
          RETURNING *
        `,
        [errorCode, errorMessage, id]
      );
      return result.rows[0] || null;
    },

    async createArtifact(input) {
      const result = await pool.query(
        `
          INSERT INTO capture_artifacts (
            capture_task_id, executor_id, artifact_type, object_key, raw_payload
          )
          VALUES ($1, $2, $3, $4, $5::jsonb)
          RETURNING *
        `,
        [
          input.captureTaskId,
          input.executorId,
          input.artifactType,
          input.objectKey || null,
          JSON.stringify(input.rawPayload || {}),
        ]
      );
      return result.rows[0] || null;
    },
  };
}

module.exports = {
  createCaptureRepository,
};
