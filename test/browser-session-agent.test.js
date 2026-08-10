const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const {
  BROWSER_SESSION_AGENT_NAME,
  BROWSER_SESSION_EXTENSION_ID,
  BROWSER_SESSION_NATIVE_HOST_NAME,
  browserSessionNativeHostCommandScript,
  browserSessionNativeHostManifest,
  buildBrowserSessionAgentInstallPlan,
  installBrowserSessionExtension,
  installBrowserSessionAgent,
  repairBrowserSessionContainerConfig,
} = require("../scripts/browser-session-agent");

test("浏览器会话代理安装计划注册 Chrome Native Host 并保留受控本机目录", () => {
  const plan = buildBrowserSessionAgentInstallPlan({
    localAppData: "C:\\Users\\operator\\AppData\\Local",
    packageRoot: "D:\\release\\browser-session-agent",
    nodeExecutable: "D:\\release\\browser-session-agent\\node.exe",
  });

  assert.equal(BROWSER_SESSION_AGENT_NAME, "浏览器会话代理");
  assert.equal(BROWSER_SESSION_NATIVE_HOST_NAME, "com.jarvis.browser_session_agent");
  assert.equal(plan.agentRoot, "C:\\Users\\operator\\AppData\\Local\\BrowserSessionAgent");
  assert.equal(plan.files.length, 7);
  assert.equal(plan.files.at(-1).name, "VERSION.txt");
  assert.deepEqual(plan.extension, {
    source: path.join("D:\\release\\browser-session-agent", "extension"),
    destination: path.join("C:\\Users\\operator\\AppData\\Local\\BrowserSessionAgent", "extension"),
  });
  assert.equal(
    plan.nativeHost.manifestPath,
    path.join("C:\\Users\\operator\\AppData\\Local\\BrowserSessionAgent", "browser-session-native-host.json")
  );
  assert.deepEqual(
    plan.nativeHost.registries.map((registry) => registry.key),
    [
      "Software\\Google\\Chrome\\NativeMessagingHosts\\com.jarvis.browser_session_agent",
      "Software\\Microsoft\\Edge\\NativeMessagingHosts\\com.jarvis.browser_session_agent",
    ]
  );
});

test("Native Host manifest 仅允许稳定插件 ID 调用", () => {
  const manifest = browserSessionNativeHostManifest({
    commandPath: "C:\\Users\\operator\\AppData\\Local\\BrowserSessionAgent\\browser-session-native-host.cmd",
  });
  assert.equal(manifest.name, BROWSER_SESSION_NATIVE_HOST_NAME);
  assert.equal(manifest.type, "stdio");
  assert.deepEqual(manifest.allowed_origins, ["chrome-extension://" + BROWSER_SESSION_EXTENSION_ID + "/"]);
  assert.match(browserSessionNativeHostCommandScript(), /browser-session-native-host\.js/);
});

test("安装浏览器会话代理只写固定文件并注册 Native Host，不启动 HTTP 服务", async () => {
  const copied = [];
  const copiedExtensions = [];
  const writes = [];
  const commands = [];
  const result = await installBrowserSessionAgent({
    localAppData: "C:\\Users\\operator\\AppData\\Local",
    packageRoot: "D:\\release\\browser-session-agent",
    nodeExecutable: "D:\\release\\browser-session-agent\\node.exe",
    fileSystem: {
      async mkdir() {},
      async copyFile(source, destination) { copied.push({ source, destination }); },
      async cp(source, destination, options) { copiedExtensions.push({ source, destination, options }); },
      async writeFile(file, value) { writes.push({ file, value }); },
    },
    execFile(file, args, _options, callback) {
      commands.push({ file, args });
      callback(null, "", "");
    },
  });

  assert.equal(result.name, "浏览器会话代理");
  assert.equal(result.hostName, BROWSER_SESSION_NATIVE_HOST_NAME);
  assert.equal(result.extensionId, BROWSER_SESSION_EXTENSION_ID);
  assert.equal(result.extensionRoot, path.join("C:\\Users\\operator\\AppData\\Local\\BrowserSessionAgent", "extension"));
  assert.equal(copied.length, 7);
  assert.deepEqual(copiedExtensions, [{
    source: path.join("D:\\release\\browser-session-agent", "extension"),
    destination: path.join("C:\\Users\\operator\\AppData\\Local\\BrowserSessionAgent", "extension"),
    options: { recursive: true, force: true },
  }]);
  assert.equal(writes.length, 2);
  assert.match(writes[0].value, /browser-session-native-host\.js/);
  assert.match(writes[1].value, /chrome-extension:\/\/oikdmngndeilgcoajemmdhandikajcoo/);
  assert.equal(commands[0].file, "reg.exe");
  assert.equal(commands.length, 2);
  assert.deepEqual(commands[0].args.slice(0, 5), [
    "add",
    "HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\com.jarvis.browser_session_agent",
    "/ve",
    "/t",
    "REG_SZ",
  ]);
  assert.deepEqual(commands[1].args.slice(0, 5), [
    "add",
    "HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\com.jarvis.browser_session_agent",
    "/ve",
    "/t",
    "REG_SZ",
  ]);
});


test("安装更新遇到被占用的内置 Node 时复用现有运行时", async () => {
  const copied = [];
  const result = await installBrowserSessionAgent({
    localAppData: "C:\\Users\\operator\\AppData\\Local",
    packageRoot: "D:\\release\\browser-session-agent",
    nodeExecutable: "D:\\release\\browser-session-agent\\node.exe",
    fileSystem: {
      async mkdir() {},
      async copyFile(source, destination) {
        if (destination.endsWith("node.exe")) {
          const error = new Error("resource busy");
          error.code = "EBUSY";
          throw error;
        }
        copied.push({ source, destination });
      },
      async access(destination) {
        assert.match(destination, /BrowserSessionAgent\\node\.exe$/);
      },
      async writeFile() {},
      async cp() {},
    },
    execFile(_file, _args, _options, callback) { callback(null, "", ""); },
  });

  assert.equal(result.runtimeReused, true);
  assert.equal(copied.length, 6);
});

test("旧安装包不会用内置扩展降级本机已安装的新版本", async () => {
  const copiedExtensions = [];
  const result = await installBrowserSessionExtension({
    extension: { source: "D:\\old\\extension", destination: "C:\\agent\\extension" },
    fileSystem: {
      async readFile(file) {
        return file.startsWith("D:\\old")
          ? JSON.stringify({ version: "0.2.6" })
          : JSON.stringify({ version: "0.2.8" });
      },
      async cp(...args) { copiedExtensions.push(args); },
    },
  });
  assert.deepEqual(result, { action: "reused", sourceVersion: "0.2.6", installedVersion: "0.2.8" });
  assert.equal(copiedExtensions.length, 0);
});

test("修复容器配置会备份无效 JSON 并保留 Profile 目录", async () => {
  const agentRoot = await fs.mkdtemp(path.join(os.tmpdir(), "browser-session-agent-repair-"));
  const configPath = path.join(agentRoot, "browser-session-containers.json");
  const profilePath = path.join(agentRoot, "profiles", "container-water-pump", "marker.txt");
  await fs.mkdir(path.dirname(profilePath), { recursive: true });
  await fs.writeFile(profilePath, "keep-login-profile", "utf8");
  await fs.writeFile(configPath, "{ invalid", "utf8");

  try {
    const result = await repairBrowserSessionContainerConfig({
      agentRoot,
      now: () => new Date("2026-08-01T00:00:00.000Z"),
    });
    assert.equal(result.state, "repaired");
    assert.equal(result.repaired, true);
    assert.deepEqual(JSON.parse(await fs.readFile(configPath, "utf8")), {
      containers: [], pairings: {}, bindingIntents: {},
    });
    assert.equal(await fs.readFile(profilePath, "utf8"), "keep-login-profile");
    assert.equal(await fs.readFile(result.backupPath, "utf8"), "{ invalid");
  } finally {
    await fs.rm(agentRoot, { recursive: true, force: true });
  }
});
