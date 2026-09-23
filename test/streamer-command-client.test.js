const test = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const load = file => import(pathToFileURL(path.resolve(__dirname, '../frontend/dashboard/src/streamers/lib/' + file + '.js')).href);
const id = '12345678-1234-4123-8123-123456789012';
const input = { streamerId: 7, action: 'end_cooperation', expectedRevision: 3, reason: '结束合作', endDate: '2026-09-23' };
const result = { streamer: { id: 7, revision: 4, name: 'old' }, operation: { operationId: id, resultRevision: 4, replayed: true } };
const messages = { invalidBackup: '备份无法核对', differentRequest: '保留原请求', invalidReceipt: '回执无法核对' };
// This adapter tests the extracted protocol, not a shipped lifecycle UI or backend integration.
const adapter = overrides => ({
  normalize: value => ({ streamerId: value.streamerId, action: value.action, expectedRevision: value.expectedRevision,
    reason: value.reason, endDate: value.endDate }),
  send: async () => ({ data: result }),
  receiptMatches: (receipt, body) => receipt.streamer.id === body.streamerId,
  readCurrent: async receipt => ({ streamer: { id: receipt.streamer.id, revision: 9 } }),
  messages, ...overrides,
});
const memory = () => { const values = new Map(); return {
  getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key),
}; };

test('shared writer deduplicates in-flight commands, fixes target/content and isolates pending snapshots', async () => {
  const { createStreamerCommandWriter } = await load('streamer-command-writer');
  let release, posts = 0;
  const writer = createStreamerCommandWriter(adapter({ send: async (body, options) => {
    posts++; assert.deepEqual(body, { ...input, requestId: id });
    assert.deepEqual(options, { expectedEmployeeId: '8' });
    await new Promise(resolve => { release = resolve; }); return { data: result };
  } }), { newId: () => id, expectedEmployeeId: '8' });
  const a = writer.submit(input), b = writer.submit({ ...input });
  writer.pending().body.streamerId = 999;
  assert.equal(writer.pending().body.streamerId, 7);
  await assert.rejects(writer.submit({ ...input, streamerId: 8 }), /原请求/);
  await assert.rejects(writer.submit({ ...input, action: 'undo_archive' }), /原请求/);
  await assert.rejects(writer.submit({ ...input, expectedRevision: 4 }), /原请求/);
  release(); assert.deepEqual(await a, await b); assert.equal(posts, 1); assert.equal(writer.pending(), null);
});

test('unknown response and later rejection reuse original command; wrong target receipt stays unresolved', async () => {
  const { createStreamerCommandWriter } = await load('streamer-command-writer');
  const sent = []; let ids = 0;
  const writer = createStreamerCommandWriter(adapter({ send: async body => {
    sent.push(body);
    if (sent.length === 1) throw Error('lost');
    if (sent.length === 2) throw Object.assign(Error('forbidden'), { status: 403 });
    if (sent.length === 3) return { data: { ...result, streamer: { id: 8 } } };
    return { data: result };
  } }), { newId: () => { ids++; return id; } });
  await assert.rejects(writer.submit(input), /lost/);
  await assert.rejects(writer.submit(input), /forbidden/);
  await assert.rejects(writer.submit(input), /回执/);
  assert.ok(writer.pending()); assert.equal(writer.pending().confirmed, false);
  assert.equal((await writer.submit(input)).streamer.revision, 9);
  assert.equal(ids, 1); sent.forEach(body => assert.deepEqual(body, sent[0]));
});

test('stored command restores without auto send, then confirmed receipt only rereads latest state', async () => {
  const { createStreamerCommandWriter } = await load('streamer-command-writer');
  const { createRequestStore } = await load('create-request-storage');
  const storage = memory(), store = () => createRequestStore(storage, '8', 'lifecycle');
  let posts = 0, readFailure = true, ownerChanged = false;
  const spec = adapter({
    send: async body => {
      posts++; assert.deepEqual(store().read().body, body);
      if (posts === 1) throw Error('offline');
      return { data: { ...result, privateExtra: 'must not persist' } };
    },
    readCurrent: async () => { if (readFailure) throw Error('read lost'); return { streamer: { id: 7, revision: 12 } }; },
  });
  const options = { newId: () => id, requestStore: store(), beforeComplete: async () => {
    if (ownerChanged) throw Error('owner changed');
  } };
  await assert.rejects(createStreamerCommandWriter(spec, options).submit(input), /offline/);
  let writer = createStreamerCommandWriter(spec, options);
  assert.equal(posts, 1); assert.deepEqual(writer.pending().body, { ...input, requestId: id });
  await assert.rejects(writer.submit(input), /read lost/);
  assert.deepEqual(store().read().receipt, { streamer: { id: 7 }, operation: result.operation });
  writer = createStreamerCommandWriter(spec, options);
  readFailure = false; ownerChanged = true;
  await assert.rejects(writer.submit(input), /owner changed/);
  assert.ok(store().read()); assert.equal(posts, 2);
  ownerChanged = false;
  assert.equal((await writer.submit(input)).streamer.revision, 12);
  assert.equal(posts, 2); assert.equal(store().read(), null);
});

test('invalid backup blocks recovery without clearing evidence; confirmed wrong target is rejected', async () => {
  const { createStreamerCommandWriter } = await load('streamer-command-writer');
  const { createRequestStore } = await load('create-request-storage');
  for (const bad of [
    { body: { ...input, requestId: 'bad' }, receipt: null },
    { body: { ...input, extra: 'unexpected', requestId: id }, receipt: null },
    { body: { ...input, requestId: id }, receipt: { ...result, streamer: { id: 8 } } },
  ]) {
    const store = createRequestStore(memory(), '8', 'lifecycle'); store.begin(bad.body);
    if (bad.receipt) store.saveReceipt(bad.body.requestId, bad.receipt);
    assert.throws(() => createStreamerCommandWriter(adapter(), { requestStore: store }), /备份/);
    assert.ok(store.read());
  }
});

test('first definite rejection clears only its request, request-conflict never authorizes a new command', async () => {
  const { createStreamerCommandWriter } = await load('streamer-command-writer');
  for (const code of ['REVISION_CONFLICT', 'STREAMER_REQUEST_CONFLICT']) {
    const writer = createStreamerCommandWriter(adapter({ send: async () => {
      throw Object.assign(Error(code), { status: 409, code });
    } }), { newId: () => id });
    await assert.rejects(writer.submit(input), new RegExp(code));
    assert.equal(Boolean(writer.pending()), code === 'STREAMER_REQUEST_CONFLICT');
  }
});

test('nested normalized payload snapshots and send callbacks cannot mutate retained request', async () => {
  const { createStreamerCommandWriter } = await load('streamer-command-writer');
  const values = { ...input, stageChanges: [{ id: 3, stage: 'part_time' }] };
  const normalize = value => ({ ...adapter().normalize(value), stageChanges: value.stageChanges.map(row => ({ ...row })) });
  let calls = 0;
  const writer = createStreamerCommandWriter(adapter({ normalize, send: async body => {
    assert.equal(body.stageChanges[0].stage, 'part_time');
    body.stageChanges[0].stage = 'corrupted';
    if (++calls === 1) throw Error('offline');
    return { data: result };
  } }), { newId: () => id });
  await assert.rejects(writer.submit(values), /offline/);
  writer.pending().body.stageChanges[0].stage = 'also corrupted';
  assert.equal(writer.pending().body.stageChanges[0].stage, 'part_time');
  await writer.submit(values); assert.equal(calls, 2);
});
