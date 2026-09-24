// 直播大屏连接 controller：管理工作台连接、浏览器容器归属及运行页面 URL。
// 指标快照和提交由上层大屏采集域负责，避免连接状态与采集数据生命周期混杂。
(function initLiveDashboardConnectionController(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.LiveDashboardConnectionController = api;
})(typeof globalThis === "object" ? globalThis : self, function createLiveDashboardConnectionControllerApi() {
  function create(dependencies = {}) {
    const {
      BrowserSessionContext,
      getBrowserSessionDeviceStatus,
      getBrowserSessionLauncherClient,
      isLiveDashboardRuntimePage,
      normalizeLiveDashboardDataSource,
      registerBrowserSessionInstallation,
      resolveBrowserSessionWorkstation,
      requestJson,
      saveBrowserSessionDeviceStatus,
      updateCurrentBrowserSessionBindingIntent,
    } = dependencies;

    function liveDashboardSourceFromConnection(connection = {}) {
      const sourceType = String(connection.sourceType || "").trim();
      if (!["compass", "qianchuan", "shop"].includes(sourceType)) return null;
      return normalizeLiveDashboardDataSource({
        connectionId: connection.connectionId,
        accountId: connection.accountId,
        sourceType,
        roomName: connection.roomName,
        accountName: connection.accountName,
        accountDisplayName: connection.accountDisplayName,
        containerId: connection.containerId,
        primaryBinding: connection.primaryBinding,
        captureChannel: connection.captureChannel,
        bindingStatus: connection.bindingStatus,
        container: connection.container,
        pageUrl: connection.pageUrl,
        pageUpdatedAt: connection.pageUpdatedAt,
        updatedAt: connection.pageUpdatedAt,
      });
    }

    function browserSessionWorkbenchError(error) {
      if (Number(error?.status) === 404) {
        const next = new Error("工作台尚未部署浏览器会话代理接口，请更新工作台后重试。");
        next.code = "workbench_browser_session_api_unavailable";
        next.status = 404;
        return next;
      }
      return error;
    }

    function classifyBrowserSessionError(error) {
      const message = String(error?.message || error || "");
      if (/等待运营授权/.test(message)) return "device_pending";
      if (/已被撤销/.test(message)) return "device_revoked";
      if (/没有有效采集租约/.test(message)) return "lease_missing";
      if (/采集通道已被其他会话占用|正由另一台已授权设备采集/.test(message)) return "lease_conflict";
      if (/该数据连接已归属另一个浏览器容器|当前浏览器容器不属于此数据连接|当前浏览器容器不属于此连接/.test(message)) {
        return "container_mismatch";
      }
      if (/已迁移|重新绑定|CONNECTION_REBIND_REQUIRED/.test(message)) return "rebind_required";
      if (/工作台尚未部署浏览器会话代理接口/.test(message)) return "workbench_api_unavailable";
      return "unknown";
    }

    function browserSessionErrorMessage(error) {
      const code = classifyBrowserSessionError(error);
      const messages = {
        device_pending: "当前设备等待运营授权，请联系运营在「设备授权」页面授权。",
        device_revoked: "当前设备已被运营撤销，无法继续提交数据。",
        lease_missing: "当前设备没有有效采集租约，请在目标页面点击「连接当前页」后重试。",
        lease_conflict: "该账号采集通道已被其他会话占用；请等待对方释放或租约过期。当前绑定仍会保留。",
        container_mismatch: "当前浏览器容器不属于此连接，请打开已分配浏览器。",
        rebind_required: "该连接已在工作台完成账号迁移，请确认平台和全局账号后重新绑定当前页。",
        workbench_api_unavailable: "工作台尚未部署浏览器会话代理接口，请更新工作台后重试。",
      };
      return messages[code] || String(error?.message || error || "浏览器会话请求失败");
    }

    async function requestBrowserSessionJson(path, options) {
      try {
        return await requestJson(path, options);
      } catch (error) {
        throw browserSessionWorkbenchError(error);
      }
    }

    async function getLiveDashboardConnectionSources() {
      const workstation = await resolveBrowserSessionWorkstation();
      const connections = await requestBrowserSessionJson("/api/browser-sessions/connections/owned", {
        method: "POST",
        body: {
          deviceId: workstation.id,
          deviceCredential: workstation.credential,
        },
      });
      return (Array.isArray(connections) ? connections : [])
        .map(liveDashboardSourceFromConnection)
        .filter(Boolean)
        .sort((left, right) =>
          String(right.pageUpdatedAt || right.updatedAt || "").localeCompare(
            String(left.pageUpdatedAt || left.updatedAt || "")
          )
        );
    }

    async function getLiveDashboardDataSources() {
      return getLiveDashboardConnectionSources();
    }

    async function claimLiveDashboardConnection(source = {}, { acquireLease = true } = {}) {
      const context = await registerBrowserSessionInstallation();
      const boundSource = BrowserSessionContext.attachCurrentContainer(source, context);
      const captureContext = BrowserSessionContext.buildCaptureContext(boundSource, context, {
        includeDeviceCredential: true,
      });
      try {
        const connection = await requestBrowserSessionJson("/api/browser-sessions/connections", {
          method: "POST",
          body: {
            ...captureContext,
            allowSharedBinding: true,
            ...(String(source.reservationToken || "").trim()
              ? { reservationToken: String(source.reservationToken).trim() }
              : {}),
            ...(source.reservationRequired === true ? { reservationRequired: true } : {}),
          },
        });
        const lease = acquireLease
          ? await requestBrowserSessionJson("/api/browser-sessions/connections/lease", {
            method: "POST",
            body: captureContext,
          })
          : null;
        const confirmedCaptureContext = {
          ...captureContext,
          // 账号级连接可被多个直播间引用。会话租约保持连接的规范旧范围，
          // 实际写入目标则由服务端用 accountId + capturedAt 重新判定。
          roomName: String(connection?.roomName || captureContext.roomName || ""),
          accountName: String(connection?.accountName || captureContext.accountName || ""),
          ...(Number(connection?.connectionId) > 0 ? { connectionId: Number(connection.connectionId) } : {}),
          ...(Number(connection?.accountId) > 0 ? { accountId: Number(connection.accountId) } : {}),
        };
        await saveBrowserSessionDeviceStatus({
          status: "claimed",
          device: (await getBrowserSessionDeviceStatus()).device,
          error: null,
        });
        return {
          source: liveDashboardSourceFromConnection(connection) || boundSource,
          captureContext: confirmedCaptureContext,
          connection,
          lease,
        };
      } catch (error) {
        const deviceStatus = await getBrowserSessionDeviceStatus();
        await saveBrowserSessionDeviceStatus({
          status: "error",
          device: deviceStatus.device,
          error: {
            code: classifyBrowserSessionError(error),
            message: browserSessionErrorMessage(error),
            rawMessage: String(error?.message || error || ""),
          },
        });
        throw error;
      }
    }

    async function reserveLiveDashboardConnection(input = {}) {
      const source = normalizeLiveDashboardDataSource(input);
      if (!Number.isSafeInteger(Number(source.accountId)) || Number(source.accountId) <= 0 || !source.accountName) {
        throw new Error("请选择已确认的全局账号后再创建独立会话");
      }
      const context = await registerBrowserSessionInstallation();
      const connection = await requestBrowserSessionJson("/api/browser-sessions/connections/reserve", {
        method: "POST",
        body: {
          sourceType: source.sourceType,
          roomName: source.roomName,
          accountName: source.accountName,
          accountId: Number(source.accountId),
          installationId: context.installationId,
          deviceCredential: context.deviceCredential,
        },
      });
      return {
        source: {
          ...liveDashboardSourceFromConnection(connection),
          reservationToken: String(connection.reservationToken || "").trim(),
        },
        sources: await getLiveDashboardConnectionSources(),
      };
    }

    async function cancelLiveDashboardConnectionReservation(input = {}) {
      const source = normalizeLiveDashboardDataSource(input);
      const reservationToken = String(input.reservationToken || "").trim();
      if (!source.accountName || !Number.isSafeInteger(Number(source.accountId)) || Number(source.accountId) <= 0) {
        throw new Error("待取消的数据连接信息不完整");
      }
      const context = await registerBrowserSessionInstallation();
      return requestBrowserSessionJson("/api/browser-sessions/connections/reservations/cancel", {
        method: "POST",
        body: {
          sourceType: source.sourceType,
          roomName: source.roomName,
          accountName: source.accountName,
          accountId: Number(source.accountId),
          ...(Number.isSafeInteger(Number(source.connectionId)) && Number(source.connectionId) > 0
            ? { connectionId: Number(source.connectionId) }
            : {}),
          installationId: context.installationId,
          deviceCredential: context.deviceCredential,
          ...(reservationToken ? { reservationToken } : {}),
        },
      });
    }

    async function openLiveDashboardConnection(input = {}) {
      const sourceId = String(input.sourceId || "").trim();
      const sources = await getLiveDashboardConnectionSources();
      const source = sources.find((item) => item.id === sourceId) || null;
      if (!source) throw new Error("数据连接不存在或已更新");
      if (source.bindingStatus === "unbound" || !source.sessionContainerId) {
        throw new Error("该连接尚未绑定浏览器会话，请在对应账号会话中连接当前页");
      }
      if (!source.pageUrl) {
        throw new Error("该连接尚未保存直播大屏网址，请先在对应页面连接当前页");
      }
      const container = source.sessionContainer || {};
      if (!container.id || !container.mode) {
        throw new Error("该连接缺少浏览器容器信息");
      }
      const client = getBrowserSessionLauncherClient();
      let containerId = container.id;
      if (container.mode === "shared") {
        const sharedContainer = await client.registerSharedContainer({
          id: container.id,
          label: container.label || "默认浏览器",
        });
        containerId = sharedContainer.id;
      }
      return client.openContainer({
        containerId,
        url: source.pageUrl,
      });
    }

    async function unbindLiveDashboardConnection(input = {}) {
      const sourceId = String(input.sourceId || "").trim();
      const sources = await getLiveDashboardConnectionSources();
      const source = sources.find((item) => item.id === sourceId) || null;
      if (!source) throw new Error("数据连接不存在或已更新");
      if (source.bindingStatus === "unbound") return { source, sources };
      const workstation = await resolveBrowserSessionWorkstation();
      const connection = await requestBrowserSessionJson("/api/browser-sessions/connections/unbind", {
        method: "POST",
        body: {
          connectionId: source.connectionId,
          expectedContainerId: source.sessionContainerId,
          deviceId: workstation.id,
          deviceCredential: workstation.credential,
        },
      });
      // 解除已绑定连接时，也必须清理该独立会话遗留的配对意图。
      // 否则再次使用同一会话绑定时，旧 reservationToken 会去认领新预留并触发 409。
      let cleanupWarning = "";
      try {
        const client = getBrowserSessionLauncherClient();
        if (typeof client?.cancelBindingIntent === "function") {
          await client.cancelBindingIntent({ containerId: source.sessionContainerId });
        }
      } catch (_error) {
        cleanupWarning = "连接已解绑；本机会话配对信息未清理，请关闭原会话后重试清理。";
      }
      return {
        source: liveDashboardSourceFromConnection(connection),
        sources: sources.map((item) => item.id === source.id ? liveDashboardSourceFromConnection(connection) : item),
        cleanupWarning,
      };
    }

    async function releaseLiveDashboardCaptureChannel(input = {}) {
      const sourceId = String(input.sourceId || "").trim();
      const sources = await getLiveDashboardConnectionSources();
      const source = sources.find((item) => item.id === sourceId);
      if (!source || source.bindingStatus !== "bound") {
        throw new Error("当前账号会话没有已保存的数据连接");
      }
      const context = await registerBrowserSessionInstallation();
      if (String(source.sessionContainerId) !== String(context.containerId)) {
        throw new Error("只能在占用采集通道的账号会话中释放");
      }
      const captureContext = BrowserSessionContext.buildCaptureContext(source, context, {
        includeDeviceCredential: true,
      });
      const result = await requestBrowserSessionJson("/api/browser-sessions/connections/lease/release", {
        method: "POST",
        body: captureContext,
      });
      return { ...result, sources: await getLiveDashboardConnectionSources() };
    }

    async function deleteLiveDashboardConnection() {
      throw new Error("删除连接请登录工作台操作；插件仅支持解除绑定");
    }

    async function syncLiveDashboardConnectionPage(source = {}, pageUrl) {
      const context = await registerBrowserSessionInstallation();
      const boundSource = BrowserSessionContext.attachCurrentContainer(source, context);
      const captureContext = BrowserSessionContext.buildCaptureContext(boundSource, context);
      const connection = await requestBrowserSessionJson("/api/browser-sessions/connections/page", {
        method: "POST",
        body: {
          ...captureContext,
          pageUrl,
        },
      });
      await updateCurrentBrowserSessionBindingIntent({
        status: "ready",
        pageUrl: String(connection.pageUrl || pageUrl || ""),
        errorCode: "",
        errorMessage: "",
      });
      return {
        source: liveDashboardSourceFromConnection(connection),
        captureContext,
        connection,
      };
    }

    async function rebindLiveDashboardConnection(input = {}) {
      const connectionId = Number(input.connectionId);
      const accountId = Number(input.accountId);
      const sourceType = String(input.sourceType || "").trim();
      if (!Number.isSafeInteger(connectionId) || connectionId <= 0) {
        throw new Error("缺少待重新绑定的数据连接");
      }
      if (!Number.isSafeInteger(accountId) || accountId <= 0 || !sourceType) {
        throw new Error("请确认平台和全局账号后重新绑定");
      }
      if (!isLiveDashboardRuntimePage(sourceType, input.pageUrl)) {
        throw new Error("请先打开所选平台的直播大屏页面");
      }
      const context = await registerBrowserSessionInstallation();
      const connection = await requestBrowserSessionJson(
        `/api/browser-sessions/connections/${connectionId}/rebind`,
        {
          method: "POST",
          body: {
            installationId: context.installationId,
            deviceCredential: context.deviceCredential,
            containerId: context.containerId,
            sourceType,
            accountId,
            pageUrl: input.pageUrl,
            confirmed: true,
          },
        }
      );
      const source = liveDashboardSourceFromConnection(connection?.connection || connection);
      if (!source?.connectionId) throw new Error("重新绑定后未返回规范数据连接");
      const captureContext = BrowserSessionContext.buildCaptureContext(source, context, {
        includeDeviceCredential: true,
      });
      const lease = await requestBrowserSessionJson("/api/browser-sessions/connections/lease", {
        method: "POST",
        body: captureContext,
      });
      await updateCurrentBrowserSessionBindingIntent({
        status: "ready",
        pageUrl: String(source.pageUrl || input.pageUrl || ""),
        errorCode: "",
        errorMessage: "",
      });
      return {
        source,
        captureContext: {
          ...captureContext,
          connectionId: Number(source.connectionId),
          accountId: Number(source.accountId),
        },
        connection: connection?.connection || connection,
        lease,
      };
    }

    async function saveLiveDashboardDataSource(input = {}) {
      const draftSource = normalizeLiveDashboardDataSource(input);
      if (!Number.isSafeInteger(Number(draftSource.accountId)) || Number(draftSource.accountId) <= 0 || !draftSource.accountName) {
        throw new Error("请选择已确认的全局账号后再保存来源。");
      }
      const claimed = await claimLiveDashboardConnection(draftSource, { acquireLease: false });
      let connection = claimed.connection;
      if (isLiveDashboardRuntimePage(draftSource.sourceType, input.pageUrl)) {
        connection = (await syncLiveDashboardConnectionPage(claimed.source, input.pageUrl)).connection;
      }
      const source = liveDashboardSourceFromConnection(connection);
      const sources = await getLiveDashboardConnectionSources();
      return { source, sources };
    }

    return {
      browserSessionErrorMessage,
      browserSessionWorkbenchError,
      cancelLiveDashboardConnectionReservation,
      claimLiveDashboardConnection,
      classifyBrowserSessionError,
      deleteLiveDashboardConnection,
      getLiveDashboardConnectionSources,
      getLiveDashboardDataSources,
      liveDashboardSourceFromConnection,
      openLiveDashboardConnection,
      requestBrowserSessionJson,
      releaseLiveDashboardCaptureChannel,
      rebindLiveDashboardConnection,
      reserveLiveDashboardConnection,
      saveLiveDashboardDataSource,
      syncLiveDashboardConnectionPage,
      unbindLiveDashboardConnection,
    };
  }

  return { create };
});
