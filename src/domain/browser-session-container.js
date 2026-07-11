const CONTAINER_MODES = new Set(["shared", "isolated"]);
const SOURCE_TYPES = new Set(["compass", "qianchuan", "buyin"]);

function sessionContainerError(message) {
  const error = new Error(message);
  error.status = 400;
  error.expose = true;
  return error;
}

function normalizeText(value) {
  return String(value || "").trim();
}

function requireText(value, label) {
  const text = normalizeText(value);
  if (!text) throw sessionContainerError(`缺少${label}`);
  return text;
}

function normalizeContainer(input = {}) {
  const id = requireText(input.id, "浏览器容器 ID");
  const label = requireText(input.label, "浏览器容器名称");
  const mode = requireText(input.mode, "浏览器容器模式");
  if (!CONTAINER_MODES.has(mode)) {
    throw sessionContainerError("浏览器容器模式不正确");
  }
  return { id, label, mode };
}

function normalizeInstallation(input = {}) {
  return {
    id: requireText(input.id, "插件安装实例 ID"),
    containerId: requireText(input.containerId, "浏览器容器 ID"),
    extensionVersion: normalizeText(input.extensionVersion),
  };
}

function normalizeConnection(input = {}) {
  const sourceType = requireText(input.sourceType, "数据来源");
  if (!SOURCE_TYPES.has(sourceType)) {
    throw sessionContainerError("数据来源不正确");
  }
  return {
    sourceType,
    roomName: requireText(input.roomName, "直播间"),
    accountName: requireText(input.accountName, "账号"),
    containerId: requireText(input.containerId, "浏览器容器 ID"),
  };
}

function connectionScopeMatchesSheet(connection = {}, sheet = {}) {
  return (
    normalizeText(connection.roomName) ===
      normalizeText(sheet.roomName || sheet.room_name) &&
    normalizeText(connection.accountName) ===
      normalizeText(sheet.accountName || sheet.account_name)
  );
}

module.exports = {
  CONTAINER_MODES,
  SOURCE_TYPES,
  connectionScopeMatchesSheet,
  normalizeConnection,
  normalizeContainer,
  normalizeInstallation,
  sessionContainerError,
};
