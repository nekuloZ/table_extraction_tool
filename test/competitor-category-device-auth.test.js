const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createApp } = require('../src/app');
const { createCompetitorsRouter } = require('../src/routes/competitors');
const { createCompetitorCollectionRouter } = require('../src/routes/competitor-collection');
const { createCompetitorCollectionService } = require('../src/services/competitor-collection-service');
const { createBrowserSessionContainerService } = require('../src/services/browser-session-container-service');
const { hashBrowserSessionCredential } = require('../src/domain/browser-session-device');

const endpoint = '/api/competitors/collection/platform-category-catalog';
function fixture() {
  const device = { id: 'category-device', status: 'authorized', credential_hash: hashBrowserSessionCredential('fixture-proof') };
  const calls = [];
  const browserSessionContainerService = createBrowserSessionContainerService({ repository: {
    async getDevice(id) { return id === device.id ? device : null; },
    async touchDevice(id) { calls.push(['touch', id]); return device; },
  } });
  let catalog = null;
  const service = createCompetitorCollectionService({ browserSessionContainerService, repository: {
    async getLatestPlatformCategoryCatalog() { calls.push(['catalog']); return catalog; },
  } });
  const app = createApp({ competitorsRouter: createCompetitorsRouter({ service: {},
    collectionRouter: createCompetitorCollectionRouter({ service }) }) });
  return { device, calls, app, service, setCatalog(value) { catalog = value; } };
}

test('目录旧 GET 明确要求升级，即使携带查询凭据也不读取目录', async () => {
  const f = fixture();
  for (const suffix of ['', '?deviceId=category-device&deviceCredential=fixture-proof']) {
    const response = await request(f.app).get(endpoint + suffix).expect(405);
    assert.equal(response.body.code, 'TERMINAL_CATEGORY_AUTH_REQUIRED');
    assert.ok(!response.text.includes('fixture-proof'));
    assert.equal(response.headers.allow, 'POST');
  }
  assert.deepEqual(f.calls, []);
});

test('目录服务缺失或伪造设备证明直接拒绝，不能先查询目录', async () => {
  for (const input of [{}, { deviceId: 'category-device' },
    { deviceId: 'category-device', deviceCredential: 'other-device-proof' },
    { deviceId: 'unknown-device', deviceCredential: 'fixture-proof' }]) {
    const f = fixture();
    await assert.rejects(f.service.getPlatformCategoryCatalogStatus(input), error => [400, 401, 409].includes(error.status));
    assert.deepEqual(f.calls, []);
  }
});

test('目录 POST 校验实际授权状态，pending/revoked 不刷新心跳或读取目录', async () => {
  for (const status of ['pending', 'revoked']) {
    const f = fixture();
    f.device.status = status;
    await request(f.app).post(endpoint).send({ deviceId: f.device.id, deviceCredential: 'fixture-proof' }).expect(409);
    assert.deepEqual(f.calls, []);
  }
});

test('授权目录 POST 保留有无目录的 DTO，不返回凭据或完整目录', async () => {
  const f = fixture();
  const proof = { installationId: f.device.id, deviceCredential: 'fixture-proof' };
  const empty = await request(f.app).post(endpoint).send(proof).expect(200);
  assert.deepEqual(empty.body.data, { available: false, catalogVersion: null, source: null, updatedAt: null, nodeCount: 0 });
  f.setCatalog({ catalog_version: 'fixture-v1', source: 'buyin_daren_square', created_at: '2026-09-18T00:00:00.000Z', node_count: 2 });
  const available = await request(f.app).post(endpoint).send(proof).expect(200);
  assert.deepEqual(available.body.data, { available: true, catalogVersion: 'fixture-v1', source: 'buyin_daren_square', updatedAt: '2026-09-18T00:00:00.000Z', nodeCount: 2 });
  assert.ok(!available.text.includes('fixture-proof'));
  assert.deepEqual(f.calls, [['touch', f.device.id], ['catalog'], ['touch', f.device.id], ['catalog']]);
});
