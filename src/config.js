const path = require("node:path");
const dotenv = require("dotenv");
const { AuthError } = require("./domain/employee-auth");

dotenv.config({ path: path.join(__dirname, "..", ".env") });

function parsePositiveInteger(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function parseTrustProxy(value) {
  if (!value) return false;
  if (value === "true") return true;
  if (value === "false") return false;
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) ? parsed : value;
}

function loadConfig(env = process.env) {
  // Explicit flags: a typo must not silently expose a service intended to be protected.
  const authFlag = value => {
    if (value === undefined || value === "false") return false;
    if (value === "true") return true;
    throw new AuthError("EMPLOYEE_AUTH_NOT_CONFIGURED", 503);
  };
  let employeeAuth = { enabled: authFlag(env.EMPLOYEE_LOGIN_ENABLED) };
  if (employeeAuth.enabled) {
    if (![env.LARK_APP_ID, env.LARK_APP_SECRET, env.EMPLOYEE_LOGIN_TENANT_KEY,
      env.EMPLOYEE_LOGIN_PUBLIC_BASE_URL].every(value => typeof value === "string" && value.trim())) {
      throw new AuthError("EMPLOYEE_AUTH_NOT_CONFIGURED", 503);
    }
    employeeAuth = { ...employeeAuth, appId: env.LARK_APP_ID, appSecret: env.LARK_APP_SECRET,
      tenantKey: env.EMPLOYEE_LOGIN_TENANT_KEY, publicBaseUrl: env.EMPLOYEE_LOGIN_PUBLIC_BASE_URL,
      allowHttp: authFlag(env.EMPLOYEE_LOGIN_ALLOW_HTTP) };
  }
  const nodeEnv = env.NODE_ENV || "development";
  const required = [
    "DATABASE_URL",
    "TENCENT_SECRET_ID",
    "TENCENT_SECRET_KEY",
    "R2_ENDPOINT",
    "R2_ACCESS_KEY_ID",
    "R2_SECRET_ACCESS_KEY",
    "R2_BUCKET",
    "R2_ENCRYPTION_KEY",
  ];
  const missing = required.filter((name) => !env[name]);

  if (nodeEnv === "production" && missing.length > 0) {
    throw new Error(`Missing required configuration: ${missing.join(", ")}`);
  }

  const maxUploadMb = parsePositiveInteger(env.MAX_UPLOAD_MB, 8);
  return {
    employeeAuth,
    nodeEnv,
    port: parsePositiveInteger(env.PORT, 27890),
    databaseUrl: env.DATABASE_URL || "",
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    maxUploadBytes: maxUploadMb * 1024 * 1024,
    uploadRateLimit: parsePositiveInteger(env.UPLOAD_RATE_LIMIT, 30),
    collaborationAuditSecret:
      env.COLLABORATION_AUDIT_SECRET || env.R2_ENCRYPTION_KEY || "",
    sheetInputOperationSecret: env.SHEET_INPUT_OPERATION_SECRET || "",
    disableQianchuanData: env.DISABLE_QIANCHUAN_DATA === "true",
    tencent: {
      secretId: env.TENCENT_SECRET_ID || "",
      secretKey: env.TENCENT_SECRET_KEY || "",
      region: env.TENCENT_REGION || "ap-guangzhou",
    },
    r2: {
      endpoint: env.R2_ENDPOINT || "",
      accessKeyId: env.R2_ACCESS_KEY_ID || "",
      secretAccessKey: env.R2_SECRET_ACCESS_KEY || "",
      bucket: env.R2_BUCKET || "",
      prefix: env.R2_PREFIX || "table-extraction",
      encryptionKey: env.R2_ENCRYPTION_KEY || "",
    },
    lark: {
      appId: env.LARK_APP_ID || "",
      appSecret: env.LARK_APP_SECRET || "",
      scheduleAppId: env.LARK_SCHEDULE_APP_ID || env.LARK_APP_ID || "",
      scheduleAppSecret:
        env.LARK_SCHEDULE_APP_SECRET || env.LARK_APP_SECRET || "",
    },
  };
}

module.exports = {
  loadConfig,
  parseTrustProxy,
};
