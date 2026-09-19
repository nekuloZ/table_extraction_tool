const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { createApp } = require('../src/app');
const { createEmployeeAuthRouter } = require('../src/routes/employee-auth');
const { createEmployeeAccess } = require('../src/middleware/employee-access');
const { csrfToken } = require('../src/auth/employee-http');
const { AuthError } = require('../src/domain/employee-auth');
const { createCollaborationEventHub } = require('../src/realtime/collaboration-events');
const { createCollaborationEventsRouter } = require('../src/routes/collaboration-events');

const origin = 'https://workbench.example', token = 's'.repeat(43);
const cookie = 'wb_employee_session=' + token;
function setup(overrides = {}) {
  const calls = [], timers = new Set();
  const clock = { value: 1800000000000 };
  const session = { user: { id: '8', name: '员工', openId: 'private' }, expiresAt: clock.value + 604800000, validUntil: clock.value + 300000 };
  const service = {
    async readSession(value) { calls.push(['read', value]); return session; },
    async startAuthorization() {}, async finishAuthorization() {}, async logout() {},
  };
  const router = express.Router();
  router.all('/probe', (req, res) => { calls.push(['business']); res.json({ employee: req.employee, body: req.body }); });
  const eventHub = createCollaborationEventHub();
  const events = createCollaborationEventsRouter({ eventHub });
  const guard = createEmployeeAccess({ service, publicBaseUrl: origin, now: () => clock.value,
    setTimer(fn, delay) { const timer = { fn, delay }; timers.add(timer); return timer; },
    clearTimer(timer) { timers.delete(timer); }, ...overrides });
  const app = createApp({ employeeAuthRouter: createEmployeeAuthRouter({ service, publicBaseUrl: origin }),
    employeeAccess: guard, snapshotRouter: router, collaborationEventsRouter: events,
    healthCheck: async () => ({ privateDependency: 'do-not-publish' }) });
  return { app, calls, timers, clock, session, service, eventHub };
}
test('guard configuration is explicit and cannot mount without authentication routes', () => {
  for (const publicBaseUrl of [undefined, 'http://workbench.example', 'https://u:p@workbench.example', 'https://workbench.example/path']) {
    assert.throws(() => setup({ publicBaseUrl }), { code: 'EMPLOYEE_AUTH_NOT_CONFIGURED' });
  }
  assert.throws(() => createApp({ employeeAccess: () => {} }), /employeeAuthRouter/);
});
test('anonymous business API, media, old pages and machine-looking endpoints are not exempt', async () => {
  const f = setup();
  for (const url of ['/api/snapshots/probe', '/api/events', '/api/live-data-sheets', '/api/qianchuan-data-sheets', '/api/browser-sessions/connections', '/api/competitors/collection/runs/claim', '/api/auth-extra', '/uploads/photo.png', '/avatars/photo.png', '/api/schedule-shares/1', '/code.html', '/index.html', '/server.js', '/unknown']) {
    const r = await request(f.app).get(url).set('Authorization', 'Bearer fake-device').set('X-Employee-Id', '8').expect(401);
    assert.equal(r.body.code, 'EMPLOYEE_SESSION_INVALID');
    assert.equal(r.headers['cache-control'], 'no-store');
  }
  await request(f.app).head('/api/snapshots/probe').expect(401);
  await request(f.app).options('/api/snapshots/probe').expect(401);
  assert.equal(f.calls.length, 0);
});
test('only login, built UI resources and minimal health are public; old public assets do not leak', async () => {
  const f = setup();
  await request(f.app).get('/login?returnPath=/competitors').expect(200).expect('Content-Type', /html/);
  await request(f.app).get('/theme-init.js').expect(200).expect('Content-Type', /javascript/);
  const assets = fs.readdirSync(path.resolve(__dirname, '../frontend/dashboard/dist/assets'));
  for (const name of [assets.find(x => x.endsWith('.js')), assets.find(x => x.endsWith('.css'))]) {
    assert.ok(name);
    await request(f.app).get('/assets/' + name).expect(200);
  }
  for (const url of ['/assets/private.json', '/assets/code.js.map', '/assets/.env', '/assets/%2e%2e%2findex.html', '/assets/missing.js']) {
    await request(f.app).get(url).expect(404);
  }
  await request(f.app).get('/theme-init.js/extra').expect(401);
  await request(f.app).post('/login').expect(401);
  await request(f.app).post('/health').expect(401);
  assert.deepEqual((await request(f.app).get('/health').expect(200)).body, { status: 'ok' });
  assert.equal(f.calls.length, 0);
});
test('only anonymous HTML navigation redirects; API HTML and service outages stay explicit', async () => {
  const f = setup();
  const r = await request(f.app).get('/competitors?tab=benchmark').set('Accept', 'text/html').expect(303);
  assert.equal(r.headers.location, '/login?returnPath=%2Fcompetitors%3Ftab%3Dbenchmark');
  assert.equal(r.text, '');
  await request(f.app).get('/api/snapshots/probe').set('Accept', 'text/html').expect(401);
  f.service.readSession = async () => { throw new AuthError('EMPLOYEE_PROVIDER_UNAVAILABLE', 503); };
  await request(f.app).get('/competitors').set('Cookie', cookie).set('Accept', 'text/html').expect(503);
  const unsafe = await request(f.app).get('//evil.test').set('Accept', 'text/html').expect(303);
  assert.equal(unsafe.headers.location, '/login?returnPath=%2F');
});
test('identity comes only from session service, with no token/tenant exposure and no renewal', async () => {
  const f = setup();
  const r = await request(f.app).get('/api/snapshots/probe').set('Cookie', cookie).set('X-Employee-Id', '999').expect(200);
  assert.deepEqual(r.body.employee, { id: '8', name: '员工', validUntil: f.session.validUntil });
  assert.doesNotMatch(r.text, /private|ssssssss/);
  assert.equal(r.headers['set-cookie'], undefined);
  assert.equal(r.headers['cache-control'], 'no-store');
  assert.equal(f.timers.size, 0, 'ordinary responses clean their timer');
  const html = await request(f.app).get('/code.html').set('Cookie', cookie).expect(200);
  assert.match(html.headers['cache-control'], /no-store/);
});
test('all writes require same Origin and session-bound CSRF before JSON parsing or business work', async () => {
  const f = setup();
  for (const method of ['post', 'put', 'patch', 'delete']) {
    await request(f.app)[method]('/api/snapshots/probe').set('Cookie', cookie).set('Content-Type', 'application/json').send('{bad').expect(403);
    for (const suppliedOrigin of ['null', 'https://evil.test', origin + '/']) {
      await request(f.app)[method]('/api/snapshots/probe').set('Cookie', cookie).set('Origin', suppliedOrigin).set('X-CSRF-Token', csrfToken(token)).expect(403);
    }
    await request(f.app)[method]('/api/snapshots/probe').set('Cookie', cookie).set('Origin', origin).set('X-CSRF-Token', csrfToken('z'.repeat(43))).expect(403);
  }
  assert.equal(f.calls.length, 0, 'invalid writes do not even request membership recheck');
  const r = await request(f.app).post('/api/snapshots/probe').set('Cookie', cookie).set('Origin', origin).set('X-CSRF-Token', csrfToken(token)).send({ id: 999 }).expect(200);
  assert.deepEqual(r.body.body, { id: 999 });
  assert.equal(r.body.employee.id, '8');
  assert.equal(f.timers.size, 0);
});
test('admitted ordinary writes do not schedule an expiry timer which could hide a committed result', async () => {
  const f = setup({ setTimer() { assert.fail('only the SSE endpoint may schedule an expiry timer'); } });
  f.session.validUntil = f.clock.value + 1;
  await request(f.app).post('/api/snapshots/probe').set('Cookie', cookie).set('Origin', origin).set('X-CSRF-Token', csrfToken(token)).send({ value: 1 }).expect(200);
});
test('duplicate/malformed credentials, stale proof, missing identity, outages deny before handlers without logging secrets', async t => {
  const f = setup();
  const logger = t.mock.method(console, 'error', () => {});
  for (const value of [cookie + '; ' + cookie, 'wb_employee_session=%zz']) await request(f.app).get('/api/snapshots/probe').set('Cookie', value).expect(401);
  assert.equal(f.calls.length, 0);
  f.session.validUntil = f.clock.value;
  await request(f.app).get('/api/snapshots/probe').set('Cookie', cookie).expect(401);
  f.session.validUntil = f.clock.value + 300001;
  await request(f.app).get('/api/snapshots/probe').set('Cookie', cookie).expect(401);
  f.session.validUntil = f.clock.value + 300000;
  f.session.expiresAt = f.clock.value;
  await request(f.app).get('/api/snapshots/probe').set('Cookie', cookie).expect(401);
  f.session.expiresAt = f.clock.value + 300000;
  delete f.session.user.id;
  await request(f.app).get('/api/snapshots/probe').set('Cookie', cookie).expect(401);
  f.service.readSession = async () => { throw new Error('private credentials'); };
  const r = await request(f.app).get('/api/snapshots/probe').set('Cookie', cookie).expect(503);
  assert.equal(r.body.code, 'EMPLOYEE_AUTH_UNAVAILABLE');
  assert.doesNotMatch(r.text, /private|credentials/);
  assert.equal(f.calls.filter(c => c[0] !== 'read').length, 0);
  assert.equal(logger.mock.callCount(), 0);
});
test('real HTTP stream closes at the minimum identity window and cleans its timer', async t => {
  const f = setup();
  f.session.expiresAt = f.clock.value + 10000;
  f.session.validUntil = f.session.expiresAt;
  const server = f.app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise(resolve => server.once('listening', resolve));
  await new Promise((resolve, reject) => {
    const req = http.get({ hostname: '127.0.0.1', port: server.address().port, path: '/api/events', headers: { Cookie: cookie } }, res => {
      assert.equal(res.statusCode, 200);
      assert.match(res.headers['content-type'], /text\/event-stream/);
      assert.match(res.headers['cache-control'], /no-store/);
      res.once('data', () => {
        const timer = [...f.timers][0];
        assert.equal(timer.delay, 10000);
        f.clock.value += 10000;
        timer.fn();
      });
      res.on('end', resolve); res.on('error', reject);
    });
    req.setTimeout(2000, () => req.destroy(new Error('stream did not close')));
    req.on('error', reject);
  });
  assert.equal(f.timers.size, 0);
  assert.equal(f.eventHub.getClientCount(), 0, 'actual hub removes ended stream and heartbeat');
  await request(f.app).get('/api/events').set('Cookie', cookie).expect(401);
  assert.equal(f.eventHub.getClientCount(), 0);
});
test('disconnect cleans the actual event hub and auth timer without waiting for expiry', async t => {
  const f = setup();
  const server = f.app.listen(0, '127.0.0.1');
  t.after(() => { f.eventHub.close(); server.close(); });
  await new Promise(resolve => server.once('listening', resolve));
  await new Promise((resolve, reject) => {
    const req = http.get({ hostname: '127.0.0.1', port: server.address().port, path: '/api/events/', headers: { Cookie: cookie } }, res => {
      res.once('data', () => { res.destroy(); resolve(); });
    });
    req.setTimeout(2000, () => req.destroy(new Error('stream did not start')));
    req.on('error', reject);
  });
  for (let i = 0; i < 40 && f.eventHub.getClientCount(); i++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(f.timers.size, 0);
  assert.equal(f.eventHub.getClientCount(), 0);
});
