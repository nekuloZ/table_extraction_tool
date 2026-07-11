(function initBrowserSessionLauncherClient(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.BrowserSessionLauncherClient = api;
})(typeof globalThis === "object" ? globalThis : self, function createBrowserSessionLauncherClientApi() {
  const DEFAULT_BROWSER_SESSION_LAUNCHER_URL = "http://127.0.0.1:17891";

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

  return {
    DEFAULT_BROWSER_SESSION_LAUNCHER_URL,
    createBrowserSessionLauncherClient,
    launcherClientError,
    normalizeBaseUrl,
  };
});