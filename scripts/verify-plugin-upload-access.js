const assert = require('node:assert/strict');
const request = require('supertest');
const { createDatabase } = require('../src/db');
const { migrate } = require('../src/db/migrate');
const { assertGateConnectionString } = require('./postgres-gate-harness');
const { hashBrowserSessionCredential } = require('../src/domain/browser-session-device');
const { createBrowserSessionContainerService } = require('../src/services/browser-session-container-service');
const { createPluginSheetAccessRepository } = require('../src/db/repositories/plugin-sheet-access-repository');
const { createPluginUploadAccessService } = require('../src/services/plugin-upload-access-service');
const { createCaptureLabService } = require('../src/services/capture-lab-service');
const { createQianchuanMaterialService } = require('../src/services/qianchuan-material-service');
const { createCaptureLabRouter } = require('../src/routes/capture-lab');
const { createQianchuanMaterialsRouter } = require('../src/routes/qianchuan-materials');
const { createApp } = require('../src/app');
const { createEmployeeAuthRuntime } = require('../src/auth/employee-runtime');
const Upload = require('../extensions/qianchuan-material-capture/capture-upload-controller');
const Bridge = require('../extensions/qianchuan-material-capture/live-dashboard-bridge-controller');
const Scheduler = require('../extensions/qianchuan-material-capture/capture-lab-scheduler-controller');
const device = { id: 'upload-gate-device', credential: 'upload-gate-proof' };
const proof = { 'x-collector-device-id': device.id, 'x-collector-device-credential': device.credential };
const now = () => new Date('2026-09-18T01:00:00Z');

async function main() {
  const db = createDatabase({ connectionString: assertGateConnectionString(process.env.POSTGRES_GATE_URL) });
  const pool = db.pool;
  let groups = 0;
  const ok = label => { groups++; process.stdout.write('PASS ' + label + '\n'); };
  try {
    await migrate(pool);
    for (const item of [device, { id: 'foreign', credential: 'foreign-proof' }])
      await pool.query("INSERT INTO browser_session_devices(id,label,credential_hash,status) VALUES($1,$1,$2,'authorized')",
        [item.id, hashBrowserSessionCredential(item.credential)]);
    await pool.query("INSERT INTO browser_session_containers(id,label,mode) VALUES('upload-container','fixture','isolated')");
    const accountIds = [];
    for (const name of ['account', 'foreign'])
      accountIds.push(Number((await pool.query('INSERT INTO live_accounts(display_name,normalized_name) VALUES($1,$1) RETURNING id', [name])).rows[0].id));
    const connections = {};
    for (const source of ['compass', 'qianchuan'])
      connections[source] = Number((await pool.query(`INSERT INTO browser_session_connections
        (source_type,room_name,account_name,container_id,owner_device_id,account_id,rebound_at)
        VALUES($1,'room','account','upload-container',$2,$3,NOW()) RETURNING connection_id`,
        [source, device.id, accountIds[0]])).rows[0].connection_id);
    const schedules = [];
    for (const [index, accountId] of accountIds.entries()) {
      const schedule = Number((await pool.query(`INSERT INTO schedule_entries
        (schedule_date,room_id,room_name_snapshot,room_name,account_name,start_minute,end_minute,host_names)
        VALUES('2026-09-18',$1,'room','room','account',480,720,'["host"]') RETURNING id`, [index + 1])).rows[0].id);
      schedules.push(schedule);
      await pool.query(`INSERT INTO live_data_sheets
        (schedule_entry_id,business_date,room_id,room_name_snapshot,room_name,host_name,account_name,start_minute,end_minute,account_id)
        VALUES($1,'2026-09-18',$2,'room','room','host','account',480,720,$3)`, [schedule, index + 1, accountId]);
    }
    const sessions = createBrowserSessionContainerService({ repository: db.browserSessionContainerRepository });
    const repository = createPluginSheetAccessRepository(pool);
    const lab = createCaptureLabService({ repository: db.captureLabRepository });
    const materials = createQianchuanMaterialService({ repository: db.qianchuanMaterialRepository, now });
    const access = createPluginUploadAccessService({ repository, browserSessionContainerService: sessions,
      captureLabService: lab, qianchuanMaterialService: materials });
    const employeeRuntime = createEmployeeAuthRuntime({ pool, config: {
      enabled: true, appId: 'cli_test', appSecret: 'fixture-only', tenantKey: 'company',
      publicBaseUrl: 'https://workbench.example', allowHttp: false,
    }, fetchImpl: async () => { throw new Error('device upload must not use Feishu'); } });
    const app = createApp({ ...employeeRuntime, captureLabRouter: createCaptureLabRouter({ service: lab, uploadAccess: access }),
      qianchuanMaterialsRouter: createQianchuanMaterialsRouter({ service: materials, uploadAccess: access }) });
    let requests = 0;
    const finish = res => {
      assert.ok(!res.text.includes(device.credential));
      if (res.status >= 400) throw Object.assign(new Error(res.body.error), { status: res.status });
      return res.body.data;
    };
    const executorStorage = {};
    const materialUrl = 'https://qianchuan.jinritemai.com/uni-prom/detail';
    const alarms = { clear: async () => {}, create: async () => {} };
    const scheduler = Scheduler.create({
      chrome: { storage: { local: { get: async () => structuredClone(executorStorage),
        set: async data => Object.assign(executorStorage, structuredClone(data)) } } },
      activeTab: async () => ({ id: 1, url: materialUrl }), alarmApi: () => alarms, requireAlarmApi: () => alarms,
      autoFollowProfileIds: new Set(), captureLabExecutorsKey: 'executors', captureLabConfigKey: 'legacy',
      captureLabAlarmName: 'fixture', defaultCaptureProfileId: 'qianchuan_material',
      defaultCaptureIntervalMs: 3600000, defaultCaptureScheduleMode: 'hourly', defaultCaptureScheduleMinute: 0,
      captureProfile: () => ({ id: 'qianchuan_material', label: '素材', defaultTabs: ['video'], sameTargetUrl: (a, b) => a === b }),
      isSupportedCaptureUrl: url => url === materialUrl,
    });
    // Use actual registration + normalization + storage, not a pre-bound executor fixture.
    const registered = await scheduler.registerCaptureLabExecutor({ profileId: 'qianchuan_material',
      accountId: accountIds[0], connectionId: connections.qianchuan, roomName: 'room', accountName: 'account', pageUrl: materialUrl });
    assert.equal((await scheduler.getCaptureLabExecutors())[0].connectionId, connections.qianchuan);
    const plugin = Upload.create({
      browserExtensionVersion: () => 'fixture-version', captureProfile: () => ({ label: 'fixture' }), now,
      resolveBrowserSessionWorkstation: async () => device,
      resolveUploadScope: async input => {
        assert.equal(input.profileId || input.rawPayload?.profileId, 'qianchuan_material', 'only material import resolves account scope');
        const stored = input.executorInstanceId
          ? (await scheduler.getCaptureLabExecutors()).find(item => item.id === input.executorInstanceId) : input;
        return { accountId: stored?.accountId, connectionId: stored?.connectionId };
      },
      requestJson: async (path, options) => {
        requests++; assert.ok(!JSON.stringify(options.body).includes(device.credential));
        return finish(await request(app).post(path).set('Cookie', 'wb_employee_session=expired').set(options.headers).send(options.body));
      },
      requestFormData: async (path, form, options) => {
        requests++;
        const payload = form.get('payload');
        assert.ok(!payload.includes(device.credential));
        const image = form.get('image');
        return finish(await request(app).post(path).set('Cookie', 'wb_employee_session=expired').set(options.headers).field('payload', payload)
          .attach('image', Buffer.from(await image.arrayBuffer()), { filename: 'image.png', contentType: image.type }));
      },
    });
    const snapshot = source => ({
      source, capturedAt: now().toISOString(), context: { liveRoomId: 'fixture-live-room' },
      session: { roomName: 'room', accountName: 'account', liveStartTime: '2026-09-18T00:00:00Z' },
      page: { url: 'https://' + (source === 'qianchuan_dashboard' ? 'qianchuan' : 'compass') + '.jinritemai.com/live' },
      metrics: { spend: 12 }, completeness: { requiredPresent: 1, requiredTotal: 1 },
    });
    for (const source of ['compass_live_dashboard', 'qianchuan_dashboard']) {
      const snap = snapshot(source);
      const body = { accountId: accountIds[0], profileId: source, status: 'succeeded',
        pageUrl: snap.page.url, tabs: [{ records: [snap] }], rawPayload: { snapshot: snap } };
      await plugin.uploadLabRun(body);
      await plugin.uploadLabRun({ ...body, imageDataUrl: 'data:image/png;base64,aQ==' });
    }
    assert.equal(Number((await pool.query('SELECT COUNT(*) FROM capture_lab_runs')).rows[0].count), 4);
    assert.equal((await db.captureLabRepository.listMonitorRuns({ roomName: 'room', accountName: 'account' })).length, 2);
    ok('actual upload client JSON/multipart -> employee-gated HTTP -> device validator -> stored monitor data');
    await request(app).get('/api/capture-lab/runs').expect(401);
    for (const source of ['compass_live_dashboard', 'qianchuan_dashboard']) {
      const snap = snapshot(source);
      snap.accountId = accountIds[1];
      snap.accountName = 'reported-page-name';
      snap.session = { ...snap.session, roomName: 'reported-page-room', accountName: 'reported-page-name' };
      // An authorized device can upload a dashboard snapshot without any account selection.
      await plugin.uploadLabRun({ profileId: source, status: 'succeeded', pageUrl: snap.page.url,
        rawPayload: { snapshot: snap } });
      const saved = (await pool.query('SELECT raw_payload FROM capture_lab_runs ORDER BY id DESC LIMIT 1')).rows[0].raw_payload;
      assert.deepEqual(saved.snapshot, snap);
      assert.equal(saved.uploadScope.deviceId, device.id);
      assert.equal(saved.uploadScope.accountId, undefined);
    }
    ok('both dashboard uploads ignore account/name matching and preserve page data; employee read still protected');

    // Actual bridge controller with only external Chrome storage/page fixtures.
    const storage = {};
    const snap = snapshot('qianchuan_dashboard');
    const bridge = Bridge.create({
      bridgeStateKey: 'bridge', bridgeUploadIntervalMs: 60000,
      captureProfile: () => ({ sameTargetUrl: (a, b) => a === b }),
      chrome: { storage: { local: { get: async () => storage, set: async value => Object.assign(storage, value) } } },
      getCaptureLabExecutors: async () => [{ id: 'executor', profileId: snap.source, accountId: accountIds[0],
        roomName: 'room', accountName: 'account', runtimeTarget: { tabId: 1, pageUrl: snap.page.url } }],
      normalizeCaptureLabExecutor: input => input, saveCaptureLabExecutors: async () => {},
      uploadLabRun: plugin.uploadLabRun,
    });
    const state = await bridge.syncLiveDashboardBridgeState(snap, { tab: { id: 1, url: snap.page.url } });
    assert.equal(state.lastUploadStatus, 'succeeded');
    const successCount = (await db.captureLabRepository.listMonitorRuns({ roomName: 'room', accountName: 'account' })).length;
    await plugin.uploadLabRun({ status: 'failed', pageUrl: snap.page.url, errorCode: 'page_missing',
      rawPayload: { snapshot: snap }, tabs: [{ records: [snap], status: 'succeeded' }] });
    assert.equal((await db.captureLabRepository.listMonitorRuns({ roomName: 'room', accountName: 'account' })).length, successCount);
    const failed = (await pool.query("SELECT * FROM capture_lab_runs WHERE status='failed'")).rows[0];
    assert.deepEqual(failed.tabs, []);
    assert.equal(failed.raw_payload.snapshot, undefined);
    ok('actual bridge preserves stable account; unbound failed diagnostic cannot enter monitor success');

    const materialInput = { profileId: 'qianchuan_material', accountId: accountIds[0], executorInstanceId: registered.active.id,
      roomName: 'room', accountName: 'account', pageUrl: 'https://qianchuan.jinritemai.com/uni-prom/detail',
      capturedAt: now().toISOString(), materialContext: { accountName: 'forged' }, captureTaskId: 999999,
      executorCaptureTaskId: 999999, qianchuanDataSheetId: 999999,
      tabs: [{ tabType: 'video', materialContext: { accountName: 'forged' },
        records: [{ materialId: 'asset-1', title: 'sample', spend: 25, revenue: 100, orders: 2 }],
        rawPayload: { pageScope: 'all_pages', collectionMode: 'all_pages_natural_order', deviceCredential: 'must-strip' } }] };
    const result = await plugin.uploadFormalCapture({ ...materialInput, accountId: accountIds[1], connectionId: 999999 });
    const repeated = await plugin.uploadFormalCapture(materialInput);
    assert.equal(result.batch.id, repeated.batch.id);
    const batch = (await pool.query('SELECT * FROM qianchuan_material_batches WHERE id=$1', [result.batch.id])).rows[0];
    assert.equal(batch.account_name, 'account');
    assert.equal(Number(batch.raw_payload.materialMatch.scheduleEntryId), schedules[0]);
    assert.equal(batch.qianchuan_data_sheet_id, null);
    assert.equal(batch.live_data_sheet_id, null);
    assert.equal(batch.capture_task_id, null);
    assert.equal(batch.executor_capture_task_id, null);
    const assets = (await pool.query('SELECT * FROM qianchuan_material_asset_snapshots WHERE batch_id=$1', [batch.id])).rows;
    assert.equal(assets.length, 1);
    assert.equal(Number(assets[0].spend), 25);
    assert.equal(Number(assets[0].revenue), 100);
    assert.ok(!JSON.stringify({ batch, assets }).includes('must-strip'));
    assert.ok(!JSON.stringify({ batch, assets }).includes('forged'));
    ok('actual registration/storage -> upload -> HTTP -> material SQL persistence and idempotency; stored stable scope overrides page fields');

    const authScope = { deviceId: device.id, credentialHash: hashBrowserSessionCredential(device.credential),
      connectionId: connections.qianchuan, accountId: accountIds[0], containerId: 'upload-container', sourceType: 'qianchuan' };
    const contexts = () => db.qianchuanMaterialRepository.listMaterialContextsByBusinessDate('2026-09-18', authScope);
    assert.deepEqual((await contexts()).map(row => Number(row.schedule_entry_id)), [schedules[0]]);
    for (const patch of [{ accountId: accountIds[1] }, { accountName: 'foreign' }, { profileId: 'compass_live_dashboard' }]) {
      const res = await request(app).post('/api/qianchuan-materials/import').set(proof).send({ ...materialInput, ...patch });
      assert.equal(res.status, 403);
    }
    await pool.query("UPDATE live_data_sheets SET status='not_started',occurrence_state='not_started' WHERE schedule_entry_id=$1", [schedules[0]]);
    assert.equal((await contexts()).length, 0);
    await assert.rejects(plugin.uploadFormalCapture(materialInput), { status: 404 });
    await pool.query("UPDATE live_data_sheets SET status='pending',occurrence_state='waiting' WHERE schedule_entry_id=$1", [schedules[0]]);
    ok('SQL excludes same-name foreign stable account and deleted schedules; wrong scope cannot override attribution');

    for (const state of ['pending', 'revoked']) {
      await pool.query('UPDATE browser_session_devices SET status=$2 WHERE id=$1', [device.id, state]);
      assert.equal((await contexts()).length, 0);
      const before = requests;
      await assert.rejects(plugin.uploadFormalCapture(materialInput), { status: 409 });
      assert.equal(requests, before + 1, 'no anonymous retry');
    }
    await pool.query("UPDATE browser_session_devices SET status='authorized' WHERE id=$1", [device.id]);
    for (const assignment of ["owner_device_id='foreign'", "container_id=NULL", "rebound_at=NULL"]) {
      await pool.query('UPDATE browser_session_connections SET ' + assignment + ' WHERE connection_id=$1', [connections.qianchuan]);
      assert.equal((await contexts()).length, 0);
      await assert.rejects(plugin.uploadFormalCapture(materialInput), { status: 403 });
      await pool.query("UPDATE browser_session_connections SET owner_device_id=$2,container_id='upload-container',rebound_at=NOW() WHERE connection_id=$1", [connections.qianchuan, device.id]);
    }
    assert.equal(Number((await pool.query('SELECT COUNT(*) FROM qianchuan_material_batches')).rows[0].count), 1);
    ok('revocation, pending, transfer and unlink reject both fresh upload and stale SQL scope; no extra batches');
    for (const headers of [{}, { ...proof, 'x-collector-device-credential': 'bad' }]) {
      const res = await request(app).post('/api/capture-lab/runs').set(headers)
        .attach('image', Buffer.from('not-image'), { filename: 'file.txt', contentType: 'text/plain' });
      assert.equal(res.status, 401, 'authentication precedes multipart format parsing');
    }
    const serialized = JSON.stringify((await pool.query('SELECT raw_payload,tabs FROM capture_lab_runs')).rows);
    assert.ok(!serialized.includes(device.credential));
    assert.ok(!serialized.includes(hashBrowserSessionCredential(device.credential)));
    ok('pre-multipart auth rejects malformed anonymous uploads; proof/hash never persisted');
    process.stdout.write(JSON.stringify({ status: 'passed', groups, database: 'local-isolated', installedPlugin: false }) + '\n');
  } finally { await pool.end(); }
}
if (require.main === module) main().catch(error => { process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
