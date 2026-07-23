(function initBrowserSessionProfileBootstrap(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.BrowserSessionProfileBootstrap = api;
})(typeof globalThis === "object" ? globalThis : self, function createBrowserSessionProfileBootstrapApi() {
  const PAIRING_PURPOSE_CONNECTION_BINDING = "connection_binding";
  const PAIRING_PURPOSE_PROFILE_BOOTSTRAP = "profile_bootstrap";
  const PAIRING_PURPOSES = Object.freeze([
    PAIRING_PURPOSE_CONNECTION_BINDING,
    PAIRING_PURPOSE_PROFILE_BOOTSTRAP,
  ]);

  function normalizeText(value) {
    return String(value || "").trim();
  }

  function normalizePairingPurpose(value, { fallback = PAIRING_PURPOSE_CONNECTION_BINDING } = {}) {
    const purpose = normalizeText(value) || fallback;
    if (!PAIRING_PURPOSES.includes(purpose)) {
      throw new Error("浏览器会话配对用途不正确");
    }
    return purpose;
  }

  function isPendingConnectionBinding(status = {}) {
    const pairing = status?.pairing || {};
    const intent = status?.bindingIntent || {};
    return (
      normalizePairingPurpose(intent.purpose) === PAIRING_PURPOSE_CONNECTION_BINDING &&
      normalizeText(pairing.status) === "pending" &&
      Boolean(normalizeText(pairing.pairingUrl))
    );
  }

  function connectionForContainer(connections, containerId) {
    return (Array.isArray(connections) ? connections : [])
      .filter((item) => normalizeText(item?.sessionContainerId || item?.containerId) === normalizeText(containerId))
      .filter((item) => normalizeText(item?.pageUrl))
      .sort((left, right) => normalizeText(left?.pageUrl).localeCompare(normalizeText(right?.pageUrl)));
  }

  function resolveContainerOpenAction({ containerId, status, connections, sourceId = "" } = {}) {
    if (isPendingConnectionBinding(status)) {
      return { kind: "resume_connection_pairing", url: normalizeText(status.pairing.pairingUrl) };
    }
    const available = connectionForContainer(connections, containerId);
    const selectedId = normalizeText(sourceId);
    if (selectedId) {
      const selected = available.find((item) => String(item.id || "") === selectedId);
      if (!selected) throw new Error("所选数据连接已失效，请刷新后重试");
      return { kind: "open_connection", url: normalizeText(selected.pageUrl), source: selected };
    }
    if (available.length === 1) return { kind: "open_connection", url: normalizeText(available[0].pageUrl), source: available[0] };
    if (available.length > 1) return { kind: "select_connection", connections: available };
    return { kind: "profile_bootstrap" };
  }

  async function completeProfileBootstrap({ input = {}, targetUrl = "", client, saveContainerContext, updateTab } = {}) {
    if (!client || typeof client.verifyPairing !== "function") throw new Error("缺少浏览器会话代理客户端");
    if (typeof saveContainerContext !== "function" || typeof updateTab !== "function") {
      throw new Error("浏览器会话初始化依赖不完整");
    }
    const container = await client.verifyPairing({
      containerId: normalizeText(input.containerId),
      code: normalizeText(input.code),
      purpose: PAIRING_PURPOSE_PROFILE_BOOTSTRAP,
    });
    const savedContext = await saveContainerContext(container);
    await updateTab(normalizeText(targetUrl));
    return { container: savedContext, targetUrl: normalizeText(targetUrl) };
  }

  return {
    PAIRING_PURPOSE_CONNECTION_BINDING,
    PAIRING_PURPOSE_PROFILE_BOOTSTRAP,
    PAIRING_PURPOSES,
    completeProfileBootstrap,
    connectionForContainer,
    isPendingConnectionBinding,
    normalizePairingPurpose,
    resolveContainerOpenAction,
  };
});
