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
