const fs = require('fs');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');

const root = path.join(__dirname, '..');
const extension = path.join(root, 'extensions', 'qianchuan-material-capture');
const read = (name) => fs.readFileSync(path.join(extension, name), 'utf8');

test('插件 manifest 保留后台采集、截图清理和受信本机配对所需权限', () => {
  const manifest = JSON.parse(read('manifest.json'));
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.ok(manifest.permissions.includes('alarms'));
  assert.ok(manifest.permissions.includes('downloads'));
  assert.ok(manifest.permissions.includes('debugger'));
  assert.ok(manifest.permissions.includes('nativeMessaging'));
  assert.ok(manifest.host_permissions.includes('http://127.0.0.1/*'));
  assert.ok(manifest.host_permissions.includes('http://localhost/*'));
  assert.ok(manifest.host_permissions.includes('https://qianchuan.jinritemai.com/*'));
  assert.ok(manifest.host_permissions.includes('https://compass.jinritemai.com/*'));
});

test('大屏自动跟随和素材严格匹配职责没有混淆', () => {
  const background = [read('background.js'), read('capture-tab-locator.js')].join('\n');
  assert.match(background, /normalizeFollowMode/);
  assert.match(background, /rememberedTabId/);
  assert.match(background, /registered-tab/);
  assert.match(background, /single-tab-fallback/);
  assert.match(background, /scope-not-found/);
  assert.match(background, /直播间或账号与当前数据连接不一致/);
  assert.match(background, /qianchuan_material/);
  assert.match(background, /CAPTURE_LAB_REIDENTIFY/);
  assert.match(read('content-script.js'), /QIANCHUAN_CAPTURE_CONTEXT_PING/);
});

test('截图清理只围绕插件登记的下载记录', () => {
  const background = [read('background.js'), read('capture-image-maintenance-controller.js')].join('\n');
  assert.match(background, /CAPTURE_DOWNLOAD_REGISTRY_KEY/);
  assert.match(background, /IMAGE_CLEANUP_ALARM_NAME/);
  assert.match(background, /removeDownloadedFile/);
  assert.match(background, /CAPTURE_IMAGE_CLEANUP_RUN/);
  assert.match(read('popup.html'), /imageRetentionDays/);
});

test('插件保留千川和抖音罗盘的受控页面配置，连接操作由侧栏承接', () => {
  const background = read('background.js');
  const popup = read('popup.html');
  assert.match(background, /CAPTURE_PAGE_PROFILES/);
  assert.match(background, /qianchuan\.jinritemai\.com/);
  assert.match(background, /compass\.jinritemai\.com/);
  assert.match(popup, /数据连接和提交在页面右侧抽屉维护/);
  assert.doesNotMatch(popup, /openQianchuanButton/);
  assert.doesNotMatch(popup, /openCompassButton/);
});

test("插件设置提供独立浏览器容器的状态和创建入口", () => {
  const popup = read('popup.html');
  const script = read('popup.js');
  assert.match(popup, /browserSessionStatusBadge/);
  assert.match(popup, /browserSessionContainerLabel/);
  assert.match(popup, /createBrowserSessionContainerButton/);
  assert.match(popup, /browserSessionContainerList/);
  assert.match(script, /BROWSER_SESSION_LAUNCHER_STATUS/);
  assert.match(script, /BROWSER_SESSION_CONTAINER_CREATE/);
  assert.match(script, /BROWSER_SESSION_CONTAINER_CLEAR_CACHE/);
  assert.match(script, /profileCacheCleanup/);
});

test("新版罗盘上传以账号和采集时刻解析直播数据单，并显式声明能力", () => {
  const controller = read("browser-session-controller.js");
  const autoSubmission = read("live-dashboard-auto-submission-controller.js");
  const context = read("browser-session-context.js");
  assert.match(controller, /account_target_v1/);
  assert.match(autoSubmission, /\/api\/live-data-sheets\/plugin-targets\/resolve/);
  assert.match(autoSubmission, /\/api\/live-data-sheets\/plugin-targets\/smoke/);
  assert.match(autoSubmission, /Number\(error\?\.status\) === 404/);
  assert.match(autoSubmission, /status: "legacy_fallback"/);
  assert.doesNotMatch(autoSubmission, /error\?\.name === "TypeError"/);
  assert.match(autoSubmission, /captureStatus: "retry_pending"/);
  assert.match(autoSubmission, /account_target_manual_required/);
  assert.match(context, /accountId/);
});
