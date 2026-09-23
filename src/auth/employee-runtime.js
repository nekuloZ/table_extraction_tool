const { AuthError } = require('../domain/employee-auth');
const { createFeishuAuthClient } = require('../services/feishu-auth-client');
const { createEmployeeAuthRepository } = require('../db/repositories/employee-auth-repository');
const { createEmployeeAuthService } = require('../services/employee-auth-service');
const { createEmployeeAuthRouter } = require('../routes/employee-auth');
const { createEmployeeAccess } = require('../middleware/employee-access');

function logAuthEvent(event) {
  // Auth codes, state, cookies and employee identifiers must never reach logs.
  console.info('[employee-auth]', JSON.stringify({ at: new Date().toISOString(), ...event }));
}

// The production composition and isolation gates use this same wiring. Constructing
// it validates enabled configuration but performs no network requests or DB writes.
function createEmployeeAuthRuntime({ config, pool, fetchImpl = globalThis.fetch, now = Date.now } = {}) {
  if (config?.enabled === false) return {};
  if (config?.enabled !== true || typeof pool?.query !== 'function' || typeof pool?.connect !== 'function') {
    throw new AuthError('EMPLOYEE_AUTH_NOT_CONFIGURED', 503);
  }
  const { appId, appSecret, tenantKey, publicBaseUrl, allowHttp } = config;
  const client = createFeishuAuthClient({ appId, appSecret, tenantKey, publicBaseUrl, allowHttp, fetchImpl, now, logAuthEvent });
  const repository = createEmployeeAuthRepository(pool);
  const service = createEmployeeAuthService({ repository, client, appId, tenantKey, now, logAuthEvent });
  return {
    employeeAuthRouter: createEmployeeAuthRouter({ service, publicBaseUrl, allowHttp, logAuthEvent }),
    employeeAccess: createEmployeeAccess({ service, publicBaseUrl, allowHttp, now }),
  };
}

module.exports = { createEmployeeAuthRuntime };
