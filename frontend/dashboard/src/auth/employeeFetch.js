export function employeeAuthEnabled(doc = globalThis.document) {
  return doc?.querySelector('meta[name="workbench-employee-auth"]')?.content === 'enabled';
}

function sessionError(status = 503) {
  const message = status === 401 ? '登录已失效，请通过“登录与退出”重新登录。'
    : status === 403 ? '员工身份核验未通过，请重新检查登录状态。'
      : '暂时无法核验登录状态，本次操作未发送，请稍后重试。';
  return Object.assign(new Error(message), { status, code: 'EMPLOYEE_SESSION_CHECK_FAILED' });
}

// Web-only transport. Device clients do not import this module.
// Fetch a current, session-bound CSRF before each business write; never replay it.
export function createEmployeeFetch({
  fetchImpl = (...args) => globalThis.fetch(...args),
  enabled = employeeAuthEnabled,
  origin = () => globalThis.location.origin,
  now = Date.now,
} = {}) {
  return async (input, options = {}) => {
    // Opt-in protection for an unresolved command belonging to a previously verified employee.
    // This is client-side intent protection, not a replacement for server authentication/CSRF.
    const checkOwner = Object.hasOwn(options, 'expectedEmployeeId');
    const authEnabled = enabled();
    if (checkOwner && (!authEnabled || typeof options.expectedEmployeeId !== 'string' ||
        !/^[1-9]\d*$/.test(options.expectedEmployeeId))) throw sessionError();
    if (!authEnabled) return fetchImpl(input, options);
    const base = origin();
    const url = new URL(input, base);
    if (url.origin !== base) throw sessionError();
    const method = (options.method || 'GET').toUpperCase();
    const businessWrite = !['GET', 'HEAD', 'OPTIONS'].includes(method) && !url.pathname.startsWith('/api/auth/');
    if (checkOwner && !businessWrite) throw sessionError();
    const headers = new Headers(options.headers);
    const { expectedEmployeeId, ...fetchOptions } = options;
    const init = { ...fetchOptions, method, headers, credentials: 'same-origin', redirect: 'error' };
    options.signal?.throwIfAborted();
    if (businessWrite) {
      const controller = new AbortController();
      const abort = () => controller.abort(options.signal.reason);
      options.signal?.addEventListener('abort', abort, { once: true });
      const timeout = setTimeout(() => controller.abort(), 12000);
      try {
        const response = await fetchImpl(base + '/api/auth/me', {
          method: 'GET', headers: { Accept: 'application/json' }, cache: 'no-store',
          credentials: 'same-origin', redirect: 'error', signal: controller.signal,
        });
        if (!response.ok) throw sessionError([401, 403].includes(response.status) ? response.status : 503);
        const { data } = await response.json();
        if (!data || typeof data.user?.id !== 'string' || !/^\d+$/.test(data.user.id) ||
            !Number.isSafeInteger(data.expiresAt) || !/^[A-Za-z0-9_-]{43}$/.test(data.csrfToken || '')) throw sessionError();
        if (data.expiresAt <= now()) throw sessionError(401);
        controller.signal.throwIfAborted();
        if (checkOwner && data.user.id !== expectedEmployeeId) {
          throw Object.assign(new Error('当前登录员工与原创建请求不一致，请切回原员工核对；本次操作未发送。'),
            { status: 403, code: 'EMPLOYEE_REQUEST_OWNER_MISMATCH' });
        }
        headers.set('X-CSRF-Token', data.csrfToken);
      } catch (error) {
        options.signal?.throwIfAborted();
        throw ['EMPLOYEE_SESSION_CHECK_FAILED', 'EMPLOYEE_REQUEST_OWNER_MISMATCH'].includes(error.code) ? error : sessionError();
      } finally {
        clearTimeout(timeout);
        options.signal?.removeEventListener('abort', abort);
      }
    }
    options.signal?.throwIfAborted();
    return fetchImpl(input, init);
  };
}
