// 同行采集任务 runner：负责终端来源登记、任务领取、会话 bootstrap 与轮询。
// 页面 DOM/CDP 采集仍由注入的页面执行器完成，避免此模块跨越页面适配边界。
(function initCollectorTaskRunner(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.CollectorTaskRunner = api;
})(typeof globalThis === "object" ? globalThis : self, function createCollectorTaskRunnerApi() {
  function create(dependencies = {}) {
    const {
      BrowserSessionContext,
      TerminalSessionPageEvidence,
      captureBuyinCollectorTask,
      captureCollectorTaskForTab,
      confirmProfileForLookup,
      supportsDirectProfile,
      chrome,
      collectorProtocolVersion,
      collectorSourceTypes,
      collectorTaskFailure,
      contentScriptCaptureMessage,
      dispatchAlarmName,
      ensureCollectorContentScript,
      ensureCompassIdentityMainBridge,
      getBrowserSessionContext,
      getBrowserSessionLauncherClient,
      registerBrowserSessionInstallation,
      requestBrowserSessionJson,
      saveBrowserSessionContainerContext,
      sendTabMessage,
      sessionCategoryEvidenceMessage,
    } = dependencies;

    const sourceTypes = collectorSourceTypes || new Set(["buyin", "compass"]);
    const taskTabs = new Map();

    async function probeProfileConfirmationCapabilities(tab) {
      if (typeof confirmProfileForLookup !== "function") return [];
      try {
        await ensureCollectorContentScript(tab);
        const response = await sendTabMessage(tab.id, { type: "PROFILE_CONFIRMATION_CAPABILITIES" });
        const capabilities = response?.ok === true && Array.isArray(response.capabilities)
          && response.capabilities.includes("competitor-profile-confirmation-v1")
          ? ["competitor-profile-confirmation-v1"] : [];
        if (capabilities.length && typeof captureCollectorTaskForTab === "function"
          && supportsDirectProfile?.() === true) capabilities.push("competitor-profile-direct-v1");
        return capabilities;
      } catch (_) {
        // A missing/stale page module must not be inferred from the installed version.
        return [];
      }
    }

    function collectorSourceTypeForUrl(value) {
      try {
        const url = new URL(String(value || ""));
        if (url.hostname === "buyin.jinritemai.com") return "buyin";
        if (url.hostname === "compass.jinritemai.com") return "compass";
      } catch (_error) {
        // 由调用方在页面加载完成后再次尝试。
      }
      return "";
    }

    function collectorConnectionFromRow(connection = {}, context = {}) {
      const connectionId = BrowserSessionContext.normalizeOptionalConnectionId(connection.connectionId);
      const sourceType = String(connection.sourceType || "").trim().toLowerCase();
      const roomName = String(connection.roomName || "").trim();
      const accountName = String(connection.accountName || "").trim();
      const containerId = String(connection.containerId || "").trim();
      if (!sourceTypes.has(sourceType) || !roomName || !accountName || !containerId) return null;
      if (containerId !== String(context.containerId || "").trim()) return null;
      return {
        ...(connectionId ? { connectionId } : {}),
        sourceType,
        roomName,
        accountName,
        containerId,
      };
    }

    async function getCollectorConnectionSources() {
      const context = await registerBrowserSessionInstallation();
      const connections = await requestBrowserSessionJson("/api/browser-sessions/connections/owned", {
        method: "POST",
        body: {
          installationId: context.installationId,
          deviceCredential: context.deviceCredential,
        },
      });
      return {
        context,
        connections: (Array.isArray(connections) ? connections : [])
          .map((connection) => collectorConnectionFromRow(connection, context))
          .filter(Boolean),
      };
    }

    async function registerCollectorSourcesForCurrentContext() {
      const { context, connections } = await getCollectorConnectionSources();
      const client = getBrowserSessionLauncherClient();
      const sources = [];
      for (const connection of connections) {
        sources.push(
          await client.registerCollectorSource({
            installationId: context.installationId,
            deviceCredential: context.deviceCredential,
            connection,
          })
        );
      }
      return sources;
    }

    function collectorRunId(task = {}) {
      const id = Number(task?.id);
      return Number.isInteger(id) && id > 0 ? id : null;
    }

    async function resolveCompassIdentityCandidates(_tab, candidates = []) {
      // 身份确认只需要罗盘榜单公开的 author_id、名称和粉丝数；详情页只属于实际采集阶段。
      return candidates
        .slice(0, 20)
        .map((candidate) => ({
          canonicalPlatformUid: String(candidate.canonicalPlatformUid || "").trim(),
          name: String(candidate.name || candidate.accountName || "").trim(),
          followerCount: String(candidate.followerCount || "").trim(),
          shortId: String(candidate.shortId || "").trim(),
          brand: String(candidate.brand || "").trim(),
          organization: String(candidate.organization || "").trim(),
        }))
        .filter((candidate) => candidate.canonicalPlatformUid && candidate.name);
    }

    function terminalSessionStateFromPageState(pageState) {
      return TerminalSessionPageEvidence.classify(pageState);
    }

    function terminalSessionBootstrapPayloadFromUrl(value) {
      try {
        const url = new URL(String(value || ""));
        if (!sourceTypes.has(collectorSourceTypeForUrl(url.toString()))) return null;
        if (url.searchParams.get("__jarvis_terminal_session") !== "1") return null;
        const containerId = String(url.searchParams.get("__jarvis_container_id") || "").trim();
        return containerId ? { containerId } : null;
      } catch (_error) {
        return null;
      }
    }

    async function bootstrapTerminalSessionContext(value) {
      const payload = terminalSessionBootstrapPayloadFromUrl(value);
      if (!payload) return null;
      const client = getBrowserSessionLauncherClient();
      const containers = await client.listContainers();
      const container = (Array.isArray(containers) ? containers : []).find(
        (item) => item?.id === payload.containerId && item?.mode === "isolated"
      );
      if (!container) throw new Error("终端会话容器不存在或不是独立会话");
      return saveBrowserSessionContainerContext(container);
    }

    async function runCollectionSessionTaskForTab(tab) {
      if (!tab?.id || taskTabs.has(tab.id)) return null;
      const pageRoute = collectorSourceTypeForUrl(tab.url);
      if (!pageRoute) return null;
      const context = await getBrowserSessionContext();
      if (context?.mode !== "isolated" || !String(context?.containerId || "")) return null;
      const execution = (async () => {
        const client = getBrowserSessionLauncherClient();
        let validation = null;
        try {
          validation = await client.takeNextCollectionSessionValidation({
            containerId: context.containerId,
            pageRoute,
            protocolVersion: collectorProtocolVersion,
          });
        } catch (error) {
          if (error?.code !== "browser_session_agent_outdated") throw error;
        }
        if (validation) {
          try {
            const pageState = await ensureCollectorContentScript(tab);
            const evidence = terminalSessionStateFromPageState(pageState);
            let categoryEvidence = null;
            if (
              evidence.evidence === "ready_page" &&
              validation.kind === "collection_session_category_validation"
            ) {
              const categoryResponse = await sendTabMessage(tab.id, {
                type: sessionCategoryEvidenceMessage,
              });
              if (!categoryResponse?.ok) {
                const error = new Error(categoryResponse?.error || "无法读取抖店类目确认信息");
                error.code =
                  pageRoute === "buyin"
                    ? "CATEGORY_CATALOG_UNAVAILABLE"
                    : "CATEGORY_CAPABILITY_UNAVAILABLE";
                throw error;
              }
              categoryEvidence = categoryResponse.data || null;
            }
            await client.completeCollectionSessionValidation({
              evidence: evidence.evidence,
              attemptId: validation.attemptId,
              revision: validation.revision,
              ...(categoryEvidence ? { categoryEvidence } : {}),
            });
            if (
              evidence.evidence === "ready_page" &&
              validation.closeAfterSuccess === true &&
              chrome.tabs?.remove
            ) {
              await chrome.tabs.remove(tab.id).catch(() => {});
            }
          } catch (error) {
            await client
              .completeCollectionSessionValidation({
                state: "failed",
                evidence: "unknown",
                attemptId: validation.attemptId,
                revision: validation.revision,
                errorCode: error?.code || "VALIDATION_PAGE_UNAVAILABLE",
                errorMessage: error.message || "无法确认抖店登录态",
              })
              .catch(() => {});
          }
          return validation;
        }
        const identityLookup = await client.takeNextIdentityLookupTask({
          pluginCapabilities: await probeProfileConfirmationCapabilities(tab),
          containerId: context.containerId,
          pageRoute,
          protocolVersion: collectorProtocolVersion,
          pluginVersion: String(chrome.runtime?.getManifest?.()?.version || ""),
        });
        if (identityLookup) {
          try {
            if (identityLookup.purpose === "profile_confirmation") {
              if (typeof confirmProfileForLookup !== "function") {
                throw Object.assign(new Error("插件未加载最终主页确认执行器"),
                  { code: "PROFILE_CONFIRMATION_UPGRADE_REQUIRED" });
              }
              const confirmedProfile = await confirmProfileForLookup(tab, identityLookup, pageRoute);
              await client.completeIdentityLookupTask({ lookupId: identityLookup.id, confirmedProfile });
              return identityLookup;
            }
            if (pageRoute !== "compass") throw new Error("企业号查询必须在电商罗盘达人榜单页执行");
            await ensureCollectorContentScript(tab);
            await ensureCompassIdentityMainBridge(tab);
            console.info("[identity-lookup] dispatch", {
              lookupId: identityLookup.id,
              tabId: tab.id,
              queryLength: String(identityLookup.accountName || "").trim().length,
            });
            const response = await sendTabMessage(tab.id, {
              type: "IDENTITY_LOOKUP_SEARCH_COMPASS",
              payload: { accountName: identityLookup.accountName },
            });
            if (!response?.ok) throw new Error(response?.error || "罗盘企业号查询失败");
            const candidates = await resolveCompassIdentityCandidates(tab, response.data?.candidates || []);
            await client.completeIdentityLookupTask({ lookupId: identityLookup.id, candidates });
            console.info("[identity-lookup] completed", {
              lookupId: identityLookup.id,
              candidateCount: candidates.length,
            });
          } catch (error) {
            console.error("[identity-lookup] failed", {
              lookupId: identityLookup.id,
              message: error?.message || "罗盘企业号查询失败",
            });
            await client
              .failIdentityLookupTask({
                lookupId: identityLookup.id,
                errorCode: error?.code || "IDENTITY_LOOKUP_FAILED",
                errorMessage: error.message || "罗盘企业号查询失败",
              })
              .catch(() => {});
          }
          return identityLookup;
        }
        const task = await client.takeNextCollectionTask({
          pluginCapabilities: await probeProfileConfirmationCapabilities(tab),
          containerId: context.containerId,
          pageRoute,
          protocolVersion: collectorProtocolVersion,
          pluginVersion: String(chrome.runtime?.getManifest?.()?.version || ""),
        });
        const runId = collectorRunId(task);
        if (!runId) return null;
        try {
          const outcome = await captureCollectorTaskForTab(tab, task, pageRoute);
          if (outcome.failure) {
            const evidenceSnapshot = {
              ...(outcome.evidenceSnapshot || {}),
              ...(outcome.failure.evidenceSnapshot || {}),
            };
            await client.failCollectionTask({
              runId,
              ...outcome.failure,
              ...(Object.keys(evidenceSnapshot).length ? { evidenceSnapshot } : {}),
            });
          } else {
            await client.completeCollectionTask({
              runId,
              resultSnapshot: outcome.noDataSnapshot || outcome.resultSnapshot,
              evidenceSnapshot: outcome.evidenceSnapshot,
            });
          }
        } catch (error) {
          await client
            .failCollectionTask({
              runId,
              status: "failed",
              errorCode: "PARSE_FAILED",
              errorMessage: error.message || "同行页面采集失败",
            })
            .catch(() => {});
        }
        return task;
      })();
      taskTabs.set(tab.id, execution);
      try {
        return await execution;
      } finally {
        taskTabs.delete(tab.id);
      }
    }

    async function ensureCollectionSessionDispatchAlarm() {
      if (!chrome.alarms?.create) return;
      chrome.alarms.create(dispatchAlarmName, { periodInMinutes: 0.5 });
    }

    async function pollCollectionSessionTaskOnce() {
      const context = await getBrowserSessionContext();
      if (context?.mode !== "isolated" || !String(context?.containerId || "")) return;
      const tabs = await chrome.tabs.query({
        url: ["*://buyin.jinritemai.com/*", "*://compass.jinritemai.com/*"],
      });
      for (const tab of tabs || []) {
        await runCollectionSessionTaskForTab({
          id: tab.id,
          url: tab.url || "",
          title: tab.title || "",
        }).catch(() => {});
      }
    }

    async function runCollectorTaskForTab(tab) {
      if (!tab?.id || taskTabs.has(tab.id)) return null;
      const pageSourceType = collectorSourceTypeForUrl(tab.url);
      if (!pageSourceType) return null;
      const execution = (async () => {
        const { connections } = await getCollectorConnectionSources();
        const client = getBrowserSessionLauncherClient();
        for (const connection of connections.filter((item) => item.sourceType === pageSourceType)) {
          const task = await client.takeCollectorTask({ connection });
          const runId = collectorRunId(task);
          if (!runId) continue;
          try {
            await ensureCollectorContentScript(tab);
            if (pageSourceType === "buyin") {
              const outcome = await captureBuyinCollectorTask(tab, task);
              if (outcome.failure) {
                await client.failCollectorTask({ runId, ...outcome.failure });
              } else if (outcome.noDataSnapshot) {
                await client.completeCollectorTask({ runId, resultSnapshot: outcome.noDataSnapshot });
              } else {
                await client.completeCollectorTask({ runId, resultSnapshot: outcome.resultSnapshot });
              }
            } else {
              const response = await sendTabMessage(tab.id, {
                type: contentScriptCaptureMessage,
                payload: { task },
              });
              if (!response?.ok) throw new Error(response?.error || "罗盘同行页面采集失败");
              const capture = response.data || {};
              if (capture.loginRequired || capture.errorCode) {
                await client.failCollectorTask({ runId, ...collectorTaskFailure(capture) });
              } else {
                await client.completeCollectorTask({
                  runId,
                  resultSnapshot: capture.resultSnapshot || capture,
                });
              }
            }
          } catch (error) {
            await client
              .failCollectorTask({
                runId,
                status: "failed",
                errorCode: "dom_capture_failed",
                errorMessage: error.message || "同行页面采集失败",
              })
              .catch(() => {});
          }
          return task;
        }
        return null;
      })();
      taskTabs.set(tab.id, execution);
      try {
        return await execution;
      } finally {
        taskTabs.delete(tab.id);
      }
    }

    return {
      probeProfileConfirmationCapabilities,
      bootstrapTerminalSessionContext,
      collectorConnectionFromRow,
      collectorSourceTypeForUrl,
      ensureCollectionSessionDispatchAlarm,
      getCollectorConnectionSources,
      pollCollectionSessionTaskOnce,
      registerCollectorSourcesForCurrentContext,
      runCollectionSessionTaskForTab,
      runCollectorTaskForTab,
      terminalSessionBootstrapPayloadFromUrl,
    };
  }

  return { create };
});
