const DEFAULT_DESTINATION = '/live-data';
const CALLBACK_MESSAGES = {
  EMPLOYEE_AUTHORIZATION_REJECTED: '授权已取消或失效，请重新登录。',
  EMPLOYEE_SESSION_INVALID: '登录已失效，请重新登录。',
  EMPLOYEE_IDENTITY_REJECTED: '仅限本公司员工，请使用公司飞书账号。',
  EMPLOYEE_INACTIVE: '员工身份已失效，请联系管理员。',
  EMPLOYEE_DIRECTORY_UNAVAILABLE: '无法核验成员，请联系管理员检查飞书应用范围。',
  EMPLOYEE_STATUS_UNAVAILABLE: '暂时无法核验员工状态，请稍后重试。',
  EMPLOYEE_PROVIDER_UNAVAILABLE: '飞书登录暂不可用，请稍后重试。',
  EMPLOYEE_AUTH_STORAGE_UNAVAILABLE: '登录服务暂不可用，请稍后重试。',
  EMPLOYEE_AUTH_UNAVAILABLE: '登录服务暂不可用，请稍后重试。',
  EMPLOYEE_AUTH_NOT_CONFIGURED: '登录服务尚未配置，请联系管理员。',
  EMPLOYEE_AUTH_REQUEST_INVALID: '授权请求无效，请重新登录。',
};
export function callbackMessage(code) { return Object.hasOwn(CALLBACK_MESSAGES, code) ? CALLBACK_MESSAGES[code] : ''; }
export function loginDestination(value) {
  try {
    if (typeof value !== 'string' || value.length > 2048 || !value.startsWith('/')) return DEFAULT_DESTINATION;
    const decoded = decodeURIComponent(value);
    if ([value, decoded].some(v => v.startsWith('//') || /[\\\x00-\x20\x7f]/.test(v))) return DEFAULT_DESTINATION;
    const url = new URL(value, 'https://local.invalid');
    if (url.origin !== 'https://local.invalid' || url.pathname.startsWith('//') || /^\/(login|api)(\/|$)/i.test(decodeURIComponent(url.pathname))) return DEFAULT_DESTINATION;
    return url.pathname + url.search + url.hash;
  } catch { return DEFAULT_DESTINATION; }
}
export function authorizationHref(destination) {
  return '/api/auth/feishu/start?' + new URLSearchParams({ returnPath: loginDestination(destination) });
}

// UI orchestration only. The server remains the authority for identity, membership and expiry.
export function createEmployeeSessionController({ api, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let state = { phase: 'checking', busy: false }, csrf = null, revision = 0, active = null, expiry = null, disposed = false;
  const listeners = new Set();
  const publish = next => { if (!disposed) { state = next; listeners.forEach(fn => fn(state)); } };
  function cancelRead() { if (active) { active.controller.abort(); clearTimer(active.timer); active = null; } }
  function clearExpiry() { if (expiry !== null) clearTimer(expiry); expiry = null; }
  function anonymous(message) { csrf = null; clearExpiry(); publish({ phase: 'anonymous', busy: false, message }); }
  function begin() {
    cancelRead(); const id = ++revision;
    const controller = new AbortController();
    const timer = setTimer(() => controller.abort(), 12000);
    active = { controller, timer };
    return { id, controller, timer };
  }
  const current = op => !disposed && revision === op.id;
  function finish(op) { clearTimer(op.timer); if (current(op)) active = null; }
  return {
    snapshot: () => state,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    async refresh() {
      if (disposed || state.busy) return;
      const op = begin();
      publish(state.phase === 'authenticated' ? { ...state, checking: true, error: null } : { phase: 'checking', busy: false });
      try {
        const result = await api.get('/api/auth/me', { signal: op.controller.signal, cache: 'no-store', credentials: 'same-origin' });
        if (!current(op)) return;
        const data = result?.data;
        if (!data || typeof data.user?.id !== 'string' || !/^\d+$/.test(data.user.id) || typeof data.user?.name !== 'string' ||
            !Number.isSafeInteger(data.expiresAt) || !/^[A-Za-z0-9_-]{43}$/.test(data.csrfToken || '')) throw new Error('Invalid session response');
        if (data.expiresAt <= now()) { anonymous('登录已到期，请重新登录。'); return; }
        csrf = data.csrfToken;
        clearExpiry();
        expiry = setTimer(() => { revision++; cancelRead(); anonymous('登录已到期，请重新登录。'); }, Math.min(data.expiresAt - now(), 2147483647));
        publish({ phase: 'authenticated', user: { id: data.user.id, name: data.user.name }, expiresAt: data.expiresAt, busy: false });
      } catch (error) {
        if (!current(op)) return;
        csrf = null; clearExpiry();
        if (error.status === 401) anonymous();
        else publish({ phase: error.status === 403 ? 'denied' : 'unavailable', busy: false });
      } finally { finish(op); }
    },
    async logout() {
      if (disposed || state.busy || !csrf) return;
      const op = begin();
      publish({ ...state, checking: false, busy: true, error: null });
      try {
        await api.post('/api/auth/logout', null, { signal: op.controller.signal, credentials: 'same-origin', headers: { 'X-CSRF-Token': csrf } });
        if (current(op)) anonymous('已退出登录。');
      } catch (error) {
        if (!current(op)) return;
        if (error.status === 401) anonymous('登录已失效，请重新登录。');
        else publish({ ...state, busy: false, error: '退出结果尚未确认，请重试；若仍失败，请重新检查登录状态。' });
      } finally { finish(op); }
    },
    dispose() { disposed = true; revision++; cancelRead(); clearExpiry(); csrf = null; listeners.clear(); },
  };
}
