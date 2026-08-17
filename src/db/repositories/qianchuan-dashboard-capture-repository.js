function createQianchuanDashboardCaptureRepository(pool) {
  return {
    async create(input = {}) {
      const result = await pool.query(
        `
          INSERT INTO qianchuan_dashboard_captures (
            qianchuan_data_sheet_id, fingerprint, submission_key, source, captured_at,
            page_url, capture_context, metrics, trend, action_log, status
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::jsonb, $10::jsonb, 'processing')
          ON CONFLICT DO NOTHING
          RETURNING *
        `,
        [
          input.sheetId,
          input.fingerprint,
          input.submissionKey,
          input.source,
          input.capturedAt,
          input.pageUrl || null,
          JSON.stringify(input.context || {}),
          JSON.stringify(input.metrics || {}),
          JSON.stringify(input.trend || {}),
          JSON.stringify(input.actionLog || {}),
        ]
      );
      return result.rows[0] || null;
    },

    async listBySheetId(sheetId, limit = 12) {
      const safeLimit = Math.max(1, Math.min(Number(limit) || 12, 50));
      const result = await pool.query(
        `
          SELECT *
          FROM qianchuan_dashboard_captures
          WHERE qianchuan_data_sheet_id = $1
          ORDER BY captured_at DESC, id DESC
          LIMIT $2
        `,
        [sheetId, safeLimit]
      );
      return result.rows;
    },

    async findBySheetAndFingerprint(sheetId, fingerprint) {
      const result = await pool.query(
        `
          SELECT *
          FROM qianchuan_dashboard_captures
          WHERE qianchuan_data_sheet_id = $1 AND fingerprint = $2
          LIMIT 1
        `,
        [sheetId, fingerprint]
      );
      return result.rows[0] || null;
    },

    async findBySheetAndSubmissionKey(sheetId, submissionKey) {
      const result = await pool.query(
        `
          SELECT *
          FROM qianchuan_dashboard_captures
          WHERE qianchuan_data_sheet_id = $1 AND submission_key = $2
          LIMIT 1
        `,
        [sheetId, submissionKey]
      );
      return result.rows[0] || null;
    },

    async retry(id) {
      const result = await pool.query(
        `
          UPDATE qianchuan_dashboard_captures
          SET status = 'processing', error_message = NULL, updated_at = NOW()
          WHERE id = $1 AND status = 'failed'
          RETURNING *
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async markImported(id) {
      const result = await pool.query(
        `
          UPDATE qianchuan_dashboard_captures
          SET status = 'imported', imported_at = NOW(), error_message = NULL, updated_at = NOW()
          WHERE id = $1 AND status = 'processing'
          RETURNING *
        `,
        [id]
      );
      return result.rows[0] || null;
    },

    async markFailed(id, errorMessage) {
      const result = await pool.query(
        `
          UPDATE qianchuan_dashboard_captures
          SET status = 'failed', error_message = $2, updated_at = NOW()
          WHERE id = $1 AND status = 'processing'
          RETURNING *
        `,
        [id, errorMessage]
      );
      return result.rows[0] || null;
    },

    async invalidateBySheetId(sheetId, { client = null } = {}) {
      const queryable = client || pool;
      const result = await queryable.query(
        `
          UPDATE qianchuan_dashboard_captures
          SET
            status = 'failed',
            error_message = 'data_sheet_reset',
            imported_at = NULL,
            updated_at = NOW()
          WHERE qianchuan_data_sheet_id = $1
            AND status IN ('processing', 'imported')
          RETURNING *
        `,
        [sheetId]
      );
      return result.rows;
    },
  };
}

module.exports = {
  createQianchuanDashboardCaptureRepository,
};
