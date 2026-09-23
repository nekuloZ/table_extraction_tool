const test = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const load = file => import(pathToFileURL(path.resolve(__dirname, '../frontend/dashboard/src/streamers/lib/' + file + '.js')).href);
const id = '12345678-1234-4123-8123-123456789012';
const input = { name: '恢复主播', stage: 'trialing', startDate: '2026-09-23', productIds: [1], notes: '原备注' };
const receipt = { operation: { operationId: id, resultRevision: 1, replayed: true }, streamer: { id: 7 } };
const memory = () => { const data = new Map(); return { data, getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) }; };

test('literal legacy v1 backup remains readable without migration or automatic POST', async () => {
  const { createRequestStore } = await load('create-request-storage');
  const { createStreamerWriter } = await load('create-streamer');
  for (const savedReceipt of [null, receipt]) {
    const storage = memory(), key = 'workbench:streamer-create:v1:8';
    const raw = JSON.stringify({ version: 1, employeeId: '8', body: { ...input, requestId: id }, receipt: savedReceipt });
    storage.setItem(key, raw);
    let posts = 0;
    const writer = createStreamerWriter({
      post: async (path, body) => { posts++; assert.equal(body.requestId, id); return { data: receipt }; },
      get: async () => ({ data: [{ id: 7, revision: 9 }] }),
    }, { requestStore: createRequestStore(storage, '8'), newId: () => { throw Error('must reuse'); } });
    assert.equal(posts, 0); assert.equal(storage.getItem(key), raw);
    assert.equal((await writer.submit(input)).streamer.revision, 9);
    assert.equal(posts, savedReceipt ? 0 : 1); assert.equal(storage.getItem(key), null);
  }
});

test('creation and lifecycle storage scopes do not consume or overwrite each other', async () => {
  const { createRequestStore } = await load('create-request-storage');
  const storage = memory(), create = createRequestStore(storage, '8');
  const lifecycle = createRequestStore(storage, '8', 'lifecycle');
  create.begin({ ...input, requestId: id });
  assert.equal(lifecycle.read(), null);
  lifecycle.begin({ action: 'end_cooperation', streamerId: 7, requestId: 'other' });
  assert.equal(create.read().body.requestId, id);
  lifecycle.clear('other'); assert.ok(create.read());
  assert.equal(createRequestStore(storage, '9', 'lifecycle').read(), null);
  assert.throws(() => createRequestStore(storage, '8', 'global'), /范围/);
});

test('single request store isolates employees and refuses stale overwrite/clear', async () => {
  const { createRequestStore } = await load('create-request-storage');
  const storage = memory(), a = createRequestStore(storage, '8'), b = createRequestStore(storage, '9');
  assert.equal(a.read(), null); a.begin({ ...input, requestId: id });
  assert.equal(b.read(), null);
  a.saveReceipt(id, receipt);
  assert.deepEqual(a.read().receipt, receipt);
  assert.throws(() => a.begin({ ...input, requestId: 'other' }), /未核清|变化/);
  assert.throws(() => a.clear('other'), /变化/);
  a.clear(id); a.begin({ ...input, requestId: 'new' });
  assert.throws(() => a.saveReceipt(id, receipt), /变化/);
  assert.equal(a.read().body.requestId, 'new');
});

test('storage errors and corrupt records are not interpreted as no pending request', async () => {
  const { createRequestStore } = await load('create-request-storage');
  const { createStreamerWriter } = await load('create-streamer');
  const storage = memory(), store = createRequestStore(storage, '8');
  let posts = 0;
  storage.setItem = () => { throw Error('quota'); };
  const writer = createStreamerWriter({ post: async () => { posts++; } }, { requestStore: store, expectedEmployeeId: '8', newId: () => id });
  await assert.rejects(writer.submit(input), /备份/); assert.equal(posts, 0);
  storage.getItem = () => '{broken';
  assert.throws(() => createStreamerWriter({}, { requestStore: store }), /备份/);
  assert.throws(() => createRequestStore(memory(), ''), /员工/);
});

test('new writer restores same request without auto POST, keeps it after 401 then reads current record', async () => {
  const { createRequestStore } = await load('create-request-storage');
  const { createStreamerWriter } = await load('create-streamer');
  const storage = memory(); const store = () => createRequestStore(storage, '8'); const posts = [];
  let failure = 'lost';
  const api = { post: async (path, body, options) => {
    assert.equal(store().read().body.requestId, id); // persisted BEFORE HTTP
    posts.push({ body, options });
    if (failure) throw Object.assign(Error(failure), { status: failure === 'expired' ? 401 : undefined });
    return { data: { ...receipt, credentialsMustNotPersist: 'private', streamer: { id: 7, name: 'old receipt' } } };
  }, get: async () => ({ data: [{ id: 7, revision: 4, name: 'current' }] }) };
  await assert.rejects(createStreamerWriter(api, { requestStore: store(), expectedEmployeeId: '8', newId: () => id }).submit(input), /lost/);
  const restored = createStreamerWriter(api, { requestStore: store(), expectedEmployeeId: '8', newId: () => { throw Error('must reuse'); } });
  assert.equal(posts.length, 1); assert.equal(restored.pending().requestId, id);
  assert.deepEqual(restored.pending().body, { ...input, requestId: id });
  failure = 'expired'; await assert.rejects(restored.submit(input), /expired/);
  assert.ok(store().read()); failure = null;
  assert.equal((await restored.submit(input)).streamer.name, 'current');
  assert.equal(store().read(), null); assert.deepEqual(posts[0], posts[2]);
});

test('receipt persisted across reload retries only readback; failed clear cannot announce completion', async () => {
  const { createRequestStore } = await load('create-request-storage');
  const { createStreamerWriter } = await load('create-streamer');
  const storage = memory(), store = createRequestStore(storage, '8'); let posts = 0, failRead = true;
  const api = { post: async () => { posts++; return { data: { ...receipt, other: 'not stored' } }; }, get: async () => {
    if (failRead) throw Error('read lost'); return { data: [{ id: 7, name: 'current' }] };
  } };
  await assert.rejects(createStreamerWriter(api, { requestStore: store, newId: () => id }).submit(input), /read lost/);
  assert.deepEqual(store.read().receipt, receipt);
  const restored = createStreamerWriter(api, { requestStore: store }); failRead = false;
  const remove = storage.removeItem; storage.removeItem = () => { throw Error('denied'); };
  await assert.rejects(restored.submit(input), /备份/); assert.equal(posts, 1); assert.ok(restored.pending());
  storage.removeItem = remove; await restored.submit(input);
  assert.equal(posts, 1); assert.equal(store.read(), null);
});

test('malformed persisted payload/receipt blocks restore instead of inventing a new request', async () => {
  const { createRequestStore } = await load('create-request-storage');
  const { createStreamerWriter } = await load('create-streamer');
  for (const body of [{ ...input, requestId: 'invalid' }, { ...input, requestId: id, startDate: '2026-02-30' }]) {
    const storage = memory(), store = createRequestStore(storage, '8'); store.begin(body);
    assert.throws(() => createStreamerWriter({}, { requestStore: store }), /备份/);
    assert.ok(store.read());
  }
  const storage = memory(), store = createRequestStore(storage, '8'); store.begin({ ...input, requestId: id });
  store.saveReceipt(id, { ...receipt, operation: { ...receipt.operation, operationId: 'wrong' } });
  assert.throws(() => createStreamerWriter({}, { requestStore: store }), /备份/);
});
