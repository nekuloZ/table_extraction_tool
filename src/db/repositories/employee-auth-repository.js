const { withTransaction } = require('./transaction');
const date = value => new Date(value);
const millis = value => value == null ? null : new Date(value).getTime();

function createEmployeeAuthRepository(pool) {
  return {
    async saveAuthorization(tx) {
      await withTransaction(pool, async db => {
        await db.query('DELETE FROM employee_auth_transactions WHERE expires_at <= $1', [date(tx.createdAt)]);
        await db.query(`INSERT INTO employee_auth_transactions
          (state_digest, binding_digest, app_id, tenant_key, pkce_verifier, return_path, created_at, expires_at)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [tx.stateDigest, tx.bindingDigest, tx.appId, tx.tenantKey, tx.verifier, tx.returnPath, date(tx.createdAt), date(tx.expiresAt)]);
      });
    },
    async consumeAuthorization({ stateDigest, bindingDigest, appId, tenantKey, now }) {
      // DELETE ... RETURNING atomically consumes the secret, including concurrent callbacks.
      const result = await pool.query(`DELETE FROM employee_auth_transactions
        WHERE state_digest=$1 AND binding_digest=$2 AND app_id=$3 AND tenant_key=$4
          AND created_at <= $5 AND expires_at > $5 RETURNING pkce_verifier, return_path`,
      [stateDigest, bindingDigest, appId, tenantKey, date(now)]);
      const row = result.rows[0];
      return row ? { verifier: row.pkce_verifier, returnPath: row.return_path } : null;
    },
    async createSession({ identity, session, verifiedAt, now }) {
      return withTransaction(pool, async db => {
        const result = await db.query(`INSERT INTO employee_auth_users
          (app_id, tenant_key, open_id, display_name, verified_at, last_login_at)
          VALUES ($1,$2,$3,$4,$5,$6)
          ON CONFLICT (app_id, tenant_key, open_id) DO UPDATE SET
            display_name=EXCLUDED.display_name,
            verified_at=GREATEST(employee_auth_users.verified_at, EXCLUDED.verified_at),
            last_login_at=GREATEST(employee_auth_users.last_login_at, EXCLUDED.last_login_at)
          WHERE employee_auth_users.invalidated_at IS NULL OR EXCLUDED.verified_at > employee_auth_users.invalidated_at
          RETURNING id, auth_revision`,
        [identity.appId, identity.tenantKey, identity.openId, identity.name, date(verifiedAt), date(now)]);
        const user = result.rows[0];
        if (!user) return false;
        await db.query(`INSERT INTO employee_auth_sessions
          (token_digest, user_id, auth_revision, issued_at, expires_at) VALUES ($1,$2,$3,$4,$5)`,
        [session.digest, user.id, user.auth_revision, date(session.issuedAt), date(session.expiresAt)]);
        return true;
      });
    },
    async getSession(digest, { appId, tenantKey }) {
      const result = await pool.query(`SELECT s.issued_at, s.expires_at, s.revoked_at,
          u.id, u.app_id, u.tenant_key, u.open_id, u.display_name, u.auth_revision, u.verified_at
        FROM employee_auth_sessions s JOIN employee_auth_users u ON u.id=s.user_id
        WHERE s.token_digest=$1 AND u.app_id=$2 AND u.tenant_key=$3 AND s.auth_revision=u.auth_revision`,
      [digest, appId, tenantKey]);
      const row = result.rows[0];
      return row ? {
        issuedAt: millis(row.issued_at), expiresAt: millis(row.expires_at), revokedAt: millis(row.revoked_at),
        verifiedAt: millis(row.verified_at), authRevision: String(row.auth_revision),
        user: { id: String(row.id), appId: row.app_id, tenantKey: row.tenant_key, openId: row.open_id, name: row.display_name },
      } : null;
    },
    async recordMemberVerification({ userId, revision, verifiedAt }) {
      const result = await pool.query(`UPDATE employee_auth_users
        SET verified_at=GREATEST(verified_at,$3) WHERE id=$1 AND auth_revision=$2`, [userId, revision, date(verifiedAt)]);
      return result.rowCount === 1;
    },
    async revokeUser(userId, now) {
      await withTransaction(pool, async db => {
        // All writers lock user before sessions. Late verification cannot match old revision.
        await db.query('UPDATE employee_auth_users SET auth_revision=auth_revision+1, verified_at=NULL, invalidated_at=GREATEST(invalidated_at,$2) WHERE id=$1', [userId, date(now)]);
        await db.query('UPDATE employee_auth_sessions SET revoked_at=COALESCE(revoked_at,$2) WHERE user_id=$1', [userId, date(now)]);
      });
    },
    async revokeSession(digest, now, { appId, tenantKey }) {
      await pool.query(`UPDATE employee_auth_sessions s SET revoked_at=COALESCE(s.revoked_at,$2)
        FROM employee_auth_users u WHERE s.user_id=u.id AND s.token_digest=$1 AND u.app_id=$3 AND u.tenant_key=$4`,
      [digest, date(now), appId, tenantKey]);
    },
  };
}

module.exports = { createEmployeeAuthRepository };
