const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");

const extension = path.join(__dirname, "..", "extensions", "qianchuan-material-capture");
const read = (name) => fs.readFileSync(path.join(extension, name), "utf8");
const readBrowserSessionSources = () =>
  [read("background.js"), read("browser-session-controller.js")].join("\n");
const readLiveDashboardBridgeSources = () =>
  [read("background.js"), read("live-dashboard-bridge-controller.js")].join("\n");

test("数据连接抽屉按连接而非浏览器会话导航", () => {
  const contentScript = read("content-script.js");
  assert.match(contentScript, /\["compass", "抖音罗盘"\]/);
  assert.match(contentScript, /\["qianchuan", "巨量千川"\]/);
  assert.doesNotMatch(contentScript, /\["shop", "抖店"\]/);
  assert.match(contentScript, /refs\.sourceTypeShop\.remove\(\)/);
  assert.match(contentScript, /选择登录会话/);
  assert.match(contentScript, /默认浏览器/);
  assert.match(contentScript, /已有独立会话/);
  assert.match(contentScript, /新建独立会话/);
  assert.match(contentScript, /连接只能在所属浏览器会话中读写/);
  assert.match(contentScript, /liveDashboardConnectionMeta/);
  assert.match(contentScript, /liveDashboardCurrentBrowserSessionMeta/);
  assert.match(contentScript, /当前浏览器会话：/);
  assert.match(contentScript, /liveDashboardDrawerBrowserSession/);
  assert.match(contentScript, /refreshLiveDashboardBrowserSession/);
  assert.match(contentScript, /connectionMeta: app\.querySelector\("#liveDashboardDrawerConnectionMeta"\)/);
  assert.match(contentScript, /liveDashboardSourceBoundSession/);
  assert.match(contentScript, /当前所属会话/);
  assert.match(contentScript, /liveDashboardDrawerUnbind/);
  assert.match(contentScript, /确定解除“/);
  assert.match(contentScript, /不会删除账号会话、浏览器登录态或历史数据/);
  assert.match(contentScript, /refs\.drawerUnbind\.hidden = unbound;/);
  assert.match(contentScript, /refs\.sourceUnbind\.hidden = !isBound;/);
  assert.match(contentScript, /\*\[hidden\]\{display:none!important\}/);
  assert.doesNotMatch(contentScript, /sourceSessionPolicy\.parentElement\.insertBefore/);
});

test("数据连接以平台和全局账号导航，直播间仅作为只读排班范围", () => {
  const contentScript = read("content-script.js");
  const background = read("background.js");

  assert.match(contentScript, /function normalizeLiveDashboardBindingAccounts\(accounts = \[\]\)/);
  assert.match(contentScript, /function liveDashboardConnectionGroups\(sources = \[\]\)/);
  assert.match(contentScript, /function liveDashboardConnectionButton\(source, \{ pinned = false \} = \{\}\)/);
  assert.match(contentScript, /currentPageSource = sources\.find\(\(source\) => isSelectedLiveDashboardPageConnected\(source\)\)/);
  assert.match(contentScript, /label\.textContent = "当前页"/);
  assert.match(contentScript, /liveDashboardSourceTypeLabel\(group\.sourceType\) \+ "（" \+ group\.sources\.length \+ "）"/);
  assert.match(contentScript, /refs\.sourceRoom\?\.closest\("label"\)\?\.remove\(\)/);
  assert.doesNotMatch(contentScript, /refs\.sourceRoom\.addEventListener/);
  assert.match(contentScript, /每个数据连接由“平台 \+ 全局账号”唯一确定/);
  assert.match(contentScript, /liveDashboardSourceAccountScope/);
  assert.match(contentScript, /请选择全局账号/);
  assert.match(contentScript, /liveDashboardAccountById\(refs\.sourceAccount\.value\)/);
  assert.match(contentScript, /function liveDashboardSchedulesForScope/);
  assert.match(contentScript, /Number\(entry\.accountId\) === canonicalAccountId/);
  assert.match(background, /async function loadBindingCatalog\(\)/);
  assert.match(background, /await loadBindingCatalog\(\)/);
  assert.doesNotMatch(background, /requestScheduleOptions/);
  assert.match(background, /liveAccounts,/);
});

test("账号会话只负责打开、重命名和删除本机 Chrome Profile，不提供假切换", () => {
  const popup = read("popup.js");
  const browserSessionSources = readBrowserSessionSources();
  assert.doesNotMatch(popup, /data-browser-session-use-id/);
  assert.doesNotMatch(popup, /切换到此会话/);
  assert.match(popup, /打开会话/);
  assert.match(popup, /会话 \$\{sessionCode\}/);
  assert.match(popup, /请从其他会话删除/);
  assert.match(browserSessionSources, /不能在当前浏览器中切换账号会话，请打开目标会话窗口/);
});

test("抖店同行采集不再作为直播看板数据连接", () => {
  const manifest = JSON.parse(read("manifest.json"));
  const context = read("browser-session-context.js");
  const background = read("background.js");
  const policy = fs.readFileSync(
    path.join(__dirname, "..", "src", "services", "browser-session-connection-policy.js"),
    "utf8"
  );
  assert.ok(manifest.host_permissions.includes("https://fxg.jinritemai.com/*"));
  assert.ok(
    manifest.content_scripts.some((entry) => entry.matches.includes("https://fxg.jinritemai.com/*"))
  );
  assert.match(context, /"shop"/);
  assert.match(background, /COLLECTOR_SOURCE_TYPES/);
  assert.doesNotMatch(policy, /shop_session_exclusive/);
  assert.doesNotMatch(policy, /"shop"/);
  assert.match(policy, /compass_session_limit/);
});

test("未匹配当前页面的数据连接不会展示、缓存或上传字段", () => {
  const manifest = JSON.parse(read("manifest.json"));
  const contentScript = read("content-script.js");
  const bridgeSources = readLiveDashboardBridgeSources();

  assert.ok(
    manifest.content_scripts.some((entry) => entry.js.includes("live-dashboard-page-scope.js"))
  );
  assert.match(contentScript, /function liveDashboardDataScope/);
  assert.match(contentScript, /当前页面不属于所选数据连接，未读取字段/);
  assert.match(contentScript, /未读取也不展示字段/);
  assert.match(contentScript, /sameDashboardPageUrl/);
  assert.match(bridgeSources, /matchStatus: pageMatches\.length > 1 \? "page_ambiguous" : "page_unmatched"/);
  assert.match(bridgeSources, /未保存或上传本页字段/);
});

test("自动上传工作区始终以所选连接的实际数据单呈现状态和操作", () => {
  const contentScript = read("content-script.js");

  assert.match(contentScript, /payload: \{ executorInstanceId: selectedExecutor\.id \}/);
  assert.match(contentScript, /当前自动任务/);
  assert.match(contentScript, /结束后延迟/);
  assert.match(contentScript, /实际数据单 #\$\{sheetId\} · 第\$\{segment\}段/);
  assert.match(contentScript, /aria-label=\\"自动上传延迟分钟数\\"/);
  assert.doesNotMatch(contentScript, /aria-label=\\"减少自动上传延迟\\"/);
  assert.doesNotMatch(contentScript, /aria-label=\\"增加自动上传延迟\\"/);
  assert.doesNotMatch(contentScript, /auto-upload-delay input::-webkit-inner-spin-button/);
  assert.match(contentScript, /正在上传，暂不能调整本段延迟/);
  assert.match(contentScript, /LIVE_DASHBOARD_AUTO_UPLOAD_POLICY_SAVE/);
  assert.match(contentScript, /LIVE_DASHBOARD_AUTO_UPLOAD_RETRY_NOW/);
  assert.match(contentScript, /setLiveDashboardAutoUploadRefresh/);
  assert.match(contentScript, /LIVE_DASHBOARD_AUTO_UPLOAD_REFRESH_INTERVAL_MS = 30 \* 1000/);
});
