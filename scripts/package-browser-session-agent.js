const fsPromises = require("node:fs/promises");
const path = require("node:path");

const {
  BROWSER_SESSION_AGENT_FILES,
  BROWSER_SESSION_EXTENSION_DIRECTORY,
} = require("./browser-session-agent");

const BROWSER_SESSION_AGENT_PACKAGE_VERSION = "3.6.10";

const LEGACY_BROWSER_SESSION_AGENT_ARTIFACTS = [
  "start-browser-session-agent.cmd",
  "stop-browser-session-agent.cmd",
  "install-browser-session-agent.vbs",
];

function browserSessionAgentInstallerScript() {
  return [
    "@echo off",
    "chcp 65001 >nul",
    "setlocal",
    "echo 正在更新浏览器会话代理...",
    "\"%~dp0node.exe\" \"%~dp0browser-session-agent.js\" --install --package-root \"%~dp0.\"",
    "if errorlevel 1 (",
    "  echo.",
    "  echo 更新失败，请保留此窗口并联系管理员。",
    "  pause",
    "  exit /b 1",
    ")",
    "echo.",
    "echo 更新成功。请关闭已打开的独立会话窗口，再从插件重新打开。",
    "pause",
    "",
  ].join("\r\n");
}

function browserSessionAgentUninstallScript() {
  return [
    "@echo off",
    "setlocal",
    "reg delete \"HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\com.jarvis.browser_session_agent\" /f >nul 2>&1",
    "reg delete \"HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\com.jarvis.browser_session_agent\" /f >nul 2>&1",
    "reg delete \"HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\" /v BrowserSessionAgent /f >nul 2>&1",
    "echo 浏览器会话代理已取消注册。",
    "echo 已有账号会话和登录态保留在 %LOCALAPPDATA%\\BrowserSessionAgent\\profiles。",
    "pause",
    "",
  ].join("\r\n");
}

function browserSessionAgentRepairConfigScript() {
  return [
    "@echo off",
    "chcp 65001 >nul",
    "setlocal",
    "echo 正在诊断浏览器容器本机配置...",
    "\"%~dp0node.exe\" \"%~dp0browser-session-agent.js\" --repair-container-config",
    "if errorlevel 1 (",
    "  echo.",
    "  echo 修复失败，请保留此窗口并联系管理员。",
    "  pause",
    "  exit /b 1",
    ")",
    "echo.",
    "echo 完成后请在 Edge 扩展管理页重新加载页面采集执行器。",
    "pause",
    "",
  ].join("\r\n");
}

function browserSessionAgentReadme() {
  return [
    "浏览器会话代理",
    "",
    "1. 默认 Chrome 需要加载页面采集插件，加载时选择本包解压后的 extension/ 目录；独立账号会话由代理通过 Microsoft Edge 自动加载内置插件。",
    "2. 双击 install-browser-session-agent.cmd 完成一次安装。",
    "3. 打开罗盘、千川或抖店页面右侧的数据连接抽屉，先添加“平台 + 直播间 + 账号”。",
    "4. 新建独立会话后，点击“打开会话”。首次打开会先进入抖店同行采集初始化页，并把插件身份写入这个独立 Profile。",
    "5. 登录正确抖店账号后，插件会自动确认账号会话；再选择访问账号并绑定为同行采集会话。",
    "6. 同行采集请在空的独立抖店会话中完成登录后，在插件“账号会话”中绑定抖店访问账号；达人和企业会由工作台自动打开不同查询页面。",
    "",
    "默认浏览器就是当前 Chrome；独立账号会话只保存独立 Chrome Profile 的登录态。",
    "一个会话最多一个罗盘连接，可有多个千川连接；抖店不能与罗盘或千川共用会话。",
    "每台电脑只需在工作台授权一次；同一电脑上的其他浏览器和 Profile 自动继承授权。",
    "首次安装后请让运营进入“电脑授权”页面处理待授权电脑。",
    "独立会话可在插件中删除，删除会清理该会话的本机登录态。若提示会话正在使用，请先关闭对应 Chrome 窗口。",
    "更新：先重新加载默认浏览器中的页面采集插件，再运行最新安装包的 install-browser-session-agent.cmd。已有独立 Profile 和登录态不会被清理。",
    "若插件提示“浏览器容器本机配置无法读取”，请双击 repair-browser-session-config.cmd。异常配置会先备份；独立 Profile 和登录态不会被删除，但需要重新登记容器。",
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
  extensionSourceRoot = path.join(__dirname, "..", "extensions", "qianchuan-material-capture"),
  fileSystem = fsPromises,
} = {}) {
  await fileSystem.mkdir(outputRoot, { recursive: true });
  await removeLegacyBrowserSessionAgentArtifacts(outputRoot, fileSystem);
  for (const name of BROWSER_SESSION_AGENT_FILES) {
    const source = name === "node.exe" ? runtimePath : path.join(sourceRoot, name);
    await fileSystem.copyFile(source, path.join(outputRoot, name));
  }
  const extensionOutputRoot = path.join(outputRoot, BROWSER_SESSION_EXTENSION_DIRECTORY);
  if (typeof fileSystem.cp !== "function") {
    throw new Error("当前运行时不支持打包内置插件");
  }
  await fileSystem.rm(extensionOutputRoot, { recursive: true, force: true });
  await fileSystem.cp(extensionSourceRoot, extensionOutputRoot, { recursive: true, force: true });
  await fileSystem.writeFile(
    path.join(outputRoot, "install-browser-session-agent.cmd"),
    browserSessionAgentInstallerScript(),
    "utf8"
  );
  await fileSystem.writeFile(
    path.join(outputRoot, "repair-browser-session-config.cmd"),
    browserSessionAgentRepairConfigScript(),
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
  await fileSystem.writeFile(
    path.join(outputRoot, "VERSION.txt"),
    BROWSER_SESSION_AGENT_PACKAGE_VERSION + "\n",
    "utf8"
  );
  return { outputRoot, version: BROWSER_SESSION_AGENT_PACKAGE_VERSION };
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
  BROWSER_SESSION_AGENT_PACKAGE_VERSION,
  browserSessionAgentInstallerScript,
  browserSessionAgentReadme,
  browserSessionAgentRepairConfigScript,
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
