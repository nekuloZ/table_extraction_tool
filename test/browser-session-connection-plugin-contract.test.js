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

test("数据连接抽屉支持预留、解绑、删除、打开所属会话和新建独立会话", () => {
  const background = readExtensionFile("background.js");
  const contentScript = readExtensionFile("content-script.js");

  assert.match(background, /LIVE_DASHBOARD_SOURCE_RESERVE/);
  assert.match(background, /installationId: context\.installationId/);
  assert.match(background, /deviceCredential: context\.deviceCredential/);
  assert.match(contentScript, /创建会话并预留连接/);
  assert.match(contentScript, /!hasConnectionScope/);
  assert.match(background, /BROWSER_SESSION_CONNECTION_UNBIND/);
  assert.match(background, /BROWSER_SESSION_CONNECTION_DELETE/);
  assert.match(background, /method: "DELETE"/);
  assert.match(background, /BROWSER_SESSION_CONNECTION_OPEN/);
  assert.match(background, /BROWSER_SESSION_CONTAINER_CREATE/);
  assert.match(background, /openContainer/);
  assert.match(contentScript, /liveDashboardSourceCreateSession/);
  assert.match(contentScript, /liveDashboardSourceUnbind/);
  assert.match(contentScript, /liveDashboardSourceDelete/);
  assert.match(contentScript, /确定删除/);
  assert.match(contentScript, /已有业务数据不会被删除/);
  assert.match(contentScript, /liveDashboardDrawerOpenSession/);
  assert.match(contentScript, /\.drawer-header>div:first-child\{min-width:0;flex:1 1 auto\}/);
  assert.match(contentScript, /\.actions\{display:flex;flex:0 0 auto;align-items:center;gap:6px;white-space:nowrap\}/);
  assert.match(contentScript, /\.compact-button\{min-width:52px;padding:0 9px\}/);
});
test("账号会话打开已绑定网址，侧边抽屉覆盖平台内所有业务页", () => {
  const background = readExtensionFile("background.js");
  const contentScript = readExtensionFile("content-script.js");
  const popup = readExtensionFile("popup.js");

  assert.match(background, /preferredBrowserSessionUrl/);
  assert.match(background, /item\.sessionContainerId === containerId/);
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
  const manifest = JSON.parse(readExtensionFile("manifest.json"));
  const pairingMatches = manifest.content_scripts.at(-1).matches;

  assert.match(background, /SUPPORTED_WORKBENCH_ORIGINS/);
  assert.match(background, /fallbackToDefault: true/);
  assert.match(background, /details\?\.reason === "install"/);
  assert.match(background, /inputScopeComplete/);
  assert.match(background, /BrowserSessionBindingCancellation\.isMissingContainerError/);
  assert.ok(pairingMatches.includes("http:\/\/127.0.0.1\/*"));
  assert.ok(pairingMatches.includes("http:\/\/localhost\/*"));
  assert.match(background, /http:\/\/127\.0\.0\.1:27910/);
});
