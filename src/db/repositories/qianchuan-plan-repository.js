function createQianchuanPlanRepository(pool) {
  return {
    async listPlans() {
      const result = await pool.query(`
        SELECT *
        FROM qianchuan_plans
        ORDER BY updated_at DESC, id DESC
      `);
      return result.rows;
    },

    async createPlan(input) {
      const result = await pool.query(
        `
          INSERT INTO qianchuan_plans (
            plan_name, room_name, account_name, qianchuan_account_name,
            ad_id, canonical_url
          )
          VALUES ($1, $2, $3, $4, $5, $6)
          RETURNING *
        `,
        [
          input.planName,
          input.roomName,
          input.accountName,
          input.qianchuanAccountName,
          input.adId,
          input.canonicalUrl,
        ]
      );
      return result.rows[0] || null;
    },

    async deletePlan(id) {
      const result = await pool.query(
        `
          DELETE FROM qianchuan_plans
          WHERE id = $1
          RETURNING *
        `,
        [id]
      );
      return result.rows[0] || null;
    },
  };
}

module.exports = {
  createQianchuanPlanRepository,
};
