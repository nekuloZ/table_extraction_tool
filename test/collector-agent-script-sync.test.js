const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { BROWSER_SESSION_AGENT_FILES, syncBrowserSessionAgentScripts } = require('../scripts/browser-session-agent');

function fixture() {
  const source = path.resolve('synthetic-source'), destination = path.resolve('synthetic-agent');
  const files = new Map(), writes = [];
  for (const name of BROWSER_SESSION_AGENT_FILES.filter(name => name.endsWith('.js'))) {
    files.set(path.join(source, name), Buffer.from('new-' + name));
    files.set(path.join(destination, name), Buffer.from('old-' + name));
  }
  for (const name of ['node.exe', 'browser-session-containers.json', 'pending.json']) {
    files.set(path.join(destination, name), Buffer.from('preserved'));
  }
  const fileSystem = {
    async readFile(file) { if (!files.has(file)) throw new Error('missing source'); return files.get(file); },
    async copyFile(from, to) { writes.push(to); files.set(to, Buffer.from(files.get(from))); },
  };
  return { source, destination, files, writes, fileSystem };
}

test('synchronizes all bundled agent scripts, verifies hashes and preserves runtime/data', async () => {
  const f = fixture();
  const result = await syncBrowserSessionAgentScripts({ packageRoot: f.source, agentRoot: f.destination, fileSystem: f.fileSystem });
  assert.equal(result.files.length, 5);
  assert.equal(f.writes.length, 5);
  assert.ok(result.files.every(file => file.verified && /^[a-f0-9]{64}$/.test(file.sha256)));
  for (const name of ['node.exe', 'browser-session-containers.json', 'pending.json']) {
    assert.equal(f.files.get(path.join(f.destination, name)).toString(), 'preserved');
  }
  f.writes.length = 0;
  await syncBrowserSessionAgentScripts({ packageRoot: f.source, agentRoot: f.destination, fileSystem: f.fileSystem });
  assert.equal(f.writes.length, 0);
});

test('missing bundled source fails before changing any installed script', async () => {
  const f = fixture();
  f.files.delete(path.join(f.source, 'collector-runtime-client.js'));
  await assert.rejects(syncBrowserSessionAgentScripts({ packageRoot: f.source, agentRoot: f.destination, fileSystem: f.fileSystem }));
  assert.equal(f.writes.length, 0);
});

test('copy corruption is an explicit sync error, not a successful update', async () => {
  const f = fixture();
  f.fileSystem.copyFile = async (_from, to) => f.files.set(to, Buffer.from('corrupt'));
  await assert.rejects(syncBrowserSessionAgentScripts({ packageRoot: f.source, agentRoot: f.destination, fileSystem: f.fileSystem }),
    error => error.code === 'COLLECTOR_AGENT_SYNC_FAILED');
});
