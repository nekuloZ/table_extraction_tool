const test = require('node:test');
const assert = require('node:assert/strict');
const { create } = require('../extensions/qianchuan-material-capture/plugin-sheet-access-client');
const { createPluginSheetAccessService } = require('../src/services/plugin-sheet-access-service');

function serviceFixture({ rows, authError = false, changeRevision = false } = {}) {
  let reads = 0;
  let issued = 0;
  const row = { id: 71, revision: 1, account_id: 7, status: 'pending',
    business_date: '2026-09-18', raw_metrics: { private: true } };
  const service = createPluginSheetAccessService({
    repository: {
      async connections() { reads++; return [{ connection_id: 9, account_id: 7, source_type: 'compass', container_id: 'c' }]; },
      async sheets() { reads++; return rows || [{ ...row, revision: changeRevision && issued ? 2 : 1 }]; },
    },
    browserSessionContainerService: {
      async getAuthorizedTerminalDeviceContext() {
        if (authError) throw Object.assign(new Error('denied'), { status: 401 });
        return { device: { id: 'd' } };
      },
      async assertCompassSubmission() { return { device: { id: 'd' }, connection: { connectionId: 9 } }; },
    },
    liveDataSheetService: { async issuePluginInputTarget() { issued++; return { token: 'fixture' }; } },
  });
  return { service, counts: () => ({ reads, issued }), input: {
    deviceId: 'd', deviceCredential: 'p', profileId: 'compass_live_dashboard',
    accountId: 7, sheetId: 71, captureContext: { connectionId: 9 },
  } };
}

test('failed device authentication stops before connection/sheet access or token issuance', async () => {
  const { service, input, counts } = serviceFixture({ authError: true });
  await assert.rejects(service.operation(input), { status: 401 });
  assert.deepEqual(counts(), { reads: 0, issued: 0 });
});

test('metadata serializer cannot leak extra repository fields', async () => {
  const { service, input } = serviceFixture();
  const sheet = await service.sheet(input);
  assert.equal(sheet.id, 71);
  assert.equal(sheet.raw_metrics, undefined);
  assert.equal(JSON.stringify(sheet).includes('private'), false);
});

test('revision changed during issuance refuses returning the operation', async () => {
  const { service, input, counts } = serviceFixture({ changeRevision: true });
  await assert.rejects(service.operation(input), { status: 409 });
  assert.equal(counts().issued, 1);
});

test('schedule resolution ignores deleted history but still rejects two current segments', async () => {
  const active = { id: 71, account_id: 7, status: 'pending' };
  const fixture = serviceFixture({ rows: [active, { ...active, id: 72, status: 'not_started' }] });
  assert.equal((await fixture.service.forSchedule({ ...fixture.input, scheduleEntryId: 1 })).id, 71);
  const ambiguous = serviceFixture({ rows: [active, { ...active, id: 73 }] });
  await assert.rejects(ambiguous.service.forSchedule({ ...ambiguous.input, scheduleEntryId: 1 }), { status: 409 });
});

test('plugin sheet reads carry device proof, never acquire a lease or call employee day APIs', async () => {
  const calls = [];
  const client = create({ resolveBrowserSessionWorkstation: async () => ({ id: 'device', credential: 'proof' }),
    requestJson: async (path, options) => { calls.push({ path, ...options }); return { sheets: [] }; } });
  await client.recent({ profileId: 'compass_live_dashboard', accountId: 7 });
  await client.schedules();
  await client.sheet({ profileId: 'qianchuan_dashboard', accountId: 7, sheetId: 91 });
  assert.deepEqual(calls.map(item => item.path), ['/api/plugin-sheet-access/recent', '/api/plugin-sheet-access/schedules', '/api/plugin-sheet-access/sheet']);
  for (const call of calls) {
    assert.equal(call.method, 'POST');
    assert.equal(call.body.deviceId, 'device');
    assert.equal(call.body.deviceCredential, 'proof');
  }
});

for (const status of [401, 403, 404]) test(`plugin does not fall back after ${status}`, async () => {
  let count = 0;
  const client = create({ resolveBrowserSessionWorkstation: async () => ({ id: 'd', credential: 'p' }),
    requestJson: async () => { count++; throw Object.assign(new Error('denied'), { status }); } });
  await assert.rejects(client.recent({ profileId: 'qianchuan_dashboard', accountId: 7 }), { status });
  assert.equal(count, 1);
});
