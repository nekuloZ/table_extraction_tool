function createDailyHandoffRepository(pool) {
  return {
    async getByDate(date) {
      const result = await pool.query(
        "SELECT * FROM daily_handoffs WHERE business_date = $1 LIMIT 1",
        [date]
      );
      return result.rows[0] || null;
    },

    async syncAutomatic({ date, autoHandoffMinute, earlyOperator, lateOperator }) {
      const result = await pool.query(
        `
          INSERT INTO daily_handoffs (
            business_date, auto_handoff_minute, handoff_minute,
            early_operator, late_operator, overridden
          )
          VALUES ($1, $2, $2, $3, $4, FALSE)
          ON CONFLICT (business_date)
          DO UPDATE SET
            auto_handoff_minute = EXCLUDED.auto_handoff_minute,
            handoff_minute = CASE
              WHEN daily_handoffs.overridden THEN daily_handoffs.handoff_minute
              ELSE EXCLUDED.handoff_minute
            END,
            early_operator = CASE
              WHEN daily_handoffs.overridden THEN daily_handoffs.early_operator
              ELSE EXCLUDED.early_operator
            END,
            late_operator = CASE
              WHEN daily_handoffs.overridden THEN daily_handoffs.late_operator
              ELSE EXCLUDED.late_operator
            END,
            updated_at = NOW()
          RETURNING *
        `,
        [date, autoHandoffMinute, earlyOperator, lateOperator]
      );
      return result.rows[0];
    },

    async setOverride({ date, handoffMinute, earlyOperator, lateOperator, reason }) {
      const result = await pool.query(
        `
          UPDATE daily_handoffs
          SET
            handoff_minute = $2,
            early_operator = $3,
            late_operator = $4,
            overridden = TRUE,
            override_reason = $5,
            updated_at = NOW()
          WHERE business_date = $1
          RETURNING *
        `,
        [date, handoffMinute, earlyOperator, lateOperator, reason]
      );
      return result.rows[0] || null;
    },

    async clearOverride(date) {
      const result = await pool.query(
        `
          UPDATE daily_handoffs
          SET
            handoff_minute = auto_handoff_minute,
            overridden = FALSE,
            override_reason = '',
            updated_at = NOW()
          WHERE business_date = $1
          RETURNING *
        `,
        [date]
      );
      return result.rows[0] || null;
    },
  };
}

module.exports = {
  createDailyHandoffRepository,
};
