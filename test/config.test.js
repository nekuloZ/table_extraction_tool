const assert = require("node:assert/strict");
const test = require("node:test");

const { loadConfig } = require("../src/config");

test('employee login defaults off and only uses the main application', () => {
  assert.deepEqual(loadConfig({ NODE_ENV: 'test' }).employeeAuth, { enabled: false });
  const config = loadConfig({ NODE_ENV: 'test', EMPLOYEE_LOGIN_ENABLED: 'true',
    LARK_APP_ID: 'cli_main', LARK_APP_SECRET: 'main-fixture',
    LARK_SCHEDULE_APP_ID: 'cli_schedule', LARK_SCHEDULE_APP_SECRET: 'schedule-fixture',
    EMPLOYEE_LOGIN_TENANT_KEY: 'company', EMPLOYEE_LOGIN_PUBLIC_BASE_URL: 'https://workbench.example' });
  assert.deepEqual(config.employeeAuth, { enabled: true, appId: 'cli_main', appSecret: 'main-fixture',
    tenantKey: 'company', publicBaseUrl: 'https://workbench.example', allowHttp: false });
});

test('employee login rejects invalid switches and missing configuration without leaking values', () => {
  for (const value of ['TRUE', '1', 'treu', '']) {
    assert.throws(() => loadConfig({ NODE_ENV: 'test', EMPLOYEE_LOGIN_ENABLED: value }), /EMPLOYEE_AUTH_NOT_CONFIGURED/);
  }
  const valid = { NODE_ENV: 'test', EMPLOYEE_LOGIN_ENABLED: 'true', LARK_APP_ID: 'cli_main',
    LARK_APP_SECRET: 'main-fixture', EMPLOYEE_LOGIN_TENANT_KEY: 'company',
    EMPLOYEE_LOGIN_PUBLIC_BASE_URL: 'https://workbench.example' };
  for (const key of ['LARK_APP_ID', 'LARK_APP_SECRET', 'EMPLOYEE_LOGIN_TENANT_KEY', 'EMPLOYEE_LOGIN_PUBLIC_BASE_URL']) {
    assert.throws(() => loadConfig({ ...valid, [key]: '', LARK_SCHEDULE_APP_ID: 'cli_other',
      LARK_SCHEDULE_APP_SECRET: 'do-not-fallback' }), error => error.message === 'EMPLOYEE_AUTH_NOT_CONFIGURED');
  }
  assert.throws(() => loadConfig({ ...valid, EMPLOYEE_LOGIN_ALLOW_HTTP: 'yes' }), /EMPLOYEE_AUTH_NOT_CONFIGURED/);
  assert.equal(loadConfig({ ...valid, EMPLOYEE_LOGIN_ALLOW_HTTP: 'true' }).employeeAuth.allowHttp, true);
  assert.deepEqual(loadConfig({ ...valid, EMPLOYEE_LOGIN_ENABLED: 'false' }).employeeAuth, { enabled: false });
});

test("生产配置缺少关键依赖时拒绝启动", () => {
  assert.throws(
    () => loadConfig({ NODE_ENV: "production" }),
    /DATABASE_URL, TENCENT_SECRET_ID, TENCENT_SECRET_KEY/
  );
});

test("配置解析端口、上传限制和可信代理", () => {
  const config = loadConfig({
    NODE_ENV: "test",
    PORT: "27890",
    DATABASE_URL: "postgres://user:pass@db:5432/table_extraction",
    TENCENT_SECRET_ID: "secret-id",
    TENCENT_SECRET_KEY: "secret-key",
    R2_ENDPOINT: "https://account.r2.cloudflarestorage.com",
    R2_ACCESS_KEY_ID: "r2-access",
    R2_SECRET_ACCESS_KEY: "r2-secret",
    R2_BUCKET: "table-extraction-private",
    TRUST_PROXY: "1",
    MAX_UPLOAD_MB: "8",
    LARK_APP_ID: "cli_app_id",
    LARK_APP_SECRET: "cli_secret",
    LARK_SCHEDULE_APP_ID: "cli_schedule_app_id",
    LARK_SCHEDULE_APP_SECRET: "cli_schedule_secret",
  });

  assert.equal(config.port, 27890);
  assert.equal(config.maxUploadBytes, 8 * 1024 * 1024);
  assert.equal(config.trustProxy, 1);
  assert.equal(config.r2.bucket, "table-extraction-private");
  assert.equal(config.lark.appId, "cli_app_id");
  assert.equal(config.lark.scheduleAppId, "cli_schedule_app_id");
  assert.equal(config.lark.scheduleAppSecret, "cli_schedule_secret");
});
