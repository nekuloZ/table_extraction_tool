function createCaptureLabRepository(pool) {
  return {
    async createRun(input) {
      const result = await pool.query(
        `
          INSERT INTO capture_lab_runs (
            page_url, page_title, trigger_type, status,
            interval_ms, duration_ms, started_at, finished_at,
            tabs, summary, error_code, error_message, raw_payload
          )
          VALUES (
            $1, $2, $3, $4,
            $5, $6, $7, $8,
            $9::jsonb, $10::jsonb, $11, $12, $13::jsonb
          )
          RETURNING *
        `,
        [
          input.pageUrl,
          input.pageTitle || null,
          input.triggerType,
          input.status,
          input.intervalMs || null,
          input.durationMs || null,
          input.startedAt || null,
          input.finishedAt || null,
          JSON.stringify(input.tabs || []),
          JSON.stringify(input.summary || {}),
          input.errorCode || null,
          input.errorMessage || null,
          JSON.stringify(input.rawPayload || {}),
        ]
      );
      return result.rows[0] || null;
    },

    async listRuns({ limit = 50 } = {}) {
      const result = await pool.query(
        `
          SELECT *
          FROM capture_lab_runs
          ORDER BY created_at DESC, id DESC
          LIMIT $1
        `,
        [limit]
      );
      return result.rows;
    },

    async listMonitorRuns({ roomName, accountName, maxSessions = 13 } = {}) {
      const result = await pool.query(
        `
          WITH scoped_runs AS (
            SELECT
              *,
              NULLIF(raw_payload #>> '{snapshot,session,liveStartTime}', '')::timestamptz
                AS live_started_at,
              COALESCE(
                NULLIF(raw_payload #>> '{snapshot,capturedAt}', '')::timestamptz,
                finished_at,
                created_at
              ) AS captured_at
            FROM capture_lab_runs
            WHERE status = 'succeeded'
              AND raw_payload #>> '{snapshot,source}' = 'qianchuan_dashboard'
              AND raw_payload #>> '{snapshot,session,roomName}' = $1
              AND raw_payload #>> '{snapshot,session,accountName}' = $2
          ),
          recent_sessions AS (
            SELECT live_started_at
            FROM scoped_runs
            WHERE live_started_at IS NOT NULL
            GROUP BY live_started_at
            ORDER BY live_started_at DESC
            LIMIT $3
          )
          SELECT scoped_runs.*
          FROM scoped_runs
          INNER JOIN recent_sessions
            ON recent_sessions.live_started_at = scoped_runs.live_started_at
          ORDER BY scoped_runs.live_started_at ASC, scoped_runs.captured_at ASC, scoped_runs.id ASC
        `,
        [roomName, accountName, Math.min(13, Math.max(1, Number(maxSessions) || 13))]
      );
      return result.rows;
    },

    async getRun(id) {
      const result = await pool.query(
        `
          SELECT *
          FROM capture_lab_runs
          WHERE id = $1
          LIMIT 1
        `,
        [id]
      );
      return result.rows[0] || null;
    },
  };
}

module.exports = {
  createCaptureLabRepository,
};
