const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const extensionRoot = path.join(__dirname, "..", "extensions", "qianchuan-material-capture");
const collectorBuilderConfigPath = path.join(__dirname, "..", "desktop", "collector", "electron-builder.yml");

function readExtensionFile(name) {
  return fs.readFileSync(path.join(extensionRoot, name), "utf8");
}

function readCompetitorPageSources() {
  return [
    "content-script.js",
    "capture-lab-page-adapter.js",
    "competitor-page-message-controller.js",
    "competitor-category-page-adapter.js",
    "compass-competitor-page-adapter.js",
    "buyin-candidate-page-adapter.js",
    "buyin-search-page-adapter.js",
    "buyin-profile-page-adapter.js",
    "buyin-capture-coordinator.js",
  ].map(readExtensionFile).join("\n");
}

function readBackgroundSources() {
  return [
    "background.js",
    "collector-page-capture-controller.js",
    "collector-task-runner.js",
  ].map(readExtensionFile).join("\n");
}

const extensionManifest = JSON.parse(readExtensionFile("manifest.json"));
const extensionVersionPattern = /BROWSER_EXTENSION_VERSION = chrome\.runtime\.getManifest\(\)\.version/;

test("同行采集插件关闭旧本地排程并把任务交给 collector runtime", () => {
  const manifest = extensionManifest;
  const background = readBackgroundSources();
  const contentScript = readCompetitorPageSources();
  const client = readExtensionFile("browser-session-launcher-client.js");

  assert.equal(manifest.key.startsWith("MIIBIjAN"), true);
  assert.match(contentScript, extensionVersionPattern);
  assert.match(background, /COMPETITOR_SCHEDULE_MIGRATION_KEY/);
  assert.match(background, /migrateLegacyCompetitorSchedule\(\)\.catch/);
  assert.doesNotMatch(background.slice(0, background.indexOf("function normalizeBaseUrl")), /restoreCompetitorAlarm\(/);
  assert.match(background, /reason: "collector_runtime_is_the_only_competitor_scheduler"/);
  assert.match(background, /LEGACY_COMPETITOR_MESSAGE_TYPES/);
  assert.match(background, /errorCode: "competitor_collection_migrated"/);
  assert.match(background, /registerCollectorSourcesForCurrentContext/);
  assert.match(background, /runCollectorTaskForTab/);
  assert.match(background, /COLLECTOR_TASK_CAPTURE_MESSAGE/);
  assert.match(background, /collectorBuyinResultSnapshot/);
  assert.match(background, /chrome\.tabs\.update\(tab\.id, \{ url: profile\.profileUrl \}\)/);
  assert.match(client, /registerCollectorSource/);
  assert.match(client, /takeCollectorTask/);
  assert.match(client, /completeCollectorTask/);
  assert.match(client, /failCollectorTask/);
  assert.doesNotMatch(background, /COMPETITOR_COLLECTION_SESSION_BIND/);
  assert.doesNotMatch(background, /competitorCollectionSessionV2/);
  assert.match(background, /runCollectionSessionTaskForTab/);
  assert.match(background, /COMPETITOR_COLLECTION_PROTOCOL_VERSION = 3/);
  assert.match(background, /COLLECTOR_SESSION_CATEGORY_EVIDENCE_MESSAGE/);
  assert.match(background, /terminalSessionBootstrapPayloadFromUrl/);
  assert.match(background, /bootstrapTerminalSessionContext/);
  assert.match(background, /terminalSessionBootstrapByTab/);
  assert.doesNotMatch(background, /identityFingerprint/);
  assert.doesNotMatch(background, /accessAccountId/);
  assert.match(client, /takeNextCollectionTask/);
  assert.match(client, /completeCollectionTask/);
  assert.match(client, /failCollectionTask/);
  assert.match(client, /takeNextIdentityLookupTask/);
  assert.match(client, /completeIdentityLookupTask/);
  assert.match(client, /failIdentityLookupTask/);
  assert.match(contentScript, /collectCompassIdentityCandidates/);
  assert.match(background, /resolveCompassIdentityCandidates/);
  assert.match(background, /async function ensureCompassIdentityMainBridge\(tab\)/);
  assert.match(background, /world: "MAIN"/);
  assert.match(background, /await ensureCollectorContentScript\(tab\);\s*await ensureCompassIdentityMainBridge\(tab\);/);
  assert.match(background, /validation\.closeAfterSuccess === true/);
  assert.match(background, /chrome\.tabs\?\.remove/);
  assert.doesNotMatch(background, /cookie\s*:/i);
});

test("插件不再提供同行直采入口，工作台是唯一手动建单路径", () => {
  const background = readBackgroundSources();
  const popupHtml = readExtensionFile("popup.html");
  const popup = readExtensionFile("popup.js");
  const route = fs.readFileSync(
    path.join(__dirname, "..", "src", "routes", "competitor-collection.js"),
    "utf8"
  );

  assert.doesNotMatch(popupHtml, /同行手动采集/);
  assert.doesNotMatch(popupHtml, /competitorManual/);
  assert.doesNotMatch(popup, /competitorManual/);
  assert.doesNotMatch(popup, /COMPETITOR_MANUAL_CAPTURE/);
  assert.match(
    background,
    /LEGACY_COMPETITOR_MESSAGE_TYPES\s*=\s*new Set\(\[[\s\S]*"COMPETITOR_MANUAL_CAPTURE"/
  );
  assert.match(
    background,
    /LEGACY_COMPETITOR_MESSAGE_TYPES\s*=\s*new Set\(\[[\s\S]*"COMPETITOR_CAPTURE_ACTIVE_TAB"/
  );
  assert.doesNotMatch(background, /message\.type === "COMPETITOR_MANUAL_CAPTURE"/);
  assert.doesNotMatch(background, /message\.type === "COMPETITOR_CAPTURE_ACTIVE_TAB"/);
  assert.match(route, /router\.post\("\/targets\/:id\/manual-runs"/);
});

test("采集终端安装包内置插件，独立会话能自动加载执行器", () => {
  const builderConfig = fs.readFileSync(collectorBuilderConfigPath, "utf8");
  const collectorMain = fs.readFileSync(
    path.join(__dirname, "..", "desktop", "collector", "main.js"),
    "utf8"
  );

  assert.match(builderConfig, /from: extensions\/qianchuan-material-capture/);
  assert.match(builderConfig, /to: scripts\/extension/);
  assert.match(builderConfig, /filter:\s*\n\s*- "\*\*\/\*"/);
  assert.match(collectorMain, /syncBundledExtension/);
  assert.match(collectorMain, /refreshExtensionBeforeNextCollectionRun/);
});

test("同行页面适配器基于已验证的 Buyin 与罗盘达人榜单 DOM 写结果", () => {
  const content = readCompetitorPageSources();
  const background = readBackgroundSources();

  assert.match(content, extensionVersionPattern);
  assert.match(content, /host\.dataset\.version = BROWSER_EXTENSION_VERSION/);
  assert.match(content, /COLLECTOR_TASK_PING/);
  assert.match(content, /COLLECTOR_TASK_CAPTURE/);
  assert.match(content, /COLLECTOR_SESSION_CATEGORY_EVIDENCE/);
  assert.match(content, /collectBuyinCategoryCatalog/);
  assert.match(content, /CATEGORY_CATALOG_MAX_NODES\s*=\s*10000/);
  assert.match(content, /BUYIN_CATEGORY_CATALOG_ATTEMPTS\s*=\s*3/);
  assert.match(
    content,
    /for \(const candidate of value\) \{\s*\/\/[^\n]*\n\s*\/\/[^\n]*\n\s*if \(output\.length >= CATEGORY_CATALOG_MAX_NODES\) return output;/
  );
  assert.match(content, /bestBuyinCategoryRoot/);
  assert.match(content, /精选联盟未返回可识别的类目目录/);
  assert.match(content, /collectCompassCategoryCapability/);
  assert.match(content, /COMPASS_CATEGORY_CAPABILITY_ATTEMPTS\s*=\s*10/);
  assert.match(content, /#_manual__category\[role='combobox'\]/);
  assert.match(content, /aria-checked='true'\]\[data-path-key\]/);
  assert.match(content, /openCompassCategoryMenuIfNeeded/);
  assert.match(content, /closeCompassCategoryMenu/);
  assert.match(content, /await collectCompassCategoryCapability\(\)/);
  assert.match(content, /captureCollectorTask/);
  assert.match(content, /captureBuyinCompetitor/);
  assert.match(content, /requestBuyinIdentityCandidatesFromMainWorld/);
  assert.match(content, /stableIdentityValues\.includes\(normalizedKeyword\)/);
  assert.match(content, /const limit = 20;/);
  assert.match(background, /async function ensureBuyinIdentityMainBridge\(tab\)/);
  assert.match(background, /BUYIN_IDENTITY_MAIN_BRIDGE_FILE/);
  const buyinIdentityBridge = extensionManifest.content_scripts.find((entry) =>
    entry.js?.includes("buyin-identity-main-bridge.js")
  );
  assert.equal(buyinIdentityBridge?.world, "MAIN");
  assert.match(readExtensionFile("buyin-identity-main-bridge.js"), /__reactFiber\$/);
  assert.match(readExtensionFile("buyin-identity-main-bridge.js"), /authorBase\.author_id/);
  assert.match(content, /function waitForInputValueSettled\(input, expectedValue, timeoutMs = 5000\)/);
  assert.match(content, /async function waitForBuyinSearchPageReady\(timeoutMs = 20000\)/);
  assert.match(content, /const input = await waitForBuyinSearchPageReady\(\)/);
  assert.match(content, /await waitForInputValueSettled\(input, safeKeyword\)/);
  assert.match(content, /async function waitForBuyinSearchButton\(timeoutMs = 8000\)/);
  assert.match(content, /async function waitForBuyinSearchResult\(previousSignature, timeoutMs = 12000\)/);
  assert.match(content, /now\(\) - changedAt >= 1000/);
  assert.match(content, /if \(!emptySince\) emptySince = now\(\);/);
  assert.match(content, /emptyStable = emptySince && now\(\) - emptySince >= 900/);
  assert.match(content, /kind: "creator_not_found"/);
  assert.match(content, /runBuyinSearchAndEvaluate\(fallbackName, \{ exactNameOnly: true \}\)/);
  assert.match(content, /fallbackBy: "exact_creator_name"/);
  assert.match(content, /normalizeInlineText\(item\.name\)\.toLowerCase\(\) === normalizedKeyword/);
  assert.match(content, /isCompassCompetitorRankPage/);
  assert.match(content, /compassDomDiagnostic/);
  assert.match(content, /COMPASS_RANK_REQUIRED_HEADERS/);
  assert.match(content, /function captureCompassCompetitor/);
  assert.match(content, /function openCompassCompetitorDetail/);
  assert.match(content, /async function waitForCompassRankResultsSettled\(previousSignature, timeoutMs = 12000\)/);
  assert.match(content, /await waitForInputValueSettled\(input, query\)/);
  assert.match(content, /罗盘搜索结果未刷新完成，未进入详情采集/);
  assert.match(content, /function collectCompassIdentityCandidates/);
  assert.match(content, /requestCompassIdentityCandidatesFromMainWorld/);
  assert.match(content, /COMPASS_IDENTITY_LOOKUP_REQUEST_EVENT/);
  assert.match(content, /function compassAuthorFromRow/);
  assert.match(content, /author\.author_id/);
  assert.match(content, /const avatar = imageUrlFromElement\(row\?\.querySelector\?\.\("img"\)\)/);
  assert.match(content, /avatar: record\.avatar \|\| ""/);
  assert.match(readExtensionFile("manifest.json"), /compass-identity-main-bridge\.js/);
  assert.match(readExtensionFile("compass-identity-main-bridge.js"), /__reactFiber\$/);
  assert.match(readExtensionFile("compass-identity-main-bridge.js"), /author\.author_id/);
  assert.match(readExtensionFile("compass-identity-main-bridge.js"), /\.map\(\(row, rowIndex\) =>/);
  assert.match(readExtensionFile("compass-identity-main-bridge.js"), /rowIndex,/);
  assert.match(readExtensionFile("compass-identity-main-bridge.js"), /comparable\(candidate\.name\) !== comparable\(visible\.name\)/);
  assert.match(readExtensionFile("compass-identity-main-bridge.js"), /const seeds = \[row, \.\.\.row\.querySelectorAll\("\*"\)\]/);
  assert.match(readExtensionFile("compass-identity-main-bridge.js"), /async function waitForRankResultsSettled\(beforeSignature, timeoutMs = 12000\)/);
  assert.match(readExtensionFile("compass-identity-main-bridge.js"), /await sleep\(700\)/);
  assert.match(readExtensionFile("compass-identity-main-bridge.js"), /await waitForRankResultsSettled\(beforeSignature\)/);
  assert.match(readExtensionFile("compass-identity-main-bridge.js"), /comparable\(input\.value\) === comparable\(query\)/);
  assert.match(readExtensionFile("compass-identity-main-bridge.js"), /currentCandidates\.some\(\(candidate\) => comparable\(candidate\.name\) === comparable\(query\)\)/);
  assert.match(readExtensionFile("compass-identity-main-bridge.js"), /window\[INSTALLED_KEY\] === BRIDGE_VERSION/);
  assert.doesNotMatch(readExtensionFile("compass-identity-main-bridge.js"), /comparable\(visible\.name\) !== expected/);
  assert.match(background, /\[identity-lookup\] receipt/);
  assert.match(background, /delivery === "delivered"/);
  assert.match(content, /IDENTITY_LOOKUP_SEARCH_COMPASS/);
  assert.match(content, /IDENTITY_LOOKUP_OPEN_COMPASS_CANDIDATE/);
  assert.match(content, /aurora-table-measure-row/);
  assert.match(readExtensionFile("compass-identity-main-bridge.js"), /headers\.indexOf\("账号"\)/);
  assert.match(content, /达人名/);
  assert.match(content, /requestCompassIdentityCandidatesFromMainWorld/);
  assert.match(content, /罗盘已返回同名企业号，但未回显与当前目标绑定的 Author ID/);
  assert.match(background, /errorCode: "TARGET_IDENTITY_UNCONFIRMED"/);
  assert.match(background, /SEARCH_RESULT_EMPTY_UNCONFIRMED/);
  assert.match(background, /collectorBuyinSearchEvidence/);
  assert.match(content, /snapshotState: "records"/);
  assert.match(background, /详情页只属于实际采集阶段/);
  assert.match(background, /candidate\.name \|\| candidate\.accountName/);
  assert.doesNotMatch(content, /errorCode: "dom_adapter_unverified"/);
  assert.match(content, /errorCode: "login_required"/);
  assert.match(readBackgroundSources(), /collectorDiagnosticSummary/);
  assert.match(readBackgroundSources(), /COLLECTOR_TASK_OPEN_COMPASS_DETAIL/);
  assert.match(readBackgroundSources(), /Fetch\.enable/);
  assert.match(readBackgroundSources(), /Fetch\.requestPaused/);
  assert.match(readBackgroundSources(), /Fetch\.getResponseBody/);
  assert.match(readBackgroundSources(), /Fetch\.continueRequest/);
  assert.match(readBackgroundSources(), /Fetch\.disable/);
  assert.match(readBackgroundSources(), /Runtime\.evaluate/);
  assert.match(readBackgroundSources(), /COMPASS_DETAIL_CLICK_NOT_DELIVERED/);
  assert.match(readBackgroundSources(), /COMPASS_DETAIL_TARGET_PREPARE_TIMEOUT/);
  assert.match(readBackgroundSources(), /COMPASS_DETAIL_NO_TRANSITION/);
  assert.match(readBackgroundSources(), /COMPASS_DETAIL_DEBUGGER_UNAVAILABLE/);
  assert.match(readBackgroundSources(), /async function readCompassDetailProfileUrlFromFetch/);
  assert.match(readBackgroundSources(), /function isBuyinDarenProfileUrl/);
  assert.match(readBackgroundSources(), /xdLogin/);
  assert.match(readBackgroundSources(), /async function waitForCompassDetailProfileTab/);
  assert.match(readBackgroundSources(), /罗盘实际返回的是 xdLogin 包装地址/);
  assert.match(readBackgroundSources(), /const detailPageUrl = String\(readyTab\.url \|\| ""\)/);
  assert.match(readBackgroundSources(), /BUYIN_COMPETITOR_CAPTURE/);
});

test("精选联盟权限或工作台路由异常不能伪装成会话登录失效", () => {
  const content = readCompetitorPageSources();
  const background = readBackgroundSources();

  assert.match(content, /function isBuyinWorkbenchMismatch\(\)/);
  assert.match(content, /errorCode: "SESSION_AUTH_EXPIRED"/);
  assert.match(content, /errorCode: "ACCOUNT_PERMISSION_DENIED"/);
  assert.match(content, /errorCode: "TARGET_ROUTE_UNAVAILABLE"/);
  assert.match(content, /loginRequired: false/);
  assert.match(background, /status: capture\.loginRequired \? "login_required" : "failed"/);
});

test("同行采集会话任务缺少 target.sourceType 时按页面路由补齐", () => {
  const background = readBackgroundSources();

  assert.match(background, /function collectorTaskWithPageSourceType\(task, pageRoute\)/);
  assert.match(background, /sourceType: String\(pageRoute \|\| ""\)\.trim\(\)/);
  assert.match(background, /captureBuyinCollectorTask\(tab, effectiveTask\)/);
  assert.match(background, /payload: \{ task: effectiveTask \}/);
  assert.match(background, /pageRoute,/);
});

test("管理器模型：插件被动响应分派并上报执行器版本", () => {
  const background = readBackgroundSources();
  const content = readExtensionFile("content-script.js");

  assert.match(background, /COLLECTION_SESSION_DISPATCH_ALARM/);
  assert.match(background, /ensureCollectionSessionDispatchAlarm/);
  assert.match(background, /pollCollectionSessionTaskOnce/);
  assert.match(background, /pluginVersion: String\(chrome\.runtime\?\.getManifest\?\.\(\)\?\.version \|\| ""\)/);
  assert.doesNotMatch(background, /_sourceTypeFilledBy/);
  assert.doesNotMatch(content, /recv=/);
});
