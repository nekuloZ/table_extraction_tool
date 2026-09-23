const test = require('node:test');
const assert = require('node:assert/strict');
const { createEmployeeAuthService } = require('../src/services/employee-auth-service');
const { AuthError, SESSION_MS, MEMBER_FRESH_MS, digestCredential } = require('../src/domain/employee-auth');
const identity = { appId: 'cli_test', tenantKey: 'company', openId: 'ou_1', name: '员工' };
const errorCode = code => e => e instanceof AuthError && e.code === code;

function setup({ logAuthEvent = () => {} } = {}) {
  let time = 1800000000000, calls = 0, checks = 0;
  const transactions = new Map(), sessions = new Map();
  let revision = '1', verifiedAt = time;
  const repo = {
    async saveAuthorization(tx) { transactions.set(tx.stateDigest, { ...tx }); },
    async consumeAuthorization(input) {
      const tx = transactions.get(input.stateDigest);
      if (!tx || tx.bindingDigest !== input.bindingDigest || tx.expiresAt <= input.now || tx.appId !== input.appId || tx.tenantKey !== input.tenantKey) return null;
      transactions.delete(input.stateDigest);
      return { verifier: tx.verifier, returnPath: tx.returnPath };
    },
    async createSession(input) {
      assert.equal(input.session.token, undefined, 'raw token must not reach repository');
      verifiedAt = input.verifiedAt;
      sessions.set(input.session.digest, { ...input.session, user: { ...input.identity, id: '1' }, authRevision: revision, revokedAt: null });
      return true;
    },
    async getSession(digest, scope) {
      const s = sessions.get(digest);
      return s && s.authRevision === revision && s.user.appId === scope.appId && s.user.tenantKey === scope.tenantKey ? { ...s, verifiedAt } : null;
    },
    async recordMemberVerification(input) { if (input.revision !== revision) return false; verifiedAt = input.verifiedAt; return true; },
    async revokeUser() { revision = String(Number(revision) + 1); verifiedAt = null; },
    async revokeSession(digest) { const s = sessions.get(digest); if (s) s.revokedAt = time; },
  };
  const provider = {
    authorizationUrl(proof) { return 'https://accounts.feishu.cn/authorize?state=' + proof.state; },
    async authenticate() { calls++; return { identity, verifiedAt: time }; },
    async verifyMember() { checks++; return { verifiedAt: time }; },
  };
  const service = createEmployeeAuthService({ repository: repo, client: provider, appId: identity.appId, tenantKey: identity.tenantKey, now: () => time, logAuthEvent });
  return { service, repo, provider, transactions, sessions, setTime: v => { time = v; }, get time() { return time; }, get calls() { return calls; }, get checks() { return checks; } };
}
async function login(f) {
  const start = await f.service.startAuthorization({ returnPath: '/competitors?tab=benchmark' });
  const state = new URL(start.url).searchParams.get('state');
  return f.service.finishAuthorization({ state, bindingToken: start.bindingToken, code: 'code' });
}

test('browser bound authorization is hashed, consumed once and produces a new session', async () => {
  const f = setup();
  const start = await f.service.startAuthorization({ returnPath: '/competitors' });
  const state = new URL(start.url).searchParams.get('state');
  const tx = [...f.transactions.values()][0];
  assert.equal(tx.stateDigest, digestCredential(state));
  assert.equal(tx.bindingDigest, digestCredential(start.bindingToken));
  assert.equal(tx.state, undefined);
  assert.equal(tx.bindingToken, undefined);
  const args = { state, bindingToken: start.bindingToken, code: 'code' };
  const result = await f.service.finishAuthorization(args);
  assert.equal(result.returnPath, '/competitors');
  assert.equal(result.expiresAt, f.time + SESSION_MS);
  assert.equal((await f.service.readSession(result.token)).user.openId, identity.openId);
  await assert.rejects(f.service.finishAuthorization(args), errorCode('EMPLOYEE_AUTHORIZATION_REJECTED'));
  assert.equal(f.calls, 1);
});
test('wrong browser binding does not consume a valid authorization', async () => {
  const events = [];
  const f = setup({ logAuthEvent: event => events.push(event) }), start = await f.service.startAuthorization();
  const state = new URL(start.url).searchParams.get('state');
  const other = await f.service.startAuthorization();
  await assert.rejects(f.service.finishAuthorization({ state, bindingToken: other.bindingToken, code: 'code' }));
  assert.deepEqual(events, [{ stage: 'authorization_transaction_unmatched' }]);
  await f.service.finishAuthorization({ state, bindingToken: start.bindingToken, code: 'code' });
  assert.equal(f.calls, 1);
});
test('provider cancellation consumes transaction; authorization timeout is exact', async () => {
  const events = [];
  const f = setup({ logAuthEvent: event => events.push(event) }), start = await f.service.startAuthorization();
  const args = { state: new URL(start.url).searchParams.get('state'), bindingToken: start.bindingToken, code: 'code' };
  await assert.rejects(f.service.finishAuthorization({ ...args, providerError: 'access_denied' }), errorCode('EMPLOYEE_AUTHORIZATION_REJECTED'));
  assert.deepEqual(events, [{ stage: 'authorization_provider_rejected' }]);
  await assert.rejects(f.service.finishAuthorization(args));
  const fresh = await f.service.startAuthorization();
  f.setTime(fresh.expiresAt);
  await assert.rejects(f.service.finishAuthorization({ state: new URL(fresh.url).searchParams.get('state'), bindingToken: fresh.bindingToken, code: 'code' }));
  assert.equal(f.calls, 0);
});
test('provider code exchange rejection is observable without logging credentials', async () => {
  const events = [];
  const f = setup({ logAuthEvent: event => events.push(event) });
  f.provider.authenticate = async () => { throw new AuthError('EMPLOYEE_AUTHORIZATION_REJECTED', 401); };
  const start = await f.service.startAuthorization();
  await assert.rejects(f.service.finishAuthorization({ state: new URL(start.url).searchParams.get('state'), bindingToken: start.bindingToken, code: 'private-code' }), errorCode('EMPLOYEE_AUTHORIZATION_REJECTED'));
  assert.deepEqual(events, [{ stage: 'authorization_exchange_rejected' }]);
  assert.doesNotMatch(JSON.stringify(events), /private-code|authorization_url|binding/);
});
test('external, encoded and control-character return paths are rejected', async () => {
  const f = setup();
  for (const returnPath of ['https://evil.test', '//evil.test', '/\\evil.test', '/%2f%2fevil.test', '/%5cevil.test', '/%0d%0aLocation:evil', '/\nfoo']) {
    await assert.rejects(f.service.startAuthorization({ returnPath }), errorCode('EMPLOYEE_RETURN_PATH_INVALID'));
  }
  assert.equal(f.transactions.size, 0);
});
test('outage does not refresh member evidence; seven day session never slides', async () => {
  const f = setup(), result = await login(f);
  f.setTime(f.time + MEMBER_FRESH_MS);
  f.provider.verifyMember = async () => { throw new AuthError('EMPLOYEE_PROVIDER_UNAVAILABLE', 503); };
  await assert.rejects(f.service.readSession(result.token), errorCode('EMPLOYEE_PROVIDER_UNAVAILABLE'));
  f.provider.verifyMember = async () => ({ verifiedAt: f.time });
  assert.equal((await f.service.readSession(result.token)).expiresAt, result.expiresAt);
  f.setTime(result.expiresAt);
  await assert.rejects(f.service.readSession(result.token), errorCode('EMPLOYEE_SESSION_INVALID'));
});
test('explicit invalidation revokes every session, but data permission does not revoke', async () => {
  const f = setup(), a = await login(f), b = await login(f);
  f.setTime(f.time + MEMBER_FRESH_MS);
  f.provider.verifyMember = async () => { throw new AuthError('EMPLOYEE_DIRECTORY_UNAVAILABLE', 503); };
  await assert.rejects(f.service.readSession(a.token), errorCode('EMPLOYEE_DIRECTORY_UNAVAILABLE'));
  f.provider.verifyMember = async () => { throw new AuthError('EMPLOYEE_INACTIVE', 403); };
  await assert.rejects(f.service.readSession(a.token), errorCode('EMPLOYEE_INACTIVE'));
  await assert.rejects(f.service.readSession(b.token), errorCode('EMPLOYEE_SESSION_INVALID'));
});
test('logout is idempotent and late verification cannot reopen logged-out session', async () => {
  const f = setup(), a = await login(f);
  f.setTime(f.time + MEMBER_FRESH_MS);
  let release;
  f.provider.verifyMember = () => new Promise(resolve => { release = resolve; });
  const pending = f.service.readSession(a.token);
  await new Promise(resolve => setImmediate(resolve));
  await f.service.logout(a.token);
  release({ verifiedAt: f.time });
  await assert.rejects(pending, errorCode('EMPLOYEE_SESSION_INVALID'));
  await f.service.logout(a.token);
  await f.service.logout('invalid');
});
test('storage errors are sanitized and untrusted provider identity cannot create a session', async () => {
  const f = setup();
  f.repo.saveAuthorization = async () => { throw new Error('private-sql-credential'); };
  await assert.rejects(f.service.startAuthorization(), e => e.code === 'EMPLOYEE_AUTH_STORAGE_UNAVAILABLE' && !e.stack.includes('private-sql-credential'));
  const g = setup();
  g.provider.authenticate = async () => ({ identity: { ...identity, tenantKey: 'other' }, verifiedAt: g.time });
  await assert.rejects(login(g), errorCode('EMPLOYEE_IDENTITY_REJECTED'));
  assert.equal(g.sessions.size, 0);
});

test('URL normalization cannot turn a local path into a protocol-relative redirect', async () => {
  const f = setup();
  for (const path of ['/a/..//evil.test', '/%2e%2e//evil.test', '/.//evil.test']) {
    await assert.rejects(f.service.startAuthorization({ returnPath: path }), errorCode('EMPLOYEE_RETURN_PATH_INVALID'));
  }
});
