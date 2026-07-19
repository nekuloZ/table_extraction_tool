const TARGET_KINDS = new Set(["creator", "enterprise"]);
const ACCESS_ACCOUNT_STATUSES = new Set(["active", "disabled"]);
const RUN_FAILURE_STATUSES = new Set(["failed", "login_required"]);

function collectionError(message, status = 400, code = "") {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  if (code) error.code = code;
  return error;
}

function normalizeText(value) {
  return String(value || "").trim();
}

function requireText(value, label, maxLength = 160) {
  const text = normalizeText(value);
  if (!text) throw collectionError(`缺少${label}`);
  if (text.length > maxLength) throw collectionError(`${label}过长`);
  return text;
}

function positiveInteger(value, label) {
  const number = Number(value);
  if (!Number.isInteger(number) || number <= 0) {
    throw collectionError(`${label}不正确`);
  }
  return number;
}

function normalizeCategories(value) {
  const source = Array.isArray(value) ? value : [];
  const seen = new Set();
  const categories = [];
  for (const item of source) {
    const category = requireText(item, "品类", 80);
    const key = category.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    categories.push(category);
  }
  if (categories.length > 20) throw collectionError("品类数量不能超过 20 个");
  return categories;
}

function sourceTypeForTargetKind(targetKind) {
  return targetKind === "creator" ? "buyin" : "compass";
}

function normalizeBrowserConnection(value, expectedSourceType) {
  const source = value && typeof value === "object" ? value : {};
  const sourceType = requireText(source.sourceType, "浏览器连接来源", 30).toLowerCase();
  if (sourceType !== expectedSourceType) {
    throw collectionError("同行目标类型与浏览器连接来源不匹配");
  }
  return {
    sourceType,
    roomName: requireText(source.roomName, "浏览器连接标识", 200),
    accountName: requireText(source.accountName, "浏览器连接账号", 160),
  };
}

function normalizeAccessAccountInput(input = {}) {
  const status = normalizeText(input.status || "active").toLowerCase();
  if (!ACCESS_ACCOUNT_STATUSES.has(status)) {
    throw collectionError("访问账号状态不正确");
  }
  return {
    name: requireText(input.name, "抖店访问账号名称", 120),
    status,
    categories: normalizeCategories(input.categories),
  };
}

function normalizeWatchTargetInput(input = {}) {
  const targetKind = requireText(input.targetKind, "同行类型", 30).toLowerCase();
  if (!TARGET_KINDS.has(targetKind)) {
    throw collectionError("同行类型只支持 creator 或 enterprise");
  }
  const sourceType = sourceTypeForTargetKind(targetKind);
  const requestedSourceType = normalizeText(input.sourceType).toLowerCase();
  if (requestedSourceType && requestedSourceType !== sourceType) {
    throw collectionError("同行类型与采集来源不匹配");
  }
  const primaryCategory = normalizeText(input.primaryCategory);
  if (targetKind === "enterprise" && !primaryCategory) {
    throw collectionError("企业号必须选择一个主品类");
  }
  if (primaryCategory.length > 80) throw collectionError("主品类过长");
  return {
    douyinAccountId: requireText(input.douyinAccountId, "抖音号", 120),
    targetKind,
    primaryCategory: targetKind === "enterprise" ? primaryCategory : "",
    accessAccountId: positiveInteger(input.accessAccountId, "抖店访问账号"),
    sourceType,
    deviceId: requireText(input.deviceId, "采集设备", 120),
    containerId: requireText(input.containerId, "浏览器容器", 160),
    browserConnection: normalizeBrowserConnection(
      input.browserConnection || input.connection,
      sourceType
    ),
  };
}

function normalizeRunFailure(input = {}) {
  const status = normalizeText(input.status || "failed").toLowerCase();
  if (!RUN_FAILURE_STATUSES.has(status)) {
    throw collectionError("采集失败状态不正确");
  }
  return {
    status,
    errorCode: normalizeText(input.errorCode).slice(0, 80),
    errorMessage: normalizeText(input.errorMessage).slice(0, 1000),
  };
}

function shanghaiParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  return Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );
}

function scheduledForShanghaiSeven(date = new Date()) {
  const parts = shanghaiParts(date);
  return new Date(`${parts.year}-${parts.month}-${parts.day}T07:00:00+08:00`);
}

function isShanghaiScheduledMinute(date = new Date()) {
  const parts = shanghaiParts(date);
  return parts.hour === "07" && parts.minute === "00";
}

module.exports = {
  ACCESS_ACCOUNT_STATUSES,
  RUN_FAILURE_STATUSES,
  TARGET_KINDS,
  collectionError,
  isShanghaiScheduledMinute,
  normalizeAccessAccountInput,
  normalizeRunFailure,
  normalizeText,
  normalizeWatchTargetInput,
  positiveInteger,
  scheduledForShanghaiSeven,
  sourceTypeForTargetKind,
};
