const childProcess = require("node:child_process");
const fsPromises = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const {
  createBrowserSessionLauncher,
  parseCliPort,
} = require("./browser-session-launcher");

const BROWSER_SESSION_AGENT_NAME = "浏览器会话代理";
const BROWSER_SESSION_AGENT_TASK_NAME = "BrowserSessionAgent";
const BROWSER_SESSION_AGENT_FILES = [
  "node.exe",
  "browser-session-agent.js",
  "browser-session-launcher.js",
];

function defaultBrowserSessionAgentRoot({
  localAppData = process.env.LOCALAPPDATA || process.env.APPDATA || os.homedir(),
} = {}) {
  return path.join(localAppData, "BrowserSessionAgent");
}

function browserSessionAgentStartScript() {
  return [
    "@echo off",
    "setlocal",
    "\"%~dp0node.exe\" \"%~dp0browser-session-agent.js\" --run",
    "",
  ].join("\r\n");
}

function browserSessionAgentStartVbsScript() {
  return [
    "Set fso = CreateObject(\"Scripting.FileSystemObject\")",
    "Set shell = CreateObject(\"WScript.Shell\")",
    "scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)",
    "nodePath = fso.BuildPath(scriptDir, \"node.exe\")",
    "agentPath = fso.BuildPath(scriptDir, \"browser-session-agent.js\")",
    "shell.Run chr(34) & nodePath & chr(34) & \" \" & chr(34) & agentPath & chr(34) & \" --run\", 0, False",
    "Set shell = Nothing",
    "Set fso = Nothing",
    "",
  ].join("\r\n");
}

function buildBrowserSessionAgentInstallPlan({
  localAppData,
  packageRoot = __dirname,
  nodeExecutable = process.execPath,
} = {}) {
  const agentRoot = defaultBrowserSessionAgentRoot({ localAppData });
  const startScriptPath = path.join(agentRoot, "start-browser-session-agent.vbs");
  return {
    agentRoot,
    startScriptPath,
    files: BROWSER_SESSION_AGENT_FILES.map((name) => ({
      source: name === "node.exe" ? nodeExecutable : path.join(packageRoot, name),
      destination: path.join(agentRoot, name),
    })),
    startup: {
      name: BROWSER_SESSION_AGENT_TASK_NAME,
      registry: {
        hive: "HKCU",
        key: "Software\\Microsoft\\Windows\\CurrentVersion\\Run",
        value: startScriptPath,
      },
    },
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

async function installBrowserSessionAgent({
  packageRoot = __dirname,
  localAppData,
  nodeExecutable = process.execPath,
  fileSystem = fsPromises,
  execFile = childProcess.execFile,
  spawnProcess = childProcess.spawn,
} = {}) {
  const plan = buildBrowserSessionAgentInstallPlan({ localAppData, packageRoot, nodeExecutable });
  await fileSystem.mkdir(plan.agentRoot, { recursive: true });
  for (const file of plan.files) {
    await fileSystem.copyFile(file.source, file.destination);
  }
  await fileSystem.writeFile(plan.startScriptPath, browserSessionAgentStartVbsScript(), "utf8");
  await fileSystem.writeFile(
    path.join(plan.agentRoot, "start-browser-session-agent.cmd"),
    browserSessionAgentStartScript(),
    "utf8"
  );
  try {
    await runFile(
      "reg.exe",
      [
        "add",
        `${plan.startup.registry.hive}\\${plan.startup.registry.key}`,
        "/v",
        plan.startup.name,
        "/t",
        "REG_SZ",
        "/d",
        plan.startScriptPath,
        "/f",
      ],
      { execFile }
    );
  } catch (error) {
    throw new Error(`浏览器会话代理安装失败，无法创建登录启动项：${error.message || "reg.exe 执行失败"}`);
  }
  const processHandle = spawnProcess(
    path.join(plan.agentRoot, "node.exe"),
    [path.join(plan.agentRoot, "browser-session-agent.js"), "--run"],
    {
      cwd: plan.agentRoot,
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    }
  );
  processHandle?.unref?.();
  return {
    name: BROWSER_SESSION_AGENT_NAME,
    agentRoot: plan.agentRoot,
    startupName: plan.startup.name,
  };
}

async function startBrowserSessionAgent({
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
      agent: { name: BROWSER_SESSION_AGENT_NAME },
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
    console.log(`${BROWSER_SESSION_AGENT_NAME}已安装，登录后会自动启动。`);
    return result;
  }
  const agent = await startBrowserSessionAgent({ port: parseCliPort(argv) });
  console.log(`${BROWSER_SESSION_AGENT_NAME}正在运行：http://${agent.endpoint.host}:${agent.endpoint.port}`);
  return agent;
}

module.exports = {
  BROWSER_SESSION_AGENT_FILES,
  BROWSER_SESSION_AGENT_NAME,
  BROWSER_SESSION_AGENT_TASK_NAME,
  browserSessionAgentStartScript,
  browserSessionAgentStartVbsScript,
  buildBrowserSessionAgentInstallPlan,
  defaultBrowserSessionAgentRoot,
  installBrowserSessionAgent,
  runCli,
  startBrowserSessionAgent,
};

if (require.main === module) {
  runCli().catch((error) => {
    console.error(error.message || "浏览器会话代理启动失败");
    process.exitCode = 1;
  });
}
