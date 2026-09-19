const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const request = require('supertest');
const express = require('express');
const { Pool } = require('pg');
const { assertGateConnectionString } = require('./postgres-gate-harness');
const { MIGRATION_GROUPS } = require('../src/db/migrations');
const { migrate } = require('../src/db/migrate');
const { withTransaction } = require('../src/db/repositories/transaction');
const { createEmployeeAuthRepository } = require('../src/db/repositories/employee-auth-repository');
const { createEmployeeAuthService } = require('../src/services/employee-auth-service');
const { createFeishuAuthClient } = require('../src/services/feishu-auth-client');
const { loadConfig } = require('../src/config');
const { createEmployeeAuthRuntime } = require('../src/auth/employee-runtime');
const { createApp } = require('../src/app');
const { createCollaborationAuditRepository } = require('../src/db/repositories/collaboration-audit-repository');
const { createCollaborationNotifier } = require('../src/collaboration/notifier');
const { notifyMutation } = require('../src/collaboration/route-mutation');
const { createSessionCredential, digestCredential, SESSION_MS, MEMBER_FRESH_MS } = require('../src/domain/employee-auth');

async function main() {
  const pool = new Pool({ connectionString: assertGateConnectionString(process.env.POSTGRES_GATE_URL), max: 8 });
  const checks = [];
  const ok = label => { checks.push(label); process.stdout.write(`PASS ${label}\n`); };
  const isCode = code => error => error.code === code;
  try {
    await withTransaction(pool, async db => {
      for (const group of MIGRATION_GROUPS.filter(g => !['employee_auth', 'collaboration_employee_audit'].includes(g.name))) {
        for (const sql of group.migrations) await db.query(sql);
      }
    });
    const before = (await pool.query('SELECT COUNT(*)::integer AS count FROM quick_replies')).rows[0].count;
    const legacyAudit = (await pool.query(`INSERT INTO collaboration_audit
      (resource_type,resource_id,operation,ip_mask) VALUES ('audit_gate','legacy','fixture','203.0.113.*') RETURNING *`)).rows[0];
    await migrate(pool);
    await migrate(pool);
    assert.equal((await pool.query('SELECT COUNT(*)::integer AS count FROM quick_replies')).rows[0].count, before);
    const migratedAudit = (await pool.query('SELECT * FROM collaboration_audit WHERE id=$1', [legacyAudit.id])).rows[0];
    assert.deepEqual(migratedAudit, { ...legacyAudit, employee_user_id: null, employee_name: null });
    ok('N-1 upgrade and full migration replay');

    let time = Date.now(), scenario = 'healthy', exchangeCount = 0, codeIndex = 0, releaseMember = null;
    const codes = new Map();
    const healthy = { is_activated: true, is_frozen: false, is_resigned: false, is_exited: false, is_unjoin: false };
    const config = { appId: 'cli_gate', appSecret: 'isolated-fixture-only', tenantKey: 'gate-company', publicBaseUrl: 'http://127.0.0.1:27890', allowHttp: true, now: () => time };
    const fetchImpl = async (url, options) => {
      if (url.endsWith('/oauth/v3/token')) {
        exchangeCount++;
        const form = new URLSearchParams(options.body);
        const challenge = createHash('sha256').update(form.get('code_verifier')).digest('base64url');
        const expected = codes.get(form.get('code'));
        codes.delete(form.get('code'));
        if (!expected || challenge !== expected) return Response.json({ code: 20049 }, { status: 400 });
        return Response.json({ code: 0, access_token: 'fixture-user-token', token_type: 'Bearer', expires_in: 3600 });
      }
      if (url.endsWith('/authen/v1/user_info')) return Response.json({ code: 0, data: { open_id: 'ou_gate', tenant_key: scenario === 'foreign' ? 'other-company' : config.tenantKey, name: '隔离员工' } });
      if (url.endsWith('/tenant_access_token/internal')) return Response.json({ code: 0, tenant_access_token: 'fixture-tenant-token', expire: 7200 });
      assert.match(url, /contact\/v3\/users\/ou_gate\?user_id_type=open_id$/);
      if (scenario === 'outage') return new Response('unavailable', { status: 503 });
      if (scenario === 'permission') return Response.json({ code: 41050 });
      if (scenario === 'hold') await new Promise(resolve => { releaseMember = resolve; });
      return Response.json({ code: 0, data: { user: { open_id: 'ou_gate', status: { ...healthy, is_resigned: scenario === 'resigned' } } } });
    };
    const client = createFeishuAuthClient({ ...config, fetchImpl });
    const repository = createEmployeeAuthRepository(pool);
    const service = createEmployeeAuthService({ repository, client, appId: config.appId, tenantKey: config.tenantKey, now: () => time });
    async function begin() {
      const start = await service.startAuthorization({ returnPath: '/competitors?tab=benchmark' });
      const url = new URL(start.url);
      const code = `gate-${++codeIndex}`;
      codes.set(code, url.searchParams.get('code_challenge'));
      return { state: url.searchParams.get('state'), bindingToken: start.bindingToken, code, expiresAt: start.expiresAt };
    }
    const login = async () => service.finishAuthorization(await begin());

    const args = await begin();
    const wrong = await begin();
    await assert.rejects(service.finishAuthorization({ ...args, bindingToken: wrong.bindingToken }), isCode('EMPLOYEE_AUTHORIZATION_REJECTED'));
    const otherScope = createEmployeeAuthService({ repository, client, appId: 'cli_other', tenantKey: config.tenantKey, now: () => time });
    await assert.rejects(otherScope.finishAuthorization(args), isCode('EMPLOYEE_AUTHORIZATION_REJECTED'));
    const outcomes = await Promise.allSettled([service.finishAuthorization(args), service.finishAuthorization(args)]);
    assert.equal(outcomes.filter(r => r.status === 'fulfilled').length, 1);
    assert.equal(exchangeCount, 1);
    const session = outcomes.find(r => r.status === 'fulfilled').value;
    assert.equal(session.returnPath, '/competitors?tab=benchmark');
    assert.equal((await pool.query('SELECT COUNT(*)::integer AS count FROM employee_auth_transactions WHERE state_digest=$1', [digestCredential(args.state)])).rows[0].count, 0);
    const stored = (await pool.query('SELECT token_digest FROM employee_auth_sessions')).rows[0];
    assert.equal(stored.token_digest, digestCredential(session.token));
    assert.notEqual(stored.token_digest, session.token);
    ok('wrong binding/scope rejected; concurrent callbacks exchange exactly once; only digest persisted');

    const cancelled = await begin();
    await assert.rejects(service.finishAuthorization({ ...cancelled, providerError: 'access_denied' }), isCode('EMPLOYEE_AUTHORIZATION_REJECTED'));
    await assert.rejects(service.finishAuthorization(cancelled), isCode('EMPLOYEE_AUTHORIZATION_REJECTED'));
    const timed = await begin();
    time = timed.expiresAt;
    await assert.rejects(service.finishAuthorization(timed), isCode('EMPLOYEE_AUTHORIZATION_REJECTED'));
    ok('provider cancellation and five-minute transaction expiry');

    const identity = { appId: config.appId, tenantKey: config.tenantKey, openId: 'ou_gate', name: '隔离员工' };
    const rowBefore = (await pool.query('SELECT * FROM employee_auth_users WHERE open_id=$1', ['ou_gate'])).rows[0];
    await assert.rejects(repository.createSession({ identity: { ...identity, name: 'must-roll-back' }, session: { digest: stored.token_digest, issuedAt: time, expiresAt: time + SESSION_MS }, verifiedAt: time, now: time }), isCode('23505'));
    const rowAfter = (await pool.query('SELECT * FROM employee_auth_users WHERE open_id=$1', ['ou_gate'])).rows[0];
    assert.equal(rowAfter.display_name, rowBefore.display_name);
    assert.equal(rowAfter.verified_at.getTime(), rowBefore.verified_at.getTime());
    const invalid = createSessionCredential(time);
    await assert.rejects(repository.createSession({ identity: { ...identity, openId: 'ou_rollback' }, session: { digest: invalid.digest, issuedAt: time, expiresAt: time + SESSION_MS + 1 }, verifiedAt: time, now: time }), isCode('23514'));
    assert.equal((await pool.query("SELECT COUNT(*)::integer AS count FROM employee_auth_users WHERE open_id='ou_rollback'")).rows[0].count, 0);
    ok('session insert failure rolls back account changes; DB rejects lifetime over seven days');

    scenario = 'healthy';
    const a = await login(), b = await login();
    const checked = await service.readSession(a.token);
    assert.equal(checked.expiresAt, a.expiresAt);
    time += MEMBER_FRESH_MS;
    scenario = 'outage';
    const stamp = (await repository.getSession(digestCredential(a.token), config)).verifiedAt;
    await assert.rejects(service.readSession(a.token), isCode('EMPLOYEE_PROVIDER_UNAVAILABLE'));
    assert.equal((await repository.getSession(digestCredential(a.token), config)).verifiedAt, stamp);
    scenario = 'permission';
    await assert.rejects(service.readSession(a.token), isCode('EMPLOYEE_DIRECTORY_UNAVAILABLE'));
    assert.ok(await repository.getSession(digestCredential(a.token), config));
    scenario = 'healthy';
    assert.equal((await service.readSession(a.token)).expiresAt, a.expiresAt);
    await service.logout(a.token);
    await assert.rejects(service.readSession(a.token), isCode('EMPLOYEE_SESSION_INVALID'));
    assert.equal((await service.readSession(b.token)).user.openId, 'ou_gate');
    await service.logout(a.token);
    ok('status outage/range error fail closed without false revocation; logout affects current session only');

    time += MEMBER_FRESH_MS;
    scenario = 'hold';
    const pending = service.readSession(b.token);
    for (let i = 0; i < 100 && !releaseMember; i++) await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(typeof releaseMember, 'function');
    const old = await repository.getSession(digestCredential(b.token), config);
    await repository.revokeUser(old.user.id, time);
    releaseMember();
    await assert.rejects(pending, isCode('EMPLOYEE_SESSION_INVALID'));
    assert.equal(await repository.getSession(digestCredential(b.token), config), null);
    const stale = createSessionCredential(time);
    assert.equal(await repository.createSession({ identity, session: stale, verifiedAt: time - 1, now: time }), false);
    assert.equal(await repository.getSession(stale.digest, config), null);
    ok('revocation wins over late recheck and late login evidence');

    time++;
    scenario = 'healthy';
    const c = await login(), d = await login();
    time += MEMBER_FRESH_MS;
    scenario = 'resigned';
    await assert.rejects(service.readSession(c.token), isCode('EMPLOYEE_INACTIVE'));
    await assert.rejects(service.readSession(d.token), isCode('EMPLOYEE_SESSION_INVALID'));
    time++;
    scenario = 'healthy';
    const expiry = await login();
    time = expiry.expiresAt;
    await assert.rejects(service.readSession(expiry.token), isCode('EMPLOYEE_SESSION_INVALID'));
    scenario = 'foreign';
    const countBefore = (await pool.query('SELECT COUNT(*)::integer AS count FROM employee_auth_sessions')).rows[0].count;
    await assert.rejects(login(), isCode('EMPLOYEE_IDENTITY_REJECTED'));
    assert.equal((await pool.query('SELECT COUNT(*)::integer AS count FROM employee_auth_sessions')).rows[0].count, countBefore);
    ok('inactive member revokes all sessions; exact seven-day expiry; foreign company creates no session');

    scenario = 'healthy';
    time++;
    let businessReads = 0, businessWrites = 0;
    const auditRepository = createCollaborationAuditRepository(pool);
    const auditEvents = [], auditErrors = [];
    const collaboration = createCollaborationNotifier({ auditRepository,
      eventHub: { publish: event => { auditEvents.push(event); return 1; } },
      logger: { info() {}, error: () => auditErrors.push('audit_failed') } });
    const businessProbe = express.Router();
    businessProbe.get('/auth-gate-probe', (req, res) => { businessReads++; res.json({ employeeId: req.employee.id }); });
    businessProbe.post('/auth-gate-probe', async (req, res) => {
      businessWrites++;
      await notifyMutation({ collaboration, request: req, resourceType: 'audit_gate', resourceId: 'employee',
        operation: 'fixture_write', topics: ['schedule'], changedFields: ['value'] });
      res.json({ employeeId: req.employee.id, value: req.body.value });
    });
    const runtimeConfig = loadConfig({ NODE_ENV: 'test', EMPLOYEE_LOGIN_ENABLED: 'true',
      LARK_APP_ID: config.appId, LARK_APP_SECRET: config.appSecret,
      LARK_SCHEDULE_APP_ID: 'cli_must_not_be_used', LARK_SCHEDULE_APP_SECRET: 'other-fixture',
      EMPLOYEE_LOGIN_TENANT_KEY: config.tenantKey, EMPLOYEE_LOGIN_PUBLIC_BASE_URL: config.publicBaseUrl,
      EMPLOYEE_LOGIN_ALLOW_HTTP: 'true' });
    const app = createApp({ config: runtimeConfig,
      ...createEmployeeAuthRuntime({ config: runtimeConfig.employeeAuth, pool, fetchImpl, now: () => time }),
      snapshotRouter: businessProbe });
    const protectedUrl = '/api/snapshots/auth-gate-probe';
    await request(app).get(protectedUrl).expect(401);
    assert.equal(businessReads, 0);
    const browser = request.agent(app);
    const authUrl = '/api/auth/feishu/start?returnPath=' + encodeURIComponent('/competitors?tab=benchmark');
    const startHttp = await browser.get(authUrl).expect(302);
    const authorize = new URL(startHttp.headers.location);
    assert.equal(authorize.searchParams.get('redirect_uri'), config.publicBaseUrl + '/api/auth/feishu/callback');
    const codeHttp = `gate-${++codeIndex}`;
    codes.set(codeHttp, authorize.searchParams.get('code_challenge'));
    const callbackHttp = '/api/auth/feishu/callback?' + new URLSearchParams({ state: authorize.searchParams.get('state'), code: codeHttp });
    // Another browser cannot use the code/state, and cannot consume this browser's transaction.
    await request(app).get(callbackHttp).expect(401);
    const exchangeBefore = exchangeCount;
    const finishHttp = await browser.get(callbackHttp).expect(303);
    assert.equal(finishHttp.headers.location, '/competitors?tab=benchmark');
    assert.equal(exchangeCount, exchangeBefore + 1);
    assert.equal(finishHttp.text, '');
    const sessionHeader = finishHttp.headers['set-cookie'].find(c => c.startsWith('wb_employee_session='));
    assert.match(sessionHeader, /HttpOnly; SameSite=Lax/);
    assert.doesNotMatch(sessionHeader, /Domain=|; Secure/);
    const tokenHttp = sessionHeader.split(';')[0].slice('wb_employee_session='.length);
    const rowHttp = await repository.getSession(digestCredential(tokenHttp), config);
    assert.equal(rowHttp.expiresAt, time + SESSION_MS);
    const meHttp = await browser.get('/api/auth/me').expect(200);
    assert.deepEqual(meHttp.body.data.user, { id: rowHttp.user.id, name: '隔离员工' });
    assert.equal(meHttp.headers['set-cookie'], undefined);
    assert.equal(meHttp.headers['cache-control'], 'no-store');
    assert.ok(!JSON.stringify(meHttp.body).includes(tokenHttp));
    const accessed = await browser.get(protectedUrl).set('X-Employee-Id', 'fake').expect(200);
    assert.equal(accessed.body.employeeId, rowHttp.user.id);
    assert.equal(accessed.headers['cache-control'], 'no-store');
    assert.equal(accessed.headers['set-cookie'], undefined);
    await browser.post(protectedUrl).set('Content-Type', 'application/json').send('{bad').expect(403);
    await browser.post(protectedUrl).set('Origin', 'http://evil.test').set('X-CSRF-Token', meHttp.body.data.csrfToken).send({ value: 1 }).expect(403);
    assert.equal(businessWrites, 0);
    assert.equal(await auditRepository.latestForResource('audit_gate', 'employee'), null);
    const written = await browser.post(protectedUrl).set('Origin', config.publicBaseUrl).set('X-CSRF-Token', meHttp.body.data.csrfToken)
      .set('X-Employee-Id', '999').send({ value: 1, employee: { id: '999', name: '冒名' },
        collaborationAudit: { employeeUserId: '999', employeeName: '冒名' } }).expect(200);
    assert.deepEqual(written.body, { employeeId: rowHttp.user.id, value: 1 });
    assert.equal(businessWrites, 1);
    const employeeAudit = await auditRepository.latestForResource('audit_gate', 'employee');
    assert.deepEqual(auditErrors, []);
    assert.equal(employeeAudit.employee_user_id, rowHttp.user.id);
    assert.equal(employeeAudit.employee_name, '隔离员工');
    assert.doesNotMatch(JSON.stringify(employeeAudit), /冒名|fixture-user-token|fixture-tenant-token|wb_employee_session|ou_gate/);
    assert.ok(!JSON.stringify(employeeAudit).includes(tokenHttp));
    assert.deepEqual(auditEvents, [{ topics: ['schedule'], resourceType: 'audit_gate', resourceId: 'employee', operation: 'fixture_write' }]);
    await pool.query('UPDATE employee_auth_users SET display_name=$1 WHERE id=$2', ['改名后员工', rowHttp.user.id]);
    assert.equal((await auditRepository.latestForResource('audit_gate', 'employee')).employee_name, '隔离员工');
    await collaboration.recordChange({ resourceType: 'audit_gate', resourceId: 'background', operation: 'fixture', topics: ['schedule'] });
    const backgroundAudit = await auditRepository.latestForResource('audit_gate', 'background');
    assert.equal(backgroundAudit.employee_user_id, null);
    assert.equal(backgroundAudit.employee_name, null);
    await migrate(pool);
    assert.deepEqual(await auditRepository.latestForResource('audit_gate', 'employee'), employeeAudit);
    ok('audit SQL retains verified employee snapshot, ignores spoofing, preserves legacy/unattributed rows and excludes credentials/SSE identity');
    ok('actual persisted login gates business probe; forged identity ignored; CSRF before body parsing');
    await browser.get(callbackHttp).expect(401);
    assert.equal(exchangeCount, exchangeBefore + 1);
    await browser.get('/api/auth/me').expect(200); // A replay must not clear the existing valid session.
    time += 86400000;
    const nextDay = await browser.get('/api/auth/me').expect(200);
    assert.equal(nextDay.body.data.expiresAt, rowHttp.expiresAt);
    assert.equal(nextDay.headers['set-cookie'], undefined);
    assert.equal((await repository.getSession(digestCredential(tokenHttp), config)).expiresAt, rowHttp.expiresAt);
    await browser.post('/api/auth/logout').set('Origin', 'http://evil.test').set('X-CSRF-Token', meHttp.body.data.csrfToken).expect(403);
    assert.equal((await repository.getSession(digestCredential(tokenHttp), config)).revokedAt, null);
    await browser.post('/api/auth/logout').set('Origin', config.publicBaseUrl).set('X-CSRF-Token', 'x'.repeat(43)).expect(403);
    // Logout is a local revocation, not dependent on a successful Feishu status recheck.
    time += MEMBER_FRESH_MS;
    scenario = 'outage';
    await browser.get('/api/auth/me').expect(503);
    const readCount = businessReads;
    await browser.get(protectedUrl).expect(503);
    assert.equal(businessReads, readCount);
    const logoutHttp = await browser.post('/api/auth/logout').set('Origin', config.publicBaseUrl).set('X-CSRF-Token', meHttp.body.data.csrfToken).expect(204);
    assert.match(logoutHttp.headers['set-cookie'][0], /wb_employee_session=;.*1970/);
    assert.equal((await repository.getSession(digestCredential(tokenHttp), config)).revokedAt, time);
    await browser.get('/api/auth/me').expect(401);
    await request(app).get('/api/auth/me').set('Cookie', `wb_employee_session=${tokenHttp}`).expect(401);
    await request(app).get(protectedUrl).set('Cookie', `wb_employee_session=${tokenHttp}`).expect(401);
    assert.equal(businessReads, readCount);
    ok('actual HTTP/client/service/PostgreSQL: binding, PKCE, cookies, replay, CSRF and outage-safe revocation');

    scenario = 'healthy';
    for (const destination of ['//evil.test', '/a/..//evil.test', '/%5Cevil.test']) {
      await browser.get('/api/auth/feishu/start').query({ returnPath: destination }).expect(400);
    }
    const cancelledHttp = await browser.get(authUrl).expect(302);
    const cancelledState = new URL(cancelledHttp.headers.location).searchParams.get('state');
    const cancellation = '/api/auth/feishu/callback?' + new URLSearchParams({ state: cancelledState, error: 'access_denied' });
    await browser.get(cancellation).expect(401);
    assert.equal((await pool.query('SELECT COUNT(*)::integer AS count FROM employee_auth_transactions WHERE state_digest=$1', [digestCredential(cancelledState)])).rows[0].count, 0);
    ok('HTTP rejects external/normalized redirects and consumes valid provider cancellation once');
    time++;
    const memberLogin = await login();
    const memberCookie = 'wb_employee_session=' + memberLogin.token;
    await request(app).get(protectedUrl).set('Cookie', memberCookie).expect(200);
    const beforeInactive = businessReads;
    time += MEMBER_FRESH_MS;
    scenario = 'resigned';
    await request(app).get(protectedUrl).set('Cookie', memberCookie).expect(403);
    await request(app).get(protectedUrl).set('Cookie', memberCookie).expect(401);
    assert.equal(businessReads, beforeInactive);
    scenario = 'healthy';
    time++;
    const lastLogin = await login();
    time = lastLogin.expiresAt;
    await request(app).get(protectedUrl).set('Cookie', 'wb_employee_session=' + lastLogin.token).expect(401);
    assert.equal(businessReads, beforeInactive);
    ok('business gate denies after persisted logout, member invalidation and exact seven-day expiry');
    process.stdout.write(JSON.stringify({ status: 'passed', groups: checks.length, database: 'local-isolated', externalFeishu: 'fixed HTTP fixtures; no real employee login' }) + '\n');
  } finally { await pool.end(); }
}

main().catch(error => {
  process.stderr.write(`Employee auth gate failed: ${error.code || error.name}\n`);
  // Fixtures contain no real credentials; assertion details only, never connection configuration.
  if (error.code === 'ERR_ASSERTION') process.stderr.write(error.message + '\n');
  process.exitCode = 1;
});
