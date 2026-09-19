// 浏览器会话 controller：负责容器、配对、设备登记与心跳。
// 直播大屏连接的领取/迁移仍由上层注入，避免把两类业务状态耦合在同一模块。
(function initBrowserSessionController(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.BrowserSessionController = api;
})(typeof globalThis === "object" ? globalThis : self, function createBrowserSessionControllerApi() {
  function create(dependencies = {}) {
    const {
      BrowserSessionBindingCancellation,
      BrowserSessionBindingOrchestrator,
      BrowserSessionBindingWizardState,
      BrowserSessionContext,
      BrowserSessionLauncherClient,
      BrowserSessionProfileBootstrap,
      browserExtensionVersion,
      browserSessionErrorMessage,
      browserSessionHeartbeatAlarmName,
      browserSessionHeartbeatPeriodMinutes,
      browserSessionContextKey,
      browserSessionDeviceStatusKey,
      browserSessionStartUrls = {},
      cancelLiveDashboardConnectionReservation,
      claimLiveDashboardConnection,
      classifyBrowserSessionError,
      competitorCollectionStartUrl,
      createBrowserSessionId,
      chrome,
      getBaseUrl,
      getLiveDashboardConnectionSources,
      requestBrowserSessionJson,
    } = dependencies;

    const startUrls = {
      compass: "https://compass.jinritemai.com/",
      qianchuan: "https://qianchuan.jinritemai.com/",
      ...browserSessionStartUrls,
    };
    const pairingStartUrls = {
      ...startUrls,
      buyin: competitorCollectionStartUrl,
    };
    const pairingCompletions = new Map();

    function launcherClient() {
      if (!BrowserSessionLauncherClient) {
        throw new Error("浏览器会话代理模块未加载，请重新安装插件");
      }
      return BrowserSessionLauncherClient.createBrowserSessionAgentClient({ chromeApi: chrome });
    }

    async function getBrowserSessionContext() {
      if (!BrowserSessionContext) {
        throw new Error("浏览器容器模块未加载，请重新安装插件");
      }
      const result = await chrome.storage.local.get([browserSessionContextKey]);
      const stored = result[browserSessionContextKey] || {};
      const context = BrowserSessionContext.createBrowserSessionContext(stored, {
        idFactory: createBrowserSessionId,
        credentialFactory: BrowserSessionContext.createBrowserSessionCredential,
      });
      if (JSON.stringify(stored) !== JSON.stringify(context)) {
        await chrome.storage.local.set({ [browserSessionContextKey]: context });
      }
      return context;
    }

    function normalizeBrowserSessionWorkstation(input = {}) {
      const workstation = {
        id: String(input.id || "").trim(),
        label: String(input.label || "").trim(),
        credential: String(input.credential || "").trim(),
      };
      if (!workstation.id || !workstation.label || !workstation.credential) {
        throw new Error("浏览器会话代理返回的电脑身份无效，请重新安装");
      }
      return workstation;
    }

    async function resolveBrowserSessionWorkstation() {
      const client = launcherClient();
      if (typeof client.getWorkstationIdentity !== "function") {
        throw new Error("浏览器会话代理版本过旧，无法识别整台电脑，请重新安装当前代理");
      }
      return normalizeBrowserSessionWorkstation(await client.getWorkstationIdentity());
    }

    async function saveBrowserSessionDeviceStatus(status = {}) {
      await chrome.storage.local.set({
        [browserSessionDeviceStatusKey]: {
          ...status,
          updatedAt: new Date().toISOString(),
        },
      });
    }

    async function getBrowserSessionDeviceStatus() {
      const result = await chrome.storage.local.get([browserSessionDeviceStatusKey]);
      return result[browserSessionDeviceStatusKey] || { status: "unknown" };
    }

    async function ensureBrowserSessionHeartbeatAlarm() {
      const alarms = chrome?.alarms;
      if (!alarms?.create) return null;
      await alarms.clear(browserSessionHeartbeatAlarmName);
      return alarms.create(browserSessionHeartbeatAlarmName, {
        periodInMinutes: browserSessionHeartbeatPeriodMinutes,
      });
    }

    async function registerBrowserSessionInstallation() {
      const context = await getBrowserSessionContext();
      const workstation = await resolveBrowserSessionWorkstation();
      const result = await requestBrowserSessionJson("/api/browser-sessions/register", {
        method: "POST",
        body: {
          container: {
            id: context.containerId,
            label: context.label,
            mode: context.mode,
          },
          installation: {
            id: context.installationId,
            containerId: context.containerId,
            extensionVersion: browserExtensionVersion(),
            capabilities: ["account_target_v1"],
          },
          device: {
            id: workstation.id,
            label: workstation.label,
            credential: workstation.credential,
          },
          previousDeviceCredential: context.deviceCredential,
        },
      });
      await saveBrowserSessionDeviceStatus({
        status: "registered",
        device: result?.device || null,
        error: null,
        updatedAt: new Date().toISOString(),
      });
      const registeredContext = {
        ...context,
        deviceCredential: workstation.credential,
      };
      await chrome.storage.local.set({
        [browserSessionContextKey]: registeredContext,
      });
      await ensureBrowserSessionHeartbeatAlarm();
      return {
        ...registeredContext,
        workstationId: workstation.id,
      };
    }

    async function sendBrowserSessionHeartbeat() {
      const context = await getBrowserSessionContext();
      if (!context.installationId) return null;
      try {
        const client = launcherClient();
        await client.flushPendingCollectionRetires?.().catch(() => {});
        return await requestBrowserSessionJson("/api/browser-sessions/heartbeat", {
          method: "POST",
          body: {
            installationId: context.installationId,
            deviceCredential: context.deviceCredential,
          },
        });
      } catch (_error) {
        // Heartbeat failures are non-fatal; the next beat or user action will retry.
        return null;
      }
    }

    async function getBrowserSessionLauncherStatus() {
      const context = await getBrowserSessionContext();
      try {
        const client = launcherClient();
        const health = await client.health();
        if (context.mode === "shared") {
          await client.registerSharedContainer({
            id: context.containerId,
            label: context.label,
          });
        }
        const containers = await client.listContainers();
        return {
          available: health?.status === "ok",
          context,
          containers,
          error: "",
          errorCode: "",
          agent: health?.agent || null,
        };
      } catch (error) {
        return {
          available: false,
          context,
          containers: [],
          error: error.message || "浏览器会话代理未启动",
          errorCode: error.code || "browser_session_agent_unavailable",
        };
      }
    }

    function browserSessionPairingPayloadFromUrl(value) {
      try {
        const url = new URL(String(value || ""));
        const containerId = String(url.searchParams.get("__jarvis_container_id") || "").trim();
        const code = String(url.searchParams.get("__jarvis_pairing_code") || "").trim();
        const site = String(url.searchParams.get("__jarvis_platform") || "").trim();
        if (!containerId || !code || !pairingStartUrls[site]) return null;
        return { containerId, code, site };
      } catch (_error) {
        return null;
      }
    }

    async function saveBrowserSessionContainerContext(container = {}) {
      const current = await getBrowserSessionContext();
      const context = BrowserSessionContext.assignBrowserSessionContainer(current, container);
      await chrome.storage.local.set({ [browserSessionContextKey]: context });
      return { context, registered: false, warning: "" };
    }

    async function beginBrowserSessionProfileBootstrap(input = {}) {
      const containerId = String(input.containerId || "").trim();
      if (!containerId) throw new Error("请选择要打开的独立会话");
      const client = launcherClient();
      const health = await client.health();
      if (!health?.agent?.capabilities?.profileBootstrap) {
        const error = new Error("浏览器会话代理版本过旧，请重新加载插件并运行最新安装包后重试。");
        error.code = "browser_session_agent_upgrade_required";
        throw error;
      }
      const baseUrl = await getBaseUrl();
      const pairingUrl = new URL("/browser-session-pair", baseUrl);
      pairingUrl.searchParams.set("site", "buyin");
      return client.beginPairing({
        containerId,
        pairingBaseUrl: pairingUrl.toString(),
        targetUrl: "",
        site: "buyin",
        bindingIntent: {
          purpose: BrowserSessionProfileBootstrap.PAIRING_PURPOSE_PROFILE_BOOTSTRAP,
          site: "buyin",
          targetUrl: competitorCollectionStartUrl,
          status: "reserved",
        },
      });
    }

    async function preferredBrowserSessionUrl(containerId, fallbackUrl = "") {
      try {
        const sources = await getLiveDashboardConnectionSources();
        const source = sources.find(
          (item) => item.sessionContainerId === containerId && String(item.pageUrl || "").trim()
        );
        if (source?.pageUrl) return String(source.pageUrl).trim();
      } catch (_error) {
        // 本机会话仍可打开；在线连接暂不可读时退回调用方提供的平台地址。
      }
      return String(fallbackUrl || "").trim();
    }

    async function openBrowserSessionContainer(input = {}) {
      const containerId = String(input.containerId || "").trim();
      const client = launcherClient();
      if (!containerId) throw new Error("请选择要打开的独立会话");
      const [status, sources] = await Promise.all([
        client.getBindingWizardStatus({ containerId }),
        getLiveDashboardConnectionSources(),
      ]);
      const action = BrowserSessionProfileBootstrap.resolveContainerOpenAction({
        containerId,
        status,
        connections: sources,
        sourceId: String(input.sourceId || "").trim(),
      });
      if (action.kind === "resume_connection_pairing" || action.kind === "open_connection") {
        await client.openContainer({ containerId, url: action.url });
        return { action: action.kind, url: action.url };
      }
      if (action.kind === "select_connection") {
        return { action: action.kind, connections: action.connections };
      }
      const bootstrap = await beginBrowserSessionProfileBootstrap({ containerId });
      return { action: "profile_bootstrap", pairingUrl: bootstrap.pairingUrl };
    }

    async function createIsolatedBrowserSessionContainer(input = {}) {
      const label = String(input.label || "").trim();
      const site = String(input.site || "compass").trim();
      const targetUrl = String(input.url || startUrls[site] || "").trim();
      const shouldOpen = input.open !== false;
      if (!label) throw new Error("请填写账号会话名称");
      if (!targetUrl) throw new Error("不支持的会话平台类型");
      const client = launcherClient();
      const container = await client.createContainer({
        id: `container-${createBrowserSessionId()}`,
        label,
      });
      const opened = shouldOpen
        ? await openBrowserSessionContainer({ containerId: container.id, site, url: targetUrl })
        : null;
      return { container, targetUrl, opened: shouldOpen, action: opened?.action || "created" };
    }

    async function renameBrowserSessionContainer(input = {}) {
      const containerId = String(input.containerId || "").trim();
      const label = String(input.label || "").trim();
      if (!containerId || !label) throw new Error("请填写账号会话名称");

      const client = launcherClient();
      const containers = await client.listContainers();
      const container = containers.find((item) => item.id === containerId);
      if (!container) throw new Error("账号会话不存在或已删除");
      if (container.mode !== "isolated") throw new Error("默认共享会话不能重命名");
      return client.createContainer({ id: containerId, label });
    }

    async function useBrowserSessionContainer(input = {}) {
      void input;
      throw new Error("不能在当前浏览器中切换账号会话，请打开目标会话窗口");
    }

    async function deleteBrowserSessionContainer(input = {}) {
      const containerId = String(input.containerId || "").trim();
      if (!containerId) throw new Error("请选择要删除的账号会话");

      const client = launcherClient();
      const containers = await client.listContainers();
      const container = containers.find((item) => item.id === containerId);
      if (!container) throw new Error("账号会话不存在或已删除");
      if (container.mode !== "isolated") throw new Error("默认共享会话不能删除");
      await BrowserSessionBindingCancellation.prepareContainerDeletion({
        containerId,
        client,
        listConnections: getLiveDashboardConnectionSources,
        cancelReservation: cancelLiveDashboardConnectionReservation,
      });
      try {
        return client.deleteContainer({ containerId });
      } catch (error) {
        if (/EBUSY|resource busy|locked/i.test(String(error?.message || error))) {
          throw new Error("该账号会话窗口仍在运行，请先关闭窗口后再删除");
        }
        throw error;
      }
    }

    async function clearBrowserSessionContainerCache(input = {}) {
      const containerId = String(input.containerId || "").trim();
      if (!containerId) throw new Error("请选择要清理缓存的账号会话");

      const client = launcherClient();
      const containers = await client.listContainers();
      const container = containers.find((item) => item.id === containerId);
      if (!container) throw new Error("账号会话不存在或已删除");
      if (container.mode !== "isolated") throw new Error("默认共享会话不能清理独立 Profile 缓存");
      try {
        return await client.clearContainerCache({ containerId });
      } catch (error) {
        if (/仍在运行|被浏览器占用|EBUSY|resource busy|locked/i.test(String(error?.message || error))) {
          throw new Error("该账号会话窗口仍在运行，请先关闭窗口后再清理缓存");
        }
        throw error;
      }
    }

    async function beginBrowserSessionContainerPairing(input = {}) {
      const containerId = String(input.containerId || "").trim();
      const site = String(input.site || "").trim();
      const targetUrl = startUrls[site];
      if (!containerId || !targetUrl) throw new Error("账号会话或平台类型无效");
      const baseUrl = await getBaseUrl();
      const pairingUrl = new URL("/browser-session-pair", baseUrl);
      pairingUrl.searchParams.set("site", site);
      const client = launcherClient();
      return client.beginPairing({
        containerId,
        // 先在稳定的工作台页面写入独立 Profile 身份；平台官网 SPA 可能在插件启动前清掉查询参数。
        pairingBaseUrl: pairingUrl.toString(),
        targetUrl: "",
        site,
        retryPairing: input.retryPairing === true,
        bindingIntent: {
          purpose: BrowserSessionProfileBootstrap.PAIRING_PURPOSE_CONNECTION_BINDING,
          sourceType: String(input.sourceType || site).trim(),
          roomName: String(input.roomName || "").trim(),
          accountName: String(input.accountName || "").trim(),
          ...(Number.isSafeInteger(Number(input.accountId)) && Number(input.accountId) > 0
            ? { accountId: Number(input.accountId) }
            : {}),
          ...(Number.isSafeInteger(Number(input.connectionId)) && Number(input.connectionId) > 0
            ? { connectionId: Number(input.connectionId) }
            : {}),
          reservationToken: String(input.reservationToken || "").trim(),
          site,
          targetUrl,
          status: "reserved",
        },
      });
    }

    async function pairBrowserSessionContainer(input = {}) {
      const client = launcherClient();
      const container = await client.verifyPairing(input);
      return saveBrowserSessionContainerContext(container);
    }

    async function completeBrowserSessionPairing(input = {}, sender = {}) {
      const site = String(input.site || "").trim();
      const targetUrl = pairingStartUrls[site];
      const tabId = Number(sender.tab?.id);
      const containerId = String(input.containerId || "").trim();
      const pairingKey = [containerId, String(input.code || "")].join("|");
      if (!targetUrl || !Number.isInteger(tabId) || !containerId) {
        throw new Error("浏览器会话配对页面信息无效");
      }
      if (pairingCompletions.has(pairingKey)) {
        return pairingCompletions.get(pairingKey);
      }
      const client = launcherClient();
      const completion = (async () => {
        const status = await client.getBindingWizardStatus({ containerId });
        const purpose = BrowserSessionProfileBootstrap.normalizePairingPurpose(status?.bindingIntent?.purpose);
        if (purpose === BrowserSessionProfileBootstrap.PAIRING_PURPOSE_PROFILE_BOOTSTRAP) {
          if (site !== "buyin") throw new Error("登录态初始化必须在抖店同行采集页面完成");
          return BrowserSessionProfileBootstrap.completeProfileBootstrap({
            input,
            targetUrl,
            client,
            saveContainerContext: saveBrowserSessionContainerContext,
            updateTab: (url) => chrome.tabs.update(tabId, { url }),
          });
        }
        return BrowserSessionBindingOrchestrator.completePairing({
          input: { ...input, purpose },
          targetUrl,
          client,
          saveContainerContext: saveBrowserSessionContainerContext,
          claimConnection: claimLiveDashboardConnection,
          updateTab: (url) => chrome.tabs.update(tabId, { url }),
          normalizeErrorCode: (error) =>
            BrowserSessionBindingWizardState.normalizeBindingWizardErrorCode({
              code: classifyBrowserSessionError(error),
              message: browserSessionErrorMessage(error),
            }),
        });
      })();
      pairingCompletions.set(pairingKey, completion);
      setTimeout(() => pairingCompletions.delete(pairingKey), 60 * 1000);
      return completion;
    }

    async function getBrowserSessionBindingWizardStatus(input = {}) {
      const containerId = String(input.containerId || "").trim();
      if (!containerId) throw new Error("请选择要检查的独立会话");
      const facts = await BrowserSessionBindingOrchestrator.bindingWizardFacts({
        containerId,
        client: launcherClient(),
        listConnections: getLiveDashboardConnectionSources,
      });
      return {
        ...facts,
        view: BrowserSessionBindingWizardState.deriveBindingWizardState(facts),
      };
    }

    async function retryBrowserSessionBinding(input = {}) {
      const containerId = String(input.containerId || "").trim();
      const client = launcherClient();
      const status = await client.getBindingWizardStatus({ containerId });
      const intent = status?.bindingIntent || {};

      return beginBrowserSessionContainerPairing({
        containerId,
        site: String(intent.site || input.site || "").trim(),
        sourceType: intent.sourceType,
        roomName: intent.roomName,
        accountName: intent.accountName,
        accountId: Number(intent.accountId) || Number(input.accountId) || null,
        connectionId: Number(intent.connectionId) || Number(input.connectionId) || null,
        reservationToken: String(intent.reservationToken || input.reservationToken || "").trim(),
        retryPairing: true,
      });
    }

    async function openBrowserSessionBinding(input = {}) {
      const containerId = String(input.containerId || "").trim();
      if (!containerId) throw new Error("请选择要打开的独立会话");
      const client = launcherClient();
      const status = await client.getBindingWizardStatus({ containerId });
      const intent = status?.bindingIntent || {};
      const pairing = status?.pairing || {};
      const site = String(intent.site || input.site || "").trim();
      const url =
        (String(pairing.status || "") === "pending" && String(pairing.pairingUrl || "").trim()) ||
        String(intent.pageUrl || intent.targetUrl || startUrls[site] || "").trim();
      if (!url) throw new Error("独立会话缺少可打开的页面地址");
      return client.openContainer({ containerId, url });
    }

    async function cancelBrowserSessionBinding(input = {}) {
      const containerId = String(input.containerId || "").trim();
      if (!containerId) throw new Error("请选择要取消绑定的独立会话");
      const client = launcherClient();
      let intent = {};
      const inputScope = {
        sourceType: String(input.sourceType || "").trim(),
        roomName: String(input.roomName || "").trim(),
        accountName: String(input.accountName || "").trim(),
        accountId: Number(input.accountId) || null,
        connectionId: Number(input.connectionId) || null,
        reservationToken: String(input.reservationToken || "").trim(),
      };
      const inputScopeComplete = Boolean(
        inputScope.sourceType && inputScope.accountName &&
        (inputScope.roomName || inputScope.accountId) && inputScope.reservationToken
      );
      if (!inputScopeComplete) {
        try {
          const status = await client.getBindingWizardStatus({ containerId });
          intent = status?.bindingIntent || {};
        } catch (error) {
          if (!BrowserSessionBindingCancellation.isMissingContainerError(error)) throw error;
          if (!inputScope.sourceType || !inputScope.accountName ||
            (!inputScope.roomName && !inputScope.accountId)) throw error;
        }
      }
      return BrowserSessionBindingCancellation.cancelPendingBinding({
        containerId,
        scope: {
          sourceType: inputScope.sourceType || intent.sourceType,
          roomName: inputScope.roomName || intent.roomName,
          accountName: inputScope.accountName || intent.accountName,
          accountId: inputScope.accountId || Number(intent.accountId) || null,
          connectionId: inputScope.connectionId || Number(intent.connectionId) || null,
          reservationToken: inputScope.reservationToken || intent.reservationToken,
        },
        client,
        cancelReservation: cancelLiveDashboardConnectionReservation,
      });
    }

    async function updateCurrentBrowserSessionBindingIntent(patch = {}) {
      try {
        const context = await getBrowserSessionContext();
        const client = launcherClient();
        const status = await client.getBindingWizardStatus({ containerId: context.containerId });
        if (!status?.bindingIntent) return null;
        return client.updateBindingIntent({ containerId: context.containerId, ...patch });
      } catch (_error) {
        return null;
      }
    }

    return {
      beginBrowserSessionContainerPairing,
      beginBrowserSessionProfileBootstrap,
      browserSessionPairingPayloadFromUrl,
      cancelBrowserSessionBinding,
      clearBrowserSessionContainerCache,
      completeBrowserSessionPairing,
      createIsolatedBrowserSessionContainer,
      deleteBrowserSessionContainer,
      ensureBrowserSessionHeartbeatAlarm,
      getBrowserSessionBindingWizardStatus,
      getBrowserSessionContext,
      getBrowserSessionDeviceStatus,
      getBrowserSessionLauncherClient: launcherClient,
      getBrowserSessionLauncherStatus,
      openBrowserSessionBinding,
      openBrowserSessionContainer,
      pairBrowserSessionContainer,
      preferredBrowserSessionUrl,
      registerBrowserSessionInstallation,
      resolveBrowserSessionWorkstation,
      renameBrowserSessionContainer,
      retryBrowserSessionBinding,
      saveBrowserSessionContainerContext,
      saveBrowserSessionDeviceStatus,
      sendBrowserSessionHeartbeat,
      updateCurrentBrowserSessionBindingIntent,
      useBrowserSessionContainer,
    };
  }

  return { create };
});
