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
const BROWSER_SESSION_PAIRING_TTL_MS = 10 * 60 * 1000;
const BINDING_INTENT_STATUSES = new Set([
  "reserved",
  "pairing_pending",
  "pairing_expired",
  "pairing_verified",
  "claiming",
  "claim_failed",
  "claimed",
  "ready",
]);
const PAIRING_PURPOSE_CONNECTION_BINDING = "connection_binding";
const PAIRING_PURPOSE_PROFILE_BOOTSTRAP = "profile_bootstrap";
const PAIRING_PURPOSES = new Set([
  PAIRING_PURPOSE_CONNECTION_BINDING,
  PAIRING_PURPOSE_PROFILE_BOOTSTRAP,
]);

function launcherError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}

function runExecutable(file, args, { execFile = childProcess.execFile, timeout = 0 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { windowsHide: true, encoding: "utf8", timeout }, (error, stdout = "", stderr = "") => {
      if (error) {
        error.stdout = stdout;
        error.stderr = stderr;
        reject(error);
        return;
      }
      resolve({ stdout: String(stdout || ""), stderr: String(stderr || "") });
    });
  });
}

async function findChromeProfileProcessIds(userDataDir, {
  execFile = childProcess.execFile,
  platform = process.platform,
  strict = false,
} = {}) {
  if (platform !== "win32") return [];
  const encodedPath = Buffer.from(String(userDataDir || ""), "utf8").toString("base64");
  const script = [
    `$ErrorActionPreference = 'Stop'`,
    `$target = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encodedPath}'))`,
    `Get-CimInstance Win32_Process -Filter "Name='chrome.exe' OR Name='msedge.exe'" |`,
    `  Where-Object { $_.CommandLine -and $_.CommandLine.Contains($target) } |`,
    `  Select-Object -ExpandProperty ProcessId`,
  ].join("\n");
  const encodedCommand = Buffer.from(script, "utf16le").toString("base64");
  let stdout = "";
  try {
    ({ stdout } = await runExecutable("powershell.exe", [
      "-NoProfile", "-NonInteractive", "-EncodedCommand", encodedCommand,
    ], { execFile, timeout: 5000 }));
  } catch (error) {
    if (strict) {
      throw launcherError(`无法确认账号会话是否已关闭：${error?.message || "process_check_failed"}`, 503);
    }
    return [];
  }
  return [...new Set(
    String(stdout)
      .split(/\s+/)
      .map(Number)
      .filter((processId) => Number.isInteger(processId) && processId > 0)
  )];
}

async function closeChromeProfileProcesses(userDataDir, options = {}) {
  const {
    execFile = childProcess.execFile,
  } = options;
  const processIds = await findChromeProfileProcessIds(userDataDir, options);
  for (const processId of processIds) {
    try {
      await runExecutable("taskkill.exe", ["/PID", String(processId), "/T", "/F"], { execFile });
    } catch (_error) {
      // A process-tree kill can make later child PIDs stale; deletion is the success check.
    }
  }
  return processIds;
}

const REGENERABLE_PROFILE_CACHE_DIRECTORIES = Object.freeze([
  ["Default", "Cache"],
  ["Default", "Code Cache"],
  ["Default", "GPUCache"],
  ["Default", "Media Cache"],
  ["Default", "Service Worker", "CacheStorage"],
  ["Default", "Service Worker", "ScriptCache"],
  ["Default", "Shared Dictionary"],
  ["ShaderCache"],
  ["GrShaderCache"],
  ["DawnGraphiteCache"],
  ["component_crx_cache"],
]);

function profileCacheTargets(userDataDir) {
  return REGENERABLE_PROFILE_CACHE_DIRECTORIES.map((segments) => ({
    relativePath: segments.join("/"),
    absolutePath: path.join(userDataDir, ...segments),
  }));
}

async function getPathSize(fileSystem, targetPath) {
  let stat;
  try {
    stat = await fileSystem.lstat(targetPath);
  } catch (error) {
    if (error?.code === "ENOENT") return 0;
    throw error;
  }
  if (!stat.isDirectory()) return stat.size;
  const children = await fileSystem.readdir(targetPath, { withFileTypes: true });
  let size = 0;
  for (const child of children) {
    size += await getPathSize(fileSystem, path.join(targetPath, child.name));
  }
  return size;
}

async function hasActiveProfileLock(fileSystem, userDataDir) {
  try {
    await fileSystem.lstat(path.join(userDataDir, "SingletonLock"));
    return true;
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
}
function normalizeText(value) {
  return String(value || "").trim();
}

function requireText(value, label) {
  const text = normalizeText(value);
  if (!text) throw launcherError(`缺少${label}`);
  return text;
}

function normalizePairingPurpose(value, { fallback = PAIRING_PURPOSE_CONNECTION_BINDING } = {}) {
  const purpose = normalizeText(value) || fallback;
  if (!PAIRING_PURPOSES.has(purpose)) throw launcherError("浏览器会话配对用途不正确");
  return purpose;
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

function defaultIsolatedBrowserExecutable() {
  const candidates = [
    process.env.JARVIS_ISOLATED_BROWSER_PATH,
    process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, "Microsoft", "Edge", "Application", "msedge.exe"),
    process.env["PROGRAMFILES(X86)"] && path.join(process.env["PROGRAMFILES(X86)"], "Microsoft", "Edge", "Application", "msedge.exe"),
  ].filter(Boolean);
  return candidates.find((candidate) => fs.existsSync(candidate)) || "";
}

function resolveBrowserSessionExtensionRoot({
  moduleDir = __dirname,
  resourcesPath = process.resourcesPath,
  existsSync = fs.existsSync,
  localAppData = process.env.LOCALAPPDATA || process.env.APPDATA || os.homedir(),
} = {}) {
  // 本机代理目录是用户实际安装的扩展唯一来源。终端内置资源只做首次安装的兜底，
  // 否则旧终端会在启动独立会话时重新加载过期的内置扩展。
  const installedCandidate = path.join(localAppData, "BrowserSessionAgent", "extension");
  if (existsSync(path.join(installedCandidate, "manifest.json"))) {
    return installedCandidate;
  }
  // Electron 的 app.asar 不是浏览器可加载的解压扩展目录。
  const packagedCandidate = resourcesPath
    ? path.join(resourcesPath, "extension")
    : "";
  if (packagedCandidate && existsSync(path.join(packagedCandidate, "manifest.json"))) {
    return packagedCandidate;
  }
  const candidate = path.join(moduleDir, "extension");
  return existsSync(path.join(candidate, "manifest.json")) ? candidate : "";
}

function defaultBrowserSessionExtensionRoot() {
  return resolveBrowserSessionExtensionRoot();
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
    if (
      url.protocol === "http:" &&
      ((["127.0.0.1", "localhost"].includes(url.hostname) && url.port === "27890") ||
        (url.hostname === "127.0.0.1" && url.port === "27910")) &&
      url.pathname === "/browser-session-pair"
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

function withTerminalSessionBootstrapUrl(value, containerId) {
  const url = new URL(requireText(value, "打开地址"));
  if (!isAllowedBrowserSessionUrl(url.toString())) {
    throw launcherError("打开地址不在浏览器容器白名单内");
  }
  url.searchParams.set("__jarvis_terminal_session", "1");
  url.searchParams.set("__jarvis_container_id", normalizeContainerId(containerId));
  return url.toString();
}

function buildChromeLaunchArgs({ mode = "isolated", userDataDir, extensionPath = "", url, background = false, reuseWindow = false } = {}) {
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
  const isolatedExtensionPath = normalizeText(extensionPath);
  return [
    ...(reuseWindow === true ? [] : ["--new-window"]),
    ...(background ? ["--start-minimized"] : []),
    "--user-data-dir=" + profileDir,
    "--profile-directory=Default",
    "--no-first-run",
    ...(isolatedExtensionPath ? ["--disable-extensions-except=" + isolatedExtensionPath] : []),
    ...(isolatedExtensionPath ? ["--load-extension=" + isolatedExtensionPath] : []),
    targetUrl,
  ];
}

async function writeChromeProfileLabel(fileSystem, userDataDir, label) {
  const profileDir = path.join(userDataDir, "Default");
  await fileSystem.mkdir(profileDir, { recursive: true });
  const preferencesPath = path.join(profileDir, "Preferences");
  let preferences = {};
  try {
    preferences = JSON.parse(await fileSystem.readFile(preferencesPath, "utf8"));
  } catch (_error) {
    preferences = {};
  }
  preferences.profile = {
    ...(preferences.profile && typeof preferences.profile === "object" ? preferences.profile : {}),
    name: label,
  };
  await fileSystem.writeFile(preferencesPath, JSON.stringify(preferences), "utf8");

  const localStatePath = path.join(userDataDir, "Local State");
  let localState = {};
  try {
    localState = JSON.parse(await fileSystem.readFile(localStatePath, "utf8"));
  } catch (_error) {
    localState = {};
  }
  const profile = localState.profile && typeof localState.profile === "object"
    ? localState.profile
    : {};
  const infoCache = profile.info_cache && typeof profile.info_cache === "object"
    ? profile.info_cache
    : {};
  localState.profile = {
    ...profile,
    info_cache: {
      ...infoCache,
      Default: {
        ...(infoCache.Default && typeof infoCache.Default === "object" ? infoCache.Default : {}),
        name: label,
        is_using_default_name: false,
      },
    },
  };
  await fileSystem.writeFile(localStatePath, JSON.stringify(localState), "utf8");
}

function buildPlatformPairingUrl({ targetUrl, containerId, code, site } = {}) {
  const normalizedSite = requireText(site, "平台类型");
  if (!["compass", "qianchuan", "shop", "buyin"].includes(normalizedSite)) {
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

function bindingBusinessKey(input = {}) {
  return [input.purpose, input.sourceType, input.accountId, input.roomName, input.accountName]
    .map(normalizeText)
    .join("|");
}

function normalizeBindingIntent(input = {}, fallback = {}) {
  const merged = { ...fallback, ...input };
  const accountId = Number(merged.accountId);
  const connectionId = Number(merged.connectionId);
  const intent = {
    purpose: normalizePairingPurpose(merged.purpose),
    sourceType: normalizeText(merged.sourceType), roomName: normalizeText(merged.roomName),
    accountName: normalizeText(merged.accountName), site: normalizeText(merged.site),
    ...(Number.isSafeInteger(accountId) && accountId > 0 ? { accountId } : {}),
    ...(Number.isSafeInteger(connectionId) && connectionId > 0 ? { connectionId } : {}),
    reservationToken: normalizeText(merged.reservationToken),
    targetUrl: normalizeText(merged.targetUrl), pageUrl: normalizeText(merged.pageUrl),
    status: normalizeText(merged.status || "reserved"), errorCode: normalizeText(merged.errorCode),
    errorMessage: normalizeText(merged.errorMessage), updatedAt: normalizeText(merged.updatedAt),
  };
  if (!BINDING_INTENT_STATUSES.has(intent.status)) intent.status = "reserved";
  intent.businessKey = bindingBusinessKey(intent);
  return intent;
}

function serializePairing(pairing = {}, currentTime = Date.now()) {
  if (!pairing || typeof pairing !== "object") return null;
  const expiresAt = Date.parse(normalizeText(pairing.expiresAt));
  const expired = normalizeText(pairing.status) === "pending" && Number.isFinite(expiresAt) && expiresAt <= currentTime;
  return {
    status: expired ? "expired" : normalizeText(pairing.status || "pending"),
    createdAt: normalizeText(pairing.createdAt), expiresAt: normalizeText(pairing.expiresAt),
    verifiedAt: normalizeText(pairing.verifiedAt),
  };
}

function normalizeLauncherConfig(input = {}) {
  return {
    containers: Array.isArray(input.containers) ? input.containers : [],
    pairings:
      input.pairings && typeof input.pairings === "object" && !Array.isArray(input.pairings)
        ? input.pairings
        : {},
    bindingIntents:
      input.bindingIntents && typeof input.bindingIntents === "object" && !Array.isArray(input.bindingIntents)
        ? input.bindingIntents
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
  isolatedBrowserPath = defaultIsolatedBrowserExecutable(),
  extensionPath = defaultBrowserSessionExtensionRoot(),
  spawnProcess = childProcess.spawn,
  execFile = childProcess.execFile,
  platform = process.platform,
  delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  fileSystem = fsPromises,
  healthData = () => ({ status: "ok" }),
  now = () => new Date(),
} = {}) {
  let server = null;

  async function readConfig() {
    // 旧版本曾直接覆盖 JSON；升级过程中或多条插件消息交错时，读端可能恰好读到半截文件。
    // 只对 JSON 语法错误短暂重试，权限和真实 I/O 错误仍立即向用户暴露。
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return normalizeLauncherConfig(JSON.parse(await fileSystem.readFile(configPath, "utf8")));
      } catch (error) {
        if (error?.code === "ENOENT") return normalizeLauncherConfig({});
        if (error?.name === "SyntaxError" && attempt < 2) {
          await delay(30);
          continue;
        }
        throw launcherError("浏览器容器本机配置无法读取");
      }
    }
    return normalizeLauncherConfig({});
  }

  async function writeConfig(config) {
    await fileSystem.mkdir(path.dirname(configPath), { recursive: true });
    const temporaryPath = `${configPath}.${process.pid}.${crypto.randomUUID()}.tmp`;
    await fileSystem.writeFile(temporaryPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
    try {
      await fileSystem.rename(temporaryPath, configPath);
    } catch (error) {
      await fileSystem.rm?.(temporaryPath, { force: true }).catch(() => {});
      throw error;
    }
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
    await writeChromeProfileLabel(fileSystem, container.userDataDir, container.label);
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
    previousSharedIds.forEach((id) => {
      delete config.pairings[id];
      delete config.bindingIntents[id];
    });
    await writeConfig(config);
    return serializeContainer(container);
  }

  async function listContainers() {
    const config = await readConfig();
    return config.containers.map(serializeContainer);
  }

  async function isContainerRunning(containerId) {
    const container = await getStoredContainer(containerId);
    // Unknown is not closed. Shared profiles and unsupported platforms cannot be checked here.
    if (!container || container.mode !== "isolated" || platform !== "win32") return null;
    const ids = await findChromeProfileProcessIds(container.userDataDir, { execFile, platform, strict: true });
    return ids.length > 0;
  }

  async function openContainer({
    containerId,
    url,
    background = false,
    terminalSessionBootstrap = false,
    refreshExtension = false,
    reuseWindow = false,
  } = {}) {
    const container = await getStoredContainer(containerId);
    if (!container) throw launcherError("浏览器容器尚未登记", 404);
    const executable = normalizeText(container.mode === "isolated" ? isolatedBrowserPath : chromePath);
    if (!executable) {
      const message = container.mode === "isolated"
        ? "未找到支持自动加载插件的独立会话浏览器，请安装 Microsoft Edge"
        : "未找到 Google Chrome，请在启动器配置中指定 Chrome 路径";
      throw launcherError(message, 503);
    }
    if (container.mode === "isolated") {
      await writeChromeProfileLabel(fileSystem, container.userDataDir, container.label);
      // 解压扩展的文件被替换后，已运行的 Chromium 不会重新读取它。只在终端
      // 明确要求刷新时关闭此独立 Profile；Cookies 和 Profile 本身不会删除。
      if (refreshExtension) {
        const closedProcessIds = await closeChromeProfileProcesses(container.userDataDir, {
          execFile,
          platform,
        });
        if (closedProcessIds.length) await delay(800);
      }
    }
    const targetUrl = terminalSessionBootstrap === true && container.mode === "isolated"
      ? withTerminalSessionBootstrapUrl(url, container.id)
      : url;
    const args = buildChromeLaunchArgs({
      mode: container.mode,
      userDataDir: container.userDataDir,
      extensionPath: container.mode === "isolated" ? extensionPath : "",
      url: targetUrl,
      background,
      reuseWindow,
    });
    const process = spawnProcess(executable, args, {
      detached: true,
      stdio: "ignore",
      windowsHide: false,
    });
    process?.unref?.();
    return {
      container: serializeContainer(container),
      launchedAt: new Date().toISOString(),
      background: Boolean(background),
      extensionRefreshed: Boolean(refreshExtension && container.mode === "isolated"),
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
    const closedProcessIds = await closeChromeProfileProcesses(container.userDataDir, { execFile, platform });
    if (closedProcessIds.length) await delay(800);
    try {
      await fileSystem.rm(container.userDataDir, {
        recursive: true,
        force: false,
        maxRetries: 5,
        retryDelay: 400,
      });
    } catch (error) {
      if (["EBUSY", "EPERM", "ENOTEMPTY"].includes(error?.code)) {
        throw launcherError("账号会话文件仍被浏览器占用，请关闭该会话窗口后重试", 409);
      }
      throw launcherError(`删除账号会话失败：${error?.code || error?.message || "unknown_error"}`, 500);
    }
    config.containers.splice(index, 1);
    delete config.pairings[id];
    delete config.bindingIntents[id];
    await writeConfig(config);
    return serializeContainer(container);
  }

  async function clearContainerCache(containerId) {
    const id = normalizeContainerId(containerId);
    const config = await readConfig();
    const container = config.containers.find((item) => item.id === id) || null;
    if (!container) throw launcherError("账号会话不存在或已删除", 404);
    if (container.mode !== "isolated") {
      throw launcherError("默认共享会话不能清理独立 Profile 缓存");
    }

    const processIds = await findChromeProfileProcessIds(container.userDataDir, {
      execFile,
      platform,
      strict: true,
    });
    if (processIds.length || await hasActiveProfileLock(fileSystem, container.userDataDir)) {
      throw launcherError("账号会话窗口仍在运行，请先关闭窗口后再清理缓存", 409);
    }

    let clearedBytes = 0;
    const clearedDirectories = [];
    for (const target of profileCacheTargets(container.userDataDir)) {
      let size = 0;
      try {
        size = await getPathSize(fileSystem, target.absolutePath);
        await fileSystem.rm(target.absolutePath, {
          recursive: true,
          force: true,
          maxRetries: 5,
          retryDelay: 400,
        });
      } catch (error) {
        if (["EBUSY", "EPERM", "ENOTEMPTY"].includes(error?.code)) {
          throw launcherError("账号会话缓存仍被浏览器占用，请关闭窗口后重试", 409);
        }
        throw launcherError(`清理账号会话缓存失败：${error?.code || error?.message || "unknown_error"}`, 500);
      }
      if (size > 0) {
        clearedBytes += size;
        clearedDirectories.push(target.relativePath);
      }
    }

    return {
      container: serializeContainer(container),
      clearedBytes,
      clearedDirectories,
    };
  }

  async function beginPairing({
    containerId,
    port = 17891,
    pairingBaseUrl = "",
    targetUrl = "",
    site = "",
    bindingIntent = {},
    retryPairing = false,
  } = {}) {
    const id = normalizeContainerId(containerId);
    const config = await readConfig();
    const container = config.containers.find((item) => item.id === id) || null;
    if (!container) throw launcherError("浏览器容器尚未登记", 404);
    const currentDate = now();
    const currentTime = currentDate.getTime();
    const previousIntent = normalizeBindingIntent(config.bindingIntents[id] || {});
    const nextIntent = normalizeBindingIntent(
      {
        ...bindingIntent,
        site: normalizeText(bindingIntent.site || site),
        targetUrl: normalizeText(bindingIntent.targetUrl || targetUrl),
        status: "pairing_pending",
        errorCode: "",
        errorMessage: "",
        updatedAt: currentDate.toISOString(),
      },
      previousIntent
    );
    const previousPairing = config.pairings[id] || null;
    const previousExpiry = Date.parse(normalizeText(previousPairing?.expiresAt));
    const previousActive =
      normalizeText(previousPairing?.status || "pending") === "pending" &&
      Number.isFinite(previousExpiry) &&
      previousExpiry > currentTime;
    const sameBusiness =
      !previousPairing?.businessKey ||
      !nextIntent.businessKey ||
      previousPairing.businessKey === nextIntent.businessKey;
    // 数据连接的预留 token 每次由服务端发放。若用户在原 Profile 中重新绑定，
    // 必须以最新 token 重建配对页；复用旧页会让旧 token 去认领新预留并报 409。
    const incomingReservationToken = normalizeText(bindingIntent.reservationToken);
    const reservationTokenChanged = Boolean(
      incomingReservationToken && previousIntent.reservationToken !== nextIntent.reservationToken
    );
    if (
      !retryPairing &&
      previousActive &&
      sameBusiness &&
      !reservationTokenChanged &&
      previousPairing.pairingUrl
    ) {
      return {
        container: serializeContainer(container),
        pairingUrl: previousPairing.pairingUrl,
        pairing: serializePairing(previousPairing, currentTime),
        bindingIntent: normalizeBindingIntent(config.bindingIntents[id] || nextIntent),
        resumed: true,
      };
    }
    if (!retryPairing && previousActive && !sameBusiness) {
      throw launcherError("当前独立会话正在绑定另一条数据连接，请先取消后再重试", 409);
    }

    const code = crypto.randomUUID();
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
    const pairing = {
      code,
      status: "pending",
      businessKey: nextIntent.businessKey,
      pairingUrl,
      createdAt: currentDate.toISOString(),
      expiresAt: new Date(currentTime + BROWSER_SESSION_PAIRING_TTL_MS).toISOString(),
    };
    config.pairings[id] = pairing;
    config.bindingIntents[id] = nextIntent;
    await writeConfig(config);
    await openContainer({ containerId: id, url: pairingUrl });
    return {
      container: serializeContainer(container),
      pairingUrl,
      pairing: serializePairing(pairing, currentTime),
      bindingIntent: nextIntent,
      resumed: false,
    };
  }

  async function verifyPairing({ containerId, code, purpose = "" } = {}) {
    const id = normalizeContainerId(containerId);
    const pairingCode = requireText(code, "容器配对码");
    const config = await readConfig();
    const container = config.containers.find((item) => item.id === id) || null;
    const pairing = config.pairings[id];
    if (!container || !pairing || pairing.code !== pairingCode) {
      throw launcherError("容器配对码无效或已过期", 409);
    }
    const intent = normalizeBindingIntent(config.bindingIntents[id] || {});
    if (intent.purpose !== normalizePairingPurpose(purpose)) {
      throw launcherError("浏览器会话配对用途不匹配，请重新打开对应会话", 409);
    }
    const currentDate = now();
    const expiresAt = Date.parse(normalizeText(pairing.expiresAt)) ||
      Date.parse(normalizeText(pairing.createdAt)) + BROWSER_SESSION_PAIRING_TTL_MS;
    if (normalizeText(pairing.status) !== "verified" && expiresAt <= currentDate.getTime()) {
      pairing.status = "expired";
      config.bindingIntents[id] = normalizeBindingIntent({
        ...(config.bindingIntents[id] || {}),
        status: "pairing_expired",
        errorCode: "pairing_expired",
        errorMessage: "容器配对码已过期",
        updatedAt: currentDate.toISOString(),
      });
      await writeConfig(config);
      throw launcherError("容器配对码已过期，请重试", 409);
    }
    if (normalizeText(pairing.status) !== "verified") {
      pairing.status = "verified";
      pairing.verifiedAt = currentDate.toISOString();
      config.bindingIntents[id] = normalizeBindingIntent({
        ...(config.bindingIntents[id] || {}),
        status: "pairing_verified",
        errorCode: "",
        errorMessage: "",
        updatedAt: currentDate.toISOString(),
      });
      await writeConfig(config);
    }
    return serializeContainer(container);
  }

  async function getBindingWizardStatus({ containerId } = {}) {
    const id = normalizeContainerId(containerId);
    const config = await readConfig();
    const container = config.containers.find((item) => item.id === id) || null;
    if (!container) throw launcherError("浏览器容器尚未登记", 404);
    const currentDate = now();
    const pairing = config.pairings[id] || null;
    const serializedPairing = serializePairing(pairing, currentDate.getTime());
    if (pairing && serializedPairing?.status === "expired" && pairing.status !== "expired") {
      pairing.status = "expired";
      config.bindingIntents[id] = normalizeBindingIntent({
        ...(config.bindingIntents[id] || {}),
        status: "pairing_expired",
        errorCode: "pairing_expired",
        updatedAt: currentDate.toISOString(),
      });
      await writeConfig(config);
    }
    return {
      container: serializeContainer(container),
      pairing: serializePairing(config.pairings[id], currentDate.getTime()),
      bindingIntent: config.bindingIntents[id]
        ? normalizeBindingIntent(config.bindingIntents[id])
        : null,
    };
  }

  async function updateBindingIntent(input = {}) {
    const id = normalizeContainerId(input.containerId);
    const config = await readConfig();
    const container = config.containers.find((item) => item.id === id) || null;
    if (!container) throw launcherError("浏览器容器尚未登记", 404);
    const next = normalizeBindingIntent({
      ...(config.bindingIntents[id] || {}),
      ...input,
      updatedAt: now().toISOString(),
    });
    config.bindingIntents[id] = next;
    await writeConfig(config);
    return next;
  }

  async function cancelBindingIntent({ containerId } = {}) {
    const id = normalizeContainerId(containerId);
    const config = await readConfig();
    const container = config.containers.find((item) => item.id === id) || null;
    const hadPendingState = Boolean(config.pairings[id] || config.bindingIntents[id]);
    delete config.pairings[id];
    delete config.bindingIntents[id];
    if (hadPendingState) await writeConfig(config);
    return {
      container: container ? serializeContainer(container) : null,
      cancelled: true,
      missingContainer: !container,
    };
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
    const cacheMatch = pathname.match(/^\/v1\/containers\/([^/]+)\/cache$/);
    if (request.method === "DELETE" && cacheMatch) {
      sendJson(response, 200, { data: await clearContainerCache(decodeURIComponent(cacheMatch[1])) });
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
    cancelBindingIntent,
    clearContainerCache,
    createContainer,
    deleteContainer,
    getStoredContainer,
    getBindingWizardStatus,
    registerSharedContainer,
    listContainers,
    isContainerRunning,
    openContainer,
    updateBindingIntent,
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
  BROWSER_SESSION_PAIRING_TTL_MS,
  DEFAULT_WORKBENCH_HOST,
  DEFAULT_SHARED_CONTAINER_ID,
  DEFAULT_SHARED_CONTAINER_LABEL,
  PAIRING_PURPOSE_CONNECTION_BINDING,
  PAIRING_PURPOSE_PROFILE_BOOTSTRAP,
  PAIRING_PURPOSES,
  buildChromeLaunchArgs,
  buildPlatformPairingUrl,
  createBrowserSessionContainerConfig,
  closeChromeProfileProcesses,
  createBrowserSessionLauncher,
  defaultChromeExecutable,
  defaultLauncherConfigPath,
  defaultIsolatedBrowserExecutable,
  defaultBrowserSessionExtensionRoot,
  resolveBrowserSessionExtensionRoot,
  defaultProfileRoot,
  isAllowedBrowserSessionUrl,
  findChromeProfileProcessIds,
  getPathSize,
  hasActiveProfileLock,
  withTerminalSessionBootstrapUrl,
  launcherError,
  normalizeBindingIntent,
  normalizePairingPurpose,
  parseCliPort,
};

if (require.main === module) {
  runCli().catch((error) => {
    console.error(error.message || "浏览器会话代理原型启动失败");
    process.exitCode = 1;
  });
}
