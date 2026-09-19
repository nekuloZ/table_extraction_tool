const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const extensionRoot = path.join(
  __dirname,
  "..",
  "extensions",
  "qianchuan-material-capture"
);

const readExtensionFile = (name) =>
  fs.readFileSync(path.join(extensionRoot, name), "utf8");
const readContentPageSources = () =>
  [readExtensionFile("content-page-state.js"), readExtensionFile("content-script.js")].join("\n");
const readBrowserSessionSources = () =>
  [readExtensionFile("background.js"), readExtensionFile("browser-session-controller.js")].join("\n");
const readLiveDashboardConnectionSources = () =>
  [
    readExtensionFile("background.js"),
    readExtensionFile("browser-session-controller.js"),
    readExtensionFile("live-dashboard-connection-controller.js"),
  ].join("\n");

test("数据连接抽屉保留预留与解绑，删除交回工作台，并支持打开所属会话和新建独立会话", () => {
  const connectionSources = readLiveDashboardConnectionSources();
  const connectionController = readExtensionFile("live-dashboard-connection-controller.js");
  const contentScript = readContentPageSources();

  assert.match(connectionSources, /LIVE_DASHBOARD_SOURCE_RESERVE/);
  assert.match(connectionSources, /请选择已确认的全局账号/);
  assert.match(connectionSources, /accountId: Number\(source\.accountId\)/);
  assert.match(connectionSources, /installationId: context\.installationId/);
  assert.match(connectionSources, /deviceCredential: context\.deviceCredential/);
  assert.match(contentScript, /创建会话并预留连接/);
  assert.match(contentScript, /hasSelectedAccount/);
  assert.doesNotMatch(contentScript, /暂不能创建数据连接/);
  assert.match(connectionSources, /BROWSER_SESSION_CONNECTION_UNBIND/);
  assert.match(connectionSources, /BROWSER_SESSION_CONNECTION_DELETE/);
  assert.match(connectionController, /async function deleteLiveDashboardConnection\(\)\s*\{\s*throw new Error\("删除连接请登录工作台操作；插件仅支持解除绑定"\);/);
  assert.doesNotMatch(connectionController, /method:\s*["']DELETE["']/);
  assert.match(connectionSources, /BROWSER_SESSION_CONNECTION_OPEN/);
  assert.match(connectionSources, /BROWSER_SESSION_CONTAINER_CREATE/);
  assert.match(connectionSources, /openContainer/);
  assert.match(contentScript, /liveDashboardSourceCreateSession/);
  assert.match(contentScript, /liveDashboardSourceUnbind/);
  assert.match(contentScript, /liveDashboardSourceDelete/);
  assert.match(contentScript, /refs\.sourceDelete\.disabled = true/);
  assert.match(contentScript, /refs\.sourceDelete\.textContent = "删除请到工作台"/);
  assert.doesNotMatch(contentScript, /type:\s*["']BROWSER_SESSION_CONNECTION_DELETE["']/);
  assert.match(contentScript, /liveDashboardDrawerOpenSession/);
  assert.match(contentScript, /\.drawer-header>div:first-child\{min-width:0;flex:1 1 auto\}/);
  assert.match(contentScript, /\.actions\{display:flex;flex:0 0 auto;align-items:center;gap:6px;white-space:nowrap\}/);
  assert.match(contentScript, /\.compact-button\{min-width:52px;padding:0 9px\}/);
});

test("迁移后的旧连接只允许显式确认重新绑定，且规范 ID 优先于旧自然键", () => {
  const connectionSources = readLiveDashboardConnectionSources();
  const background = readExtensionFile("background.js");
  const contentScript = readContentPageSources();

  assert.match(connectionSources, /rebindLiveDashboardConnection/);
  assert.match(connectionSources, /connections\/\$\{connectionId\}\/rebind/);
  assert.match(connectionSources, /confirmed: true/);
  assert.match(background, /LIVE_DASHBOARD_CONNECTION_REBIND/);
  assert.doesNotMatch(background, /BROWSER_SESSION_CONNECTION_MIGRATE/);
  assert.match(background, /liveDashboardSourceId\(\{ sourceType, roomName, accountName, connectionId \}\)/);
  assert.match(contentScript, /rebindRequiredSourceId/);
  assert.match(contentScript, /LIVE_DASHBOARD_SELECTED_SOURCE_STORAGE_KEY/);
  assert.match(contentScript, /persistLiveDashboardSelectedSource/);
  assert.match(contentScript, /确认重新绑定当前页/);
  assert.match(contentScript, /selectedSourceMissing/);
});

test("插件侧栏以全局账号展示名作为迁移后连接的主名称", () => {
  const connectionSources = readLiveDashboardConnectionSources();
  const contentScript = readContentPageSources();

  assert.match(connectionSources, /accountDisplayName: connection\.accountDisplayName/);
  assert.match(contentScript, /const account = liveDashboardAccountById\(source\.accountId\);/);
  assert.match(contentScript, /const canonicalDisplayName = String\(account\?\.displayName \|\| ""\)\.trim\(\)/);
  assert.match(contentScript, /const accountDisplayName = String\(source\.accountDisplayName \|\| ""\)\.trim\(\)/);
  assert.match(contentScript, /return canonicalDisplayName \|\| accountDisplayName \|\| accountName \|\| "未选账号"/);
  assert.match(contentScript, /name\.textContent = liveDashboardSourceLabel\(source\)/);
});

test("扩展清单与内容脚本声明同一版本，确保重新绑定逻辑会被 Chrome 刷新", () => {
  const manifest = JSON.parse(readExtensionFile("manifest.json"));
  const contentScript = readExtensionFile("content-script.js");

  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.match(contentScript, /BROWSER_EXTENSION_VERSION = chrome\.runtime\.getManifest\(\)\.version/);
});

test("账号会话打开已绑定网址，侧边抽屉覆盖平台内所有业务页", () => {
  const browserSessionSources = readBrowserSessionSources();
  const contentScript = readContentPageSources();
  const popup = readExtensionFile("popup.js");

  assert.match(browserSessionSources, /preferredBrowserSessionUrl/);
  assert.match(browserSessionSources, /item\.sessionContainerId === containerId/);
  assert.match(popup, /browserSessionTargetForTab/);
  assert.match(popup, /url: url\.toString\(\)/);
  assert.match(contentScript, /"compass\.jinritemai\.com"/);
  assert.match(contentScript, /"qianchuan\.jinritemai\.com"/);
  assert.match(contentScript, /"buyin\.jinritemai\.com"/);
  assert.match(contentScript, /"fxg\.jinritemai\.com"/);
  assert.match(contentScript, /if \(!isManagedDataConnectionPage\(\)\) return/);
  assert.match(contentScript, /function isLiveDashboardRuntimePage\(sourceType, pageUrl = location\.href\)/);
  assert.match(contentScript, /return isLiveDashboardRuntimePage\(sourceType, location\.href\)/);
  assert.match(contentScript, /function normalizeRuntimeMessageError\(error\)/);
  assert.match(contentScript, /catch \(error\) \{\s*reject\(normalizeRuntimeMessageError\(error\)\)/);
});

test("工作台配对地址只允许已注入脚本的受信来源，并在扩展更新时保留设置", () => {
  const background = readExtensionFile("background.js");
  const browserSessionSources = readBrowserSessionSources();
  const contentScript = readContentPageSources();
  const manifest = JSON.parse(readExtensionFile("manifest.json"));
  const pairingMatches = manifest.content_scripts.at(-1).matches;

  assert.match(background, /SUPPORTED_WORKBENCH_ORIGINS/);
  assert.match(background, /fallbackToDefault: true/);
  assert.match(background, /details\?\.reason === "install"/);
  assert.match(browserSessionSources, /inputScopeComplete/);
  assert.match(browserSessionSources, /connectionId: Number\(input\.connectionId\) \|\| null/);
  assert.match(browserSessionSources, /BrowserSessionBindingCancellation\.isMissingContainerError/);
  assert.match(contentScript, /connectionId: liveDashboardBindingWizard\.connectionId/);
  assert.match(contentScript, /function liveDashboardBindingWizardSource\(scope = \{\}\)/);
  assert.match(contentScript, /const sourceScope = \{/);
  assert.match(contentScript, /accountName: String\(source\.accountName \|\| ""\)\.trim\(\)/);
  assert.match(contentScript, /\.\.\.sourceScope,/);
  assert.ok(pairingMatches.includes("http:\/\/127.0.0.1\/*"));
  assert.ok(pairingMatches.includes("http:\/\/localhost\/*"));
  assert.match(background, /http:\/\/127\.0\.0\.1:27910/);
});
