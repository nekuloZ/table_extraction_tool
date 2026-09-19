const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { compareVersionParts } = require('../scripts/browser-session-agent');

function fixture({ installed = '0.2.71', bundled = '0.2.72', fail = '' } = {}) {
  const calls = []; let options;
  const runtime = {
    start: async () => { calls.push('start'); },
    poll: async () => { calls.push('poll'); },
    getStatus: () => ({ status: 'running' }),
  };
  const agent = {
    compareVersionParts, defaultBrowserSessionAgentRoot: () => '/fixture-agent',
    readBrowserSessionExtensionVersion: async dir => dir.includes('fixture-agent') ? installed : bundled,
    syncBrowserSessionAgentScripts: async () => {
      calls.push('sync');
      if (fail === 'sync') throw Object.assign(new Error('sync failed'), { code: 'COLLECTOR_AGENT_SYNC_FAILED' });
    },
    installBrowserSessionExtension: async () => {
      calls.push('install');
      if (fail === 'install') throw Object.assign(new Error('install failed'), { code: 'INSTALL_FAILED' });
      return { action: installed === bundled ? 'skipped' : 'copied', sourceVersion: bundled, installedVersion: installed };
    },
  };
  const sandbox = { __dirname: path.resolve(__dirname, '../desktop/collector'), process: { argv: [], env: {}, resourcesPath: '/fixture-resources' },
    console, require(name) {
      if (name === 'node:path') return path;
      if (name === 'electron') return { app: { isPackaged: true, on() {},
        whenReady: () => ({ then: () => ({ catch() {} }) }) }, ipcMain: { handle() {} } };
      if (name === './collector-runtime') return { createCollectorRuntime(input) { calls.push('create'); options = input; return runtime; } };
      if (name === './system-info') return { getCollectorSystemInfo() {} };
      if (name === '../../scripts/browser-session-agent') return agent;
      throw new Error('Unexpected dependency: ' + name);
    } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../desktop/collector/main.js'), 'utf8')
    + '\n;globalThis.entry = { startRuntime, retryOrPoll, terminalStatus };', sandbox);
  return { ...sandbox.entry, calls, options: () => options, recover: () => { fail = ''; } };
}

test('actual terminal entry synchronizes scripts and extension before starting collection', async () => {
  const h = fixture();
  await h.startRuntime();
  assert.deepEqual(h.calls, ['sync', 'install', 'create', 'start']);
  assert.equal(h.options().refreshExtensionBeforeNextCollectionRun, true);
  await h.retryOrPoll();
  assert.equal(h.calls.at(-1), 'poll');
});
test('newer installed plugin blocks script downgrade before any write or runtime', async () => {
  const h = fixture({ installed: '0.2.73' });
  const result = await h.startRuntime();
  assert.equal(result.lastError.code, 'COLLECTOR_AGENT_VERSION_MISMATCH');
  assert.deepEqual(h.calls, []);
});
for (const fail of ['sync', 'install']) test(fail + ' failure stops runtime; explicit retry syncs again', async () => {
  const h = fixture({ fail });
  assert.ok((await h.startRuntime()).lastError);
  assert.ok(!h.calls.includes('create') && !h.calls.includes('start'));
  h.recover();
  const result = await h.retryOrPoll();
  assert.equal(result.lastError, undefined);
  assert.deepEqual(h.calls.slice(-4), ['sync', 'install', 'create', 'start']);
});
test('matching plugin does not request unnecessary extension reload', async () => {
  const h = fixture({ bundled: '0.2.71' });
  await h.startRuntime();
  assert.equal(h.options().refreshExtensionBeforeNextCollectionRun, false);
});
