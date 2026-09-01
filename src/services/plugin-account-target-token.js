const crypto = require("node:crypto");
const { stableStringify } = require("./sheet-input-token");
const {
  normalizeCapturedAt,
  normalizeCaptureId,
  normalizePositiveInteger,
  targetError,
} = require("../domain/plugin-account-target");

const TOKEN_VERSION = 2;

function encode(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function decode(value) {
  return JSON.parse(Buffer.from(String(value || ""), "base64url").toString("utf8"));
}

function sign(payload, secret) {
  return crypto
    .createHmac("sha256", String(secret || ""))
    .update(stableStringify(payload))
    .digest("base64url");
}

function sameSignature(left, right) {
  const leftBuffer = Buffer.from(String(left || ""), "utf8");
  const rightBuffer = Buffer.from(String(right || ""), "utf8");
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function requireSecret(secret) {
  if (!String(secret || "").trim()) {
    throw targetError("PLUGIN_TARGET_TOKEN_UNAVAILABLE", "插件目标签名密钥未配置");
  }
}

function normalizedPayload(input = {}) {
  const expiresAt = new Date(input.expiresAt);
  const capturedAt = normalizeCapturedAt(input.capturedAt);
  const matchBasis = String(input.matchBasis || "").trim();
  if (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= capturedAt.getTime()) {
    throw targetError("PLUGIN_TARGET_TOKEN_INVALID", "插件目标令牌过期时间无效");
  }
  if (!['schedule_projection', 'actual_confirmed'].includes(matchBasis)) {
    throw targetError("PLUGIN_TARGET_TOKEN_INVALID", "插件目标令牌匹配依据无效");
  }
  const revision = Number(input.revision);
  if (!Number.isSafeInteger(revision) || revision < 0) {
    throw targetError("PLUGIN_TARGET_TOKEN_INVALID", "插件目标令牌缺少数据单版本");
  }
  const version = Number(input.v || TOKEN_VERSION);
  if (![1, TOKEN_VERSION].includes(version)) {
    throw targetError("PLUGIN_TARGET_TOKEN_INVALID", "插件目标令牌版本无效");
  }
  const captureId = version >= 2 ? normalizeCaptureId(input.captureId) : null;
  return {
    v: version,
    accountId: normalizePositiveInteger(input.accountId, "PLUGIN_TARGET_TOKEN_INVALID"),
    connectionId: normalizePositiveInteger(input.connectionId, "PLUGIN_TARGET_TOKEN_INVALID"),
    capturedAt: capturedAt.toISOString(),
    sheetId: normalizePositiveInteger(input.sheetId, "PLUGIN_TARGET_TOKEN_INVALID"),
    revision,
    matchBasis,
    ...(captureId ? { captureId } : {}),
    expiresAt: expiresAt.toISOString(),
  };
}

function issuePluginAccountTargetToken(input = {}, { secret, now = () => Date.now(), ttlMs = 5 * 60 * 1000 } = {}) {
  requireSecret(secret);
  const issuedAt = Number(now());
  const payload = normalizedPayload({
    ...input,
    expiresAt: input.expiresAt || new Date(issuedAt + ttlMs).toISOString(),
  });
  return `${encode(payload)}.${sign(payload, secret)}`;
}

function verifyPluginAccountTargetToken(token, { secret, now = () => Date.now() } = {}) {
  requireSecret(secret);
  const [encoded, signature, ...rest] = String(token || "").split(".");
  if (!encoded || !signature || rest.length) {
    throw targetError("PLUGIN_TARGET_STALE", "插件目标令牌格式无效，请重新匹配");
  }
  let decoded;
  try {
    decoded = decode(encoded);
  } catch {
    throw targetError("PLUGIN_TARGET_STALE", "插件目标令牌无法解析，请重新匹配");
  }
  if (!decoded || ![1, TOKEN_VERSION].includes(Number(decoded.v))) {
    throw targetError("PLUGIN_TARGET_STALE", "插件目标令牌版本无效，请重新匹配");
  }
  let payload;
  try {
    payload = normalizedPayload(decoded);
  } catch (error) {
    throw targetError("PLUGIN_TARGET_STALE", error.message || "插件目标令牌无效，请重新匹配");
  }
  if (new Date(payload.expiresAt).getTime() <= Number(now())) {
    throw targetError("PLUGIN_TARGET_STALE", "插件目标已变化或令牌过期，请重新匹配");
  }
  if (!sameSignature(sign(payload, secret), signature)) {
    throw targetError("PLUGIN_TARGET_STALE", "插件目标令牌签名无效，请重新匹配");
  }
  return payload;
}

module.exports = {
  issuePluginAccountTargetToken,
  verifyPluginAccountTargetToken,
};
