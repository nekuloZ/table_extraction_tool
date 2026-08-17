const crypto = require("node:crypto");

const TOKEN_VERSION = 1;

function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
    .join(",")}}`;
}

function encode(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function decode(value) {
  return JSON.parse(Buffer.from(String(value || ""), "base64url").toString("utf8"));
}

function tokenError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function timingSafeEqual(left, right) {
  const leftBuffer = Buffer.from(left, "utf8");
  const rightBuffer = Buffer.from(right, "utf8");
  return (
    leftBuffer.length === rightBuffer.length &&
    crypto.timingSafeEqual(leftBuffer, rightBuffer)
  );
}

function sign(payload, secret) {
  return crypto
    .createHmac("sha256", String(secret || ""))
    .update(stableStringify(payload))
    .digest("base64url");
}

function assertTokenSecret(secret) {
  if (!String(secret || "").trim()) {
    throw tokenError(
      "SHEET_INPUT_TOKEN_UNAVAILABLE",
      "数据单输入 token 签名密钥未配置"
    );
  }
}

function normalizeSheetType(value) {
  const sheetType = String(value || "").trim();
  if (!["live", "qianchuan"].includes(sheetType)) {
    throw tokenError("SHEET_INPUT_TOKEN_INVALID", "数据单输入 token 类型无效");
  }
  return sheetType;
}

function normalizePositiveInteger(value, code, message) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) throw tokenError(code, message);
  return parsed;
}

function normalizeSubmissionKey(value) {
  const submissionKey = String(value || "").trim();
  if (!submissionKey) {
    throw tokenError("SHEET_INPUT_TOKEN_INVALID", "数据单输入 token 缺少 submissionKey");
  }
  return submissionKey;
}

function issueSheetInputToken(
  {
    sheetId,
    sheetType,
    baseRevision,
    submissionKey,
    inputSchemaVersion,
    expiresAt,
  },
  { secret, now = () => Date.now(), ttlMs = 10 * 60 * 1000 } = {}
) {
  assertTokenSecret(secret);
  const issuedAt = Number(now());
  const expiresAtMs = expiresAt ? Date.parse(expiresAt) : issuedAt + ttlMs;
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= issuedAt) {
    throw tokenError("SHEET_INPUT_TOKEN_INVALID", "数据单输入 token 过期时间无效");
  }
  const payload = {
    v: TOKEN_VERSION,
    sheetId: normalizePositiveInteger(
      sheetId,
      "SHEET_INPUT_TOKEN_INVALID",
      "数据单输入 token 缺少目标数据单"
    ),
    sheetType: normalizeSheetType(sheetType),
    baseRevision: normalizePositiveInteger(
      baseRevision,
      "SHEET_INPUT_TOKEN_INVALID",
      "数据单输入 token 缺少基础 revision"
    ),
    submissionKey: normalizeSubmissionKey(submissionKey),
    inputSchemaVersion: String(inputSchemaVersion || "").trim() || null,
    expiresAt: new Date(expiresAtMs).toISOString(),
  };
  return `${encode(payload)}.${sign(payload, secret)}`;
}

function verifySheetInputToken(token, { secret, now = () => Date.now() } = {}) {
  assertTokenSecret(secret);
  const parts = String(token || "").split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw tokenError("SHEET_INPUT_TOKEN_INVALID", "数据单输入 token 格式无效");
  }
  let payload;
  try {
    payload = decode(parts[0]);
  } catch {
    throw tokenError("SHEET_INPUT_TOKEN_INVALID", "数据单输入 token 无法解析");
  }
  if (!payload || payload.v !== TOKEN_VERSION) {
    throw tokenError("SHEET_INPUT_TOKEN_INVALID", "数据单输入 token 版本无效");
  }
  const normalized = {
    v: TOKEN_VERSION,
    sheetId: normalizePositiveInteger(
      payload.sheetId,
      "SHEET_INPUT_TOKEN_INVALID",
      "数据单输入 token 缺少目标数据单"
    ),
    sheetType: normalizeSheetType(payload.sheetType),
    baseRevision: normalizePositiveInteger(
      payload.baseRevision,
      "SHEET_INPUT_TOKEN_INVALID",
      "数据单输入 token 缺少基础 revision"
    ),
    submissionKey: normalizeSubmissionKey(payload.submissionKey),
    inputSchemaVersion: String(payload.inputSchemaVersion || "").trim() || null,
    expiresAt: String(payload.expiresAt || ""),
  };
  const expiresAtMs = Date.parse(normalized.expiresAt);
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= Number(now())) {
    throw tokenError("SHEET_INPUT_TOKEN_EXPIRED", "数据单输入 token 已失效");
  }
  if (!timingSafeEqual(sign(normalized, secret), parts[1])) {
    throw tokenError("SHEET_INPUT_TOKEN_INVALID", "数据单输入 token 签名无效");
  }
  return normalized;
}

module.exports = {
  TOKEN_VERSION,
  issueSheetInputToken,
  stableStringify,
  verifySheetInputToken,
};
