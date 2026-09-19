const test = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const modulePath = pathToFileURL(path.join(__dirname, '../frontend/dashboard/src/auth/employeeSession.js')).href;
const load = () => import(modulePath);
const now = 1800000000000;
const good = () => ({ data: { user: { id: '8', name: '员工' }, expiresAt: now + 100000, csrfToken: 'a'.repeat(43) } });
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
async function fixture(overrides = {}) {
  const { createEmployeeSessionController } = await load();
  const timers = new Map(); let counter = 0;
  const api = { get: async () => good(), post: async () => undefined, ...overrides };
  const c = createEmployeeSessionController({ api, now: () => now, setTimer: (fn, ms) => { const id = ++counter; timers.set(id, { fn, ms }); return id; }, clearTimer: id => timers.delete(id) });
  return { c, api, timers };
}
test('login destinations are local, normalized and never auth loops', async () => {
  const { loginDestination, authorizationHref, callbackMessage } = await load();
  for (const value of [undefined, '', '//evil.test', 'https://evil.test', '/a/..//evil.test', '/%5cevil', '/login?returnPath=/', '/api/auth/feishu/start', '/LOGIN', '/x\ny', '%']) assert.equal(loginDestination(value), '/live-data');
  const destination = '/competitors?tab=benchmark&productId=1#section';
  assert.equal(loginDestination(destination), destination);
  assert.equal(new URL(authorizationHref(destination), 'https://local.test').searchParams.get('returnPath'), destination);
  assert.equal(callbackMessage('token-secret'), '');
  assert.match(callbackMessage('EMPLOYEE_IDENTITY_REJECTED'), /本公司/);
});
test('controller keeps CSRF in memory only and validates identity responses', async () => {
  const f = await fixture(); await f.c.refresh();
  assert.equal(f.c.snapshot().phase, 'authenticated');
  assert.deepEqual(f.c.snapshot().user, { id: '8', name: '员工' });
  assert.ok(!JSON.stringify(f.c.snapshot()).includes('a'.repeat(43)));
  let call;
  f.api.post = async (...args) => { call = args; };
  await f.c.logout();
  assert.equal(call[0], '/api/auth/logout');
  assert.equal(call[2].headers['X-CSRF-Token'], 'a'.repeat(43));
  assert.equal(f.c.snapshot().phase, 'anonymous');
  for (const data of [{}, { ...good().data, csrfToken: '' }, { ...good().data, user: { name: '员工' } }, { ...good().data, expiresAt: 'tomorrow' }]) {
    f.api.get = async () => ({ data }); await f.c.refresh();
    assert.equal(f.c.snapshot().phase, 'unavailable');
  }
  f.c.dispose(); assert.equal(f.timers.size, 0);
});
test('401, 403 and failures remain distinct and raw error strings are not displayed', async () => {
  for (const [status, expected] of [[401, 'anonymous'], [403, 'denied'], [503, 'unavailable'], [404, 'unavailable'], [undefined, 'unavailable']]) {
    const f = await fixture({ get: async () => { throw Object.assign(new Error('secret upstream URL'), { status }); } });
    await f.c.refresh(); assert.equal(f.c.snapshot().phase, expected);
    assert.ok(!JSON.stringify(f.c.snapshot()).includes('secret')); f.c.dispose();
  }
});
test('late reads cannot resurrect a completed logout or overwrite newer status', async () => {
  const f = await fixture(); await f.c.refresh();
  const pending = deferred(); f.api.get = () => pending.promise;
  const reading = f.c.refresh();
  await f.c.logout(); pending.resolve(good()); await reading;
  assert.equal(f.c.snapshot().phase, 'anonymous');
  const old = deferred(); f.api.get = () => old.promise;
  const oldRead = f.c.refresh();
  f.api.get = async () => { throw { status: 403 }; }; await f.c.refresh();
  old.resolve(good()); await oldRead;
  assert.equal(f.c.snapshot().phase, 'denied'); f.c.dispose();
});
test('logout failure is explicit, not retried; concurrent clicks only send once', async () => {
  const f = await fixture(); await f.c.refresh();
  const pending = deferred(); let writes = 0;
  f.api.post = () => { writes++; return pending.promise; };
  const first = f.c.logout(); await f.c.logout(); await f.c.refresh();
  assert.equal(writes, 1); assert.equal(f.c.snapshot().busy, true);
  pending.reject({ status: 503 }); await first;
  assert.equal(f.c.snapshot().phase, 'authenticated'); assert.match(f.c.snapshot().error, /未确认/);
  assert.equal(writes, 1); f.c.dispose();
});
test('absolute expiry clears local state; dispose suppresses outstanding reads', async () => {
  const f = await fixture(); await f.c.refresh();
  const expiry = [...f.timers.values()].find(t => t.ms === 100000);
  assert.ok(expiry); expiry.fn();
  assert.equal(f.c.snapshot().phase, 'anonymous'); assert.match(f.c.snapshot().message, /到期/);
  const pending = deferred(); f.api.get = () => pending.promise;
  const reading = f.c.refresh(); f.c.dispose(); const before = f.c.snapshot();
  pending.resolve(good()); await reading; assert.equal(f.c.snapshot(), before);
  assert.equal(f.timers.size, 0);
});
test('read and write timeouts fail visibly without retrying an uncertain write', async () => {
  const f = await fixture();
  const waitForAbort = signal => new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
  f.api.get = (url, options) => waitForAbort(options.signal);
  const reading = f.c.refresh(); [...f.timers.values()].find(t => t.ms === 12000).fn(); await reading;
  assert.equal(f.c.snapshot().phase, 'unavailable');
  f.api.get = async () => good(); await f.c.refresh();
  let writes = 0;
  f.api.post = (url, body, options) => { writes++; return waitForAbort(options.signal); };
  const writing = f.c.logout(); [...f.timers.values()].find(t => t.ms === 12000).fn(); await writing;
  assert.equal(writes, 1); assert.match(f.c.snapshot().error, /未确认/);
  f.c.dispose();
});
