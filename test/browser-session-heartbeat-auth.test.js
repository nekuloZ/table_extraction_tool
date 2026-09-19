const test = require('node:test');
const assert = require('node:assert/strict');
const { createBrowserSessionContainerService } = require('../src/services/browser-session-container-service');
const { hashBrowserSessionCredential } = require('../src/domain/browser-session-device');
const { createHeartbeatPlugin } = require('../scripts/verify-browser-session-heartbeat-auth');

function setup({ status = 'authorized', deviceId = 'device-a' } = {}) {
  const writes = [];
  const installation = { id: 'install-a', container_id: 'container-a', device_id: deviceId };
  const device = { id: 'device-a', status, credential_hash: hashBrowserSessionCredential('credential-a') };
  const repository = {
    async getInstallation(id) { return id === installation.id ? installation : null; },
    async getDevice(id) { return id === device.id ? device : null; },
    async touchInstallation(id) { writes.push(['installation', id]); return id === installation.id ? installation : null; },
    async touchDevice(id) { writes.push(['device', id]); return device; },
  };
  return { writes, installation, device, repository, service: createBrowserSessionContainerService({ repository }) };
}
test('installation ID alone, wrong device credential and missing association cannot refresh heartbeats', async () => {
  for (const deviceCredential of [undefined, '', 'wrong', 'credential-other']) {
    const f = setup();
    await assert.rejects(f.service.heartbeat({ installationId: 'install-a', deviceCredential }), error => [401, 409].includes(error.status));
    assert.deepEqual(f.writes, []);
  }
  const f = setup({ deviceId: '' });
  await assert.rejects(f.service.heartbeat({ installationId: 'install-a', deviceCredential: 'credential-a' }), { status: 409 });
  assert.deepEqual(f.writes, []);
});
test('pending, revoked and absent devices cannot refresh a heartbeat', async () => {
  for (const options of [{ status: 'pending' }, { status: 'revoked' }, { deviceId: 'unknown' }]) {
    const f = setup(options);
    await assert.rejects(f.service.heartbeat({ installationId: 'install-a', deviceCredential: 'credential-a' }), { status: 409 });
    assert.deepEqual(f.writes, []);
  }
});
test('valid heartbeat reads its stored device association and never echoes the credential', async () => {
  const f = setup();
  const result = await f.service.heartbeat({ installationId: 'install-a', deviceId: 'attacker', deviceCredential: 'credential-a' });
  assert.equal(result.installation.id, 'install-a');
  assert.deepEqual(f.writes, [['installation', 'install-a'], ['device', 'device-a']]);
  assert.ok(!JSON.stringify(result).includes('credential'));
});
test('missing installation and storage failures stop before any heartbeat write', async () => {
  const f = setup();
  await assert.rejects(f.service.heartbeat({ installationId: 'missing', deviceCredential: 'credential-a' }), { status: 404 });
  assert.deepEqual(f.writes, []);
  f.repository.getDevice = async () => { throw new Error('fixture storage unavailable'); };
  await assert.rejects(f.service.heartbeat({ installationId: 'install-a', deviceCredential: 'credential-a' }), /storage unavailable/);
  assert.deepEqual(f.writes, []);
});
test('actual plugin sends its registered credential and never retries by registering or changing identity', async () => {
  const calls = [];
  let unavailable = true;
  const context = { installationId: 'install-a', containerId: 'container-a', mode: 'isolated', label: 'test', deviceCredential: 'credential-a' };
  const { controller, local } = createHeartbeatPlugin({ context, requestJson: async (path, options) => {
    calls.push({ path, options });
    if (unavailable) throw new Error('network fixture');
    return { installation: { id: 'install-a' } };
  } });
  assert.equal(await controller.sendBrowserSessionHeartbeat(), null);
  assert.equal(calls.length, 1);
  assert.equal(local.session.deviceCredential, context.deviceCredential);
  unavailable = false;
  assert.equal((await controller.sendBrowserSessionHeartbeat()).installation.id, 'install-a');
  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.equal(call.path, '/api/browser-sessions/heartbeat');
    assert.equal(call.options.method, 'POST');
    assert.deepEqual(call.options.body, { installationId: context.installationId, deviceCredential: context.deviceCredential });
  }
});
