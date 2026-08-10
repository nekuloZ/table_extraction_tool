const { withTransaction } = require("./transaction");

function createIdentityLookupRepository(pool) {  return {
    async getIdentityLookup(id) {
      const result = await pool.query(`SELECT * FROM competitor_identity_lookups WHERE id = $1`, [id]);
      return result.rows[0] || null;
    },

    async getIdentityLookupByRequestId(requestId) {
      const result = await pool.query(`SELECT * FROM competitor_identity_lookups WHERE request_id = $1`, [requestId]);
      return result.rows[0] || null;
    },

    async createIdentityLookup({ requestId, collectionSessionId, accountName, expiresAt }) {
      const result = await pool.query(
        `
          INSERT INTO competitor_identity_lookups (
            request_id, collection_session_id, account_name, expires_at
          ) VALUES ($1, $2, $3, $4)
          RETURNING *
        `,
        [requestId, collectionSessionId, accountName, expiresAt]
      );
      return result.rows[0] || null;
    },

    async claimNextIdentityLookup({ deviceId, collectionSessionId, claimTtlSeconds, now }) {
      return withTransaction(pool, async (client) => {
        await client.query(
          `
            UPDATE competitor_identity_lookups
            SET status = 'expired', updated_at = NOW()
            WHERE status IN ('queued', 'claimed') AND expires_at <= $1
          `,
          [now]
        );
        const candidate = await client.query(
          `
            SELECT id
            FROM competitor_identity_lookups
            WHERE collection_session_id = $1
              AND status = 'queued'
              AND expires_at > $2
            ORDER BY id
            FOR UPDATE SKIP LOCKED
            LIMIT 1
          `,
          [collectionSessionId, now]
        );
        const id = candidate.rows[0]?.id;
        if (!id) return null;
        const result = await client.query(
          `
            UPDATE competitor_identity_lookups
            SET status = 'claimed', executor_device_id = $2, claim_token = md5(random()::text || clock_timestamp()::text),
                claimed_at = $3::timestamptz,
                claim_expires_at = $3::timestamptz + ($4::text || ' seconds')::interval,
                updated_at = NOW()
            WHERE id = $1
            RETURNING *
          `,
          [id, deviceId, now, Number(claimTtlSeconds)]
        );
        return result.rows[0] || null;
      });
    },

    async completeIdentityLookup({ id, deviceId, claimToken, candidates }) {
      const result = await pool.query(
        `
          UPDATE competitor_identity_lookups
          SET status = 'succeeded', candidates = $4::jsonb, error_code = '', error_message = '',
              completed_at = NOW(), updated_at = NOW()
          WHERE id = $1 AND status = 'claimed' AND executor_device_id = $2 AND claim_token = $3
            AND expires_at > NOW() AND claim_expires_at > NOW()
          RETURNING *
        `,
        [id, deviceId, claimToken, JSON.stringify(candidates)]
      );
      return result.rows[0] || null;
    },

    async failIdentityLookup({ id, deviceId, claimToken, errorCode, errorMessage }) {
      const result = await pool.query(
        `
          UPDATE competitor_identity_lookups
          SET status = 'failed', error_code = $4, error_message = $5, completed_at = NOW(), updated_at = NOW()
          WHERE id = $1 AND status = 'claimed' AND executor_device_id = $2 AND claim_token = $3
          RETURNING *
        `,
        [id, deviceId, claimToken, errorCode, errorMessage]
      );
      return result.rows[0] || null;
    },

  };
}

module.exports = { createIdentityLookupRepository };
