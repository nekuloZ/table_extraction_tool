const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createHmac } = require('node:crypto');
const { createApp } = require('../src/app');
const { createEmployeeAuthRouter } = require('../src/routes/employee-auth');
const { AuthError } = require('../src/domain/employee-auth');

const origin = 'https://workbench.example';
const token = 's'.repeat(43), binding = 'b'.repeat(43), state = 'a'.repeat(43);
const expiresAt = Date.now() + 604800000;
const sessionCookie = `wb_employee_session=${token}`;
function setup(options = {}) {
  const calls = [];
  const service = {
    async startAuthorization(args) { calls.push(['start', args]); return { url: `https://accounts.feishu.cn/open-apis/authen/v1/authorize?state=${state}`, bindingToken: binding, expiresAt: Date.now() + 300000 }; },
    async finishAuthorization(args) { calls.push(['finish', args]); return { token, expiresAt, returnPath: '/competitors?tab=benchmark' }; },
    async readSession(value) { calls.push(['read', value]); return { user: { id: '8', name: '员工', openId: 'not-for-public', tenantKey: 'private' }, expiresAt, validUntil: Date.now() + 300000 }; },
    async logout(value) { calls.push(['logout', value]); },
  };
  const router = createEmployeeAuthRouter({ service, publicBaseUrl: origin, ...options });
  return { service, calls, app: createApp({ employeeAuthRouter: router }) };
}
test('HTTP auth requires explicit origin and plaintext opt-in', () => {
  for (const publicBaseUrl of [undefined, 'http://workbench.example', 'https://u:p@workbench.example', 'https://workbench.example/path', 'https://workbench.example/?x=1']) {
    assert.throws(() => setup({ publicBaseUrl }), { code: 'EMPLOYEE_AUTH_NOT_CONFIGURED' });
  }
  assert.doesNotThrow(() => setup({ publicBaseUrl: 'http://127.0.0.1:27890', allowHttp: true }));
});
test('authorization start sets host-only scoped HttpOnly cookie and fixed redirect', async () => {
  const events = [];
  const f = setup({ logAuthEvent: event => events.push(event) });
  const r = await request(f.app).get('/api/auth/feishu/start?returnPath=%2Fcompetitors').set('Host', 'evil.test').set('X-Forwarded-Proto', 'http').expect(302);
  assert.equal(f.calls[0][1].returnPath, '/competitors');
  assert.match(r.headers.location, /^https:\/\/accounts\.feishu\.cn\//);
  assert.match(r.headers['set-cookie'][0], /^wb_employee_oauth=/);
  assert.match(r.headers['set-cookie'][0], /Path=\/api\/auth\/feishu;.*HttpOnly; Secure; SameSite=Lax/);
  assert.doesNotMatch(r.headers['set-cookie'][0], /Domain=/i);
  assert.equal(r.text, '');
  assert.equal(r.headers['cache-control'], 'no-store');
  assert.equal(r.headers['referrer-policy'], 'no-referrer');
  assert.deepEqual(events, [{ stage: 'authorization_started' }]);
});
test('callback passes browser binding, clears it and sends session only in cookie', async () => {
  const events = [];
  const f = setup({ logAuthEvent: event => events.push(event) });
  const r = await request(f.app).get(`/api/auth/feishu/callback?state=${state}&code=fixture-code`).set('Cookie', `wb_employee_oauth=${binding}`).expect(303);
  assert.deepEqual(f.calls[0][1], { state, code: 'fixture-code', providerError: undefined, bindingToken: binding });
  assert.equal(r.headers.location, '/competitors?tab=benchmark');
  assert.equal(r.text, '');
  const cookies = r.headers['set-cookie'];
  assert.ok(cookies.some(c => c.startsWith('wb_employee_oauth=;') && c.includes('1970')));
  const session = cookies.find(c => c.startsWith('wb_employee_session='));
  assert.match(session, /Path=\/;.*HttpOnly; Secure; SameSite=Lax/);
  assert.ok(session.includes(`Expires=${new Date(expiresAt).toUTCString()}`));
  assert.doesNotMatch(session, /Domain=/i);
  assert.deepEqual(events, [{ stage: 'callback_received' }, { stage: 'session_created' }]);
});
test('duplicate parameters, duplicate cookies and malformed credentials rejected before service', async () => {
  for (const suffix of [`state=${state}&state=${state}&code=c`, `state=${state}&code=c&code=d`, `state=${state}&code=c&error=denied`, `state=${state}&code[]=c`, `state=${state}`]) {
    const f = setup();
    await request(f.app).get('/api/auth/feishu/callback?' + suffix).set('Cookie', `wb_employee_oauth=${binding}`).expect(400);
    assert.equal(f.calls.length, 0);
  }
  const f = setup();
  await request(f.app).get('/api/auth/feishu/start?returnPath=/&returnPath=/other').expect(400);
  await request(f.app).get(`/api/auth/feishu/callback?state=${state}&code=c`).set('Cookie', `wb_employee_oauth=${binding}; wb_employee_oauth=${binding}`).expect(401);
  for (const cookie of ['', 'wb_employee_session=%zz', sessionCookie + '; ' + sessionCookie]) {
    const r = await request(f.app).get('/api/auth/me').set('Cookie', cookie).expect(401);
    assert.equal(r.headers['set-cookie'], undefined);
  }
  assert.equal(f.calls.length, 0);
});
test('me exposes minimal identity and session-bound CSRF, never renews cookie', async () => {
  const f = setup();
  const r = await request(f.app).get('/api/auth/me').set('Cookie', sessionCookie).expect(200);
  assert.deepEqual(Object.keys(r.body.data).sort(), ['csrfToken', 'expiresAt', 'user']);
  assert.deepEqual(r.body.data.user, { id: '8', name: '员工' });
  assert.equal(r.body.data.expiresAt, expiresAt);
  assert.equal(r.body.data.csrfToken, createHmac('sha256', token).update('workbench-employee-write-v1').digest('base64url'));
  assert.equal(r.headers['set-cookie'], undefined);
  assert.equal(r.headers['access-control-allow-origin'], undefined);
  assert.doesNotMatch(JSON.stringify(r.body), new RegExp(token + '|private|not-for-public'));
  assert.equal(r.headers['cache-control'], 'no-store');
});
test('logout requires POST plus exact configured Origin and session-bound CSRF', async () => {
  const f = setup();
  const me = await request(f.app).get('/api/auth/me').set('Cookie', sessionCookie);
  const csrf = me.body.data.csrfToken;
  for (const badOrigin of ['', 'null', 'https://evil.test', origin + '/', origin + '.evil.test']) {
    await request(f.app).post('/api/auth/logout').set('Cookie', sessionCookie).set('Origin', badOrigin).set('X-CSRF-Token', csrf).expect(403);
  }
  for (const badToken of ['', 'bad', 'x'.repeat(43)]) {
    await request(f.app).post('/api/auth/logout').set('Cookie', sessionCookie).set('Origin', origin).set('X-CSRF-Token', badToken).expect(403);
  }
  await request(f.app).get('/api/auth/logout').expect(405);
  assert.equal(f.calls.filter(c => c[0] === 'logout').length, 0);
  const r = await request(f.app).post('/api/auth/logout').set('Cookie', sessionCookie).set('Origin', origin).set('X-CSRF-Token', csrf).expect(204);
  assert.equal(f.calls.filter(c => c[0] === 'logout').length, 1);
  assert.match(r.headers['set-cookie'][0], /wb_employee_session=;.*1970/);
});
test('HTTP opt-in cannot be toggled by spoofing forwarding headers', async () => {
  const f = setup({ publicBaseUrl: 'http://127.0.0.1:27890', allowHttp: true });
  const r = await request(f.app).get('/api/auth/feishu/start').set('X-Forwarded-Proto', 'https').expect(302);
  assert.doesNotMatch(r.headers['set-cookie'][0], /; Secure/);
  assert.match(r.headers['set-cookie'][0], /HttpOnly; SameSite=Lax/);
});
test('provider cancellation reaches service; errors are sanitized without clearing existing login', async t => {
  const logger = t.mock.method(console, 'error', () => {});
  const f = setup();
  f.service.finishAuthorization = async args => {
    assert.equal(args.providerError, 'access_denied');
    throw new Error('secret-code cookie database-connection');
  };
  const r = await request(f.app).get(`/api/auth/feishu/callback?state=${state}&error=access_denied&error_description=private`).set('Cookie', `wb_employee_oauth=${binding}; ${sessionCookie}`).expect(503);
  assert.equal(r.body.code, 'EMPLOYEE_AUTH_UNAVAILABLE');
  assert.doesNotMatch(r.text, /secret|private|cookie|database/);
  assert.equal(r.headers['set-cookie'], undefined);
  f.service.logout = async () => { throw new AuthError('EMPLOYEE_AUTH_STORAGE_UNAVAILABLE', 503); };
  const me = await request(f.app).get('/api/auth/me').set('Cookie', sessionCookie);
  const failed = await request(f.app).post('/api/auth/logout').set('Cookie', sessionCookie).set('Origin', origin).set('X-CSRF-Token', me.body.data.csrfToken).expect(503);
  assert.equal(failed.headers['set-cookie'], undefined);
  assert.equal(logger.mock.callCount(), 0, 'auth errors must not reach generic error logger');
});
test('CSRF from another session is rejected; auth endpoints do not parse or log request bodies', async t => {
  const logger = t.mock.method(console, 'error', () => {});
  const f = setup();
  const me = await request(f.app).get('/api/auth/me').set('Cookie', sessionCookie);
  await request(f.app).post('/api/auth/logout').set('Origin', origin).set('Cookie', 'wb_employee_session=' + 'z'.repeat(43)).set('X-CSRF-Token', me.body.data.csrfToken).expect(403);
  await request(f.app).post('/api/auth/logout').set('Origin', origin).set('Cookie', sessionCookie).set('X-CSRF-Token', me.body.data.csrfToken).set('Content-Type', 'application/json').send('{"private":').expect(204);
  assert.equal(logger.mock.callCount(), 0);
  assert.equal(f.calls.filter(c => c[0] === 'logout').length, 1);
});
test('HEAD never writes OAuth transactions; unsupported auth paths do not fall into SPA', async () => {
  const f = setup();
  for (const path of ['/feishu/start', '/feishu/callback']) await request(f.app).head('/api/auth' + path).expect(405);
  await request(f.app).post('/api/auth/feishu/start').expect(405);
  await request(f.app).get('/api/auth/unknown').expect(404);
  assert.equal(f.calls.length, 0);
});
test('HTML callback failures redirect to a fixed-code login page without credentials', async () => {
  const events = [];
  const f = setup({ logAuthEvent: event => events.push(event) });
  f.service.finishAuthorization = async () => { throw new AuthError('EMPLOYEE_AUTHORIZATION_REJECTED', 401); };
  const r = await request(f.app).get(`/api/auth/feishu/callback?state=${state}&code=private-code`).set('Cookie', `wb_employee_oauth=${binding}`).set('Accept', 'text/html').expect(303);
  assert.equal(r.headers.location, '/login?error=EMPLOYEE_AUTHORIZATION_REJECTED');
  assert.equal(r.text, ''); assert.equal(r.headers['set-cookie'], undefined);
  assert.equal(r.headers['referrer-policy'], 'no-referrer');
  assert.deepEqual(events, [{ stage: 'callback_received' }, { stage: 'callback_rejected', code: 'EMPLOYEE_AUTHORIZATION_REJECTED' }]);
  assert.doesNotMatch(JSON.stringify(events), new RegExp(`${state}|${binding}|private-code`));
  await request(f.app).get(`/api/auth/feishu/callback?state=${state}&code=private-code`).set('Cookie', `wb_employee_oauth=${binding}`).set('Accept', 'application/json').expect(401);
  assert.deepEqual(events, [
    { stage: 'callback_received' }, { stage: 'callback_rejected', code: 'EMPLOYEE_AUTHORIZATION_REJECTED' },
    { stage: 'callback_received' }, { stage: 'callback_rejected', code: 'EMPLOYEE_AUTHORIZATION_REJECTED' },
  ]);
});
test('authorization endpoints are rate limited with sanitized non-cacheable response', async () => {
  const f = setup();
  for (let i = 0; i < 30; i++) await request(f.app).get('/api/auth/feishu/start').expect(302);
  const r = await request(f.app).get('/api/auth/feishu/start').expect(429);
  assert.equal(r.body.code, 'EMPLOYEE_AUTH_RATE_LIMITED');
  assert.equal(r.headers['cache-control'], 'no-store');
  assert.equal(f.calls.length, 30);
});
