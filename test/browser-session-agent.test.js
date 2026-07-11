const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");

const {
  BROWSER_SESSION_AGENT_NAME,
  buildBrowserSessionAgentInstallPlan,
  startBrowserSessionAgent,
  installBrowserSessionAgent,
} = require("../scripts/browser-session-agent");

test("浏览器会话代理安装计划将运行时和脚本放入当前用户目录并在登录后启动", () => {
  const plan = buildBrowserSessionAgentInstallPlan({
    localAppData: "C:\\Users\\operator\\AppData\\Local",
    packageRoot: "D:\\release\\browser-session-agent",
    nodeExecutable: "D:\\release\\browser-session-agent\\node.exe",
  });

  assert.equal(BROWSER_SESSION_AGENT_NAME, "浏览器会话代理");
  assert.equal(plan.agentRoot, "C:\\Users\\operator\\AppData\\Local\\BrowserSessionAgent");
  assert.deepEqual(plan.files, [
    {
      source: "D:\\release\\browser-session-agent\\node.exe",
      destination: "C:\\Users\\operator\\AppData\\Local\\BrowserSessionAgent\\node.exe",
    },
    {
      source: "D:\\release\\browser-session-agent\\browser-session-agent.js",
      destination: "C:\\Users\\operator\\AppData\\Local\\BrowserSessionAgent\\browser-session-agent.js",
    },
    {
      source: "D:\\release\\browser-session-agent\\browser-session-launcher.js",
      destination: "C:\\Users\\operator\\AppData\\Local\\BrowserSessionAgent\\browser-session-launcher.js",
    },
  ]);
  assert.equal(plan.startup.name, "BrowserSessionAgent");
  assert.equal(plan.startup.registry.hive, "HKCU");
  assert.equal(plan.startup.registry.key, "Software\\Microsoft\\Windows\\CurrentVersion\\Run");
  assert.match(plan.startScriptPath, /start-browser-session-agent\.vbs/);
});

test("浏览器会话代理启动时为容器服务提供代理身份和受控本机目录", async () => {
  let launcherOptions = null;
  const agent = await startBrowserSessionAgent({
    agentRoot: "C:\\Users\\operator\\AppData\\Local\\BrowserSessionAgent",
    port: 17891,
    now: () => new Date("2026-07-11T12:00:00.000Z"),
    createLauncher(options) {
      launcherOptions = options;
      return {
        async listen(port) {
          return { host: "127.0.0.1", port };
        },
      };
    },
  });

  assert.deepEqual(agent, {
    name: "浏览器会话代理",
    endpoint: { host: "127.0.0.1", port: 17891 },
    startedAt: "2026-07-11T12:00:00.000Z",
  });
  assert.equal(
    launcherOptions.configPath,
    path.join("C:\\Users\\operator\\AppData\\Local\\BrowserSessionAgent", "browser-session-containers.json")
  );
  assert.equal(
    launcherOptions.profileRoot,
    path.join("C:\\Users\\operator\\AppData\\Local\\BrowserSessionAgent", "profiles")
  );
  assert.deepEqual(launcherOptions.healthData(), {
    status: "ok",
    agent: { name: "浏览器会话代理" },
    startedAt: "2026-07-11T12:00:00.000Z",
  });
});

test("安装浏览器会话代理只写固定文件、创建登录启动项并立即启动", async () => {
  const copied = [];
  const writes = [];
  const commands = [];
  const spawned = [];
  const result = await installBrowserSessionAgent({
    localAppData: "C:\\Users\\operator\\AppData\\Local",
    packageRoot: "D:\\release\\browser-session-agent",
    nodeExecutable: "D:\\release\\browser-session-agent\\node.exe",
    fileSystem: {
      async mkdir() {},
      async copyFile(source, destination) { copied.push({ source, destination }); },
      async writeFile(file, value) { writes.push({ file, value }); },
    },
    execFile(file, args, _options, callback) {
      commands.push({ file, args });
      callback(null, "", "");
    },
    spawnProcess(file, args, options) {
      spawned.push({ file, args, options });
      return { unref() {} };
    },
  });

  assert.equal(result.name, "浏览器会话代理");
  assert.equal(result.startupName, "BrowserSessionAgent");
  assert.equal(copied.length, 3);
  assert.match(writes[0].value, /node\.exe/);
  assert.equal(commands[0].file, "reg.exe");
  assert.deepEqual(commands[0].args.slice(0, 4), ["add", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "/v", "BrowserSessionAgent"]);
  assert.match(spawned[0].file, /node\.exe$/);
  assert.deepEqual(spawned[0].args, ["C:\\Users\\operator\\AppData\\Local\\BrowserSessionAgent\\browser-session-agent.js", "--run"]);
  assert.equal(spawned[0].options.cwd, "C:\\Users\\operator\\AppData\\Local\\BrowserSessionAgent");
  assert.equal(spawned[0].options.windowsHide, true);
  assert.equal(spawned[0].options.detached, true);
});