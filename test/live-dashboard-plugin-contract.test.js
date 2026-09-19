const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");

const root = path.join(__dirname, "..");
const extension = path.join(root, "extensions", "qianchuan-material-capture");
const readRaw = (name) => fs.readFileSync(path.join(extension, name), "utf8");
const read = (name) =>
  name === "content-script.js"
    ? [readRaw(name), readRaw("capture-lab-page-adapter.js"), readRaw("live-dashboard-page-adapter.js")].join("\n")
    : readRaw(name);
const readBrowserSessionSources = () =>
  [
    read("background.js"),
    read("browser-session-controller.js"),
    read("live-dashboard-auto-submission-controller.js"),
  ].join("\n");
const readLiveDashboardConnectionSources = () =>
  [
    read("background.js"),
    read("browser-session-controller.js"),
    read("live-dashboard-connection-controller.js"),
    read("capture-lab-scheduler-controller.js"),
  ].join("\n");
const readLiveDashboardBridgeSources = () =>
  [read("background.js"), read("live-dashboard-bridge-controller.js")].join("\n");
const readLiveDashboardAutoSubmissionSources = () =>
  [
    read("background.js"),
    read("capture-tab-locator.js"),
    read("live-dashboard-auto-submission-controller.js"),
  ].join("\n");
const readLiveDashboardSubmissionSources = () =>
  [
    read("background.js"),
    read("live-dashboard-connection-controller.js"),
    read("live-dashboard-auto-submission-controller.js"),
  ].join("\n");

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
  assert.match(readLiveDashboardConnectionSources(), /manual_connection/);
  assert.doesNotMatch(contentScript, /CAPTURE_LAB_REIDENTIFY/);
  assert.doesNotMatch(read("background.js"), /LIVE_DASHBOARD_DATA_SOURCES_KEY/);
  assert.doesNotMatch(popupHtml, /liveDashboardBridgeCard/);
  assert.doesNotMatch(popupHtml, /<option value="compass_live_dashboard">/);
});

test("后台桥接会保留尚未上传的最新变更", () => {
  assert.match(readLiveDashboardBridgeSources(), /pendingUpload/);
});

test("直播大屏自动提交按实际数据段，手动提交可选择当前或上一业务日同直播间同账号数据单", () => {
  const autoSubmissionSources = readLiveDashboardAutoSubmissionSources();
  const submissionController = read("live-dashboard-auto-submission-controller.js");
  const contentScript = read("content-script.js");
  assert.match(autoSubmissionSources, /LIVE_DASHBOARD_FINALIZE_ALARM_NAME/);
  assert.match(autoSubmissionSources, /runScheduledLiveDashboardSubmissions/);
  assert.match(autoSubmissionSources, /closestLiveDashboardSchedule/);
  assert.match(autoSubmissionSources, /LIVE_DASHBOARD_DATA_SHEETS_GET/);
  assert.match(autoSubmissionSources, /listRecentDataSheetsForScope/);
  assert.match(autoSubmissionSources, /pluginSheetAccess\.recent\(input\)/);
  assert.match(submissionController, /matchingDataSheets/);
  assert.match(autoSubmissionSources, /dataSheetId/);
  assert.match(submissionController, /pluginSheetAccess\.operation/);
  assert.doesNotMatch(submissionController, /input-submission-targets/);
  assert.match(submissionController, /route: "\/api\/live-data-sheets"/);
  assert.match(submissionController, /\$\{route\}\/input-submissions/);
  assert.match(submissionController, /operationToken/);
  assert.doesNotMatch(submissionController, /input-submission-token/);
  assert.match(contentScript, /提交所选数据单/);
  assert.match(contentScript, /手动提交不按时间自动判断/);
  assert.match(contentScript, /自动提交按实际数据单结束执行/);
  assert.match(contentScript, /LIVE_DASHBOARD_SUBMIT_NOW/);
  assert.match(contentScript, /accountId: selectedSource\.accountId/);
  assert.match(contentScript, /当前页面执行器正在恢复，请刷新后再提交/);
  assert.match(read("capture-lab-scheduler-controller.js"), /accountId: Number\(input\.accountId\) \|\| Number\(existing\?\.accountId\) \|\| null/);
  assert.match(autoSubmissionSources, /payloadEvidence/);
  assert.doesNotMatch(autoSubmissionSources, /forceOverwrite: isManual/);
  assert.match(contentScript, /再次覆盖/);
  assert.match(contentScript, /上一业务日/);
  assert.doesNotMatch(contentScript, /refs\.submit\.textContent = "已提交"/);
  assert.doesNotMatch(contentScript, /live_dashboard_screenshot/);
});

test("账号目标协议先持久化完整采集，再按账号解析唯一数据单", () => {
  const autoSubmissionSources = readLiveDashboardAutoSubmissionSources();
  const submissionController = read("live-dashboard-auto-submission-controller.js");
  const contentScript = read("content-script.js");

  assert.match(submissionController, /createLiveDashboardCaptureId/);
  assert.match(submissionController, /captureEnvelope/);
  assert.match(submissionController, /captureId/);
  assert.match(submissionController, /plugin-targets\/resolve/);
  assert.match(submissionController, /scheduledTarget/);
  assert.match(submissionController, /scheduleEntryId: Number\(targetSheet\.scheduleEntryId/);
  assert.doesNotMatch(submissionController, /manual-candidates/);
  assert.match(submissionController, /manual-select/);
  assert.match(submissionController, /Number\(error\?\.status\) === 404/);
  assert.doesNotMatch(submissionController, /error\?\.name === "TypeError"/);
  assert.match(submissionController, /reusableCompassCapture/);
  assert.match(submissionController, /assertReusableCaptureConnection/);
  assert.match(autoSubmissionSources, /accountId/);
  assert.match(contentScript, /sheet\.roomName/);
  assert.match(contentScript, /账号（直播间为可用范围）/);
});



test("自动上传抽屉将手动补救呈现为已手动恢复", () => {
  const contentScript = read("content-script.js");
  assert.match(contentScript, /SheetSubmissionPresentation\.present\(status\)/);
  assert.match(read("sheet-submission-presentation.js"), /recovered_manually:\s*\["已手动恢复", "good"\]/);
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
  const connectionSources = readLiveDashboardConnectionSources();
  assert.match(connectionSources, /importScripts\("browser-session-context\.js"/);
  assert.match(connectionSources, /BROWSER_SESSION_CONTEXT_KEY/);
  assert.match(connectionSources, /registerBrowserSessionInstallation/);
  assert.match(connectionSources, /claimLiveDashboardConnection/);
  assert.match(connectionSources, /\/api\/browser-sessions\/register/);
  assert.match(connectionSources, /\/api\/browser-sessions\/connections/);
  assert.match(connectionSources, /attachCurrentContainer/);
  assert.match(connectionSources, /getWorkstationIdentity/);
  assert.match(connectionSources, /workstation\.id/);
  assert.doesNotMatch(connectionSources, /installationId\.slice\(-6\)/);
  assert.ok(manifest.permissions.includes("storage"));
  assert.equal(manifest.permissions.includes("cookies"), false);
  assert.equal(manifest.permissions.includes("nativeMessaging"), true);
});
test("罗盘结构化提交按当前连接携带容器上下文，并把归属冲突转为可行动提示", () => {
  const submissionSources = readLiveDashboardSubmissionSources();
  assert.match(submissionSources, /liveDashboardSourceForExecutor/);
  assert.match(submissionSources, /claimLiveDashboardConnection\(source\)/);
  assert.match(submissionSources, /buildStructuredImportPayload/);
  assert.match(submissionSources, /当前浏览器容器不属于此连接，请打开已分配浏览器。/);
});
test("独立账号会话通过 Native Messaging 接入新 Chrome Profile", () => {
  const manifest = JSON.parse(read("manifest.json"));
  const browserSessionSources = readBrowserSessionSources();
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
  assert.match(browserSessionSources, /createIsolatedBrowserSessionContainer/);
  assert.match(browserSessionSources, /openContainer/);
  assert.match(browserSessionSources, /createBrowserSessionAgentClient/);
  assert.match(browserSessionSources, /BROWSER_SESSION_CONTAINER_CREATE/);
  assert.match(browserSessionSources, /BROWSER_SESSION_CONTAINER_USE/);
  assert.match(browserSessionSources, /BROWSER_SESSION_CONTAINER_OPEN/);
  assert.match(browserSessionSources, /BROWSER_SESSION_CONTAINER_BEGIN_PAIRING/);
  assert.match(browserSessionSources, /BROWSER_SESSION_CONTAINER_RENAME/);
  assert.match(browserSessionSources, /pairingBaseUrl: pairingUrl\.toString\(\)/);
  assert.match(browserSessionSources, /targetUrl: ""/);
  assert.match(browserSessionSources, /bindingIntent:[\s\S]*targetUrl/);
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
  const connectionSources = readLiveDashboardConnectionSources();
  const contentScript = read("content-script.js");
  assert.match(connectionSources, /getLiveDashboardConnectionSources/);
  assert.match(connectionSources, /\/api\/browser-sessions\/connections\/owned/);
  assert.match(connectionSources, /deviceCredential: context\.deviceCredential/);
  assert.match(connectionSources, /LIVE_DASHBOARD_CONNECTION_PAGE_SYNC/);
  assert.match(contentScript, /pageUrl: location.href/);
  assert.match(contentScript, /LIVE_DASHBOARD_CONNECTION_PAGE_SYNC/);
  assert.doesNotMatch(connectionSources, /LIVE_DASHBOARD_DATA_SOURCES_KEY/);
});


test("P2 系统连接仍由直播大屏管理，并可在所属账号会话中打开", () => {
  const connectionSources = readLiveDashboardConnectionSources();
  const popupHtml = read("popup.html");
  const contentScript = read("content-script.js");
  assert.match(connectionSources, /BROWSER_SESSION_CONNECTIONS_GET/);
  assert.match(connectionSources, /BROWSER_SESSION_CONNECTION_OPEN/);
  assert.match(connectionSources, /registerSharedContainer/);
  assert.match(connectionSources, /openContainer/);
  assert.match(contentScript, /liveDashboardDrawerConnectionList/);
  assert.doesNotMatch(popupHtml, /browserSessionConnectionList/);
});
test("P2 迁移后的连接只允许在插件显式重新绑定，账号会话面板不承担浏览器容器迁移", () => {
  const connectionSources = readLiveDashboardConnectionSources();
  const popup = read("popup.js");
  assert.match(connectionSources, /LIVE_DASHBOARD_CONNECTION_REBIND/);
  assert.match(connectionSources, /connections\/\$\{connectionId\}\/rebind/);
  assert.doesNotMatch(connectionSources, /BROWSER_SESSION_CONNECTION_MIGRATE/);
  assert.doesNotMatch(connectionSources, /targetContainerId/);
  assert.doesNotMatch(popup, /data-browser-session-migrate-id/);
});
test("P2.1 账号会话代理使用 Native Messaging，并允许受信本机工作台配对", () => {
  const manifest = JSON.parse(read("manifest.json"));
  const browserSessionSources = readBrowserSessionSources();
  const client = read("browser-session-launcher-client.js");
  const popup = read("popup.js");
  assert.ok(manifest.permissions.includes("nativeMessaging"));
  assert.ok(manifest.host_permissions.includes("http://127.0.0.1/*"));
  assert.ok(manifest.host_permissions.includes("http://localhost/*"));
  assert.match(browserSessionSources, /createBrowserSessionAgentClient/);
  assert.match(client, /browser_session_agent_not_installed/);
  assert.match(popup, /安装浏览器会话代理/);
});
test("P2.2 结构化提交登记设备凭据并申请连接租约", () => {
  const connectionSources = readLiveDashboardConnectionSources();
  const context = read("browser-session-context.js");
  assert.match(context, /createBrowserSessionCredential/);
  assert.match(context, /deviceCredential/);
  assert.match(context, /includeDeviceCredential = true/);
  assert.match(connectionSources, /credentialFactory: BrowserSessionContext\.createBrowserSessionCredential/);
  assert.match(connectionSources, /\/api\/browser-sessions\/connections\/lease/);
  assert.match(connectionSources, /device:\s*\{/);
  assert.match(connectionSources, /getWorkstationIdentity/);
  assert.match(connectionSources, /workstation\.credential/);
});

test("P2.3 插件定时向服务端发送设备心跳", () => {
  const browserSessionSources = readBrowserSessionSources();
  assert.match(browserSessionSources, /BROWSER_SESSION_HEARTBEAT_ALARM_NAME/);
  assert.match(browserSessionSources, /sendBrowserSessionHeartbeat/);
  assert.match(browserSessionSources, /ensureBrowserSessionHeartbeatAlarm/);
  assert.match(browserSessionSources, /\/api\/browser-sessions\/heartbeat/);
  assert.match(browserSessionSources, /alarm\?\.name === BROWSER_SESSION_HEARTBEAT_ALARM_NAME/);
  assert.match(browserSessionSources, /onStartup[\s\S]*registerBrowserSessionInstallation/);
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
  const connectionSources = readLiveDashboardConnectionSources();
  const popupHtml = read("popup.html");
  assert.match(connectionSources, /BROWSER_SESSION_DEVICE_STATUS_KEY/);
  assert.match(connectionSources, /saveBrowserSessionDeviceStatus/);
  assert.match(connectionSources, /classifyBrowserSessionError/);
  assert.match(connectionSources, /等待运营授权/);
  assert.match(connectionSources, /已被撤销/);
  assert.doesNotMatch(popupHtml, /browserSessionDeviceStatusBadge/);
});


test("选择本机账号会话不会触发服务端设备登记", () => {
  const controller = read("browser-session-controller.js");
  const start = controller.indexOf("async function saveBrowserSessionContainerContext");
  const end = controller.indexOf("async function useBrowserSessionContainer", start);
  const block = controller.slice(start, end);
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
  const autoSubmissionSources = readLiveDashboardAutoSubmissionSources();
  const contentScript = read("content-script.js");

  assert.match(autoSubmissionSources, /prepareScheduledLiveDashboardState/);
  assert.match(autoSubmissionSources, /refreshCaptureTab\(resolution\.tab, executor\)/);
  assert.match(autoSubmissionSources, /LIVE_DASHBOARD_PREPARE_FINAL_SNAPSHOT/);
  assert.match(contentScript, /prepareLiveDashboardFinalSnapshot/);
  assert.match(autoSubmissionSources, /single-tab-script-recovery/);
  assert.match(autoSubmissionSources, /registered-tab-script-recovery/);
  assert.match(contentScript, /await enterDashboardFullscreen\(\)/);
  assert.match(contentScript, /fingerprint === previousFingerprint/);
  assert.match(contentScript, /千川业务全屏数据尚未稳定/);
});


test("电脑身份不再退回浏览器安装实例", () => {
  const browserSessionSources = readBrowserSessionSources();
  assert.match(browserSessionSources, /resolveBrowserSessionWorkstation/);
  assert.match(browserSessionSources, /getWorkstationIdentity/);
  assert.doesNotMatch(browserSessionSources, /legacyBrowserSessionWorkstation/);
  assert.doesNotMatch(browserSessionSources, /return legacyBrowserSessionWorkstation/);
});

test("自动提交保存运行记录，并在侧边栏提供可操作的状态与重试入口", () => {
  const autoSubmissionSources = readLiveDashboardAutoSubmissionSources();
  const contentScript = read("content-script.js");
  const popup = read("popup.js");
  const popupHtml = read("popup.html");
  const manifest = JSON.parse(read("manifest.json"));

  assert.match(autoSubmissionSources, /submissionAttemptsKey/);
  assert.match(autoSubmissionSources, /finalizeLiveDashboardSubmissionAttempt/);
  assert.match(autoSubmissionSources, /executeLiveDashboardFinalizeRun/);
  assert.match(autoSubmissionSources, /browser-sessions\/upload-attempts/);
  assert.match(autoSubmissionSources, /failureNode/);
  assert.match(autoSubmissionSources, /extensionVersion: browserExtensionVersion\(\)/);
  assert.match(contentScript, /当前自动任务/);
  assert.match(contentScript, /结束后延迟/);
  assert.match(contentScript, /立即重试/);
  assert.match(contentScript, /LIVE_DASHBOARD_AUTO_UPLOAD_POLICY_SAVE/);
  assert.match(contentScript, /LIVE_DASHBOARD_AUTO_UPLOAD_RETRY_NOW/);
  assert.match(contentScript, /liveDashboardBindingRequestVersion/);
  assert.match(contentScript, /LIVE_DASHBOARD_AUTO_UPLOAD_ACTIVE_REFRESH_INTERVAL_MS/);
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
  const autoSubmissionSources = readLiveDashboardAutoSubmissionSources();
  const submission = read("live-dashboard-submission.js");
  assert.match(autoSubmissionSources, /autoUploadPoliciesKey/);
  assert.match(autoSubmissionSources, /autoUploadRecordsKey/);
  assert.match(autoSubmissionSources, /LIVE_DASHBOARD_AUTO_UPLOAD_POLICY_SAVE/);
  assert.match(autoSubmissionSources, /LIVE_DASHBOARD_AUTO_UPLOAD_RETRY_NOW/);
  assert.match(autoSubmissionSources, /LiveDashboardSubmission\.planAutoUpload\(/);
  assert.match(autoSubmissionSources, /autoSubmissionKey/);
  assert.match(read("live-dashboard-auto-submission-controller.js"), /route: "\/api\/qianchuan-data-sheets"/);
  assert.match(read("live-dashboard-auto-submission-controller.js"), /pluginSheetAccess\.forSchedule/);
  assert.doesNotMatch(read("live-dashboard-auto-submission-controller.js"), /所选数据单缺少有效排班标识/);
  assert.doesNotMatch(read("live-dashboard-auto-submission-controller.js"), /目标实际数据单缺少排班信息/);
  assert.match(read("live-dashboard-auto-submission-controller.js"), /\$\{route\}\/input-submissions/);
  assert.doesNotMatch(read("live-dashboard-auto-submission-controller.js"), /structured-import/);
  assert.match(submission, /function planAutoUpload/);
  assert.match(submission, /function autoSubmissionKey/);
  assert.match(submission, /function dueDataSheets/);
  assert.match(submission, /const elapsed = nowMs - endAt\.getTime\(\)/);
  assert.doesNotMatch(submission, /if \(!Number\.isInteger\(scheduleEntryId\) \|\| scheduleEntryId <= 0\) return null/);
  assert.doesNotMatch(autoSubmissionSources, /recoverableSchedules/);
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
  const browserSessionSources = readBrowserSessionSources();
  assert.match(browserSessionSources, /\[browserSessionContextKey\]: registeredContext/);
  assert.match(browserSessionSources, /async function recordBrowserSessionUploadAttempt[\s\S]*registerBrowserSessionInstallation\(\)/);
  assert.match(browserSessionSources, /deviceCredential: context\.deviceCredential/);
});
