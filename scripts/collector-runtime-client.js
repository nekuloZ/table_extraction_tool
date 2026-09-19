const http = require("node:http");
const requestDiagnostics = require(require('node:fs').existsSync(require('node:path').join(__dirname, 'extension/collection-request-diagnostics.js'))
  ? './extension/collection-request-diagnostics' : '../extensions/qianchuan-material-capture/collection-request-diagnostics');

const DEFAULT_COLLECTOR_RUNTIME_ENDPOINT = "http://127.0.0.1:17892";

function collectorRuntimeClientError(message, code = "collector_runtime_unavailable") {
  const error = new Error(message);
  error.code = code;
  error.expose = true;
  return error;
}

function normalizeEndpoint(value = DEFAULT_COLLECTOR_RUNTIME_ENDPOINT) {
  let endpoint;
  try {
    endpoint = new URL(String(value || DEFAULT_COLLECTOR_RUNTIME_ENDPOINT));
  } catch (_error) {
    throw collectorRuntimeClientError("本机采集终端地址不正确", "collector_runtime_invalid_endpoint");
  }
  if (endpoint.protocol !== "http:" || endpoint.hostname !== "127.0.0.1") {
    throw collectorRuntimeClientError("本机采集终端只能连接 127.0.0.1", "collector_runtime_invalid_endpoint");
  }
  return endpoint;
}

function requestJson({ endpoint, method, pathname, body, requestImpl = http.request }) {
  const payload = body === undefined ? "" : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const request = requestImpl(
      {
        protocol: endpoint.protocol,
        hostname: endpoint.hostname,
        port: endpoint.port || 80,
        method,
        path: pathname,
        headers: payload
          ? {
              "content-type": "application/json",
              "content-length": Buffer.byteLength(payload),
            }
          : undefined,
      },
      (response) => {
        const chunks = [];
        let size = 0;
        response.on("data", (chunk) => {
          size += chunk.length;
          if (size <= 1024 * 1024) chunks.push(chunk);
        });
        response.once("error", reject);
        response.once("end", () => {
          if (size > 1024 * 1024) {
            reject(collectorRuntimeClientError("本机采集终端返回内容过大", "collector_runtime_response_too_large"));
            return;
          }
          let parsed = {};
          try {
            parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          } catch (_error) {
            reject(collectorRuntimeClientError("本机采集终端返回内容无效", "collector_runtime_invalid_response"));
            return;
          }
          if (response.statusCode < 200 || response.statusCode >= 300) {
            reject(
              collectorRuntimeClientError(
                String(parsed.error || "本机采集终端拒绝请求"),
                String(parsed.errorCode || "collector_runtime_rejected")
              )
            );
            return;
          }
          resolve(parsed.data);
        });
      }
    );
    request.once("error", () => {
      reject(
        collectorRuntimeClientError(
          "采集终端未运行，请打开同行采集终端后重试。",
          "collector_runtime_offline"
        )
      );
    });
    if (payload) request.write(payload);
    request.end();
  });
}

function createCollectorRuntimeClient({
  endpoint = DEFAULT_COLLECTOR_RUNTIME_ENDPOINT,
  requestImpl = http.request,
} = {}) {
  const normalizedEndpoint = normalizeEndpoint(endpoint);

  function request(pathname, options = {}) {
    return requestJson({
      endpoint: normalizedEndpoint,
      pathname,
      requestImpl,
      method: options.method || "GET",
      body: options.body,
    });
  }

  return {
    getStatus() {
      return request("/v1/status");
    },
    registerSource(captureContext = {}) {
      return request("/v1/sources", { method: "POST", body: captureContext });
    },
    takeNextTask(connection = {}) {
      return request("/v1/tasks/next", { method: "POST", body: connection });
    },
    completeTask(runId, input = {}) {
      return request(`/v1/tasks/${Number(runId)}/complete`, { method: "POST", body: input });
    },
    failTask(runId, input = {}) {
      return request(`/v1/tasks/${Number(runId)}/fail`, { method: "POST", body: input });
    },
    registerCollectionSession(input = {}) {
      return request("/v2/collection-sessions", { method: "POST", body: input });
    },
    retireCollectionSession(collectionSessionId, input = {}) {
      return request(`/v2/collection-sessions/${Number(collectionSessionId)}/retire`, { method: "POST", body: input });
    },
    reconcileCollectionSessions(input = {}) {
      return request("/v2/collection-sessions/reconcile", { method: "POST", body: input });
    },
    flushTerminalSessionOutbox() {
      return request("/v2/terminal-session-outbox/flush", { method: "POST", body: {} });
    },
    reportTerminalSessionVerification(containerId, input = {}) {
      return request(`/v2/terminal-sessions/${encodeURIComponent(String(containerId || ""))}?action=verification`, {
        method: "POST",
        body: input,
      });
    },
    deleteTerminalSession(containerId) {
      return request(`/v2/terminal-sessions/${encodeURIComponent(String(containerId || ""))}`, { method: "DELETE" });
    },
    takeNextCollectionTask(input = {}) {
      return request("/v2/collection-tasks/next", { method: "POST", body: requestDiagnostics.withObservation(input, 'http_client') });
    },
    takeNextIdentityLookupTask(input = {}) {
      return request("/v2/identity-lookups/next", { method: "POST", body: input });
    },
    takeNextCollectionSessionValidation(input = {}) {
      return request("/v2/collection-sessions/validation/next", { method: "POST", body: input });
    },
    completeCollectionSessionValidation(input = {}) {
      return request("/v2/collection-sessions/validation/complete", { method: "POST", body: input });
    },
    completeCollectionTask(runId, input = {}) {
      return request(`/v2/collection-tasks/${Number(runId)}/complete`, { method: "POST", body: input });
    },
    failCollectionTask(runId, input = {}) {
      return request(`/v2/collection-tasks/${Number(runId)}/fail`, { method: "POST", body: input });
    },
    completeIdentityLookupTask(lookupId, input = {}) {
      return request(`/v2/identity-lookups/${Number(lookupId)}/complete`, { method: "POST", body: input });
    },
    failIdentityLookupTask(lookupId, input = {}) {
      return request(`/v2/identity-lookups/${Number(lookupId)}/fail`, { method: "POST", body: input });
    },
  };
}

module.exports = {
  DEFAULT_COLLECTOR_RUNTIME_ENDPOINT,
  collectorRuntimeClientError,
  createCollectorRuntimeClient,
  normalizeEndpoint,
  requestJson,
};
