const test = require('node:test');
const assert = require('node:assert/strict');
const { createFeishuAuthClient } = require('../src/services/feishu-auth-client');
const { AuthError, createAuthorizationProof } = require('../src/domain/employee-auth');
const healthy = { is_activated: true, is_frozen: false, is_resigned: false, is_exited: false, is_unjoin: false };
const config = { appId: 'cli_test', appSecret: 'fixture-secret', tenantKey: 'company', publicBaseUrl: 'http://127.0.0.1:27890', allowHttp: true };
const identity = { code: 0, data: { open_id: 'ou_1', tenant_key: 'company', name: '员工', email: 'not-retained' } };
const member = { code: 0, data: { user: { open_id: 'ou_1', status: healthy, mobile: 'not-retained' } } };
const token = () => ({ access_token: 'user-token', expires_in: 3600, token_type: 'Bearer', refresh_token: 'discard-me' });
const appToken = () => ({ code: 0, tenant_access_token: 'app-token', expire: 7200 });
const exchange = () => ({ code: 'one-use-code', verifier: createAuthorizationProof().verifier });
const errorCode = (code, status) => e => e instanceof AuthError && e.code === code && (!status || e.status === status);
function fixture(values, options = {}) {
  const requests = [];
  const client = createFeishuAuthClient({ ...config, ...options, fetchImpl: async (url, init) => {
    requests.push({ url, ...init });
    assert.ok(values.length, 'unexpected request');
    const result = values.shift();
    if (result instanceof Error) throw result;
    return result instanceof Response ? result : Response.json(result);
  } });
  return { client, requests };
}
test('fixed authorize endpoint/callback, S256 and no offline scope', () => {
  const { client } = fixture([]), proof = createAuthorizationProof();
  const url = new URL(client.authorizationUrl(proof));
  assert.equal(url.origin + url.pathname, 'https://accounts.feishu.cn/open-apis/authen/v1/authorize');
  assert.equal(url.searchParams.get('redirect_uri'), config.publicBaseUrl + '/api/auth/feishu/callback');
  assert.equal(url.searchParams.get('state'), proof.state);
  assert.equal(url.searchParams.get('code_challenge'), proof.challenge);
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('scope'), null);
});
test('missing configuration and unapproved HTTP fail closed', () => {
  for (const patch of [{ appId: '' }, { appSecret: '' }, { tenantKey: '' }, { allowHttp: false }, { allowHttp: 'true' }, { publicBaseUrl: 'https://user:pass@example.com' }, { publicBaseUrl: 'https://example.com/path' }, { publicBaseUrl: 'https://example.com/?x=1' }, { publicBaseUrl: 'file:///test' }]) assert.throws(() => fixture([], patch), errorCode('EMPLOYEE_AUTH_NOT_CONFIGURED', 503));
});
test('actual client/domain chain returns verified identity but no tokens', async () => {
  const { client, requests } = fixture([token(), identity, appToken(), member], { now: () => 1000000 });
  const args = exchange();
  assert.deepEqual(await client.authenticate(args), { identity: { appId: 'cli_test', tenantKey: 'company', openId: 'ou_1', name: '员工' }, verifiedAt: 1000000 });
  assert.equal(requests[0].url, 'https://open.feishu.cn/open-apis/authen/v2/oauth/token');
  assert.equal(requests[0].headers['Content-Type'], 'application/json; charset=utf-8');
  const body = JSON.parse(requests[0].body);
  assert.equal(body.code_verifier, args.verifier);
  assert.equal(body.grant_type, 'authorization_code');
  assert.equal(body.redirect_uri, config.publicBaseUrl + '/api/auth/feishu/callback');
  assert.equal(body.client_secret, config.appSecret);
  assert.equal(requests[1].headers.Authorization, 'Bearer user-token');
  assert.equal(requests[3].headers.Authorization, 'Bearer app-token');
  assert.equal(requests[3].url, 'https://open.feishu.cn/open-apis/contact/v3/users/ou_1?user_id_type=open_id');
  requests.forEach(r => assert.equal(r.redirect, 'error'));
});
test('other tenant stops before member lookup', async () => {
  const { client, requests } = fixture([token(), { ...identity, data: { ...identity.data, tenant_key: 'other' } }]);
  await assert.rejects(client.authenticate(exchange()), errorCode('EMPLOYEE_IDENTITY_REJECTED', 403));
  assert.equal(requests.length, 2);
});
test('wrong member, inactive and incomplete status fail verification', async () => {
  for (const [user, code] of [[{ open_id: 'wrong', status: healthy }, 'EMPLOYEE_IDENTITY_REJECTED'], [{ open_id: 'ou_1', status: { ...healthy, is_resigned: true } }, 'EMPLOYEE_INACTIVE'], [{ open_id: 'ou_1' }, 'EMPLOYEE_STATUS_UNAVAILABLE']]) {
    const { client } = fixture([appToken(), { code: 0, data: { user } }]);
    await assert.rejects(client.verifyMember('ou_1'), errorCode(code));
  }
});
test('data range errors and outages are unavailable, not resignation; no raw errors escape', async () => {
  for (const response of [{ code: 41050, msg: 'fixture-secret' }, { code: 99991672 }, new Response('fixture-secret', { status: 429 }), new Response('fixture-secret', { status: 503 }), new Error('fixture-secret user-token'), new Response('not json'), { code: 0 }]) {
    const { client } = fixture([appToken(), response]);
    await assert.rejects(client.verifyMember('ou_1'), e => {
      assert.equal(e.status, 503);
      assert.notEqual(e.code, 'EMPLOYEE_INACTIVE');
      assert.ok(!String(e.stack).includes('fixture-secret'));
      assert.ok(!JSON.stringify(e).includes('fixture-secret'));
      return true;
    });
  }
});
test('app token single-flight, actual TTL expiry and failed fetch is not cached', async () => {
  let time = 1000000;
  const { client, requests } = fixture([appToken(), member, member, member, appToken(), member], { now: () => time });
  await Promise.all([client.verifyMember('ou_1'), client.verifyMember('ou_1')]);
  assert.equal(requests.filter(r => r.method === 'POST').length, 1);
  time += 1000;
  await client.verifyMember('ou_1');
  time += 7200 * 1000;
  await client.verifyMember('ou_1');
  assert.equal(requests.filter(r => r.method === 'POST').length, 2);
  const broken = fixture([new Error('network'), appToken(), member]);
  await assert.rejects(broken.client.verifyMember('ou_1'));
  await broken.client.verifyMember('ou_1');
});
test('bad codes are not retried; user-info inactive error is distinct', async () => {
  const events = [];
  for (const response of [{ code: 20049 }, { error: 'invalid_grant', error_description: 'private' }]) {
    const { client, requests } = fixture([response], { logAuthEvent: event => events.push(event) });
    await assert.rejects(client.authenticate(exchange()), errorCode('EMPLOYEE_AUTHORIZATION_REJECTED', 401));
    assert.equal(requests.length, 1);
  }
  assert.deepEqual(events, [
    { stage: 'authorization_exchange_provider_rejected', providerCode: 20049 },
    { stage: 'authorization_exchange_provider_rejected', providerCode: null },
  ]);
  assert.ok(!JSON.stringify(events).includes('private'));
  const { client } = fixture([token(), { code: 20021 }]);
  await assert.rejects(client.authenticate(exchange()), errorCode('EMPLOYEE_INACTIVE', 403));
});
test('timeouts and oversized responses are bounded and sanitized', async () => {
  const client = createFeishuAuthClient({ ...config, timeoutMs: 15, fetchImpl: (_url, { signal }) => new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new Error('private')), { once: true })) });
  await assert.rejects(client.verifyMember('ou_1'), errorCode('EMPLOYEE_PROVIDER_UNAVAILABLE', 503));
  const big = fixture([new Response('x'.repeat(1024 * 1024 + 1))]);
  await assert.rejects(big.client.verifyMember('ou_1'), errorCode('EMPLOYEE_PROVIDER_UNAVAILABLE', 503));
});

test('malformed token responses stop before identity lookup', async () => {
  for (const patch of [{ access_token: '' }, { access_token: 'header\ninjection' }, { expires_in: 0 }, { expires_in: '3600' }, { token_type: 'unknown' }]) {
    const { client, requests } = fixture([{ ...token(), ...patch }]);
    await assert.rejects(client.authenticate(exchange()), errorCode('EMPLOYEE_PROVIDER_UNAVAILABLE', 503));
    assert.equal(requests.length, 1);
  }
});
test('v2 token response without token_type is accepted only after member verification', async () => {
  const { client, requests } = fixture([{ ...token(), token_type: undefined }, identity, appToken(), member]);
  const result = await client.authenticate(exchange());
  assert.equal(result.identity.openId, 'ou_1');
  assert.equal(requests.length, 4);
  assert.equal(requests[0].url, 'https://open.feishu.cn/open-apis/authen/v2/oauth/token');
});
test('expired code is rejected on HTTP 400; unknown/provider configuration codes do not imply resignation', async () => {
  const rejected = fixture([Response.json({ code: 20004 }, { status: 400 })]);
  await assert.rejects(rejected.client.authenticate(exchange()), errorCode('EMPLOYEE_AUTHORIZATION_REJECTED', 401));
  for (const code of [20002, 20050, 20072, 987654]) {
    const { client } = fixture([{ code, msg: 'fixture-secret' }]);
    await assert.rejects(client.authenticate(exchange()), errorCode('EMPLOYEE_PROVIDER_UNAVAILABLE', 503));
  }
});
test('verification uses request start, and does not extend evidence by response latency', async () => {
  let time = 1000000;
  let count = 0;
  const client = createFeishuAuthClient({ ...config, now: () => time, fetchImpl: async () => {
    count += 1;
    if (count === 1) return Response.json(appToken());
    time += 10000;
    return Response.json(member);
  } });
  assert.equal((await client.verifyMember('ou_1')).verifiedAt, 1000000);
});
test('malformed local parameters make no network calls', async () => {
  const { client, requests } = fixture([]);
  assert.throws(() => client.authorizationUrl({ state: 'short', challenge: 'short' }), errorCode('EMPLOYEE_AUTHORIZATION_REJECTED'));
  await assert.rejects(client.authenticate({ code: 'code', verifier: 'short' }), errorCode('EMPLOYEE_AUTHORIZATION_REJECTED'));
  await assert.rejects(client.verifyMember('../other'), errorCode('EMPLOYEE_IDENTITY_REJECTED'));
  assert.equal(requests.length, 0);
});
