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

test("直播大屏自动提交按实际数据段，手动提交可选择当前或上一业务日同直播间同账号数据单", () => {
  const background = read("background.js");
  const contentScript = read("content-script.js");
  assert.match(background, /LIVE_DASHBOARD_FINALIZE_ALARM_NAME/);
  assert.match(background, /runScheduledLiveDashboardSubmissions/);
  assert.match(background, /closestLiveDashboardSchedule/);
  assert.match(background, /LIVE_DASHBOARD_DATA_SHEETS_GET/);
  assert.match(background, /listRecentDataSheetsForScope/);
  assert.match(background, /scheduleLookupDates\(businessDate\)/);
  assert.match(background, /当前或上一业务日/);
  assert.match(background, /dataSheetId/);
  assert.match(background, /\/api\/live-data-sheets\/" \+ encodeURIComponent\(sheet\.id\) \+ "\/import/);
  assert.match(contentScript, /提交所选数据单/);
  assert.match(contentScript, /手动提交不按时间自动判断/);
  assert.match(contentScript, /自动提交按实际数据单结束执行/);
  assert.match(contentScript, /LIVE_DASHBOARD_SUBMIT_NOW/);
  assert.match(background, /forceOverwrite: isManual/);
  assert.match(contentScript, /再次覆盖/);
  assert.match(contentScript, /上一业务日/);
  assert.doesNotMatch(contentScript, /refs\.submit\.textContent = "已提交"/);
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
  assert.match(background, /getWorkstationIdentity/);
  assert.match(background, /workstation\.id/);
  assert.doesNotMatch(background, /installationId\.slice\(-6\)/);
  assert.ok(manifest.permissions.includes("storage"));
  assert.equal(manifest.permissions.includes("cookies"), false);
  assert.equal(manifest.permissions.includes("nativeMessaging"), true);
});
test("罗盘结构化提交按当前连接携带容器上下文，并把归属冲突转为可行动提示", () => {
  const background = read("background.js");
  assert.match(background, /liveDashboardSourceForExecutor/);
  assert.match(background, /claimLiveDashboardConnection\(source\)/);
  assert.match(background, /buildStructuredImportPayload/);
  assert.match(background, /当前浏览器容器不属于此连接，请打开已分配浏览器。/);
});
test("独立账号会话通过 Native Messaging 接入新 Chrome Profile", () => {
  const manifest = JSON.parse(read("manifest.json"));
  const background = read("background.js");
  const popupHtml = read("popup.html");
  const popup = read("popup.js");
  const contentScript = read("content-script.js");

  assert.ok(manifest.permissions.includes("nativeMessaging"));
  assert.equal(manifest.host_permissions.includes("http://127.0.0.1:17891/*"), false);
  assert.equal(
    manifest.content_scripts.some((entry) =>
      entry.js.includes("browser-session-pairing-bridge.js")
    ),
    false
  );
  assert.match(background, /createIsolatedBrowserSessionContainer/);
  assert.match(background, /openContainer/);
  assert.match(background, /createBrowserSessionAgentClient/);
  assert.match(background, /BROWSER_SESSION_CONTAINER_CREATE/);
  assert.match(background, /BROWSER_SESSION_CONTAINER_USE/);
  assert.match(background, /BROWSER_SESSION_CONTAINER_OPEN/);
  assert.match(background, /BROWSER_SESSION_CONTAINER_BEGIN_PAIRING/);
  assert.match(background, /BROWSER_SESSION_CONTAINER_RENAME/);
  assert.match(background, /pairingBaseUrl: pairingUrl\.toString\(\)/);
  assert.match(background, /targetUrl: ""/);
  assert.match(background, /bindingIntent:[\s\S]*targetUrl/);
  assert.match(contentScript, /__jarvis_pairing_code/);
  assert.match(contentScript, /创建独立 Chrome 会话并打开平台官网/);
  assert.match(popupHtml, /账号会话/);
  const sessionRenderer = popup.slice(
    popup.indexOf("function renderBrowserSessionStatus"),
    popup.indexOf("async function loadBrowserSessionStatus")
  );
  assert.doesNotMatch(popup, /data-browser-session-use-id/);
  assert.match(sessionRenderer, /打开会话/);
  assert.match(sessionRenderer, /重命名/);
  assert.match(sessionRenderer, /data-browser-session-open-id/);
  assert.doesNotMatch(sessionRenderer, /打开罗盘|打开千川|打开抖店/);
});
test("P2 连接列表和运行网址由系统登记，不能随当前 Profile 重新归属", () => {
  const background = read("background.js");
  const contentScript = read("content-script.js");
  assert.match(background, /getLiveDashboardConnectionSources/);
  assert.match(background, /\/api\/browser-sessions\/connections\/owned/);
  assert.match(background, /deviceCredential: context\.deviceCredential/);
  assert.match(background, /LIVE_DASHBOARD_CONNECTION_PAGE_SYNC/);
  assert.match(contentScript, /pageUrl: location.href/);
  assert.match(contentScript, /LIVE_DASHBOARD_CONNECTION_PAGE_SYNC/);
  assert.doesNotMatch(background, /LIVE_DASHBOARD_DATA_SOURCES_KEY/);
});


test("P2 系统连接仍由直播大屏管理，并可在所属账号会话中打开", () => {
  const background = read("background.js");
  const popupHtml = read("popup.html");
  const contentScript = read("content-script.js");
  assert.match(background, /BROWSER_SESSION_CONNECTIONS_GET/);
  assert.match(background, /BROWSER_SESSION_CONNECTION_OPEN/);
  assert.match(background, /registerSharedContainer/);
  assert.match(background, /openContainer/);
  assert.match(contentScript, /liveDashboardDrawerConnectionList/);
  assert.doesNotMatch(popupHtml, /browserSessionConnectionList/);
});
test("P2 连接迁移仍要求原归属容器显式发起，账号会话面板不承担该操作", () => {
  const background = read("background.js");
  const popup = read("popup.js");
  assert.match(background, /BROWSER_SESSION_CONNECTION_MIGRATE/);
  assert.match(background, /targetContainerId/);
  assert.match(background, /\/api\/browser-sessions\/connections\/migrate/);
  assert.doesNotMatch(popup, /data-browser-session-migrate-id/);
});
test("P2.1 账号会话代理使用 Native Messaging，并允许受信本机工作台配对", () => {
  const manifest = JSON.parse(read("manifest.json"));
  const background = read("background.js");
  const client = read("browser-session-launcher-client.js");
  const popup = read("popup.js");
  assert.ok(manifest.permissions.includes("nativeMessaging"));
  assert.ok(manifest.host_permissions.includes("http://127.0.0.1/*"));
  assert.ok(manifest.host_permissions.includes("http://localhost/*"));
  assert.match(background, /createBrowserSessionAgentClient/);
  assert.match(client, /browser_session_agent_not_installed/);
  assert.match(popup, /安装浏览器会话代理/);
});
test("P2.2 结构化提交登记设备凭据并申请连接租约", () => {
  const background = read("background.js");
  const context = read("browser-session-context.js");
  assert.match(context, /createBrowserSessionCredential/);
  assert.match(context, /deviceCredential/);
  assert.match(context, /includeDeviceCredential = true/);
  assert.match(background, /credentialFactory: BrowserSessionContext\.createBrowserSessionCredential/);
  assert.match(background, /\/api\/browser-sessions\/connections\/lease/);
  assert.match(background, /device:\s*\{/);
  assert.match(background, /getWorkstationIdentity/);
  assert.match(background, /workstation\.credential/);
});

test("P2.3 插件定时向服务端发送设备心跳", () => {
  const background = read("background.js");
  assert.match(background, /BROWSER_SESSION_HEARTBEAT_ALARM_NAME/);
  assert.match(background, /sendBrowserSessionHeartbeat/);
  assert.match(background, /ensureBrowserSessionHeartbeatAlarm/);
  assert.match(background, /\/api\/browser-sessions\/heartbeat/);
  assert.match(background, /alarm\?\.name === BROWSER_SESSION_HEARTBEAT_ALARM_NAME/);
  assert.match(background, /onStartup[\s\S]*registerBrowserSessionInstallation/);
});

test("P2.3 页面账号识别仅作辅助提示，不阻断手动保存或更新网址", () => {
  const contentScript = read("content-script.js");
  assert.match(contentScript, /saveLiveDashboardSourceConfig/);
  assert.match(contentScript, /reconnectLiveDashboardBinding/);
  assert.match(contentScript, /const snapshot = sourceType === "shop" \? null : captureContextSnapshot/);
  assert.match(contentScript, /captureContextSnapshot\(\{ accountName: source\.accountName, pageUrl: source\.pageUrl \}\)/);
  assert.match(contentScript, /const accountUnverified = Boolean\(snapshot && !snapshot\.scope\.accountMatched\)/);
  assert.match(contentScript, /页面未能读取账号/);
  assert.match(contentScript, /仅作为当前页绑定/);
  assert.match(contentScript, /网址已更新；页面账号未读取/);
  assert.doesNotMatch(contentScript, /请确认已登录正确账号后再保存连接/);
  assert.doesNotMatch(contentScript, /请确认已登录正确账号后再连接当前页/);
});

test("P2.3 设备授权和采集租约仍保留在后台，不与账号会话 UI 混用", () => {
  const background = read("background.js");
  const popupHtml = read("popup.html");
  assert.match(background, /BROWSER_SESSION_DEVICE_STATUS_KEY/);
  assert.match(background, /saveBrowserSessionDeviceStatus/);
  assert.match(background, /classifyBrowserSessionError/);
  assert.match(background, /等待运营授权/);
  assert.match(background, /已被撤销/);
  assert.doesNotMatch(popupHtml, /browserSessionDeviceStatusBadge/);
});


test("选择本机账号会话不会触发服务端设备登记", () => {
  const background = read("background.js");
  const start = background.indexOf("async function saveBrowserSessionContainerContext");
  const end = background.indexOf("async function useBrowserSessionContainer", start);
  const block = background.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(block, /registered: false/);
  assert.doesNotMatch(block, /registerBrowserSessionInstallation/);
});


test("账号会话仅管理登录环境，默认浏览器与独立会话清晰分组", () => {
  const background = read("background.js");
  const popupHtml = read("popup.html");
  const popup = read("popup.js");
  assert.match(background, /BROWSER_SESSION_CONTAINER_DELETE/);
  assert.match(background, /BROWSER_SESSION_CONTAINER_RENAME/);
  assert.match(popup, /data-browser-session-delete-id/);
  assert.match(popup, /data-browser-session-rename-id/);
  assert.match(popup, /默认浏览器/);
  assert.match(popup, /独立会话/);
  assert.match(popupHtml, /会话只用于保存登录态/);
});


test("排班结束自动提交前刷新页面并准备稳定的最终快照", () => {
  const background = read("background.js");
  const contentScript = read("content-script.js");

  assert.match(background, /prepareScheduledLiveDashboardState/);
  assert.match(background, /refreshCaptureTab\(resolution\.tab, executor\)/);
  assert.match(background, /LIVE_DASHBOARD_PREPARE_FINAL_SNAPSHOT/);
  assert.match(contentScript, /prepareLiveDashboardFinalSnapshot/);
  assert.match(background, /single-tab-script-recovery/);
  assert.match(background, /registered-tab-script-recovery/);
  assert.match(contentScript, /await enterDashboardFullscreen\(\)/);
  assert.match(contentScript, /fingerprint === previousFingerprint/);
  assert.match(contentScript, /千川业务全屏数据尚未稳定/);
});


test("电脑身份不再退回浏览器安装实例", () => {
  const background = read("background.js");
  assert.match(background, /resolveBrowserSessionWorkstation/);
  assert.match(background, /getWorkstationIdentity/);
  assert.doesNotMatch(background, /legacyBrowserSessionWorkstation/);
  assert.doesNotMatch(background, /return legacyBrowserSessionWorkstation/);
});

test("自动提交保存运行记录，并在侧边栏提供可操作的状态与重试入口", () => {
  const background = read("background.js");
  const contentScript = read("content-script.js");
  const popup = read("popup.js");
  const popupHtml = read("popup.html");
  const manifest = JSON.parse(read("manifest.json"));

  assert.match(background, /LIVE_DASHBOARD_SUBMISSION_ATTEMPTS_KEY/);
  assert.match(background, /finalizeLiveDashboardSubmissionAttempt/);
  assert.match(background, /executeLiveDashboardFinalizeRun/);
  assert.match(background, /browser-sessions\/upload-attempts/);
  assert.match(background, /failureNode/);
  assert.match(background, /extensionVersion: browserExtensionVersion\(\)/);
  assert.match(contentScript, /当前自动任务/);
  assert.match(contentScript, /结束后延迟/);
  assert.match(contentScript, /立即重试/);
  assert.match(contentScript, /LIVE_DASHBOARD_AUTO_UPLOAD_POLICY_SAVE/);
  assert.match(contentScript, /LIVE_DASHBOARD_AUTO_UPLOAD_RETRY_NOW/);
  assert.match(contentScript, /LIVE_DASHBOARD_DRAWER_OPEN/);
  assert.match(popupHtml, /liveDashboardAutoUploadCard/);
  assert.match(popup, /LIVE_DASHBOARD_AUTO_UPLOAD_SUMMARY_GET/);
  assert.match(popup, /LIVE_DASHBOARD_DRAWER_OPEN/);
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
});

test("侧边抽屉采用不透明的运营账本布局，并在窄屏收敛", () => {
  const contentScript = read("content-script.js");

  assert.match(contentScript, /#liveDashboardDrawerPanel\{[^}]*background:#fffefa/);
  assert.match(contentScript, /\.drawer-shell\{grid-template-columns:136px minmax\(0,1fr\)\}/);
  assert.match(contentScript, /\.source-add\{order:1;display:flex;flex-direction:row/);
  assert.match(contentScript, /@media\(max-width:768px\)\{[^}]*#liveDashboardDrawerPanel\{[^}]*width:100vw/);
  assert.match(contentScript, /drawer-sidebar\{padding:11px 7px\}/);
});
test("自动提交以实际数据单为目标，并使用可持久化的延迟策略和运行记录", () => {
  const background = read("background.js");
  const submission = read("live-dashboard-submission.js");
  assert.match(background, /LIVE_DASHBOARD_AUTO_UPLOAD_POLICIES_KEY/);
  assert.match(background, /LIVE_DASHBOARD_AUTO_UPLOAD_RECORDS_V2_KEY/);
  assert.match(background, /LIVE_DASHBOARD_AUTO_UPLOAD_POLICY_SAVE/);
  assert.match(background, /LIVE_DASHBOARD_AUTO_UPLOAD_RETRY_NOW/);
  assert.match(background, /LiveDashboardSubmission\.planAutoUpload\(/);
  assert.match(background, /autoSubmissionKey/);
  assert.match(background, /qianchuan-data-sheets\/" \+ encodeURIComponent\(sheet\.id\) \+ "\/structured-import/);
  assert.match(submission, /function planAutoUpload/);
  assert.match(submission, /function autoSubmissionKey/);
  assert.match(submission, /function dueDataSheets/);
  assert.doesNotMatch(background, /recoverableSchedules/);
  assert.doesNotMatch(submission, /SCHEDULE_FINALIZE_RECOVERY_MS/);
  assert.doesNotMatch(submission, /recoverableSchedules/);
});

test("千川大屏直接点击已定位的模块全屏控件", () => {
  const contentScript = read("content-script.js");
  assert.match(contentScript, /function clickDashboardModuleControl/);
  assert.match(contentScript, /element\.click\(\)/);
  assert.doesNotMatch(contentScript, /document\.elementFromPoint/);
});

test("上传日志登记前刷新电脑凭据并持久化服务端凭据", () => {
  const background = read("background.js");
  assert.match(background, /\[BROWSER_SESSION_CONTEXT_KEY\]: registeredContext/);
  assert.match(background, /async function recordBrowserSessionUploadAttempt[\s\S]*registerBrowserSessionInstallation\(\)/);
  assert.match(background, /deviceCredential: context\.deviceCredential/);
});
