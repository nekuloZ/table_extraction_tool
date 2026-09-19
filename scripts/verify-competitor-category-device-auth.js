const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const request = require('supertest');
const { Pool } = require('pg');
const { assertGateConnectionString } = require('./postgres-gate-harness');
const { migrate } = require('../src/db/migrate');
const { createApp } = require('../src/app');
const { createCompetitorsRouter } = require('../src/routes/competitors');
const { createCompetitorCollectionRouter } = require('../src/routes/competitor-collection');
const { createCompetitorCollectionService } = require('../src/services/competitor-collection-service');
const { createCompetitorCollectionRepository } = require('../src/db/repositories/competitor-collection-repository');
const { createBrowserSessionContainerService } = require('../src/services/browser-session-container-service');
const { createBrowserSessionContainerRepository } = require('../src/db/repositories/browser-session-container-repository');
const { hashBrowserSessionCredential } = require('../src/domain/browser-session-device');
const { createCollectorRuntime } = require('../desktop/collector/collector-runtime');
const { createTerminalSessionRegistry } = require('../desktop/collector/terminal-session-registry');

const endpoint = '/api/competitors/collection/platform-category-catalog';
const deviceId = 'category-gate-device';
const credential = 'category-gate-fixture-proof';

async function main() {
  const pool = new Pool({ connectionString: assertGateConnectionString(process.env.POSTGRES_GATE_URL), max: 2 });
  const groups = [];
  const ok = (label) => { groups.push(label); process.stdout.write('PASS ' + label + '\n'); };
  try {
    await migrate(pool);
    await pool.query(`INSERT INTO browser_session_devices (id, label, credential_hash, status)
      VALUES ($1, 'fixture only', $2, 'authorized'), ('category-other-device', 'fixture other', $3, 'authorized')`,
      [deviceId, hashBrowserSessionCredential(credential), hashBrowserSessionCredential('other-fixture-proof')]);
    const deviceRepository = createBrowserSessionContainerRepository(pool);
    const browserSessionContainerService = createBrowserSessionContainerService({ repository: deviceRepository });
    const repository = createCompetitorCollectionRepository(pool);
    let reads = 0;
    const realRead = repository.getLatestPlatformCategoryCatalog;
    repository.getLatestPlatformCategoryCatalog = async (...args) => { reads += 1; return realRead(...args); };
    const service = createCompetitorCollectionService({ repository, browserSessionContainerService });
    // Scoped real router, not the unfinished global employee/machine dispatcher.
    const app = createApp({ competitorsRouter: createCompetitorsRouter({ service: {},
      collectionRouter: createCompetitorCollectionRouter({ service }) }) });
    const stamps = async () => (await pool.query('SELECT id, last_seen_at FROM browser_session_devices ORDER BY id')).rows;
    const baseline = await stamps();
    await request(app).get(endpoint).expect(405);
    await request(app).get(endpoint).query({ deviceId, deviceCredential: credential }).expect(405);
    for (const body of [{}, { deviceId }, { deviceId, deviceCredential: 'bad-proof' },
      { deviceId: 'category-other-device', deviceCredential: credential },
      { deviceId: 'missing-device', deviceCredential: credential }]) {
      const result = await request(app).post(endpoint).send(body);
      assert.ok([400, 401, 409].includes(result.status));
      assert.deepEqual(await stamps(), baseline);
      assert.equal(reads, 0);
      assert.ok(!result.text.includes(credential));
    }
    ok('legacy GET, missing, forged and cross-device proofs cannot read catalog or touch devices');

    for (const status of ['pending', 'revoked']) {
      await pool.query('UPDATE browser_session_devices SET status=$2 WHERE id=$1', [deviceId, status]);
      await request(app).post(endpoint).send({ deviceId, deviceCredential: credential }).expect(409);
      assert.equal(reads, 0);
      assert.deepEqual(await stamps(), baseline);
    }
    await deviceRepository.authorizeDevice(deviceId);
    ok('pending and revoked devices are rejected by actual database-backed authorization');

    async function withRuntime(action) {
      const root = await fs.mkdtemp(path.join(os.tmpdir(), 'category-device-gate-'));
      const opened = [];
      const sent = [];
      const registry = createTerminalSessionRegistry({ registryPath: path.join(root, 'terminal-session-registry.v1.json') });
      let runtime;
      try {
        await registry.load();
        await registry.upsertSession({ containerId: 'category-container-fixture', installationId: deviceId,
          deviceCredential: credential, remoteSessionId: 41, label: 'fixture session', state: 'ready' });
        runtime = createCollectorRuntime({
          apiBaseUrl: 'http://127.0.0.1:1', agentRoot: root, terminalSessionRegistry: registry,
          browserLauncher: { async openContainer(input) { opened.push(input); } },
          fetchImpl: async (url, options) => {
            const parsed = new URL(url);
            assert.equal(parsed.pathname, endpoint, 'unexpected network request');
            assert.equal(parsed.search, '');
            assert.equal(options.method, 'POST');
            const body = JSON.parse(options.body);
            assert.deepEqual(body, { installationId: deviceId, deviceCredential: credential });
            sent.push({ method: options.method, pathname: parsed.pathname });
            const result = await request(app).post(parsed.pathname).send(body);
            assert.ok(!result.text.includes(credential));
            assert.equal(result.headers['cache-control'], 'no-store');
            return { ok: result.status >= 200 && result.status < 300, status: result.status, async json() { return result.body; } };
          },
        });
        await action({ runtime, registry, opened, sent });
      } finally {
        if (runtime) await runtime.stop();
        await fs.rm(root, { recursive: true, force: true });
      }
    }
    async function expectPhase(phase, pageRoute) {
      await withRuntime(async ({ runtime, opened, sent }) => {
        await runtime.startTerminalSessionCategoryConfirmation('category-container-fixture');
        const task = await runtime.takeNextCollectionSessionValidation({
          containerId: 'category-container-fixture', pageRoute, protocolVersion: 3,
        });
        assert.equal(task.validationStep, phase);
        assert.equal(sent.length, 1);
        assert.equal(opened.length, 1);
      });
    }
    const empty = await request(app).post(endpoint).send({ deviceId, deviceCredential: credential }).expect(200);
    assert.deepEqual(empty.body.data, { available: false, catalogVersion: null, source: null, updatedAt: null, nodeCount: 0 });
    await expectPhase('catalog', 'buyin');
    ok('real terminal runtime -> HTTP -> service -> SQL: missing catalog dispatches original catalog phase');

    await pool.query(`INSERT INTO competitor_platform_category_catalogs (catalog_version, source, fingerprint)
      VALUES ('category-gate-v1', 'buyin_daren_square', 'fixture-fingerprint')`);
    await pool.query(`INSERT INTO competitor_platform_category_nodes (catalog_version,node_id,parent_node_id,name,level)
      VALUES ('category-gate-v1','fixture-node',NULL,'fixture category',1)`);
    const available = await request(app).post(endpoint).send({ deviceId, deviceCredential: credential }).expect(200);
    assert.equal(available.body.data.catalogVersion, 'category-gate-v1');
    assert.equal(available.body.data.nodeCount, 1);
    assert.equal(available.body.data.nodes, undefined);
    await expectPhase('capability', 'compass');
    ok('real terminal runtime preserves existing catalog -> capability branch and only returns status metadata');

    await deviceRepository.revokeDevice(deviceId);
    const revokedStamps = await stamps();
    const beforeReads = reads;
    await withRuntime(async ({ runtime, registry, opened, sent }) => {
      const before = registry.listSessions()[0];
      await assert.rejects(runtime.startTerminalSessionCategoryConfirmation('category-container-fixture'), error => error.status === 409);
      const after = registry.listSessions()[0];
      assert.deepEqual(after.categoryConfirmation, before.categoryConfirmation);
      assert.equal(after.state, 'ready');
      assert.equal(registry.listAttempts().length, 0);
      assert.equal(opened.length, 0);
      assert.equal(sent.length, 1, 'no anonymous retry');
      assert.equal(reads, beforeReads);
      assert.deepEqual(await stamps(), revokedStamps);
    });
    ok('revoked runtime cannot open page, issue attempt, change confirmation state or retry anonymously');
    process.stdout.write(JSON.stringify({ status: 'passed', groups: groups.length, database: 'local-isolated', realInstalledTerminal: false }) + '\n');
  } finally { await pool.end(); }
}
if (require.main === module) main().catch(error => {
  process.stderr.write('Category device auth gate failed: ' + (error.code || error.name) + '\n');
  if (error.code === 'ERR_ASSERTION') process.stderr.write(error.message + '\n');
  process.exitCode = 1;
});
