const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const urls = require('../extensions/qianchuan-material-capture/competitor-profile-url');
const { createCollectionDispatcher } = require('../desktop/collector/collection-dispatcher');
const { serializePendingIdentityLookupReport } = require('../desktop/collector/collector-runtime');
const root = path.resolve(__dirname, '..');
const profile = 'https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=final-page';
const capability = 'competitor-profile-direct-v1';

function fixture(targetKind) {
  const work = { kind: 'collect', state: 'ready', session: { containerId: 'c', collectionSessionId: 7 },
    attempt: { id: 'a', revision: 2 }, run: { id: 9, pageRoute: targetKind === 'enterprise' ? 'compass' : 'buyin',
      targetSnapshot: { targetKind, confirmedProfile: { profileUrl: profile, canonicalPlatformUid: 'different-account-id' } } } };
  const failures = [], accepted = [];
  const dispatcher = createCollectionDispatcher({
    now: () => new Date(), normalizeText: value => String(value || '').trim(), collectionSessionProtocolVersion: 3,
    requireTerminalSession: async id => {
      if (id !== 'c') throw new Error('unknown container');
      return { containerId: 'c', remoteSessionId: 7, state: 'busy', revision: 2 };
    },
    findActiveSessionWork: predicate => predicate(work) ? work : null,
    executionCoordinator: { accept: async input => { accepted.push(input); return { accepted: true }; } },
    failCollectionTask: async (_id, error) => failures.push(error),
    serializeTask: task => ({ id: task.run.id }), notify: () => {}, reportCollectionProgress: async () => {},
  });
  const input = { containerId: 'c', collectionSessionId: 7, protocolVersion: 3, pageRoute: 'buyin',
    pageProfileUrl: profile, pageReady: true, pluginCapabilities: [capability] };
  return { work, input, failures, accepted, dispatcher };
}
for (const kind of ['enterprise', 'creator']) {
  for (const [label, patch] of [
    ['other route', { pageRoute: 'compass', pluginCapabilities: [] }],
    ['search page', { pageProfileUrl: '', pluginCapabilities: [] }],
    ['other profile', { pageProfileUrl: profile.replace('final-page', 'other'), pluginCapabilities: [] }],
    ['loading', { pageReady: false, pluginCapabilities: [] }],
    ['null URL', { pageProfileUrl: null }],
    ['missing readiness', { pageReady: undefined }],
    ['invalid readiness', { pageReady: 'true' }],
  ]) test(kind + ': ' + label + ' leaves the same attempt for its ready page', async () => {
    const f = fixture(kind);
    assert.equal(await f.dispatcher.takeNextCollectionTask({ ...f.input, ...patch }), null);
    assert.deepEqual(f.failures, []);
    assert.deepEqual(f.accepted, []);
    assert.equal(f.work.state, 'ready');
    assert.equal((await f.dispatcher.takeNextCollectionTask(f.input)).id, 9);
    assert.deepEqual(f.accepted, [{ attemptId: 'a', revision: 2 }]);
    assert.equal(await f.dispatcher.takeNextCollectionTask(f.input), null);
    assert.equal(f.accepted.length, 1);
  });
  test(kind + ': missing field, invalid snapshot and missing capability remain distinct', async () => {
    const missing = fixture(kind);
    delete missing.input.pageProfileUrl;
    await missing.dispatcher.takeNextCollectionTask(missing.input);
    assert.equal(missing.failures[0].errorCode, 'PROFILE_DIRECT_UPGRADE_REQUIRED');
    assert.equal(missing.failures[0].evidenceSnapshot.collectionRequestDiagnostics.hops[0].fields.pageProfileUrl.state, 'missing');
    const invalid = fixture(kind);
    invalid.work.run.targetSnapshot.confirmedProfile.profileUrl = 'https://example.com/';
    await invalid.dispatcher.takeNextCollectionTask(invalid.input);
    assert.equal(invalid.failures[0].errorCode, 'PROFILE_DIRECT_INVALID_SNAPSHOT');
    const incapable = fixture(kind);
    await incapable.dispatcher.takeNextCollectionTask({ ...incapable.input, pluginCapabilities: [] });
    assert.equal(incapable.failures[0].errorCode, 'PROFILE_DIRECT_UPGRADE_REQUIRED');
    for (const f of [missing, invalid, incapable]) assert.equal(f.accepted.length, 0);
  });
}
test('navigation parser strips only known context and keeps strict persistent URL validation', () => {
  const longUid = 'v2_' + 'a'.repeat(500);
  const final = profile.replace('final-page', longUid);
  const navigation = final + '&previous_page_name=0%2C5&__jarvis_terminal_session=1&__jarvis_container_id=c';
  assert.deepEqual(urls.parseNavigationProfileUrl(navigation), { uid: longUid, profileUrl: final });
  assert.equal(urls.parsePersistentProfileUrl(navigation), null);
  assert.equal(urls.parseProfileEntryUrl('https://buyin.jinritemai.com/index/xdLogin/?token=private&target_url='
    + encodeURIComponent(navigation)).profileUrl, final);
  for (const value of [profile + '&uid=other', profile + '&token=private', profile + '#x',
    profile.replace('https:', 'http:'), profile.replace('buyin.', 'evil.'),
    profile.replace('final-page', 'a'.repeat(1025))]) {
    assert.equal(urls.parseNavigationProfileUrl(value), null, value.slice(0, 150));
    assert.equal(urls.parsePersistentProfileUrl(value), null);
  }
  assert.equal(urls.parseProfileEntryUrl('https://buyin.jinritemai.com/index/xdLogin/?target_url=https%3A%2F%2Fevil.example'), null);
});
test('runtime field contract accepts long opaque page UID but not long account identity fields', () => {
  const input = { lookupId: 1, claimToken: 'test-claim', status: 'succeeded',
    session: { collectionSessionId: 7, label: 'test', containerId: 'c', installationId: 'i',
      deviceCredential: 'test-device', verification: { verifiedAt: '2026-09-19T00:00:00Z' } },
    confirmedProfile: { pageUid: 'v2_' + 'a'.repeat(500), profileUrl: profile, canonicalPlatformUid: '123' } };
  assert.equal(serializePendingIdentityLookupReport(input).lookupId, 1);
  for (const patch of [{ pageUid: 'a'.repeat(1025) }, { canonicalPlatformUid: 'a'.repeat(121) }]) {
    assert.throws(() => serializePendingIdentityLookupReport({ ...input, confirmedProfile: { ...input.confirmedProfile, ...patch } }),
      { code: 'collector_runtime_invalid_profile_report' });
  }
});
test('classic runner loads actual modules in background order and samples the current tab', async () => {
  const extensionRoot = path.join(root, 'extensions/qianchuan-material-capture');
  const background = fs.readFileSync(path.join(extensionRoot, 'background.js'), 'utf8');
  const needed = ['collector-task-runner.js', 'competitor-profile-url.js', 'browser-session-launcher-client.js'];
  const order = [...background.matchAll(/importScripts\("([^"]+)"\)/g)].map(match => match[1]).filter(file => needed.includes(file));
  assert.equal(order.length, 3);
  const context = vm.createContext({ URL, crypto: require('node:crypto').webcrypto });
  const imports = [];
  context.importScripts = file => {
    imports.push(file);
    vm.runInContext(fs.readFileSync(path.join(extensionRoot, file), 'utf8'), context, { filename: file });
  };
  for (const file of order) context.importScripts(file);
  assert.ok(imports.includes('collection-request-diagnostics.js'));
  let observed;
  const runner = context.CollectorTaskRunner.create({
    chrome: { tabs: { get: async () => ({ id: 1, url: profile + '&previous_page_name=15', status: 'complete' }) },
      runtime: { getManifest: () => ({ version: '0.2.71' }) } },
    collectorProtocolVersion: 3, supportsDirectProfile: () => true, confirmProfileForLookup: async () => {},
    getBrowserSessionContext: async () => ({ mode: 'isolated', containerId: 'c' }),
    ensureCollectorContentScript: async () => {}, sendTabMessage: async () => ({ ok: true, capabilities: ['competitor-profile-confirmation-v1'] }),
    getBrowserSessionLauncherClient: () => ({
      takeNextCollectionSessionValidation: async () => null, takeNextIdentityLookupTask: async () => null,
      takeNextCollectionTask: async input => { observed = input; return null; },
    }),
  });
  await runner.runCollectionSessionTaskForTab({ id: 1, url: 'https://buyin.jinritemai.com/dashboard/servicehall/daren-square' });
  assert.equal(observed.pageProfileUrl, profile);
  assert.equal(observed.pageReady, true);
  assert.equal(observed.collectionDiagnostics.hops[0].stage, 'runner');
});
test('packaged module resolution uses the shared scripts/extension diagnostics location', () => {
  const builder = fs.readFileSync(path.join(root, 'desktop/collector/electron-builder.yml'), 'utf8');
  assert.match(builder, /from: extensions\/qianchuan-material-capture\s+to: scripts\/extension\s+filter:\s+- "\*\*\/\*"/);
  const diagnostics = require('../extensions/qianchuan-material-capture/collection-request-diagnostics');
  for (const file of ['scripts/browser-session-native-host.js', 'scripts/collector-runtime-client.js',
    'desktop/collector/collector-runtime-bridge.js', 'desktop/collector/collection-dispatcher.js', 'desktop/collector/collector-runtime.js']) {
    const filename = path.join(root, file);
    const realRequire = createRequire(filename);
    const selected = [];
    const packagedRequire = specifier => {
      if (specifier === 'node:fs') return { ...fs, existsSync: value =>
        String(value).replaceAll('\\', '/').endsWith('/scripts/extension/collection-request-diagnostics.js') || fs.existsSync(value) };
      if (specifier.endsWith('/collection-request-diagnostics')) {
        selected.push(specifier);
        assert.ok(specifier.includes('/extension/'));
        return diagnostics;
      }
      return realRequire(specifier);
    };
    const exported = { exports: {} };
    vm.runInThisContext('(function(require,module,exports,__dirname){' + fs.readFileSync(filename, 'utf8') + '\n})',
      { filename })(packagedRequire, exported, exported.exports, path.dirname(filename));
    assert.equal(selected.length, 1, file);
    assert.ok(Object.keys(exported.exports).length);
  }
});
