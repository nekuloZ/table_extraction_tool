const assert = require('node:assert/strict');
const request = require('supertest');
const { Pool } = require('pg');
const { assertGateConnectionString } = require('./postgres-gate-harness');
const { migrate } = require('../src/db/migrate');
const { createBrowserSessionContainerRepository } = require('../src/db/repositories/browser-session-container-repository');
const { createBrowserSessionContainerService } = require('../src/services/browser-session-container-service');
const { createBrowserSessionContainersRouter } = require('../src/routes/browser-session-containers');
const { createApp } = require('../src/app');
const BrowserSessionContext = require('../extensions/qianchuan-material-capture/browser-session-context');
const BrowserSessionController = require('../extensions/qianchuan-material-capture/browser-session-controller');

// Browser storage and the unrelated retire-flush host call are fixtures; the controller is real.
function createHeartbeatPlugin({ requestJson, context }) {
  const local = { session: structuredClone(context) };
  const controller = BrowserSessionController.create({
    BrowserSessionContext,
    BrowserSessionLauncherClient: { createBrowserSessionAgentClient: () => ({ flushPendingCollectionRetires: async () => {} }) },
    chrome: { storage: { local: {
      async get() { return structuredClone(local); },
      async set(values) { Object.assign(local, structuredClone(values)); },
    } } },
    browserSessionContextKey: 'session',
    createBrowserSessionId: () => 'unregistered-fixture',
    requestBrowserSessionJson: requestJson,
  });
  return { controller, local };
}

async function main() {
  const pool = new Pool({ connectionString: assertGateConnectionString(process.env.POSTGRES_GATE_URL), max: 2 });
  const checks = [];
  const ok = name => { checks.push(name); process.stdout.write('PASS ' + name + '\n'); };
  try {
    await migrate(pool);
    const repository = createBrowserSessionContainerRepository(pool);
    const service = createBrowserSessionContainerService({ repository });
    // This is a scoped route harness, not the unfinished production employee/device dispatcher.
    const app = createApp({ browserSessionContainerRouter: createBrowserSessionContainersRouter({ service }) });
    const known = { installationId: 'heartbeat-install-a', containerId: 'heartbeat-container-a', mode: 'isolated', label: '隔离浏览器', deviceCredential: 'fixture-credential-a' };
    const other = { ...known, installationId: 'heartbeat-install-b', containerId: 'heartbeat-container-b', deviceCredential: 'fixture-credential-b' };
    async function register(context, deviceId) {
      return service.registerInstallation({
        container: { id: context.containerId, label: context.label, mode: context.mode },
        installation: { id: context.installationId, containerId: context.containerId, extensionVersion: 'test-fixture' },
        device: { id: deviceId, label: '隔离设备', credential: context.deviceCredential },
      });
    }
    await register(known, 'heartbeat-device-a');
    await register(other, 'heartbeat-device-b');
    const heartbeatPath = '/api/browser-sessions/heartbeat';
    // Fixed old timestamps make unauthorized writes observable without sleeps or clock assumptions.
    async function resetStamps() {
      await pool.query("UPDATE browser_plugin_installations SET last_seen_at='2000-01-01T00:00:00Z'");
      await pool.query("UPDATE browser_session_devices SET last_seen_at='2000-01-01T00:00:00Z'");
    }
    async function stamps() {
      return {
        installations: (await pool.query('SELECT id, last_seen_at FROM browser_plugin_installations ORDER BY id')).rows,
        devices: (await pool.query('SELECT id, last_seen_at FROM browser_session_devices ORDER BY id')).rows,
      };
    }
    await resetStamps();
    const untouched = await stamps();
    await request(app).post(heartbeatPath).send({ installationId: known.installationId, deviceCredential: known.deviceCredential }).expect(409);
    assert.deepEqual(await stamps(), untouched);
    await repository.authorizeDevice('heartbeat-device-a');
    await repository.authorizeDevice('heartbeat-device-b');
    await resetStamps();
    const initial = await stamps();
    for (const body of [
      { installationId: known.installationId },
      { installationId: known.installationId, deviceCredential: '' },
      { installationId: known.installationId, deviceCredential: 'wrong' },
      { installationId: known.installationId, deviceCredential: other.deviceCredential },
      { installationId: other.installationId, deviceCredential: known.deviceCredential },
    ]) {
      const response = await request(app).post(heartbeatPath).send(body);
      assert.ok([401, 409].includes(response.status));
      assert.deepEqual(await stamps(), initial);
      assert.ok(!response.text.includes(known.deviceCredential));
    }
    await request(app).post(heartbeatPath).send({ installationId: 'missing', deviceCredential: known.deviceCredential }).expect(404);
    ok('pending, legacy ID-only, wrong and cross-device credentials cannot refresh either timestamp');

    const statuses = [];
    const plugin = createHeartbeatPlugin({ context: known, requestJson: async (url, options) => {
      assert.equal(url, heartbeatPath);
      assert.equal(options.method, 'POST');
      assert.equal(options.body.deviceCredential, known.deviceCredential);
      const response = await request(app).post(url).send(options.body);
      statuses.push(response.status);
      if (response.status >= 400) throw Object.assign(new Error(response.body.error), { status: response.status });
      assert.ok(!response.text.includes(known.deviceCredential));
      return response.body.data;
    } });
    const result = await plugin.controller.sendBrowserSessionHeartbeat();
    assert.equal(result.installation.id, known.installationId);
    const after = await stamps();
    assert.ok(after.installations[0].last_seen_at > initial.installations[0].last_seen_at);
    assert.ok(after.devices[0].last_seen_at > initial.devices[0].last_seen_at);
    assert.deepEqual(after.installations[1], initial.installations[1]);
    assert.deepEqual(after.devices[1], initial.devices[1]);
    ok('actual plugin/context to HTTP/service/repository/PostgreSQL updates only its own installation and device');

    await repository.revokeDevice('heartbeat-device-a');
    await resetStamps();
    const revoked = await stamps();
    assert.equal(await plugin.controller.sendBrowserSessionHeartbeat(), null);
    assert.deepEqual(await stamps(), revoked);
    assert.equal(plugin.local.session.deviceCredential, known.deviceCredential);
    await repository.authorizeDevice('heartbeat-device-a');
    assert.equal((await plugin.controller.sendBrowserSessionHeartbeat()).installation.id, known.installationId);
    assert.deepEqual(statuses, [200, 409, 200]);
    ok('revocation blocks real plugin without replacing credentials; explicit reauthorization allows next heartbeat');

    await request(app).post('/api/browser-sessions/connections/owned').send({ deviceId: 'heartbeat-device-a', deviceCredential: other.deviceCredential }).expect(401);
    await repository.revokeDevice('heartbeat-device-a');
    await request(app).post('/api/browser-sessions/connections/owned').send({ deviceId: 'heartbeat-device-a', deviceCredential: known.deviceCredential }).expect(409);
    ok('existing owned connection endpoint still rejects wrong credentials and revoked devices');
    process.stdout.write(JSON.stringify({ status: 'passed', groups: checks.length, database: 'local-isolated', realInstalledPlugin: false }) + '\n');
  } finally { await pool.end(); }
}
if (require.main === module) main().catch(error => {
  process.stderr.write('Heartbeat auth gate failed: ' + (error.code || error.name) + '\n');
  if (error.code === 'ERR_ASSERTION') process.stderr.write(error.message + '\n');
  process.exitCode = 1;
});
module.exports = { createHeartbeatPlugin };
