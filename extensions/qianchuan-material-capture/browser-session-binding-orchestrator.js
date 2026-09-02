(function initBrowserSessionBindingOrchestrator(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.BrowserSessionBindingOrchestrator = api;
})(typeof globalThis === "object" ? globalThis : self, function createBindingOrchestratorApi() {
  function normalizeText(value) {
    return String(value || "").trim();
  }

  function bindingSource(intent = {}) {
    const reservationToken = normalizeText(intent.reservationToken);
    const accountId = Number(intent.accountId);
    const connectionId = Number(intent.connectionId);
    return {
      sourceType: normalizeText(intent.sourceType),
      roomName: normalizeText(intent.roomName),
      accountName: normalizeText(intent.accountName),
      ...(Number.isSafeInteger(accountId) && accountId > 0 ? { accountId } : {}),
      ...(Number.isSafeInteger(connectionId) && connectionId > 0 ? { connectionId } : {}),
      reservationRequired: true,
      ...(reservationToken ? { reservationToken } : {}),
    };
  }

  function sameBindingScope(source = {}, intent = {}) {
    const expected = bindingSource(intent);
    const sourceAccountId = Number(source.accountId);
    if (Number.isSafeInteger(expected.accountId) && expected.accountId > 0 &&
      Number.isSafeInteger(sourceAccountId) && sourceAccountId > 0) {
      return normalizeText(source.sourceType) === expected.sourceType && sourceAccountId === expected.accountId;
    }
    return (
      normalizeText(source.sourceType) === expected.sourceType &&
      normalizeText(source.roomName) === expected.roomName &&
      normalizeText(source.accountName) === expected.accountName
    );
  }

  async function claimBindingIntent({
    containerId = "",
    intent = {},
    client,
    claimConnection,
    normalizeErrorCode,
  } = {}) {
    if (!client || typeof client.updateBindingIntent !== "function") {
      throw new Error("缺少浏览器会话代理客户端");
    }
    const normalizedContainerId = normalizeText(containerId);
    const source = bindingSource(intent);
    if (!normalizedContainerId || !source.sourceType || !source.accountName ||
      (!source.roomName && !source.accountId)) {
      throw new Error("独立会话缺少待绑定的数据连接信息");
    }
    await client.updateBindingIntent({
      containerId: normalizedContainerId,
      status: "claiming",
      errorCode: "",
      errorMessage: "",
    });
    try {
      const claimed = await claimConnection(source);
      await client.updateBindingIntent({
        containerId: normalizedContainerId,
        status: "claimed",
        errorCode: "",
        errorMessage: "",
        pageUrl: normalizeText(claimed?.connection?.pageUrl),
      });
      return claimed;
    } catch (error) {
      await client.updateBindingIntent({
        containerId: normalizedContainerId,
        status: "claim_failed",
        errorCode: typeof normalizeErrorCode === "function" ? normalizeErrorCode(error) : "claim_failed",
        errorMessage: normalizeText(error?.message || error),
      });
      throw error;
    }
  }
  async function completePairing({
    input = {},
    targetUrl = "",
    client,
    saveContainerContext,
    claimConnection,
    updateTab,
    normalizeErrorCode,
  } = {}) {
    if (!client || typeof client.verifyPairing !== "function") throw new Error("缺少浏览器会话代理客户端");
    const containerId = normalizeText(input.containerId);
    const container = await client.verifyPairing(input);
    const savedContext = await saveContainerContext(container);
    const status = await client.getBindingWizardStatus({ containerId });
    const intent = status?.bindingIntent || {};
    if (!intent.sourceType || !intent.accountName ||
      (!normalizeText(intent.roomName) && !(Number.isSafeInteger(Number(intent.accountId)) && Number(intent.accountId) > 0))) {
      throw new Error("独立会话缺少待绑定的数据连接信息");
    }
    const claimed = await claimBindingIntent({
      containerId,
      intent,
      client,
      claimConnection,
      normalizeErrorCode,
    });
    await updateTab(targetUrl);
    return { container: savedContext, claimed, targetUrl };
  }

  async function bindingWizardFacts({ containerId, client, listConnections } = {}) {
    const nativeStatus = await client.getBindingWizardStatus({ containerId });
    const connections = typeof listConnections === "function" ? await listConnections() : [];
    const connection = Array.isArray(connections)
      ? connections.find((item) => sameBindingScope(item, nativeStatus?.bindingIntent || {})) || null
      : null;
    return {
      ...nativeStatus,
      connection,
    };
  }

  return {
    bindingSource,
    bindingWizardFacts,
    claimBindingIntent,
    completePairing,
    sameBindingScope,
  };
});
