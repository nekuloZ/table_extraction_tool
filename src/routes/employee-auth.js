const express = require('express');
const rateLimit = require('express-rate-limit');
const { SESSION_COOKIE, BINDING_COOKIE, credential, authOrigin, cookie, csrfToken, requireCsrf, publicAuthError } = require('../auth/employee-http');
const { AuthError } = require('../domain/employee-auth');

function scalar(query, key, { required = false, max = 8192 } = {}) {
  const value = query[key];
  if (value === undefined && !required) return undefined;
  if (typeof value !== 'string' || !value || value.length > max || /[\x00-\x1f\x7f]/.test(value)) {
    throw new AuthError('EMPLOYEE_AUTH_REQUEST_INVALID', 400);
  }
  return value;
}
function createEmployeeAuthRouter({ service, publicBaseUrl, allowHttp = false, logAuthEvent = () => {} } = {}) {
  const base = authOrigin(publicBaseUrl, allowHttp);
  if (!['startAuthorization', 'finishAuthorization', 'readSession', 'logout'].every(key => typeof service?.[key] === 'function')) {
    throw new AuthError('EMPLOYEE_AUTH_NOT_CONFIGURED', 503);
  }
  const router = express.Router();
  const audit = event => {
    try { logAuthEvent(event); } catch { /* Observability must never affect login. */ }
  };
  const options = { httpOnly: true, sameSite: 'lax', secure: base.protocol === 'https:', path: '/' };
  const bindingOptions = { ...options, path: '/api/auth/feishu' };
  router.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', Pragma: 'no-cache', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'" });
    // Express implicitly maps HEAD to GET. OAuth GET handlers must never run for HEAD.
    if (req.method === 'HEAD') return res.status(405).end();
    next();
  });
  const authorizationLimiter = rateLimit({ windowMs: 60000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false,
    handler: (req, res) => res.status(429).json({ code: 'EMPLOYEE_AUTH_RATE_LIMITED', error: '登录请求过于频繁，请稍后重试' }) });
  router.get('/feishu/start', authorizationLimiter, async (req, res) => {
    const result = await service.startAuthorization({ returnPath: scalar(req.query, 'returnPath', { max: 2048 }) });
    res.cookie(BINDING_COOKIE, result.bindingToken, { ...bindingOptions, expires: new Date(result.expiresAt) });
    audit({ stage: 'authorization_started' });
    // No redirect HTML body containing state. Callback URI comes from configured client, not request Host.
    res.status(302).location(result.url).end();
  });
  router.get('/feishu/callback', authorizationLimiter, async (req, res) => {
    audit({ stage: 'callback_received' });
    const state = scalar(req.query, 'state', { required: true, max: 43 });
    const code = scalar(req.query, 'code');
    const providerError = scalar(req.query, 'error', { max: 256 });
    if (!credential(state) || Boolean(code) === Boolean(providerError)) throw new AuthError('EMPLOYEE_AUTH_REQUEST_INVALID', 400);
    const result = await service.finishAuthorization({ state, code, providerError, bindingToken: cookie(req, BINDING_COOKIE) });
    res.clearCookie(BINDING_COOKIE, bindingOptions);
    // Expires is absolute; do not use res.cookie(maxAge), which computes a fresh expiry from response time.
    res.cookie(SESSION_COOKIE, result.token, { ...options, expires: new Date(result.expiresAt) });
    audit({ stage: 'session_created' });
    res.status(303).location(result.returnPath).end();
  });
  router.get('/me', async (req, res) => {
    const token = cookie(req, SESSION_COOKIE);
    const session = await service.readSession(token);
    res.json({ data: { user: { id: session.user.id, name: session.user.name }, expiresAt: session.expiresAt, csrfToken: csrfToken(token) } });
  });
  router.post('/logout', async (req, res) => {
    const token = cookie(req, SESSION_COOKIE);
    requireCsrf(req, token, base.origin);
    // Revocation also works during a provider outage. No need to refresh membership to log out.
    await service.logout(token);
    res.clearCookie(SESSION_COOKIE, options);
    res.status(204).end();
  });
  router.use((req, res) => {
    const known = ['/feishu/start', '/feishu/callback', '/me', '/logout'].includes(req.path);
    res.status(known ? 405 : 404).json({ code: known ? 'EMPLOYEE_AUTH_METHOD_INVALID' : 'EMPLOYEE_AUTH_ROUTE_NOT_FOUND', error: '无效的登录接口请求' });
  });
  router.use((error, req, res, next) => {
    const { code, status, message } = publicAuthError(error);
    if (req.path === '/feishu/callback') {
      audit({ stage: 'callback_rejected', code });
    }
    if (req.path === '/feishu/callback' && req.get('Accept')?.includes('text/html')) {
      // Clear sensitive callback query from the next navigation; never forward provider text.
      return res.status(303).location('/login?' + new URLSearchParams({ error: code })).end();
    }
    // Do not forward credential-bearing request URLs/errors to the application's generic logger.
    res.status(status).json({ code, error: message });
  });
  return router;
}

module.exports = { createEmployeeAuthRouter };
