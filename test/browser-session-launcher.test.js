const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const test = require("node:test");
const path = require("node:path");

const {
  buildChromeLaunchArgs,
  createBrowserSessionLauncher,
  createBrowserSessionContainerConfig,
  isAllowedBrowserSessionUrl,
  resolveBrowserSessionExtensionRoot,
  withTerminalSessionBootstrapUrl,
} = require("../scripts/browser-session-launcher");

test("安装版终端优先使用 resources 外置扩展目录，避免把 app.asar 当作扩展目录", () => {
  const resourcesPath = path.join("C:", "Program Files", "直播工作台采集终端", "resources");
  const resolved = resolveBrowserSessionExtensionRoot({
    moduleDir: path.join(resourcesPath, "app.asar", "scripts"),
    resourcesPath,
    existsSync(candidate) {
      return candidate === path.join(resourcesPath, "extension", "manifest.json");
    },
  });

  assert.equal(resolved, path.join(resourcesPath, "extension"));
});

test("终端优先使用本机已安装的扩展，避免旧终端资源覆盖新插件", () => {
  const localAppData = "C:\\Users\\operator\\AppData\\Local";
  const installed = path.join(localAppData, "BrowserSessionAgent", "extension", "manifest.json");
  const resolved = resolveBrowserSessionExtensionRoot({
    moduleDir: "D:\\collector\\resources\\app.asar\\scripts",
    resourcesPath: "D:\\collector\\resources",
    localAppData,
    existsSync(candidate) { return candidate === installed; },
  });
  assert.equal(resolved, path.dirname(installed));
});

test("独立容器只由容器 ID 派生受控 user-data-dir", () => {
  const container = createBrowserSessionContainerConfig(
    {
      id: "container-compass-big",
      label: " 罗盘大号 ",
      mode: "isolated",
      userDataDir: "C:\\unsafe\\profile",
    },
    { profileRoot: "C:\\jarvis\\browser-sessions" }
  );

  assert.deepEqual(container, {
    id: "container-compass-big",
    label: "罗盘大号",
    mode: "isolated",
    userDataDir: path.join("C:\\jarvis\\browser-sessions", "container-compass-big"),
  });
});

test("本机启动器只允许打开工作台、罗盘、千川、抖店与 buyin 页面", () => {
  assert.equal(
    isAllowedBrowserSessionUrl("https://compass.jinritemai.com/screen/live/talent?live_room_id=1"),
    true
  );
  assert.equal(isAllowedBrowserSessionUrl("https://qianchuan.jinritemai.com/board-next"), true);
  assert.equal(isAllowedBrowserSessionUrl("https://buyin.jinritemai.com/dashboard/servicehall"), true);
  assert.equal(isAllowedBrowserSessionUrl("https://fxg.jinritemai.com/"), true);
  assert.equal(isAllowedBrowserSessionUrl("http://159.75.92.235:27890/live-data"), true);
  assert.equal(isAllowedBrowserSessionUrl("http://127.0.0.1:27890/browser-session-pair"), true);
  assert.equal(isAllowedBrowserSessionUrl("http://localhost:27890/browser-session-pair"), true);
  assert.equal(isAllowedBrowserSessionUrl("http://127.0.0.1:27910/browser-session-pair"), true);
  assert.equal(isAllowedBrowserSessionUrl("http://localhost:27910/browser-session-pair"), false);
  assert.equal(isAllowedBrowserSessionUrl("https://example.com/?next=compass.jinritemai.com"), false);
  assert.equal(isAllowedBrowserSessionUrl("http://localhost:5173/browser-session-pair"), false);
  assert.equal(isAllowedBrowserSessionUrl("file:///C:/Users/nekulo/private.txt"), false);
});

test("启动参数只携带受控 profile 与白名单地址", () => {
  const args = buildChromeLaunchArgs({
    userDataDir: "C:\\jarvis\\browser-sessions\\container-compass-big",
    extensionPath: "C:/jarvis/agent/extension",
    url: "https://compass.jinritemai.com/screen/live/talent?live_room_id=1",
  });

  assert.deepEqual(args, [
    "--new-window",
    "--user-data-dir=C:\\jarvis\\browser-sessions\\container-compass-big",
    "--profile-directory=Default",
    "--no-first-run",
    "--disable-extensions-except=C:/jarvis/agent/extension",
    "--load-extension=C:/jarvis/agent/extension",
    "https://compass.jinritemai.com/screen/live/talent?live_room_id=1",
  ]);
  assert.throws(
    () =>
      buildChromeLaunchArgs({
        userDataDir: "C:\\jarvis\\browser-sessions\\container-compass-big",
        url: "https://example.com/",
      }),
    /白名单/
  );
});

test("终端抖店会话启动时只在白名单页面携带本机容器标记", () => {
  const target = new URL(withTerminalSessionBootstrapUrl(
    "https://buyin.jinritemai.com/dashboard/servicehall/daren-square?from=terminal",
    "terminal-doudian-1"
  ));
  assert.equal(target.hostname, "buyin.jinritemai.com");
  assert.equal(target.searchParams.get("from"), "terminal");
  assert.equal(target.searchParams.get("__jarvis_terminal_session"), "1");
  assert.equal(target.searchParams.get("__jarvis_container_id"), "terminal-doudian-1");
  assert.throws(
    () => withTerminalSessionBootstrapUrl("https://example.com/", "terminal-doudian-1"),
    /白名单/
  );
});

test("本机启动器登记容器并用独立 profile 打开白名单页面", async () => {
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-browser-session-"));
  const launches = [];
  const launcher = createBrowserSessionLauncher({
    configPath: path.join(temporaryRoot, "containers.json"),
    profileRoot: path.join(temporaryRoot, "profiles"),
    chromePath: "C:\\Chrome\\chrome.exe",
    isolatedBrowserPath: "C:/Edge/msedge.exe",
    extensionPath: "C:/BrowserSessionAgent/extension",
    spawnProcess(executable, args) {
      launches.push({ executable, args });
      return { unref() {} };
    },
  });

  try {
    const created = await launcher.createContainer({
      id: "container-compass-small",
      label: "罗盘小号",
    });
    assert.deepEqual(created, {
      id: "container-compass-small",
      label: "罗盘小号",
      mode: "isolated",
    });
    assert.deepEqual(await launcher.listContainers(), [created]);
    const profileRoot = path.join(temporaryRoot, "profiles", "container-compass-small");
    const preferences = JSON.parse(
      await fs.readFile(path.join(profileRoot, "Default", "Preferences"), "utf8")
    );
    const localState = JSON.parse(
      await fs.readFile(path.join(profileRoot, "Local State"), "utf8")
    );
    assert.equal(preferences.profile.name, "罗盘小号");
    assert.equal(localState.profile.info_cache.Default.name, "罗盘小号");
    assert.equal(localState.profile.info_cache.Default.is_using_default_name, false);

    const result = await launcher.openContainer({
      containerId: "container-compass-small",
      url: "https://compass.jinritemai.com/screen/live/talent?live_room_id=1",
      background: true,
    });
    assert.deepEqual(result.container, created);
    assert.equal(result.background, true);
    assert.deepEqual(launches, [
      {
        executable: "C:/Edge/msedge.exe",
        args: [
          "--new-window",
          "--start-minimized",
          `--user-data-dir=${path.join(temporaryRoot, "profiles", "container-compass-small")}`,
          "--profile-directory=Default",
          "--no-first-run",
          "--disable-extensions-except=C:/BrowserSessionAgent/extension",
          "--load-extension=C:/BrowserSessionAgent/extension",
          "https://compass.jinritemai.com/screen/live/talent?live_room_id=1",
        ],
      },
    ]);
    assert.equal(JSON.stringify(result).includes("userDataDir"), false);
  } finally {
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
});

test("扩展升级时仅重启当前独立 Profile，使 Chromium 重新加载解压扩展", async () => {
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-browser-session-extension-refresh-"));
  const calls = [];
  const launcher = createBrowserSessionLauncher({
    configPath: path.join(temporaryRoot, "containers.json"),
    profileRoot: path.join(temporaryRoot, "profiles"),
    isolatedBrowserPath: "C:/Edge/msedge.exe",
    platform: "win32",
    delay: async () => {},
    execFile(file, args, _options, callback) {
      calls.push({ file, args });
      if (file === "powershell.exe") return callback(null, "2468\n", "");
      return callback(null, "", "");
    },
    spawnProcess() {
      return { unref() {} };
    },
  });

  try {
    await launcher.createContainer({ id: "container-extension-refresh", label: "扩展刷新会话" });
    const opened = await launcher.openContainer({
      containerId: "container-extension-refresh",
      url: "https://buyin.jinritemai.com/dashboard/servicehall/daren-square",
      refreshExtension: true,
    });
    assert.equal(opened.extensionRefreshed, true);
    assert.deepEqual(calls.find((call) => call.file === "taskkill.exe")?.args, ["/PID", "2468", "/T", "/F"]);
  } finally {
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
});

test("终端打开独立会话时把容器身份交给该 Profile 内的插件", async () => {
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-terminal-session-bootstrap-"));
  const launches = [];
  const launcher = createBrowserSessionLauncher({
    configPath: path.join(temporaryRoot, "containers.json"),
    profileRoot: path.join(temporaryRoot, "profiles"),
    isolatedBrowserPath: "C:/Edge/msedge.exe",
    extensionPath: "C:/BrowserSessionAgent/extension",
    spawnProcess(_executable, args) {
      launches.push(args);
      return { unref() {} };
    },
  });
  try {
    await launcher.createContainer({ id: "terminal-doudian-1", label: "抖店会话 1" });
    await launcher.openContainer({
      containerId: "terminal-doudian-1",
      url: "https://buyin.jinritemai.com/dashboard/servicehall/daren-square",
      terminalSessionBootstrap: true,
    });
    const target = new URL(launches[0].at(-1));
    assert.equal(target.searchParams.get("__jarvis_terminal_session"), "1");
    assert.equal(target.searchParams.get("__jarvis_container_id"), "terminal-doudian-1");
  } finally {
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
});

test("容器配置以临时文件原子替换，避免插件读到半截 JSON", async () => {
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-browser-session-atomic-"));
  const configPath = path.join(temporaryRoot, "containers.json");
  const writes = [];
  const renames = [];
  const fileSystem = {
    ...fs,
    async writeFile(filePath, contents, encoding) {
      writes.push(String(filePath));
      return fs.writeFile(filePath, contents, encoding);
    },
    async rename(fromPath, toPath) {
      renames.push({ fromPath: String(fromPath), toPath: String(toPath) });
      return fs.rename(fromPath, toPath);
    },
  };
  const launcher = createBrowserSessionLauncher({
    configPath,
    profileRoot: path.join(temporaryRoot, "profiles"),
    fileSystem,
  });

  try {
    await launcher.createContainer({ id: "container-atomic", label: "原子会话" });
    const temporaryWrite = writes.find((filePath) => filePath.startsWith(`${configPath}.`) && filePath.endsWith(".tmp"));
    assert.ok(temporaryWrite);
    assert.deepEqual(renames.find((item) => item.toPath === configPath), {
      fromPath: temporaryWrite,
      toPath: configPath,
    });
    const saved = JSON.parse(await fs.readFile(configPath, "utf8"));
    assert.equal(saved.containers[0].id, "container-atomic");
  } finally {
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
});

test("容器配置短暂读到不完整 JSON 时只重试有限次数", async () => {
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-browser-session-read-retry-"));
  const configPath = path.join(temporaryRoot, "containers.json");
  await fs.writeFile(configPath, JSON.stringify({ containers: [] }), "utf8");
  let configReads = 0;
  let retryCount = 0;
  const fileSystem = {
    ...fs,
    async readFile(filePath, encoding) {
      if (String(filePath) === configPath && configReads++ === 0) {
        throw new SyntaxError("Unexpected end of JSON input");
      }
      return fs.readFile(filePath, encoding);
    },
  };
  const launcher = createBrowserSessionLauncher({
    configPath,
    profileRoot: path.join(temporaryRoot, "profiles"),
    fileSystem,
    delay: async () => { retryCount += 1; },
  });

  try {
    assert.deepEqual(await launcher.listContainers(), []);
    assert.equal(configReads, 2);
    assert.equal(retryCount, 1);
  } finally {
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
});

test("本机启动器 HTTP 接口不暴露 profile 路径且拒绝未知容器", async () => {
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-browser-session-http-"));
  const launcher = createBrowserSessionLauncher({
    configPath: path.join(temporaryRoot, "containers.json"),
    profileRoot: path.join(temporaryRoot, "profiles"),
    chromePath: "C:\\Chrome\\chrome.exe",
    spawnProcess() {
      return { unref() {} };
    },
  });

  try {
    const server = await launcher.listen(0);
    const baseUrl = `http://127.0.0.1:${server.port}`;
    const created = await fetch(`${baseUrl}/v1/containers`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: "container-buyin", label: "Buyin 工作窗" }),
    });
    assert.equal(created.status, 201);
    assert.deepEqual(await created.json(), {
      data: { id: "container-buyin", label: "Buyin 工作窗", mode: "isolated" },
    });

    const list = await fetch(`${baseUrl}/v1/containers`);
    const listBody = await list.json();
    assert.equal(JSON.stringify(listBody).includes("userDataDir"), false);

    const missing = await fetch(`${baseUrl}/v1/containers/missing/open`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "https://buyin.jinritemai.com/dashboard/servicehall" }),
    });
    assert.equal(missing.status, 404);
    assert.match((await missing.json()).error, /未登记/);
    await launcher.close();
  } finally {
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
});
test("独立容器直接打开所选平台官网并携带一次性配对参数", async () => {
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-browser-session-pair-"));
  const launches = [];
  const launcher = createBrowserSessionLauncher({
    configPath: path.join(temporaryRoot, "containers.json"),
    profileRoot: path.join(temporaryRoot, "profiles"),
    chromePath: "C:\\Chrome\\chrome.exe",
    isolatedBrowserPath: "C:/Edge/msedge.exe",
    spawnProcess(executable, args) {
      launches.push({ executable, args });
      return { unref() {} };
    },
  });

  try {
    await launcher.createContainer({ id: "container-compass-big", label: "罗盘大号" });
    const pairing = await launcher.beginPairing({
      containerId: "container-compass-big",
      targetUrl: "https://compass.jinritemai.com/",
      site: "compass",
    });
    assert.equal(pairing.container.id, "container-compass-big");
    const pairingUrl = new URL(pairing.pairingUrl);
    assert.equal(pairingUrl.hostname, "compass.jinritemai.com");
    assert.equal(pairingUrl.pathname, "/");
    assert.equal(pairingUrl.searchParams.get("__jarvis_container_id"), "container-compass-big");
    assert.ok(pairingUrl.searchParams.get("__jarvis_pairing_code"));
    assert.equal(pairingUrl.searchParams.get("__jarvis_platform"), "compass");
    assert.equal(launches.length, 1);

    const verified = await launcher.verifyPairing({
      containerId: pairingUrl.searchParams.get("__jarvis_container_id"),
      code: pairingUrl.searchParams.get("__jarvis_pairing_code"),
    });
    assert.deepEqual(verified, { id: "container-compass-big", label: "罗盘大号", mode: "isolated" });
    assert.deepEqual(
      await launcher.verifyPairing({
        containerId: "container-compass-big",
        code: pairingUrl.searchParams.get("__jarvis_pairing_code"),
      }),
      { id: "container-compass-big", label: "罗盘大号", mode: "isolated" }
    );
  } finally {
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
});

test("原账号会话重新绑定时使用最新数据连接预留，而不复用旧配对页", async () => {
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-browser-session-rebind-token-"));
  const launches = [];
  const launcher = createBrowserSessionLauncher({
    configPath: path.join(temporaryRoot, "containers.json"),
    profileRoot: path.join(temporaryRoot, "profiles"),
    isolatedBrowserPath: "C:/Edge/msedge.exe",
    spawnProcess(_executable, args) {
      launches.push(args);
      return { unref() {} };
    },
  });
  const bindingIntent = {
    purpose: "connection_binding",
    sourceType: "compass",
    roomName: "吹风机直播间",
    accountName: "吹风机大号",
    site: "compass",
    targetUrl: "https://compass.jinritemai.com/",
  };

  try {
    await launcher.createContainer({ id: "container-existing-account", label: "吹风机大号罗盘" });
    const first = await launcher.beginPairing({
      containerId: "container-existing-account",
      targetUrl: bindingIntent.targetUrl,
      site: bindingIntent.site,
      bindingIntent: { ...bindingIntent, reservationToken: "reservation-one" },
    });
    const rebound = await launcher.beginPairing({
      containerId: "container-existing-account",
      targetUrl: bindingIntent.targetUrl,
      site: bindingIntent.site,
      bindingIntent: { ...bindingIntent, reservationToken: "reservation-two" },
    });

    assert.equal(first.resumed, false);
    assert.equal(rebound.resumed, false);
    assert.notEqual(rebound.pairingUrl, first.pairingUrl);
    assert.equal(rebound.bindingIntent.reservationToken, "reservation-two");
    assert.equal(launches.length, 2);
    const status = await launcher.getBindingWizardStatus({ containerId: "container-existing-account" });
    assert.equal(status.bindingIntent.reservationToken, "reservation-two");
  } finally {
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
});

test("profile bootstrap 与通用连接绑定使用不可混淆的配对用途", async () => {
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-browser-session-bootstrap-"));
  const launcher = createBrowserSessionLauncher({
    configPath: path.join(temporaryRoot, "containers.json"),
    profileRoot: path.join(temporaryRoot, "profiles"),
    isolatedBrowserPath: "C:/Edge/msedge.exe",
    spawnProcess() { return { unref() {} }; },
  });
  try {
    await launcher.createContainer({ id: "container-buyin-main", label: "吹风机" });
    const pairing = await launcher.beginPairing({
      containerId: "container-buyin-main",
      pairingBaseUrl: "http://127.0.0.1:27890/browser-session-pair?site=buyin",
      site: "buyin",
      bindingIntent: {
        purpose: "profile_bootstrap",
        site: "buyin",
        targetUrl: "https://buyin.jinritemai.com/dashboard/servicehall/daren-square",
      },
    });
    assert.equal(pairing.bindingIntent.purpose, "profile_bootstrap");
    await assert.rejects(
      () => launcher.verifyPairing({ containerId: "container-buyin-main", code: new URL(pairing.pairingUrl).searchParams.get("code") }),
      /用途不匹配/
    );
    const code = new URL(pairing.pairingUrl).searchParams.get("code");
    assert.deepEqual(
      await launcher.verifyPairing({ containerId: "container-buyin-main", code, purpose: "profile_bootstrap" }),
      { id: "container-buyin-main", label: "吹风机", mode: "isolated" }
    );
    assert.equal((await launcher.getBindingWizardStatus({ containerId: "container-buyin-main" })).bindingIntent.purpose, "profile_bootstrap");
  } finally {
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
});

test("共享容器不保存 user-data-dir，但可以通过白名单地址打开默认 Chrome", async () => {
  const shared = createBrowserSessionContainerConfig(
    {
      id: "container-default",
      label: "默认浏览器",
      mode: "shared",
    },
    { profileRoot: "C:\\jarvis\\browser-sessions" }
  );
  assert.deepEqual(shared, {
    id: "container-default",
    label: "默认浏览器",
    mode: "shared",
  });
  assert.deepEqual(
    buildChromeLaunchArgs({
      mode: "shared",
      extensionPath: "C:/BrowserSessionAgent/extension",
      url: "https://qianchuan.jinritemai.com/board-next?live_room_id=1",
    }),
    [
      "--new-window",
      "https://qianchuan.jinritemai.com/board-next?live_room_id=1",
    ]
  );

  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-browser-session-shared-"));
  const launches = [];
  const launcher = createBrowserSessionLauncher({
    configPath: path.join(temporaryRoot, "containers.json"),
    profileRoot: path.join(temporaryRoot, "profiles"),
    chromePath: "C:\\Chrome\\chrome.exe",
    spawnProcess(executable, args) {
      launches.push({ executable, args });
      return { unref() {} };
    },
  });
  try {
    const registered = await launcher.registerSharedContainer(shared);
    assert.deepEqual(registered, {
      id: "shared-default-browser",
      label: "默认浏览器",
      mode: "shared",
    });
    const opened = await launcher.openContainer({
      containerId: registered.id,
      url: "https://qianchuan.jinritemai.com/board-next?live_room_id=1",
    });
    assert.deepEqual(opened.container, registered);
    assert.deepEqual(launches[0].args, [
      "--new-window",
      "https://qianchuan.jinritemai.com/board-next?live_room_id=1",
    ]);
  } finally {
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
});


test("登记默认共享会话会合并旧版本留下的重复共享容器", async () => {
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-browser-session-shared-dedupe-"));
  const launcher = createBrowserSessionLauncher({
    configPath: path.join(temporaryRoot, "containers.json"),
    profileRoot: path.join(temporaryRoot, "profiles"),
  });

  try {
    await fs.writeFile(
      path.join(temporaryRoot, "containers.json"),
      JSON.stringify({
        containers: [
          { id: "shared-old-a", label: "默认浏览器", mode: "shared" },
          { id: "shared-old-b", label: "默认会话", mode: "shared" },
          { id: "container-pump-small", label: "水泵小号", mode: "isolated", userDataDir: "C:\\profiles\\container-pump-small" },
        ],
        pairings: { "shared-old-a": { code: "old" }, "shared-old-b": { code: "old" } },
      }),
      "utf8"
    );

    await launcher.registerSharedContainer({ id: "another-shared-id", label: "任意标签", mode: "shared" });
    assert.deepEqual(await launcher.listContainers(), [
      { id: "shared-default-browser", label: "默认浏览器", mode: "shared" },
      { id: "container-pump-small", label: "水泵小号", mode: "isolated" },
    ]);
  } finally {
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
});

test("删除独立账号会话会同步清理配置和本机登录 Profile，默认浏览器不能删除", async () => {
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-browser-session-delete-"));
  const launcher = createBrowserSessionLauncher({
    configPath: path.join(temporaryRoot, "containers.json"),
    profileRoot: path.join(temporaryRoot, "profiles"),
  });

  try {
    await launcher.registerSharedContainer({ id: "container-default", label: "默认浏览器", mode: "shared" });
    await launcher.createContainer({ id: "container-pump-small", label: "水泵小号" });
    const profilePath = path.join(temporaryRoot, "profiles", "container-pump-small");
    assert.equal(await fs.stat(profilePath).then(() => true), true);

    const deleted = await launcher.deleteContainer("container-pump-small");
    assert.deepEqual(deleted, { id: "container-pump-small", label: "水泵小号", mode: "isolated" });
    assert.deepEqual(await launcher.listContainers(), [
      { id: "shared-default-browser", label: "默认浏览器", mode: "shared" },
    ]);
    await assert.rejects(() => fs.stat(profilePath), /ENOENT/);
    await assert.rejects(() => launcher.deleteContainer("shared-default-browser"), /默认共享会话不能删除/);
  } finally {
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
});

test("关闭的独立会话只清理可再生缓存并保留登录态与 Profile 配置", async () => {
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-browser-session-cache-"));
  const launcher = createBrowserSessionLauncher({
    configPath: path.join(temporaryRoot, "containers.json"),
    profileRoot: path.join(temporaryRoot, "profiles"),
    platform: "linux",
  });

  try {
    await launcher.registerSharedContainer();
    await launcher.createContainer({ id: "container-cache-safe", label: "缓存测试会话" });
    const profilePath = path.join(temporaryRoot, "profiles", "container-cache-safe");
    const cacheFile = path.join(profilePath, "Default", "Cache", "cache.bin");
    const componentCacheFile = path.join(profilePath, "component_crx_cache", "component.bin");
    const cookieFile = path.join(profilePath, "Default", "Cookies");
    const localStorageFile = path.join(profilePath, "Default", "Local Storage", "leveldb", "state");
    const provenanceFile = path.join(profilePath, "ProvenanceData", "state");
    await Promise.all([
      fs.mkdir(path.dirname(cacheFile), { recursive: true }),
      fs.mkdir(path.dirname(componentCacheFile), { recursive: true }),
      fs.mkdir(path.dirname(cookieFile), { recursive: true }),
      fs.mkdir(path.dirname(localStorageFile), { recursive: true }),
      fs.mkdir(path.dirname(provenanceFile), { recursive: true }),
    ]);
    await Promise.all([
      fs.writeFile(cacheFile, Buffer.alloc(1024, 1)),
      fs.writeFile(componentCacheFile, Buffer.alloc(2048, 2)),
      fs.writeFile(cookieFile, "login-state"),
      fs.writeFile(localStorageFile, "local-state"),
      fs.writeFile(provenanceFile, "provenance-state"),
    ]);

    const cleared = await launcher.clearContainerCache("container-cache-safe");
    assert.deepEqual(cleared.container, {
      id: "container-cache-safe",
      label: "缓存测试会话",
      mode: "isolated",
    });
    assert.equal(cleared.clearedBytes, 3072);
    assert.deepEqual(cleared.clearedDirectories.sort(), ["Default/Cache", "component_crx_cache"]);
    await assert.rejects(() => fs.stat(cacheFile), /ENOENT/);
    await assert.rejects(() => fs.stat(componentCacheFile), /ENOENT/);
    assert.equal(await fs.readFile(cookieFile, "utf8"), "login-state");
    assert.equal(await fs.readFile(localStorageFile, "utf8"), "local-state");
    assert.equal(await fs.readFile(provenanceFile, "utf8"), "provenance-state");
    await assert.rejects(() => launcher.clearContainerCache("shared-default-browser"), /默认共享会话/);
  } finally {
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
});

test("缓存清理遇到仍在运行的 Profile 只拒绝，不会关闭浏览器进程", async () => {
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-browser-session-cache-running-"));
  const processCalls = [];
  const launcher = createBrowserSessionLauncher({
    configPath: path.join(temporaryRoot, "containers.json"),
    profileRoot: path.join(temporaryRoot, "profiles"),
    platform: "win32",
    execFile(file, args, _options, callback) {
      processCalls.push([file, args]);
      callback(null, file === "powershell.exe" ? "4321\n" : "", "");
    },
  });

  try {
    await launcher.createContainer({ id: "container-cache-running", label: "运行中的会话" });
    const cacheFile = path.join(temporaryRoot, "profiles", "container-cache-running", "Default", "Cache", "cache.bin");
    await fs.mkdir(path.dirname(cacheFile), { recursive: true });
    await fs.writeFile(cacheFile, "cache");
    await assert.rejects(
      () => launcher.clearContainerCache("container-cache-running"),
      /窗口仍在运行/
    );
    assert.deepEqual(processCalls.map(([file]) => file), ["powershell.exe"]);
    assert.equal(await fs.readFile(cacheFile, "utf8"), "cache");
  } finally {
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
});

test("缓存清理遇到 SingletonLock 时拒绝操作", async () => {
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-browser-session-cache-lock-"));
  const launcher = createBrowserSessionLauncher({
    configPath: path.join(temporaryRoot, "containers.json"),
    profileRoot: path.join(temporaryRoot, "profiles"),
    platform: "linux",
  });

  try {
    await launcher.createContainer({ id: "container-cache-lock", label: "锁定会话" });
    const profilePath = path.join(temporaryRoot, "profiles", "container-cache-lock");
    await fs.writeFile(path.join(profilePath, "SingletonLock"), "locked");
    await assert.rejects(() => launcher.clearContainerCache("container-cache-lock"), /窗口仍在运行/);
  } finally {
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
});
test("删除运行中的独立会话只关闭目标 Chrome 后再清理 Profile", async () => {
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-browser-session-close-delete-"));
  const processCalls = [];
  const launcher = createBrowserSessionLauncher({
    configPath: path.join(temporaryRoot, "containers.json"),
    profileRoot: path.join(temporaryRoot, "profiles"),
    platform: "win32",
    delay: async () => {},
    execFile(file, args, _options, callback) {
      processCalls.push([file, args]);
      if (file === "powershell.exe") return callback(null, "4321\n4322\n", "");
      if (args[1] === "4322") return callback(new Error("错误: 找不到进程 4322。"), "", "错误: 找不到进程 4322。");
      return callback(null, "", "");
    },
  });

  try {
    await launcher.createContainer({ id: "container-running", label: "千川大号" });
    const deleted = await launcher.deleteContainer("container-running");
    assert.equal(deleted.id, "container-running");
    assert.equal(processCalls[0][0], "powershell.exe");
    const discoveryScript = Buffer.from(processCalls[0][1][3], "base64").toString("utf16le");
    assert.match(discoveryScript, /Get-CimInstance Win32_Process/);
    assert.match(discoveryScript, /chrome\.exe.+msedge\.exe/);
    assert.doesNotMatch(discoveryScript, /\|;/);
    assert.deepEqual(processCalls.slice(1), [
      ["taskkill.exe", ["/PID", "4321", "/T", "/F"]],
      ["taskkill.exe", ["/PID", "4322", "/T", "/F"]],
    ]);
    assert.deepEqual(await launcher.listContainers(), []);
  } finally {
    await fs.rm(temporaryRoot, { recursive: true, force: true });
  }
});
