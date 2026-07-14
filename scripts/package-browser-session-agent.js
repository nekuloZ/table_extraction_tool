const fsPromises = require("node:fs/promises");
const path = require("node:path");

const {
  BROWSER_SESSION_AGENT_FILES,
} = require("./browser-session-agent");

const LEGACY_BROWSER_SESSION_AGENT_ARTIFACTS = [
  "start-browser-session-agent.cmd",
  "stop-browser-session-agent.cmd",
  "install-browser-session-agent.vbs",
];

function browserSessionAgentInstallerScript() {
  return [
    "@echo off",
    "setlocal",
    "\"%~dp0node.exe\" \"%~dp0browser-session-agent.js\" --install --package-root \"%~dp0.\"",
    "if errorlevel 1 pause",
    "",
  ].join("\r\n");
}

function browserSessionAgentUninstallScript() {
  return [
    "@echo off",
    "setlocal",
    "reg delete \"HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\com.jarvis.browser_session_agent\" /f >nul 2>&1",
    "reg delete \"HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\" /v BrowserSessionAgent /f >nul 2>&1",
    "echo 浏览器会话代理已取消注册。",
    "echo 已有账号会话和登录态保留在 %LOCALAPPDATA%\\BrowserSessionAgent\\profiles。",
    "pause",
    "",
  ].join("\r\n");
}

function browserSessionAgentReadme() {
  return [
    "浏览器会话代理",
    "",
    "1. 在 Chrome 中加载页面采集插件。",
    "2. 双击 install-browser-session-agent.cmd 完成一次安装。",
    "3. 打开插件设置中的“账号会话”，新建水泵大号、小号等独立会话。",
    "4. 新窗口中登录罗盘、千川或 buyin；Cookie 和浏览器目录只保留在本机。",
    "",
    "每个独立 Chrome 会话需要加载一次页面采集插件，随后在插件中选择对应账号会话。",
    "默认共享浏览器固定保留；独立会话可在插件中删除，删除会清理该会话的本机登录态。",
    "若提示会话正在使用，请先关闭该独立 Chrome 窗口再删除。",
    "",
  ].join("\r\n");
}

async function removeLegacyBrowserSessionAgentArtifacts(outputRoot, fileSystem) {
  if (typeof fileSystem.unlink !== "function") return;
  for (const name of LEGACY_BROWSER_SESSION_AGENT_ARTIFACTS) {
    try {
      await fileSystem.unlink(path.join(outputRoot, name));
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
  }
}

async function createBrowserSessionAgentBundle({
  outputRoot = path.join(__dirname, "..", "dist", "browser-session-agent"),
  sourceRoot = __dirname,
  runtimePath = process.execPath,
  fileSystem = fsPromises,
} = {}) {
  await fileSystem.mkdir(outputRoot, { recursive: true });
  await removeLegacyBrowserSessionAgentArtifacts(outputRoot, fileSystem);
  for (const name of BROWSER_SESSION_AGENT_FILES) {
    const source = name === "node.exe" ? runtimePath : path.join(sourceRoot, name);
    await fileSystem.copyFile(source, path.join(outputRoot, name));
  }
  await fileSystem.writeFile(
    path.join(outputRoot, "install-browser-session-agent.cmd"),
    browserSessionAgentInstallerScript(),
    "utf8"
  );
  await fileSystem.writeFile(
    path.join(outputRoot, "uninstall-browser-session-agent.cmd"),
    browserSessionAgentUninstallScript(),
    "utf8"
  );
  await fileSystem.writeFile(
    path.join(outputRoot, "README.txt"),
    browserSessionAgentReadme(),
    "utf8"
  );
  return { outputRoot };
}

function readOption(argv, option) {
  const index = argv.indexOf(option);
  return index >= 0 ? String(argv[index + 1] || "").trim() : "";
}

async function runCli(argv = process.argv.slice(2)) {
  const outputRoot = readOption(argv, "--output") || path.join(__dirname, "..", "dist", "browser-session-agent");
  const bundle = await createBrowserSessionAgentBundle({ outputRoot });
  console.log("浏览器会话代理安装包已生成：" + bundle.outputRoot);
  return bundle;
}

module.exports = {
  browserSessionAgentInstallerScript,
  browserSessionAgentReadme,
  browserSessionAgentUninstallScript,
  createBrowserSessionAgentBundle,
  runCli,
};

if (require.main === module) {
  runCli().catch((error) => {
    console.error(error.message || "浏览器会话代理打包失败");
    process.exitCode = 1;
  });
}
