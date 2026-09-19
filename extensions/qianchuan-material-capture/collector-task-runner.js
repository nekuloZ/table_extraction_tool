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
    const logger = dependencies.logger || console;
    const waitForReceiptRetry = dependencies.wait || (ms => new Promise(resolve => setTimeout(resolve, ms)));
    // Codes emitted by Native Host and its localhost HTTP client for transient transport failures.
    const retryableReceiptErrors = new Set(['browser_session_agent_unavailable', 'collector_runtime_offline',
      'collector_runtime_invalid_response']);
    // Only controlled diagnostics cross the receipt/log boundary; page errors may contain login URLs.
    const identityErrors = new Map([
      ["IDENTITY_LOOKUP_FAILED", ["page", "账号定位失败"]],
      ["PROFILE_CONFIRMATION_UPGRADE_REQUIRED", ["initialization", "请更新主页确认执行器"]],
      ["CONTENT_SCRIPT_REFRESH_REQUIRED", ["initialization", "页面脚本需要重新加载"]],
      ["CONTENT_SCRIPT_INITIALIZATION_FAILED", ["initialization", "页面脚本初始化失败"]],
      ["CONTENT_SCRIPT_NOT_READY", ["initialization", "页面脚本尚未就绪"]],
      ["CONTENT_DOCUMENT_UNAVAILABLE", ["initialization", "无法确认当前页面文档"]],
      ["CONTENT_DOCUMENT_CHANGED", ["initialization", "初始化期间页面已跳转，请重新核验"]],
      ["PROFILE_PAGE_UNAVAILABLE", ["entry", "当前页面与目标类型不符"]],
      ["PROFILE_CONFIRMATION_SEARCH_FAILED", ["search", "账号搜索执行失败"]],
      ["PROFILE_CONFIRMATION_SEARCH_UNAVAILABLE", ["search", "账号搜索未返回可确认结果"]],
      ["PROFILE_CONFIRMATION_IDENTITY_MISMATCH", ["search_identity", "搜索结果未能确认目标账号"]],
      ["PROFILE_CONFIRMATION_PAGE_MISMATCH", ["entry", "主页地址或身份校验失败"]],
      ["PROFILE_METADATA_NOT_READY", ["metadata", "主页资料尚未就绪"]],
      ["compass_detail_redirect_unresolved", ["entry", "无法确认详情入口的最终主页"]],
      ["COMPASS_DETAIL_TARGET_PREPARE_TIMEOUT", ["entry", "详情入口准备超时"]],
      ["COMPASS_DETAIL_DEBUGGER_UNAVAILABLE", ["entry", "无法读取详情入口导航"]],
      ["COMPASS_DETAIL_CLICK_NOT_DELIVERED", ["entry", "详情入口点击未送达"]],
      ["COMPASS_DETAIL_NO_TRANSITION", ["entry", "详情入口未发生有效跳转"]],
    ]);

    function identityFailure(error) {
      const errorCode = identityErrors.has(error?.code) ? error.code : "IDENTITY_LOOKUP_FAILED";
      const [defaultStage, message] = identityErrors.get(errorCode);
      const stage = errorCode === "PROFILE_CONFIRMATION_PAGE_MISMATCH"
        && ["entry", "final_url", "final_identity", "metadata_identity"].includes(error?.stage)
        ? error.stage : defaultStage;
      return { errorCode, errorMessage: `${message} [stage=${stage}]`, stage };
    }

    async function deliverIdentityResult(client, lookup, tab, result, failure) {
      let delivery = "unknown";
      let attempts = 0;
      const resultStatus = failure ? "failed" : "succeeded";
      // Preserve one result for this execution; retries never reread or mutate the page result.
      const receipt = JSON.stringify(failure
        ? { lookupId: lookup.id, errorCode: failure.errorCode, errorMessage: failure.errorMessage }
        : { lookupId: lookup.id, ...result });
      while (attempts < 3) {
        attempts += 1;
        try {
          const response = failure
            ? await client.failIdentityLookupTask(JSON.parse(receipt))
            : await client.completeIdentityLookupTask(JSON.parse(receipt));
          if (Number(response?.id) === Number(lookup.id)) {
            if (response?.status === resultStatus) delivery = "delivered";
            else if (["report_pending", "report_persist_failed"].includes(response?.status)) delivery = response.status;
          }
          // Terminal owns both pending states, including its in-memory persist-failure recovery.
          // An invalid/contradictory ACK stays unknown; it does not authorize another write.
          break;
        } catch (error) {
          // A lost ACK is ambiguous: resend only this receipt, and stop on rejection (including 404).
          if (!retryableReceiptErrors.has(error?.code) || attempts === 3) break;
          await waitForReceiptRetry(500 * attempts);
        }
      }
      const version = String(chrome.runtime?.getManifest?.()?.version || "");
      const diagnostic = {
        lookupId: collectorRunId(lookup), tabId: collectorRunId(tab),
        pluginVersion: /^\d+(\.\d+){1,3}$/.test(version) ? version : "unknown",
        stage: "receipt", resultStatus, delivery, attempts,
        ...(failure ? { pageStage: failure.stage, errorCode: failure.errorCode } : {}),
      };
      logger[delivery === "delivered" ? "info" : "warn"]("[identity-lookup] receipt", diagnostic);
    }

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
          let result;
          let failure;
          try {
            if (identityLookup.purpose === "profile_confirmation") {
              if (typeof confirmProfileForLookup !== "function") {
                throw Object.assign(new Error("插件未加载最终主页确认执行器"),
                  { code: "PROFILE_CONFIRMATION_UPGRADE_REQUIRED" });
              }
              const confirmedProfile = await confirmProfileForLookup(tab, identityLookup, pageRoute);
              result = { confirmedProfile };
            } else {
              if (pageRoute !== "compass") throw new Error("企业号查询必须在电商罗盘达人榜单页执行");
              await ensureCollectorContentScript(tab);
              await ensureCompassIdentityMainBridge(tab);
              const response = await sendTabMessage(tab.id, {
                type: "IDENTITY_LOOKUP_SEARCH_COMPASS",
                payload: { accountName: identityLookup.accountName },
              });
              if (!response?.ok) throw new Error(response?.error || "罗盘企业号查询失败");
              const candidates = await resolveCompassIdentityCandidates(tab, response.data?.candidates || []);
              result = { candidates };
            }
          } catch (error) {
            failure = identityFailure(error);
          }
          await deliverIdentityResult(client, identityLookup, tab, result, failure);
          return identityLookup;
        }
        const currentPage = await chrome.tabs.get(tab.id);
        const profileContract = typeof module === "object" && module.exports
          ? require("./competitor-profile-url") : globalThis.CompetitorProfileUrl;
        const diagnostics = typeof module === 'object' && module.exports
          ? require('./collection-request-diagnostics') : globalThis.CollectionRequestDiagnostics;
        const task = await client.takeNextCollectionTask(diagnostics.withObservation({
          pageProfileUrl: profileContract?.parseNavigationProfileUrl(currentPage?.url)?.profileUrl || "",
          pageReady: currentPage?.status === "complete",
          pluginCapabilities: await probeProfileConfirmationCapabilities(tab),
          containerId: context.containerId,
          pageRoute,
          protocolVersion: collectorProtocolVersion,
          pluginVersion: String(chrome.runtime?.getManifest?.()?.version || ""),
        }, 'runner'));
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
