const path = require("node:path");

const {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  nativeImage,
  shell,
  Tray,
} = require("electron");

const { createCollectorRuntime } = require("./collector-runtime");
const { getCollectorSystemInfo } = require("./system-info");
const {
  compareVersionParts,
  defaultBrowserSessionAgentRoot,
  installBrowserSessionExtension,
} = require("../../scripts/browser-session-agent");

let mainWindow = null;
let tray = null;
let runtime = null;
let quitting = false;
let shutdownStarted = false;
let startupError = null;

function bundledExtensionRoot() {
  return app.isPackaged
    ? path.join(process.resourcesPath, "extension")
    : path.join(__dirname, "..", "..", "extensions", "qianchuan-material-capture");
}

async function syncBundledExtension() {
  const result = await installBrowserSessionExtension({
    extension: {
      source: bundledExtensionRoot(),
      destination: path.join(defaultBrowserSessionAgentRoot(), "extension"),
    },
  });
  return {
    ...result,
    refreshRequired: result.action === "copied" &&
      compareVersionParts(result.sourceVersion, result.installedVersion) > 0,
  };
}

function trayIcon() {
  return nativeImage.createFromDataURL(
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL1JwAAAABJRU5ErkJggg=="
  );
}

function terminalStatus() {
  const status = runtime?.getStatus() || { status: "stopped" };
  return startupError ? { ...status, lastError: startupError } : status;
}

function publishStatus(status = terminalStatus()) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("collector:status", status || null);
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 760,
    height: 620,
    minWidth: 640,
    minHeight: 520,
    show: !process.argv.includes("--minimized"),
    title: "直播工作台采集终端",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, "preload.js"),
    },
  });
  mainWindow.loadFile(path.join(__dirname, "renderer", "index.html"));
  mainWindow.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    mainWindow.hide();
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function showWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) createWindow();
  mainWindow.show();
  mainWindow.focus();
}

function createTray() {
  tray = new Tray(trayIcon());
  tray.setToolTip("直播工作台采集终端");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "打开采集终端", click: showWindow },
      {
        label: "立即刷新状态",
        click: () => retryOrPoll().catch(() => {}),
      },
      { type: "separator" },
      {
        label: "退出",
        click: () => app.quit(),
      },
    ])
  );
  tray.on("click", showWindow);
}

async function startRuntime() {
  try {
    await runtime.start();
    startupError = null;
  } catch (error) {
    startupError = {
      code: String(error?.code || "collector_runtime_start_failed"),
      message: String(error?.message || "采集终端无法启动"),
      at: new Date().toISOString(),
    };
  }
  publishStatus();
  return terminalStatus();
}

async function retryOrPoll() {
  if (startupError) return startRuntime();
  await runtime.poll();
  return terminalStatus();
}

async function bootstrap() {
  let extensionUpdate = null;
  try {
    extensionUpdate = await syncBundledExtension();
  } catch (error) {
    // 同步失败不能让已安装的采集终端完全无法启动；实际错误会在后续打开会话时显示。
    console.error("同步内置页面采集扩展失败", error);
  }
  runtime = createCollectorRuntime({
    onStateChange: publishStatus,
    refreshExtensionBeforeNextCollectionRun: Boolean(extensionUpdate?.refreshRequired),
  });
  await startRuntime();
  createWindow();
  createTray();
  if (process.env.COLLECTOR_DISABLE_LOGIN_STARTUP !== "1") {
    app.setLoginItemSettings({
      openAtLogin: true,
      args: ["--minimized"],
    });
  }
}

ipcMain.handle("collector:get-status", () => terminalStatus());
ipcMain.handle("collector:get-system-info", () => getCollectorSystemInfo({
  app,
  runtimeStatus: terminalStatus(),
}));
ipcMain.handle("collector:poll", retryOrPoll);
ipcMain.handle("collector:create-session", (_event, input) => runtime.createTerminalSession(input || {}));
ipcMain.handle("collector:start-session-login", (_event, containerId) => runtime.startTerminalSessionLogin(containerId));
ipcMain.handle("collector:confirm-session-category", (_event, containerId) => runtime.startTerminalSessionCategoryConfirmation(containerId));
ipcMain.handle("collector:open-session", (_event, containerId) => runtime.openTerminalSession(containerId));
ipcMain.handle("collector:rename-session", (_event, containerId, input) => runtime.renameTerminalSession(containerId, input || {}));
ipcMain.handle("collector:delete-session", (_event, containerId) => runtime.deleteTerminalSession(containerId));
ipcMain.handle("collector:open-workbench", async () => {
  const apiBaseUrl = runtime?.getStatus().apiBaseUrl;
  if (apiBaseUrl) await shell.openExternal(apiBaseUrl);
});

app.whenReady().then(bootstrap).catch((error) => console.error(error));

app.on("window-all-closed", (event) => {
  if (!quitting) event.preventDefault();
});

app.on("before-quit", (event) => {
  if (shutdownStarted) return;
  event.preventDefault();
  shutdownStarted = true;
  quitting = true;
  Promise.resolve(runtime?.stop())
    .catch((error) => console.error(error))
    .finally(() => app.exit(0));
});
