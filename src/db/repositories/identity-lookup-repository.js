const { withTransaction } = require("./transaction");
const { collectionError } = require("../../domain/competitor-collection");

function createIdentityLookupRepository(pool) {  return {
    async createNewProfileConfirmation({ requestId, collectionSessionId, accountName, expectedIdentity }) {
      return withTransaction(pool, async client => {
        const session = (await client.query(
          "SELECT * FROM competitor_collection_sessions WHERE id = $1 FOR SHARE", [collectionSessionId])).rows[0];
        if (!session || session.status !== "ready") {
          throw collectionError("请先确认采集会话可用", 409, "PROFILE_CONFIRMATION_CONTEXT_MISMATCH");
        }
        const inserted = await client.query(`INSERT INTO competitor_identity_lookups
          (request_id, collection_session_id, account_name, expires_at, expected_profile_identity)
          VALUES ($1, $2, $3, NOW() + INTERVAL '30 minutes', $4::jsonb)
          ON CONFLICT (request_id) DO NOTHING RETURNING *`,
          [requestId, collectionSessionId, accountName, JSON.stringify(expectedIdentity)]);
        const row = inserted.rows[0] || (await client.query(
          "SELECT * FROM competitor_identity_lookups WHERE request_id = $1", [requestId])).rows[0];
        if (!row || Number(row.collection_session_id) !== Number(collectionSessionId) || row.account_name !== accountName
          || row.expected_profile_identity?.targetKind !== expectedIdentity.targetKind
          || row.expected_profile_identity?.canonicalPlatformUid !== expectedIdentity.canonicalPlatformUid
          || (row.watch_target_id != null && !row.profile_save_receipt?.creationInput)) {
          throw collectionError("请求已用于其他目标，请重新发起", 409, "IDENTITY_LOOKUP_REQUEST_CONFLICT");
        }
        return row;
      });
    },
    // Internal only until terminal/plugin execution and save paths are ready.
    async createTargetProfileConfirmation({ targetId, requestId }) {
      return withTransaction(pool, async (client) => {
        const target = (await client.query(
          "SELECT * FROM competitor_watch_targets WHERE id = $1 FOR UPDATE", [targetId])).rows[0];
        if (!target || target.deleted_at) throw collectionError("同行目标不存在", 409, "PROFILE_TARGET_UNAVAILABLE");
        const session = (await client.query(
          "SELECT * FROM competitor_collection_sessions WHERE id = $1 FOR SHARE", [target.collection_session_id])).rows[0];
        if (!session || session.status !== "ready") {
          throw collectionError("请先确认采集会话可用", 409, "PROFILE_CONFIRMATION_CONTEXT_MISMATCH");
        }
        const expected = { targetKind: target.target_kind, canonicalPlatformUid: target.canonical_platform_uid };
        const created = await client.query(`
          INSERT INTO competitor_identity_lookups
            (request_id, collection_session_id, account_name, expires_at, watch_target_id, expected_profile_identity)
          VALUES ($1, $2, $3, NOW() + INTERVAL '30 minutes', $4, $5::jsonb)
          ON CONFLICT (request_id) DO NOTHING RETURNING *`,
          [requestId, target.collection_session_id, target.name, target.id, JSON.stringify(expected)]);
        const row = created.rows[0] || (await client.query(
          "SELECT * FROM competitor_identity_lookups WHERE request_id = $1", [requestId])).rows[0];
        if (!row || String(row.watch_target_id) !== String(target.id)
          || String(row.collection_session_id) !== String(target.collection_session_id)
          || row.expected_profile_identity?.targetKind !== expected.targetKind
          || row.expected_profile_identity?.canonicalPlatformUid !== expected.canonicalPlatformUid) {
          throw collectionError("查询请求与原目标不一致，请重新发起", 409, "IDENTITY_LOOKUP_REQUEST_CONFLICT");
        }
        return row;
      });
    },
    async getIdentityLookup(id) {
      const result = await pool.query(`SELECT *, expires_at > clock_timestamp() AS result_valid FROM competitor_identity_lookups WHERE id = $1`, [id]);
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

    // 任何读/写入口都可调用。时间以 PostgreSQL NOW() 为准，避免终端时钟、
    // Node 进程时间或前端轮询是否仍在运行决定查询会不会释放。
    async expireIdentityLookups() {
      const result = await pool.query(
        `
          UPDATE competitor_identity_lookups
          SET status = 'expired', error_code = 'IDENTITY_LOOKUP_EXPIRED',
              error_message = '企业号查询已过期，请重新查询', completed_at = NOW(), updated_at = NOW()
          WHERE status IN ('queued', 'claimed') AND expires_at <= NOW()
          RETURNING *
        `
      );
      return result.rows;
    },

    async claimNextIdentityLookup({ deviceId, collectionSessionId, claimTtlSeconds, supportsProfileConfirmation = false }) {
      return withTransaction(pool, async (client) => {
        await client.query(
          `
            UPDATE competitor_identity_lookups
          SET status = 'expired', error_code = 'IDENTITY_LOOKUP_EXPIRED',
              error_message = '企业号查询已过期，请重新查询', completed_at = NOW(), updated_at = NOW()
            WHERE status IN ('queued', 'claimed') AND expires_at <= NOW()
          `
        );
        const candidate = await client.query(
          `
            SELECT id, expected_profile_identity
            FROM competitor_identity_lookups
            WHERE collection_session_id = $1
              AND status = 'queued'
              AND expires_at > NOW()
            ORDER BY id
            FOR UPDATE SKIP LOCKED
            LIMIT 1
          `,
          [collectionSessionId]
        );
        const id = candidate.rows[0]?.id;
        if (!id) return null;
        if (candidate.rows[0].expected_profile_identity && supportsProfileConfirmation !== true) {
          throw collectionError("请升级采集终端及执行插件后重试", 409, "PROFILE_CONFIRMATION_UPGRADE_REQUIRED");
        }
        const result = await client.query(
          `
            UPDATE competitor_identity_lookups
            SET status = 'claimed', executor_device_id = $2, claim_token = md5(random()::text || clock_timestamp()::text),
                claimed_at = NOW(),
                claim_expires_at = NOW() + ($3::text || ' seconds')::interval,
                updated_at = NOW()
            WHERE id = $1
            RETURNING *
          `,
          [id, deviceId, Number(claimTtlSeconds)]
        );
        return result.rows[0] || null;
      });
    },

    async completeIdentityLookup({ id, deviceId, claimToken, candidates, confirmedProfile = null }) {
      const result = await pool.query(
        `
          UPDATE competitor_identity_lookups
          SET status = 'succeeded', candidates = $4::jsonb, confirmed_profile = $5::jsonb, error_code = '', error_message = '',
              completed_at = NOW(), updated_at = NOW()
          WHERE id = $1 AND status = 'claimed' AND executor_device_id = $2 AND claim_token = $3
            AND expires_at > NOW() AND claim_expires_at > NOW()
            AND ((expected_profile_identity IS NULL AND $5::jsonb IS NULL)
              OR (expected_profile_identity IS NOT NULL AND $5::jsonb IS NOT NULL
                AND expected_profile_identity->>'targetKind' = $5::jsonb->>'targetKind'
                AND expected_profile_identity->>'canonicalPlatformUid' = $5::jsonb->>'canonicalPlatformUid'))
          RETURNING *
        `,
        [id, deviceId, claimToken, JSON.stringify(candidates), confirmedProfile ? JSON.stringify(confirmedProfile) : null]
      );
      return result.rows[0] || null;
    },

    async failIdentityLookup({ id, deviceId, claimToken, errorCode, errorMessage }) {
      const result = await pool.query(
        `
          UPDATE competitor_identity_lookups
          SET status = 'failed', error_code = $4, error_message = $5, completed_at = NOW(), updated_at = NOW()
          WHERE id = $1 AND status = 'claimed' AND executor_device_id = $2 AND claim_token = $3
            AND expires_at > NOW() AND claim_expires_at > NOW()
          RETURNING *
        `,
        [id, deviceId, claimToken, errorCode, errorMessage]
      );
      return result.rows[0] || null;
    },

  };
}

module.exports = { createIdentityLookupRepository };
