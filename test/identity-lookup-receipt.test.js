const test = require('node:test');
const assert = require('node:assert/strict');
const { create } = require('../extensions/qianchuan-material-capture/collector-task-runner');

function fixture({ status = 'succeeded', reply, transportError, pageError, legacy = false, kind = 'creator' } = {}) {
  const calls = { complete: [], fail: [], confirm: 0, logs: [], waits: [] };
  const lookup = { id: 9, purpose: legacy ? 'identity_lookup' : 'profile_confirmation',
    expectedIdentity: { targetKind: kind, canonicalPlatformUid: 'account-1' } };
  const deliver = async (payload, type) => {
    calls[type].push(payload);
    if (transportError) throw transportError;
    if (typeof reply === 'function') return reply(payload, calls[type].length);
    return reply === undefined ? { id: 9, status } : reply;
  };
  const client = {
    async takeNextCollectionSessionValidation() { return null; },
    async takeNextIdentityLookupTask() { return lookup; },
    completeIdentityLookupTask: (payload) => deliver(payload, 'complete'),
    failIdentityLookupTask: (payload) => deliver(payload, 'fail'),
  };
  const runner = create({
    chrome: { runtime: { getManifest: () => ({ version: '0.2.60' }) } },
    collectorProtocolVersion: 3,
    wait: async ms => calls.waits.push(ms),
    getBrowserSessionContext: async () => ({ mode: 'isolated', containerId: 'session-71' }),
    getBrowserSessionLauncherClient: () => client,
    ensureCollectorContentScript: async () => ({ ok: true }),
    ensureCompassIdentityMainBridge: async () => {},
    sendTabMessage: async (_id, message) => message.type === 'PROFILE_CONFIRMATION_CAPABILITIES'
      ? { ok: true, capabilities: ['competitor-profile-confirmation-v1'] }
      : { ok: true, data: { candidates: [{ name: 'test', canonicalPlatformUid: 'account-1' }] } },
    confirmProfileForLookup: async () => {
      calls.confirm += 1;
      if (pageError) throw pageError;
      return { targetKind: kind, canonicalPlatformUid: 'account-1' };
    },
    logger: Object.fromEntries(['info', 'warn'].map((level) => [level, (...args) => calls.logs.push({ level, args })])),
  });
  return { calls, run: () => runner.runCollectionSessionTaskForTab({ id: 12,
    url: `https://${legacy || kind === 'enterprise' ? 'compass' : 'buyin'}.jinritemai.com/` }) };
}

for (const kind of ['creator', 'enterprise']) test(`${kind}: page success and delivered receipt`, async () => {
  const { calls, run } = fixture({ kind });
  await run();
  assert.equal(calls.confirm, 1);
  assert.equal(calls.complete[0].confirmedProfile.targetKind, kind);
  assert.equal(calls.fail.length, 0);
  assert.equal(calls.logs[0].args[1].delivery, 'delivered');
});

for (const status of ['report_pending', 'report_persist_failed', 'failed', 'unexpected']) {
  test(`successful page preserves one result when receipt is ${status}`, async () => {
    const { calls, run } = fixture({ status });
    await run();
    assert.equal(calls.confirm, 1);
    assert.equal(calls.complete.length, 1);
    assert.equal(calls.fail.length, 0);
    assert.equal(calls.logs[0].args[1].delivery,
      status.startsWith('report_') ? status : 'unknown');
  });
}

for (const reply of [() => undefined, null, {}, { id: 10, status: 'succeeded' }, { id: 10, status: 'report_pending' }]) {
  test(`invalid receipt is unknown: ${JSON.stringify(reply)}`, async () => {
    const { calls, run } = fixture({ reply });
    await run();
    assert.equal(calls.logs[0].args[1].delivery, 'unknown');
    assert.equal(calls.fail.length, 0);
  });
}

test('lost ACK does not send a contradictory failure or leak the transport error', async () => {
  const { calls, run } = fixture({ transportError: new Error('https://secret.invalid/?token=PRIVATE') });
  await run();
  assert.equal(calls.confirm, 1);
  assert.equal(calls.complete.length, 1);
  assert.equal(calls.fail.length, 0);
  assert.equal(calls.logs[0].args[1].delivery, 'unknown');
  assert.doesNotMatch(JSON.stringify(calls.logs), /PRIVATE|secret.invalid/);
});

for (const kind of ['creator', 'enterprise']) {
  test(`${kind}: transient failure before delivery retries only the immutable receipt`, async () => {
    const { calls, run } = fixture({ kind, reply: (payload, attempt) => {
      if (attempt === 1) {
        payload.confirmedProfile.canonicalPlatformUid = 'changed-by-transport';
        throw Object.assign(new Error('PRIVATE'), { code: 'collector_runtime_offline' });
      }
      return { id: 9, status: 'succeeded' };
    } });
    await run();
    assert.equal(calls.confirm, 1);
    assert.equal(calls.complete.length, 2);
    assert.equal(calls.complete[1].confirmedProfile.canonicalPlatformUid, 'account-1');
    assert.equal(calls.fail.length, 0);
    assert.deepEqual(calls.waits, [500]);
    assert.equal(calls.logs[0].args[1].delivery, 'delivered');
  });
}

test('transport failures stop after three attempts and remain visibly unknown', async () => {
  const { calls, run } = fixture({ transportError: Object.assign(new Error('PRIVATE'),
    { code: 'browser_session_agent_unavailable' }) });
  await run();
  assert.equal(calls.confirm, 1);
  assert.equal(calls.complete.length, 3);
  assert.deepEqual(calls.complete[0], calls.complete[2]);
  assert.deepEqual(calls.waits, [500, 1000]);
  assert.equal(calls.fail.length, 0);
  assert.equal(calls.logs[0].args[1].delivery, 'unknown');
  assert.equal(calls.logs[0].args[1].attempts, 3);
  assert.doesNotMatch(JSON.stringify(calls.logs), /PRIVATE/);
});

test('lost ACK followed by ended lookup stops without claiming delivery or sending failure', async () => {
  const { calls, run } = fixture({ reply: (_payload, attempt) => {
    throw Object.assign(new Error('PRIVATE'), { code: attempt === 1
      ? 'browser_session_agent_unavailable' : 'collector_runtime_identity_lookup_not_found' });
  } });
  await run();
  assert.equal(calls.confirm, 1);
  assert.equal(calls.complete.length, 2);
  assert.deepEqual(calls.complete[0], calls.complete[1]);
  assert.equal(calls.fail.length, 0);
  assert.equal(calls.logs[0].args[1].delivery, 'unknown');
});

test('failed page retries only its same failure receipt after a transient transport error', async () => {
  const { calls, run } = fixture({ pageError: Object.assign(new Error('PRIVATE'), { code: 'PROFILE_METADATA_NOT_READY' }),
    reply: (_payload, attempt) => {
      if (attempt === 1) throw Object.assign(new Error('PRIVATE'), { code: 'collector_runtime_offline' });
      return { id: 9, status: 'failed' };
    } });
  await run();
  assert.equal(calls.confirm, 1);
  assert.equal(calls.complete.length, 0);
  assert.equal(calls.fail.length, 2);
  assert.deepEqual(calls.fail[0], calls.fail[1]);
  assert.equal(calls.logs[0].args[1].delivery, 'delivered');
});

for (const status of ['failed', 'report_pending', 'report_persist_failed']) {
  test(`page failure delivered through fail only: ${status}`, async () => {
    const { calls, run } = fixture({ status, pageError: Object.assign(new Error('token=PRIVATE'),
      { code: 'PROFILE_CONFIRMATION_PAGE_MISMATCH', stage: 'final_identity' }) });
    await run();
    assert.equal(calls.complete.length, 0);
    assert.equal(calls.fail.length, 1);
    assert.match(calls.fail[0].errorMessage, /stage=final_identity/);
    assert.equal(calls.logs[0].args[1].delivery, status === 'failed' ? 'delivered' : status);
    assert.doesNotMatch(JSON.stringify(calls), /PRIVATE/);
  });
}

test('unknown page error and failed-report communication are sanitized and visible', async () => {
  const { calls, run } = fixture({ pageError: Object.assign(new Error('token=PRIVATE'),
    { code: 'PRIVATE', stage: 'PRIVATE' }), transportError: new Error('PRIVATE') });
  await run();
  assert.equal(calls.complete.length, 0);
  assert.equal(calls.fail.length, 1);
  assert.equal(calls.fail[0].errorCode, 'IDENTITY_LOOKUP_FAILED');
  assert.equal(calls.logs[0].args[1].delivery, 'unknown');
  assert.doesNotMatch(JSON.stringify(calls), /PRIVATE/);
});

test('legacy candidate lookup retains its receipt shape', async () => {
  const { calls, run } = fixture({ legacy: true });
  await run();
  assert.equal(calls.confirm, 0);
  assert.equal(calls.complete[0].candidates[0].canonicalPlatformUid, 'account-1');
  assert.equal(calls.logs[0].args[1].delivery, 'delivered');
});

for (const code of ['CONTENT_DOCUMENT_CHANGED', 'CONTENT_DOCUMENT_UNAVAILABLE', 'CONTENT_SCRIPT_REFRESH_REQUIRED']) {
  test(`initialization diagnosis is preserved without raw text: ${code}`, async () => {
    const { calls, run } = fixture({ status: 'failed', pageError: Object.assign(new Error('token=PRIVATE'), { code }) });
    await run();
    assert.equal(calls.fail[0].errorCode, code);
    assert.match(calls.fail[0].errorMessage, /stage=initialization/);
    assert.doesNotMatch(JSON.stringify(calls), /PRIVATE/);
  });
}
