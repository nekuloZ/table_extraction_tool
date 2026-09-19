const childProcess = require("node:child_process");
const fsPromises = require("node:fs/promises");
const crypto = require("node:crypto");
const os = require("node:os");
const path = require("node:path");

const { createBrowserSessionLauncher, parseCliPort } = require("./browser-session-launcher");
const {
  BROWSER_SESSION_NATIVE_HOST_NAME,
} = require("./browser-session-native-host");

const BROWSER_SESSION_AGENT_NAME = "浏览器会话代理";
const BROWSER_SESSION_AGENT_FILES = [
  "node.exe",
  "browser-session-agent.js",
  "browser-session-launcher.js",
  "browser-session-native-host.js",
  "browser-session-workstation.js",
  "collector-runtime-client.js",
];
const BROWSER_SESSION_AGENT_METADATA_FILES = ["VERSION.txt"];
const BROWSER_SESSION_EXTENSION_ID = "oikdmngndeilgcoajemmdhandikajcoo";
const BROWSER_SESSION_EXTENSION_DIRECTORY = "extension";

function compareVersionParts(left, right) {
  const leftParts = String(left || "").replace(/^v/i, "").split(".");
  const rightParts = String(right || "").replace(/^v/i, "").split(".");
  const length = Math.max(leftParts.length, rightParts.length);
  for (let index = 0; index < length; index += 1) {
    const leftPart = Number(leftParts[index] || 0);
    const rightPart = Number(rightParts[index] || 0);
    if (!Number.isInteger(leftPart) || !Number.isInteger(rightPart)) return 0;
    if (leftPart !== rightPart) return leftPart > rightPart ? 1 : -1;
  }
  return 0;
}

async function readBrowserSessionExtensionVersion(extensionRoot, fileSystem = fsPromises) {
  if (typeof fileSystem.readFile !== "function") return "";
  try {
    const manifest = JSON.parse(await fileSystem.readFile(path.join(extensionRoot, "manifest.json"), "utf8"));
    return typeof manifest?.version === "string" ? manifest.version.trim() : "";
  } catch (_error) {
    return "";
  }
}

async function installBrowserSessionExtension({ extension, fileSystem = fsPromises } = {}) {
  if (!extension?.source || !extension?.destination) throw new Error("浏览器会话代理安装缺少插件目录");
  if (typeof fileSystem.cp !== "function") {
    throw new Error("浏览器会话代理安装失败，当前运行时不支持复制内置插件");
  }
  const [sourceVersion, installedVersion] = await Promise.all([
    readBrowserSessionExtensionVersion(extension.source, fileSystem),
    readBrowserSessionExtensionVersion(extension.destination, fileSystem),
  ]);
  // 本机目录是唯一的已安装扩展来源。旧终端/旧安装包绝不能把新扩展降级。
  if (sourceVersion && installedVersion && compareVersionParts(installedVersion, sourceVersion) > 0) {
    return { action: "reused", sourceVersion, installedVersion };
  }
  await fileSystem.cp(extension.source, extension.destination, { recursive: true, force: true });
  return { action: "copied", sourceVersion, installedVersion };
}

function defaultBrowserSessionAgentRoot({
  localAppData = process.env.LOCALAPPDATA || process.env.APPDATA || os.homedir(),
} = {}) {
  return path.join(localAppData, "BrowserSessionAgent");
}

function browserSessionContainerConfigPath(agentRoot = defaultBrowserSessionAgentRoot()) {
  return path.join(agentRoot, "browser-session-containers.json");
}

function emptyBrowserSessionContainerConfig() {
  return { containers: [], pairings: {}, bindingIntents: {} };
}

async function repairBrowserSessionContainerConfig({
  agentRoot = defaultBrowserSessionAgentRoot(),
  fileSystem = fsPromises,
  now = () => new Date(),
} = {}) {
  const configPath = browserSessionContainerConfigPath(agentRoot);
  let serialized;
  try {
    serialized = await fileSystem.readFile(configPath, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") return { state: "missing", repaired: false };
    throw new Error(`浏览器容器本机配置无法读取（${error?.code || "I/O"}）`);
  }
  try {
    JSON.parse(serialized);
    return { state: "valid", repaired: false };
  } catch (_error) {
    const suffix = `${now().toISOString().replace(/[:.]/g, "-")}-${crypto.randomUUID().slice(0, 8)}`;
    const backupPath = `${configPath}.invalid-${suffix}.json`;
    const temporaryPath = `${configPath}.${process.pid}.${crypto.randomUUID()}.tmp`;
    try {
      await fileSystem.rename(configPath, backupPath);
      await fileSystem.writeFile(
        temporaryPath,
        `${JSON.stringify(emptyBrowserSessionContainerConfig(), null, 2)}\n`,
        "utf8"
      );
      await fileSystem.rename(temporaryPath, configPath);
    } catch (error) {
      await fileSystem.rm?.(temporaryPath, { force: true }).catch(() => {});
      throw new Error(`浏览器容器本机配置修复失败（${error?.code || "I/O"}）`);
    }
    return { state: "repaired", repaired: true, backupPath };
  }
}

function browserSessionNativeHostCommandScript() {
  return [
    "@echo off",
    "setlocal",
    "\"%~dp0node.exe\" \"%~dp0browser-session-native-host.js\"",
    "",
  ].join("\r\n");
}

function browserSessionNativeHostManifest({ commandPath }) {
  return {
    name: BROWSER_SESSION_NATIVE_HOST_NAME,
    description: BROWSER_SESSION_AGENT_NAME,
    path: commandPath,
    type: "stdio",
    allowed_origins: ["chrome-extension://" + BROWSER_SESSION_EXTENSION_ID + "/"],
  };
}

function buildBrowserSessionAgentInstallPlan({
  localAppData,
  packageRoot = __dirname,
  nodeExecutable = process.execPath,
} = {}) {
  const agentRoot = defaultBrowserSessionAgentRoot({ localAppData });
  const hostCommandPath = path.join(agentRoot, "browser-session-native-host.cmd");
  const nativeHostManifestPath = path.join(agentRoot, "browser-session-native-host.json");
  return {
    agentRoot,
    extension: {
      source: path.join(packageRoot, BROWSER_SESSION_EXTENSION_DIRECTORY),
      destination: path.join(agentRoot, BROWSER_SESSION_EXTENSION_DIRECTORY),
    },
    nativeHost: {
      name: BROWSER_SESSION_NATIVE_HOST_NAME,
      commandPath: hostCommandPath,
      manifestPath: nativeHostManifestPath,
      registries: [
        {
          hive: "HKCU",
          key: "Software\\Google\\Chrome\\NativeMessagingHosts\\" + BROWSER_SESSION_NATIVE_HOST_NAME,
          value: nativeHostManifestPath,
        },
        {
          hive: "HKCU",
          key: "Software\\Microsoft\\Edge\\NativeMessagingHosts\\" + BROWSER_SESSION_NATIVE_HOST_NAME,
          value: nativeHostManifestPath,
        },
      ],
    },
    files: [...BROWSER_SESSION_AGENT_FILES, ...BROWSER_SESSION_AGENT_METADATA_FILES].map((name) => ({
      name,
      source: name === "node.exe" ? nodeExecutable : path.join(packageRoot, name),
      destination: path.join(agentRoot, name),
    })),
  };
}

function runFile(file, args, { execFile = childProcess.execFile } = {}) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { windowsHide: true }, (error, stdout = "", stderr = "") => {
      if (error) {
        error.stdout = stdout;
        error.stderr = stderr;
        reject(error);
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

function isLockedRuntimeCopyError(error) {
  return error?.code === "EBUSY" || error?.code === "EPERM";
}

async function copyBrowserSessionAgentFile(file, fileSystem) {
  try {
    await fileSystem.copyFile(file.source, file.destination);
    return { name: file.name, reused: false };
  } catch (error) {
    if (file.name !== "node.exe" || !isLockedRuntimeCopyError(error) || typeof fileSystem.access !== "function") {
      throw error;
    }
    try {
      await fileSystem.access(file.destination);
    } catch {
      throw error;
    }
    return { name: file.name, reused: true };
  }
}

async function installBrowserSessionAgent({
  packageRoot = __dirname,
  localAppData,
  nodeExecutable = process.execPath,
  fileSystem = fsPromises,
  execFile = childProcess.execFile,
} = {}) {
  const plan = buildBrowserSessionAgentInstallPlan({ localAppData, packageRoot, nodeExecutable });
  await fileSystem.mkdir(plan.agentRoot, { recursive: true });
  const copiedFiles = [];
  for (const file of plan.files) {
    copiedFiles.push(await copyBrowserSessionAgentFile(file, fileSystem));
  }
  const extension = await installBrowserSessionExtension({ extension: plan.extension, fileSystem });
  await fileSystem.writeFile(
    plan.nativeHost.commandPath,
    browserSessionNativeHostCommandScript(),
    "utf8"
  );
  await fileSystem.writeFile(
    plan.nativeHost.manifestPath,
    JSON.stringify(browserSessionNativeHostManifest({ commandPath: plan.nativeHost.commandPath }), null, 2) + "\n",
    "utf8"
  );
  try {
    for (const registry of plan.nativeHost.registries) {
      await runFile(
        "reg.exe",
        [
          "add",
          registry.hive + "\\" + registry.key,
          "/ve",
          "/t",
          "REG_SZ",
          "/d",
          registry.value,
          "/f",
        ],
        { execFile }
      );
    }
  } catch (error) {
    throw new Error("浏览器会话代理安装失败，无法注册浏览器 Native Host：" + (error.message || "reg.exe 执行失败"));
  }
  return {
    name: BROWSER_SESSION_AGENT_NAME,
    agentRoot: plan.agentRoot,
    hostName: plan.nativeHost.name,
    extensionId: BROWSER_SESSION_EXTENSION_ID,
    extensionRoot: plan.extension.destination,
    extension,
    runtimeReused: copiedFiles.some((file) => file.name === "node.exe" && file.reused),
  };
}

// Terminal updates scripts only. Never copy Electron as node.exe or rewrite registration/data.
async function syncBrowserSessionAgentScripts({ packageRoot = __dirname,
  agentRoot = defaultBrowserSessionAgentRoot(), fileSystem = fsPromises } = {}) {
  const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
  try {
    const sources = await Promise.all(BROWSER_SESSION_AGENT_FILES.filter(name => name.endsWith('.js')).map(async name => ({
      name, source: path.join(packageRoot, name), destination: path.join(agentRoot, name),
      sha256: hash(await fileSystem.readFile(path.join(packageRoot, name))),
    })));
    const files = [];
    for (const file of sources) {
      let installedHash = null;
      try { installedHash = hash(await fileSystem.readFile(file.destination)); } catch (_) {}
      const changed = installedHash !== file.sha256;
      if (changed) await fileSystem.copyFile(file.source, file.destination);
      if (hash(await fileSystem.readFile(file.destination)) !== file.sha256) throw new Error('hash mismatch');
      files.push({ name: file.name, sha256: file.sha256, changed, verified: true });
    }
    return { files };
  } catch (_error) {
    const error = new Error('内置采集代理脚本同步或校验失败，请检查安装目录权限后重试');
    error.code = 'COLLECTOR_AGENT_SYNC_FAILED';
    throw error;
  }
}

async function startLegacyBrowserSessionAgent({
  agentRoot = defaultBrowserSessionAgentRoot(),
  port = 17891,
  now = () => new Date(),
  createLauncher = createBrowserSessionLauncher,
} = {}) {
  const startedAt = now().toISOString();
  const launcher = createLauncher({
    configPath: path.join(agentRoot, "browser-session-containers.json"),
    profileRoot: path.join(agentRoot, "profiles"),
    healthData: () => ({
      status: "ok",
      agent: { name: BROWSER_SESSION_AGENT_NAME, transport: "legacy_http" },
      startedAt,
    }),
  });
  const endpoint = await launcher.listen(port);
  return {
    name: BROWSER_SESSION_AGENT_NAME,
    endpoint,
    startedAt,
  };
}

function readOption(argv, option) {
  const index = argv.indexOf(option);
  return index >= 0 ? String(argv[index + 1] || "").trim() : "";
}

async function runCli(argv = process.argv.slice(2)) {
  if (argv.includes("--install")) {
    const result = await installBrowserSessionAgent({
      packageRoot: readOption(argv, "--package-root") || __dirname,
    });
    console.log(BROWSER_SESSION_AGENT_NAME + "已安装，插件会按需启动本机账号会话。");
    return result;
  }
  if (argv.includes("--repair-container-config")) {
    const result = await repairBrowserSessionContainerConfig();
    if (result.repaired) {
      console.log("浏览器容器本机配置已修复，旧配置已备份。请重新加载插件后重新登记会话。");
    } else if (result.state === "missing") {
      console.log("浏览器容器本机配置尚未创建，插件会在首次创建会话时自动生成。");
    } else {
      console.log("浏览器容器本机配置有效，无需修复。");
    }
    return result;
  }
  if (argv.includes("--legacy-http")) {
    const agent = await startLegacyBrowserSessionAgent({ port: parseCliPort(argv) });
    console.log(BROWSER_SESSION_AGENT_NAME + "旧版开发服务正在运行：http://" + agent.endpoint.host + ":" + agent.endpoint.port);
    return agent;
  }
  throw new Error("请通过插件使用浏览器会话代理，或使用 --install 安装。");
}

module.exports = {
  BROWSER_SESSION_AGENT_FILES,
  BROWSER_SESSION_AGENT_METADATA_FILES,
  BROWSER_SESSION_AGENT_NAME,
  BROWSER_SESSION_EXTENSION_ID,
  BROWSER_SESSION_EXTENSION_DIRECTORY,
  BROWSER_SESSION_NATIVE_HOST_NAME,
  compareVersionParts,
  browserSessionNativeHostCommandScript,
  browserSessionNativeHostManifest,
  buildBrowserSessionAgentInstallPlan,
  browserSessionContainerConfigPath,
  copyBrowserSessionAgentFile,
  defaultBrowserSessionAgentRoot,
  installBrowserSessionAgent,
  syncBrowserSessionAgentScripts,
  installBrowserSessionExtension,
  readBrowserSessionExtensionVersion,
  repairBrowserSessionContainerConfig,
  runCli,
  startLegacyBrowserSessionAgent,
};

if (require.main === module) {
  runCli().catch((error) => {
    console.error(error.message || "浏览器会话代理启动失败");
    process.exitCode = 1;
  });
}
