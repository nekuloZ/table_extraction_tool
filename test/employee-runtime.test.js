const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const request = require('supertest');
const express = require('express');
const { loadConfig } = require('../src/config');
const { createApp } = require('../src/app');
const { createEmployeeAuthRuntime } = require('../src/auth/employee-runtime');
const { createBrowserSessionContainersRouter } = require('../src/routes/browser-session-containers');
const { createBrowserSessionContainerService } = require('../src/services/browser-session-container-service');
const { hashBrowserSessionCredential } = require('../src/domain/browser-session-device');

const env = { NODE_ENV: 'test', EMPLOYEE_LOGIN_ENABLED: 'true', LARK_APP_ID: 'cli_test',
  LARK_APP_SECRET: 'fixture-only', EMPLOYEE_LOGIN_TENANT_KEY: 'company',
  EMPLOYEE_LOGIN_PUBLIC_BASE_URL: 'https://workbench.example' };
const pool = { query: async () => { throw Error('private database error'); }, connect: async () => { throw Error('private database error'); } };

test('disabled runtime touches no database or provider and preserves ungated behavior', async () => {
  const config = loadConfig({ NODE_ENV: 'test' });
  const auth = createEmployeeAuthRuntime({ config: config.employeeAuth });
  assert.deepEqual(auth, {});
  const router = express.Router().get('/probe', (req, res) => res.json({ ok: true }));
  await request(createApp({ config, ...auth, scheduleRouter: router })).get('/api/schedules/probe').expect(200);
});

test('enabled runtime rejects unsafe origins, malformed credentials and absent dependencies before IO', () => {
  const config = loadConfig(env).employeeAuth;
  for (const changes of [ { publicBaseUrl: 'http://workbench.example' },
    { publicBaseUrl: 'https://user:password@workbench.example' },
    { publicBaseUrl: 'https://workbench.example/path' }, { publicBaseUrl: 'https://workbench.example?token=secret' },
    { publicBaseUrl: 'file:///tmp/' }, { appId: 'bad id' }, { tenantKey: 'bad key' }, { appSecret: 'bad secret' } ]) {
    assert.throws(() => createEmployeeAuthRuntime({ config: { ...config, ...changes }, pool }),
      error => error.message === 'EMPLOYEE_AUTH_NOT_CONFIGURED');
  }
  for (const config of [undefined, {}, { enabled: 'false' }])
    assert.throws(() => createEmployeeAuthRuntime({ config, pool }), /EMPLOYEE_AUTH_NOT_CONFIGURED/);
  assert.throws(() => createEmployeeAuthRuntime({ config }), /EMPLOYEE_AUTH_NOT_CONFIGURED/);
  const auth = createEmployeeAuthRuntime({ config: { ...config, publicBaseUrl: 'http://127.0.0.1:27890', allowHttp: true }, pool });
  assert.equal(typeof auth.employeeAccess, 'function');
  assert.equal(typeof auth.employeeAuthRouter, 'function');
});

test('real runtime guards data, serves minimal health and fails closed on storage failure', async () => {
  let io = 0;
  const brokenPool = { query: async () => { io++; throw Error('private database error'); }, connect: pool.connect };
  const config = loadConfig(env);
  const auth = createEmployeeAuthRuntime({ config: config.employeeAuth, pool: brokenPool,
    fetchImpl: async () => { throw Error('no external requests expected'); } });
  assert.equal(io, 0);
  const router = express.Router().get('/probe', () => assert.fail('unauthorized business handler'));
  const app = createApp({ config, ...auth, scheduleRouter: router, healthCheck: async () => ({ private: true }) });
  await request(app).get('/api/schedules/probe').expect(401);
  await request(app).get('/streamers').set('Accept', 'text/html').expect(303).expect('Location', '/login?returnPath=%2Fstreamers');
  const health = await request(app).get('/health').expect(200);
  assert.deepEqual(health.body, { status: 'ok' });
  assert.equal(io, 0);
  const failed = await request(app).get('/api/auth/me').set('Cookie', 'wb_employee_session=' + 'a'.repeat(43)).expect(503);
  assert.equal(failed.body.code, 'EMPLOYEE_AUTH_STORAGE_UNAVAILABLE');
  assert.doesNotMatch(failed.text, /private database|fixture-only/);
  assert.equal(io, 1);
  await request(app).get('/api/auth/feishu/start').expect(503);
});

test('runtime device heartbeat remains device-authenticated even with an invalid employee cookie', async () => {
  const config = loadConfig(env);
  let touched = 0;
  const device = { id: 'device-a', status: 'authorized', credential_hash: hashBrowserSessionCredential('proof-a') };
  const service = createBrowserSessionContainerService({ repository: {
    getDevice: async id => id === device.id ? device : null,
    getInstallation: async id => id === 'install-a' ? { id, device_id: device.id } : null,
    touchDevice: async () => {}, touchInstallation: async id => { touched++; return { id }; },
  } });
  const app = createApp({ config, ...createEmployeeAuthRuntime({ config: config.employeeAuth, pool }),
    browserSessionContainerRouter: createBrowserSessionContainersRouter({ service }) });
  await request(app).post('/api/browser-sessions/heartbeat').set('Cookie', 'wb_employee_session=expired')
    .send({ installationId: 'install-a', deviceId: 'device-a', deviceCredential: 'proof-a' }).expect(200);
  assert.equal(touched, 1);
  await request(app).post('/api/browser-sessions/heartbeat').send({ installationId: 'install-a' }).expect(409);
  assert.equal(touched, 1);
  await request(app).get('/api/browser-sessions').set('x-collector-device-id', 'device-a').expect(401);
});

test('production entry uses the runtime before migrations/listen, invalid switch exits without service startup', () => {
  const root = path.resolve(__dirname, '..');
  const source = readFileSync(path.join(root, 'server.js'), 'utf8');
  assert.match(source, /require\("\.\/src\/auth\/employee-runtime"\)/);
  assert.match(source, /createEmployeeAuthRuntime\(\{ config: config\.employeeAuth, pool: database\.pool \}\)/);
  assert.match(source, /createApp\(\{\s*config,\s*\.\.\.employeeAuth,/);
  assert.ok(source.indexOf('const employeeAuth =') < source.indexOf('await database.migrate()'));
  const result = spawnSync(process.execPath, ['server.js'], { cwd: root,
    env: { ...process.env, NODE_ENV: 'test', EMPLOYEE_LOGIN_ENABLED: 'treu' }, encoding: 'utf8', timeout: 15000 });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /EMPLOYEE_AUTH_NOT_CONFIGURED/);
  assert.doesNotMatch(result.stdout, /listening on port/);
});
