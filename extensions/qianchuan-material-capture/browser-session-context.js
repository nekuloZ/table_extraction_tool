(function initBrowserSessionContext(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.BrowserSessionContext = api;
})(typeof globalThis === "object" ? globalThis : self, function createBrowserSessionContextApi() {
  const DEFAULT_CONTAINER_LABEL = "默认浏览器";
  const DEFAULT_SHARED_CONTAINER_ID = "shared-default-browser";
  const SUPPORTED_SOURCE_TYPES = new Set(["compass", "qianchuan", "shop", "buyin"]);

  function normalizeText(value) {
    return String(value || "").trim();
  }

  function normalizeMode(value) {
    return normalizeText(value) === "isolated" ? "isolated" : "shared";
  }

  function normalizeOptionalConnectionId(value) {
    const connectionId = Number(value);
    return Number.isInteger(connectionId) && connectionId > 0 ? connectionId : null;
  }

  function normalizeOptionalAccountId(value) {
    const accountId = Number(value);
    return Number.isSafeInteger(accountId) && accountId > 0 ? accountId : null;
  }

  function createBrowserSessionCredential() {
    const bytes = new Uint8Array(24);
    if (!globalThis.crypto?.getRandomValues) {
      throw new Error("当前浏览器不支持安全设备凭据生成");
    }
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
  }

  function normalizeBrowserSessionContext(input = {}) {
    const installationId = normalizeText(input.installationId);
    const containerId = normalizeText(input.containerId);
    if (!installationId || !containerId) return null;
    const deviceCredential = normalizeText(input.deviceCredential);
    const mode = normalizeMode(input.mode);
    return {
      installationId,
      // The shared Chrome profile is a single local login state. Older plugin
      // versions generated a new ID after reinstall, which created duplicates.
      containerId: mode === "shared" ? DEFAULT_SHARED_CONTAINER_ID : containerId,
      label: mode === "shared" ? DEFAULT_CONTAINER_LABEL : normalizeText(input.label) || DEFAULT_CONTAINER_LABEL,
      mode,
      ...(deviceCredential ? { deviceCredential } : {}),
    };
  }

  function createBrowserSessionContext(input = {}, { idFactory, credentialFactory } = {}) {
    const existing = normalizeBrowserSessionContext(input);
    if (existing) {
      if (existing.deviceCredential || typeof credentialFactory !== "function") return existing;
      return { ...existing, deviceCredential: normalizeText(credentialFactory()) };
    }
    if (typeof idFactory !== "function") {
      throw new Error("浏览器容器缺少本机 ID 生成器");
    }
    const installationId = normalizeText(input.installationId) || normalizeText(idFactory());
    const mode = normalizeMode(input.mode);
    const containerId = mode === "shared"
      ? DEFAULT_SHARED_CONTAINER_ID
      : normalizeText(input.containerId) || normalizeText(idFactory());
    if (!installationId || !containerId) {
      throw new Error("无法生成浏览器容器本机身份");
    }
    const deviceCredential = typeof credentialFactory === "function"
      ? normalizeText(credentialFactory())
      : "";
    if (typeof credentialFactory === "function" && !deviceCredential) {
      throw new Error("无法生成浏览器会话设备凭据");
    }
    return {
      installationId,
      containerId,
      label: mode === "shared" ? DEFAULT_CONTAINER_LABEL : normalizeText(input.label) || DEFAULT_CONTAINER_LABEL,
      mode,
      ...(deviceCredential ? { deviceCredential } : {}),
    };
  }

  function assignBrowserSessionContainer(context = {}, container = {}) {
    const current = normalizeBrowserSessionContext(context);
    if (!current) throw new Error("浏览器容器上下文无效");
    const requestedContainerId = normalizeText(container.id || container.containerId);
    const requestedLabel = normalizeText(container.label);
    const mode = normalizeMode(container.mode);
    if (!requestedContainerId || !requestedLabel) {
      throw new Error("浏览器容器配对信息不完整");
    }
    const containerId = mode === "shared" ? DEFAULT_SHARED_CONTAINER_ID : requestedContainerId;
    const label = mode === "shared" ? DEFAULT_CONTAINER_LABEL : requestedLabel;
    return {
      installationId: current.installationId,
      containerId,
      label,
      mode,
      ...(current.deviceCredential ? { deviceCredential: current.deviceCredential } : {}),
    };
  }

  function attachCurrentContainer(source = {}, context = {}) {
    const current = normalizeBrowserSessionContext(context);
    if (!current) throw new Error("浏览器容器上下文无效");
    return {
      ...source,
      sessionContainerId: current.containerId,
    };
  }

  function buildCaptureContext(source = {}, context = {}, { includeDeviceCredential = true } = {}) {
    const current = normalizeBrowserSessionContext(context);
    if (!current) throw new Error("浏览器容器上下文无效");
    const sourceType = normalizeText(source.sourceType);
    const roomName = normalizeText(source.roomName);
    const accountName = normalizeText(source.accountName);
    const connectionId = normalizeOptionalConnectionId(source.connectionId);
    const accountId = normalizeOptionalAccountId(source.accountId);
    if (!SUPPORTED_SOURCE_TYPES.has(sourceType)) {
      throw new Error("不支持的数据来源");
    }
    // 规范连接以平台 + 全局账号为主键。没有排班范围的账号也允许先完成
    // 页面绑定；无 accountId 的旧调用仍保持直播间和账号均必填。
    if (!accountName || (!roomName && !accountId)) {
      throw new Error("连接必须包含全局账号；旧连接还需包含直播间");
    }
    return {
      installationId: current.installationId,
      containerId: current.containerId,
      sourceType,
      roomName,
      accountName,
      ...(connectionId ? { connectionId } : {}),
      ...(accountId ? { accountId } : {}),
      // 设备凭据只用于工作台鉴权，绝不渲染到插件 UI 或持久化到业务数据。
      ...(includeDeviceCredential && current.deviceCredential
        ? { deviceCredential: current.deviceCredential }
        : {}),
    };
  }

  return {
    DEFAULT_CONTAINER_LABEL,
    DEFAULT_SHARED_CONTAINER_ID,
    SUPPORTED_SOURCE_TYPES,
    assignBrowserSessionContainer,
    attachCurrentContainer,
    buildCaptureContext,
    createBrowserSessionContext,
    createBrowserSessionCredential,
    normalizeOptionalConnectionId,
    normalizeOptionalAccountId,
    normalizeBrowserSessionContext,
  };
});
