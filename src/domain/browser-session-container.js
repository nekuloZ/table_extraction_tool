const CONTAINER_MODES = new Set(["shared", "isolated"]);
const SOURCE_TYPES = new Set(["compass", "qianchuan", "shop", "buyin"]);
const SHARED_CAPTURE_BINDING_SOURCE_TYPES = new Set(["compass", "qianchuan"]);

function usesSharedCaptureBinding(sourceType) {
  return SHARED_CAPTURE_BINDING_SOURCE_TYPES.has(String(sourceType || ""));
}
const RUNTIME_PAGE_RULES = {
  compass: {
    host: "compass.jinritemai.com",
    pathnamePrefix: "/screen/live/talent",
  },
  qianchuan: {
    host: "qianchuan.jinritemai.com",
    pathnamePrefix: "/board-next",
  },
  buyin: {
    host: "buyin.jinritemai.com",
    pathnamePrefix: "/",
  },
  shop: {
    host: "fxg.jinritemai.com",
    pathnamePrefix: "/",
  },
};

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

function normalizeConnectionScope(input = {}) {
  const sourceType = requireText(input.sourceType, "数据来源");
  if (!SOURCE_TYPES.has(sourceType)) {
    throw sessionContainerError("数据来源不正确");
  }
  const rawAccountId = input.accountId ?? input.account_id;
  const accountId = rawAccountId === undefined || rawAccountId === null || rawAccountId === ""
    ? null
    : Number(rawAccountId);
  if (accountId !== null && (!Number.isSafeInteger(accountId) || accountId <= 0)) {
    throw sessionContainerError("直播账号标识不正确");
  }
  const roomName = normalizeText(input.roomName);
  // 新的规范连接由“平台 + 全局账号”唯一确定，首次绑定时可能尚未有排班范围。
  // 旧客户端没有 accountId 时仍保持直播间必填，避免把旧的自然键误降级为账号级连接。
  if (!roomName && !accountId) {
    throw sessionContainerError("缺少直播间");
  }
  return {
    sourceType,
    roomName,
    accountName: requireText(input.accountName, "账号"),
    ...(accountId ? { accountId } : {}),
  };
}

function normalizeConnection(input = {}) {
  return {
    ...normalizeConnectionScope(input),
    containerId: requireText(input.containerId, "浏览器容器 ID"),
  };
}

function normalizeRuntimePageUrl(sourceType, value) {
  const type = requireText(sourceType, "数据来源");
  const rule = RUNTIME_PAGE_RULES[type];
  if (!rule) throw sessionContainerError("数据来源不正确");
  const rawUrl = requireText(value, "运行页面地址");
  let url;
  try {
    url = new URL(rawUrl);
  } catch (_error) {
    throw sessionContainerError("运行页面地址不正确");
  }
  const matches =
    url.protocol === "https:" &&
    url.hostname.toLowerCase() === rule.host &&
    url.pathname.startsWith(rule.pathnamePrefix);
  if (!matches) {
    throw sessionContainerError("运行页面地址不匹配当前数据来源");
  }
  return url.toString();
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
  RUNTIME_PAGE_RULES,
  SOURCE_TYPES,
  usesSharedCaptureBinding,
  connectionScopeMatchesSheet,
  normalizeConnection,
  normalizeConnectionScope,
  normalizeContainer,
  normalizeInstallation,
  normalizeRuntimePageUrl,
  sessionContainerError,
};
