const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { AuthError, normalizeIdentity, assertActiveMember, createAuthorizationProof, createSessionCredential, digestCredential, sessionDecision, SESSION_MS, MEMBER_FRESH_MS } = require('../src/domain/employee-auth');
const config = { appId: 'cli_test', tenantKey: 'company' };
const active = { is_activated: true, is_frozen: false, is_resigned: false, is_exited: false, is_unjoin: false };
const now = 1800000000000;
const fails = (fn, code) => assert.throws(fn, e => e instanceof AuthError && e.code === code);

test('identity is scoped to configured app/tenant and retains only necessary fields', () => {
  assert.deepEqual(normalizeIdentity({ open_id: 'ou_1', tenant_key: 'company', name: '员工', email: 'private' }, config), { appId: 'cli_test', tenantKey: 'company', openId: 'ou_1', name: '员工' });
  for (const data of [{ open_id: 'ou_1', tenant_key: 'other' }, { open_id: 'ou_1' }, {}]) fails(() => normalizeIdentity(data, config), 'EMPLOYEE_IDENTITY_REJECTED');
  fails(() => normalizeIdentity({}, {}), 'EMPLOYEE_AUTH_NOT_CONFIGURED');
});
test('exact member and all five boolean status fields are mandatory', () => {
  assert.doesNotThrow(() => assertActiveMember({ open_id: 'ou_1', status: active }, 'ou_1'));
  fails(() => assertActiveMember({ open_id: 'wrong', status: active }, 'ou_1'), 'EMPLOYEE_IDENTITY_REJECTED');
  for (const key of Object.keys(active)) {
    fails(() => assertActiveMember({ open_id: 'ou_1', status: { ...active, [key]: !active[key] } }, 'ou_1'), 'EMPLOYEE_INACTIVE');
    for (const value of [undefined, null, 0, 'false']) fails(() => assertActiveMember({ open_id: 'ou_1', status: { ...active, [key]: value } }, 'ou_1'), 'EMPLOYEE_STATUS_UNAVAILABLE');
  }
});
test('state/verifier use independent randomness and PKCE uses S256', () => {
  const a = createAuthorizationProof(), b = createAuthorizationProof();
  const values = [a.state, a.verifier, b.state, b.verifier];
  values.forEach(v => assert.match(v, /^[A-Za-z0-9_-]{43}$/));
  assert.equal(new Set(values).size, 4);
  assert.equal(a.challenge, createHash('sha256').update(a.verifier).digest('base64url'));
});
test('random session token is hashed; maximum lifetime is seven days', () => {
  assert.equal(SESSION_MS, 7 * 24 * 60 * 60 * 1000);
  assert.equal(MEMBER_FRESH_MS, 5 * 60 * 1000);
  const a = createSessionCredential(now), b = createSessionCredential(now);
  assert.notEqual(a.token, b.token);
  assert.notEqual(a.digest, a.token);
  assert.equal(a.digest, digestCredential(a.token));
  assert.equal(a.issuedAt, now);
  assert.equal(a.expiresAt, now + SESSION_MS);
  for (const value of ['', 'arbitrary-cookie', undefined]) fails(() => digestCredential(value), 'EMPLOYEE_SESSION_INVALID');
});
test('boundary checks never extend sessions or accept stale/future member evidence', () => {
  const s = { issuedAt: now, expiresAt: now + SESSION_MS, revokedAt: null };
  assert.equal(sessionDecision(s, now, now), 'allow');
  assert.equal(sessionDecision(s, now, now + MEMBER_FRESH_MS - 1), 'allow');
  assert.equal(sessionDecision(s, now, now + MEMBER_FRESH_MS), 'recheck');
  for (const v of [undefined, null, NaN, now + 1]) assert.equal(sessionDecision(s, v, now), 'recheck');
  assert.equal(sessionDecision(s, now + SESSION_MS, now + SESSION_MS), 'expired');
  assert.equal(sessionDecision(s, now, now - 1), 'expired');
  assert.equal(sessionDecision({ ...s, expiresAt: now + SESSION_MS + 1 }, now, now), 'expired');
  assert.equal(sessionDecision({ ...s, revokedAt: now }, now, now), 'expired');
  assert.equal(sessionDecision(null, now, now), 'expired');
  assert.equal(s.expiresAt, now + SESSION_MS);
});
