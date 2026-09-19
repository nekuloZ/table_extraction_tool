const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createApp } = require('../src/app');
const { createCaptureLabRouter } = require('../src/routes/capture-lab');
const { createQianchuanMaterialsRouter } = require('../src/routes/qianchuan-materials');
const { createPluginUploadAccessService } = require('../src/services/plugin-upload-access-service');
const { createBrowserSessionContainerService } = require('../src/services/browser-session-container-service');
const { createCaptureLabService } = require('../src/services/capture-lab-service');
const { hashBrowserSessionCredential } = require('../src/domain/browser-session-device');
const Upload = require('../extensions/qianchuan-material-capture/capture-upload-controller');
const proof = { 'x-collector-device-id': 'fixture-device', 'x-collector-device-credential': 'fixture-secret' };

function fixture() {
  const device = { id: 'fixture-device', status: 'authorized', credential_hash: hashBrowserSessionCredential('fixture-secret') };
  const rows = [{ connection_id: 8, account_id: 7, source_type: 'qianchuan',
    container_id: 'container', room_name: 'room', account_name: 'account' }];
  const runs = [];
  const sessions = createBrowserSessionContainerService({ repository: {
    getDevice: async id => id === device.id ? device : null, touchDevice: async () => {},
  } });
  const lab = createCaptureLabService({ repository: { createRun: async input => {
    runs.push(input); return { id: runs.length, status: input.status, raw_payload: input.rawPayload };
  } } });
  const service = createPluginUploadAccessService({ browserSessionContainerService: sessions,
    repository: { connections: async () => rows }, captureLabService: lab });
  const app = createApp({ captureLabRouter: createCaptureLabRouter({ service: lab, uploadAccess: service }) });
  return { app, service, rows, runs, device };
}
function input() {
  return { accountId: 7, profileId: 'qianchuan_dashboard', status: 'succeeded',
    pageUrl: 'https://qianchuan.jinritemai.com/live', roomName: 'room', accountName: 'account',
    tabs: [{ records: [{ revenue: 12 }], status: 'succeeded' }],
    rawPayload: { snapshot: { source: 'qianchuan_dashboard', session: { roomName: 'room', accountName: 'account' } } } };
}

test('capture-lab refuses anonymous JSON before persistence', async () => {
  let writes = 0;
  const app = createApp({ captureLabRouter: createCaptureLabRouter({
    service: { recordRun: async () => { writes++; return {}; } },
  }) });
  const res = await request(app).post('/api/capture-lab/runs').send({
    status: 'succeeded', pageUrl: 'https://qianchuan.jinritemai.com/',
  });
  assert.ok(res.status >= 400);
  assert.equal(writes, 0);
});

test('actual device validator rejects absent/forged/revoked proof and multipart before parser', async () => {
  const f = fixture();
  for (const headers of [{}, { ...proof, 'x-collector-device-credential': 'wrong' }]) {
    const res = await request(f.app).post('/api/capture-lab/runs').set(headers)
      .attach('image', Buffer.from('bad'), { filename: 'file.txt', contentType: 'text/plain' });
    assert.equal(res.status, 401);
  }
  f.device.status = 'revoked';
  assert.equal((await request(f.app).post('/api/capture-lab/runs').set(proof).send(input())).status, 409);
  assert.equal(f.runs.length, 0);
});

test('successful snapshot still rejects inconsistent source and unrelated host', async () => {
  const f = fixture();
  for (const patch of [{ profileId: 'compass_live_dashboard' }, { pageUrl: 'https://example.com/' },
    { rawPayload: { profileId: 'compass_live_dashboard' } }]) {
    const res = await request(f.app).post('/api/capture-lab/runs').set(proof).send({ ...input(), ...patch });
    assert.ok([400, 403, 409].includes(res.status), JSON.stringify(patch));
  }
  assert.equal(f.runs.length, 0);
});

test('successful payload keeps metrics but strips nested secrets and false task authority', async () => {
  const f = fixture();
  const body = input();
  body.rawPayload.deviceCredential = 'do-not-store';
  body.tabs[0].records[0].secret = 'do-not-store';
  body.tabs[0].materialContext = { accountName: 'foreign' };
  const res = await request(f.app).post('/api/capture-lab/runs').set(proof).send(body);
  assert.equal(res.status, 201);
  assert.equal(f.runs[0].tabs[0].records[0].revenue, 12);
  assert.ok(!JSON.stringify(f.runs).includes('do-not-store'));
  assert.ok(!JSON.stringify(f.runs).includes('foreign'));
  assert.equal(f.runs[0].rawPayload.uploadScope.deviceId, 'fixture-device');
  assert.equal(f.runs[0].rawPayload.uploadScope.accountId, undefined, 'no account authorization claimed for dashboard receipt');
  assert.equal(res.headers['cache-control'], 'no-store');
});

test('unbound failed diagnostic cannot persist a disguised successful monitor snapshot', async () => {
  const f = fixture();
  const body = { ...input(), accountId: null, status: 'failed', errorCode: 'page_missing' };
  const res = await request(f.app).post('/api/capture-lab/runs').set(proof).send(body);
  assert.equal(res.status, 201);
  assert.equal(f.runs[0].status, 'failed');
  assert.deepEqual(f.runs[0].tabs, []);
  assert.equal(f.runs[0].rawPayload.snapshot, undefined);
  assert.equal(f.runs[0].rawPayload.diagnosticOnly, true);
  assert.equal(f.runs[0].errorCode, 'page_missing');
});

test('actual upload client JSON and multipart use headers, fail without anonymous fallback', async () => {
  const calls = [];
  let fail = false;
  const capture = (path, options) => {
    calls.push({ path, options });
    if (fail) throw Object.assign(new Error('revoked'), { status: 401 });
    return { accepted: true };
  };
  const plugin = Upload.create({
    browserExtensionVersion: () => 'fixture', captureProfile: () => ({ label: 'fixture' }),
    resolveBrowserSessionWorkstation: async () => ({ id: 'fixture-device', credential: 'fixture-secret' }),
    resolveUploadScope: async () => ({ accountId: 7 }),
    requestJson: capture,
    requestFormData: (path, body, options) => capture(path, { ...options, body }),
  });
  await plugin.uploadLabRun(input());
  await plugin.uploadLabRun({ ...input(), imageDataUrl: 'data:image/png;base64,aQ==' });
  for (const { options } of calls) assert.deepEqual(options.headers, proof);
  const multipart = JSON.parse(calls[1].options.body.get('payload'));
  assert.equal(multipart.accountId, 7);
  assert.ok(!JSON.stringify(multipart).includes('fixture-secret'));
  fail = true;
  await assert.rejects(plugin.uploadLabRun(input()), { status: 401 });
  assert.equal(calls.length, 3);
});

test('capture-lab authenticates before multipart parsing (not image format error)', async () => {
  const app = createApp({ captureLabRouter: createCaptureLabRouter({
    service: { recordRun: async () => ({}) },
  }) });
  const res = await request(app).post('/api/capture-lab/runs')
    .attach('image', Buffer.from('not an image'), { filename: 'sample.txt', contentType: 'text/plain' });
  assert.notEqual(res.status, 400);
  assert.ok(res.status >= 401);
});

test('material direct import never reaches domain service without device authentication', async () => {
  let writes = 0;
  const app = createApp({ qianchuanMaterialsRouter: createQianchuanMaterialsRouter({
    service: { importMaterials: async () => { writes++; return {}; } },
  }) });
  const res = await request(app).post('/api/qianchuan-materials/import').send({
    materialContext: { accountName: 'forged' }, tabs: [],
  });
  assert.ok(res.status >= 400);
  assert.equal(writes, 0);
});


for (const [profileId, host] of [['compass_live_dashboard','compass'], ['qianchuan_dashboard','qianchuan']]) {
  test(profileId + ': real client to route accepts device-only snapshot and preserves reported account', async () => {
    const f = fixture();
    f.rows.splice(0);
    const plugin = Upload.create({
      browserExtensionVersion: () => 'fixture', captureProfile: () => ({ label: 'fixture' }),
      resolveBrowserSessionWorkstation: async () => ({ id: 'fixture-device', credential: 'fixture-secret' }),
      resolveUploadScope: async () => assert.fail('dashboard admission must not match account or room'),
      requestJson: async (url, options) => {
        const response = await request(f.app).post(url).set(options.headers).send(options.body);
        assert.equal(response.status, 201, response.text);
        return response.body.data;
      },
    });
    const body = { profileId, status: 'succeeded', pageUrl: 'https://' + host + '.jinritemai.com/live',
      accountName: 'page-name', roomName: 'page-room', rawPayload: { snapshot: {
        source: profileId, accountId: 99, accountName: 'page-name',
        session: { accountName: 'page-name', roomName: 'page-room' }, metrics: { spend: 12 },
      } } };
    await plugin.uploadLabRun(body);
    assert.deepEqual(f.runs[0].rawPayload.snapshot, body.rawPayload.snapshot);
    assert.deepEqual(f.runs[0].rawPayload.uploadScope, { deviceId: 'fixture-device', sourceType: host });
    assert.equal(f.runs.length, 1);
  });
}
