(function initBrowserSessionLauncherClient(root, factory) {
  if (!root.CollectionRequestDiagnostics && typeof importScripts === 'function') importScripts('collection-request-diagnostics.js');
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.BrowserSessionLauncherClient = api;
})(typeof globalThis === "object" ? globalThis : self, function createBrowserSessionLauncherClientApi() {
  const DEFAULT_BROWSER_SESSION_LAUNCHER_URL = "http://127.0.0.1:17891";
  const BROWSER_SESSION_NATIVE_HOST_NAME = "com.jarvis.browser_session_agent";

  function normalizeBaseUrl(value) {
    return String(value || DEFAULT_BROWSER_SESSION_LAUNCHER_URL).replace(/\/+$/, "");
  }

  function launcherClientError(message, code = "browser_session_agent_request_failed") {
    const error = new Error(message);
    error.code = code;
    return error;
  }

  function serializeContainer(input = {}) {
    return {
      id: String(input.id || "").trim(),
      label: String(input.label || "").trim(),
      mode: String(input.mode || "").trim(),
    };
  }

  function createBrowserSessionLauncherClient({
    baseUrl = DEFAULT_BROWSER_SESSION_LAUNCHER_URL,
    fetchImpl = globalThis.fetch,
  } = {}) {
    if (typeof fetchImpl !== "function") {
      throw launcherClientError("当前浏览器不支持本机启动器连接");
    }
    const endpoint = normalizeBaseUrl(baseUrl);

    async function request(path, { method = "GET", body } = {}) {
      let response;
      try {
        response = await fetchImpl(endpoint + path, {
          method,
          headers: body ? { "content-type": "application/json" } : undefined,
          body: body ? JSON.stringify(body) : undefined,
        });
      } catch (_error) {
        throw launcherClientError("浏览器会话代理未启动，请安装或启动浏览器会话代理。", "browser_session_agent_offline");
      }
      let payload = {};
      try {
        payload = await response.json();
      } catch (_error) {
        throw launcherClientError("本机启动器返回内容无效");
      }
      if (!response.ok) {
        if (response.status === 404) {
          throw launcherClientError("浏览器会话代理版本过旧，请重新安装当前版本。", "browser_session_agent_outdated");
        }
        throw launcherClientError(payload.error || "浏览器会话代理请求失败");
      }
      return payload.data;
    }

    return {
      health() {
        return request("/health");
      },
      async listContainers() {
        const containers = await request("/v1/containers");
        return Array.isArray(containers) ? containers.map(serializeContainer) : [];
      },
      async createContainer(input = {}) {
        return serializeContainer(
          await request("/v1/containers", {
            method: "POST",
            body: {
              id: String(input.id || "").trim(),
              label: String(input.label || "").trim(),
            },
          })
        );
      },
      async registerSharedContainer(input = {}) {
        return serializeContainer(
          await request("/v1/containers/register-shared", {
            method: "POST",
            body: {
              id: String(input.id || "").trim(),
              label: String(input.label || "").trim(),
            },
          })
        );
      },
      async deleteContainer(input = {}) {
        return serializeContainer(
          await request(`/v1/containers/${encodeURIComponent(String(input.containerId || "").trim())}`, {
            method: "DELETE",
          })
        );
      },
      clearContainerCache(input = {}) {
        return request(`/v1/containers/${encodeURIComponent(String(input.containerId || "").trim())}/cache`, {
          method: "DELETE",
        });
      },
      beginPairing(containerId) {
        return request(`/v1/containers/${encodeURIComponent(String(containerId || "").trim())}/pair`, {
          method: "POST",
        });
      },
      async verifyPairing(input = {}) {
        return serializeContainer(
          await request("/v1/pairings/verify", {
            method: "POST",
            body: {
              containerId: String(input.containerId || "").trim(),
              code: String(input.code || "").trim(),
              purpose: String(input.purpose || "").trim(),
            },
          })
        );
      },
      openContainer(input = {}) {
        return request(`/v1/containers/${encodeURIComponent(String(input.containerId || "").trim())}/open`, {
          method: "POST",
          body: { url: String(input.url || "").trim() },
        });
      },
    };
  }

  function createBrowserSessionAgentClient({ chromeApi = globalThis.chrome } = {}) {
    const runtime = chromeApi?.runtime;
    let nextRequestId = 0;

    function nativeRequestError(message, code = "browser_session_agent_unavailable") {
      return launcherClientError(message, code);
    }

    function request(action, payload = {}) {
      if (typeof runtime?.sendNativeMessage !== "function") {
        return Promise.reject(
          nativeRequestError("浏览器会话代理未安装，请先安装浏览器会话代理。", "browser_session_agent_not_installed")
        );
      }
      const id = `browser-session-${Date.now().toString(36)}-${++nextRequestId}`;
      return new Promise((resolve, reject) => {
        runtime.sendNativeMessage(
          BROWSER_SESSION_NATIVE_HOST_NAME,
          { id, action, payload },
          (response) => {
            const runtimeError = runtime.lastError;
            if (runtimeError) {
              const message = String(runtimeError.message || "");
              const missingHost = /native messaging host.*not found|host.*not found|not registered/i.test(message);
              reject(
                nativeRequestError(
                  missingHost
                    ? "浏览器会话代理未安装，请先安装浏览器会话代理。"
                    : "浏览器会话代理不可用，请重新安装后重试。",
                  missingHost ? "browser_session_agent_not_installed" : "browser_session_agent_unavailable"
                )
              );
              return;
            }
            if (!response || response.id !== id) {
              reject(nativeRequestError("浏览器会话代理返回内容无效"));
              return;
            }
            if (!response.ok) {
              const unsupportedAction = /不支持的浏览器会话代理动作|unsupported.*action/i.test(
                String(response.error || "")
              );
              reject(
                nativeRequestError(
                  unsupportedAction
                    ? "浏览器会话代理版本过旧，请运行最新安装包中的 install-browser-session-agent.cmd 更新后重试。"
                    : response.error || "浏览器会话代理请求失败",
                  unsupportedAction
                    ? "browser_session_agent_outdated"
                    : response.errorCode || "browser_session_agent_request_failed"
                )
              );
              return;
            }
            resolve(response.data);
          }
        );
      });
    }

    return {
      transport: "native_messaging",
      health() {
        return request("health");
      },
      getWorkstationIdentity() {
        return request("getWorkstationIdentity");
      },
      async listContainers() {
        const containers = await request("listContainers");
        return Array.isArray(containers) ? containers.map(serializeContainer) : [];
      },
      async createContainer(input = {}) {
        return serializeContainer(
          await request("createContainer", {
            id: String(input.id || "").trim(),
            label: String(input.label || "").trim(),
          })
        );
      },
      async registerSharedContainer(input = {}) {
        return serializeContainer(
          await request("registerSharedContainer", {
            id: String(input.id || "").trim(),
            label: String(input.label || "").trim(),
          })
        );
      },
      openContainer(input = {}) {
        return request("openContainer", {
          containerId: String(input.containerId || "").trim(),
          url: String(input.url || "").trim(),
        });
      },
      async deleteContainer(input = {}) {
        const payload = {
          containerId: String(input.containerId || "").trim(),
        };
        if (input.retirement && typeof input.retirement === "object") payload.retirement = input.retirement;
        return serializeContainer(
          await request("deleteContainer", payload)
        );
      },
      clearContainerCache(input = {}) {
        return request("clearContainerCache", {
          containerId: String(input.containerId || "").trim(),
        });
      },
      flushPendingCollectionRetires() {
        return request("flushPendingCollectionRetires");
      },
      beginPairing(input = {}) {
        return request("beginPairing", {
          containerId: String(input.containerId || "").trim(),
          pairingBaseUrl: String(input.pairingBaseUrl || "").trim(),
          targetUrl: String(input.targetUrl || "").trim(),
          site: String(input.site || "").trim(),
          bindingIntent:
            input.bindingIntent && typeof input.bindingIntent === "object"
              ? input.bindingIntent
              : undefined,
          retryPairing: input.retryPairing === true,
        });
      },
      async verifyPairing(input = {}) {
        return serializeContainer(
          await request("verifyPairing", {
            containerId: String(input.containerId || "").trim(),
            code: String(input.code || "").trim(),
            purpose: String(input.purpose || "").trim(),
          })
        );
      },
      getBindingWizardStatus(input = {}) {
        return request("getBindingWizardStatus", {
          containerId: String(input.containerId || "").trim(),
        });
      },
      updateBindingIntent(input = {}) {
        return request("updateBindingIntent", { ...input });
      },
      cancelBindingIntent(input = {}) {
        return request("cancelBindingIntent", {
          containerId: String(input.containerId || "").trim(),
        });
      },
      getCollectorRuntimeStatus() {
        return request("getCollectorRuntimeStatus");
      },
      registerCollectorSource(input = {}) {
        return request("registerCollectorSource", {
          captureContext: input.captureContext && typeof input.captureContext === "object"
            ? input.captureContext
            : input,
        });
      },
      takeCollectorTask(input = {}) {
        return request("takeCollectorTask", {
          connection: input.connection && typeof input.connection === "object"
            ? input.connection
            : input,
        });
      },
      completeCollectorTask(input = {}) {
        return request("completeCollectorTask", {
          runId: Number(input.runId),
          resultSnapshot: input.resultSnapshot && typeof input.resultSnapshot === "object"
            ? input.resultSnapshot
            : {},
          capturedAt: String(input.capturedAt || "").trim() || undefined,
        });
      },
      failCollectorTask(input = {}) {
        return request("failCollectorTask", {
          runId: Number(input.runId),
          status: String(input.status || "failed").trim(),
          errorCode: String(input.errorCode || "").trim(),
          errorMessage: String(input.errorMessage || "").trim(),
        });
      },
      reportTerminalSessionVerification(input = {}) {
        return request("reportTerminalSessionVerification", {
          containerId: String(input.containerId || "").trim(),
          verification: input.verification && typeof input.verification === "object"
            ? input.verification
            : {
              state: String(input.state || "").trim(),
              observedAt: String(input.observedAt || "").trim() || undefined,
            },
        });
      },
      takeNextCollectionTask(input = {}) {
        const diagnostics = typeof module === 'object' && module.exports
          ? require('./collection-request-diagnostics') : globalThis.CollectionRequestDiagnostics;
        return request("takeNextCollectionTask", {
          session: diagnostics.withObservation(input.session && typeof input.session === "object" ? input.session : input, 'plugin_client'),
        });
      },
      takeNextIdentityLookupTask(input = {}) {
        return request("takeNextIdentityLookupTask", {
          session: input.session && typeof input.session === "object" ? input.session : input,
        });
      },
      takeNextCollectionSessionValidation(input = {}) {
        return request("takeNextCollectionSessionValidation", {
          session: input.session && typeof input.session === "object" ? input.session : input,
        });
      },
      completeCollectionSessionValidation(input = {}) {
        return request("completeCollectionSessionValidation", {
          validation: input.validation && typeof input.validation === "object" ? input.validation : input,
        });
      },
      completeCollectionTask(input = {}) {
        return request("completeCollectionTask", {
          runId: Number(input.runId),
          resultSnapshot: input.resultSnapshot && typeof input.resultSnapshot === "object" ? input.resultSnapshot : {},
          evidenceSnapshot: input.evidenceSnapshot && typeof input.evidenceSnapshot === "object" ? input.evidenceSnapshot : {},
          capturedAt: String(input.capturedAt || "").trim() || undefined,
        });
      },
      failCollectionTask(input = {}) {
        return request("failCollectionTask", {
          runId: Number(input.runId),
          status: String(input.status || "failed").trim(),
          errorCode: String(input.errorCode || "").trim(),
          errorMessage: String(input.errorMessage || "").trim(),
          evidenceSnapshot: input.evidenceSnapshot && typeof input.evidenceSnapshot === "object"
            ? input.evidenceSnapshot
            : {},
        });
      },
      completeIdentityLookupTask(input = {}) {
        return request("completeIdentityLookupTask", {
          lookupId: Number(input.lookupId),
          candidates: Array.isArray(input.candidates) ? input.candidates : [],
          ...(input.confirmedProfile != null ? { confirmedProfile: input.confirmedProfile } : {}),
        });
      },
      failIdentityLookupTask(input = {}) {
        return request("failIdentityLookupTask", {
          lookupId: Number(input.lookupId),
          errorCode: String(input.errorCode || "").trim(),
          errorMessage: String(input.errorMessage || "").trim(),
        });
      },
    };
  }

  return {
    BROWSER_SESSION_NATIVE_HOST_NAME,
    DEFAULT_BROWSER_SESSION_LAUNCHER_URL,
    createBrowserSessionAgentClient,
    createBrowserSessionLauncherClient,
    launcherClientError,
    normalizeBaseUrl,
  };
});
