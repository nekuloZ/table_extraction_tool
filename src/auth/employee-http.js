const { createHmac, timingSafeEqual } = require('node:crypto');
const { AuthError } = require('../domain/employee-auth');

const SESSION_COOKIE = 'wb_employee_session';
const BINDING_COOKIE = 'wb_employee_oauth';
const credential = value => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
// Only fixed public messages may cross the HTTP boundary.
const ERRORS = {
  EMPLOYEE_AUTHORIZATION_REJECTED: [401, '授权已失效，请重新登录'],
  EMPLOYEE_SESSION_INVALID: [401, '请重新登录'],
  EMPLOYEE_IDENTITY_REJECTED: [403, '仅限本公司有效员工登录'],
  EMPLOYEE_INACTIVE: [403, '员工身份已失效'],
  EMPLOYEE_STATUS_UNAVAILABLE: [503, '暂时无法核验员工状态，请稍后重试'],
  EMPLOYEE_DIRECTORY_UNAVAILABLE: [503, '无法核验成员，请检查应用通讯录范围'],
  EMPLOYEE_PROVIDER_UNAVAILABLE: [503, '飞书登录服务暂不可用，请稍后重试'],
  EMPLOYEE_AUTH_STORAGE_UNAVAILABLE: [503, '登录服务暂不可用，请稍后重试'],
  EMPLOYEE_AUTH_NOT_CONFIGURED: [503, '登录服务尚未配置'],
  EMPLOYEE_RETURN_PATH_INVALID: [400, '返回地址无效'],
  EMPLOYEE_AUTH_REQUEST_INVALID: [400, '登录请求参数无效'],
  EMPLOYEE_CSRF_REJECTED: [403, '请求校验失败，请刷新页面后重试'],
  EMPLOYEE_AUTH_UNAVAILABLE: [503, '登录服务暂不可用，请稍后重试'],
};
function authOrigin(publicBaseUrl, allowHttp = false) {
  let base;
  try { base = new URL(publicBaseUrl); } catch { /* rejected below */ }
  if (!base || base.username || base.password || base.pathname !== '/' || base.search || base.hash ||
      !(base.protocol === 'https:' || (base.protocol === 'http:' && allowHttp === true))) {
    throw new AuthError('EMPLOYEE_AUTH_NOT_CONFIGURED', 503);
  }
  return base;
}
function cookie(req, name) {
  const raw = req.headers.cookie || '';
  if (typeof raw !== 'string' || raw.length > 8192) throw new AuthError('EMPLOYEE_SESSION_INVALID', 401);
  const matches = raw.split(';').map(v => v.trim()).filter(v => v.split('=', 1)[0] === name);
  const value = matches[0]?.slice(name.length + 1);
  if (matches.length !== 1 || !credential(value)) throw new AuthError('EMPLOYEE_SESSION_INVALID', 401);
  return value;
}
function csrfToken(token) {
  return createHmac('sha256', token).update('workbench-employee-write-v1').digest('base64url');
}
function requireCsrf(req, token, origin) {
  const supplied = req.get('X-CSRF-Token');
  if (req.get('Origin') !== origin || !credential(supplied) ||
      !timingSafeEqual(Buffer.from(supplied), Buffer.from(csrfToken(token)))) {
    throw new AuthError('EMPLOYEE_CSRF_REJECTED', 403);
  }
}
function publicAuthError(error) {
  const code = error instanceof AuthError && Object.hasOwn(ERRORS, error.code) ? error.code : 'EMPLOYEE_AUTH_UNAVAILABLE';
  const [status, message] = ERRORS[code];
  return { code, status, message };
}
module.exports = { SESSION_COOKIE, BINDING_COOKIE, credential, authOrigin, cookie, csrfToken, requireCsrf, publicAuthError };
