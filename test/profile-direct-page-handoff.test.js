const test = require('node:test');
const assert = require('node:assert/strict');
const { createCollectionDispatcher } = require('../desktop/collector/collection-dispatcher');
const Runner = require('../extensions/qianchuan-material-capture/collector-task-runner');
const urls = require('../extensions/qianchuan-material-capture/competitor-profile-url');
const { createBrowserSessionAgentClient } = require('../extensions/qianchuan-material-capture/browser-session-launcher-client');
const { createBrowserSessionNativeHost, attachNativeMessageProtocol, encodeNativeMessage, decodeNativeMessage } = require('../scripts/browser-session-native-host');
const { PassThrough } = require('node:stream');
const { createCollectorRuntimeClient } = require('../scripts/collector-runtime-client');
const { createCollectorRuntimeBridge } = require('../desktop/collector/collector-runtime-bridge');
const profile = 'https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=target';
const bootstrapped = profile + '&__jarvis_terminal_session=1&__jarvis_container_id=c1';

test('bootstrap parameters identify the same page but are never persisted', () => {
  assert.equal(urls.parseNavigationProfileUrl(bootstrapped).profileUrl, profile);
  assert.equal(urls.parsePersistentProfileUrl(bootstrapped), null);
  assert.equal(urls.parseNavigationProfileUrl(profile + '&token=secret'), null);
});

for (const targetKind of ['creator', 'enterprise']) test(`${targetKind}: real transport preserves page handoff; old/loading pages do not consume task`, async (t) => {
  const session = { containerId: 'c1', collectionSessionId: 7 };
  const work = { kind: 'collect', state: 'ready', session, attempt: { id: 'a1', revision: 1 },
    run: { id: 9, pageRoute: targetKind === 'creator' ? 'buyin' : 'compass',
      targetSnapshot: { targetKind, confirmedProfile: { profileUrl: profile } } } };
  let accepts = 0;
  const failures = [], captured = [], inputs = [];
  const dispatcher = createCollectionDispatcher({
    now: () => new Date(), normalizeText: v => String(v || '').trim(), collectionSessionProtocolVersion: 3,
    requireTerminalSession: async () => ({ containerId: 'c1', remoteSessionId: 7, state: 'busy', revision: 1 }),
    findActiveSessionWork: predicate => predicate(work) ? work : null,
    failCollectionTask: async (_id, failure) => failures.push(failure),
    executionCoordinator: { accept: async () => { accepts++; return { accepted: true }; } },
    notify: () => {}, reportCollectionProgress: async () => {}, serializeTask: () => ({ id: 9 }),
  });
  const tabs = [
    { id: 1, url: 'https://buyin.jinritemai.com/dashboard/servicehall/daren-square', status: 'complete' },
    { id: 2, url: profile.replace('target', 'other'), status: 'complete' },
    { id: 3, url: bootstrapped, status: 'loading' },
    { id: 4, url: bootstrapped, status: 'complete' },
  ];
  // Only browser I/O, external capture and runtime assembly are controlled here.
  // The actual clients, Native Host handler, HTTP bridge and dispatcher must agree.
  const bridge = createCollectorRuntimeBridge({ runtime: {
    takeNextCollectionSessionValidation: async () => null,
    takeNextIdentityLookupTask: async () => null,
    takeNextCollectionTask: input => { inputs.push(input); return dispatcher.takeNextCollectionTask(input); },
    completeCollectionTask: async () => ({}),
    failCollectionTask: async (_id, failure) => { failures.push(failure); return {}; },
  } });
  const endpoint = await bridge.listen(0);
  t.after(() => bridge.close());
  const host = createBrowserSessionNativeHost({ collectorRuntimeClient:
    createCollectorRuntimeClient({ endpoint: `http://${endpoint.host}:${endpoint.port}` }) });
  const nativeInput = new PassThrough();
  const nativeOutput = new PassThrough();
  const pendingCallbacks = new Map();
  let outputBytes = Buffer.alloc(0);
  nativeOutput.on('data', chunk => {
    outputBytes = Buffer.concat([outputBytes, chunk]);
    while (outputBytes.length >= 4 && outputBytes.length >= 4 + outputBytes.readUInt32LE(0)) {
      const length = outputBytes.readUInt32LE(0);
      const response = decodeNativeMessage(outputBytes.subarray(4, length + 4));
      outputBytes = outputBytes.subarray(length + 4);
      const callback = pendingCallbacks.get(response.id);
      assert.ok(callback, 'Native response must match its request');
      pendingCallbacks.delete(response.id);
      callback(response);
    }
  });
  attachNativeMessageProtocol({ input: nativeInput, output: nativeOutput, host });
  t.after(() => { nativeInput.destroy(); nativeOutput.destroy(); });
  const client = createBrowserSessionAgentClient({ chromeApi: { runtime: {
    sendNativeMessage: (_name, message, callback) => {
      pendingCallbacks.set(message.id, callback);
      const bytes = encodeNativeMessage(message);
      // Split the length prefix and JSON across writes, as a real stdio stream may do.
      nativeInput.write(bytes.subarray(0, 1));
      nativeInput.write(bytes.subarray(1, 3));
      nativeInput.write(bytes.subarray(3, 19));
      nativeInput.write(bytes.subarray(19));
    },
  } } });
  const runner = Runner.create({
    chrome: { tabs: { get: async id => tabs.find(t => t.id === id) }, runtime: { getManifest: () => ({ version: 'test' }) } },
    collectorProtocolVersion: 3, supportsDirectProfile: () => true, confirmProfileForLookup: async () => {},
    getBrowserSessionContext: async () => ({ mode: 'isolated', containerId: 'c1' }),
    ensureCollectorContentScript: async () => {},
    sendTabMessage: async () => ({ ok: true, capabilities: ['competitor-profile-confirmation-v1'] }),
    getBrowserSessionLauncherClient: () => client,
    captureCollectorTaskForTab: async tab => { captured.push(tab.id); return { resultSnapshot: {} }; },
  });
  for (const tab of tabs) await runner.runCollectionSessionTaskForTab(tab);
  assert.deepEqual(captured, [4]);
  assert.equal(accepts, 1);
  assert.deepEqual(failures, []);
  assert.equal(inputs[0].pageProfileUrl, '');
  assert.equal(inputs[3].pageProfileUrl, profile);
  assert.ok(inputs.every(input => Object.hasOwn(input, 'pageProfileUrl')));
  assert.deepEqual(inputs.map(input => input.pageReady), [true, true, false, true]);
  assert.equal(JSON.stringify(inputs).includes('__jarvis'), false);
  await runner.runCollectionSessionTaskForTab(tabs[3]);
  assert.equal(accepts, 1);
  // Reproduce the observed rejection through the same transport, not a mocked error.
  work.state = 'ready';
  const missingPageInput = { ...inputs[3] };
  delete missingPageInput.pageProfileUrl;
  await client.takeNextCollectionTask(missingPageInput);
  assert.equal(Object.hasOwn(inputs.at(-1), 'pageProfileUrl'), false);
  assert.equal(accepts, 1);
  assert.equal(failures.length, 1);
  assert.equal(failures[0].errorCode, 'PROFILE_DIRECT_UPGRADE_REQUIRED');
  assert.equal(failures[0].status, 'failed');
  assert.equal(failures[0].errorMessage, '执行插件缺少主页领取校验，请更新终端及随附插件');
  const trace = failures[0].evidenceSnapshot.collectionRequestDiagnostics;
  assert.match(trace.requestId, /^[a-f0-9]{32}$/);
  assert.deepEqual(inputs[3].collectionDiagnostics.hops.map(hop => hop.stage),
    ['runner', 'plugin_client', 'native_host', 'http_client', 'bridge']);
  assert.equal(trace.hops.at(-1).stage, 'dispatcher');
  assert.equal(trace.hops.at(-1).fields.pageProfileUrl.state, 'missing');
  assert.equal(JSON.stringify(trace).includes(profile), false);
});
