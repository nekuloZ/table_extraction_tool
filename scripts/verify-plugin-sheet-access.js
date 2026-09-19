const assert = require('node:assert/strict');
const request = require('supertest');
const { createDatabase } = require('../src/db');
const { migrate } = require('../src/db/migrate');
const { assertGateConnectionString } = require('./postgres-gate-harness');
const { hashBrowserSessionCredential } = require('../src/domain/browser-session-device');
const { createBrowserSessionContainerService } = require('../src/services/browser-session-container-service');
const { createPluginSheetAccessRepository } = require('../src/db/repositories/plugin-sheet-access-repository');
const { createPluginSheetAccessService } = require('../src/services/plugin-sheet-access-service');
const { createPluginInputAdmissionService } = require('../src/services/plugin-input-admission-service');
const { createPluginSheetAccessRouter } = require('../src/routes/plugin-sheet-access');
const { createLiveDataSheetService } = require('../src/services/live-data-sheet-service');
const { createQianchuanDataSheetService } = require('../src/services/qianchuan-data-sheet-service');
const { createSheetInputVersioningService } = require('../src/services/sheet-input-versioning');
const { verifySheetInputToken, issueSheetInputToken } = require('../src/services/sheet-input-token');
const { LIVE_METRIC_REGISTRY } = require('../src/domain/live-metric-registry');
const { QIANCHUAN_METRIC_REGISTRY } = require('../src/domain/qianchuan-metric-registry');
const { createApp } = require('../src/app');
const { createEmployeeAuthRuntime } = require('../src/auth/employee-runtime');
const Locator = require('../extensions/qianchuan-material-capture/capture-tab-locator');
const Scope = require('../extensions/qianchuan-material-capture/live-dashboard-page-scope');
const Scheduler = require('../extensions/qianchuan-material-capture/capture-lab-scheduler-controller');
const Bridge = require('../extensions/qianchuan-material-capture/live-dashboard-bridge-controller');
const Plugin = require('../extensions/qianchuan-material-capture/plugin-sheet-access-client');
const { createPluginAccountTargetService } = require('../src/services/plugin-account-target-service');
const { createLiveDataSheetsRouter } = require('../src/routes/live-data-sheets');
const { createQianchuanDataSheetsRouter } = require('../src/routes/qianchuan-data-sheets');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const secret = 'isolated-plugin-sheet-gate-secret-only';
const device = { id: 'sheet-gate-device', credential: 'sheet-gate-proof' };
const now = () => new Date('2026-09-18T00:30:00Z');

async function main() {
  const db = createDatabase({ connectionString: assertGateConnectionString(process.env.POSTGRES_GATE_URL) });
  const pool = db.pool;
  let groups = 0;
  const ok = text => { groups++; process.stdout.write('PASS ' + text + '\n'); };
  try {
    await migrate(pool);
    for (const item of [device, { id: 'other', credential: 'other-proof' }]) {
      await pool.query("INSERT INTO browser_session_devices(id,label,credential_hash,status) VALUES($1,$1,$2,'authorized')",
        [item.id, hashBrowserSessionCredential(item.credential)]);
    }
    await pool.query("INSERT INTO browser_session_containers(id,label,mode) VALUES('sheet-container','fixture','isolated')");
    await pool.query("INSERT INTO browser_plugin_installations(id,container_id,device_id) VALUES('sheet-install','sheet-container',$1)", [device.id]);
    const accounts = [];
    for (const name of ['same', 'same-foreign']) accounts.push(Number((await pool.query(
      'INSERT INTO live_accounts(display_name,normalized_name) VALUES($1,$1) RETURNING id', [name])).rows[0].id));
    const connections = {};
    for (const source of ['compass', 'qianchuan']) {
      connections[source] = Number((await pool.query(`INSERT INTO browser_session_connections
        (source_type,room_name,account_name,container_id,owner_device_id,account_id,rebound_at)
        VALUES($1,'room','same','sheet-container',$2,$3,NOW()) RETURNING connection_id`,
        [source, device.id, accounts[0]])).rows[0].connection_id);
    }
    const sessions = createBrowserSessionContainerService({ repository: db.browserSessionContainerRepository });
    const inputService = createSheetInputVersioningService({
      repository: db.sheetInputVersionRepository, tokenSecret: secret,
      registries: { live: LIVE_METRIC_REGISTRY, qianchuan: QIANCHUAN_METRIC_REGISTRY },
    });
    const dependencies = { pool, browserSessionContainerService: sessions,
      inputVersionRepository: db.sheetInputVersionRepository, inputVersioningService: inputService,
      versionRepository: db.sheetMetricVersionRepository };
    const targetService = createPluginAccountTargetService({
      liveDataSheetRepository: db.liveDataSheetRepository, browserSessionContainerService: sessions,
      inputVersioningService: inputService, inputVersionRepository: db.sheetInputVersionRepository,
      captureContextRepository: db.pluginCaptureContextRepository, tokenSecret: secret,
    });
    const live = createLiveDataSheetService({ ...dependencies, repository: db.liveDataSheetRepository,
      pluginAccountTargetService: targetService });
    const qc = createQianchuanDataSheetService({ ...dependencies, repository: db.qianchuanDataSheetRepository,
      liveDataSheetRepository: db.liveDataSheetRepository });
    const repository = createPluginSheetAccessRepository(pool);
    const service = createPluginSheetAccessService({ repository, browserSessionContainerService: sessions,
      liveDataSheetService: live, qianchuanDataSheetService: qc, now });
    const config = { maxUploadBytes: 1024 * 1024, uploadRateLimit: 100 };
    const inputAdmission = createPluginInputAdmissionService({
      browserSessionContainerService: sessions,
    });
    let providerRequests = 0;
    const employeeRuntime = createEmployeeAuthRuntime({ pool, config: {
      enabled: true, appId: 'cli_test', appSecret: 'fixture-only', tenantKey: 'company',
      publicBaseUrl: 'https://workbench.example', allowHttp: false,
    }, fetchImpl: async () => { providerRequests++; throw new Error('fixture employee provider unavailable'); } });
    const app = createApp({ ...employeeRuntime, pluginSheetAccessRouter: createPluginSheetAccessRouter({ service }),
      liveDataSheetRouter: createLiveDataSheetsRouter({ service: live, config, inputAdmission }),
      qianchuanDataSheetRouter: createQianchuanDataSheetsRouter({ service: qc, config, inputAdmission }) });
    const prefix = '/api/plugin-sheet-access/';
    const proof = { deviceId: device.id, deviceCredential: device.credential };
    const post = (action, input) => request(app).post(prefix + action).send(input);
    const sent = [];
    const requestJson = async (path, options) => {
        assert.ok(path.startsWith(prefix) || [
          '/api/live-data-sheets/plugin-targets/resolve', '/api/live-data-sheets/input-submissions',
          '/api/qianchuan-data-sheets/input-submissions',
        ].includes(path), 'unexpected employee or fallback API');
        assert.equal(options.method, 'POST');
        sent.push(path);
        const response = await request(app).post(path).set('Cookie', 'wb_employee_session=expired')
          .set(options.headers || {}).send(options.body);
        if (path.startsWith(prefix)) {
          assert.equal(response.headers['cache-control'], 'no-store');
          assert.ok(!response.text.includes(device.credential));
        }
        if (response.status >= 400) throw Object.assign(new Error(response.body.error), { status: response.status });
        return response.body.data;
    };
    const plugin = Plugin.create({ resolveBrowserSessionWorkstation: async () => device, requestJson,
    });
    await request(app).get('/api/live-data-sheets').expect(401);
    await request(app).get('/api/qianchuan-data-sheets').expect(401);
    async function seed(accountId, date = '2026-09-18', existingSchedule = null, segmentNo = 1) {
      const scheduleId = existingSchedule || Number((await pool.query(`INSERT INTO schedule_entries
        (schedule_date,room_id,room_name_snapshot,room_name,account_name,start_minute,end_minute,host_names)
        VALUES($1,$2,'room','room','same',1380,1500,'["host"]') RETURNING id`, [date, accountId === accounts[0] ? 1 : 2])).rows[0].id);
      const row = (await pool.query(`INSERT INTO live_data_sheets
        (schedule_entry_id,segment_no,business_date,room_id,room_name_snapshot,room_name,host_name,account_name,
         start_minute,end_minute,account_id,raw_metrics)
        VALUES($1,$2,$3,1,'room','room','host','same',1380,1500,$4,'{"private":42}') RETURNING *`,
        [scheduleId, segmentNo, date, accountId])).rows[0];
      const child = await db.qianchuanDataSheetRepository.createFromSchedule({ ...row, live_data_sheet_id: row.id });
      return { live: Number(row.id), qianchuan: Number(child.id), scheduleId, date };
    }
    const today = await seed(accounts[0]);
    const yesterday = await seed(accounts[0], '2026-09-17');
    const old = await seed(accounts[0], '2020-01-01');
    const foreign = await seed(accounts[1]);
    const beforeLeases = (await pool.query('SELECT * FROM browser_session_connection_leases_v2')).rows;
    for (const source of ['compass', 'qianchuan']) {
      const profileId = source === 'compass' ? 'compass_live_dashboard' : 'qianchuan_dashboard';
      const type = source === 'compass' ? 'live' : 'qianchuan';
      const scope = { profileId, accountId: accounts[0] };
      const recent = await plugin.recent(scope);
      assert.deepEqual(recent.businessDates, ['2026-09-17', '2026-09-18']);
      assert.deepEqual(recent.sheets.map(s => s.id), [yesterday[type], today[type]]);
      for (const sheet of recent.sheets) {
        assert.equal(sheet.accountId, accounts[0]);
        assert.equal(sheet.raw_metrics, undefined);
        assert.equal(sheet.metrics, undefined);
        assert.equal(sheet.inputVersions, undefined);
        assert.equal(sheet.private, undefined);
      }
      assert.equal((await plugin.sheet({ ...scope, sheetId: old[type] })).id, old[type]);
      await assert.rejects(plugin.sheet({ ...scope, sheetId: foreign[type] }), { status: 404 });
      assert.equal((await plugin.forSchedule({ ...scope, scheduleEntryId: today.scheduleId })).id, today[type]);
      await assert.rejects(plugin.forSchedule({ ...scope, scheduleEntryId: foreign.scheduleId }), { status: 404 });
      await assert.rejects(plugin.recent({ profileId, accountId: accounts[1], roomName: 'room', accountName: 'same' }), { status: 403 });
    }
    assert.deepEqual((await plugin.schedules()).map(s => s.id), [yesterday.scheduleId, today.scheduleId]);
    assert.deepEqual((await pool.query('SELECT * FROM browser_session_connection_leases_v2')).rows, beforeLeases);
    ok('actual plugin -> HTTP -> both SQL domains: scoped dates, cross-day, explicit old ID, slim DTO and no lease writes');

    for (const bad of [{}, { ...proof, deviceCredential: 'bad' },
      { deviceId: 'other', deviceCredential: device.credential }]) {
      for (const action of ['recent', 'schedules', 'sheet', 'operation', 'for-schedule']) {
        const res = await post(action, { ...bad, profileId: 'compass_live_dashboard',
          accountId: accounts[0], sheetId: today.live, scheduleEntryId: today.scheduleId });
        assert.ok(res.status >= 400 && res.status < 500);
      }
    }
    for (const status of ['revoked', 'pending']) {
      await pool.query('UPDATE browser_session_devices SET status=$2 WHERE id=$1', [device.id, status]);
      await assert.rejects(plugin.schedules(), { status: 409 });
    }
    await pool.query("UPDATE browser_session_devices SET status='authorized' WHERE id=$1", [device.id]);
    ok('missing, forged, cross-device, pending and revoked proof rejected across every access action');

    const context = source => ({ installationId: 'sheet-install', deviceCredential: device.credential,
      containerId: 'sheet-container', sourceType: source, connectionId: connections[source],
      accountId: accounts[0], roomName: 'room', accountName: 'same' });
    for (const source of ['compass', 'qianchuan']) {
      const profileId = source === 'compass' ? 'compass_live_dashboard' : 'qianchuan_dashboard';
      const type = source === 'compass' ? 'live' : 'qianchuan';
      const input = { profileId, connectionId: connections[source], sheetId: today[type], captureContext: context(source) };
      await assert.rejects(plugin.operation(input), { status: 409 });
      await sessions.acquireConnectionLease(context(source));
      const operation = await plugin.operation(input);
      const token = verifySheetInputToken(operation.token, { secret });
      assert.equal(token.sheetId, today[type]);
      assert.equal(token.sheetType, type);
      assert.equal(token.baseRevision, operation.baseRevision);
      await assert.rejects(plugin.operation({ ...input, sheetId: foreign[type] }), { status: 404 });
      await assert.rejects(plugin.operation({ ...input, captureContext: context(source === 'compass' ? 'qianchuan' : 'compass') }), { status: 403 });
    }
    assert.equal(Number((await pool.query('SELECT COUNT(*) FROM sheet_input_versions')).rows[0].count), 0);
    ok('real domain token issuance requires owned active lease, remains single-target and does not create inputs');

    const countInputs = async () => Number((await pool.query('SELECT COUNT(*) FROM sheet_input_versions')).rows[0].count);
    for (const source of ['compass', 'qianchuan']) {
      const type = source === 'compass' ? 'live' : 'qianchuan';
      const schema = (type === 'live' ? LIVE_METRIC_REGISTRY : QIANCHUAN_METRIC_REGISTRY).schemaVersion;
      const upload = (body, headers) => request(app).post('/api/' + type + '-data-sheets/input-submissions')
        .set(headers).send(body);
      const headers = await plugin.uploadHeaders();
      const body = {
        submissionKey: 'admission-' + type, inputSchemaVersion: schema, basePatch: {},
        rawPayload: { capture: { captureContext: context(source) } },
        sourceMetadata: { pluginVersion: 'isolated-gate', executionContext: { captureContext: context(source) } },
        evidence: [{ inlinePayload: true, contentSha256: 'a'.repeat(64) }],
      };
      const signed = (sheetId, options = {}, submissionKey = body.submissionKey) => issueSheetInputToken({
        sheetType: type, sheetId, baseRevision: 1, submissionKey, inputSchemaVersion: schema,
      }, { secret, ...options });
      const before = await countInputs();
      for (const invalidHeaders of [{}, { ...headers, 'x-collector-device-credential': 'wrong' },
        { ...headers, 'x-collector-device-id': 'other' }]) {
        const res = await upload(body, invalidHeaders);
        assert.ok(res.status >= 400 && res.status < 500);
      }
      await pool.query("UPDATE browser_session_devices SET status='revoked' WHERE id=$1", [device.id]);
      assert.ok((await upload(body, headers)).status >= 400);
      await pool.query("UPDATE browser_session_devices SET status='authorized' WHERE id=$1", [device.id]);
      assert.equal(await countInputs(), before, 'denied requests must not persist even unresolved inputs');

      // No connection or account is required to receive an unresolved candidate.
      const unresolved = { ...body, rawPayload: { fixture: true }, sourceMetadata: { pluginVersion: 'isolated-gate' } };
      for (const [index, token] of [undefined, 'malformed', signed(today[type], { now: () => 1000, ttlMs: 1000 })].entries()) {
        // Distinct keys prevent deduplication from hiding writes; the expired token is never used to resolve a target.
        const res = await upload({ ...unresolved, submissionKey: body.submissionKey + '-' + index,
          operationToken: token, sheetId: foreign[type] }, headers).expect(202);
        assert.equal(res.body.data.code, 'SHEET_INPUT_TARGET_UNRESOLVED');
      }
      assert.equal(await countInputs(), before + 3);
      const roots = (await pool.query("SELECT live_data_sheet_id,qianchuan_data_sheet_id,raw_payload,source_metadata FROM sheet_input_versions WHERE submission_key LIKE $1",
        [body.submissionKey + '-%'])).rows;
      assert.equal(roots.length, 3);
      assert.ok(roots.every(row => row.live_data_sheet_id === null && row.qianchuan_data_sheet_id === null));
      assert.ok(!JSON.stringify(roots).includes(device.credential), 'device proof must not be stored in candidates');
      const table = type === 'live' ? 'live_data_sheets' : 'qianchuan_data_sheets';
      await pool.query('UPDATE ' + table + ' SET revision=2 WHERE id=$1', [today[type]]);
      const conflict = await upload({ ...body, operationToken: signed(today[type]) }, headers).expect(202);
      assert.equal(conflict.body.data.code, 'SHEET_INPUT_REVISION_CONFLICT');
      assert.equal(await countInputs(), before + 4, 'authorized stale revision keeps original candidate behavior');
      const conflictRows = (await pool.query('SELECT * FROM sheet_input_versions WHERE submission_key=$1', [body.submissionKey])).rows;
      assert.equal(conflictRows.length, 1);
      assert.equal(Number(conflictRows[0][type === 'live' ? 'live_data_sheet_id' : 'qianchuan_data_sheet_id']), today[type]);
      assert.ok(!JSON.stringify(conflictRows).includes(device.credential));

      // A valid device is not permission to adopt mismatched data. Exercise the
      // original source/ownership/lease validation, not the removed admission queries.
      const snapshot = (await pool.query('SELECT raw_metrics FROM ' + table + ' WHERE id=$1', [today[type]])).rows[0];
      for (const [index, patch] of [{ sourceType: 'foreign' }, { installationId: 'missing-install' }].entries()) {
        const wrongContext = structuredClone(body);
        Object.assign(wrongContext.sourceMetadata.executionContext.captureContext, patch);
        const submissionKey = body.submissionKey + '-source-' + index;
        const result = await upload({ ...wrongContext, submissionKey, operationToken: signed(today[type], {}, submissionKey),
          rawPayload: { ...wrongContext.rawPayload, variant: index } }, headers).expect(202);
        assert.equal(result.body.data.code, 'SHEET_INPUT_SOURCE_UNVERIFIED');
        assert.notEqual(result.body.data.accepted, true);
      }
      await pool.query("UPDATE browser_session_connections SET owner_device_id='other' WHERE connection_id=$1", [connections[source]]);
      const transferKey = body.submissionKey + '-transfer';
      const transferred = await upload({ ...body, submissionKey: transferKey, operationToken: signed(today[type], {}, transferKey), rawPayload: { variant: 'transfer' } }, headers).expect(202);
      assert.equal(transferred.body.data.code, 'SHEET_INPUT_SOURCE_UNVERIFIED');
      await pool.query('UPDATE browser_session_connections SET owner_device_id=$2 WHERE connection_id=$1', [connections[source], device.id]);
      await pool.query('UPDATE browser_session_connection_leases_v2 SET expires_at=NOW() - INTERVAL \'1 minute\' WHERE connection_id=$1', [connections[source]]);
      const noLeaseKey = body.submissionKey + '-no-lease';
      const noLease = await upload({ ...body, submissionKey: noLeaseKey, operationToken: signed(today[type], {}, noLeaseKey), rawPayload: { variant: 'no-lease' } }, headers).expect(202);
      assert.equal(noLease.body.data.code, 'SHEET_INPUT_SOURCE_UNVERIFIED');
      await sessions.acquireConnectionLease(context(source));
      assert.deepEqual((await pool.query('SELECT raw_metrics FROM ' + table + ' WHERE id=$1', [today[type]])).rows[0], snapshot);

      // Distinct target names make this a true mismatch under the existing domain
      // rule, which intentionally retains the historical name fallback.
      await pool.query("UPDATE " + table + " SET account_name='foreign-target' WHERE id=$1", [foreign[type]]);
      const foreignBefore = (await pool.query('SELECT raw_metrics FROM ' + table + ' WHERE id=$1', [foreign[type]])).rows[0];
      const wrongTargetKey = body.submissionKey + '-wrong-target';
      const wrongTarget = await upload({ ...body, submissionKey: wrongTargetKey, operationToken: signed(foreign[type], {}, wrongTargetKey), rawPayload: { variant: 'wrong-target' } }, headers).expect(202);
      assert.equal(wrongTarget.body.data.code, 'SHEET_INPUT_SOURCE_UNVERIFIED');
      assert.deepEqual((await pool.query('SELECT raw_metrics FROM ' + table + ' WHERE id=$1', [foreign[type]])).rows[0], foreignBefore);
    }
    ok('both upload routes: device-only admission rejects unauthorized writes; original source/target/lease guards prevent adoption; unresolved and revision candidates retained');

    // Load actual orchestration script with a controlled clock; only external page data/storage are fixtures.
    let clockMs = Date.parse('2026-09-17T17:02:00Z');
    class FixtureDate extends Date {
      constructor(...args) { super(...(args.length ? args : [clockMs])); }
      static now() { return clockMs; }
    }
    const sandbox = { Date: FixtureDate, TextEncoder, crypto: globalThis.crypto };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,
      '../extensions/qianchuan-material-capture/live-dashboard-submission.js'), 'utf8'), sandbox);
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,
      '../extensions/qianchuan-material-capture/live-dashboard-auto-submission-controller.js'), 'utf8'), sandbox);
    for (const source of ['compass', 'qianchuan']) {
      clockMs = Date.parse('2026-09-17T17:02:00Z');
      const profileId = source === 'compass' ? 'compass_live_dashboard' : 'qianchuan_dashboard';
      const type = source === 'compass' ? 'live' : 'qianchuan';
      const pageBase = source === 'compass' ? 'https://compass.jinritemai.com/screen/live/talent'
        : 'https://qianchuan.jinritemai.com/board-next';
      const pageUrl = pageBase + '?live_room_id=bound-room&anchorId=bound-anchor&aavid=bound-advertiser';
      const profile = { id: profileId, label: source, defaultTabs: [],
        tabUrlPatterns: [pageBase + '*'], isValidUrl: url => String(url || '').startsWith(pageBase + '?'),
        sameTargetUrl: source === 'compass' ? Scope.sameCompassLiveDashboardUrl : Scope.sameQianchuanDashboardUrl };
      const executor = { id: 'gate-' + source, profileId, accountId: accounts[0], connectionId: connections[source],
        roomName: 'room', accountName: 'same', pageUrl, tabId: 99 };
      const local = {};
      const stages = [];
      const tabs = [{ id: 1, url: pageUrl.replace('bound-room', 'other-room').replace('bound-anchor', 'other-anchor') },
        { id: 2, url: pageUrl + '&from_page=fixture' }];
      const chrome = { tabs: { get: async id => tabs.find(tab => tab.id === id) || null }, storage: { local: {
        async get(keys) { return Object.fromEntries(keys.map(key => [key, structuredClone(local[key])])); },
        async set(values) { Object.assign(local, structuredClone(values)); },
      } } };
      const scheduler = Scheduler.create({ chrome, captureProfile: () => profile,
        autoFollowProfileIds: new Set([profileId]), captureLabExecutorsKey: 'executors', captureLabConfigKey: 'legacy' });
      await scheduler.saveCaptureLabExecutors([executor]);
      const locator = Locator.create({ chrome, captureProfile: () => profile,
        normalizeFollowMode: scheduler.normalizeFollowMode, queryTabs: async () => tabs,
        sendTabMessage: async () => { throw new Error('display-name matching must not run'); },
        isReceiverMissingError: () => false, withTimeout: async promise => promise });
      // Execute the actual background persistence function with actual scheduler/storage contracts.
      // Extract only this entry point so MV3 startup does not schedule unrelated jobs in the SQL gate.
      const background = fs.readFileSync(path.join(__dirname, '../extensions/qianchuan-material-capture/background.js'), 'utf8');
      const persistSource = background.match(/async function persistCaptureRuntimeTarget\([^]*?\n\}/)?.[0];
      assert.ok(persistSource, 'background persistence entry point not found');
      const persistCaptureRuntimeTarget = vm.runInNewContext(persistSource + '\n;persistCaptureRuntimeTarget', {
        ...scheduler, Date: FixtureDate,
      });
      const bridge = Bridge.create({ captureProfile: () => profile });
      const state = { tabId: 99, lastSeenAt: new FixtureDate().toISOString(), snapshot: {
        page: { url: pageUrl },
        capturedAt: new FixtureDate().toISOString(), completeness: { readyForStructuredImport: true },
        metrics: source === 'compass' ? { liveRevenue: { value: 100 } } : { qianchuanSpend: { value: 100 } },
      } };
      let loseUploadResponse = false;
      const postedBodies = [];
      const controller = sandbox.LiveDashboardAutoSubmissionController.create({
        chrome,
        LiveDashboardSubmission: sandbox.LiveDashboardSubmission, autoFollowProfileIds: new Set([profileId]),
        autoUploadPoliciesKey: 'policies', autoUploadSchemaVersion: 1,
        autoUploadRecordsKey: 'records', autoUploadRecordsSchemaVersion: 2,
        submissionsKey: 'submissions', submissionAttemptsKey: 'attempts', finalizeLastRunKey: 'finalize',
        getCaptureLabExecutors: scheduler.getCaptureLabExecutors,
        pluginSheetAccess: plugin,
        listRecentDataSheetsForScope: input => plugin.recent(input),
        getLiveDashboardBridgeStates: async () => ({ current: state }),
        findLiveDashboardState: bridge.liveDashboardStateForExecutor,
        captureExecutorQueueState: () => ({}),
        getLiveDashboardDataSources: () => sessions.listConnectionsForDevice(proof),
        liveDashboardSourceTypeForProfile: () => source,
        claimLiveDashboardConnection: async () => {
          await sessions.acquireConnectionLease(context(source)); return { captureContext: context(source) };
        },
        browserExtensionVersion: () => 'isolated-gate',
        errorWithFailureNode: (error, failureNode) => Object.assign(error, { failureNode }),
        classifyBrowserSessionError: () => 'unknown', browserSessionErrorMessage: error => error.message,
        requestJson: async (route, options) => {
          const result = await requestJson(route, options);
          if (route.endsWith('/input-submissions')) {
            assert.deepEqual(options.headers, await plugin.uploadHeaders());
            postedBodies.push(structuredClone(options.body));
            if (loseUploadResponse) {
              loseUploadResponse = false;
              throw Object.assign(new Error('fixture upload response lost after persistence'), { status: 503 });
            }
          }
          return result;
        },
        listTodayScheduleEntries: () => plugin.schedules(),
        resolveCaptureLabTab: locator.resolveCaptureLabTab, captureLabResolutionError: locator.captureLabResolutionError,
        persistCaptureRuntimeTarget,
        refreshCaptureTab: async tab => { assert.equal(tab.id, 2); stages.push('refresh'); return tab; },
        ensureContentScript: async tab => { assert.equal(tab.id, 2); stages.push('inject'); },
        sendTabMessage: async (tabId, message) => {
          assert.equal(tabId, 2);
          assert.equal(message.type, 'LIVE_DASHBOARD_PREPARE_FINAL_SNAPSHOT');
          state.tabId = tabId;
          state.snapshot.page.url = tabs.find(tab => tab.id === tabId).url;
          stages.push('snapshot');
          return { ok: true };
        },
      });
      const manual = await controller.submitCurrentLiveDashboard({ executorInstanceId: executor.id, dataSheetId: old[type] });
      assert.equal(manual.sheetId, old[type]);
      assert.ok(['submitted', 'pending', 'protected'].includes(manual.status), manual.status);
      // A missing binding stops before page work and cannot write another sheet.
      const beforeMissing = await countInputs();
      const boundTab = tabs.pop();
      await controller.executeLiveDashboardFinalizeRun();
      assert.equal(await countInputs(), beforeMissing);
      assert.deepEqual(stages, []);
      assert.ok(Object.values(local.records?.records || {}).some(record =>
        record.sheetId === yesterday[type] && record.failureNode === 'find_dashboard_page'));
      tabs.push(boundTab);
      clockMs += 10 * 60 * 1000;
      state.lastSeenAt = state.snapshot.capturedAt = new FixtureDate().toISOString();
      // Missing-page failures require an explicit retry; the scheduler must not restart them on its own.
      loseUploadResponse = true;
      await assert.rejects(controller.retryLiveDashboardAutoUpload({ executorInstanceId: executor.id }),
        /fixture upload response lost after persistence/);
      const records = Object.values(local.records?.records || {});
      assert.ok(records.some(record => record.sheetId === yesterday[type] && record.failureNode === 'upload_data_sheet'),
        JSON.stringify(records.map(record => ({ sheetId: record.sheetId, failureNode: record.failureNode }))));
      assert.deepEqual(stages, ['refresh', 'inject', 'snapshot']);
      assert.equal((await scheduler.getCaptureLabExecutors())[0].runtimeTarget.tabId, 2);
      clockMs += 10 * 60 * 1000;
      state.lastSeenAt = state.snapshot.capturedAt = new FixtureDate().toISOString();
      const retried = await controller.retryLiveDashboardAutoUpload({ executorInstanceId: executor.id });
      assert.equal(retried.sheetId, yesterday[type]);
      assert.equal(postedBodies.length, 3, 'manual, automatic and one replay');
      assert.deepEqual(postedBodies[2], postedBodies[1], 'retry sends the exact persisted request');
      assert.deepEqual(stages, ['refresh', 'inject', 'snapshot'], 'receipt loss never recaptures the page');
      assert.ok(!JSON.stringify(local.records).includes(device.credential), 'replay storage excludes device proof');
      const rows = (await pool.query(`SELECT COALESCE(live_data_sheet_id,qianchuan_data_sheet_id) AS sheet_id,
        base_patch, source_metadata, raw_payload FROM sheet_input_versions WHERE sheet_type=$1`, [type])).rows;
      for (const sheetId of [old[type], yesterday[type]]) {
        const saved = rows.filter(row => Number(row.sheet_id) === sheetId);
        assert.equal(saved.length, 1, 'manual/retry input persists once against its original sheet');
        const value = saved[0].base_patch[source === 'compass' ? 'liveRevenue' : 'qianchuanSpend'];
        assert.equal(typeof value === 'object' ? value.value : value, 100);
        assert.ok(!JSON.stringify(saved[0]).includes(device.credential), 'device proof must not persist in source data');
      }
    }
    assert.equal(providerRequests, 0, 'device collection must never depend on Feishu availability');
    ok('actual bound locator/background persistence/bridge/manual/automatic/retry/client -> employee-gated HTTP -> domain -> PostgreSQL for both sources');

    for (const change of [
      "owner_device_id='other'", "account_id=NULL", "rebound_at=NULL",
      "lifecycle_state='migration_pending_rebind'", "container_id=NULL",
    ]) {
      await pool.query('UPDATE browser_session_connections SET ' + change + ' WHERE connection_id=$1', [connections.compass]);
      await assert.rejects(plugin.sheet({ profileId: 'compass_live_dashboard', accountId: accounts[0], sheetId: today.live }), { status: 403 });
      await pool.query(`UPDATE browser_session_connections SET owner_device_id=$2, account_id=$3,
        rebound_at=NOW(),lifecycle_state='active',container_id='sheet-container' WHERE connection_id=$1`,
        [connections.compass, device.id, accounts[0]]);
    }
    const auth = { deviceId: device.id, credentialHash: hashBrowserSessionCredential(device.credential) };
    const row = (await repository.connections(auth)).find(c => c.source_type === 'compass');
    const staleScope = { ...auth, sourceType: 'compass', connectionId: Number(row.connection_id),
      accountId: Number(row.account_id), containerId: row.container_id };
    await pool.query("UPDATE browser_session_connections SET owner_device_id='other' WHERE connection_id=$1", [connections.compass]);
    assert.deepEqual(await repository.sheets(staleScope, { sheetId: today.live }), []);
    await pool.query('UPDATE browser_session_connections SET owner_device_id=$2 WHERE connection_id=$1', [connections.compass, device.id]);
    ok('unlink, transfer, migration and missing stable identity denied; SQL rejects stale authorization scope');

    await seed(accounts[0], '2026-09-18', today.scheduleId, 2);
    for (const profileId of ['compass_live_dashboard', 'qianchuan_dashboard']) {
      await assert.rejects(plugin.forSchedule({ profileId, accountId: accounts[0], scheduleEntryId: today.scheduleId }), { status: 409 });
    }
    await pool.query("UPDATE live_data_sheets SET status='not_started',occurrence_state='not_started' WHERE id=$1", [yesterday.live]);
    for (const [profileId, sheetId] of [['compass_live_dashboard', yesterday.live], ['qianchuan_dashboard', yesterday.qianchuan]]) {
      await assert.rejects(plugin.sheet({ profileId, accountId: accounts[0], sheetId }), { status: 409 });
      assert.ok(!(await plugin.recent({ profileId, accountId: accounts[0] })).sheets.some(s => s.id === sheetId));
    }
    await pool.query('UPDATE qianchuan_data_sheets SET live_data_sheet_id=NULL WHERE id=$1', [old.qianchuan]);
    await assert.rejects(plugin.sheet({ profileId: 'qianchuan_dashboard', accountId: accounts[0], sheetId: old.qianchuan }), { status: 404 });
    ok('multiple actual segments rejected, deleted parent blocks both domains, orphan child excluded');
    process.stdout.write(JSON.stringify({ status: 'passed', groups, database: 'local-isolated', realInstalledPlugin: false }) + '\n');
  } finally { await pool.end(); }
}
if (require.main === module) main().catch(error => {
  process.stderr.write((error.stack || String(error)) + '\n'); process.exitCode = 1;
});
