const { AuthError, normalizeIdentity, assertActiveMember } = require('../domain/employee-auth');

const API = 'https://open.feishu.cn/open-apis/';
const AUTHORIZE = 'https://accounts.feishu.cn/open-apis/authen/v1/authorize';
// v3 returned 20049 for valid S256 grants in production; use Feishu's v2 endpoint without retrying one-use codes.
const TOKEN = 'https://open.feishu.cn/open-apis/authen/v2/oauth/token';
const MAX_BYTES = 1024 * 1024;
const opaque = value => typeof value === 'string' && value.length > 0 && value.length <= 8192 && !/[\s\x00-\x1f\x7f]/.test(value);
const unavailable = () => new AuthError('EMPLOYEE_PROVIDER_UNAVAILABLE', 503);

function createFeishuAuthClient({ appId, appSecret, tenantKey, publicBaseUrl, allowHttp = false,
  fetchImpl = globalThis.fetch, now = Date.now, timeoutMs = 10000, logAuthEvent = () => {} } = {}) {
  let base;
  try { base = new URL(publicBaseUrl); } catch { /* invalid configuration below */ }
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(appId || '') || !/^[A-Za-z0-9_-]{1,128}$/.test(tenantKey || '') ||
      !opaque(appSecret) || typeof fetchImpl !== 'function' || typeof now !== 'function' ||
      !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000 ||
      !base || base.username || base.password || base.pathname !== '/' || base.search || base.hash ||
      !(base.protocol === 'https:' || (base.protocol === 'http:' && allowHttp === true))) {
    throw new AuthError('EMPLOYEE_AUTH_NOT_CONFIGURED', 503);
  }
  const callback = base.origin + '/api/auth/feishu/callback';
  const audit = event => {
    try { logAuthEvent(event); } catch { /* Observability must never affect login. */ }
  };
  let tenantToken = null;
  let tenantPending = null;

  async function request(url, init, kind) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(url, { ...init, redirect: 'error', signal: controller.signal });
      if (response.status === 429 || response.status >= 500) throw unavailable();
      if (!response.body) throw unavailable();
      const reader = response.body.getReader();
      const chunks = [];
      let size = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > MAX_BYTES) { await reader.cancel(); throw unavailable(); }
          chunks.push(Buffer.from(value));
        }
      } finally { reader.releaseLock(); }
      const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (controller.signal.aborted || !data || typeof data !== 'object' || Array.isArray(data)) throw unavailable();
      // Codes are endpoint-specific; unknown failures must not revoke an employee.
      if (kind === 'exchange' && ([20003, 20004, 20024, 20049, 20065].includes(data.code) || data.error === 'invalid_grant')) {
        audit({ stage: 'authorization_exchange_provider_rejected', providerCode: Number.isSafeInteger(data.code) ? data.code : null });
        throw new AuthError('EMPLOYEE_AUTHORIZATION_REJECTED', 401);
      }
      if (kind === 'identity' && [20008, 20021, 20022, 20023].includes(data.code)) throw new AuthError('EMPLOYEE_INACTIVE', 403);
      if (kind === 'member' && data.code === 41050) throw new AuthError('EMPLOYEE_DIRECTORY_UNAVAILABLE', 503);
      if (!response.ok || (kind === 'exchange' ? (data.code !== undefined && data.code !== 0) : data.code !== 0)) throw unavailable();
      return data;
    } catch (error) {
      if (error instanceof AuthError) throw error;
      // Deliberately discard upstream messages, URLs, causes and token-bearing payloads.
      throw unavailable();
    } finally { clearTimeout(timer); }
  }

  async function getTenantToken() {
    if (tenantToken && now() < tenantToken.expiresAt) return tenantToken.value;
    if (!tenantPending) {
      tenantPending = (async () => {
        const started = now();
        const data = await request(API + 'auth/v3/tenant_access_token/internal', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ app_id: appId, app_secret: appSecret }),
        }, 'tenant');
        if (!opaque(data.tenant_access_token) || !Number.isSafeInteger(data.expire) || data.expire <= 0 || data.expire > 7200) throw unavailable();
        // Use provider TTL, with a small margin; no global cache shared across apps.
        const expiresAt = started + data.expire * 1000 - Math.min(30000, data.expire * 100);
        if (now() >= expiresAt) throw unavailable();
        tenantToken = { value: data.tenant_access_token, expiresAt };
        return tenantToken.value;
      })();
    }
    try { return await tenantPending; } finally { tenantPending = null; }
  }
  async function verifyMember(openId) {
    if (typeof openId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(openId)) throw new AuthError('EMPLOYEE_IDENTITY_REJECTED', 403);
    const bearer = await getTenantToken();
    const started = now();
    const data = await request(API + 'contact/v3/users/' + encodeURIComponent(openId) + '?user_id_type=open_id', {
      method: 'GET', headers: { Authorization: `Bearer ${bearer}` },
    }, 'member');
    assertActiveMember(data.data?.user, openId);
    return { verifiedAt: started };
  }

  return {
    authorizationUrl({ state, challenge } = {}) {
      if (![state, challenge].every(v => typeof v === 'string' && /^[A-Za-z0-9_-]{43}$/.test(v))) throw new AuthError('EMPLOYEE_AUTHORIZATION_REJECTED', 401);
      const url = new URL(AUTHORIZE);
      url.search = new URLSearchParams({ client_id: appId, response_type: 'code', redirect_uri: callback, state, code_challenge: challenge, code_challenge_method: 'S256' }).toString();
      return url.href;
    },
    // Caller must atomically consume the browser-bound OAuth transaction first.
    // This module neither accepts browser-provided identity nor creates a session.
    async authenticate({ code, verifier } = {}) {
      if (!opaque(code) || typeof verifier !== 'string' || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) throw new AuthError('EMPLOYEE_AUTHORIZATION_REJECTED', 401);
      const token = await request(TOKEN, {
        method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ grant_type: 'authorization_code', client_id: appId, client_secret: appSecret, code, redirect_uri: callback, code_verifier: verifier }),
      }, 'exchange');
      if (!opaque(token.access_token) || (token.token_type !== undefined && token.token_type !== 'Bearer') ||
          !Number.isSafeInteger(token.expires_in) || token.expires_in <= 0) throw unavailable();
      const info = await request(API + 'authen/v1/user_info', { method: 'GET', headers: { Authorization: `Bearer ${token.access_token}` } }, 'identity');
      const identity = normalizeIdentity(info.data, { appId, tenantKey });
      const status = await verifyMember(identity.openId);
      return { identity, verifiedAt: status.verifiedAt };
    },
    verifyMember,
  };
}

module.exports = { createFeishuAuthClient };
