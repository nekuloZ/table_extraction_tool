const fsPromises = require("node:fs/promises");
const path = require("node:path");

const {
  BROWSER_SESSION_AGENT_FILES,
  browserSessionAgentStartScript,
} = require("./browser-session-agent");

function browserSessionAgentInstallerScript() {
  return [
    "@echo off",
    "setlocal",
    "\"%~dp0node.exe\" \"%~dp0browser-session-agent.js\" --install --package-root \"%~dp0.\"",
    "if errorlevel 1 pause",
    "",
  ].join("\r\n");
}

function browserSessionAgentSilentInstallerScript() {
  return [
    "Set fso = CreateObject(\"Scripting.FileSystemObject\")",
    "Set shell = CreateObject(\"WScript.Shell\")",
    "scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)",
    "nodePath = fso.BuildPath(scriptDir, \"node.exe\")",
    "agentPath = fso.BuildPath(scriptDir, \"browser-session-agent.js\")",
    "shell.Run chr(34) & nodePath & chr(34) & \" \" & chr(34) & agentPath & chr(34) & \" --install --package-root \" & chr(34) & scriptDir & chr(34), 0, True",
    "Set shell = Nothing",
    "Set fso = Nothing",
    "",
  ].join("\r\n");
}

function browserSessionAgentStopScript() {
  return [
    "@echo off",
    "setlocal",
    "for /f \"tokens=5\" %%a in ('netstat -ano ^| findstr :17891') do taskkill /PID %%a /F",
    "echo 浏览器会话代理已停止（如正在运行）。",
    "pause",
    "",
  ].join("\r\n");
}

function browserSessionAgentUninstallScript() {
  return [
    "@echo off",
    "setlocal",
    "for /f \"tokens=5\" %%a in ('netstat -ano ^| findstr :17891') do taskkill /PID %%a /F",
    "reg delete \"HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\" /v BrowserSessionAgent /f >nul 2>&1",
    "echo 浏览器会话代理已停止并取消开机自启。",
    "echo 如需完全删除，请手动移除 %LOCALAPPDATA%\\BrowserSessionAgent 目录。",
    "pause",
    "",
  ].join("\r\n");
}

async function createBrowserSessionAgentBundle({
  outputRoot = path.join(__dirname, "..", "dist", "browser-session-agent"),
  sourceRoot = __dirname,
  runtimePath = process.execPath,
  fileSystem = fsPromises,
} = {}) {
  await fileSystem.mkdir(outputRoot, { recursive: true });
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
    path.join(outputRoot, "start-browser-session-agent.cmd"),
    browserSessionAgentStartScript(),
    "utf8"
  );
  await fileSystem.writeFile(
    path.join(outputRoot, "install-browser-session-agent.vbs"),
    browserSessionAgentSilentInstallerScript(),
    "utf8"
  );
  await fileSystem.writeFile(
    path.join(outputRoot, "stop-browser-session-agent.cmd"),
    browserSessionAgentStopScript(),
    "utf8"
  );
  await fileSystem.writeFile(
    path.join(outputRoot, "uninstall-browser-session-agent.cmd"),
    browserSessionAgentUninstallScript(),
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
  console.log(`浏览器会话代理安装包已生成：${bundle.outputRoot}`);
  return bundle;
}

module.exports = {
  browserSessionAgentInstallerScript,
  browserSessionAgentSilentInstallerScript,
  browserSessionAgentStopScript,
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
