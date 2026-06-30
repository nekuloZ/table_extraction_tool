function createCaptureRepository(pool) {
  async function withTransaction(callback) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await callback(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  return {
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
            heartbeat_at
          )
          VALUES (
            $1, $2, $3, $4, $5,
            $6::jsonb, $7, 'idle', $8, $9,
            NOW()
          )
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
        ]
      );
      return result.rows[0] || null;
    },

    async getExecutorByCredential({ executorId, secretHash }) {
      const result = await pool.query(
        `
          SELECT *
          FROM capture_executors
          WHERE id = $1
            AND secret_hash = $2
          LIMIT 1
        `,
        [executorId, secretHash]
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

    async findMatchingExecutor({ executorType, roomName, accountName }) {
      const result = await pool.query(
        `
          SELECT *
          FROM capture_executors
          WHERE executor_type = $1
            AND LOWER(room_name) = LOWER($2)
            AND LOWER(account_name) = LOWER($3)
            AND heartbeat_at > NOW() - INTERVAL '5 minutes'
            AND status IN ('online', 'idle', 'running')
          ORDER BY heartbeat_at DESC, id DESC
          LIMIT 1
        `,
        [executorType, roomName, accountName]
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
          SELECT *
          FROM capture_tasks
          WHERE id = $1
          LIMIT 1
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async claimNextTask(executorId) {
      return withTransaction(async (client) => {
        const result = await client.query(
          `
            SELECT task.*
            FROM capture_tasks task
            JOIN capture_executors executor ON executor.id = $1
            WHERE task.status IN ('pending', 'assigned')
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
