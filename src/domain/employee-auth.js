const { randomBytes, createHash } = require('node:crypto');

const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const MEMBER_FRESH_MS = 5 * 60 * 1000;
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const timestamp = value => Number.isSafeInteger(value) && value >= 0;

// Only fixed internal codes are exposed. Never attach provider responses or credentials.
class AuthError extends Error {
  constructor(code, status) {
    super(code);
    this.name = 'AuthError';
    this.code = code;
    this.status = status;
    this.expose = true;
  }
}
function normalizeIdentity(data, { appId, tenantKey } = {}) {
  if (!identifier(appId) || !identifier(tenantKey)) throw new AuthError('EMPLOYEE_AUTH_NOT_CONFIGURED', 503);
  if (!identifier(data?.open_id) || data?.tenant_key !== tenantKey) throw new AuthError('EMPLOYEE_IDENTITY_REJECTED', 403);
  return { appId, tenantKey, openId: data.open_id, name: typeof data.name === 'string' ? data.name.slice(0, 200) : '' };
}
function assertActiveMember(user, openId) {
  if (!user || !identifier(user.open_id)) throw new AuthError('EMPLOYEE_STATUS_UNAVAILABLE', 503);
  if (!identifier(openId) || user.open_id !== openId) throw new AuthError('EMPLOYEE_IDENTITY_REJECTED', 403);
  const expected = { is_activated: true, is_frozen: false, is_resigned: false, is_exited: false, is_unjoin: false };
  if (!user.status || Object.keys(expected).some(key => typeof user.status[key] !== 'boolean')) {
    throw new AuthError('EMPLOYEE_STATUS_UNAVAILABLE', 503);
  }
  if (Object.entries(expected).some(([key, value]) => user.status[key] !== value)) throw new AuthError('EMPLOYEE_INACTIVE', 403);
}
function createAuthorizationProof() {
  const verifier = randomBytes(32).toString('base64url');
  return { state: randomBytes(32).toString('base64url'), verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}
function digestCredential(token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw new AuthError('EMPLOYEE_SESSION_INVALID', 401);
  return createHash('sha256').update(token).digest('hex');
}
function createSessionCredential(now) {
  if (!timestamp(now) || !timestamp(now + SESSION_MS)) throw new AuthError('EMPLOYEE_SESSION_INVALID', 401);
  const token = randomBytes(32).toString('base64url');
  // Caller sends token only in the cookie and persists only digest/timestamps.
  return { token, digest: digestCredential(token), issuedAt: now, expiresAt: now + SESSION_MS };
}
function sessionDecision(session, verifiedAt, now) {
  if (!session || !timestamp(now) || !timestamp(session.issuedAt) || !timestamp(session.expiresAt) ||
      session.revokedAt !== null || session.issuedAt > now || session.expiresAt <= now ||
      session.expiresAt - session.issuedAt > SESSION_MS) return 'expired';
  if (!timestamp(verifiedAt) || verifiedAt > now || now - verifiedAt >= MEMBER_FRESH_MS) return 'recheck';
  return 'allow';
}

module.exports = { AuthError, normalizeIdentity, assertActiveMember, createAuthorizationProof, createSessionCredential, digestCredential, sessionDecision, SESSION_MS, MEMBER_FRESH_MS };
