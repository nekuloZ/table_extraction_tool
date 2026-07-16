const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const fsPromises = require("node:fs/promises");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");

const ALLOWED_BROWSER_SESSION_HOSTS = new Set([
  "compass.jinritemai.com",
  "qianchuan.jinritemai.com",
  "buyin.jinritemai.com",
  "fxg.jinritemai.com",
]);
const DEFAULT_WORKBENCH_HOST = "159.75.92.235";
const DEFAULT_SHARED_CONTAINER_ID = "shared-default-browser";
const DEFAULT_SHARED_CONTAINER_LABEL = "默认浏览器";

function launcherError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}

function normalizeText(value) {
  return String(value || "").trim();
}

function requireText(value, label) {
  const text = normalizeText(value);
  if (!text) throw launcherError(`缺少${label}`);
  return text;
}

function defaultProfileRoot() {
  return path.join(
    process.env.LOCALAPPDATA || process.env.APPDATA || os.homedir(),
    "Jarvis",
    "browser-sessions"
  );
}

function defaultLauncherConfigPath() {
  return path.join(
    process.env.LOCALAPPDATA || process.env.APPDATA || os.homedir(),
    "Jarvis",
    "browser-session-containers.json"
  );
}

function defaultChromeExecutable() {
  const candidates = [
    process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, "Google", "Chrome", "Application", "chrome.exe"),
    process.env["PROGRAMFILES(X86)"] && path.join(process.env["PROGRAMFILES(X86)"], "Google", "Chrome", "Application", "chrome.exe"),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Google", "Chrome", "Application", "chrome.exe"),
  ].filter(Boolean);
  return candidates.find((candidate) => fs.existsSync(candidate)) || "";
}

function normalizeContainerId(value) {
  const id = requireText(value, "浏览器容器 ID");
  if (!/^[a-z0-9][a-z0-9_-]{2,80}$/i.test(id)) {
    throw launcherError("浏览器容器 ID 格式不正确");
  }
  return id;
}

function createBrowserSessionContainerConfig(input = {}, { profileRoot = defaultProfileRoot() } = {}) {
  const id = normalizeContainerId(input.id);
  const label = requireText(input.label, "浏览器容器名称");
  const mode = normalizeText(input.mode || "isolated");
  if (mode !== "isolated" && mode !== "shared") {
    throw launcherError("浏览器容器模式不正确");
  }
  if (mode === "shared") {
    return { id, label, mode };
  }
  const root = requireText(profileRoot, "浏览器容器目录");
  return {
    id,
    label,
    mode,
    userDataDir: path.join(root, id),
  };
}

function isAllowedBrowserSessionUrl(value) {
  try {
    const url = new URL(String(value || ""));
    if (url.protocol === "https:") {
      return ALLOWED_BROWSER_SESSION_HOSTS.has(url.hostname.toLowerCase());
    }
    if (
      url.protocol === "http:" &&
      url.hostname === "127.0.0.1" &&
      url.pathname === "/pair"
    ) {
      return true;
    }
    return (
      url.protocol === "http:" &&
      url.hostname === DEFAULT_WORKBENCH_HOST &&
      (url.port === "" || url.port === "27890")
    );
  } catch (_error) {
    return false;
  }
}

function buildChromeLaunchArgs({ mode = "isolated", userDataDir, url } = {}) {
  const targetUrl = requireText(url, "打开地址");
  if (!isAllowedBrowserSessionUrl(targetUrl)) {
    throw launcherError("打开地址不在浏览器容器白名单内");
  }
  if (mode === "shared") {
    return ["--new-window", targetUrl];
  }
  if (mode !== "isolated") {
    throw launcherError("浏览器容器模式不正确");
  }
  const profileDir = requireText(userDataDir, "浏览器容器目录");
  return ["--new-window", "--user-data-dir=" + profileDir, targetUrl];
}

function buildPlatformPairingUrl({ targetUrl, containerId, code, site } = {}) {
  const normalizedSite = requireText(site, "平台类型");
  if (!["compass", "qianchuan", "shop"].includes(normalizedSite)) {
    throw launcherError("平台类型不正确");
  }
  const url = new URL(requireText(targetUrl, "平台官网地址"));
  if (!isAllowedBrowserSessionUrl(url.toString())) {
    throw launcherError("打开地址不在浏览器容器白名单内");
  }
  url.searchParams.set("__jarvis_container_id", requireText(containerId, "浏览器容器 ID"));
  url.searchParams.set("__jarvis_pairing_code", requireText(code, "容器配对码"));
  url.searchParams.set("__jarvis_platform", normalizedSite);
  return url.toString();
}

function serializeContainer(container = {}) {
  return {
    id: String(container.id || ""),
    label: String(container.label || ""),
    mode: String(container.mode || "isolated"),
  };
}

function normalizeLauncherConfig(input = {}) {
  return {
    containers: Array.isArray(input.containers) ? input.containers : [],
    pairings:
      input.pairings && typeof input.pairings === "object" && !Array.isArray(input.pairings)
        ? input.pairings
        : {},
  };
}

async function readJsonBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 64 * 1024) throw launcherError("浏览器会话代理请求过大");
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch (_error) {
    throw launcherError("浏览器会话代理请求不是有效 JSON");
  }
}

function sendJson(response, status, body) {
  response.writeHead(status, {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "content-type",
    "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
    "content-type": "application/json; charset=utf-8",
  });
  response.end(JSON.stringify(body));
}

function createBrowserSessionLauncher({
  configPath = defaultLauncherConfigPath(),
  profileRoot = defaultProfileRoot(),
  chromePath = defaultChromeExecutable(),
  spawnProcess = childProcess.spawn,
  fileSystem = fsPromises,
  healthData = () => ({ status: "ok" }),
} = {}) {
  let server = null;

  async function readConfig() {
    try {
      return normalizeLauncherConfig(JSON.parse(await fileSystem.readFile(configPath, "utf8")));
    } catch (error) {
      if (error?.code === "ENOENT") return normalizeLauncherConfig({});
      throw launcherError("浏览器容器本机配置无法读取");
    }
  }

  async function writeConfig(config) {
    await fileSystem.mkdir(path.dirname(configPath), { recursive: true });
    await fileSystem.writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  }

  async function getStoredContainer(containerId) {
    const id = normalizeContainerId(containerId);
    const config = await readConfig();
    return config.containers.find((container) => container.id === id) || null;
  }

  async function createContainer(input = {}) {
    const container = createBrowserSessionContainerConfig(
      { ...input, mode: "isolated" },
      { profileRoot }
    );
    const config = await readConfig();
    const existing = config.containers.find((item) => item.id === container.id);
    if (existing) {
      existing.label = container.label;
      existing.mode = container.mode;
      existing.userDataDir = container.userDataDir;
    } else {
      config.containers.push(container);
    }
    await fileSystem.mkdir(container.userDataDir, { recursive: true });
    await writeConfig(config);
    return serializeContainer(existing || container);
  }

  async function registerSharedContainer(input = {}) {
    const container = createBrowserSessionContainerConfig(
      {
        ...input,
        id: DEFAULT_SHARED_CONTAINER_ID,
        label: DEFAULT_SHARED_CONTAINER_LABEL,
        mode: "shared",
      },
      { profileRoot }
    );
    const config = await readConfig();
    const previousSharedIds = config.containers
      .filter((item) => item.mode === "shared")
      .map((item) => item.id);
    config.containers = [
      container,
      ...config.containers.filter((item) => item.mode !== "shared"),
    ];
    previousSharedIds.forEach((id) => delete config.pairings[id]);
    await writeConfig(config);
    return serializeContainer(container);
  }

  async function listContainers() {
    const config = await readConfig();
    return config.containers.map(serializeContainer);
  }

  async function openContainer({ containerId, url } = {}) {
    const container = await getStoredContainer(containerId);
    if (!container) throw launcherError("浏览器容器尚未登记", 404);
    const executable = normalizeText(chromePath);
    if (!executable) {
      throw launcherError("未找到 Google Chrome，请在启动器配置中指定 Chrome 路径", 503);
    }
    const args = buildChromeLaunchArgs({ mode: container.mode, userDataDir: container.userDataDir, url });
    const process = spawnProcess(executable, args, {
      detached: true,
      stdio: "ignore",
      windowsHide: false,
    });
    process?.unref?.();
    return {
      container: serializeContainer(container),
      launchedAt: new Date().toISOString(),
    };
  }

  async function deleteContainer(containerId) {
    const id = normalizeContainerId(containerId);
    const config = await readConfig();
    const index = config.containers.findIndex((container) => container.id === id);
    if (index < 0) throw launcherError("账号会话不存在或已删除", 404);
    const container = config.containers[index];
    if (container.mode !== "isolated") {
      throw launcherError("默认共享会话不能删除");
    }
    try {
      await fileSystem.rm(container.userDataDir, {
        recursive: true,
        force: false,
        maxRetries: 3,
        retryDelay: 150,
      });
    } catch (error) {
      if (["EBUSY", "EPERM", "ENOTEMPTY"].includes(error?.code)) {
        throw launcherError("请先关闭该账号会话的 Chrome 窗口，再删除会话", 409);
      }
      throw launcherError("删除账号会话的本机登录状态失败", 500);
    }
    config.containers.splice(index, 1);
    delete config.pairings[id];
    await writeConfig(config);
    return serializeContainer(container);
  }

  async function beginPairing({ containerId, port = 17891, pairingBaseUrl = "", targetUrl = "", site = "" } = {}) {
    const id = normalizeContainerId(containerId);
    const container = await getStoredContainer(id);
    if (!container) throw launcherError("浏览器容器尚未登记", 404);
    const config = await readConfig();
    const code = crypto.randomUUID();
    config.pairings[id] = {
      code,
      createdAt: new Date().toISOString(),
    };
    await writeConfig(config);
    const legacyPairingUrl = `http://127.0.0.1:${port}/pair?containerId=${encodeURIComponent(id)}&code=${encodeURIComponent(code)}`;
    const pairingUrl = normalizeText(targetUrl)
      ? buildPlatformPairingUrl({ targetUrl, containerId: id, code, site })
      : normalizeText(pairingBaseUrl)
      ? (() => {
          if (!isAllowedBrowserSessionUrl(pairingBaseUrl)) {
            throw launcherError("浏览器会话配对页面不在白名单内");
          }
          const url = new URL(pairingBaseUrl);
          url.searchParams.set("containerId", id);
          url.searchParams.set("code", code);
          return url.toString();
        })()
      : legacyPairingUrl;
    await openContainer({ containerId: id, url: pairingUrl });
    return {
      container: serializeContainer(container),
      pairingUrl,
    };
  }

  async function verifyPairing({ containerId, code } = {}) {
    const id = normalizeContainerId(containerId);
    const pairingCode = requireText(code, "容器配对码");
    const config = await readConfig();
    const container = config.containers.find((item) => item.id === id) || null;
    const pairing = config.pairings[id];
    if (!container || !pairing || pairing.code !== pairingCode) {
      throw launcherError("容器配对码无效或已过期", 409);
    }
    delete config.pairings[id];
    await writeConfig(config);
    return serializeContainer(container);
  }
  async function handleRequest(request, response) {
    if (request.method === "OPTIONS") {
      sendJson(response, 204, {});
      return;
    }
    const pathname = new URL(request.url || "/", "http://127.0.0.1").pathname;
    if (request.method === "GET" && pathname === "/health") {
      const health = typeof healthData === "function" ? healthData() : healthData;
      sendJson(response, 200, { data: health && typeof health === "object" ? health : { status: "ok" } });
      return;
    }
    if (request.method === "GET" && pathname === "/v1/containers") {
      sendJson(response, 200, { data: await listContainers() });
      return;
    }
    if (request.method === "POST" && pathname === "/v1/containers") {
      sendJson(response, 201, { data: await createContainer(await readJsonBody(request)) });
      return;
    }
    if (request.method === "POST" && pathname === "/v1/containers/register-shared") {
      sendJson(response, 201, { data: await registerSharedContainer(await readJsonBody(request)) });
      return;
    }
    const deleteMatch = pathname.match(/^\/v1\/containers\/([^/]+)$/);
    if (request.method === "DELETE" && deleteMatch) {
      sendJson(response, 200, { data: await deleteContainer(decodeURIComponent(deleteMatch[1])) });
      return;
    }
    const pairMatch = pathname.match(/^\/v1\/containers\/([^/]+)\/pair$/);
    if (request.method === "POST" && pairMatch) {
      const address = server?.address();
      sendJson(response, 200, {
        data: await beginPairing({
          containerId: decodeURIComponent(pairMatch[1]),
          port: address?.port || 17891,
        }),
      });
      return;
    }
    if (request.method === "POST" && pathname === "/v1/pairings/verify") {
      sendJson(response, 200, { data: await verifyPairing(await readJsonBody(request)) });
      return;
    }
    if (request.method === "GET" && pathname === "/pair") {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end("<!doctype html><title>浏览器会话代理配对</title><main><h1>安装并配对页面采集插件</h1><p>请在此独立 Chrome 窗口安装插件。安装完成后刷新本页，插件会自动完成容器配对。</p></main>");
      return;
    }
    const openMatch = pathname.match(/^\/v1\/containers\/([^/]+)\/open$/);
    if (request.method === "POST" && openMatch) {
      sendJson(response, 200, {
        data: await openContainer({
          containerId: decodeURIComponent(openMatch[1]),
          ...(await readJsonBody(request)),
        }),
      });
      return;
    }
    sendJson(response, 404, { error: "浏览器会话代理接口不存在" });
  }

  return {
    beginPairing,
    createContainer,
    deleteContainer,
    getStoredContainer,
    registerSharedContainer,
    listContainers,
    openContainer,
    verifyPairing,
    async listen(port = 17891) {
      if (server) {
        const address = server.address();
        return { host: "127.0.0.1", port: address?.port || port };
      }
      server = http.createServer((request, response) => {
        handleRequest(request, response).catch((error) => {
          sendJson(response, error.status || 500, {
            error: error.expose ? error.message : "本机启动器执行失败",
          });
        });
      });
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

function parseCliPort(argv = []) {
  const index = argv.indexOf("--port");
  const value = index >= 0 ? Number(argv[index + 1]) : 17891;
  if (!Number.isInteger(value) || value < 1024 || value > 65535) {
    throw launcherError("启动器端口必须在 1024-65535 之间");
  }
  return value;
}

async function runCli() {
  const launcher = createBrowserSessionLauncher();
  const endpoint = await launcher.listen(parseCliPort(process.argv.slice(2)));
  console.log(`浏览器会话代理原型正在运行： http://${endpoint.host}:${endpoint.port}`);
}

module.exports = {
  ALLOWED_BROWSER_SESSION_HOSTS,
  DEFAULT_WORKBENCH_HOST,
  DEFAULT_SHARED_CONTAINER_ID,
  DEFAULT_SHARED_CONTAINER_LABEL,
  buildChromeLaunchArgs,
  buildPlatformPairingUrl,
  createBrowserSessionContainerConfig,
  createBrowserSessionLauncher,
  defaultChromeExecutable,
  defaultLauncherConfigPath,
  defaultProfileRoot,
  isAllowedBrowserSessionUrl,
  launcherError,
  parseCliPort,
};

if (require.main === module) {
  runCli().catch((error) => {
    console.error(error.message || "浏览器会话代理原型启动失败");
    process.exitCode = 1;
  });
}