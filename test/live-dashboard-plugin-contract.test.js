const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");

const root = path.join(__dirname, "..");
const extension = path.join(root, "extensions", "qianchuan-material-capture");
const read = (name) => fs.readFileSync(path.join(extension, name), "utf8");

test("直播大屏内容脚本加载结构化桥接模块", () => {
  const manifest = JSON.parse(read("manifest.json"));
  const isolatedScript = manifest.content_scripts.find((entry) =>
    entry.js.includes("live-dashboard-bridge.js")
  );
  assert.ok(isolatedScript);
  assert.ok(manifest.permissions.includes("storage"));
  assert.match(read("content-script.js"), /LIVE_DASHBOARD_STATE_SYNC/);
  assert.match(read("background.js"), /live-dashboard-submission\.js/);
  assert.ok(isolatedScript.js.includes("live-dashboard-submission.js"));
});

test("直播大屏在页面主世界读取 live_base_info 响应", () => {
  const manifest = JSON.parse(read("manifest.json"));
  const networkBridge = read("live-dashboard-network-bridge.js");
  assert.equal(manifest.content_scripts[0].world, "MAIN");
  assert.equal(manifest.content_scripts[0].run_at, "document_start");
  assert.match(networkBridge, /live_screen\/live_base_info/);
  assert.match(networkBridge, /live_end_time/);
  assert.match(networkBridge, /live_status/);
  assert.match(networkBridge, /persistWrappedMethod/);
  assert.match(networkBridge, /Object\.defineProperty/);
  assert.match(read("live-dashboard-bridge.js"), /writeLiveBaseInfo/);
  assert.match(read("background.js"), /LIVE_DASHBOARD_PAGE_RELOAD/);
});

test("直播大屏连接与绑定集中在右侧抽屉", () => {
  const contentScript = read("content-script.js");
  const popupHtml = read("popup.html");
  assert.match(contentScript, /liveDashboardDrawerAddSource/);
  assert.match(contentScript, /liveDashboardSourceTypeCompass/);
  assert.match(contentScript, /liveDashboardSourceTypeQianchuan/);
  assert.match(contentScript, /liveDashboardSourceRoom/);
  assert.match(contentScript, /liveDashboardDrawerScheduleList/);
  assert.match(contentScript, /LIVE_DASHBOARD_SCHEDULES_GET/);
  assert.match(read("background.js"), /listTodayScheduleEntries/);
  assert.match(contentScript, /LIVE_DASHBOARD_SOURCE_SAVE/);
  assert.match(contentScript, /CAPTURE_LAB_REGISTER/);
  assert.match(contentScript, /当前无排班/);
  assert.match(contentScript, /下一场：/);
  assert.match(contentScript, /liveDashboardDrawerConnectionList/);
  assert.doesNotMatch(contentScript, /liveDashboardSourceTagInput/);
  assert.match(contentScript, /selectedSourceId/);
  assert.match(contentScript, /连接当前页/);
  assert.match(read("background.js"), /manual_connection/);
  assert.doesNotMatch(contentScript, /CAPTURE_LAB_REIDENTIFY/);
  assert.doesNotMatch(read("background.js"), /LIVE_DASHBOARD_DATA_SOURCES_KEY/);
  assert.doesNotMatch(popupHtml, /liveDashboardBridgeCard/);
  assert.doesNotMatch(popupHtml, /<option value="compass_live_dashboard">/);
});

test("后台桥接会保留尚未上传的最新变更", () => {
  assert.match(read("background.js"), /pendingUpload/);
});

test("直播大屏在排班结束或手动操作时提交结构化数据，不走截图任务", () => {
  const background = read("background.js");
  const contentScript = read("content-script.js");
  assert.match(background, /LIVE_DASHBOARD_FINALIZE_ALARM_NAME/);
  assert.match(background, /runScheduledLiveDashboardSubmissions/);
  assert.match(background, /LIVE_DASHBOARD_SUBMIT_NOW/);
  assert.match(background, /\/api\/live-data-sheets\/" \+ encodeURIComponent\(sheet\.id\) \+ "\/import/);
  assert.match(contentScript, /提交本场数据/);
  assert.match(contentScript, /LIVE_DASHBOARD_SUBMIT_NOW/);
  assert.doesNotMatch(contentScript, /live_dashboard_screenshot/);
});


test("直播大屏提供右侧数据抽屉，不依赖插件弹窗查看核心数据", () => {
  const contentScript = read("content-script.js");
  assert.match(contentScript, /liveDashboardDrawer/);
  assert.match(contentScript, /shadowRoot/);
  assert.match(contentScript, /直播大屏数据/);
  assert.match(contentScript, /liveDashboardDrawerToggle/);
  assert.match(contentScript, /千次观看成交金额/);
  assert.match(contentScript, /实时在线人数/);
  assert.match(contentScript, /liveDashboardDrawerConnectionList/);
  assert.match(contentScript, /renderLiveDashboardConnectionList/);
  assert.match(contentScript, /抖音罗盘/);
  assert.match(contentScript, /巨量千川/);
  assert.match(contentScript, /setView/);
  assert.doesNotMatch(contentScript, /liveDashboardDrawerProducts/);
});

test("插件本机容器登记并在保存连接时认领服务端归属", () => {
  const manifest = JSON.parse(read("manifest.json"));
  const background = read("background.js");
  assert.match(background, /importScripts\("browser-session-context\.js"/);
  assert.match(background, /BROWSER_SESSION_CONTEXT_KEY/);
  assert.match(background, /registerBrowserSessionInstallation/);
  assert.match(background, /claimLiveDashboardConnection/);
  assert.match(background, /\/api\/browser-sessions\/register/);
  assert.match(background, /\/api\/browser-sessions\/connections/);
  assert.match(background, /attachCurrentContainer/);
  assert.ok(manifest.permissions.includes("storage"));
  assert.equal(manifest.permissions.includes("cookies"), false);
  assert.equal(manifest.permissions.includes("nativeMessaging"), false);
});
test("罗盘结构化提交按当前连接携带容器上下文，并把归属冲突转为可行动提示", () => {
  const background = read("background.js");
  assert.match(background, /liveDashboardSourceForExecutor/);
  assert.match(background, /claimLiveDashboardConnection\(source\)/);
  assert.match(background, /buildStructuredImportPayload/);
  assert.match(background, /当前浏览器容器不属于此连接，请打开已分配浏览器。/);
});
test("独立浏览器容器通过本机配对页接入新 Profile 的插件", () => {
  const manifest = JSON.parse(read("manifest.json"));
  const background = read("background.js");
  const pairingBridge = read("browser-session-pairing-bridge.js");
  const pairingScript = manifest.content_scripts.find((entry) =>
    entry.js.includes("browser-session-pairing-bridge.js")
  );

  assert.match(background, /browser-session-launcher-client\.js/);
  assert.match(background, /BROWSER_SESSION_PAIRING_PAGE_DETECTED/);
  assert.match(background, /assignBrowserSessionContainer/);
  assert.match(background, /BROWSER_SESSION_CONTAINER_CREATE/);
  assert.ok(pairingScript);
  assert.match(pairingBridge, /BROWSER_SESSION_PAIRING_PAGE_DETECTED/);
  assert.match(pairingBridge, /containerId/);
});

test("P2 连接列表和运行网址由系统登记，不能随当前 Profile 重新归属", () => {
  const background = read("background.js");
  const contentScript = read("content-script.js");
  assert.match(background, /getLiveDashboardConnectionSources/);
  assert.match(background, /\/api\/browser-sessions\/connections/);
  assert.match(background, /LIVE_DASHBOARD_CONNECTION_PAGE_SYNC/);
  assert.match(contentScript, /pageUrl: location.href/);
  assert.match(contentScript, /LIVE_DASHBOARD_CONNECTION_PAGE_SYNC/);
  assert.doesNotMatch(background, /LIVE_DASHBOARD_DATA_SOURCES_KEY/);
});


test("P2 可按系统连接打开所属浏览器容器，插件弹窗提供连接入口", () => {
  const background = read("background.js");
  const popupHtml = read("popup.html");
  const popup = read("popup.js");
  assert.match(background, /BROWSER_SESSION_CONNECTIONS_GET/);
  assert.match(background, /BROWSER_SESSION_CONNECTION_OPEN/);
  assert.match(background, /registerSharedContainer/);
  assert.match(background, /openContainer/);
  assert.match(popupHtml, /browserSessionConnectionList/);
  assert.match(popup, /BROWSER_SESSION_CONNECTION_OPEN/);
});


test("P2 迁移连接只能从原归属容器手动发起", () => {
  const background = read("background.js");
  const popup = read("popup.js");
  assert.match(background, /BROWSER_SESSION_CONNECTION_MIGRATE/);
  assert.match(background, /targetContainerId/);
  assert.match(background, /\/api\/browser-sessions\/connections\/migrate/);
  assert.match(popup, /data-browser-session-migrate-id/);
  assert.match(popup, /BROWSER_SESSION_CONNECTION_MIGRATE/);
});

test("P2.1 将代理离线和工作台浏览器会话接口不可用分开呈现", () => {
  const background = read("background.js");
  const popup = read("popup.js");
  assert.match(background, /browserSessionWorkbenchError/);
  assert.match(background, /workbench_browser_session_api_unavailable/);
  assert.match(popup, /Promise\.allSettled/);
  assert.match(popup, /renderBrowserSessionConnectionError/);
  assert.match(popup, /浏览器会话代理未启动/);
});
test("P2.2 插件用本机设备凭据登记、续租并提交结构化数据", () => {
  const background = read("background.js");
  const context = read("browser-session-context.js");
  assert.match(context, /createBrowserSessionCredential/);
  assert.match(context, /deviceCredential/);
  assert.match(background, /credentialFactory: BrowserSessionContext\.createBrowserSessionCredential/);
  assert.match(background, /\/api\/browser-sessions\/connections\/lease/);
  assert.match(background, /label: context\.label \|\| "浏览器会话代理"/);
});

test("P2.3 插件定时向服务端发送设备心跳", () => {
  const background = read("background.js");
  assert.match(background, /BROWSER_SESSION_HEARTBEAT_ALARM_NAME/);
  assert.match(background, /sendBrowserSessionHeartbeat/);
  assert.match(background, /ensureBrowserSessionHeartbeatAlarm/);
  assert.match(background, /\/api\/browser-sessions\/heartbeat/);
  assert.match(background, /alarm\?\.name === BROWSER_SESSION_HEARTBEAT_ALARM_NAME/);
});

test("P2.3 页面保存/连接前校验当前页面账号与系统连接一致", () => {
  const contentScript = read("content-script.js");
  assert.match(contentScript, /saveLiveDashboardSourceConfig/);
  assert.match(contentScript, /reconnectLiveDashboardBinding/);
  assert.match(contentScript, /captureContextSnapshot\(\{ roomName, accountName, pageUrl: liveDashboardSourceDraft\.pageUrl \}\)/);
  assert.match(contentScript, /captureContextSnapshot\(\{ accountName: source\.accountName, pageUrl: source\.pageUrl \}\)/);
  assert.match(contentScript, /snapshot\.scope\.accountMatched/);
  assert.match(contentScript, /当前页面未检测到账号/);
});

test("P2.3 插件弹窗显示设备授权与租约冲突等可操作状态", () => {
  const background = read("background.js");
  const popupHtml = read("popup.html");
  const popup = read("popup.js");
  assert.match(background, /BROWSER_SESSION_DEVICE_STATUS_KEY/);
  assert.match(background, /saveBrowserSessionDeviceStatus/);
  assert.match(background, /getBrowserSessionDeviceStatus/);
  assert.match(background, /classifyBrowserSessionError/);
  assert.match(background, /browserSessionErrorMessage/);
  assert.match(background, /等待运营授权/);
  assert.match(background, /已被撤销/);
  assert.match(background, /没有有效采集租约/);
  assert.match(background, /正由另一台已授权设备采集/);
  assert.match(popupHtml, /browserSessionDeviceStatusBadge/);
  assert.match(popupHtml, /browserSessionDeviceStatus/);
  assert.match(popup, /renderBrowserSessionDeviceStatus/);
  assert.match(popup, /BROWSER_SESSION_DEVICE_STATUS/);
});