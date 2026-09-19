const http = require("node:http");
const requestDiagnostics = require(require('node:fs').existsSync(require('node:path').join(__dirname, '../../scripts/extension/collection-request-diagnostics.js'))
  ? '../../scripts/extension/collection-request-diagnostics' : '../../extensions/qianchuan-material-capture/collection-request-diagnostics');

const DEFAULT_COLLECTOR_BRIDGE_PORT = 17892;

function normalizeText(value) {
  return String(value || "").trim();
}

function bridgeError(message, code, status = 400) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  error.expose = true;
  return error;
}

async function readJsonBody(request, maxBytes = 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) throw bridgeError("本机采集桥接请求过大", "collector_runtime_request_too_large", 413);
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch (_error) {
    throw bridgeError("本机采集桥接请求不是有效 JSON", "collector_runtime_invalid_json");
  }
}

function sendJson(response, status, body) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  response.end(JSON.stringify(body));
}

// bridge 只处理本机 HTTP 合同；业务状态、轮询与文件持久化全部通过 runtime 的
// 公开入口完成，避免 HTTP 路由对内部 Map 或本机凭据形成第二个写入路径。
function createCollectorRuntimeBridge({ runtime, httpServer = http } = {}) {
  if (!runtime) throw new Error("collector runtime bridge requires runtime");
  let server = null;

  async function handle(request, response) {
    try {
      const url = new URL(request.url || "/", "http://127.0.0.1");
      if (request.method === "GET" && url.pathname === "/health") {
        sendJson(response, 200, { data: { status: "ok", runtime: runtime.getStatus() } });
        return;
      }
      if (request.method === "GET" && url.pathname === "/v1/status") {
        sendJson(response, 200, { data: runtime.getStatus() });
        return;
      }
      if (request.method === "POST" && url.pathname === "/v1/sources") {
        sendJson(response, 201, { data: await runtime.registerSource(await readJsonBody(request)) });
        return;
      }
      const collectionRetireMatch = url.pathname.match(/^\/v2\/collection-sessions\/(\d+)\/retire$/);
      if (request.method === "POST" && collectionRetireMatch) {
        sendJson(response, 200, {
          data: await runtime.retireCollectionSession(Number(collectionRetireMatch[1]), await readJsonBody(request)),
        });
        return;
      }
      if (request.method === "POST" && url.pathname === "/v2/terminal-sessions") {
        sendJson(response, 201, { data: await runtime.createTerminalSession(await readJsonBody(request)) });
        return;
      }
      const terminalSessionMatch = url.pathname.match(/^\/v2\/terminal-sessions\/([^/]+)$/);
      if (request.method === "POST" && terminalSessionMatch && url.searchParams.get("action") === "login") {
        sendJson(response, 200, { data: await runtime.startTerminalSessionLogin(decodeURIComponent(terminalSessionMatch[1])) });
        return;
      }
      if (request.method === "POST" && terminalSessionMatch && url.searchParams.get("action") === "open") {
        sendJson(response, 200, { data: await runtime.openTerminalSession(decodeURIComponent(terminalSessionMatch[1])) });
        return;
      }
      if (request.method === "POST" && terminalSessionMatch && url.searchParams.get("action") === "verification") {
        sendJson(response, 200, {
          data: await runtime.reportTerminalSessionVerification(
            decodeURIComponent(terminalSessionMatch[1]),
            await readJsonBody(request)
          ),
        });
        return;
      }
      if (request.method === "PATCH" && terminalSessionMatch) {
        sendJson(response, 200, { data: await runtime.renameTerminalSession(decodeURIComponent(terminalSessionMatch[1]), await readJsonBody(request)) });
        return;
      }
      if (request.method === "DELETE" && terminalSessionMatch) {
        sendJson(response, 200, { data: await runtime.deleteTerminalSession(decodeURIComponent(terminalSessionMatch[1])) });
        return;
      }
      if (request.method === "POST" && url.pathname === "/v2/terminal-session-outbox/flush") {
        const completed = await runtime.flushTerminalSessionOutbox();
        sendJson(response, 200, {
          data: {
            flushedCount: completed.size,
            pendingCount: runtime.getStatus().pendingTerminalSessionOutbox,
          },
        });
        return;
      }
      if (request.method === "POST" && url.pathname === "/v2/collection-tasks/next") {
        sendJson(response, 200, { data: await runtime.takeNextCollectionTask(requestDiagnostics.withObservation(await readJsonBody(request), 'bridge')) });
        return;
      }
      if (request.method === "POST" && url.pathname === "/v2/identity-lookups/next") {
        sendJson(response, 200, { data: await runtime.takeNextIdentityLookupTask(await readJsonBody(request)) });
        return;
      }
      if (request.method === "POST" && url.pathname === "/v2/collection-sessions/validation/next") {
        sendJson(response, 200, { data: await runtime.takeNextCollectionSessionValidation(await readJsonBody(request)) });
        return;
      }
      if (request.method === "POST" && url.pathname === "/v2/collection-sessions/validation/complete") {
        sendJson(response, 200, { data: await runtime.finishCollectionSessionValidation(await readJsonBody(request)) });
        return;
      }
      const collectionCompleteMatch = url.pathname.match(/^\/v2\/collection-tasks\/(\d+)\/complete$/);
      if (request.method === "POST" && collectionCompleteMatch) {
        sendJson(response, 200, {
          data: await runtime.completeCollectionTask(Number(collectionCompleteMatch[1]), await readJsonBody(request)),
        });
        return;
      }
      const collectionFailMatch = url.pathname.match(/^\/v2\/collection-tasks\/(\d+)\/fail$/);
      if (request.method === "POST" && collectionFailMatch) {
        sendJson(response, 200, {
          data: await runtime.failCollectionTask(Number(collectionFailMatch[1]), await readJsonBody(request)),
        });
        return;
      }
      const identityCompleteMatch = url.pathname.match(/^\/v2\/identity-lookups\/(\d+)\/complete$/);
      if (request.method === "POST" && identityCompleteMatch) {
        sendJson(response, 200, {
          data: await runtime.completeIdentityLookupTask(Number(identityCompleteMatch[1]), await readJsonBody(request)),
        });
        return;
      }
      const identityFailMatch = url.pathname.match(/^\/v2\/identity-lookups\/(\d+)\/fail$/);
      if (request.method === "POST" && identityFailMatch) {
        sendJson(response, 200, {
          data: await runtime.failIdentityLookupTask(Number(identityFailMatch[1]), await readJsonBody(request)),
        });
        return;
      }
      if (request.method === "POST" && url.pathname === "/v1/tasks/next") {
        sendJson(response, 200, { data: await runtime.takeNextTask(await readJsonBody(request)) });
        return;
      }
      const completeMatch = url.pathname.match(/^\/v1\/tasks\/(\d+)\/complete$/);
      if (request.method === "POST" && completeMatch) {
        sendJson(response, 200, {
          data: await runtime.completeTask(Number(completeMatch[1]), await readJsonBody(request)),
        });
        return;
      }
      const failMatch = url.pathname.match(/^\/v1\/tasks\/(\d+)\/fail$/);
      if (request.method === "POST" && failMatch) {
        sendJson(response, 200, {
          data: await runtime.failTask(Number(failMatch[1]), await readJsonBody(request)),
        });
        return;
      }
      sendJson(response, 404, { error: "本机采集桥接接口不存在", errorCode: "collector_runtime_not_found" });
    } catch (error) {
      sendJson(response, error.status || 500, {
        error: error.expose ? error.message : "本机采集终端执行失败",
        errorCode: normalizeText(error.code) || "collector_runtime_failed",
      });
    }
  }

  return {
    async listen(port = DEFAULT_COLLECTOR_BRIDGE_PORT) {
      if (server) {
        const address = server.address();
        return { host: "127.0.0.1", port: address?.port || port };
      }
      server = httpServer.createServer(handle);
      return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, "127.0.0.1", () => {
          server.off("error", reject);
          const address = server.address();
          resolve({ host: "127.0.0.1", port: address?.port || port });
        });
      });
    },
    async close() {
      if (!server) return;
      const active = server;
      server = null;
      await new Promise((resolve, reject) => active.close((error) => (error ? reject(error) : resolve())));
    },
  };
}

module.exports = {
  DEFAULT_COLLECTOR_BRIDGE_PORT,
  createCollectorRuntimeBridge,
  readJsonBody,
};
