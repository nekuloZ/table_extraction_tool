const test = require('node:test');
const assert = require('node:assert/strict');
const diagnostics = require('../extensions/qianchuan-material-capture/collection-request-diagnostics');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

test('actual classic extension scripts load diagnostics without CommonJS and preserve claim fields', async () => {
  const extensionRoot = path.join(__dirname, '../extensions/qianchuan-material-capture');
  const loaded = [];
  const context = vm.createContext({ crypto: require('node:crypto').webcrypto });
  context.importScripts = filename => {
    assert.ok(['collection-request-diagnostics.js'].includes(filename));
    loaded.push(filename);
    vm.runInContext(fs.readFileSync(path.join(extensionRoot, filename), 'utf8'), context, { filename });
  };
  const source = fs.readFileSync(path.join(extensionRoot, 'browser-session-launcher-client.js'), 'utf8');
  vm.runInContext(source, context);
  vm.runInContext(source, context);
  assert.deepEqual(loaded, ['collection-request-diagnostics.js']);
  let observed;
  const client = context.BrowserSessionLauncherClient.createBrowserSessionAgentClient({ chromeApi: { runtime: {
    sendNativeMessage(_name, message, callback) {
      observed = JSON.parse(JSON.stringify(message.payload.session));
      callback({ id: message.id, ok: true, data: null });
    },
  } } });
  await client.takeNextCollectionTask({ pageProfileUrl: '', pageReady: false, pluginVersion: '0.2.66' });
  assert.equal(observed.pageProfileUrl, '');
  assert.equal(observed.pageReady, false);
  assert.equal(observed.collectionDiagnostics.hops[0].stage, 'plugin_client');
  assert.match(observed.collectionDiagnostics.requestId, /^[a-f0-9]{32}$/);
});

test('diagnostics distinguish missing, null, empty, false and incorrect types', () => {
  const field = value => diagnostics.field(value, 'pageReady');
  assert.deepEqual(field({}), { type: 'missing', state: 'missing' });
  assert.deepEqual(field({ pageReady: null }), { type: 'null', state: 'null' });
  assert.deepEqual(field({ pageReady: false }), { type: 'boolean', state: 'false' });
  assert.deepEqual(field({ pageReady: true }), { type: 'boolean', state: 'true' });
  assert.deepEqual(field({ pageReady: 'false' }), { type: 'string', state: 'invalid' });
  assert.deepEqual(diagnostics.field({ pageProfileUrl: '' }, 'pageProfileUrl'), { type: 'string', state: 'empty' });
});

test('trace only contains allowlisted structural evidence, never raw values', () => {
  const secret = 'private-token-cookie-uid';
  const input = { pageProfileUrl: 'https://example.com/?token=' + secret, pageReady: false,
    pluginVersion: secret, protocolVersion: secret, pluginCapabilities: [secret], cookie: secret };
  let trace = { requestId: secret, hops: [{ stage: secret, fields: input }] };
  for (let i = 0; i < 20; i++) trace = diagnostics.observe(input, 'bridge', trace);
  assert.equal(trace.hops.length, 12);
  assert.equal(trace.requestId, null);
  assert.equal(JSON.stringify(trace).includes(secret), false);
  assert.equal(trace.hops.at(-1).fields.pageReady.state, 'false');
  assert.equal(trace.hops.at(-1).pluginVersion, null);
});

test('request correlation survives sanitization without accepting arbitrary text', () => {
  const requestId = 'a'.repeat(32);
  const trace = diagnostics.observe({ pluginVersion: '0.2.66' }, 'runner', { requestId });
  assert.equal(trace.requestId, requestId);
  assert.equal(trace.hops[0].pluginVersion, '0.2.66');
});

test('recent diagnostics are capped, expire and cannot be mutated through reads', () => {
  let time = 100;
  const recent = diagnostics.createRecent({ limit: 2, ttlMs: 10, now: () => time });
  const trace = diagnostics.observe({}, 'dispatcher');
  for (let runId = 1; runId <= 3; runId++) recent.add(trace, { runId });
  assert.deepEqual(recent.read().map(record => record.runId), [2, 3]);
  recent.read()[0].trace.hops[0].stage = 'secret';
  assert.equal(recent.read()[0].trace.hops[0].stage, 'dispatcher');
  time = 110;
  assert.deepEqual(recent.read(), []);
});
