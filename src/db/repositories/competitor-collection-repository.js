const { withTransaction } = require("./transaction");

function collectionAccountSelect(whereClause = "") {
  return `
    SELECT
      account.*,
      COALESCE(
        JSONB_AGG(category.category_name ORDER BY category.category_name)
          FILTER (WHERE category.category_name IS NOT NULL),
        '[]'::jsonb
      ) AS categories
    FROM competitor_access_accounts account
    LEFT JOIN competitor_access_account_categories category
      ON category.access_account_id = account.id
    ${whereClause}
    GROUP BY account.id
  `;
}

function collectionTargetSelect(whereClause = "") {
  return `
    SELECT
      target.*,
      account.name AS access_account_name
    FROM competitor_watch_targets target
    JOIN competitor_access_accounts account
      ON account.id = target.access_account_id
    ${whereClause}
  `;
}

function collectionRunSelect(whereClause = "") {
  return `
    SELECT
      run.*,
      target.douyin_account_id,
      target.target_kind,
      target.primary_category,
      target.access_account_id,
      target.device_id,
      target.container_id,
      account.name AS access_account_name
    FROM competitor_collection_runs run
    JOIN competitor_watch_targets target
      ON target.id = run.watch_target_id
    JOIN competitor_access_accounts account
      ON account.id = target.access_account_id
    ${whereClause}
  `;
}

async function saveAccountCategories(executor, accountId, categories) {
  await executor.query(
    `
      DELETE FROM competitor_access_account_categories
      WHERE access_account_id = $1
    `,
    [accountId]
  );
  for (const category of categories) {
    await executor.query(
      `
        INSERT INTO competitor_access_account_categories (access_account_id, category_name)
        VALUES ($1, $2)
      `,
      [accountId, category]
    );
  }
}

function targetSnapshotSql() {
  return `
    JSONB_BUILD_OBJECT(
      'watchTargetId', target.id,
      'douyinAccountId', target.douyin_account_id,
      'targetKind', target.target_kind,
      'primaryCategory', target.primary_category
    )
  `;
}

function sourceSnapshotSql() {
  return `
    JSONB_BUILD_OBJECT(
      'accessAccountId', target.access_account_id,
      'accessAccountName', account.name,
      'sourceType', target.source_type,
      'deviceId', target.device_id,
      'containerId', target.container_id,
      'browserConnection', JSONB_BUILD_OBJECT(
        'sourceType', target.connection_source_type,
        'roomName', target.connection_room_name,
        'accountName', target.connection_account_name
      )
    )
  `;
}

function createCompetitorCollectionRepository(pool) {
  async function getAccount(executor, id) {
    const result = await executor.query(
      `${collectionAccountSelect("WHERE account.id = $1")} LIMIT 1`,
      [id]
    );
    return result.rows[0] || null;
  }

  async function getTarget(executor, id, { includeDeleted = false } = {}) {
    const result = await executor.query(
      `${collectionTargetSelect(
        `WHERE target.id = $1${includeDeleted ? "" : " AND target.deleted_at IS NULL"}`
      )} LIMIT 1`,
      [id]
    );
    return result.rows[0] || null;
  }

  async function getRun(executor, id) {
    const result = await executor.query(
      `${collectionRunSelect("WHERE run.id = $1")} LIMIT 1`,
      [id]
    );
    return result.rows[0] || null;
  }

  return {
    async listCollectionAccessAccounts() {
      const result = await pool.query(
        `${collectionAccountSelect("")} ORDER BY account.status, account.name, account.id`
      );
      return result.rows;
    },

    async getCollectionAccessAccount(id) {
      return getAccount(pool, id);
    },

    async createCollectionAccessAccount({ name, status, categories }) {
      return withTransaction(pool, async (client) => {
        const inserted = await client.query(
          `
            INSERT INTO competitor_access_accounts (name, status)
            VALUES ($1, $2)
            RETURNING id
          `,
          [name, status]
        );
        const accountId = inserted.rows[0]?.id;
        await saveAccountCategories(client, accountId, categories);
        return getAccount(client, accountId);
      });
    },

    async updateCollectionAccessAccount(id, { name, status, categories }) {
      return withTransaction(pool, async (client) => {
        const updated = await client.query(
          `
            UPDATE competitor_access_accounts
            SET name = $2, status = $3, updated_at = NOW()
            WHERE id = $1
            RETURNING id
          `,
          [id, name, status]
        );
        if (!updated.rows[0]) return null;
        await saveAccountCategories(client, id, categories);
        return getAccount(client, id);
      });
    },

    async getCollectionBrowserConnection({ sourceType, roomName, accountName }) {
      const result = await pool.query(
        `
          SELECT
            connection.*,
            device.status AS device_status,
            EXISTS (
              SELECT 1
              FROM browser_session_connections realtime
              WHERE realtime.container_id = connection.container_id
                AND realtime.source_type = 'qianchuan'
            ) AS realtime_connection_exists
          FROM browser_session_connections connection
          LEFT JOIN browser_session_devices device
            ON device.id = connection.owner_device_id
          WHERE connection.source_type = $1
            AND connection.room_name = $2
            AND connection.account_name = $3
          LIMIT 1
        `,
        [sourceType, roomName, accountName]
      );
      return result.rows[0] || null;
    },

    async listCollectionWatchTargets({ includeDeleted = false } = {}) {
      const result = await pool.query(
        `${collectionTargetSelect(
          includeDeleted ? "" : "WHERE target.deleted_at IS NULL"
        )} ORDER BY target.deleted_at NULLS FIRST, target.updated_at DESC, target.id DESC`
      );
      return result.rows;
    },

    async getCollectionWatchTarget(id, { includeDeleted = false } = {}) {
      return getTarget(pool, id, { includeDeleted });
    },

    async createCollectionWatchTarget(target) {
      const result = await pool.query(
        `
          INSERT INTO competitor_watch_targets (
            douyin_account_id, target_kind, primary_category, access_account_id,
            source_type, device_id, container_id,
            connection_source_type, connection_room_name, connection_account_name
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
          RETURNING id
        `,
        [
          target.douyinAccountId,
          target.targetKind,
          target.primaryCategory,
          target.accessAccountId,
          target.sourceType,
          target.deviceId,
          target.containerId,
          target.browserConnection.sourceType,
          target.browserConnection.roomName,
          target.browserConnection.accountName,
        ]
      );
      return getTarget(pool, result.rows[0]?.id);
    },

    async updateCollectionWatchTarget(id, target) {
      const result = await pool.query(
        `
          UPDATE competitor_watch_targets
          SET
            douyin_account_id = $2,
            target_kind = $3,
            primary_category = $4,
            access_account_id = $5,
            source_type = $6,
            device_id = $7,
            container_id = $8,
            connection_source_type = $9,
            connection_room_name = $10,
            connection_account_name = $11,
            updated_at = NOW()
          WHERE id = $1
            AND deleted_at IS NULL
          RETURNING id
        `,
        [
          id,
          target.douyinAccountId,
          target.targetKind,
          target.primaryCategory,
          target.accessAccountId,
          target.sourceType,
          target.deviceId,
          target.containerId,
          target.browserConnection.sourceType,
          target.browserConnection.roomName,
          target.browserConnection.accountName,
        ]
      );
      return result.rows[0] ? getTarget(pool, id) : null;
    },

    async softDeleteCollectionWatchTarget(id) {
      return withTransaction(pool, async (client) => {
        const target = await client.query(
          `
            UPDATE competitor_watch_targets
            SET deleted_at = COALESCE(deleted_at, NOW()), updated_at = NOW()
            WHERE id = $1
              AND deleted_at IS NULL
            RETURNING id
          `,
          [id]
        );
        if (!target.rows[0]) return false;
        await client.query(
          `
            UPDATE competitor_collection_runs
            SET
              status = 'cancelled',
              error_code = 'target_deleted',
              error_message = '同行目标已删除',
              finished_at = NOW(),
              updated_at = NOW()
            WHERE watch_target_id = $1
              AND status = 'queued'
          `,
          [id]
        );
        return true;
      });
    },

    async listCollectionRuns({ limit = 50 } = {}) {
      const normalizedLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
      const result = await pool.query(
        `${collectionRunSelect("")} ORDER BY run.created_at DESC, run.id DESC LIMIT $1`,
        [normalizedLimit]
      );
      return result.rows;
    },

    async getCollectionTargetAvailability(id, { now }) {
      const result = await pool.query(
        `
          SELECT
            (
              target.deleted_at IS NULL
              AND account.status = 'active'
              AND device.status = 'authorized'
              AND device.last_seen_at >= $2::timestamptz - INTERVAL '2 minutes'
              AND connection.container_id = target.container_id
              AND connection.owner_device_id = target.device_id
              AND lease.device_id = target.device_id
              AND lease.expires_at > $2::timestamptz
              AND NOT EXISTS (
                SELECT 1
                FROM browser_session_connections realtime
                WHERE realtime.container_id = target.container_id
                  AND realtime.source_type = 'qianchuan'
              )
            ) AS ready
          FROM competitor_watch_targets target
          JOIN competitor_access_accounts account
            ON account.id = target.access_account_id
          LEFT JOIN browser_session_devices device
            ON device.id = target.device_id
          LEFT JOIN browser_session_connections connection
            ON connection.source_type = target.connection_source_type
            AND connection.room_name = target.connection_room_name
            AND connection.account_name = target.connection_account_name
          LEFT JOIN browser_session_connection_leases lease
            ON lease.source_type = target.connection_source_type
            AND lease.room_name = target.connection_room_name
            AND lease.account_name = target.connection_account_name
          WHERE target.id = $1
          LIMIT 1
        `,
        [id, now]
      );
      return result.rows[0] || null;
    },

    async createScheduledCollectionRuns({ scheduledFor, businessDate, now }) {
      const result = await pool.query(
        `
          INSERT INTO competitor_collection_runs (
            watch_target_id, trigger_type, scheduled_for, business_date,
            status, target_snapshot, source_snapshot, error_code, error_message,
            finished_at
          )
          SELECT
            target.id,
            'scheduled',
            $1::timestamptz,
            $2::date,
            CASE
              WHEN device.status = 'authorized'
                AND device.last_seen_at >= $3::timestamptz - INTERVAL '2 minutes'
                AND connection.container_id = target.container_id
                AND connection.owner_device_id = target.device_id
                AND lease.device_id = target.device_id
                AND lease.expires_at > $3::timestamptz
                AND NOT EXISTS (
                  SELECT 1
                  FROM browser_session_connections realtime
                  WHERE realtime.container_id = target.container_id
                    AND realtime.source_type = 'qianchuan'
                )
              THEN 'queued'
              ELSE 'missed'
            END,
            ${targetSnapshotSql()},
            ${sourceSnapshotSql()},
            CASE
              WHEN device.status = 'authorized'
                AND device.last_seen_at >= $3::timestamptz - INTERVAL '2 minutes'
                AND connection.container_id = target.container_id
                AND connection.owner_device_id = target.device_id
                AND lease.device_id = target.device_id
                AND lease.expires_at > $3::timestamptz
                AND NOT EXISTS (
                  SELECT 1
                  FROM browser_session_connections realtime
                  WHERE realtime.container_id = target.container_id
                    AND realtime.source_type = 'qianchuan'
                )
              THEN NULL
              WHEN device.status <> 'authorized'
                OR device.last_seen_at < $3::timestamptz - INTERVAL '2 minutes'
              THEN 'terminal_offline'
              WHEN EXISTS (
                SELECT 1
                FROM browser_session_connections realtime
                WHERE realtime.container_id = target.container_id
                  AND realtime.source_type = 'qianchuan'
              ) THEN 'realtime_container_reserved'
              ELSE 'lease_unavailable'
            END,
            CASE
              WHEN device.status = 'authorized'
                AND device.last_seen_at >= $3::timestamptz - INTERVAL '2 minutes'
                AND connection.container_id = target.container_id
                AND connection.owner_device_id = target.device_id
                AND lease.device_id = target.device_id
                AND lease.expires_at > $3::timestamptz
                AND NOT EXISTS (
                  SELECT 1
                  FROM browser_session_connections realtime
                  WHERE realtime.container_id = target.container_id
                    AND realtime.source_type = 'qianchuan'
                )
              THEN NULL
              WHEN device.status <> 'authorized'
                OR device.last_seen_at < $3::timestamptz - INTERVAL '2 minutes'
              THEN '采集终端离线或未授权，当天不自动补抓'
              WHEN EXISTS (
                SELECT 1
                FROM browser_session_connections realtime
                WHERE realtime.container_id = target.container_id
                  AND realtime.source_type = 'qianchuan'
              ) THEN '实时直播数据容器不能用于同行采集'
              ELSE '固定来源没有有效采集租约，当天不自动补抓'
            END,
            CASE
              WHEN device.status = 'authorized'
                AND device.last_seen_at >= $3::timestamptz - INTERVAL '2 minutes'
                AND connection.container_id = target.container_id
                AND connection.owner_device_id = target.device_id
                AND lease.device_id = target.device_id
                AND lease.expires_at > $3::timestamptz
                AND NOT EXISTS (
                  SELECT 1
                  FROM browser_session_connections realtime
                  WHERE realtime.container_id = target.container_id
                    AND realtime.source_type = 'qianchuan'
                )
              THEN NULL
              ELSE $3::timestamptz
            END
          FROM competitor_watch_targets target
          JOIN competitor_access_accounts account
            ON account.id = target.access_account_id
          LEFT JOIN browser_session_devices device
            ON device.id = target.device_id
          LEFT JOIN browser_session_connections connection
            ON connection.source_type = target.connection_source_type
            AND connection.room_name = target.connection_room_name
            AND connection.account_name = target.connection_account_name
          LEFT JOIN browser_session_connection_leases lease
            ON lease.source_type = target.connection_source_type
            AND lease.room_name = target.connection_room_name
            AND lease.account_name = target.connection_account_name
          WHERE target.deleted_at IS NULL
            AND account.status = 'active'
          ON CONFLICT (watch_target_id, scheduled_for)
            WHERE trigger_type = 'scheduled'
            DO NOTHING
          RETURNING id
        `,
        [scheduledFor, businessDate, now]
      );
      const rows = [];
      for (const item of result.rows) {
        const row = await getRun(pool, item.id);
        if (row) rows.push(row);
      }
      return rows;
    },

    async createManualCollectionRun({ watchTargetId, scheduledFor, businessDate }) {
      const result = await pool.query(
        `
          INSERT INTO competitor_collection_runs (
            watch_target_id, trigger_type, scheduled_for, business_date,
            status, target_snapshot, source_snapshot
          )
          SELECT
            target.id,
            'manual',
            $2::timestamptz,
            $3::date,
            'queued',
            ${targetSnapshotSql()},
            ${sourceSnapshotSql()}
          FROM competitor_watch_targets target
          JOIN competitor_access_accounts account
            ON account.id = target.access_account_id
          WHERE target.id = $1
            AND target.deleted_at IS NULL
            AND account.status = 'active'
          RETURNING id
        `,
        [watchTargetId, scheduledFor, businessDate]
      );
      return result.rows[0] ? getRun(pool, result.rows[0].id) : null;
    },

    async claimNextCollectionRun({
      deviceId,
      sourceType,
      roomName,
      accountName,
      claimTtlSeconds,
      now,
    }) {
      return withTransaction(pool, async (client) => {
        await client.query(
          `SELECT pg_advisory_xact_lock(hashtext($1))`,
          [[sourceType, roomName, accountName].join("\u001f")]
        );
        await client.query(
          `
            UPDATE competitor_collection_runs run
            SET
              status = 'missed',
              error_code = 'claim_window_expired',
              error_message = '未在定时采集窗口内领取，当天不自动补抓',
              finished_at = $1::timestamptz,
              updated_at = NOW()
            WHERE run.status = 'queued'
              AND run.trigger_type = 'scheduled'
              AND run.scheduled_for + ($2::integer * INTERVAL '1 second') <= $1::timestamptz
          `,
          [now, claimTtlSeconds]
        );
        await client.query(
          `
            UPDATE competitor_collection_runs run
            SET
              status = 'missed',
              error_code = 'claim_expired',
              error_message = '采集终端未在领取时限内完成，当天不自动补抓',
              finished_at = $1::timestamptz,
              updated_at = NOW()
            WHERE run.status IN ('claimed', 'running')
              AND run.claim_expires_at <= $1::timestamptz
          `,
          [now]
        );
        const result = await client.query(
          `
            WITH candidate AS (
              SELECT run.id
              FROM competitor_collection_runs run
              JOIN competitor_watch_targets target
                ON target.id = run.watch_target_id
              JOIN competitor_access_accounts account
                ON account.id = target.access_account_id
              JOIN browser_session_devices device
                ON device.id = target.device_id
              JOIN browser_session_connections connection
                ON connection.source_type = target.connection_source_type
                AND connection.room_name = target.connection_room_name
                AND connection.account_name = target.connection_account_name
              WHERE run.status = 'queued'
                AND target.deleted_at IS NULL
                AND target.device_id = $1
                AND target.connection_source_type = $2
                AND target.connection_room_name = $3
                AND target.connection_account_name = $4
                AND account.status = 'active'
                AND device.status = 'authorized'
                AND connection.container_id = target.container_id
                AND connection.owner_device_id = target.device_id
                AND NOT EXISTS (
                  SELECT 1
                  FROM browser_session_connections realtime
                  WHERE realtime.container_id = target.container_id
                    AND realtime.source_type = 'qianchuan'
                )
                AND NOT EXISTS (
                  SELECT 1
                  FROM competitor_collection_runs active_run
                  JOIN competitor_watch_targets active_target
                    ON active_target.id = active_run.watch_target_id
                  WHERE active_target.access_account_id = target.access_account_id
                    AND active_target.device_id = target.device_id
                    AND active_target.container_id = target.container_id
                    AND active_run.status IN ('claimed', 'running')
                    AND active_run.claim_expires_at > $5::timestamptz
                )
              ORDER BY run.scheduled_for, run.id
              FOR UPDATE OF run SKIP LOCKED
              LIMIT 1
            )
            UPDATE competitor_collection_runs run
            SET
              status = 'claimed',
              executor_device_id = $1,
              claimed_at = $5::timestamptz,
              claim_expires_at = $5::timestamptz + ($6::integer * INTERVAL '1 second'),
              updated_at = NOW()
            FROM candidate
            WHERE run.id = candidate.id
            RETURNING run.id
          `,
          [deviceId, sourceType, roomName, accountName, now, claimTtlSeconds]
        );
        return result.rows[0] ? getRun(client, result.rows[0].id) : null;
      });
    },

    async completeCollectionRun({
      runId,
      deviceId,
      sourceType,
      roomName,
      accountName,
      resultSnapshot,
      capturedAt,
    }) {
      return withTransaction(pool, async (client) => {
        const result = await client.query(
          `
            UPDATE competitor_collection_runs run
            SET
              status = 'succeeded',
              result_snapshot = $6::jsonb,
              captured_at = $7::timestamptz,
              finished_at = NOW(),
              claim_expires_at = NULL,
              updated_at = NOW()
            FROM competitor_watch_targets target
            WHERE run.id = $1
              AND target.id = run.watch_target_id
              AND run.status IN ('claimed', 'running')
              AND run.executor_device_id = $2
              AND run.claim_expires_at > NOW()
              AND target.connection_source_type = $3
              AND target.connection_room_name = $4
              AND target.connection_account_name = $5
            RETURNING run.id
          `,
          [runId, deviceId, sourceType, roomName, accountName, JSON.stringify(resultSnapshot || {}), capturedAt]
        );
        return result.rows[0] ? getRun(client, result.rows[0].id) : null;
      });
    },

    async failCollectionRun({
      runId,
      deviceId,
      sourceType,
      roomName,
      accountName,
      status,
      errorCode,
      errorMessage,
    }) {
      return withTransaction(pool, async (client) => {
        const result = await client.query(
          `
            UPDATE competitor_collection_runs run
            SET
              status = $6,
              error_code = $7,
              error_message = $8,
              finished_at = NOW(),
              claim_expires_at = NULL,
              updated_at = NOW()
            FROM competitor_watch_targets target
            WHERE run.id = $1
              AND target.id = run.watch_target_id
              AND run.status IN ('claimed', 'running')
              AND run.executor_device_id = $2
              AND run.claim_expires_at > NOW()
              AND target.connection_source_type = $3
              AND target.connection_room_name = $4
              AND target.connection_account_name = $5
            RETURNING run.id
          `,
          [runId, deviceId, sourceType, roomName, accountName, status, errorCode, errorMessage]
        );
        return result.rows[0] ? getRun(client, result.rows[0].id) : null;
      });
    },

    async pauseCollectionSourceQueue({
      accessAccountId,
      deviceId,
      containerId,
      errorCode,
      errorMessage,
    }) {
      const result = await pool.query(
        `
          UPDATE competitor_collection_runs run
          SET
            status = 'login_required',
            error_code = $4,
            error_message = $5,
            finished_at = NOW(),
            updated_at = NOW()
          FROM competitor_watch_targets target
          WHERE target.id = run.watch_target_id
            AND target.access_account_id = $1
            AND target.device_id = $2
            AND target.container_id = $3
            AND run.status = 'queued'
        `,
        [accessAccountId, deviceId, containerId, errorCode, errorMessage]
      );
      return result.rowCount;
    },
  };
}

module.exports = {
  createCompetitorCollectionRepository,
};
