const test = require('node:test');
const assert = require('node:assert/strict');
const Injection = require('../extensions/qianchuan-material-capture/content-script-injection');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const extensionRoot = path.join(__dirname, '../extensions/qianchuan-material-capture');
// This classic controller uses the worker's existing lexical ping constant.
// Load its actual declaration rather than inventing a different CommonJS environment.
const readyDeclaration = fs.readFileSync(path.join(extensionRoot, 'background.js'), 'utf8')
  .match(/^const CONTENT_SCRIPT_READY_MESSAGE = .*;$/m)?.[0];
assert.ok(readyDeclaration);
const worker = vm.createContext({});
vm.runInContext(readyDeclaration, worker);
vm.runInContext(fs.readFileSync(path.join(extensionRoot, 'capture-page-controller.js'), 'utf8'), worker);
const Capture = worker.CapturePageController;
const Collector = require('../extensions/qianchuan-material-capture/collector-page-capture-controller');

function fixture() {
  const f = { documentId: 'doc-1', state: null, legacy: false, active: true, injections: [], probes: 0,
    fail: false, navigateDuringInjection: false, noReady: false, gate: null, messages: [] };
  const tab = { id: 9, status: 'complete', url: 'https://buyin.jinritemai.com/dashboard/servicehall/daren-square' };
  const chrome = {
    runtime: { id: 'fixture' },
    tabs: {
      get: async () => tab,
      sendMessage: (_id, message, callback) => { f.messages.push(message); callback({ ok: true }); },
    },
    scripting: { executeScript: async input => {
      if (!input.files) {
        f.probes++;
        return [{ frameId: 0, documentId: f.documentId, result: {
          state: f.state, legacy: f.legacy, runtimeActive: f.active,
        } }];
      }
      f.injections.push(input);
      if (f.gate) await f.gate;
      if (f.fail) throw new Error('injection failed');
      if (f.navigateDuringInjection) f.documentId = 'doc-next';
      if (!f.noReady) f.state = { version: '0.2.58', status: 'ready' };
      return [];
    } },
  };
  const injection = Injection.create({ chrome, files: ['content-script.js'], version: '0.2.58' });
  return Object.assign(f, { chrome, tab, injection });
}
test('concurrent callers share only the same document operation; navigation initializes again', async () => {
  const f = fixture();
  let release;
  f.gate = new Promise(resolve => { release = resolve; });
  const a = f.injection.ensure(9), b = f.injection.ensure(9);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.injections.length, 1);
  assert.deepEqual(f.injections[0].target, { tabId: 9, documentIds: ['doc-1'] });
  release();
  await Promise.all([a, b]);
  await f.injection.ensure(9);
  assert.equal(f.injections.length, 1);
  assert.ok(f.probes >= 4, 'ready state must be probed again, not cached forever');
  f.documentId = 'doc-2'; f.state = null;
  await f.injection.ensure(9);
  assert.equal(f.injections.length, 2);
  assert.deepEqual(f.injections[1].target.documentIds, ['doc-2']);
});
test('navigation during injection refuses the result and releases pending work', async () => {
  const f = fixture(); f.navigateDuringInjection = true;
  await assert.rejects(f.injection.ensure(9), { code: 'CONTENT_DOCUMENT_CHANGED' });
  f.navigateDuringInjection = false; f.state = null;
  await f.injection.ensure(9);
  assert.equal(f.injections.length, 2);
});
test('script injection rejection can be retried after pending cleanup', async () => {
  const f = fixture(); f.fail = true;
  await assert.rejects(f.injection.ensure(9), /injection failed/);
  f.fail = false;
  await f.injection.ensure(9);
  assert.equal(f.injections.length, 2);
});
for (const [label, fields, code] of [
  ['no document identity', { documentId: undefined }, 'CONTENT_DOCUMENT_UNAVAILABLE'],
  ['old lexical content script', { legacy: true }, 'CONTENT_SCRIPT_REFRESH_REQUIRED'],
  ['old initialized version', { state: { version: '0.0.0', status: 'ready' } }, 'CONTENT_SCRIPT_REFRESH_REQUIRED'],
  ['inactive runtime', { active: false }, 'CONTENT_SCRIPT_REFRESH_REQUIRED'],
]) test(label + ' is rejected without injection', async () => {
  const f = Object.assign(fixture(), fields);
  await assert.rejects(f.injection.ensure(9), { code });
  assert.equal(f.injections.length, 0);
});
test('no ready marker after actual injection is not accepted', async () => {
  const f = fixture(); f.noReady = true;
  await assert.rejects(f.injection.ensure(9), { code: 'CONTENT_SCRIPT_NOT_READY' });
  assert.equal(f.injections.length, 1);
});
test('missing tab never probes or injects', async () => {
  const f = fixture();
  await assert.rejects(f.injection.ensure('9'), { code: 'CONTENT_DOCUMENT_UNAVAILABLE' });
  assert.equal(f.probes, 0);
});
function controllers(f) {
  const shared = { chrome: f.chrome, ensureContentScriptInjected: f.injection.ensure,
    isReceiverMissingError: () => false, wait: async () => {} };
  const capture = Capture.create({ ...shared, captureProfile: () => ({ id: 'test', label: 'fixture' }),
    isSupportedCaptureUrl: () => true, isBuyinUrl: () => true });
  const collector = Collector.create({ ...shared, collectorTaskPingMessage: 'COLLECTOR_TASK_PING',
    sendTabMessage: async (_id, message) => { f.messages.push(message); return { ok: true }; } });
  return { capture, collector };
}
test('both actual controllers use one injection guard before a successful ping', async () => {
  const f = fixture(), { capture, collector } = controllers(f);
  await Promise.all([capture.ensureContentScript(f.tab), capture.ensureBuyinContentScript(f.tab),
    collector.ensureCollectorContentScript(f.tab)]);
  assert.equal(f.injections.length, 1);
  assert.equal(f.messages.length, 3);
  f.state = { version: '0.0.0', status: 'ready' };
  for (const execute of [() => capture.ensureContentScript(f.tab), () => capture.ensureBuyinContentScript(f.tab),
    () => collector.ensureCollectorContentScript(f.tab)]) {
    await assert.rejects(execute(), { code: 'CONTENT_SCRIPT_REFRESH_REQUIRED' });
  }
  assert.equal(f.messages.length, 3, 'old page ping cannot bypass the guard');
  assert.equal(f.injections.length, 1);
});
test('collector still rejects a failed page ping after initialization', async () => {
  const f = fixture();
  const collector = Collector.create({ chrome: f.chrome, ensureContentScriptInjected: f.injection.ensure,
    sendTabMessage: async () => ({ ok: false }), collectorTaskPingMessage: 'COLLECTOR_TASK_PING' });
  await assert.rejects(collector.ensureCollectorContentScript(f.tab), { code: 'CONTENT_SCRIPT_NOT_READY' });
});
