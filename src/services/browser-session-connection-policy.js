// 普通浏览器数据连接只服务直播看板。抖店 / Buyin 登录态由
// competitor_collection_sessions 独占管理，不能再作为第二条连接链路。
const SUPPORTED_SOURCE_TYPES = new Set(["compass", "qianchuan"]);

function normalizeSourceType(value) {
  return String(value || "").trim().toLowerCase();
}

function sourceTypeOf(connection) {
  return normalizeSourceType(connection?.sourceType || connection?.source_type);
}

function roomNameOf(connection) {
  return String(connection?.roomName || connection?.room_name || "").trim();
}

function accountNameOf(connection) {
  return String(connection?.accountName || connection?.account_name || "").trim();
}

function accountIdOf(connection) {
  const value = Number(connection?.accountId ?? connection?.account_id);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function isSameConnection(left, right) {
  const leftAccountId = accountIdOf(left);
  const rightAccountId = accountIdOf(right);
  if (leftAccountId && rightAccountId) {
    return sourceTypeOf(left) === sourceTypeOf(right) && leftAccountId === rightAccountId;
  }
  return (
    sourceTypeOf(left) === sourceTypeOf(right) &&
    roomNameOf(left) === roomNameOf(right) &&
    accountNameOf(left) === accountNameOf(right)
  );
}

function validateSessionConnectionBinding({
  existingConnections = [],
  candidate,
  containerMode = "",
} = {}) {
  const sourceType = normalizeSourceType(candidate?.sourceType);
  if (!SUPPORTED_SOURCE_TYPES.has(sourceType)) {
    return { ok: false, code: "unsupported_source_type" };
  }

  const otherConnections = existingConnections.filter(
    (connection) => !isSameConnection(connection, candidate)
  );
  const existingTypes = new Set(
    otherConnections.map(sourceTypeOf)
  );

  if (sourceType === "compass" && existingTypes.has("compass")) {
    return { ok: false, code: "compass_session_limit" };
  }

  return { ok: true, code: "allowed" };
}

module.exports = {
  SUPPORTED_SOURCE_TYPES,
  validateSessionConnectionBinding,
};
