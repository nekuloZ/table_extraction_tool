(function initBrowserSessionBindingCancellation(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.BrowserSessionBindingCancellation = api;
})(typeof globalThis === "object" ? globalThis : self, function createBindingCancellationApi() {
  function normalizeText(value) {
    return String(value || "").trim();
  }

  function normalizeScope(input = {}) {
    const accountId = Number(input.accountId);
    const connectionId = Number(input.connectionId);
    return {
      sourceType: normalizeText(input.sourceType),
      roomName: normalizeText(input.roomName),
      accountName: normalizeText(input.accountName),
      ...(Number.isSafeInteger(accountId) && accountId > 0 ? { accountId } : {}),
      ...(Number.isSafeInteger(connectionId) && connectionId > 0 ? { connectionId } : {}),
      reservationToken: normalizeText(input.reservationToken),
    };
  }

  function scopeIsComplete(scope = {}) {
    return Boolean(scope.sourceType && scope.accountName && (scope.roomName || scope.accountId));
  }

  function isConnectionBindingIntent(intent = {}) {
    return normalizeText(intent.purpose || "connection_binding") === "connection_binding";
  }

  function isMissingContainerError(error) {
    const message = normalizeText(error?.message || error);
    return (
      Number(error?.status) === 404 ||
      ["browser_session_container_missing", "container_not_found"].includes(normalizeText(error?.code)) ||
      /浏览器容器尚未登记|账号会话不存在或已删除|容器不存在|会话不存在/.test(message)
    );
  }

  function deletionBlockedError(connections = []) {
    const labels = connections
      .map((connection) => {
        const scope = normalizeScope(connection);
        return [scope.sourceType, scope.roomName, scope.accountName].filter(Boolean).join(" / ");
      })
      .filter(Boolean);
    const error = new Error(
      `该账号会话仍绑定数据连接${labels.length ? `：${labels.join("、")}` : ""}；请先解绑后再删除`
    );
    error.code = "container_has_bound_connections";
    return error;
  }

  async function cancelPendingBinding({
    containerId = "",
    scope = {},
    client,
    cancelReservation,
  } = {}) {
    const normalizedContainerId = normalizeText(containerId);
    const normalizedScope = normalizeScope(scope);
    if (!normalizedContainerId) throw new Error("请选择要取消绑定的独立会话");
    if (!scopeIsComplete(normalizedScope)) throw new Error("待取消的数据连接信息不完整");
    if (!client || typeof client.cancelBindingIntent !== "function") {
      throw new Error("缺少浏览器会话代理客户端");
    }
    if (typeof cancelReservation !== "function") {
      throw new Error("缺少服务端预留取消能力");
    }

    // 服务端先释放业务预留；本机随后清理中间态。任一步重试都必须保持幂等。
    const reservation = await cancelReservation(normalizedScope);
    let local;
    try {
      local = await client.cancelBindingIntent({ containerId: normalizedContainerId });
    } catch (error) {
      if (!isMissingContainerError(error)) throw error;
      local = { cancelled: true, missingContainer: true };
    }
    return {
      cancelled: true,
      reservation,
      local: local || { cancelled: true },
    };
  }

  async function prepareContainerDeletion({
    containerId = "",
    client,
    listConnections,
    cancelReservation,
  } = {}) {
    const normalizedContainerId = normalizeText(containerId);
    if (!normalizedContainerId) throw new Error("请选择要删除的账号会话");
    if (!client || typeof client.getBindingWizardStatus !== "function") {
      throw new Error("缺少浏览器会话代理客户端");
    }
    const connections = typeof listConnections === "function" ? await listConnections() : [];
    const boundConnections = (Array.isArray(connections) ? connections : []).filter((connection) => {
      const connectionContainerId = normalizeText(
        connection.sessionContainerId || connection.containerId || connection.container?.id
      );
      return connection.bindingStatus === "bound" && connectionContainerId === normalizedContainerId;
    });
    if (boundConnections.length) throw deletionBlockedError(boundConnections);

    const status = await client.getBindingWizardStatus({ containerId: normalizedContainerId });
    const intent = status?.bindingIntent || null;
    if (!intent) return { ready: true, cancelledPendingBinding: false };
    // profile_bootstrap 只建立独立 Profile 身份，不对应服务端数据连接预留；
    // 删除时只清本机中间态，不能因缺少直播间/账号字段误报“连接信息不完整”。
    if (!isConnectionBindingIntent(intent)) {
      await client.cancelBindingIntent({ containerId: normalizedContainerId });
      return { ready: true, cancelledPendingBinding: true, localOnly: true };
    }
    await cancelPendingBinding({
      containerId: normalizedContainerId,
      scope: intent,
      client,
      cancelReservation,
    });
    return { ready: true, cancelledPendingBinding: true };
  }

  return {
    cancelPendingBinding,
    isConnectionBindingIntent,
    isMissingContainerError,
    normalizeScope,
    prepareContainerDeletion,
  };
});
