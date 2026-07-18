const SUPPORTED_SOURCE_TYPES = new Set(["compass", "qianchuan", "shop", "buyin"]);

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

function isSameConnection(left, right) {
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

  if (sourceType === "shop" && String(containerMode || "").trim() !== "isolated") {
    return { ok: false, code: "shop_requires_isolated" };
  }

  if ((sourceType === "shop" && otherConnections.length > 0) || existingTypes.has("shop")) {
    return { ok: false, code: "shop_session_exclusive" };
  }

  return { ok: true, code: "allowed" };
}

module.exports = {
  SUPPORTED_SOURCE_TYPES,
  validateSessionConnectionBinding,
};
