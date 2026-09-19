const test = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const request = require('supertest');
const express = require('express');
const { createApp } = require('../src/app');
const { createEmployeeAccess } = require('../src/middleware/employee-access');
const { createEmployeeAuthRouter } = require('../src/routes/employee-auth');
const { csrfToken } = require('../src/auth/employee-http');
const load = () => import(pathToFileURL(path.join(__dirname, '../frontend/dashboard/src/auth/employeeFetch.js')).href);
const origin = 'https://workbench.example';
const now = 1800000000000;
const session = () => ({ data: { user: { id: '8', name: '员工' }, csrfToken: 'c'.repeat(43), expiresAt: now + 100000 } });
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('HTML auth marker follows the actual guard; normal preview stays unchanged', async () => {
  const service = { readSession: async () => ({ user: { id: '8', name: '员工' }, expiresAt: now + 10000, validUntil: now + 10000 }),
    logout: async () => {}, startAuthorization: async () => {}, finishAuthorization: async () => {} };
  const app = createApp({ employeeAuthRouter: createEmployeeAuthRouter({ service, publicBaseUrl: origin }),
    employeeAccess: createEmployeeAccess({ service, publicBaseUrl: origin, now: () => now }) });
  for (const url of ['/login', '/live-data', '/index.html', '/streamers/8']) {
    const r = await request(app).get(url).set('Cookie', 'wb_employee_session=' + 's'.repeat(43)).expect(200);
    assert.match(r.text, /<meta name="workbench-employee-auth" content="enabled">/);
    assert.equal(r.headers['cache-control'], 'no-store');
  }
  assert.doesNotMatch((await request(createApp()).get('/live-data').expect(200)).text, /workbench-employee-auth/);
});

test('each write gets current CSRF, preserves headers/FormData and never persists credentials', async () => {
  const { createEmployeeFetch } = await load();
  const calls = [];
  const f = createEmployeeFetch({ enabled: () => true, origin: () => origin, now: () => now,
    fetchImpl: async (url, options) => { calls.push({ url, options }); return url.endsWith('/me') ? json(session()) : json({ data: true }); } });
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const body = new FormData(); body.append('image', new Blob(['sample']), 'sample.png');
    const headers = new Headers({ 'X-Audit-Id': 'a', 'X-CSRF-Token': 'stale' });
    await f('/api/schedules/edit', { method, body, headers });
    const sent = calls.at(-1).options;
    assert.equal(sent.body, body);
    assert.equal(sent.headers.get('X-CSRF-Token'), 'c'.repeat(43));
    assert.equal(sent.headers.get('X-Audit-Id'), 'a');
    assert.equal(sent.headers.has('Content-Type'), false);
    assert.equal(headers.get('X-CSRF-Token'), 'stale');
    assert.equal(sent.credentials, 'same-origin');
    assert.equal(sent.redirect, 'error');
  }
  assert.equal(calls.length, 8);
});

test('read/download/auth logout and disabled preview do not fetch CSRF first', async () => {
  const { createEmployeeFetch } = await load();
  const calls = [];
  const f = createEmployeeFetch({ enabled: () => true, origin: () => origin,
    fetchImpl: async (url, options) => { calls.push({ url, options }); return json({}); } });
  await f('/api/schedules');
  await f('/api/export', { method: 'GET' });
  await f('/api/auth/logout', { method: 'POST', headers: { 'X-CSRF-Token': 'known' } });
  assert.equal(calls.length, 3);
  assert.equal(calls[2].options.headers.get('X-CSRF-Token'), 'known');
  const plain = { method: 'POST' };
  const disabled = createEmployeeFetch({ enabled: () => false, fetchImpl: async (url, options) => { assert.equal(options, plain); return json({}); } });
  await disabled('/api/schedules', plain);
});

test('failed session checks, invalid data, cancellation and foreign origin send zero writes', async () => {
  const { createEmployeeFetch } = await load();
  for (const response of [json({}, 401), json({}, 403), json({}, 503), json({}), json({ data: { ...session().data, expiresAt: now - 1 } })]) {
    let calls = 0;
    const f = createEmployeeFetch({ enabled: () => true, origin: () => origin, now: () => now,
      fetchImpl: async () => { calls++; return response; } });
    await assert.rejects(f('/api/schedules', { method: 'POST' }));
    assert.equal(calls, 1);
  }
  let calls = 0;
  const f = createEmployeeFetch({ enabled: () => true, origin: () => origin,
    fetchImpl: async () => { calls++; return json(session()); } });
  await assert.rejects(f('https://other.example/api/schedules', { method: 'POST' }));
  const c = new AbortController(); c.abort();
  await assert.rejects(f('/api/schedules', { method: 'POST', signal: c.signal }));
  assert.equal(calls, 0);
});

test('business response failure and uncertain network writes are never automatically replayed', async () => {
  const { createEmployeeFetch } = await load();
  for (const status of [401, 403, 409, 503, 'network']) {
    let writes = 0;
    const f = createEmployeeFetch({ enabled: () => true, origin: () => origin, now: () => now,
      fetchImpl: async url => { if (url.endsWith('/me')) return json(session()); writes++; if (status === 'network') throw Error('network'); return json({}, status); } });
    if (status === 'network') await assert.rejects(f('/api/schedules', { method: 'POST' }));
    else assert.equal((await f('/api/schedules', { method: 'POST' })).status, status);
    assert.equal(writes, 1);
  }
});

test('actual employee fetch and Express guard accept CSRF; logout stops later business writes', async () => {
  const { createEmployeeFetch } = await load();
  const token = 's'.repeat(43); let loggedOut = false, writes = 0;
  const service = {
    readSession: async () => { if (loggedOut) throw Object.assign(Error('expired'), { code: 'EMPLOYEE_SESSION_INVALID', status: 401 });
      return { user: { id: '8', name: '员工' }, expiresAt: now + 10000, validUntil: now + 10000 }; },
    logout: async () => { loggedOut = true; }, startAuthorization: async () => {}, finishAuthorization: async () => {},
  };
  const router = express.Router(); router.post('/edit', (req, res) => { writes++; res.json({ data: req.body }); });
  const app = createApp({ scheduleRouter: router,
    employeeAuthRouter: createEmployeeAuthRouter({ service, publicBaseUrl: origin }),
    employeeAccess: createEmployeeAccess({ service, publicBaseUrl: origin, now: () => now }) });
  const fetchImpl = async (url, options = {}) => {
    let call = request(app)[(options.method || 'GET').toLowerCase()](new URL(url, origin).pathname)
      .set('Cookie', 'wb_employee_session=' + token).set('Origin', origin);
    new Headers(options.headers).forEach((v, k) => { call = call.set(k, v); });
    if (options.body) call = call.send(options.body);
    const result = await call;
    return new Response(result.status === 204 ? null : result.text, { status: result.status, headers: result.headers });
  };
  const f = createEmployeeFetch({ enabled: () => true, origin: () => origin, now: () => now, fetchImpl });
  assert.equal((await f('/api/schedules/edit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"x":1}' })).status, 200);
  assert.equal((await f('/api/auth/logout', { method: 'POST', headers: { 'X-CSRF-Token': csrfToken(token) } })).status, 204);
  await assert.rejects(f('/api/schedules/edit', { method: 'POST' }));
  assert.equal(writes, 1);
});
