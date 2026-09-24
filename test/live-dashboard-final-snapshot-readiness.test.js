const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer-core');
const BridgeController = require('../extensions/qianchuan-material-capture/live-dashboard-bridge-controller');
const PageScope = require('../extensions/qianchuan-material-capture/live-dashboard-page-scope');
const vm = require('node:vm');
const SheetAccess = require('../extensions/qianchuan-material-capture/plugin-sheet-access-client');
const extension = process.env.PROFILE_EXTENSION_DIR
  ? path.resolve(process.env.PROFILE_EXTENSION_DIR)
  : path.resolve(__dirname, '../extensions/qianchuan-material-capture');
const manifest = JSON.parse(fs.readFileSync(path.join(extension, 'manifest.json'), 'utf8'));
const pageUrl = 'https://compass.jinritemai.com/screen/live/talent?live_room_id=fixture-room';
const html = `<!doctype html><html><head><title>直播大屏</title></head><body>
<div>直播间成交金额</div><div>6792</div><div>成交人数</div><div>20</div>
<div>成交件数</div><div>24</div><div>退款金额</div><div>276</div>
<div>千川消耗</div><div>1082.49</div><div>累计观看人数</div><div>16000</div>
<div>曝光次数</div><div>94800</div><div>实时在线人数</div><div>20</div></body></html>`;

// Only browser APIs, remote responses and platform DOM are fixtures. All actual
// manifest scripts and the real background bridge controller execute unchanged.
async function fixture(browser, options = {}) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setRequestInterception(true);
  page.on('request', req => req.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: html }));
  const executor = { id: 'executor-7', profileId: 'compass_live_dashboard', accountId: 7,
    connectionId: 47, roomName: '水泵直播间', accountName: '水泵小号', pageUrl,
    runtimeTarget: { tabId: 7, pageUrl } };
  const source = { id: 'connection:47', connectionId: 47, sourceType: 'compass',
    accountId: 7, roomName: executor.roomName, accountName: executor.accountName,
    bindingStatus: 'bound', sessionContainerId: 'fixture-session' };
  const storage = {}, uploads = [];
  const bridge = BridgeController.create({
    bridgeStateKey: 'states', bridgeUploadIntervalMs: 30000,
    chrome: { storage: { local: { get: async () => storage,
      set: async value => Object.assign(storage, value) } } },
    getCaptureLabExecutors: async () => [executor],
    captureProfile: () => ({ sameTargetUrl: PageScope.sameCompassLiveDashboardUrl }),
    normalizeCaptureLabExecutor: value => value, saveCaptureLabExecutors: async () => {},
    uploadLabRun: async payload => { uploads.push(payload); },
  });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let sourceCalls = 0;
  await page.exposeFunction('fixtureMessage', async message => {
    if (message.type === 'EXECUTOR_STATUS') return { ok: true, captureLabExecutors: [executor],
      scheduleRooms: [], liveAccounts: [{ id: 7, displayName: '水泵小号' }] };
    if (message.type === 'LIVE_DASHBOARD_SOURCES_GET') {
      sourceCalls += 1;
      const callIndex = sourceCalls;
      await gate;
      await options.afterSourceGate?.(callIndex);
      if (options.bindingError) return { ok: false, error: '设备连接读取暂时失败' };
      return { ok: true, data: options.unbound ? [] : [source] };
    }
    if (message.type === 'LIVE_DASHBOARD_SCHEDULES_GET') return { ok: true, data: [] };
    if (message.type === 'BROWSER_SESSION_LAUNCHER_STATUS') return { ok: true, data: {
      available: true, context: { containerId: 'fixture-session' }, containers: [],
    } };
    if (message.type === 'LIVE_DASHBOARD_DATA_SHEETS_GET') return { ok: true, data: { sheets: [] } };
    if (message.type === 'LIVE_DASHBOARD_STATE_SYNC') return { ok: true,
      data: await bridge.syncLiveDashboardBridgeState(message.payload, { tab: { id: 7, url: page.url() } }) };
    return { ok: true, data: {} };
  });
  await page.goto(options.wrongPage ? pageUrl.replace('fixture-room', 'other-room') : pageUrl);
  async function installBrowserApi() { await page.evaluate(version => {
    const local = {}, listeners = new Set();
    window.fixtureDispatch = message => new Promise(resolve => {
      for (const listener of listeners) listener(message, {}, resolve);
    });
    window.chrome = { runtime: { id: 'snapshot-readiness-fixture', getManifest: () => ({ version }),
      onMessage: { addListener: fn => listeners.add(fn), removeListener: fn => listeners.delete(fn) },
      sendMessage: (message, callback) => window.fixtureMessage(message).then(callback),
    }, storage: { local: { get: async () => ({ ...local }),
      set: async data => Object.assign(local, data), remove: async key => { delete local[key]; } } } };
  }, manifest.version); }
  async function inject() {
  for (const file of manifest.content_scripts.at(-1).js) {
    await page.addScriptTag({ path: path.join(extension, file) });
  }
  await page.waitForFunction(() => window.__jarvisContentScriptInitialization?.status === 'ready');
  }
  await installBrowserApi();
  await inject();
  return { page, errors, uploads, sourceCalls: () => sourceCalls, release,
    executor, source, bridge, storage, inject,
    reload: async () => { await page.reload(); await installBrowserApi(); return { id: 7, url: page.url() }; },
  };
}

function automaticController(f, options = {}) {
  let clock = Date.now();
  class ClockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [clock])); }
    static now() { return clock; }
  }
  const sandbox = { Date: ClockDate, TextEncoder, crypto: globalThis.crypto };
  for (const file of ['live-dashboard-submission.js', 'live-dashboard-auto-submission-controller.js']) {
    vm.runInNewContext(fs.readFileSync(path.join(extension, file), 'utf8'), sandbox);
  }
  const shanghai = new Date(clock + 8 * 3600000);
  const previousDate = new Date(shanghai.getTime() - 86400000).toISOString().slice(0, 10);
  // Yesterday's cross-day sheet ending one minute ago; deterministic even near midnight.
  const endMinute = 1440 + shanghai.getUTCHours() * 60 + shanghai.getUTCMinutes() - 1;
  const sheet = { id: 71, accountId: 7, revision: 3, businessDate: previousDate,
    startMinute: endMinute - 60, endMinute, status: 'pending' };
  const local = {}, requests = [];
  let refreshes = 0, loseAck = Boolean(options.loseAck);
  const chrome = { storage: { local: {
    get: async keys => structuredClone(Object.fromEntries(keys.map(key => [key, local[key]]))),
    set: async data => Object.assign(local, structuredClone(data)),
  } } };
  const proof = { id: 'fixture-device', credential: 'fixture-device-proof' };
  const requestJson = async (route, request = {}) => {
    requests.push({ route, ...structuredClone(request) });
    if (route.endsWith('/plugin-targets/resolve')) return { rollout: { enabled: true }, status: 'auto_targeted', target: {
      ...sheet, sheetId: sheet.id, operationToken: 'fixture-token', selectionToken: 'fixture-selection',
      submissionKey: request.body.captureId, inputSchemaVersion: 'live-v1',
    } };
    if (route.endsWith('/plugin-targets/smoke')) return {};
    if (route.endsWith('/input-submissions')) {
      assert.deepEqual(request.headers, { 'x-collector-device-id': proof.id, 'x-collector-device-credential': proof.credential });
      assert.ok(!JSON.stringify(local).includes(proof.credential));
      if (loseAck) { loseAck = false; throw Object.assign(new Error('fixture lost acknowledgement'), { status: 503 }); }
      return { sheet: { id: sheet.id, status: 'needs_review' } };
    }
    throw new Error('unexpected fixture HTTP route: ' + route);
  };
  const controller = sandbox.LiveDashboardAutoSubmissionController.create({
    chrome, LiveDashboardSubmission: sandbox.LiveDashboardSubmission,
    autoFollowProfileIds: new Set(['compass_live_dashboard']),
    autoUploadPoliciesKey: 'policies', autoUploadSchemaVersion: 1,
    autoUploadRecordsKey: 'records', autoUploadRecordsSchemaVersion: 2,
    submissionsKey: 'submissions', submissionAttemptsKey: 'attempts', finalizeLastRunKey: 'final',
    getCaptureLabExecutors: async () => [f.executor],
    listRecentDataSheetsForScope: async () => ({ sheets: [sheet] }),
    getLiveDashboardBridgeStates: f.bridge.getLiveDashboardBridgeStates,
    findLiveDashboardState: f.bridge.liveDashboardStateForExecutor,
    captureExecutorQueueState: () => ({}), getLiveDashboardDataSources: async () => [f.source],
    liveDashboardSourceTypeForProfile: () => 'compass',
    claimLiveDashboardConnection: async () => ({ captureContext: {
      installationId: 'fixture-install', connectionId: 47, accountId: 7,
      sourceType: 'compass', deviceCredential: proof.credential,
    } }),
    classifyBrowserSessionError: () => 'unknown', browserExtensionVersion: () => manifest.version,
    errorWithFailureNode: (error, failureNode) => Object.assign(error, { failureNode }),
    resolveCaptureLabTab: async () => ({ tab: { id: 7, url: pageUrl }, matchMode: 'bound' }),
    persistCaptureRuntimeTarget: async executor => executor,
    refreshCaptureTab: async () => { refreshes++; return f.reload(); },
    ensureContentScript: f.inject,
    sendTabMessage: async (_id, message) => {
      setTimeout(f.release, 200); // The actual final request races slow binding after reload.
      return f.page.evaluate(message => window.fixtureDispatch(message), message);
    },
    registerBrowserSessionInstallation: async () => ({ installationId: 'fixture-install' }),
    requestBrowserSessionJson: async () => ({}), requestJson,
    pluginSheetAccess: SheetAccess.create({ resolveBrowserSessionWorkstation: async () => proof, requestJson }),
  });
  return { controller, requests, local, refreshes: () => refreshes,
    advance: () => { clock += 60000; } };
}

test('final snapshot waits for actual content binding after refresh', async t => {
  const defaultBrowser = process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    : process.platform === 'win32'
      ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
      : '/usr/bin/google-chrome';
  const executablePath = process.env.PROFILE_TEST_BROWSER || defaultBrowser;
  if (!fs.existsSync(executablePath)) {
    t.skip(`Chrome not found at ${executablePath}; set PROFILE_TEST_BROWSER to run this regression`);
    return;
  }
  const browser = await puppeteer.launch({
    executablePath,
    headless: true, args: ['--disable-background-networking'],
  });
  try {
    for (const scenario of [
      { name: 'delayed binding succeeds without opening drawer', success: true },
      // The production adapter may reject an unstable refresh before reporting a page mismatch.
      { name: 'unbound page remains rejected', unbound: true, error: /snapshot_page_unmatched|刷新后的数据尚未稳定/ },
      { name: 'wrong live room remains rejected', wrongPage: true, error: /snapshot_page_unmatched|刷新后的数据尚未稳定/ },
      { name: 'binding error remains distinguishable', bindingError: true, error: /snapshot_binding_unavailable/ },
      { name: 'navigation during binding rejects old request', navigate: true, error: /snapshot_page_changed/ },
    ]) await t.test(scenario.name, async () => {
      const f = await fixture(browser, scenario);
      try {
        await f.page.evaluate(() => {
          window.finalResult = null;
          window.fixtureDispatch({ type: 'LIVE_DASHBOARD_PREPARE_FINAL_SNAPSHOT' })
            .then(result => { window.finalResult = result; });
        });
        await new Promise(resolve => setTimeout(resolve, 120));
        assert.equal(await f.page.evaluate(() => window.finalResult), null,
          'must not mistake unfinished binding for an unbound page');
        assert.ok(f.sourceCalls() >= 1);
        if (scenario.navigate) await f.page.evaluate(() => history.replaceState({}, '', '?live_room_id=other-room'));
        f.release();
        await f.page.waitForFunction(() => window.finalResult !== null);
        const result = await f.page.evaluate(() => window.finalResult);
        if (scenario.success) {
          assert.equal(result.ok, true, JSON.stringify(result));
          assert.equal(result.data.metrics.liveRevenue.value, 6792);
          assert.equal(result.data.page.url, pageUrl);
          assert.ok(f.uploads.length > 0, 'actual background bridge persisted the same page snapshot');
          // A later failed load must not reuse the previously valid binding/snapshot.
          scenario.bindingError = true;
          const failed = await f.page.evaluate(() => window.fixtureDispatch({ type: 'LIVE_DASHBOARD_PREPARE_FINAL_SNAPSHOT' }));
          assert.equal(failed.ok, false);
          assert.match(failed.error, /snapshot_binding_unavailable/);
          scenario.bindingError = false;
          const retried = await f.page.evaluate(() => window.fixtureDispatch({ type: 'LIVE_DASHBOARD_PREPARE_FINAL_SNAPSHOT' }));
          assert.equal(retried.ok, true, JSON.stringify(retried));
          assert.equal(retried.data.metrics.liveRevenue.value, 6792);
        } else {
          assert.equal(result.ok, false);
          assert.match(result.error, scenario.error);
        }
        assert.deepEqual(f.errors, []);
      } finally { f.release(); await f.page.close(); }
    });
    await t.test('a newer sidebar load must finish before an older final request uses binding state', async () => {
      let newestCall = Infinity, releaseNewest;
      const newest = new Promise(resolve => { releaseNewest = resolve; });
      const f = await fixture(browser, { afterSourceGate: call => call === newestCall ? newest : undefined });
      try {
        const beforeFinal = f.sourceCalls();
        await f.page.evaluate(() => {
          window.finalResult = null;
          window.fixtureDispatch({ type: 'LIVE_DASHBOARD_PREPARE_FINAL_SNAPSHOT' })
            .then(result => { window.finalResult = result; });
        });
        for (let i = 0; f.sourceCalls() <= beforeFinal && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 10));
        assert.ok(f.sourceCalls() > beforeFinal);
        newestCall = f.sourceCalls() + 1;
        await f.page.evaluate(() => {
          window.fixtureDispatch({ type: 'LIVE_DASHBOARD_AUTO_UPLOAD_SUMMARY_GET' });
        });
        for (let i = 0; f.sourceCalls() < newestCall && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 10));
        assert.equal(f.sourceCalls(), newestCall);
        f.release();
        await new Promise(resolve => setTimeout(resolve, 150));
        assert.equal(await f.page.evaluate(() => window.finalResult), null, 'superseded load must not return stale empty state to capture');
        releaseNewest();
        await f.page.waitForFunction(() => window.finalResult !== null);
        const result = await f.page.evaluate(() => window.finalResult);
        assert.equal(result.ok, true, JSON.stringify(result));
        assert.equal(result.data.metrics.liveRevenue.value, 6792);
      } finally { f.release(); releaseNewest(); await f.page.close(); }
    });
    for (const loseAck of [false, true]) await t.test('automatic controller -> actual page -> upload; lost ACK=' + loseAck, async () => {
      const f = await fixture(browser);
      try {
        const h = automaticController(f, { loseAck });
        const first = await h.controller.executeLiveDashboardFinalizeRun();
        const uploads = () => h.requests.filter(request => request.route.endsWith('/input-submissions'));
        assert.equal(first.results[0].status, loseAck ? 'failed' : 'submitted', JSON.stringify(first));
        assert.equal(uploads().length, 1);
        assert.equal(uploads()[0].body.basePatch.liveRevenue.value, 6792);
        assert.equal(h.refreshes(), 1);
        h.advance();
        const next = await h.controller.executeLiveDashboardFinalizeRun();
        if (loseAck) {
          assert.equal(next.results[0].status, 'submitted', JSON.stringify(next));
          assert.deepEqual(uploads()[1].body, uploads()[0].body, 'retry must send frozen original metrics and target');
        }
        assert.equal(h.refreshes(), 1, 'success or lost ACK replay must not refresh/recapture');
        assert.equal(uploads().length, loseAck ? 2 : 1);
        assert.deepEqual(f.errors, []);
      } finally { f.release(); await f.page.close(); }
    });
  } finally { await browser.close(); }
});
