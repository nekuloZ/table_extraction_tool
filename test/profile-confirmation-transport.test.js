const test = require('node:test');
const assert = require('node:assert/strict');
const { createBrowserSessionAgentClient } = require('../extensions/qianchuan-material-capture/browser-session-launcher-client');
const { createBrowserSessionNativeHost } = require('../scripts/browser-session-native-host');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createCollectorRuntime, readPendingIdentityLookupReports } = require('../desktop/collector/collector-runtime');
const { createTerminalSessionRegistry } = require('../desktop/collector/terminal-session-registry');
const { createCollectorRuntimeClient } = require('../scripts/collector-runtime-client');
const { create: createTaskRunner } = require('../extensions/qianchuan-material-capture/collector-task-runner');

test('profile confirmation survives plugin and Native Host transport boundaries', async () => {
  const calls = [];
  const host = createBrowserSessionNativeHost({ collectorRuntimeClient: {
    async completeIdentityLookupTask(id, payload) { calls.push({ id, payload }); return { ok: true }; },
  } });
  const client = createBrowserSessionAgentClient({ chromeApi: { runtime: {
    sendNativeMessage(_name, message, callback) { host.handle(message).then(callback); },
  } } });
  for (const targetKind of ['creator', 'enterprise']) {
    const confirmedProfile = { targetKind, canonicalPlatformUid: 'account-1', pageUid: 'v2_' + 'a'.repeat(260),
      profileUrl: 'https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=v2_' + 'a'.repeat(260),
      name: 'test', avatar: 'https://example.com/avatar.png' };
    await client.completeIdentityLookupTask({ lookupId: 9, confirmedProfile });
    assert.deepEqual(calls.at(-1), { id: 9, payload: { candidates: [], confirmedProfile } });
  }
  await client.completeIdentityLookupTask({ lookupId: 10, candidates: [{ name: 'candidate' }] });
  assert.deepEqual(calls.at(-1), { id: 10, payload: { candidates: [{ name: 'candidate' }] } });
});

// Only external platform/server behavior and the Chrome native-message boundary are controlled.
// Client serialization, Native Host dispatch, HTTP bridge, runtime validation and disk outbox are real.
for (const targetKind of ['enterprise', 'creator']) {
  for (const scenario of ['delivered', 'pending', 'lost_ack', 'delivered_lost_ack', 'persist_failed', 'runner_before_delivery', 'runner_lost_ack',
    'page_failed', 'failed_pending', 'failed_persist_failed', 'identity_mismatch']) {
    test(`actual receipt chain: ${targetKind}/${scenario}`, async () => {
      const root = await fs.mkdtemp(path.join(os.tmpdir(), 'profile-receipt-chain-'));
      const pendingPath = path.join(root, 'pending-identity-lookups.json');
      const registry = createTerminalSessionRegistry({ registryPath: path.join(root, 'registry.json') });
      await registry.load();
      await registry.upsertSession({ containerId: 'session-71', label: 'test', installationId: 'device-1',
        deviceCredential: 'credential-1', remoteSessionId: 71, state: 'ready' });
      const pageUid = targetKind === 'creator' ? 'v2_' + 'a'.repeat(260) : '2e20a866f8f682173b6afb317e415f20';
      const confirmedProfile = { targetKind, canonicalPlatformUid: 'account-701', pageUid,
        douyinAccountId: targetKind === 'creator' ? 'account-701' : '',
        profileUrl: 'https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=' + pageUid,
        name: 'test', avatar: 'https://example.com/avatar.png' };
      let claimed = false;
      const pageFails = ['page_failed', 'failed_pending', 'failed_persist_failed'].includes(scenario);
      const resultStatus = pageFails ? 'failed' : 'succeeded';
      const pending = ['pending', 'lost_ack', 'failed_pending'].includes(scenario);
      const persistFailure = ['persist_failed', 'failed_persist_failed'].includes(scenario);
      const identityMismatch = scenario === 'identity_mismatch';
      let available = !pending && !persistFailure;
      let persistFails = persistFailure;
      let searches = 0;
      const requests = [];
      const runtimeOptions = {
        agentRoot: root, bridgePort: 0, terminalSessionRegistry: registry,
        pendingIdentityLookupReportPath: pendingPath, pollIntervalMs: 3600000,
        browserLauncher: { async openContainer() { searches += 1; } },
        fileSystem: { ...fs, async writeFile(filename, ...args) {
          if (persistFails && String(filename).includes('pending-identity-lookups')) throw new Error('disk unavailable');
          return fs.writeFile(filename, ...args);
        } },
        fetchImpl: async (url, options = {}) => {
          const body = options.body ? JSON.parse(options.body) : {};
          const response = (data, status = 200) => ({ ok: status < 400, status, json: async () => ({ data }) });
          if (url.includes('/identity-lookups/claim')) {
            if (claimed) return response(null);
            claimed = true;
            return response({ id: 701, collectionSessionId: 71, claimToken: 'claim-701', accountName: 'test',
              purpose: 'profile_confirmation', expectedIdentity: { targetKind, canonicalPlatformUid: 'account-701' } });
          }
          if (url.includes('/runs/claim')) return response(null);
          if (/\/identity-lookups\/701\/(complete|fail)$/.test(url)) {
            const reports = await readPendingIdentityLookupReports({ pendingReportPath: pendingPath });
            requests.push({ url, body, persisted: [...reports.values()][0] });
            return available ? response({ id: 701, status: resultStatus }) : response({}, 503);
          }
          return response({});
        },
      };
      let runtime = createCollectorRuntime(runtimeOptions);
      try {
        await runtime.start();
        const endpoint = runtime.getStatus().endpoint;
        const host = createBrowserSessionNativeHost({ collectorRuntimeClient:
          createCollectorRuntimeClient({ endpoint: `http://${endpoint.host}:${endpoint.port}` }) });
        const sentReceipts = [];
        const chromeRuntime = { getManifest: () => ({ version: '0.2.66' }), sendNativeMessage(_name, message, callback) {
          const isReceipt = ['completeIdentityLookupTask', 'failIdentityLookupTask'].includes(message.action);
          if (isReceipt) sentReceipts.push(message.payload);
          if (scenario === 'runner_before_delivery' && isReceipt && sentReceipts.length === 1) {
            // Transport fails before Native Host dispatch: runtime has no receipt to recover.
            chromeRuntime.lastError = { message: 'Native host temporarily unavailable' };
            callback();
            delete chromeRuntime.lastError;
            return;
          }
          host.handle(message).then((result) => {
            if (scenario.endsWith('lost_ack') && isReceipt && sentReceipts.length === 1) {
              chromeRuntime.lastError = { message: 'ACK lost' };
            }
            callback(result);
            delete chromeRuntime.lastError;
          });
        } };
        const client = createBrowserSessionAgentClient({ chromeApi: { runtime: chromeRuntime } });
        {
          let confirmations = 0;
          const logs = [];
          const runner = createTaskRunner({
            chrome: { runtime: chromeRuntime }, collectorProtocolVersion: 3,
            getBrowserSessionContext: async () => ({ mode: 'isolated', containerId: 'session-71' }),
            getBrowserSessionLauncherClient: () => client,
            ensureCollectorContentScript: async () => ({ ok: true }),
            sendTabMessage: async () => ({ ok: true, capabilities: ['competitor-profile-confirmation-v1'] }),
            confirmProfileForLookup: async () => {
              confirmations++;
              if (pageFails) throw Object.assign(new Error('https://login.invalid/?token=PRIVATE'), { code: 'PROFILE_METADATA_NOT_READY' });
              return identityMismatch ? { ...confirmedProfile, canonicalPlatformUid: 'wrong-account' } : confirmedProfile;
            },
            wait: async () => {},
            logger: { info: (_message, diagnostic) => logs.push(diagnostic), warn: (_message, diagnostic) => logs.push(diagnostic) },
          });
          await runner.runCollectionSessionTaskForTab({ id: 12,
            url: `https://${targetKind === 'creator' ? 'buyin' : 'compass'}.jinritemai.com/` });
          assert.equal(confirmations, 1, 'a receipt retry never reruns page confirmation');
          const retryCount = scenario.endsWith('lost_ack') || scenario === 'runner_before_delivery' ? 2 : 1;
          assert.equal(sentReceipts.length, retryCount);
          if (retryCount === 2) assert.deepEqual(sentReceipts[0], sentReceipts[1]);
          assert.equal(logs.length, 1);
          assert.equal(logs[0].delivery, identityMismatch || scenario.endsWith('lost_ack') ? 'unknown'
            : persistFailure ? 'report_persist_failed' : pending ? 'report_pending' : 'delivered');
          assert.equal(logs[0].resultStatus, resultStatus);
          assert.equal(logs[0].attempts, retryCount);
          assert.doesNotMatch(JSON.stringify({ logs, sentReceipts }), /PRIVATE|login.invalid/);
        }
        assert.equal(requests.length, persistFailure || identityMismatch ? 0 : 1);
        assert.equal(runtime.getStatus().pendingIdentityLookupReports.length, pending || persistFailure ? 1 : 0);
        if (identityMismatch) {
          assert.equal((await readPendingIdentityLookupReports({ pendingReportPath: pendingPath })).size, 0);
          assert.equal(registry.getExecutionSessionByContainer('session-71').state, 'busy',
            'a rejected profile must not release the active attempt as if durably reported');
          return;
        }
        const searchCount = searches;
        available = true;
        persistFails = false;
        if (pending) {
          // Reload real disk state; no fresh search/confirmation is needed for delivery retry.
          await runtime.stop();
          runtime = createCollectorRuntime(runtimeOptions);
          await runtime.start();
        } else if (persistFailure) {
          await runtime.poll();
        }
        assert.equal(runtime.getStatus().pendingIdentityLookupReports.length, 0);
        assert.equal(searches, searchCount);
        assert.equal(requests.length, pending ? 2 : 1);
        assert.ok(requests.every(({ url }) => url.endsWith(pageFails ? '/fail' : '/complete')));
        for (const { body, persisted } of requests) {
          assert.equal(body.claimToken, 'claim-701');
          assert.equal(persisted.status, resultStatus);
          if (pageFails) {
            assert.equal(body.confirmedProfile, undefined);
            assert.equal(persisted.confirmedProfile, undefined);
            assert.equal(body.errorCode, 'PROFILE_METADATA_NOT_READY');
            assert.equal(body.errorMessage, '主页资料尚未就绪 [stage=metadata]');
            assert.equal(persisted.errorMessage, body.errorMessage);
          } else {
            assert.deepEqual(persisted.confirmedProfile, confirmedProfile);
            assert.deepEqual(body.confirmedProfile, confirmedProfile);
          }
        }
      } finally {
        await runtime.stop();
        await fs.rm(root, { recursive: true, force: true });
      }
    });
  }
}
