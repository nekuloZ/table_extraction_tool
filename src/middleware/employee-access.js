const { AuthError, MEMBER_FRESH_MS } = require('../domain/employee-auth');
const { SESSION_COOKIE, authOrigin, cookie, requireCsrf, publicAuthError } = require('../auth/employee-http');

function loginLocation(req) {
  const candidate = req.originalUrl;
  // Never reflect an absolute/protocol-relative destination or credential-bearing auth URL.
  let destination = '/';
  if (typeof candidate === 'string' && candidate.length <= 2048 && candidate.startsWith('/') &&
      !candidate.startsWith('//') && !/[\\\x00-\x20\x7f]/.test(candidate)) {
    try {
      const decoded = decodeURIComponent(candidate);
      const url = new URL(candidate, 'https://workbench.invalid');
      if (!/[\\\x00-\x20\x7f]/.test(decoded) && !decoded.startsWith('//') &&
          !url.pathname.startsWith('//') && url.origin === 'https://workbench.invalid') destination = url.pathname + url.search;
    } catch { /* use station root */ }
  }
  return '/login?' + new URLSearchParams({ returnPath: destination });
}

// No route or device exemptions here. Mount only after narrowly served public resources.
function createEmployeeAccess({ service, publicBaseUrl, allowHttp = false, now = Date.now,
  setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  const base = authOrigin(publicBaseUrl, allowHttp);
  if (typeof service?.readSession !== 'function') throw new AuthError('EMPLOYEE_AUTH_NOT_CONFIGURED', 503);
  return async (req, res, next) => {
    // Existing media/SSE handlers set their own cache policy after this middleware.
    // Preserve SSE's no-transform while preventing a downstream policy from enabling storage.
    const setHeader = res.setHeader;
    res.setHeader = function(name, value) {
      if (String(name).toLowerCase() === 'cache-control') value = String(value).includes('no-transform') ? 'no-store, no-transform' : 'no-store';
      return setHeader.call(this, name, value);
    };
    res.set({ 'Cache-Control': 'no-store', Pragma: 'no-cache', 'Referrer-Policy': 'no-referrer' });
    try {
      const token = cookie(req, SESSION_COOKIE);
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) requireCsrf(req, token, base.origin);
      const session = await service.readSession(token);
      const time = now();
      if (!Number.isSafeInteger(time) || !session || typeof session.user?.id !== 'string' || !/^\d+$/.test(session.user.id) ||
          typeof session.user.name !== 'string' || !Number.isSafeInteger(session.expiresAt) ||
          !Number.isSafeInteger(session.validUntil) || session.validUntil <= time ||
          session.validUntil > session.expiresAt || session.validUntil > time + MEMBER_FRESH_MS) {
        throw new AuthError('EMPLOYEE_SESSION_INVALID', 401);
      }
      if (req.destroyed || res.destroyed) return;
      // Trust only server-verified identity; do not copy request headers/body, raw token or provider IDs.
      req.employee = Object.freeze({ id: session.user.id, name: session.user.name, validUntil: session.validUntil });
      // The existing event endpoint is the only SSE producer. Reconnect rechecks identity.
      // Do not expire an admitted ordinary write response mid-transaction: it may already commit.
      if (/^\/api\/events\/?$/i.test(req.path)) {
        const timer = setTimer(() => {
          cleanup();
          if (!res.headersSent) res.status(401);
          res.end();
        }, session.validUntil - time);
        timer?.unref?.();
        function cleanup() {
          clearTimer(timer);
          res.off('finish', cleanup);
          res.off('close', cleanup);
        }
        res.once('finish', cleanup);
        res.once('close', cleanup);
      }
      next();
    } catch (error) {
      const { code, status, message } = publicAuthError(error);
      if (status === 401 && req.method === 'GET' && !/^\/api(?:\/|$)/i.test(req.path) && req.get('Accept')?.includes('text/html')) {
        return res.status(303).location(loginLocation(req)).end();
      }
      // Do not send credential-bearing auth exceptions into the general application logger.
      res.status(status).json({ code, error: message });
    }
  };
}
module.exports = { createEmployeeAccess };
