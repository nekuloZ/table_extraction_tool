if (typeof importScripts === "function") {
  importScripts("browser-session-context.js");
  importScripts("browser-session-launcher-client.js");
  importScripts("browser-session-binding-wizard-state.js");
  importScripts("browser-session-binding-orchestrator.js");
  importScripts("browser-session-profile-bootstrap.js");
  importScripts("browser-session-binding-cancellation.js");
  importScripts("live-dashboard-submission.js");
  importScripts("live-dashboard-page-scope.js");
  importScripts("live-comment-store.js");
  importScripts("terminal-session-page-evidence.js");
}

const BrowserSessionContext = globalThis.BrowserSessionContext;
const BrowserSessionLauncherClient = globalThis.BrowserSessionLauncherClient;
const BrowserSessionBindingWizardState = globalThis.BrowserSessionBindingWizardState;
const BrowserSessionBindingOrchestrator = globalThis.BrowserSessionBindingOrchestrator;
const BrowserSessionProfileBootstrap = globalThis.BrowserSessionProfileBootstrap;
const BrowserSessionBindingCancellation = globalThis.BrowserSessionBindingCancellation;
const LiveDashboardSubmission = globalThis.LiveDashboardSubmission;
const LiveDashboardPageScope = globalThis.LiveDashboardPageScope;
const LiveCommentStore = globalThis.LiveCommentStore;
const TerminalSessionPageEvidence = globalThis.TerminalSessionPageEvidence;
const DEFAULT_BASE_URL = "http://159.75.92.235:27890";
const SUPPORTED_WORKBENCH_ORIGINS = new Set([
  "http://159.75.92.235:27890",
  "http://127.0.0.1:27890",
  "http://localhost:27890",
  "http://127.0.0.1:27910",
]);
const EXECUTOR_KEY = "captureExecutor";
const ACTIVE_TASK_KEY = "activeCaptureTask";
const CAPTURE_LAB_CONFIG_KEY = "captureLabSchedule";
const CAPTURE_LAB_EXECUTORS_KEY = "captureLabExecutors";
const CAPTURE_LAB_ALARM_NAME = "capture-lab-scheduled-run";
const COMPETITOR_SCHEDULE_KEY = "competitorSchedule";
const COMPETITOR_ALARM_NAME = "competitor-scheduled-backfill";
const COMPETITOR_SCHEDULE_MIGRATION_KEY = "competitorScheduleMigratedToCollectorRuntimeV1";
const IMAGE_CLEANUP_SETTINGS_KEY = "captureImageCleanupSettings";
const CAPTURE_DOWNLOAD_REGISTRY_KEY = "captureDownloadRegistry";
const IMAGE_CLEANUP_ALARM_NAME = "capture-image-cleanup-daily";
const DEFAULT_CAPTURE_LAB_INTERVAL_MS = 30 * 60 * 1000;
const DEFAULT_COMPETITOR_SCHEDULE_TIME = "03:00";
const COMPETITOR_BACKFILL_BATCH_LIMIT = 5;
const DEFAULT_CAPTURE_SCHEDULE_MINUTE = 30;
const DEFAULT_CAPTURE_SCHEDULE_MODE = "half_hourly";
const DEFAULT_CAPTURE_PROFILE_ID = "qianchuan_material";
const DEFAULT_IMAGE_RETENTION_DAYS = 7;
const DEFAULT_IMAGE_CLEANUP_TIME = "03:30";
const IMAGE_RETENTION_OPTIONS = new Set([3, 7, 30]);
const LIVE_DASHBOARD_BRIDGE_STATE_KEY = "liveDashboardBridgeStates";
const BROWSER_SESSION_CONTEXT_KEY = "browserSessionContext";
const BROWSER_SESSION_DEVICE_STATUS_KEY = "browserSessionDeviceStatus";
const BROWSER_SESSION_HEARTBEAT_ALARM_NAME = "browser-session-heartbeat";
const BROWSER_SESSION_HEARTBEAT_PERIOD_MINUTES = 1;
const LIVE_DASHBOARD_SUBMISSIONS_KEY = "liveDashboardSubmissions";
const LIVE_DASHBOARD_SUBMISSION_ATTEMPTS_KEY = "liveDashboardSubmissionAttempts";
const LIVE_DASHBOARD_AUTO_UPLOAD_POLICIES_KEY = "liveDashboardAutoUploadPoliciesV1";
const LIVE_DASHBOARD_AUTO_UPLOAD_RECORDS_V2_KEY = "liveDashboardAutoUploadRecordsV2";
const LIVE_DASHBOARD_AUTO_UPLOAD_SCHEMA_VERSION = 1;
const LIVE_DASHBOARD_AUTO_UPLOAD_RECORDS_SCHEMA_VERSION = 2;
const LIVE_DASHBOARD_FINALIZE_LAST_RUN_KEY = "liveDashboardFinalizeLastRun";
const LIVE_DASHBOARD_FINALIZE_ALARM_NAME = "live-dashboard-structured-finalize";
const LIVE_DASHBOARD_FINALIZE_PERIOD_MINUTES = 1;
const LIVE_DASHBOARD_BRIDGE_UPLOAD_INTERVAL_MS = 30 * 1000;
const CONTENT_SCRIPT_FILE = "content-script.js";
const COMPASS_IDENTITY_MAIN_BRIDGE_FILE = "compass-identity-main-bridge.js";
const CONTENT_SCRIPT_READY_MESSAGE = "QIANCHUAN_CAPTURE_SCRIPT_PING";
const COLLECTOR_TASK_PING_MESSAGE = "COLLECTOR_TASK_PING";
const COLLECTOR_TASK_CAPTURE_MESSAGE = "COLLECTOR_TASK_CAPTURE";
const COLLECTOR_SESSION_CATEGORY_EVIDENCE_MESSAGE = "COLLECTOR_SESSION_CATEGORY_EVIDENCE";
const COLLECTOR_SOURCE_TYPES = new Set(["buyin", "compass"]);
const COMPETITOR_COLLECTION_PROTOCOL_VERSION = 3;
const collectorTaskTabs = new Map();
const terminalSessionBootstrapByTab = new Map();
const LEGACY_COMPETITOR_MESSAGE_TYPES = new Set([
  "COMPETITOR_STATUS",
  "COMPETITOR_SCHEDULE_STATUS",
  "COMPETITOR_SCHEDULE_START",
  "COMPETITOR_SCHEDULE_STOP",
  "COMPETITOR_SCHEDULE_RUN_ONCE",
  "COMPETITOR_OPEN_BUYIN",
  "COMPETITOR_CAPTURE_ACTIVE_TAB",
]);
const BUYIN_COMPETITOR_DEFAULT_PAGE =
  "https://buyin.jinritemai.com/dashboard/servicehall/daren-square?previous_page_name=3&previous_page_type=4";

function buyinProfileUrl(uid) {
  if (!uid) return "";
  return `https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=${encodeURIComponent(
    uid
  )}&enter_from=1&scene=1&author_type=1`;
}

const PAGE_STATE_TIMEOUT_MS = 1500;
const PAGE_INJECT_TIMEOUT_MS = 3000;
const CAPTURE_TAB_SETTLE_MS = 900;
const HEAVY_CAPTURE_TAB_SETTLE_MS = 1800;
const CAPTURE_EXECUTOR_GAP_MS = 1200;
const HEAVY_CAPTURE_EXECUTOR_GAP_MS = 3200;
const SCREENSHOT_RETRY_DELAYS_MS = [1200, 2000, 3200, 5000];
const COMPASS_DETAIL_RESPONSE_BODY_RETRY_DELAYS_MS = [0, 250, 750, 1500];
const SCREENSHOT_FOCUS_SETTLE_MS = 600;
const COMPETITOR_CDP_SETTLE_MS = 1500;
const DEBUGGER_PROTOCOL_VERSION = "1.3";
const RECEIVER_MISSING_RE =
  /Receiving end does not exist|Could not establish connection|No tab with id|Extension context invalidated/i;
const AUTO_FOLLOW_PROFILE_IDS = new Set([
  "qianchuan_dashboard",
  "compass_live_dashboard",
]);
const SCREENSHOT_PROFILE_IDS = new Set(["qianchuan_dashboard"]);
const CAPTURE_PAGE_PROFILES = {
  qianchuan_material: {
    id: "qianchuan_material",
    label: "千川素材页",
    tabUrlPatterns: ["https://qianchuan.jinritemai.com/uni-prom/detail*"],
    isValidUrl: isQianchuanCaptureUrl,
    sameTargetUrl: sameQianchuanTaskUrl,
    defaultTabs: ["live_room", "video", "aigc"],
    defaultUrl: "https://qianchuan.jinritemai.com/uni-prom/detail",
  },
  qianchuan_dashboard: {
    id: "qianchuan_dashboard",
    label: "千川大屏",
    tabUrlPatterns: ["https://qianchuan.jinritemai.com/board-next*"],
    isValidUrl: isQianchuanDashboardUrl,
    sameTargetUrl: sameQianchuanDashboardUrl,
    defaultTabs: ["qianchuan_dashboard_structured"],
    defaultUrl: "https://qianchuan.jinritemai.com/board-next",
  },
  compass_live_dashboard: {
    id: "compass_live_dashboard",
    label: "直播大屏",
    tabUrlPatterns: ["https://compass.jinritemai.com/screen/live/talent*"],
    isValidUrl: isCompassLiveDashboardUrl,
    sameTargetUrl: sameCompassLiveDashboardUrl,
    defaultTabs: ["live_dashboard_structured"],
    defaultUrl: "https://compass.jinritemai.com/screen/live/talent",
  },
};

chrome.runtime.onInstalled.addListener((details) => {
  if (details?.reason === "install") {
    chrome.storage.sync.set({
      baseUrl: DEFAULT_BASE_URL,
    });
  }
  restoreCaptureLabAlarm();
  migrateLegacyCompetitorSchedule().catch(() => {});
  restoreImageCleanupAlarm();
  restoreLiveDashboardFinalizeAlarm();
  registerBrowserSessionInstallation()
    .then(() => registerCollectorSourcesForCurrentContext())
    .catch(() => {});
});

chrome.runtime.onStartup.addListener(() => {
  restoreCaptureLabAlarm();
  migrateLegacyCompetitorSchedule().catch(() => {});
  restoreImageCleanupAlarm();
  restoreLiveDashboardFinalizeAlarm();
  registerBrowserSessionInstallation()
    .then(() => registerCollectorSourcesForCurrentContext())
    .catch(() => {});
});

function normalizeBaseUrl(value, { fallbackToDefault = false } = {}) {
  const raw = String(value || DEFAULT_BASE_URL).trim();
  try {
    const url = new URL(raw);
    if (
      url.username ||
      url.password ||
      !SUPPORTED_WORKBENCH_ORIGINS.has(url.origin)
    ) {
      throw new Error("unsupported workbench origin");
    }
    return url.origin;
  } catch (_error) {
    if (fallbackToDefault) return DEFAULT_BASE_URL;
    throw new Error(
      "工作台地址仅支持生产服务、本机 http://127.0.0.1:27890 / http://localhost:27890，或预览隧道 http://127.0.0.1:27910"
    );
  }
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function migrateLegacyCompetitorSchedule() {
  const alarms = alarmApi();
  await alarms?.clear?.(COMPETITOR_ALARM_NAME);
  const stored = await chrome.storage.local.get([COMPETITOR_SCHEDULE_MIGRATION_KEY]);
  if (stored[COMPETITOR_SCHEDULE_MIGRATION_KEY]) return stored[COMPETITOR_SCHEDULE_MIGRATION_KEY];
  const migrated = {
    migratedAt: new Date().toISOString(),
    reason: "collector_runtime_is_the_only_competitor_scheduler",
  };
  await chrome.storage.local.remove([COMPETITOR_SCHEDULE_KEY]);
  await chrome.storage.local.set({ [COMPETITOR_SCHEDULE_MIGRATION_KEY]: migrated });
  return migrated;
}

function collectorSourceTypeForUrl(value) {
  try {
    const url = new URL(String(value || ""));
    if (url.hostname === "buyin.jinritemai.com") return "buyin";
    if (url.hostname === "compass.jinritemai.com") return "compass";
  } catch (_error) {
    // 由调用方在页面加载完成后再次尝试。
  }
  return "";
}

function collectorConnectionFromRow(connection = {}, context = {}) {
  const connectionId = BrowserSessionContext.normalizeOptionalConnectionId(connection.connectionId);
  const sourceType = String(connection.sourceType || "").trim().toLowerCase();
  const roomName = String(connection.roomName || "").trim();
  const accountName = String(connection.accountName || "").trim();
  const containerId = String(connection.containerId || "").trim();
  if (!COLLECTOR_SOURCE_TYPES.has(sourceType) || !roomName || !accountName || !containerId) return null;
  if (containerId !== String(context.containerId || "").trim()) return null;
  return {
    ...(connectionId ? { connectionId } : {}),
    sourceType,
    roomName,
    accountName,
    containerId,
  };
}

async function getCollectorConnectionSources() {
  const context = await registerBrowserSessionInstallation();
  const connections = await requestBrowserSessionJson("/api/browser-sessions/connections/owned", {
    method: "POST",
    body: {
      installationId: context.installationId,
      deviceCredential: context.deviceCredential,
    },
  });
  return {
    context,
    connections: (Array.isArray(connections) ? connections : [])
      .map((connection) => collectorConnectionFromRow(connection, context))
      .filter(Boolean),
  };
}

async function registerCollectorSourcesForCurrentContext() {
  const { context, connections } = await getCollectorConnectionSources();
  const client = getBrowserSessionLauncherClient();
  const sources = [];
  for (const connection of connections) {
    sources.push(
      await client.registerCollectorSource({
        installationId: context.installationId,
        deviceCredential: context.deviceCredential,
        connection,
      })
    );
  }
  return sources;
}

async function ensureCollectorContentScript(tab) {
  try {
    const response = await sendTabMessage(tab.id, { type: COLLECTOR_TASK_PING_MESSAGE });
    if (response?.ok) return response;
  } catch (error) {
    if (!isReceiverMissingError(error)) throw error;
  }
  if (!chrome.scripting?.executeScript) {
    throw new Error("当前插件没有 scripting 权限，请在 chrome://extensions 重新加载扩展。");
  }
  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    files: [CONTENT_SCRIPT_FILE],
  });
  await wait(500);
  return sendTabMessage(tab.id, { type: COLLECTOR_TASK_PING_MESSAGE });
}

// 静态 MAIN world script 只会在页面导航时注入。扩展刚更新而罗盘页一直
// 未刷新的情况下，企业号查询仍需显式补注入，否则 content script 的事件会
// 没有接收端，界面只会停在“查询账号”。桥本身是幂等的，可安全重复执行。
async function ensureCompassIdentityMainBridge(tab) {
  if (!tab?.id) throw new Error("没有找到可执行企业号查询的罗盘页面");
  if (!chrome.scripting?.executeScript) {
    throw new Error("当前插件没有 scripting 权限，请在 chrome://extensions 重新加载扩展。");
  }
  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    world: "MAIN",
    files: [COMPASS_IDENTITY_MAIN_BRIDGE_FILE],
  });
}

function collectorRunId(task = {}) {
  const id = Number(task?.id);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function collectorTaskTarget(task = {}) {
  return task?.target && typeof task.target === "object" ? task.target : {};
}

// 同行采集会话任务的服务端快照只有 pageRoute，没有 target.sourceType；
// content script 按 target.sourceType 分发适配器，这里用页面实际路由补齐，避免 unsupported_source。
function collectorTaskWithPageSourceType(task, pageRoute) {
  const target = collectorTaskTarget(task);
  if (String(target.sourceType || "").trim()) return task;
  return { ...task, target: { ...target, sourceType: String(pageRoute || "").trim() } };
}

function collectorDiagnosticSummary(diagnostic = {}) {
  if (!diagnostic || typeof diagnostic !== "object") return "";
  const labels = (items, maxItems = 5) =>
    (Array.isArray(items) ? items : [])
      .map((item) => String(item || "").replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .slice(0, maxItems)
      .join("、");
  const inputLabels = (Array.isArray(diagnostic.inputs) ? diagnostic.inputs : [])
    .map((item) => item?.ariaLabel || item?.placeholder || item?.tag)
    .filter(Boolean)
    .slice(0, 5)
    .join("、");
  const pieces = [
    diagnostic.pagePath ? "页面 " + String(diagnostic.pagePath) : "",
    inputLabels ? "输入 " + inputLabels : "",
    labels(diagnostic.buttonLabels) ? "按钮 " + labels(diagnostic.buttonLabels) : "",
    labels(diagnostic.tableHeaders) ? "表头 " + labels(diagnostic.tableHeaders) : "",
  ].filter(Boolean);
  return pieces.length ? "DOM 诊断：" + pieces.join("；").slice(0, 650) : "";
}

function collectorTaskFailure(capture = {}) {
  const diagnostic = collectorDiagnosticSummary(capture.diagnostic);
  const message = String(
    capture.errorMessage ||
      capture.message ||
      (capture.loginRequired ? "平台登录已失效" : "同行页面未返回有效采集结果")
  );
  return {
    status: capture.loginRequired ? "login_required" : "failed",
    errorCode: String(capture.errorCode || (capture.loginRequired ? "login_required" : "dom_capture_failed")),
    errorMessage: (diagnostic ? message + "（" + diagnostic + "）" : message).slice(0, 1000),
  };
}

function collectorBuyinResultSnapshot(task = {}, searchCapture = {}, detailCapture = {}) {
  const target = collectorTaskTarget(task);
  return {
    schemaVersion: 1,
    sourceType: "buyin",
    target: {
      douyinAccountId: String(target.douyinAccountId || ""),
      targetKind: String(target.targetKind || ""),
      primaryCategory: String(target.primaryCategory || ""),
    },
    capturedAt: detailCapture.capturedAt || searchCapture.capturedAt || new Date().toISOString(),
    evidence: {
      searchPageUrl: searchCapture.pageUrl || "",
      searchPageTitle: searchCapture.pageTitle || "",
      detailPageUrl: detailCapture.pageUrl || "",
      detailPageTitle: detailCapture.pageTitle || "",
    },
    profile: detailCapture.capture?.payload?.opened || {},
    overview: detailCapture.capture?.payload?.overview || {},
    history: detailCapture.capture?.payload?.sceneTable || {},
    search: searchCapture.capture?.payload || {},
    recordCount: detailCapture.capture?.payload?.sceneTable?.rowCount || 0,
  };
}

// 平台正常响应但未找到目标或暂无数据：按目标架构 §3.2 这是成功完成的业务结果
//（completed/no_data），不再伪装为采集失败。投影层会跳过空结果。
function collectorBuyinNoDataSnapshot(task = {}, searchCapture = {}, reason = "") {
  const snapshot = collectorBuyinResultSnapshot(task, searchCapture, {});
  return {
    ...snapshot,
    snapshotState: "no_data",
    noDataReason: String(reason || "").slice(0, 500),
    profile: {},
    overview: {},
    history: { headers: [], rows: [], rowCount: 0 },
    recordCount: 0,
  };
}

async function captureBuyinCollectorTask(tab, task) {
  const searchResponse = await sendTabMessage(tab.id, {
    type: COLLECTOR_TASK_CAPTURE_MESSAGE,
    payload: { task },
  });
  if (!searchResponse?.ok) throw new Error(searchResponse?.error || "Buyin 同行页面采集失败");
  const searchCapture = searchResponse.data || {};
  if (searchCapture.loginRequired || searchCapture.errorCode) return { failure: collectorTaskFailure(searchCapture) };
  if (searchCapture.capture?.kind === "creator_not_found") {
    const result = searchCapture.capture?.payload || {};
    return {
      failure: {
        status: "failed",
        errorCode: "TARGET_KIND_MISMATCH",
        errorMessage:
          result.message ||
          "精选联盟未返回可确认的对应达人；该账号可能是企业号，请改为企业号并填写罗盘榜单店铺名",
      },
    };
  }
  if (searchCapture.capture?.kind === "search_empty") {
    const empty = searchCapture.capture?.payload || {};
    // 平台正常响应但搜索无数据：成功完成 + completed/no_data（目标架构 §3.2）
    return {
      noDataSnapshot: collectorBuyinNoDataSnapshot(
        task,
        searchCapture,
        empty.message || "按抖音号搜索后没有返回结果"
      ),
    };
  }
  if (searchCapture.capture?.kind === "search_not_ready") {
    const notReady = searchCapture.capture?.payload || {};
    return {
      failure: {
        status: "failed",
        errorCode: "search_not_ready",
        errorMessage: notReady.message || "按抖音号搜索后列表未刷新，请稍后重试",
      },
    };
  }
  if (searchCapture.capture?.kind === "search_mismatch") {
    const mismatch = searchCapture.capture?.payload || {};
    // 列表正常刷新但未找到目标：成功完成 + completed/no_data
    return {
      noDataSnapshot: collectorBuyinNoDataSnapshot(
        task,
        searchCapture,
        mismatch.message || "按关键词搜索后未找到匹配达人"
      ),
    };
  }
  if (searchCapture.capture?.kind !== "search_list") {
    return {
      failure: {
        status: "failed",
        errorCode: "unexpected_capture_result",
        errorMessage: "Buyin 达人广场未返回搜索结果",
      },
    };
  }
  const searchPayload = searchCapture.capture?.payload || {};
  const selectedItem = searchPayload.selectedItem;
  const profile = selectedItem?.profileUrl
    ? selectedItem
    : Array.isArray(searchPayload.items)
      ? searchPayload.items.find((item) => String(item?.profileUrl || "").trim())
      : null;
  if (!profile?.profileUrl) {
    if (String(collectorTaskTarget(task).targetKind || "").toLowerCase() === "creator") {
      return {
        failure: {
          status: "failed",
          errorCode: "TARGET_KIND_MISMATCH",
          errorMessage: "精选联盟未返回可打开且可确认的达人详情；该账号可能是企业号，请改为企业号并填写罗盘榜单店铺名",
        },
      };
    }
    // 仅保留旧的无目标类型任务的 no_data 兼容语义。
    return {
      noDataSnapshot: collectorBuyinNoDataSnapshot(
        task,
        searchCapture,
        "按抖音号搜索后未找到可打开的达人详情页"
      ),
    };
  }
  const detailTab = await chrome.tabs.update(tab.id, { url: profile.profileUrl });
  const readyTab = await waitForTabComplete(detailTab.id, 30 * 1000);
  await ensureCollectorContentScript(readyTab || detailTab);
  const detailResponse = await sendTabMessage((readyTab || detailTab).id, {
    type: COLLECTOR_TASK_CAPTURE_MESSAGE,
    payload: { task, profile },
  });
  if (!detailResponse?.ok) throw new Error(detailResponse?.error || "Buyin 达人详情采集失败");
  const detailCapture = detailResponse.data || {};
  if (detailCapture.loginRequired || detailCapture.errorCode) return { failure: collectorTaskFailure(detailCapture) };
  if (detailCapture.capture?.kind !== "profile_detail") {
    return {
      failure: {
        status: "failed",
        errorCode: "history_not_found",
        errorMessage: "Buyin 达人详情页未返回直播历史列表",
      },
    };
  }
  return { resultSnapshot: collectorBuyinResultSnapshot(task, searchCapture, detailCapture) };
}

function isBuyinDarenProfileUrl(value) {
  try {
    const url = new URL(String(value || ""), "https://buyin.jinritemai.com");
    return (
      url.hostname === "buyin.jinritemai.com" &&
      url.pathname.startsWith("/dashboard/servicehall/daren-profile") &&
      Boolean(url.searchParams.get("uid"))
    );
  } catch (_error) {
    return false;
  }
}

function compassDetailProfileUrlFromResponse(response = {}) {
  let body = String(response.body || "");
  if (response.base64Encoded) body = atob(body);
  const payload = JSON.parse(body);
  const profileUrl = String(payload?.data?.URL || "").trim();
  const parsed = new URL(profileUrl);
  if (isBuyinDarenProfileUrl(parsed.toString())) return parsed.toString();

  // 罗盘实际返回的是 xdLogin 包装地址。它携带一次性登录态交接参数，
  // 直接提取 target_url 会丢失交接；必须完整保留该 URL 后再等待最终详情页。
  const targetUrl = parsed.searchParams.get("target_url");
  const isLoginBridge =
    parsed.hostname === "buyin.jinritemai.com" &&
    parsed.pathname === "/index/xdLogin/" &&
    isBuyinDarenProfileUrl(targetUrl);
  if (!isLoginBridge) {
    throw new Error("罗盘详情入口未返回可验证的精选联盟达人主页");
  }
  return parsed.toString();
}

async function waitForCompassDetailProfileTab(tabId, timeoutMs = 45 * 1000) {
  const deadline = Date.now() + timeoutMs;
  let lastTab = null;
  while (Date.now() < deadline) {
    const current = await chrome.tabs.get(tabId).catch(() => null);
    if (!current?.id) break;
    lastTab = current;
    if (current.status === "complete" && isBuyinDarenProfileUrl(current.url)) return current;
    await wait(500);
  }
  const finalUrl = String(lastTab?.url || "");
  const error = new Error(
    finalUrl.includes("buyin.jinritemai.com")
      ? "罗盘详情跳转未落到达人主页，请确认抖店登录态后重试"
      : "罗盘详情跳转后离开精选联盟达人主页，请确认抖店登录态后重试"
  );
  error.code = "compass_detail_redirect_unresolved";
  throw error;
}

async function readCompassDetailProfileUrl(tabId, requestId) {
  let lastError = null;
  for (const delayMs of COMPASS_DETAIL_RESPONSE_BODY_RETRY_DELAYS_MS) {
    if (delayMs > 0) await wait(delayMs);
    try {
      const response = await sendDebuggerCommand(tabId, "Network.getResponseBody", { requestId });
      return compassDetailProfileUrlFromResponse(response);
    } catch (error) {
      lastError = error;
    }
  }
  const unavailable = new Error("罗盘详情跳转已完成，但页面响应暂不可读；请重试采集");
  unavailable.code = "compass_detail_response_unavailable";
  unavailable.cause = lastError;
  throw unavailable;
}

async function readCompassDetailProfileUrlFromFetch(tabId, requestId) {
  const response = await sendDebuggerCommand(tabId, "Fetch.getResponseBody", { requestId });
  return compassDetailProfileUrlFromResponse(response);
}

async function resolveCompassDetailProfileUrl(tab, trigger) {
  if (!tab?.id) throw new Error("没有找到罗盘榜单标签页");
  let attached = false;
  let listener = null;
  let timeoutId = null;
  let triggerResult = null;
  let triggerPromise = null;
  try {
    await attachDebugger(tab.id);
    attached = true;
    // Network.getResponseBody 在 loadingFinished 之后偶发 -32000：浏览器可能已回收
    // 该接口体。Fetch 在 response 阶段暂停同一条请求，能在回收前读取官方 URL。
    await sendDebuggerCommand(tab.id, "Fetch.enable", {
      patterns: [{
        urlPattern: "*business_api/home/buyin_author_skip*",
        requestStage: "Response",
      }],
    });
    const profileUrl = await new Promise((resolve, reject) => {
      const finish = (callback, value) => {
        if (timeoutId) clearTimeout(timeoutId);
        if (listener) chrome.debugger.onEvent.removeListener(listener);
        listener = null;
        callback(value);
      };
      listener = (source, method, params = {}) => {
        if (source?.tabId !== tab.id) return;
        if (method !== "Fetch.requestPaused" || !params.responseStatusCode) return;
        const responseUrl = String(params.request?.url || "");
        if (!/\/business_api\/home\/buyin_author_skip(?:\?|$)/.test(responseUrl)) return;
        const requestId = String(params.requestId || "");
        if (!requestId) return;
        (async () => {
          try {
            const resolvedUrl = await readCompassDetailProfileUrlFromFetch(tab.id, requestId);
            await sendDebuggerCommand(tab.id, "Fetch.continueRequest", { requestId });
            finish(resolve, resolvedUrl);
          } catch (error) {
            await sendDebuggerCommand(tab.id, "Fetch.continueRequest", { requestId }).catch(() => {});
            finish(reject, error);
          }
        })();
      };
      chrome.debugger.onEvent.addListener(listener);
      timeoutId = setTimeout(
        () => finish(reject, new Error("罗盘“查看详情”未在限定时间内返回达人主页")),
        15 * 1000
      );
      triggerPromise = Promise.resolve(trigger())
        .then((result) => { triggerResult = result; })
        .catch((error) => { finish(reject, error); });
    });
    await triggerPromise;
    return { profileUrl, detail: triggerResult || {} };
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
    if (listener) chrome.debugger.onEvent.removeListener(listener);
    if (attached) await sendDebuggerCommand(tab.id, "Fetch.disable").catch(() => {});
    if (attached) await detachDebugger(tab.id);
  }
}

function collectorCompassResultSnapshot(task, detail = {}, detailCapture = {}, profileUrl = "") {
  const target = collectorTaskTarget(task);
  const payload = detailCapture.payload || {};
  const sceneTable = payload.sceneTable || {};
  return {
    schemaVersion: 1,
    snapshotState: "records",
    sourceType: "compass",
    pageRoute: "compass",
    target: {
      douyinAccountId: target.douyinAccountId,
      targetKind: target.targetKind,
      name: target.name,
    },
    capturedAt: new Date().toISOString(),
    search: {
      query: target.name,
      source: "compass_rank",
      rankRecord: detail.rankRecord || {},
    },
    profile: payload.opened || detail.profile || {},
    overview: payload.overview || {},
    history: sceneTable,
    records: Array.isArray(sceneTable.rows) ? sceneTable.rows : [],
    recordCount: Number(sceneTable.rowCount || 0),
    evidence: { detailPageUrl: profileUrl },
  };
}

async function captureCompassCollectorTask(tab, task) {
  let detailTab = null;
  try {
    await ensureCollectorContentScript(tab);
    const resolvedDetail = await resolveCompassDetailProfileUrl(tab, async () => {
      const response = await sendTabMessage(tab.id, {
        type: "COLLECTOR_TASK_OPEN_COMPASS_DETAIL",
        payload: { task },
      });
      if (!response?.ok) throw new Error(response?.error || "罗盘达人榜单未能打开详情页");
      if (response.data?.errorCode) {
        const error = new Error(response.data.errorMessage || "罗盘达人详情未打开");
        error.code = response.data.errorCode;
        throw error;
      }
      return response.data?.detail || {};
    });
    const detailEntryUrl = resolvedDetail.profileUrl;
    // 保留罗盘返回的 xdLogin URL，让抖店完成一次性登录态交接；不可直接跳 target_url。
    detailTab = await chrome.tabs.create({ url: detailEntryUrl, active: false, windowId: tab.windowId });
    const readyTab = await waitForCompassDetailProfileTab(detailTab.id);
    const detailPageUrl = String(readyTab.url || "");
    await ensureCollectorContentScript(readyTab);
    const uid = new URL(detailPageUrl).searchParams.get("uid") || "";
    const detailResponse = await sendTabMessage(readyTab.id, {
      type: "BUYIN_COMPETITOR_CAPTURE",
      payload: {
        keyword: String(collectorTaskTarget(task).name || ""),
        profile: {
          ...(resolvedDetail.detail?.profile || {}),
          uid,
          profileUrl: detailPageUrl,
        },
      },
    });
    if (!detailResponse?.ok) throw new Error(detailResponse?.error || "精选联盟达人详情采集失败");
    const detailCapture = detailResponse.data || {};
    if (detailCapture.loginRequired || detailCapture.errorCode) return { failure: collectorTaskFailure(detailCapture) };
    if (detailCapture.kind !== "profile_detail") {
      return {
        failure: {
          status: "failed",
          errorCode: "history_not_found",
          errorMessage: "精选联盟达人详情页未返回场景分析数据",
        },
      };
    }
    return {
      resultSnapshot: collectorCompassResultSnapshot(task, resolvedDetail.detail || {}, detailCapture, detailPageUrl),
      evidenceSnapshot: {
        pageRoute: "compass",
        pageUrl: tab.url || "",
        detailPageUrl,
        capturedAt: new Date().toISOString(),
      },
    };
  } catch (error) {
    return {
      failure: {
        status: "failed",
        errorCode: String(error?.code || "compass_detail_failed"),
        errorMessage: error?.message || "罗盘达人详情采集失败",
      },
    };
  } finally {
    if (detailTab?.id) await chrome.tabs.remove(detailTab.id).catch(() => {});
  }
}

async function captureCollectorTaskForTab(tab, task, pageRoute) {
  await ensureCollectorContentScript(tab);
  const effectiveTask = collectorTaskWithPageSourceType(task, pageRoute);
  if (pageRoute === "buyin") {
    const outcome = await captureBuyinCollectorTask(tab, effectiveTask);
    if (outcome.failure) return outcome;
    return {
      ...outcome,
      evidenceSnapshot: { pageRoute, pageUrl: tab.url || "", capturedAt: new Date().toISOString() },
    };
  }
  if (pageRoute === "compass") return captureCompassCollectorTask(tab, effectiveTask);
  const response = await sendTabMessage(tab.id, {
    type: COLLECTOR_TASK_CAPTURE_MESSAGE,
    payload: { task: effectiveTask },
  });
  if (!response?.ok) throw new Error(response?.error || "罗盘同行页面采集失败");
  const capture = response.data || {};
  if (capture.loginRequired || capture.errorCode) return { failure: collectorTaskFailure(capture) };
  return {
    resultSnapshot: capture.resultSnapshot || capture,
    evidenceSnapshot: { pageRoute, pageUrl: tab.url || "", capturedAt: new Date().toISOString() },
  };
}

async function resolveCompassIdentityCandidates(tab, candidates = []) {
  // 身份确认只需要罗盘榜单公开的 author_id、名称和粉丝数。
  // 过去这里逐条打开“查看详情”再经 CDP 读取响应，导致候选列表已出现时
  // 仍会因详情响应暂不可读而整次失败；详情页只属于实际采集阶段。
  return candidates.slice(0, 20).map((candidate) => ({
    canonicalPlatformUid: String(candidate.canonicalPlatformUid || "").trim(),
    // MAIN world bridge 使用 name；保留 accountName 兼容已加载的旧 bridge。
    name: String(candidate.name || candidate.accountName || "").trim(),
    followerCount: String(candidate.followerCount || "").trim(),
    shortId: String(candidate.shortId || "").trim(),
    brand: String(candidate.brand || "").trim(),
    organization: String(candidate.organization || "").trim(),
  })).filter((candidate) => candidate.canonicalPlatformUid && candidate.name);
}

function terminalSessionStateFromPageState(pageState) {
  return TerminalSessionPageEvidence.classify(pageState);
}

function terminalSessionBootstrapPayloadFromUrl(value) {
  try {
    const url = new URL(String(value || ""));
    if (!COLLECTOR_SOURCE_TYPES.has(collectorSourceTypeForUrl(url.toString()))) return null;
    if (url.searchParams.get("__jarvis_terminal_session") !== "1") return null;
    const containerId = String(url.searchParams.get("__jarvis_container_id") || "").trim();
    return containerId ? { containerId } : null;
  } catch (_error) {
    return null;
  }
}

async function bootstrapTerminalSessionContext(value) {
  const payload = terminalSessionBootstrapPayloadFromUrl(value);
  if (!payload) return null;
  const client = getBrowserSessionLauncherClient();
  const containers = await client.listContainers();
  const container = (Array.isArray(containers) ? containers : []).find(
    (item) => item?.id === payload.containerId && item?.mode === "isolated"
  );
  if (!container) throw new Error("终端会话容器不存在或不是独立会话");
  return saveBrowserSessionContainerContext(container);
}

async function runCollectionSessionTaskForTab(tab) {
  if (!tab?.id || collectorTaskTabs.has(tab.id)) return null;
  const pageRoute = collectorSourceTypeForUrl(tab.url);
  if (!pageRoute) return null;
  const context = await getBrowserSessionContext();
  // 插件不保存或解析同行会话 ID；终端以当前独立容器为唯一入口解析任务。
  if (context?.mode !== "isolated" || !String(context?.containerId || "")) return null;
  const execution = (async () => {
    const client = getBrowserSessionLauncherClient();
    let validation = null;
    try {
      validation = await client.takeNextCollectionSessionValidation({
        containerId: context.containerId,
        pageRoute,
        protocolVersion: COMPETITOR_COLLECTION_PROTOCOL_VERSION,
      });
    } catch (error) {
      // 旧版本机代理尚未提供验证任务接口时，保留已有采集任务执行能力。
      if (error?.code !== "browser_session_agent_outdated") throw error;
    }
    if (validation) {
      try {
        const pageState = await ensureCollectorContentScript(tab);
        const evidence = terminalSessionStateFromPageState(pageState);
        let categoryEvidence = null;
        if (evidence.evidence === "ready_page" && validation.kind === "collection_session_category_validation") {
          const categoryResponse = await sendTabMessage(tab.id, {
            type: COLLECTOR_SESSION_CATEGORY_EVIDENCE_MESSAGE,
          });
          if (!categoryResponse?.ok) {
            const error = new Error(categoryResponse?.error || "无法读取抖店类目确认信息");
            error.code = pageRoute === "buyin" ? "CATEGORY_CATALOG_UNAVAILABLE" : "CATEGORY_CAPABILITY_UNAVAILABLE";
            throw error;
          }
          categoryEvidence = categoryResponse.data || null;
        }
        await client.completeCollectionSessionValidation({
          evidence: evidence.evidence,
          attemptId: validation.attemptId,
          revision: validation.revision,
          ...(categoryEvidence ? { categoryEvidence } : {}),
        });
        // 自动验证页仅用于轻量确认登录态：验证成功后关闭这次后台打开的临时页。
        // 登录失效或权限受限时保留页面，方便用户直接处理账号问题。
        if (evidence.evidence === "ready_page" && validation.closeAfterSuccess === true && chrome.tabs?.remove) {
          await chrome.tabs.remove(tab.id).catch(() => {});
        }
      } catch (error) {
        await client.completeCollectionSessionValidation({
          state: "failed",
          evidence: "unknown",
          attemptId: validation.attemptId,
          revision: validation.revision,
          errorCode: error?.code || "VALIDATION_PAGE_UNAVAILABLE",
          errorMessage: error.message || "无法确认抖店登录态",
        }).catch(() => {});
      }
      return validation;
    }
    const identityLookup = await client.takeNextIdentityLookupTask({
      containerId: context.containerId,
      pageRoute,
      protocolVersion: COMPETITOR_COLLECTION_PROTOCOL_VERSION,
      pluginVersion: String(chrome.runtime?.getManifest?.()?.version || ""),
    });
    if (identityLookup) {
      try {
        if (pageRoute !== "compass") throw new Error("企业号查询必须在电商罗盘达人榜单页执行");
        await ensureCollectorContentScript(tab);
        await ensureCompassIdentityMainBridge(tab);
        console.info("[identity-lookup] dispatch", {
          lookupId: identityLookup.id,
          tabId: tab.id,
          queryLength: String(identityLookup.accountName || "").trim().length,
        });
        const response = await sendTabMessage(tab.id, {
          type: "IDENTITY_LOOKUP_SEARCH_COMPASS",
          payload: { accountName: identityLookup.accountName },
        });
        if (!response?.ok) throw new Error(response?.error || "罗盘企业号查询失败");
        const candidates = await resolveCompassIdentityCandidates(tab, response.data?.candidates || []);
        await client.completeIdentityLookupTask({ lookupId: identityLookup.id, candidates });
        console.info("[identity-lookup] completed", {
          lookupId: identityLookup.id,
          candidateCount: candidates.length,
        });
      } catch (error) {
        console.error("[identity-lookup] failed", {
          lookupId: identityLookup.id,
          message: error?.message || "罗盘企业号查询失败",
        });
        await client.failIdentityLookupTask({
          lookupId: identityLookup.id,
          errorCode: error?.code || "IDENTITY_LOOKUP_FAILED",
          errorMessage: error.message || "罗盘企业号查询失败",
        }).catch(() => {});
      }
      return identityLookup;
    }
    const task = await client.takeNextCollectionTask({
      containerId: context.containerId,
      pageRoute,
      protocolVersion: COMPETITOR_COLLECTION_PROTOCOL_VERSION,
      // 管理器模型：领取即上报执行器版本，终端据此做 needs_upgrade 判定。
      pluginVersion: String(chrome.runtime?.getManifest?.()?.version || ""),
    });
    const runId = collectorRunId(task);
    if (!runId) return null;
    try {
      const outcome = await captureCollectorTaskForTab(tab, task, pageRoute);
      if (outcome.failure) {
        await client.failCollectionTask({ runId, ...outcome.failure });
      } else {
        await client.completeCollectionTask({
          runId,
          resultSnapshot: outcome.resultSnapshot,
          evidenceSnapshot: outcome.evidenceSnapshot,
        });
      }
    } catch (error) {
      await client.failCollectionTask({
        runId,
        status: "failed",
        errorCode: "PARSE_FAILED",
        errorMessage: error.message || "同行页面采集失败",
      }).catch(() => {});
    }
    return task;
  })();
  collectorTaskTabs.set(tab.id, execution);
  try {
    return await execution;
  } finally {
    collectorTaskTabs.delete(tab.id);
  }
}

// ===== 管理器模型：插件作为被动执行器，定时响应终端分派 =====
// tab complete 是即时触发；这里提供兜底轮询，覆盖 SW 错过事件、页面早已加载完等场景。
// 终端侧有 90s 分派确认，轮询周期 30s（MV3 alarm 下限），保证时限内必被看到。
const COLLECTION_SESSION_DISPATCH_ALARM = "collection-session-dispatch-poll";

async function ensureCollectionSessionDispatchAlarm() {
  if (!chrome.alarms?.create) return;
  // 是否为终端管理的抖店会话由 terminal 判断；插件只保持轻量轮询。
  chrome.alarms.create(COLLECTION_SESSION_DISPATCH_ALARM, { periodInMinutes: 0.5 });
}

async function pollCollectionSessionTaskOnce() {
  const context = await getBrowserSessionContext();
  if (context?.mode !== "isolated" || !String(context?.containerId || "")) return;
  const tabs = await chrome.tabs.query({ url: ["*://buyin.jinritemai.com/*", "*://compass.jinritemai.com/*"] });
  for (const tab of tabs || []) {
    await runCollectionSessionTaskForTab({ id: tab.id, url: tab.url || "", title: tab.title || "" }).catch(() => {});
  }
}

async function runCollectorTaskForTab(tab) {
  if (!tab?.id || collectorTaskTabs.has(tab.id)) return null;
  const pageSourceType = collectorSourceTypeForUrl(tab.url);
  if (!pageSourceType) return null;
  const execution = (async () => {
    const { connections } = await getCollectorConnectionSources();
    const client = getBrowserSessionLauncherClient();
    for (const connection of connections.filter((item) => item.sourceType === pageSourceType)) {
      const task = await client.takeCollectorTask({ connection });
      const runId = collectorRunId(task);
      if (!runId) continue;
      try {
        await ensureCollectorContentScript(tab);
        if (pageSourceType === "buyin") {
          const outcome = await captureBuyinCollectorTask(tab, task);
          if (outcome.failure) {
            await client.failCollectorTask({ runId, ...outcome.failure });
          } else if (outcome.noDataSnapshot) {
            await client.completeCollectorTask({ runId, resultSnapshot: outcome.noDataSnapshot });
          } else {
            await client.completeCollectorTask({ runId, resultSnapshot: outcome.resultSnapshot });
          }
        } else {
          const response = await sendTabMessage(tab.id, {
            type: COLLECTOR_TASK_CAPTURE_MESSAGE,
            payload: { task },
          });
          if (!response?.ok) throw new Error(response?.error || "罗盘同行页面采集失败");
          const capture = response.data || {};
          if (capture.loginRequired || capture.errorCode) {
            await client.failCollectorTask({ runId, ...collectorTaskFailure(capture) });
          } else {
            await client.completeCollectorTask({
              runId,
              resultSnapshot: capture.resultSnapshot || capture,
            });
          }
        }
      } catch (error) {
        await client.failCollectorTask({
          runId,
          status: "failed",
          errorCode: "dom_capture_failed",
          errorMessage: error.message || "同行页面采集失败",
        }).catch(() => {});
      }
      return task;
    }
    return null;
  })();
  collectorTaskTabs.set(tab.id, execution);
  try {
    return await execution;
  } finally {
    collectorTaskTabs.delete(tab.id);
  }
}

let captureExecutorQueue = Promise.resolve();
let captureExecutorQueueDepth = 0;
let activeCaptureExecutorJob = null;

function captureExecutorQueueState() {
  return {
    running: Boolean(activeCaptureExecutorJob),
    pending: captureExecutorQueueDepth,
    active: activeCaptureExecutorJob,
  };
}

function enqueueCaptureExecutorJob(label, job, meta = {}) {
  const queueId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const enqueuedAt = new Date().toISOString();
  captureExecutorQueueDepth += 1;

  const run = captureExecutorQueue
    .catch(() => {})
    .then(async () => {
      activeCaptureExecutorJob = {
        id: queueId,
        label: meta.label || label,
        ...meta,
        enqueuedAt,
        startedAt: new Date().toISOString(),
      };
      try {
        return await job();
      } finally {
        captureExecutorQueueDepth = Math.max(0, captureExecutorQueueDepth - 1);
        activeCaptureExecutorJob = null;
      }
    });

  captureExecutorQueue = run.catch(() => {});
  return run;
}

function captureExecutorLabel(input = {}) {
  const profile = input.profileId ? captureProfile(input.profileId) : null;
  const base =
    input.name ||
    input.executorName ||
    input.profileLabel ||
    profile?.label ||
    "采集任务";
  const scope = [input.roomName, input.accountName].filter(Boolean).join(" · ");
  return scope ? `${base} · ${scope}` : base;
}

function updateActiveCaptureExecutorJob(updates = {}) {
  if (!activeCaptureExecutorJob) return;
  activeCaptureExecutorJob = {
    ...activeCaptureExecutorJob,
    ...updates,
    updatedAt: new Date().toISOString(),
  };
}

function setActiveCaptureExecutorStep(executor = {}, index = 0, total = 1, triggerType = "manual") {
  updateActiveCaptureExecutorJob({
    label: captureExecutorLabel(executor),
    triggerType,
    executorInstanceId: executor.id || "",
    executorName: executor.name || "",
    profileId: executor.profileId || "",
    profileLabel: executor.profileLabel || captureProfile(executor.profileId).label,
    roomName: executor.roomName || "",
    accountName: executor.accountName || "",
    stepIndex: index + 1,
    stepTotal: total,
    stepStartedAt: new Date().toISOString(),
  });
}

function isInternalCaptureScreenshotRequest(input = {}) {
  const executorInstanceId = String(input.executorInstanceId || "");
  return Boolean(
    executorInstanceId &&
      activeCaptureExecutorJob?.executorInstanceId === executorInstanceId
  );
}

function captureScreenshotScope(input = {}) {
  const executorInstanceId = String(input.executorInstanceId || "");
  const activeScope =
    executorInstanceId &&
    activeCaptureExecutorJob?.executorInstanceId === executorInstanceId
      ? activeCaptureExecutorJob
      : {};
  return {
    roomName: String(input.roomName || activeScope.roomName || "").trim(),
    accountName: String(input.accountName || activeScope.accountName || "").trim(),
  };
}

async function captureScreenshotWithQueue(sender, input = {}) {
  if (isInternalCaptureScreenshotRequest(input)) {
    return captureScreenshotToLocal(sender, input);
  }
  return enqueueCaptureExecutorJob(
    "screenshot-capture",
    () => captureScreenshotToLocal(sender, input),
    {
      triggerType: "screenshot",
      executorInstanceId: input.executorInstanceId || "",
      profileId: input.profileId || "",
      roomName: input.roomName || "",
      accountName: input.accountName || "",
      label: captureExecutorLabel({
        ...input,
        name: "截图采集",
      }),
    }
  );
}

function withTimeout(promise, timeoutMs, message) {
  let timer = null;
  return new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    promise
      .then(resolve, reject)
      .finally(() => {
        if (timer) clearTimeout(timer);
      });
  });
}

function errorMessage(error) {
  return String(error?.message || error || "");
}

function isReceiverMissingError(error) {
  return RECEIVER_MISSING_RE.test(errorMessage(error));
}

async function getBaseUrl() {
  const settings = await chrome.storage.sync.get(["baseUrl"]);
  return normalizeBaseUrl(settings.baseUrl, { fallbackToDefault: true });
}

function createBrowserSessionId() {
  const generated = globalThis.crypto?.randomUUID?.();
  if (generated) return String(generated);
  return "browser-session-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
}

function browserExtensionVersion() {
  try {
    return String(chrome.runtime.getManifest?.().version || "");
  } catch {
    return "";
  }
}

function withExtensionUploadMetadata(input = {}, defaultStage = "capture_upload") {
  const extensionVersion = browserExtensionVersion();
  const uploadStage = String(input.uploadStage || defaultStage);
  const triggerType = String(input.triggerType || input.rawPayload?.triggerType || "manual");
  return {
    ...input,
    extensionVersion,
    uploadStage,
    triggerType,
    rawPayload: {
      ...(input.rawPayload && typeof input.rawPayload === "object" ? input.rawPayload : {}),
      extensionVersion,
      uploadStage,
      triggerType,
    },
  };
}

function errorWithFailureNode(error, failureNode) {
  const next = error instanceof Error ? error : new Error(String(error || "未知错误"));
  if (!next.failureNode) next.failureNode = failureNode;
  return next;
}

async function getBrowserSessionContext() {
  if (!BrowserSessionContext) {
    throw new Error("浏览器容器模块未加载，请重新安装插件");
  }
  const result = await chrome.storage.local.get([BROWSER_SESSION_CONTEXT_KEY]);
  const stored = result[BROWSER_SESSION_CONTEXT_KEY] || {};
  const context = BrowserSessionContext.createBrowserSessionContext(stored, {
    idFactory: createBrowserSessionId,
    credentialFactory: BrowserSessionContext.createBrowserSessionCredential,
  });
  if (JSON.stringify(stored) !== JSON.stringify(context)) {
    await chrome.storage.local.set({ [BROWSER_SESSION_CONTEXT_KEY]: context });
  }
  return context;
}

function normalizeBrowserSessionWorkstation(input = {}) {
  const workstation = {
    id: String(input.id || "").trim(),
    label: String(input.label || "").trim(),
    credential: String(input.credential || "").trim(),
  };
  if (!workstation.id || !workstation.label || !workstation.credential) {
    throw new Error("浏览器会话代理返回的电脑身份无效，请重新安装");
  }
  return workstation;
}

async function resolveBrowserSessionWorkstation() {
  const client = getBrowserSessionLauncherClient();
  if (typeof client.getWorkstationIdentity !== "function") {
    throw new Error("浏览器会话代理版本过旧，无法识别整台电脑，请重新安装当前代理");
  }
  return normalizeBrowserSessionWorkstation(await client.getWorkstationIdentity());
}

async function registerBrowserSessionInstallation() {
  const context = await getBrowserSessionContext();
  const workstation = await resolveBrowserSessionWorkstation();
  const result = await requestBrowserSessionJson("/api/browser-sessions/register", {
    method: "POST",
    body: {
      container: {
        id: context.containerId,
        label: context.label,
        mode: context.mode,
      },
      installation: {
        id: context.installationId,
        containerId: context.containerId,
        extensionVersion: browserExtensionVersion(),
      },
      device: {
        id: workstation.id,
        label: workstation.label,
        credential: workstation.credential,
      },
    },
  });
  await saveBrowserSessionDeviceStatus({
    status: "registered",
    device: result?.device || null,
    error: null,
    updatedAt: new Date().toISOString(),
  });
  const registeredContext = {
    ...context,
    deviceCredential: workstation.credential,
  };
  await chrome.storage.local.set({
    [BROWSER_SESSION_CONTEXT_KEY]: registeredContext,
  });
  await ensureBrowserSessionHeartbeatAlarm();
  return {
    ...registeredContext,
    workstationId: workstation.id,
  };
}

async function sendBrowserSessionHeartbeat() {
  const context = await getBrowserSessionContext();
  if (!context.installationId) return null;
  try {
    const client = getBrowserSessionLauncherClient();
    await client.flushPendingCollectionRetires?.().catch(() => {});
    return await requestBrowserSessionJson("/api/browser-sessions/heartbeat", {
      method: "POST",
      body: { installationId: context.installationId },
    });
  } catch (error) {
    // Heartbeat failures are non-fatal; the next beat or user action will retry.
    return null;
  }
}

async function ensureBrowserSessionHeartbeatAlarm() {
  const alarms = alarmApi();
  if (!alarms?.create) return null;
  await alarms.clear(BROWSER_SESSION_HEARTBEAT_ALARM_NAME);
  return alarms.create(BROWSER_SESSION_HEARTBEAT_ALARM_NAME, {
    periodInMinutes: BROWSER_SESSION_HEARTBEAT_PERIOD_MINUTES,
  });
}

async function saveBrowserSessionDeviceStatus(status = {}) {
  await chrome.storage.local.set({
    [BROWSER_SESSION_DEVICE_STATUS_KEY]: {
      ...status,
      updatedAt: new Date().toISOString(),
    },
  });
}

async function getBrowserSessionDeviceStatus() {
  const result = await chrome.storage.local.get([BROWSER_SESSION_DEVICE_STATUS_KEY]);
  return result[BROWSER_SESSION_DEVICE_STATUS_KEY] || { status: "unknown" };
}

function getBrowserSessionLauncherClient() {
  if (!BrowserSessionLauncherClient) {
    throw new Error("浏览器会话代理模块未加载，请重新安装插件");
  }
  return BrowserSessionLauncherClient.createBrowserSessionAgentClient({ chromeApi: chrome });
}

async function getBrowserSessionLauncherStatus() {
  const context = await getBrowserSessionContext();
  try {
    const client = getBrowserSessionLauncherClient();
    const health = await client.health();
    if (context.mode === "shared") {
      await client.registerSharedContainer({
        id: context.containerId,
        label: context.label,
      });
    }
    const containers = await client.listContainers();
    return {
      available: health?.status === "ok",
      context,
      containers,
      error: "",
      errorCode: "",
      agent: health?.agent || null,
    };
  } catch (error) {
    return {
      available: false,
      context,
      containers: [],
      error: error.message || "浏览器会话代理未启动",
      errorCode: error.code || "browser_session_agent_unavailable",
    };
  }
}

const BROWSER_SESSION_START_URLS = {
  compass: "https://compass.jinritemai.com/",
  qianchuan: "https://qianchuan.jinritemai.com/",
};
const COMPETITOR_COLLECTION_START_URL = "https://buyin.jinritemai.com/dashboard/servicehall/daren-square";
const BROWSER_SESSION_PAIRING_START_URLS = {
  ...BROWSER_SESSION_START_URLS,
  buyin: COMPETITOR_COLLECTION_START_URL,
};
function browserSessionPairingPayloadFromUrl(value) {
  try {
    const url = new URL(String(value || ""));
    const containerId = String(url.searchParams.get("__jarvis_container_id") || "").trim();
    const code = String(url.searchParams.get("__jarvis_pairing_code") || "").trim();
    const site = String(url.searchParams.get("__jarvis_platform") || "").trim();
    if (!containerId || !code || !BROWSER_SESSION_PAIRING_START_URLS[site]) return null;
    return { containerId, code, site };
  } catch (_error) {
    return null;
  }
}

async function createIsolatedBrowserSessionContainer(input = {}) {
  const label = String(input.label || "").trim();
  const site = String(input.site || "compass").trim();
  const targetUrl = String(input.url || BROWSER_SESSION_START_URLS[site] || "").trim();
  const shouldOpen = input.open !== false;
  if (!label) throw new Error("请填写账号会话名称");
  if (!targetUrl) throw new Error("不支持的会话平台类型");
  const client = getBrowserSessionLauncherClient();
  const container = await client.createContainer({
    id: `container-${createBrowserSessionId()}`,
    label,
  });
  const opened = shouldOpen
    ? await openBrowserSessionContainer({ containerId: container.id, site, url: targetUrl })
    : null;
  return { container, targetUrl, opened: shouldOpen, action: opened?.action || "created" };
}

async function preferredBrowserSessionUrl(containerId, fallbackUrl = "") {
  try {
    const sources = await getLiveDashboardConnectionSources();
    const source = sources.find(
      (item) => item.sessionContainerId === containerId && String(item.pageUrl || "").trim()
    );
    if (source?.pageUrl) return String(source.pageUrl).trim();
  } catch (_error) {
    // 本机会话仍可打开；在线连接暂不可读时退回调用方提供的平台地址。
  }
  return String(fallbackUrl || "").trim();
}

async function openBrowserSessionContainer(input = {}) {
  const containerId = String(input.containerId || "").trim();
  const client = getBrowserSessionLauncherClient();
  if (!containerId) throw new Error("请选择要打开的独立会话");
  const [status, sources] = await Promise.all([
    client.getBindingWizardStatus({ containerId }),
    getLiveDashboardConnectionSources(),
  ]);
  const action = BrowserSessionProfileBootstrap.resolveContainerOpenAction({
    containerId,
    status,
    connections: sources,
    sourceId: String(input.sourceId || "").trim(),
  });
  if (action.kind === "resume_connection_pairing" || action.kind === "open_connection") {
    await client.openContainer({ containerId, url: action.url });
    return { action: action.kind, url: action.url };
  }
  if (action.kind === "select_connection") {
    return { action: action.kind, connections: action.connections };
  }
  const bootstrap = await beginBrowserSessionProfileBootstrap({ containerId });
  return { action: "profile_bootstrap", pairingUrl: bootstrap.pairingUrl };
}

async function renameBrowserSessionContainer(input = {}) {
  const containerId = String(input.containerId || "").trim();
  const label = String(input.label || "").trim();
  if (!containerId || !label) throw new Error("请填写账号会话名称");

  const client = getBrowserSessionLauncherClient();
  const containers = await client.listContainers();
  const container = containers.find((item) => item.id === containerId);
  if (!container) throw new Error("账号会话不存在或已删除");
  if (container.mode !== "isolated") throw new Error("默认共享会话不能重命名");
  return client.createContainer({ id: containerId, label });
}

async function saveBrowserSessionContainerContext(container = {}) {
  const current = await getBrowserSessionContext();
  const context = BrowserSessionContext.assignBrowserSessionContainer(current, container);
  await chrome.storage.local.set({ [BROWSER_SESSION_CONTEXT_KEY]: context });
  return { context, registered: false, warning: "" };
}

async function useBrowserSessionContainer(input = {}) {
  void input;
  throw new Error("不能在当前浏览器中切换账号会话，请打开目标会话窗口");
}

async function deleteBrowserSessionContainer(input = {}) {
  const containerId = String(input.containerId || "").trim();
  if (!containerId) throw new Error("请选择要删除的账号会话");

  const client = getBrowserSessionLauncherClient();
  const containers = await client.listContainers();
  const container = containers.find((item) => item.id === containerId);
  if (!container) throw new Error("账号会话不存在或已删除");
  if (container.mode !== "isolated") throw new Error("默认共享会话不能删除");
  await BrowserSessionBindingCancellation.prepareContainerDeletion({
    containerId,
    client,
    listConnections: getLiveDashboardConnectionSources,
    cancelReservation: cancelLiveDashboardConnectionReservation,
  });
  try {
    return client.deleteContainer({ containerId });
  } catch (error) {
    if (/EBUSY|resource busy|locked/i.test(String(error?.message || error))) {
      throw new Error("该账号会话窗口仍在运行，请先关闭窗口后再删除");
    }
    throw error;
  }
}

async function beginBrowserSessionContainerPairing(input = {}) {
  const containerId = String(input.containerId || "").trim();
  const site = String(input.site || "").trim();
  const targetUrl = BROWSER_SESSION_START_URLS[site];
  if (!containerId || !targetUrl) throw new Error("账号会话或平台类型无效");
  const baseUrl = await getBaseUrl();
  const pairingUrl = new URL("/browser-session-pair", baseUrl);
  pairingUrl.searchParams.set("site", site);
  const client = getBrowserSessionLauncherClient();
  return client.beginPairing({
    containerId,
    // 先在稳定的工作台页面写入独立 Profile 身份；平台官网 SPA 可能在插件启动前清掉查询参数。
    pairingBaseUrl: pairingUrl.toString(),
    targetUrl: "",
    site,
    retryPairing: input.retryPairing === true,
    bindingIntent: {
      purpose: BrowserSessionProfileBootstrap.PAIRING_PURPOSE_CONNECTION_BINDING,
      sourceType: String(input.sourceType || site).trim(),
      roomName: String(input.roomName || "").trim(),
      accountName: String(input.accountName || "").trim(),
      reservationToken: String(input.reservationToken || "").trim(),
      site,
      targetUrl,
      status: "reserved",
    },
  });
}

async function beginBrowserSessionProfileBootstrap(input = {}) {
  const containerId = String(input.containerId || "").trim();
  if (!containerId) throw new Error("请选择要打开的独立会话");
  const client = getBrowserSessionLauncherClient();
  const health = await client.health();
  if (!health?.agent?.capabilities?.profileBootstrap) {
    const error = new Error("浏览器会话代理版本过旧，请重新加载插件并运行最新安装包后重试。");
    error.code = "browser_session_agent_upgrade_required";
    throw error;
  }
  const baseUrl = await getBaseUrl();
  const pairingUrl = new URL("/browser-session-pair", baseUrl);
  pairingUrl.searchParams.set("site", "buyin");
  return client.beginPairing({
    containerId,
    pairingBaseUrl: pairingUrl.toString(),
    targetUrl: "",
    site: "buyin",
    bindingIntent: {
      purpose: BrowserSessionProfileBootstrap.PAIRING_PURPOSE_PROFILE_BOOTSTRAP,
      site: "buyin",
      targetUrl: COMPETITOR_COLLECTION_START_URL,
      status: "reserved",
    },
  });
}

async function pairBrowserSessionContainer(input = {}) {
  const client = getBrowserSessionLauncherClient();
  const container = await client.verifyPairing(input);
  return saveBrowserSessionContainerContext(container);
}

const browserSessionPairingCompletions = new Map();

async function completeBrowserSessionPairing(input = {}, sender = {}) {
  const site = String(input.site || "").trim();
  const targetUrl = BROWSER_SESSION_PAIRING_START_URLS[site];
  const tabId = Number(sender.tab?.id);
  const containerId = String(input.containerId || "").trim();
  const pairingKey = [containerId, String(input.code || "")].join("|");
  if (!targetUrl || !Number.isInteger(tabId) || !containerId) {
    throw new Error("浏览器会话配对页面信息无效");
  }
  if (browserSessionPairingCompletions.has(pairingKey)) {
    return browserSessionPairingCompletions.get(pairingKey);
  }
  const client = getBrowserSessionLauncherClient();
  const completion = (async () => {
    const status = await client.getBindingWizardStatus({ containerId });
    const purpose = BrowserSessionProfileBootstrap.normalizePairingPurpose(status?.bindingIntent?.purpose);
    if (purpose === BrowserSessionProfileBootstrap.PAIRING_PURPOSE_PROFILE_BOOTSTRAP) {
      if (site !== "buyin") throw new Error("登录态初始化必须在抖店同行采集页面完成");
      return BrowserSessionProfileBootstrap.completeProfileBootstrap({
        input,
        targetUrl,
        client,
        saveContainerContext: saveBrowserSessionContainerContext,
        updateTab: (url) => chrome.tabs.update(tabId, { url }),
      });
    }
    return BrowserSessionBindingOrchestrator.completePairing({
      input: { ...input, purpose },
      targetUrl,
      client,
      saveContainerContext: saveBrowserSessionContainerContext,
      claimConnection: claimLiveDashboardConnection,
      updateTab: (url) => chrome.tabs.update(tabId, { url }),
      normalizeErrorCode: (error) =>
        BrowserSessionBindingWizardState.normalizeBindingWizardErrorCode({
          code: classifyBrowserSessionError(error),
          message: browserSessionErrorMessage(error),
        }),
    });
  })();
  browserSessionPairingCompletions.set(pairingKey, completion);
  setTimeout(() => browserSessionPairingCompletions.delete(pairingKey), 60 * 1000);
  return completion;
}
async function getBrowserSessionBindingWizardStatus(input = {}) {
  const containerId = String(input.containerId || "").trim();
  if (!containerId) throw new Error("请选择要检查的独立会话");
  const facts = await BrowserSessionBindingOrchestrator.bindingWizardFacts({
    containerId,
    client: getBrowserSessionLauncherClient(),
    listConnections: getLiveDashboardConnectionSources,
  });
  return {
    ...facts,
    view: BrowserSessionBindingWizardState.deriveBindingWizardState(facts),
  };
}

async function retryBrowserSessionBinding(input = {}) {
  const containerId = String(input.containerId || "").trim();
  const client = getBrowserSessionLauncherClient();
  const status = await client.getBindingWizardStatus({ containerId });
  const intent = status?.bindingIntent || {};

  return beginBrowserSessionContainerPairing({
    containerId,
    site: String(intent.site || input.site || "").trim(),
    sourceType: intent.sourceType,
    roomName: intent.roomName,
    accountName: intent.accountName,
    reservationToken: String(intent.reservationToken || input.reservationToken || "").trim(),
    retryPairing: true,
  });
}

async function openBrowserSessionBinding(input = {}) {
  const containerId = String(input.containerId || "").trim();
  if (!containerId) throw new Error("请选择要打开的独立会话");
  const client = getBrowserSessionLauncherClient();
  const status = await client.getBindingWizardStatus({ containerId });
  const intent = status?.bindingIntent || {};
  const pairing = status?.pairing || {};
  const site = String(intent.site || input.site || "").trim();
  const url =
    (String(pairing.status || "") === "pending" && String(pairing.pairingUrl || "").trim()) ||
    String(intent.pageUrl || intent.targetUrl || BROWSER_SESSION_START_URLS[site] || "").trim();
  if (!url) throw new Error("独立会话缺少可打开的页面地址");
  return client.openContainer({ containerId, url });
}

async function cancelBrowserSessionBinding(input = {}) {
  const containerId = String(input.containerId || "").trim();
  if (!containerId) throw new Error("请选择要取消绑定的独立会话");
  const client = getBrowserSessionLauncherClient();
  let intent = {};
  const inputScope = {
    sourceType: String(input.sourceType || "").trim(),
    roomName: String(input.roomName || "").trim(),
    accountName: String(input.accountName || "").trim(),
    reservationToken: String(input.reservationToken || "").trim(),
  };
  const inputScopeComplete = Boolean(
    inputScope.sourceType && inputScope.roomName && inputScope.accountName && inputScope.reservationToken
  );
  if (!inputScopeComplete) {
    try {
      const status = await client.getBindingWizardStatus({ containerId });
      intent = status?.bindingIntent || {};
    } catch (error) {
      if (!BrowserSessionBindingCancellation.isMissingContainerError(error)) throw error;
      if (!inputScope.sourceType || !inputScope.roomName || !inputScope.accountName) throw error;
    }
  }
  return BrowserSessionBindingCancellation.cancelPendingBinding({
    containerId,
    scope: {
      sourceType: inputScope.sourceType || intent.sourceType,
      roomName: inputScope.roomName || intent.roomName,
      accountName: inputScope.accountName || intent.accountName,
      reservationToken: inputScope.reservationToken || intent.reservationToken,
    },
    client,
    cancelReservation: cancelLiveDashboardConnectionReservation,
  });
}

async function updateCurrentBrowserSessionBindingIntent(patch = {}) {
  try {
    const context = await getBrowserSessionContext();
    const client = getBrowserSessionLauncherClient();
    const status = await client.getBindingWizardStatus({ containerId: context.containerId });
    if (!status?.bindingIntent) return null;
    return client.updateBindingIntent({ containerId: context.containerId, ...patch });
  } catch (_error) {
    return null;
  }
}
async function claimLiveDashboardConnection(source = {}) {
  const context = await registerBrowserSessionInstallation();
  const boundSource = BrowserSessionContext.attachCurrentContainer(source, context);
  const captureContext = BrowserSessionContext.buildCaptureContext(boundSource, context, {
    includeDeviceCredential: true,
  });
  try {
    const connection = await requestBrowserSessionJson("/api/browser-sessions/connections", {
      method: "POST",
      body: {
        ...captureContext,
        ...(String(source.reservationToken || "").trim()
          ? { reservationToken: String(source.reservationToken).trim() }
          : {}),
        ...(source.reservationRequired === true ? { reservationRequired: true } : {}),
      },
    });
    const lease = await requestBrowserSessionJson("/api/browser-sessions/connections/lease", {
      method: "POST",
      body: captureContext,
    });
    await saveBrowserSessionDeviceStatus({
      status: "claimed",
      device: (await getBrowserSessionDeviceStatus()).device,
      error: null,
    });
    return { source: boundSource, captureContext, connection, lease };
  } catch (error) {
    const deviceStatus = await getBrowserSessionDeviceStatus();
    await saveBrowserSessionDeviceStatus({
      status: "error",
      device: deviceStatus.device,
      error: {
        code: classifyBrowserSessionError(error),
        message: browserSessionErrorMessage(error),
        rawMessage: String(error?.message || error || ""),
      },
    });
    throw error;
  }
}
async function openLiveDashboardConnection(input = {}) {
  const sourceId = String(input.sourceId || "").trim();
  const sources = await getLiveDashboardConnectionSources();
  const source = sources.find((item) => item.id === sourceId) || null;
  if (!source) throw new Error("数据连接不存在或已更新");
  if (source.bindingStatus === "unbound" || !source.sessionContainerId) {
    throw new Error("该连接尚未绑定浏览器会话，请在对应账号会话中连接当前页");
  }
  if (!source.pageUrl) {
    throw new Error("该连接尚未保存直播大屏网址，请先在对应页面连接当前页");
  }
  const container = source.sessionContainer || {};
  if (!container.id || !container.mode) {
    throw new Error("该连接缺少浏览器容器信息");
  }
  const client = getBrowserSessionLauncherClient();
  let containerId = container.id;
  if (container.mode === "shared") {
    const sharedContainer = await client.registerSharedContainer({
      id: container.id,
      label: container.label || "默认浏览器",
    });
    containerId = sharedContainer.id;
  }
  return client.openContainer({
    containerId,
    url: source.pageUrl,
  });
}

async function migrateLiveDashboardConnection(input = {}) {
  const sourceId = String(input.sourceId || "").trim();
  const targetContainerId = String(input.targetContainerId || "").trim();
  if (!sourceId || !targetContainerId) {
    throw new Error("请选择要迁移到的浏览器容器");
  }
  const sources = await getLiveDashboardConnectionSources();
  const source = sources.find((item) => item.id === sourceId) || null;
  if (!source) throw new Error("数据连接不存在或已更新");
  const context = await registerBrowserSessionInstallation();
  if (source.sessionContainerId !== context.containerId) {
    throw new Error("请在该连接当前归属的浏览器容器中执行迁移");
  }
  const captureContext = BrowserSessionContext.buildCaptureContext(source, context);
  const connection = await requestBrowserSessionJson("/api/browser-sessions/connections/migrate", {
    method: "POST",
    body: {
      ...captureContext,
      targetContainerId,
    },
  });
  return {
    source: liveDashboardSourceFromConnection(connection),
    sources: await getLiveDashboardConnectionSources(),
  };
}

async function saveWorkbenchSettings(input = {}) {
  const baseUrl = normalizeBaseUrl(input.baseUrl);
  await chrome.storage.sync.set({ baseUrl });
  return { baseUrl };
}

async function getExecutor() {
  const result = await chrome.storage.local.get([EXECUTOR_KEY]);
  return result[EXECUTOR_KEY] || null;
}

async function saveExecutor(executor) {
  await chrome.storage.local.set({ [EXECUTOR_KEY]: executor });
}

async function clearExecutor() {
  await chrome.storage.local.remove([EXECUTOR_KEY, ACTIVE_TASK_KEY]);
}

async function getActiveTask() {
  const result = await chrome.storage.local.get([ACTIVE_TASK_KEY]);
  return result[ACTIVE_TASK_KEY] || null;
}

async function saveActiveTask(task) {
  await chrome.storage.local.set({ [ACTIVE_TASK_KEY]: task });
}

async function clearActiveTask() {
  await chrome.storage.local.remove([ACTIVE_TASK_KEY]);
}

function alarmApi() {
  return globalThis.chrome?.alarms || null;
}

function requireAlarmApi() {
  const alarms = alarmApi();
  if (!alarms?.create || !alarms?.clear || !alarms?.onAlarm) {
    throw new Error("当前插件没有 alarms 权限，请在 chrome://extensions 重新加载扩展后再启动定时采集。");
  }
  return alarms;
}

function normalizeCaptureScheduleMinute(value, fallback = DEFAULT_CAPTURE_SCHEDULE_MINUTE) {
  const minute = Number(value);
  if (minute === 30) return 30;
  if (minute === 0) return 0;
  return fallback === 30 ? 30 : 0;
}

function normalizeCaptureScheduleMode(value, fallback = DEFAULT_CAPTURE_SCHEDULE_MODE) {
  const mode = String(value || "").trim();
  if (mode === "half_hourly") return "half_hourly";
  if (mode === "hourly") return "hourly";
  return fallback === "half_hourly" ? "half_hourly" : "hourly";
}

function inferCaptureScheduleMode(input = {}) {
  if (input.scheduleMode) {
    return normalizeCaptureScheduleMode(input.scheduleMode);
  }
  if (normalizeCaptureScheduleMinute(input.scheduleMinute) === 30) {
    return "half_hourly";
  }
  const nextRun = new Date(input.nextRunAt);
  if (Number.isFinite(nextRun.getTime())) {
    return normalizeCaptureScheduleMinute(nextRun.getMinutes() >= 30 ? 30 : 0) === 30
      ? "half_hourly"
      : "hourly";
  }
  return DEFAULT_CAPTURE_SCHEDULE_MODE;
}

function nextScheduledCaptureTime(scheduleMode = DEFAULT_CAPTURE_SCHEDULE_MODE, nowMs = Date.now(), { allowNow = false } = {}) {
  const mode = normalizeCaptureScheduleMode(scheduleMode);
  const hourStart = new Date(nowMs);
  hourStart.setMinutes(0, 0, 0);
  const candidateMinutes = mode === "half_hourly" ? [0, 30, 60] : [0, 60];
  for (const minute of candidateMinutes) {
    const next = new Date(hourStart);
    next.setMinutes(minute);
    if (allowNow ? next.getTime() >= nowMs : next.getTime() > nowMs) {
      return next.getTime();
    }
  }
  return hourStart.getTime() + 60 * 60 * 1000;
}

function createCaptureLabExecutorId() {
  const random = Math.random().toString(36).slice(2, 8);
  return `exec_${Date.now().toString(36)}_${random}`;
}

function meaningfulCaptureLabExecutorName(name, fallback) {
  const normalizedName = String(name || "").trim();
  if (!normalizedName || /^\d+$/.test(normalizedName) || normalizedName.length < 2) {
    return String(fallback || "采集执行器").trim();
  }
  return normalizedName;
}

function captureLabExecutorAutoName(input = {}, profile = captureProfile(input.profileId)) {
  const roomName = String(input.roomName || "").trim();
  const accountName = String(input.accountName || "").trim();
  return [roomName, accountName, profile.label].filter(Boolean).join(" · ");
}

function isAutoFollowProfile(profileId) {
  return AUTO_FOLLOW_PROFILE_IDS.has(captureProfile(profileId).id);
}

function normalizeFollowMode(value, profileId) {
  if (!isAutoFollowProfile(profileId)) return "strict";
  return String(value || "auto") === "strict" ? "strict" : "auto";
}

function normalizeRuntimeTarget(input = {}) {
  const target = input.runtimeTarget || {};
  return {
    tabId: Number.isInteger(target.tabId) ? target.tabId : Number.isInteger(input.tabId) ? input.tabId : null,
    windowId: Number.isInteger(target.windowId) ? target.windowId : Number.isInteger(input.windowId) ? input.windowId : null,
    pageUrl: String(target.pageUrl || input.pageUrl || ""),
    pageTitle: String(target.pageTitle || input.pageTitle || ""),
    resolvedAt: String(target.resolvedAt || ""),
    matchMode: String(target.matchMode || "") || "strict",
  };
}

function normalizeCaptureLabExecutor(input = {}) {
  const profile = captureProfile(input.profileId);
  const scheduleMode = inferCaptureScheduleMode(input);
  const scheduleMinute = scheduleMode === "half_hourly" ? 30 : 0;
  const roomName = String(input.roomName || "").trim();
  const accountName = String(input.accountName || "").trim();
  const fallbackName = String(input.pageTitle || profile.label || "采集执行器").trim();
  return {
    id: input.id || createCaptureLabExecutorId(),
    name:
      captureLabExecutorAutoName({ ...input, roomName, accountName }, profile) ||
      meaningfulCaptureLabExecutorName(input.name, fallbackName),
    enabled: input.enabled !== false,
    profileId: profile.id,
    profileLabel: profile.label,
    intervalMs: DEFAULT_CAPTURE_LAB_INTERVAL_MS,
    scheduleMode,
    scheduleMinute,
    tabs: Array.isArray(input.tabs) && input.tabs.length ? input.tabs : profile.defaultTabs,
    pageUrl: String(input.pageUrl || ""),
    pageTitle: String(input.pageTitle || ""),
    tabId: Number.isInteger(input.tabId) ? input.tabId : null,
    windowId: Number.isInteger(input.windowId) ? input.windowId : null,
    followMode: normalizeFollowMode(input.followMode, profile.id),
    runtimeTarget: normalizeRuntimeTarget(input),
    roomName,
    accountName,
    createdAt: input.createdAt || new Date().toISOString(),
    updatedAt: input.updatedAt || new Date().toISOString(),
    nextRunAt: input.nextRunAt || null,
    lastRunAt: input.lastRunAt || null,
    lastStatus: input.lastStatus || "",
    lastError: input.lastError || "",
  };
}

function sameCaptureLabExecutorTarget(left = {}, right = {}) {
  if (left.id && right.id && left.id === right.id) return true;
  const profile = captureProfile(left.profileId);
  if (profile.id !== captureProfile(right.profileId).id) return false;
  if (isAutoFollowProfile(profile.id)) {
    return (
      String(left.roomName || "").trim() === String(right.roomName || "").trim() &&
      String(left.accountName || "").trim() === String(right.accountName || "").trim()
    );
  }
  if (!left?.pageUrl || !right?.pageUrl) return false;
  return profile.sameTargetUrl(left.pageUrl, right.pageUrl) || left.pageUrl === right.pageUrl;
}

function executorTimestamp(executor = {}) {
  return new Date(executor.updatedAt || executor.createdAt || 0).getTime() || 0;
}

function dedupeCaptureLabExecutors(executors = []) {
  const sorted = executors
    .map(normalizeCaptureLabExecutor)
    .filter((executor) => executor.pageUrl)
    .sort((left, right) => {
      if (left.enabled !== right.enabled) return left.enabled ? -1 : 1;
      return executorTimestamp(right) - executorTimestamp(left);
    });
  const result = [];
  for (const executor of sorted) {
    if (result.some((existing) => sameCaptureLabExecutorTarget(existing, executor))) {
      continue;
    }
    result.push(executor);
  }
  return result.sort((left, right) => executorTimestamp(right) - executorTimestamp(left));
}

async function saveCaptureLabExecutors(executors = []) {
  const normalized = dedupeCaptureLabExecutors(executors);
  await chrome.storage.local.set({
    [CAPTURE_LAB_EXECUTORS_KEY]: normalized,
  });
  return normalized;
}

function migrateLegacyCaptureLabConfig(config) {
  if (!config?.pageUrl) return null;
  return normalizeCaptureLabExecutor({
    ...config,
    id: config.id || "legacy_default",
    name: config.name || config.pageTitle || config.profileLabel || "旧版定时采集",
  });
}

async function getCaptureLabExecutors() {
  const result = await chrome.storage.local.get([
    CAPTURE_LAB_EXECUTORS_KEY,
    CAPTURE_LAB_CONFIG_KEY,
  ]);
  const existing = Array.isArray(result[CAPTURE_LAB_EXECUTORS_KEY])
    ? result[CAPTURE_LAB_EXECUTORS_KEY].map(normalizeCaptureLabExecutor)
    : [];
  if (existing.length) {
    const cleaned = dedupeCaptureLabExecutors(existing);
    if (cleaned.length !== existing.length) {
      await saveCaptureLabExecutors(cleaned);
    }
    return cleaned;
  }

  const migrated = migrateLegacyCaptureLabConfig(result[CAPTURE_LAB_CONFIG_KEY]);
  if (!migrated) return [];
  await saveCaptureLabExecutors([migrated]);
  return [migrated];
}

function getCaptureLabAlarm() {
  const alarms = alarmApi();
  if (!alarms?.get) return Promise.resolve(null);
  return new Promise((resolve) => {
    alarms.get(CAPTURE_LAB_ALARM_NAME, (alarm) => resolve(alarm || null));
  });
}

function nextEnabledCaptureLabExecutor(executors = [], nowMs = Date.now()) {
  return executors
    .filter((executor) => executor.enabled)
    .map((executor) => {
      const time = new Date(executor.nextRunAt).getTime();
      return {
        executor,
        time: Number.isFinite(time)
          ? time
          : nextScheduledCaptureTime(executor.scheduleMode, nowMs),
      };
    })
    .sort((left, right) => left.time - right.time)[0] || null;
}

async function createCaptureLabAlarm(executors = [], { clearExisting = false } = {}) {
  const alarms = requireAlarmApi();
  if (clearExisting) {
    await alarms.clear(CAPTURE_LAB_ALARM_NAME);
  }
  const nowMs = Date.now();
  const normalized = executors.map((executor) => {
    const currentNextRun = new Date(executor.nextRunAt).getTime();
    return normalizeCaptureLabExecutor({
      ...executor,
      nextRunAt:
        executor.enabled &&
        (!Number.isFinite(currentNextRun) || currentNextRun < nowMs - 5000)
          ? new Date(
              nextScheduledCaptureTime(executor.scheduleMode, nowMs, {
                allowNow: true,
              })
            ).toISOString()
          : executor.nextRunAt,
    });
  });
  // Compass 直播大屏在排班结束时走结构化提交，不属于截图执行器调度。
  const screenshotExecutors = normalized.filter(
    (executor) => executor.profileId !== "compass_live_dashboard"
  );
  const next = nextEnabledCaptureLabExecutor(screenshotExecutors, nowMs);
  if (!next) {
    await alarms.clear(CAPTURE_LAB_ALARM_NAME);
    await saveCaptureLabExecutors(normalized);
    return normalized;
  }
  alarms.create(CAPTURE_LAB_ALARM_NAME, {
    when: next.time,
  });
  await saveCaptureLabExecutors(
    normalized.map((executor) => ({
      ...executor,
      alarmEnsuredAt: new Date().toISOString(),
    }))
  );
  return normalized;
}

async function ensureCaptureLabAlarm() {
  const executors = await getCaptureLabExecutors();
  if (
    !executors.some(
      (executor) =>
        executor.enabled && executor.profileId !== "compass_live_dashboard"
    )
  ) {
    await alarmApi()?.clear?.(CAPTURE_LAB_ALARM_NAME);
    return executors;
  }
  const alarms = alarmApi();
  if (!alarms?.create) return executors;
  const existingAlarm = await getCaptureLabAlarm();
  if (existingAlarm) return executors;
  return createCaptureLabAlarm(executors);
}

function isQianchuanCaptureUrl(value) {
  try {
    const url = new URL(value);
    return (
      url.hostname === "qianchuan.jinritemai.com" &&
      url.pathname.startsWith("/uni-prom/detail")
    );
  } catch {
    return false;
  }
}

function isQianchuanDashboardUrl(value) {
  try {
    const url = new URL(value);
    return (
      url.hostname === "qianchuan.jinritemai.com" &&
      url.pathname.startsWith("/board-next")
    );
  } catch {
    return false;
  }
}

function isCompassLiveDashboardUrl(value) {
  try {
    const url = new URL(value);
    return (
      url.hostname === "compass.jinritemai.com" &&
      url.pathname.startsWith("/screen/live/talent")
    );
  } catch {
    return false;
  }
}

function isBuyinUrl(value) {
  try {
    return new URL(value).hostname === "buyin.jinritemai.com";
  } catch {
    return false;
  }
}

function captureProfile(profileId) {
  return (
    CAPTURE_PAGE_PROFILES[profileId] ||
    CAPTURE_PAGE_PROFILES[DEFAULT_CAPTURE_PROFILE_ID]
  );
}

function captureProfileSummary(profile) {
  return {
    id: profile.id,
    label: profile.label,
  };
}

function isSupportedCaptureUrl(value, profileId) {
  return captureProfile(profileId).isValidUrl(value);
}

function sameQianchuanTaskUrl(left, right) {
  try {
    const current = new URL(left);
    const target = new URL(right);
    const currentAdId = current.searchParams.get("adId");
    const targetAdId = target.searchParams.get("adId");
    return (
      current.hostname === target.hostname &&
      current.pathname === target.pathname &&
      Boolean(currentAdId) &&
      currentAdId === targetAdId
    );
  } catch {
    return false;
  }
}

function sameNonEmptySearchParam(current, target, key) {
  const currentValue = current.searchParams.get(key);
  const targetValue = target.searchParams.get(key);
  return Boolean(currentValue) && currentValue === targetValue;
}

function sameQianchuanDashboardUrl(left, right) {
  return Boolean(LiveDashboardPageScope?.sameQianchuanDashboardUrl?.(left, right));
}

function sameCompassLiveDashboardUrl(left, right) {
  return Boolean(LiveDashboardPageScope?.sameCompassLiveDashboardUrl?.(left, right));
}

async function queryTabs(query) {
  return chrome.tabs.query(query);
}

async function activeTab() {
  const [tab] = await queryTabs({ active: true, currentWindow: true });
  return tab || null;
}

async function focusTab(tab) {
  if (!tab?.id) return null;
  const updated = await chrome.tabs.update(tab.id, { active: true }).catch(() => tab);
  if (tab.windowId && chrome.windows?.update) {
    await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
  }
  return updated || tab;
}

async function findBuyinTab() {
  const current = await activeTab();
  if (isBuyinUrl(current?.url)) return current;
  const tabs = await queryTabs({ url: "https://buyin.jinritemai.com/*" });
  return tabs[0] || null;
}

async function openBuyinCompetitorPage(input = {}) {
  const targetUrl = input.url || BUYIN_COMPETITOR_DEFAULT_PAGE;
  const current = await findBuyinTab();
  if (current?.id) {
    const updated = await chrome.tabs.update(current.id, {
      url: targetUrl,
      active: true,
    });
    if (current.windowId && chrome.windows?.update) {
      await chrome.windows.update(current.windowId, { focused: true }).catch(() => {});
    }
    return {
      pageUrl: updated?.url || targetUrl,
      pageTitle: updated?.title || "buyin 达人广场",
      reused: true,
    };
  }
  const created = await chrome.tabs.create({ url: targetUrl, active: true });
  return {
    pageUrl: created?.url || targetUrl,
    pageTitle: created?.title || "buyin 达人广场",
    reused: false,
  };
}

async function captureTabContext(tab, config = {}) {
  if (!tab?.id) return null;
  const payload = {
    profileId: config.profileId || DEFAULT_CAPTURE_PROFILE_ID,
    roomName: config.roomName || "",
    accountName: config.accountName || "",
  };
  try {
    const response = await withTimeout(
      sendTabMessage(tab.id, {
        type: "QIANCHUAN_CAPTURE_CONTEXT_PING",
        payload,
      }),
      PAGE_STATE_TIMEOUT_MS,
      "页面语义状态检测超时"
    );
    return response?.ok ? response : null;
  } catch (error) {
    if (!isReceiverMissingError(error)) return null;
    try {
      await ensureContentScript(tab, config);
      const response = await withTimeout(
        sendTabMessage(tab.id, {
          type: "QIANCHUAN_CAPTURE_CONTEXT_PING",
          payload,
        }),
        PAGE_INJECT_TIMEOUT_MS,
        "页面脚本自动注入超时"
      );
      return response?.ok ? response : null;
    } catch {
      return null;
    }
  }
}

async function resolveCaptureLabTab(config = {}) {
  const profile = captureProfile(config.profileId);
  const isAutoFollow = normalizeFollowMode(config.followMode, profile.id) === "auto";
  if (!isAutoFollow) {
    if (config.tabId) {
      const tab = await chrome.tabs.get(config.tabId).catch(() => null);
      if (
        tab?.id &&
        profile.isValidUrl(tab.url) &&
        (!config.pageUrl ||
          profile.sameTargetUrl(tab.url, config.pageUrl) ||
          tab.url === config.pageUrl)
      ) {
        return { tab, matchMode: "strict", context: null };
      }
    }
    const tabs = await queryTabs({ url: profile.tabUrlPatterns });
    if (!tabs.length) return { tab: null, matchMode: "none", context: null };
    if (config.pageUrl) {
      const tab =
        tabs.find((item) => profile.sameTargetUrl(item.url, config.pageUrl)) ||
        tabs.find((item) => item.url === config.pageUrl) ||
        tabs[0];
      return { tab, matchMode: "strict", context: null };
    }
    return { tab: tabs[0], matchMode: "first-tab", context: null };
  }

  const tabs = await queryTabs({ url: profile.tabUrlPatterns });
  if (!tabs.length) return { tab: null, matchMode: "none", context: null };
  const rememberedTabId = Number(config.runtimeTarget?.tabId || config.tabId || 0);
  const rememberedTab = rememberedTabId > 0
    ? tabs.find((tab) => Number(tab.id) === rememberedTabId) || null
    : null;
  if (rememberedTab) {
    const context = await captureTabContext(rememberedTab, config);
    const rememberedPageUrl = String(config.runtimeTarget?.pageUrl || config.pageUrl || "");
    const targetMatched = Boolean(
      rememberedPageUrl &&
        (profile.sameTargetUrl(rememberedTab.url, rememberedPageUrl) ||
          rememberedTab.url === rememberedPageUrl)
    );
    if (
      context?.ok &&
      context.pageReady !== false &&
      (context.scope?.scopeMatched || targetMatched)
    ) {
      return { tab: rememberedTab, matchMode: "registered-tab", context };
    }
    // 排班结束任务会在正式读取快照前刷新并重新注入脚本。已保存且 URL
    // 仍严格匹配的页面，不应因页面刚恢复、content script 尚未响应而在
    // “找页面”阶段提前放弃；后续仍由刷新后的 scope 与新快照决定是否提交。
    if (targetMatched && !context?.ok) {
      return { tab: rememberedTab, matchMode: "registered-tab-script-recovery", context: null };
    }
  }
  const candidates = [];
  for (const tab of tabs) {
    const context = await captureTabContext(tab, config);
    if (!context?.ok) continue;
    const scope = context.scope || {};
    const scopeMatched = Boolean(scope.scopeMatched);
    const pageReady = context.pageReady !== false;
    const sameRuntimeUrl = Boolean(config.pageUrl && tab.url === config.pageUrl);
    const score = (scopeMatched ? 100 : 0) + (pageReady ? 10 : 0) + (sameRuntimeUrl ? 1 : 0);
    candidates.push({ tab, context, scopeMatched, pageReady, score });
  }
  const scoped = candidates.filter((candidate) => candidate.scopeMatched);
  if (scoped.length === 1) {
    return { tab: scoped[0].tab, matchMode: "semantic", context: scoped[0].context };
  }
  if (scoped.length > 1) {
    return { tab: null, matchMode: "ambiguous", context: null };
  }
  if (tabs.length === 1) {
    const only = candidates[0];
    if (only?.pageReady) {
      return { tab: only.tab, matchMode: "single-tab-fallback", context: only.context };
    }
    // 单一候选页没有可供误选的对象。让排班结束流程先刷新并重新注入，
    // 而不是把短暂的页面脚本延迟直接记为一次错过的自动提交。
    return { tab: tabs[0], matchMode: "single-tab-script-recovery", context: null };
  }
  return { tab: null, matchMode: candidates.length ? "scope-not-found" : "script-not-ready", context: null };
}

function captureLabResolutionError(resolution = {}) {
  const messages = {
    none: "没有打开对应类型的大屏页面",
    ambiguous: "找到多个匹配的大屏页面，无法确定应提交哪一个",
    "scope-not-found": "已找到大屏页面，但直播间或账号与当前数据连接不一致",
    "script-not-ready": "已找到大屏页面，但页面脚本尚未就绪",
  };
  return messages[resolution.matchMode] || "没有找到当前数据连接对应的大屏页面";
}

async function findCaptureLabTab(config = {}) {
  return (await resolveCaptureLabTab(config)).tab;
}

async function persistCaptureRuntimeTarget(config, tab, matchMode = "strict") {
  if (!config?.id || !tab?.id) return config;
  const resolvedAt = new Date().toISOString();
  const updated = normalizeCaptureLabExecutor({
    ...config,
    tabId: tab.id,
    windowId: tab.windowId || null,
    pageUrl: tab.url || config.pageUrl || "",
    pageTitle: tab.title || config.pageTitle || "",
    runtimeTarget: {
      tabId: tab.id,
      windowId: tab.windowId || null,
      pageUrl: tab.url || config.pageUrl || "",
      pageTitle: tab.title || config.pageTitle || "",
      resolvedAt,
      matchMode,
    },
  });
  const executors = await getCaptureLabExecutors();
  await saveCaptureLabExecutors(
    executors.map((executor) => (executor.id === config.id ? updated : executor))
  );
  return updated;
}

async function requestJson(path, { method = "GET", body } = {}) {
  const baseUrl = await getBaseUrl();
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || `HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return data.data;
}

async function listScheduleRoomOptions() {
  const controller =
    typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => controller.abort(), 1200)
    : null;
  const rooms = await (async () => {
    try {
      const baseUrl = await getBaseUrl();
      const response = await fetch(`${baseUrl}/api/schedules/rooms`, {
        headers: { Accept: "application/json" },
        signal: controller?.signal,
      });
      const data = await response.json().catch(() => ({}));
      return response.ok ? data.data : [];
    } catch {
      return [];
    } finally {
      if (timer) clearTimeout(timer);
    }
  })();
  if (!Array.isArray(rooms)) return [];
  const seen = new Set();
  return rooms
    .map((room) => ({
      name: String(room?.name || room || "").trim(),
      slotIndex: Number(room?.slotIndex ?? room?.slot_index ?? 0),
      accountNames: [
        ...new Set(
          (Array.isArray(room?.accountNames)
            ? room.accountNames
            : Array.isArray(room?.account_names)
              ? room.account_names
              : [])
            .map((accountName) => String(accountName || "").trim())
            .filter(Boolean)
        ),
      ],
    }))
    .filter((room) => {
      if (!room.name || seen.has(room.name)) return false;
      seen.add(room.name);
      return true;
    });
}

function shanghaiBusinessDate(value = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const lookup = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${lookup.year}-${lookup.month}-${lookup.day}`;
}

async function listTodayScheduleEntries() {
  const today = shanghaiBusinessDate();
  const dates = LiveDashboardSubmission.scheduleLookupDates(today);
  const results = await Promise.all(
    dates.map((date) => requestJson("/api/schedules?date=" + encodeURIComponent(date)))
  );
  return results.flatMap((entries) => (Array.isArray(entries) ? entries : []));
}

async function listRecentDataSheetsForScope(input = {}) {
  const profileId = String(input.profileId || "").trim();
  const businessDate = shanghaiBusinessDate();
  const businessDates = LiveDashboardSubmission.scheduleLookupDates(businessDate);
  const endpoint = profileId === "qianchuan_dashboard"
    ? "/api/qianchuan-data-sheets"
    : profileId === "compass_live_dashboard"
      ? "/api/live-data-sheets"
      : "";
  if (!endpoint) throw new Error("当前页面类型没有可选择的数据单");
  const days = [];
  for (const date of businessDates) {
    days.push(
      await requestJson(endpoint + "?date=" + encodeURIComponent(date))
    );
  }
  return {
    businessDate,
    businessDates,
    profileId,
    sheets: LiveDashboardSubmission.recentDataSheets(days, {
      roomName: input.roomName,
      accountName: input.accountName,
    }),
  };
}

async function requestFormData(path, formData, { method = "POST" } = {}) {
  const baseUrl = await getBaseUrl();
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Accept: "application/json",
    },
    body: formData,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || `HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return data.data;
}

function dataUrlToBlob(dataUrl) {
  const match = String(dataUrl || "").match(/^data:([^;,]+);base64,(.+)$/);
  if (!match) return null;
  const [, mimeType, base64] = match;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new Blob([bytes], { type: mimeType || "image/png" });
}

function firstImageDataUrl(value) {
  if (!value || typeof value !== "object") return "";
  if (
    typeof value.imageDataUrl === "string" &&
    value.imageDataUrl.startsWith("data:image/")
  ) {
    return value.imageDataUrl;
  }
  if (typeof value.dataUrl === "string" && value.dataUrl.startsWith("data:image/")) {
    return value.dataUrl;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = firstImageDataUrl(item);
      if (found) return found;
    }
    return "";
  }
  for (const item of Object.values(value)) {
    const found = firstImageDataUrl(item);
    if (found) return found;
  }
  return "";
}

function stripImageDataUrls(value) {
  if (Array.isArray(value)) {
    return value.map(stripImageDataUrls);
  }
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      key === "imageDataUrl" || key === "dataUrl"
        ? "[uploaded-with-multipart-image]"
        : stripImageDataUrls(item),
    ])
  );
}

async function registerExecutor(input = {}) {
  const baseUrl = normalizeBaseUrl(input.baseUrl);
  await chrome.storage.sync.set({ baseUrl });
  const executor = await requestJson("/api/capture/executors", {
    method: "POST",
    body: {
      name: input.name,
      executorType: input.executorType || "qianchuan_material",
      roomName: input.roomName,
      accountName: input.accountName,
      pageKind: input.pageKind || "qianchuan_material",
      capabilities: ["js_capture"],
      pageUrl: input.pageUrl,
      pageTitle: input.pageTitle,
    },
  });
  await saveExecutor(executor);
  return executor;
}

async function heartbeat(input = {}) {
  const executor = await getExecutor();
  if (!executor?.id || !executor?.secret) return null;
  const updated = await requestJson(
    `/api/capture/executors/${encodeURIComponent(executor.id)}/heartbeat`,
    {
      method: "POST",
      body: {
        secret: executor.secret,
        status: input.status || "idle",
        pageUrl: input.pageUrl,
        pageTitle: input.pageTitle,
        errorCode: input.errorCode,
      },
    }
  );
  await saveExecutor({ ...executor, ...updated, secret: executor.secret });
  return updated;
}

async function claimTask(input = {}) {
  const executor = await getExecutor();
  if (!executor?.id || !executor?.secret) return null;
  const activeTask = await getActiveTask();
  if (activeTask?.id) return activeTask;
  const task = await requestJson(
    `/api/capture/executors/${encodeURIComponent(executor.id)}/claim`,
    {
      method: "POST",
      body: {
        secret: executor.secret,
        pageUrl: input.pageUrl,
        pageTitle: input.pageTitle,
      },
    }
  );
  if (task?.id) await saveActiveTask(task);
  return task || null;
}

async function uploadTask(input = {}) {
  const executor = await getExecutor();
  if (!executor?.id || !executor?.secret) {
    throw new Error("执行器未注册");
  }
  const result = await requestJson(`/api/capture/tasks/${encodeURIComponent(input.taskId)}/upload`, {
    method: "POST",
    body: {
      executorId: executor.id,
      secret: executor.secret,
      pageUrl: input.pageUrl,
      pageTitle: input.pageTitle,
      payload: input.payload,
    },
  });
  await clearActiveTask();
  return result;
}

async function failTask(input = {}) {
  const executor = await getExecutor();
  if (!executor?.id || !executor?.secret) return null;
  const result = await requestJson(`/api/capture/tasks/${encodeURIComponent(input.taskId)}/fail`, {
    method: "POST",
    body: {
      executorId: executor.id,
      secret: executor.secret,
      errorCode: input.errorCode || "capture_failed",
      errorMessage: input.errorMessage || "采集失败",
      pageUrl: input.pageUrl,
      pageTitle: input.pageTitle,
    },
  });
  await clearActiveTask();
  return result;
}

async function uploadLabRun(input = {}) {
  const uploadInput = withExtensionUploadMetadata(input, "capture_log_upload");
  const imageDataUrl = firstImageDataUrl(uploadInput);
  if (imageDataUrl) {
    const blob = dataUrlToBlob(imageDataUrl);
    if (blob) {
      const payload = stripImageDataUrls({
        ...uploadInput,
        uploadedAt: new Date().toISOString(),
      });
      const formData = new FormData();
      formData.append("payload", JSON.stringify(payload));
      formData.append("image", blob, `${sanitizeFilenamePart(uploadInput.rawPayload?.profileId || "capture")}.png`);
      return requestFormData("/api/capture-lab/runs", formData);
    }
  }
  return requestJson("/api/capture-lab/runs", {
    method: "POST",
    body: {
      ...uploadInput,
      uploadedAt: uploadInput.uploadedAt || new Date().toISOString(),
    },
  });
}

const FORMAL_CAPTURE_ENDPOINTS = {

  qianchuan_dashboard: {
    type: "screenshot",
    path: "/api/qianchuan-data-sheets/auto-upload",
  },
  qianchuan_material: {
    type: "json",
    path: "/api/qianchuan-materials/import",
  },
};

function captureProfileId(input = {}) {
  return String(input.rawPayload?.profileId || input.profileId || "").trim();
}

function captureUploadedAt(input = {}) {
  return (
    input.uploadedAt ||
    input.capturedAt ||
    input.finishedAt ||
    input.rawPayload?.uploadedAt ||
    input.rawPayload?.capturedAt ||
    input.rawPayload?.finishedAt ||
    new Date().toISOString()
  );
}

function captureScope(input = {}) {
  return {
    roomName: input.roomName || input.rawPayload?.roomName || "",
    accountName: input.accountName || input.rawPayload?.accountName || "",
  };
}

function assertCaptureScope(scope = {}, actionName = "采集") {
  const roomName = String(scope.roomName || "").trim();
  const accountName = String(scope.accountName || "").trim();
  if (!roomName) {
    throw new Error(`${actionName}缺少直播间绑定，请在执行器里选择系统直播间后再采集。`);
  }
  if (!accountName) {
    throw new Error(`${actionName}缺少账号绑定，请在执行器里选择账号后再采集。`);
  }
  return { roomName, accountName };
}

async function uploadFormalCapture(input = {}) {
  const profileId = captureProfileId(input);
  const endpoint = FORMAL_CAPTURE_ENDPOINTS[profileId];
  if (!endpoint) {
    throw new Error(`未知采集 profile：${profileId || "empty"}`);
  }

  const scope = assertCaptureScope(captureScope(input), "采集上传");
  const scopedInput = withExtensionUploadMetadata({
    ...input,
    ...scope,
    profileId,
    source: "extension",
    uploadedAt: captureUploadedAt(input),
  }, "business_module_upload");
  const fileName = structuredCaptureFilename({
    capturedAt: scopedInput.uploadedAt,
    roomName: scopedInput.roomName,
    accountName: scopedInput.accountName,
    profileId,
    pageTitle: input.pageTitle || input.rawPayload?.pageTitle || "",
  });
  const payload = stripImageDataUrls({
    ...scopedInput,
    fileName,
  });
  const attempt = {
    executorInstanceId: input.executorInstanceId || input.rawPayload?.executorInstanceId || "",
    profileId,
    roomName: scope.roomName,
    accountName: scope.accountName,
    triggerType: scopedInput.triggerType,
    attemptedAt: scopedInput.uploadedAt,
  };

  try {
    let result;
    if (endpoint.type === "json") {
      result = await requestJson(endpoint.path, {
        method: "POST",
        body: payload,
      });
    } else {
      const imageDataUrl = firstImageDataUrl(input);
      const blob = dataUrlToBlob(imageDataUrl);
      if (!blob) {
        throw errorWithFailureNode(
          new Error("截图数据为空，无法上传到业务模块"),
          "prepare_upload_payload"
        );
      }

      const formData = new FormData();
      formData.append("payload", JSON.stringify(payload));
      formData.append("image", blob, fileName);
      result = await requestFormData(endpoint.path, formData);
    }

    await safelyRecordBrowserSessionUploadAttempt({
      ...attempt,
      status: "succeeded",
      failureNode: "",
      details: { endpoint: endpoint.path, fileName },
    });
    return result;
  } catch (error) {
    await safelyRecordBrowserSessionUploadAttempt({
      ...attempt,
      status: "failed",
      failureNode: error.failureNode || "business_module_upload",
      errorMessage: error.message || "业务模块上传失败",
      details: { endpoint: endpoint.path, fileName },
    });
    throw error;
  }
}

function sanitizeFilenamePart(value, fallback = "capture") {
  const text = String(value || fallback)
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
  return text || fallback;
}

function timestampForFilename(date = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
  ].join("-") +
    "_" +
    [pad(date.getHours()), pad(date.getMinutes()), pad(date.getSeconds())].join("-");
}

function compactTimestampForFilename(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  const safeDate = Number.isFinite(date.getTime()) ? date : new Date();
  const pad = (part) => String(part).padStart(2, "0");
  return `${safeDate.getFullYear()}${pad(safeDate.getMonth() + 1)}${pad(
    safeDate.getDate()
  )}_${pad(safeDate.getHours())}${pad(safeDate.getMinutes())}${pad(
    safeDate.getSeconds()
  )}`;
}

function structuredCaptureFilename({
  capturedAt = new Date(),
  roomName = "",
  accountName = "",
  profileId = "",
  profileLabel = "",
  pageTitle = "",
} = {}) {
  const profile = captureProfile(profileId);
  const parts = [
    compactTimestampForFilename(capturedAt),
    sanitizeFilenamePart(roomName, "直播间"),
    sanitizeFilenamePart(accountName, "账号"),
    sanitizeFilenamePart(profileLabel || profile.label || pageTitle || profileId, "采集页面"),
  ];
  return `${parts.join("_")}.png`;
}

function captureVisibleTab(windowId, options = { format: "png" }) {
  return new Promise((resolve, reject) => {
    chrome.tabs.captureVisibleTab(windowId, options, (dataUrl) => {
      const lastError = chrome.runtime.lastError;
      if (lastError) {
        reject(new Error(lastError.message));
        return;
      }
      if (!dataUrl) {
        reject(new Error("截图失败：浏览器没有返回图片数据"));
        return;
      }
      resolve(dataUrl);
    });
  });
}

function debuggerTarget(tabId) {
  return { tabId };
}

function attachDebugger(tabId) {
  return new Promise((resolve, reject) => {
    if (!chrome.debugger?.attach) {
      reject(new Error("当前插件没有 debugger 权限，请重新加载扩展。"));
      return;
    }
    chrome.debugger.attach(debuggerTarget(tabId), DEBUGGER_PROTOCOL_VERSION, () => {
      const lastError = chrome.runtime.lastError;
      if (lastError) {
        reject(new Error(lastError.message));
        return;
      }
      resolve();
    });
  });
}

function detachDebugger(tabId) {
  return new Promise((resolve) => {
    if (!chrome.debugger?.detach) {
      resolve();
      return;
    }
    chrome.debugger.detach(debuggerTarget(tabId), () => {
      resolve();
    });
  });
}

function sendDebuggerCommand(tabId, method, params = {}) {
  return new Promise((resolve, reject) => {
    chrome.debugger.sendCommand(debuggerTarget(tabId), method, params, (result) => {
      const lastError = chrome.runtime.lastError;
      if (lastError) {
        reject(new Error(lastError.message));
        return;
      }
      resolve(result || {});
    });
  });
}

function debuggerCaptureErrorMessage(error) {
  const message = error?.message || "CDP 截图失败";
  if (/Another debugger is already attached/i.test(message)) {
    return "当前标签页已经被 DevTools 或其他调试器占用，请关闭该页开发者工具后重试";
  }
  if (/Cannot access|not permitted|permission/i.test(message)) {
    return "插件没有 debugger 权限，请重新加载最新版扩展并允许调试权限";
  }
  if (/No tab with id|Cannot find context|Target closed/i.test(message)) {
    return "目标标签页已关闭或被浏览器丢弃，请重新打开页面后重试";
  }
  return message;
}

async function captureTabWithDebugger(tabId, options = {}) {
  if (!tabId) {
    throw new Error("没有找到可截图的标签页");
  }
  let attached = false;
  try {
    await attachDebugger(tabId);
    attached = true;
    await sendDebuggerCommand(tabId, "Page.enable").catch(() => {});
    const result = await sendDebuggerCommand(tabId, "Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
      ...options,
    });
    if (!result?.data) {
      throw new Error("CDP 截图失败：浏览器没有返回图片数据");
    }
    return `data:image/png;base64,${result.data}`;
  } catch (error) {
    const message = debuggerCaptureErrorMessage(error);
    throw new Error(`后台截图失败：${message}`);
  } finally {
    if (attached) {
      await detachDebugger(tabId);
    }
  }
}

async function focusTabForVisibleCapture(tab, attempt = 0) {
  if (!tab?.id) {
    throw new Error("没有找到可截图的标签页");
  }
  const latestTab = await chrome.tabs.get(tab.id).catch(() => tab);
  const windowId = latestTab?.windowId || tab.windowId;
  if (!windowId) {
    throw new Error("没有找到可截图的浏览器窗口");
  }

  const currentWindow = await chrome.windows.get(windowId).catch(() => null);
  if (currentWindow?.state === "minimized") {
    await chrome.windows
      .update(windowId, { state: "normal", focused: true })
      .catch(() => {});
    await wait(SCREENSHOT_FOCUS_SETTLE_MS);
  } else {
    await chrome.windows.update(windowId, { focused: true }).catch(() => {});
  }

  await chrome.tabs.update(latestTab.id || tab.id, { active: true }).catch(() => {});
  await chrome.windows.update(windowId, { focused: true }).catch(() => {});
  const readyTab = await waitForTabComplete(latestTab.id || tab.id, 12 * 1000);
  await wait(SCREENSHOT_FOCUS_SETTLE_MS + attempt * 450);
  return readyTab?.id ? readyTab : latestTab;
}

function screenshotFailureMessage(error, retryCount) {
  const message = error?.message || "浏览器没有返回图片数据";
  const hint = /image readback failed/i.test(message)
    ? "；插件已重新聚焦窗口/标签页并等待页面稳定后重试"
    : "";
  return `截图失败：${message}${hint}；已自动重试 ${retryCount} 次`;
}

async function captureVisibleTabWithRetry(target, options = { format: "png" }) {
  const hasTabTarget = typeof target === "object" && target !== null;
  let tab = hasTabTarget ? target : null;
  let windowId = hasTabTarget ? target.windowId : target;
  let lastError = null;
  for (let attempt = 0; attempt <= SCREENSHOT_RETRY_DELAYS_MS.length; attempt += 1) {
    if (attempt > 0) {
      await wait(SCREENSHOT_RETRY_DELAYS_MS[attempt - 1]);
    }
    try {
      if (tab) {
        tab = await focusTabForVisibleCapture(tab, attempt);
        windowId = tab.windowId || windowId;
      } else if (windowId && chrome.windows?.update) {
        await chrome.windows.update(windowId, { focused: true }).catch(() => {});
        await wait(SCREENSHOT_FOCUS_SETTLE_MS + attempt * 450);
      }
      return await captureVisibleTab(windowId, options);
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(screenshotFailureMessage(lastError, SCREENSHOT_RETRY_DELAYS_MS.length));
}

function normalizeImageCleanupSettings(input = {}) {
  const retentionDays = Number(input.retentionDays);
  return {
    enabled: input.enabled !== false,
    retentionDays: IMAGE_RETENTION_OPTIONS.has(retentionDays)
      ? retentionDays
      : DEFAULT_IMAGE_RETENTION_DAYS,
    cleanupTime: DEFAULT_IMAGE_CLEANUP_TIME,
    lastRunAt: String(input.lastRunAt || ""),
    lastResult: input.lastResult || null,
  };
}

async function getImageCleanupSettings() {
  const result = await chrome.storage.local.get([IMAGE_CLEANUP_SETTINGS_KEY]);
  return normalizeImageCleanupSettings(result[IMAGE_CLEANUP_SETTINGS_KEY] || {});
}

async function saveImageCleanupSettings(input = {}) {
  const settings = normalizeImageCleanupSettings(input);
  await chrome.storage.local.set({ [IMAGE_CLEANUP_SETTINGS_KEY]: settings });
  return settings;
}

async function getCaptureDownloadRegistry() {
  const result = await chrome.storage.local.get([CAPTURE_DOWNLOAD_REGISTRY_KEY]);
  return Array.isArray(result[CAPTURE_DOWNLOAD_REGISTRY_KEY])
    ? result[CAPTURE_DOWNLOAD_REGISTRY_KEY]
    : [];
}

async function rememberCaptureDownload(record = {}) {
  if (!Number.isInteger(Number(record.downloadId))) return;
  const registry = await getCaptureDownloadRegistry();
  const next = [
    {
      downloadId: Number(record.downloadId),
      filename: String(record.filename || ""),
      capturedAt: String(record.capturedAt || new Date().toISOString()),
      profileId: String(record.profileId || ""),
      executorInstanceId: String(record.executorInstanceId || ""),
      roomName: String(record.roomName || ""),
      accountName: String(record.accountName || ""),
    },
    ...registry.filter((item) => Number(item.downloadId) !== Number(record.downloadId)),
  ].slice(0, 2000);
  await chrome.storage.local.set({ [CAPTURE_DOWNLOAD_REGISTRY_KEY]: next });
}

function removeDownloadedFile(downloadId) {
  return new Promise((resolve, reject) => {
    if (!chrome.downloads?.removeFile) {
      reject(new Error("当前插件没有 downloads.removeFile 权限"));
      return;
    }
    chrome.downloads.removeFile(Number(downloadId), () => {
      const lastError = chrome.runtime.lastError;
      if (lastError) {
        reject(new Error(lastError.message));
        return;
      }
      resolve(true);
    });
  });
}

function imageCleanupKey(record = {}) {
  return [record.executorInstanceId, record.profileId, record.roomName, record.accountName]
    .map((value) => String(value || "").trim())
    .join("|") || "unscoped";
}

async function runImageCleanup({ force = false } = {}) {
  const settings = await getImageCleanupSettings();
  if (!force && !settings.enabled) return { skipped: true, settings };
  const now = Date.now();
  const cutoffMs = now - settings.retentionDays * 24 * 60 * 60 * 1000;
  const registry = await getCaptureDownloadRegistry();
  const sorted = [...registry].sort(
    (left, right) =>
      new Date(right.capturedAt || 0).getTime() - new Date(left.capturedAt || 0).getTime()
  );
  const protectedKeys = new Set();
  for (const item of sorted) {
    const key = imageCleanupKey(item);
    if (!protectedKeys.has(key)) protectedKeys.add(key);
  }
  const retainedKeys = new Set();
  const nextRegistry = [];
  let removed = 0;
  let failed = 0;
  let kept = 0;
  for (const item of sorted) {
    const capturedAtMs = new Date(item.capturedAt || 0).getTime();
    const stale = Number.isFinite(capturedAtMs) && capturedAtMs < cutoffMs;
    const key = imageCleanupKey(item);
    const keepLatest = !retainedKeys.has(key);
    if (!stale || keepLatest) {
      nextRegistry.push(item);
      retainedKeys.add(key);
      kept += 1;
      continue;
    }
    try {
      await removeDownloadedFile(item.downloadId);
      removed += 1;
    } catch (error) {
      failed += 1;
      nextRegistry.push({ ...item, cleanupError: error.message || "清理失败" });
    }
  }
  const finishedAt = new Date().toISOString();
  const result = {
    scanned: registry.length,
    removed,
    failed,
    kept,
    cutoffAt: new Date(cutoffMs).toISOString(),
    finishedAt,
  };
  await chrome.storage.local.set({ [CAPTURE_DOWNLOAD_REGISTRY_KEY]: nextRegistry });
  const nextSettings = await saveImageCleanupSettings({
    ...settings,
    lastRunAt: finishedAt,
    lastResult: result,
  });
  return { ...result, settings: nextSettings };
}


function normalizeLiveDashboardSourceTags(value) {
  const seen = new Set();
  return (Array.isArray(value) ? value : [])
    .map((tag) => String(tag || "").trim())
    .filter((tag) => {
      if (!tag || seen.has(tag)) return false;
      seen.add(tag);
      return true;
    });
}

function liveDashboardSourceId(input = {}) {
  return [
    String(input.sourceType || "").trim(),
    String(input.roomName || "").trim(),
    String(input.accountName || "").trim(),
  ]
    .map((part) => encodeURIComponent(part))
    .join(":");
}

function normalizeLiveDashboardDataSource(input = {}) {
  const requestedSourceType = String(input.sourceType || "").trim();
  const sourceType = ["compass", "qianchuan", "shop"].includes(requestedSourceType)
    ? requestedSourceType
    : "compass";
  const roomName = String(input.roomName || "").trim();
  const accountName = String(input.accountName || "").trim();
  const connectionId = BrowserSessionContext.normalizeOptionalConnectionId(input.connectionId);
  const container = input.container && typeof input.container === "object"
    ? input.container
    : {};
  return {
    id: String(input.id || liveDashboardSourceId({ sourceType, roomName, accountName })),
    sourceType,
    ...(connectionId ? { connectionId } : {}),
    tags: normalizeLiveDashboardSourceTags(input.tags),
    bindingStatus: input.bindingStatus === "unbound" || !(input.sessionContainerId || input.containerId || container.id) ? "unbound" : "bound",
    roomName,
    accountName,
    sessionContainerId: String(input.sessionContainerId || input.containerId || "").trim(),
    sessionContainer: {
      id: String(container.id || input.sessionContainerId || input.containerId || "").trim(),
      label: String(container.label || "").trim(),
      mode: String(container.mode || "").trim(),
    },
    pageUrl: String(input.pageUrl || "").trim(),
    pageUpdatedAt: input.pageUpdatedAt || null,
    createdAt: String(input.createdAt || ""),
    updatedAt: String(input.updatedAt || input.pageUpdatedAt || ""),
  };
}

function isLiveDashboardRuntimePage(sourceType, pageUrl) {
  try {
    const url = new URL(String(pageUrl || ""));
    if (sourceType === "compass") {
      return (
        url.protocol === "https:" &&
        url.hostname === "compass.jinritemai.com" &&
        url.pathname.startsWith("/screen/live/talent")
      );
    }
    if (sourceType === "qianchuan") {
      return (
        url.protocol === "https:" &&
        url.hostname === "qianchuan.jinritemai.com" &&
        url.pathname.startsWith("/board-next")
      );
    }
    return sourceType === "shop" && url.protocol === "https:" && url.hostname === "fxg.jinritemai.com";
  } catch (_error) {
    return false;
  }
}

function liveDashboardSourceFromConnection(connection = {}) {
  const sourceType = String(connection.sourceType || "").trim();
  if (!["compass", "qianchuan", "shop"].includes(sourceType)) return null;
  return normalizeLiveDashboardDataSource({
    connectionId: connection.connectionId,
    sourceType,
    roomName: connection.roomName,
    accountName: connection.accountName,
    containerId: connection.containerId,
    bindingStatus: connection.bindingStatus,
    container: connection.container,
    pageUrl: connection.pageUrl,
    pageUpdatedAt: connection.pageUpdatedAt,
    updatedAt: connection.pageUpdatedAt,
  });
}

function browserSessionWorkbenchError(error) {
  if (Number(error?.status) === 404) {
    const next = new Error("工作台尚未部署浏览器会话代理接口，请更新工作台后重试。");
    next.code = "workbench_browser_session_api_unavailable";
    next.status = 404;
    return next;
  }
  return error;
}

function classifyBrowserSessionError(error) {
  const message = String(error?.message || error || "");
  if (/等待运营授权/.test(message)) return "device_pending";
  if (/已被撤销/.test(message)) return "device_revoked";
  if (/没有有效采集租约/.test(message)) return "lease_missing";
  if (/正由另一台已授权设备采集/.test(message)) return "lease_conflict";
  if (/该数据连接已归属另一个浏览器容器|当前浏览器容器不属于此数据连接|当前浏览器容器不属于此连接/.test(message)) {
    return "container_mismatch";
  }
  if (/工作台尚未部署浏览器会话代理接口/.test(message)) return "workbench_api_unavailable";
  return "unknown";
}

function browserSessionErrorMessage(error) {
  const code = classifyBrowserSessionError(error);
  const messages = {
    device_pending: "当前设备等待运营授权，请联系运营在「设备授权」页面授权。",
    device_revoked: "当前设备已被运营撤销，无法继续提交数据。",
    lease_missing: "当前设备没有有效采集租约，请在目标页面点击「连接当前页」后重试。",
    lease_conflict: "该连接正被另一台已授权设备采集，请等待对方租约过期或联系运营迁移连接。",
    container_mismatch: "当前浏览器容器不属于此连接，请打开已分配浏览器。",
    workbench_api_unavailable: "工作台尚未部署浏览器会话代理接口，请更新工作台后重试。",
  };
  return messages[code] || String(error?.message || error || "浏览器会话请求失败");
}

async function requestBrowserSessionJson(path, options) {
  try {
    return await requestJson(path, options);
  } catch (error) {
    throw browserSessionWorkbenchError(error);
  }
}

async function getLiveDashboardConnectionSources() {
  const context = await registerBrowserSessionInstallation();
  const connections = await requestBrowserSessionJson("/api/browser-sessions/connections/owned", {
    method: "POST",
    body: {
      installationId: context.installationId,
      deviceCredential: context.deviceCredential,
    },
  });
  return (Array.isArray(connections) ? connections : [])
    .map(liveDashboardSourceFromConnection)
    .filter(Boolean)
    .sort((left, right) =>
      String(right.pageUpdatedAt || right.updatedAt || "").localeCompare(
        String(left.pageUpdatedAt || left.updatedAt || "")
      )
    );
}

async function getLiveDashboardDataSources() {
  return getLiveDashboardConnectionSources();
}

async function reserveLiveDashboardConnection(input = {}) {
  const source = normalizeLiveDashboardDataSource(input);
  if (!source.roomName || !source.accountName) {
    throw new Error("请选择系统直播间和账号后再创建独立会话");
  }
  const context = await registerBrowserSessionInstallation();
  const connection = await requestBrowserSessionJson("/api/browser-sessions/connections/reserve", {
    method: "POST",
    body: {
      sourceType: source.sourceType,
      roomName: source.roomName,
      accountName: source.accountName,
      installationId: context.installationId,
      deviceCredential: context.deviceCredential,
    },
  });
  return {
    source: {
      ...liveDashboardSourceFromConnection(connection),
      reservationToken: String(connection.reservationToken || "").trim(),
    },
    sources: await getLiveDashboardConnectionSources(),
  };
}

async function cancelLiveDashboardConnectionReservation(input = {}) {
  const source = normalizeLiveDashboardDataSource(input);
  const reservationToken = String(input.reservationToken || "").trim();
  if (!source.roomName || !source.accountName) {
    throw new Error("待取消的数据连接信息不完整");
  }
  const context = await registerBrowserSessionInstallation();
  return requestBrowserSessionJson("/api/browser-sessions/connections/reservations/cancel", {
    method: "POST",
    body: {
      sourceType: source.sourceType,
      roomName: source.roomName,
      accountName: source.accountName,
      installationId: context.installationId,
      deviceCredential: context.deviceCredential,
      ...(reservationToken ? { reservationToken } : {}),
    },
  });
}

async function unbindLiveDashboardConnection(input = {}) {
  const sourceId = String(input.sourceId || "").trim();
  const sources = await getLiveDashboardConnectionSources();
  const source = sources.find((item) => item.id === sourceId) || null;
  if (!source) throw new Error("数据连接不存在或已更新");
  if (source.bindingStatus === "unbound") return { source, sources };
  const context = await registerBrowserSessionInstallation();
  if (source.sessionContainerId !== context.containerId) {
    throw new Error("请先打开该连接所属的浏览器会话，再解除绑定");
  }
  const captureContext = BrowserSessionContext.buildCaptureContext(source, context);
  const connection = await requestBrowserSessionJson("/api/browser-sessions/connections/unbind", {
    method: "POST",
    body: captureContext,
  });
  return {
    source: liveDashboardSourceFromConnection(connection),
    sources: await getLiveDashboardConnectionSources(),
  };
}

async function deleteLiveDashboardConnection(input = {}) {
  const sourceId = String(input.sourceId || "").trim();
  const sources = await getLiveDashboardConnectionSources();
  const source = sources.find((item) => item.id === sourceId) || null;
  if (!source) throw new Error("数据连接不存在或已更新");
  const query = new URLSearchParams({
    sourceType: source.sourceType,
    roomName: source.roomName,
    accountName: source.accountName,
  });
  const connection = await requestBrowserSessionJson(
    "/api/browser-sessions/connections?" + query.toString(),
    { method: "DELETE" }
  );
  return {
    source: liveDashboardSourceFromConnection(connection),
    sources: await getLiveDashboardConnectionSources(),
  };
}

async function syncLiveDashboardConnectionPage(source = {}, pageUrl) {
  const context = await registerBrowserSessionInstallation();
  const boundSource = BrowserSessionContext.attachCurrentContainer(source, context);
  const captureContext = BrowserSessionContext.buildCaptureContext(boundSource, context);
  const connection = await requestBrowserSessionJson("/api/browser-sessions/connections/page", {
    method: "POST",
    body: {
      ...captureContext,
      pageUrl,
    },
  });
  await updateCurrentBrowserSessionBindingIntent({
    status: "ready",
    pageUrl: String(connection.pageUrl || pageUrl || ""),
    errorCode: "",
    errorMessage: "",
  });
  return {
    source: liveDashboardSourceFromConnection(connection),
    captureContext,
    connection,
  };
}

async function saveLiveDashboardDataSource(input = {}) {
  const draftSource = normalizeLiveDashboardDataSource(input);
  if (!draftSource.roomName || !draftSource.accountName) {
    throw new Error("请选择系统直播间和账号后再保存来源。");
  }
  const claimed = await claimLiveDashboardConnection(draftSource);
  let connection = claimed.connection;
  if (isLiveDashboardRuntimePage(draftSource.sourceType, input.pageUrl)) {
    connection = (await syncLiveDashboardConnectionPage(draftSource, input.pageUrl)).connection;
  }
  const source = liveDashboardSourceFromConnection(connection);
  const sources = await getLiveDashboardConnectionSources();
  return { source, sources };
}

async function getLiveDashboardBridgeStates() {
  const result = await chrome.storage.local.get([LIVE_DASHBOARD_BRIDGE_STATE_KEY]);
  return result[LIVE_DASHBOARD_BRIDGE_STATE_KEY] &&
    typeof result[LIVE_DASHBOARD_BRIDGE_STATE_KEY] === "object"
    ? result[LIVE_DASHBOARD_BRIDGE_STATE_KEY]
    : {};
}

function liveDashboardBridgeContextKey(snapshot = {}, sender = {}) {
  const context = snapshot.context || {};
  const session = snapshot.session || {};
  const roomId = String(context.liveRoomId || "").trim();
  const liveStartTime = String(session.liveStartTime || "").trim();
  const pageUrl = String(snapshot.page?.url || sender.tab?.url || "").split("#")[0];
  return [roomId, liveStartTime, pageUrl].filter(Boolean).join("|") || ("tab:" + (sender.tab?.id || "unknown"));
}

async function saveLiveDashboardBridgeState(contextKey, state) {
  const states = await getLiveDashboardBridgeStates();
  const next = {
    ...states,
    [contextKey]: state,
  };
  const entries = Object.entries(next)
    .sort((left, right) => String(right[1]?.lastSeenAt || "").localeCompare(String(left[1]?.lastSeenAt || "")))
    .slice(0, 20);
  const compact = Object.fromEntries(entries);
  await chrome.storage.local.set({ [LIVE_DASHBOARD_BRIDGE_STATE_KEY]: compact });
  return state;
}

function liveDashboardStateForTab(states, input = {}) {
  const pageUrl = String(input.pageUrl || "").split("#")[0];
  let liveRoomId = "";
  try {
    liveRoomId = new URL(input.pageUrl || "").searchParams.get("live_room_id") || "";
  } catch {}
  return Object.values(states)
    .filter((state) => {
      const snapshot = state?.snapshot || {};
      const snapshotUrl = String(snapshot.page?.url || "").split("#")[0];
      const snapshotRoomId = String(snapshot.context?.liveRoomId || "");
      return (pageUrl && snapshotUrl === pageUrl) || (liveRoomId && snapshotRoomId === liveRoomId);
    })
    .sort((left, right) => String(right.lastSeenAt || "").localeCompare(String(left.lastSeenAt || "")))[0] || null;
}

function liveDashboardBridgeUploadPayload(snapshot, contextKey, sender) {
  const completeness = snapshot.completeness || {};
  return {
    pageUrl: snapshot.page?.url || sender.tab?.url || "",
    pageTitle: snapshot.page?.title || sender.tab?.title || "",
    triggerType: "bridge_sync",
    status: "succeeded",
    startedAt: snapshot.capturedAt || new Date().toISOString(),
    finishedAt: new Date().toISOString(),
    durationMs: 0,
    roomName: snapshot.session?.roomName || "",
    accountName: snapshot.accountName || snapshot.session?.accountName || "",
    tabs: [
      {
        tabType: "live_dashboard_structured",
        status: "succeeded",
        recordCount: 1,
        fieldCompleteness:
          completeness.requiredTotal > 0
            ? completeness.requiredPresent / completeness.requiredTotal
            : 0,
        records: [snapshot],
        meta: {
          captureMode: "dom_bridge",
          contextKey,
        },
        errorMessage: "",
      },
    ],
    summary: {
      status: "succeeded",
      tabCount: 1,
      durationMs: 0,
      failedTabs: 0,
      totalRecords: 1,
      succeededTabs: 1,
      averageFieldCompleteness:
        completeness.requiredTotal > 0
          ? completeness.requiredPresent / completeness.requiredTotal
          : 0,
    },
    rawPayload: {
      uploadedBy: "qianchuan-material-capture-extension",
      mode: "live_dashboard_bridge",
      source: "dom",
      contextKey,
      liveRoomId: snapshot.context?.liveRoomId || "",
      liveStartTime: snapshot.session?.liveStartTime || snapshot.contentFingerprint || "",
      snapshot,
    },
  };
}

function liveDashboardProfileIdForSnapshot(snapshot = {}) {
  if (snapshot.source === "qianchuan_dashboard") return "qianchuan_dashboard";
  if (snapshot.source === "compass_live_dashboard") return "compass_live_dashboard";
  return "";
}

function liveDashboardSourceTypeForProfile(profileId) {
  return profileId === "qianchuan_dashboard" ? "qianchuan" : "compass";
}

function liveDashboardExecutorMatchesPage(executor = {}, pageUrl = "") {
  const profile = captureProfile(executor.profileId);
  return profile?.sameTargetUrl?.(
    executor.runtimeTarget?.pageUrl || executor.pageUrl || "",
    pageUrl
  );
}

async function syncLiveDashboardExecutorRuntimeTarget(executor = {}, sender = {}, pageUrl = "") {
  const tabId = Number(sender.tab?.id);
  if (!executor.id || !Number.isInteger(tabId) || !pageUrl) return executor;
  const currentTarget = executor.runtimeTarget || {};
  if (Number(currentTarget.tabId) === tabId && String(currentTarget.pageUrl || "") === pageUrl) {
    return executor;
  }
  const executors = await getCaptureLabExecutors();
  const updated = normalizeCaptureLabExecutor({
    ...executor,
    runtimeTarget: {
      ...currentTarget,
      tabId,
      windowId: Number.isInteger(sender.tab?.windowId) ? sender.tab.windowId : null,
      pageUrl,
      pageTitle: String(sender.tab?.title || executor.pageTitle || ""),
      resolvedAt: new Date().toISOString(),
      matchMode: "bridge_sync",
    },
    updatedAt: new Date().toISOString(),
  });
  await saveCaptureLabExecutors(
    executors.map((item) => (item.id === executor.id ? updated : item))
  );
  return updated;
}

async function syncLiveDashboardBridgeState(input = {}, sender = {}) {
  const profileId = liveDashboardProfileIdForSnapshot(input);
  if (!profileId) throw new Error("直播大屏桥接数据源不正确");
  if (!input.context?.liveRoomId) {
    throw new Error("直播大屏桥接缺少 live_room_id，未保存本次数据");
  }
  const executors = await getCaptureLabExecutors().catch(() => []);
  const tabId = Number(sender.tab?.id);
  const pageUrl = String(input.page?.url || sender.tab?.url || "").split("#")[0];
  const profileExecutors = executors.filter((executor) => executor.profileId === profileId);
  const executorInCurrentTab = profileExecutors.find(
    (executor) => Number(executor.runtimeTarget?.tabId) === tabId
  );
  let boundExecutor =
    (executorInCurrentTab && liveDashboardExecutorMatchesPage(executorInCurrentTab, pageUrl)
      ? executorInCurrentTab
      : null) ||
    profileExecutors.find((executor) => liveDashboardExecutorMatchesPage(executor, pageUrl));
  if (boundExecutor) {
    boundExecutor = await syncLiveDashboardExecutorRuntimeTarget(boundExecutor, sender, pageUrl);
  }
  if (!boundExecutor) {
    return {
      matched: false,
      matchStatus: "page_unmatched",
      tabId: sender.tab?.id || null,
      lastUploadStatus: "not_attempted",
      lastUploadError: "当前页面未匹配任何已连接的数据源，未保存或上传本页字段。",
    };
  }
  const scopedInput = {
    ...input,
    roomName: boundExecutor.roomName,
    accountName: boundExecutor.accountName,
    expectedCaptureIntervalSeconds: Math.round(
      LIVE_DASHBOARD_BRIDGE_UPLOAD_INTERVAL_MS / 1000
    ),
    session: {
      ...(input.session || {}),
      roomName: boundExecutor.roomName,
      accountName: boundExecutor.accountName,
    },
  };
  const contextKey = liveDashboardBridgeContextKey(scopedInput, sender);
  const states = await getLiveDashboardBridgeStates();
  const previous = states[contextKey] || null;
  const now = new Date().toISOString();
  const changed = !previous?.snapshot || scopedInput.changed !== false;
  const next = {
    contextKey,
    snapshot: scopedInput,
    lastSeenAt: now,
    lastChangedAt: changed ? now : previous?.lastChangedAt || now,
    lastUploadedAt: previous?.lastUploadedAt || null,
    pendingUpload: Boolean(previous?.pendingUpload || changed),
    lastUploadStatus: previous?.lastUploadStatus || "not_attempted",
    lastUploadError: previous?.lastUploadError || "",
    tabId: sender.tab?.id || null,
  };
  const shouldUpload =
    next.pendingUpload &&
    (!previous?.lastUploadedAt ||
      Date.now() - Date.parse(previous.lastUploadedAt) >= LIVE_DASHBOARD_BRIDGE_UPLOAD_INTERVAL_MS);
  if (shouldUpload) {
    try {
      await uploadLabRun(liveDashboardBridgeUploadPayload(scopedInput, contextKey, sender));
      next.lastUploadedAt = now;
      next.pendingUpload = false;
      next.lastUploadStatus = "succeeded";
      next.lastUploadError = "";
    } catch (error) {
      next.lastUploadStatus = "failed";
      next.lastUploadError = error.message || "系统采集记录上传失败";
    }
  }
  await saveLiveDashboardBridgeState(contextKey, next);
  return next;
}

async function getLiveDashboardBridgeState(input = {}) {
  const states = await getLiveDashboardBridgeStates();
  return liveDashboardStateForTab(states, input);
}

function autoUploadError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function liveDashboardAutoUploadScope(executor = {}) {
  return LiveDashboardSubmission.autoUploadScope({
    profileId: executor.profileId,
    roomName: executor.roomName,
    accountName: executor.accountName,
  });
}

async function getLiveDashboardAutoUploadPolicy(executor = {}) {
  const scope = liveDashboardAutoUploadScope(executor);
  const scopeKey = LiveDashboardSubmission.autoUploadScopeKey(scope);
  const result = await chrome.storage.local.get([LIVE_DASHBOARD_AUTO_UPLOAD_POLICIES_KEY]);
  const stored = result[LIVE_DASHBOARD_AUTO_UPLOAD_POLICIES_KEY];
  const value = stored?.schemaVersion === LIVE_DASHBOARD_AUTO_UPLOAD_SCHEMA_VERSION
    ? stored?.policies?.[scopeKey]
    : null;
  const isValid = LiveDashboardSubmission.isValidAutoUploadDelayMinutes(value?.delayMinutes);
  return {
    scope,
    scopeKey,
    delayMinutes: LiveDashboardSubmission.normalizeAutoUploadDelayMinutes(value?.delayMinutes),
    source: isValid ? "saved" : "default",
    updatedAt: isValid ? String(value?.updatedAt || "") : "",
  };
}

async function saveLiveDashboardAutoUploadPolicy(input = {}) {
  const executors = await getCaptureLabExecutors();
  const executor = executors.find((item) => item.id === input.executorInstanceId);
  if (!executor || !AUTO_FOLLOW_PROFILE_IDS.has(executor.profileId)) {
    throw autoUploadError("auto_upload_unbound", "当前页面没有已绑定的数据大屏账号");
  }
  if (!LiveDashboardSubmission.isValidAutoUploadDelayMinutes(input.delayMinutes)) {
    throw autoUploadError("auto_upload_invalid_delay", "延迟只能设置为 0 到 15 分钟的整数");
  }
  const currentStatus = await getLiveDashboardAutoUploadStatusForExecutor(executor);
  if (currentStatus.current?.status === "submitting") {
    throw autoUploadError("auto_upload_submitting", "当前实际数据单正在上传，暂不能调整本段延迟");
  }
  const scope = liveDashboardAutoUploadScope(executor);
  const scopeKey = LiveDashboardSubmission.autoUploadScopeKey(scope);
  const existing = await chrome.storage.local.get([LIVE_DASHBOARD_AUTO_UPLOAD_POLICIES_KEY]);
  const stored = existing[LIVE_DASHBOARD_AUTO_UPLOAD_POLICIES_KEY];
  const policies = stored?.schemaVersion === LIVE_DASHBOARD_AUTO_UPLOAD_SCHEMA_VERSION &&
    stored?.policies && typeof stored.policies === "object"
    ? stored.policies
    : {};
  const value = {
    delayMinutes: Number(input.delayMinutes),
    updatedAt: new Date().toISOString(),
  };
  await chrome.storage.local.set({
    [LIVE_DASHBOARD_AUTO_UPLOAD_POLICIES_KEY]: {
      schemaVersion: LIVE_DASHBOARD_AUTO_UPLOAD_SCHEMA_VERSION,
      policies: { ...policies, [scopeKey]: value },
    },
  });
  return { scope, scopeKey, ...value, source: "saved" };
}

async function getLiveDashboardAutoUploadRecords() {
  const result = await chrome.storage.local.get([LIVE_DASHBOARD_AUTO_UPLOAD_RECORDS_V2_KEY]);
  const stored = result[LIVE_DASHBOARD_AUTO_UPLOAD_RECORDS_V2_KEY];
  if (stored?.schemaVersion !== LIVE_DASHBOARD_AUTO_UPLOAD_RECORDS_SCHEMA_VERSION ||
      !stored?.records || typeof stored.records !== "object") {
    return { schemaVersion: LIVE_DASHBOARD_AUTO_UPLOAD_RECORDS_SCHEMA_VERSION, records: {} };
  }
  return stored;
}

async function saveLiveDashboardAutoUploadRecord(key, value = {}) {
  const current = await getLiveDashboardAutoUploadRecords();
  const records = {
    ...current.records,
    [key]: { ...value, autoSubmissionKey: key },
  };
  const compact = Object.fromEntries(
    Object.entries(records)
      .sort((left, right) => String(right[1]?.updatedAt || "").localeCompare(String(left[1]?.updatedAt || "")))
      .slice(0, 240)
  );
  const next = {
    schemaVersion: LIVE_DASHBOARD_AUTO_UPLOAD_RECORDS_SCHEMA_VERSION,
    records: compact,
  };
  await chrome.storage.local.set({ [LIVE_DASHBOARD_AUTO_UPLOAD_RECORDS_V2_KEY]: next });
  return next.records[key] || null;
}

function liveDashboardAutoUploadRecord(executor = {}, targetSheet = {}, patch = {}) {
  const now = new Date().toISOString();
  const scope = liveDashboardAutoUploadScope(executor);
  const targetSheetId = Number(targetSheet.id);
  const autoSubmissionKey = LiveDashboardSubmission.autoSubmissionKey({
    executorInstanceId: executor.id,
    targetSheetId,
  });
  return {
    schemaVersion: LIVE_DASHBOARD_AUTO_UPLOAD_RECORDS_SCHEMA_VERSION,
    executorInstanceId: String(executor.id || ""),
    profileId: scope.profileId,
    roomName: scope.roomName,
    accountName: scope.accountName,
    targetSheetId,
    sheetId: targetSheetId,
    segmentNo: Number(targetSheet.segmentNo ?? targetSheet.segment_no) || 1,
    scheduleEntryId: Number(targetSheet.scheduleEntryId ?? targetSheet.schedule_entry_id) || null,
    autoSubmissionKey,
    phase: "submitting",
    attemptedAt: now,
    updatedAt: now,
    leaseExpiresAt: new Date(Date.now() + LiveDashboardSubmission.AUTO_UPLOAD_SUBMITTING_LEASE_MS).toISOString(),
    ...patch,
  };
}

function decorateAutoUploadRuntime(plan = {}, { state = null, queue = {} } = {}) {
  const current = plan.current ? { ...plan.current } : null;
  if (!current || !["due_now", "retrying"].includes(current.status)) return plan;
  const active = queue.active || null;
  const activeForExecutor = active && active.executorInstanceId === current.record?.executorInstanceId;
  if (activeForExecutor && /finalize|retry/i.test(String(active.label || ""))) {
    return { ...plan, status: "preparing_snapshot", current: { ...current, status: "preparing_snapshot" } };
  }
  if (current.record?.phase === "submitting" || active?.targetSheetId === current.sheetId) {
    return { ...plan, status: "submitting", current: { ...current, status: "submitting" } };
  }
  if (!state) {
    return { ...plan, status: "unready", current: { ...current, status: "unready" } };
  }
  return plan;
}


async function getLiveDashboardSubmissions() {
  const result = await chrome.storage.local.get([LIVE_DASHBOARD_SUBMISSIONS_KEY]);
  return result[LIVE_DASHBOARD_SUBMISSIONS_KEY] &&
    typeof result[LIVE_DASHBOARD_SUBMISSIONS_KEY] === "object"
    ? result[LIVE_DASHBOARD_SUBMISSIONS_KEY]
    : {};
}

async function saveLiveDashboardSubmission(key, value) {
  const current = await getLiveDashboardSubmissions();
  const next = {
    ...current,
    [key]: value,
  };
  const compact = Object.fromEntries(
    Object.entries(next)
      .sort((left, right) => String(right[1]?.updatedAt || "").localeCompare(String(left[1]?.updatedAt || "")))
      .slice(0, 120)
  );
  await chrome.storage.local.set({ [LIVE_DASHBOARD_SUBMISSIONS_KEY]: compact });
  return compact[key];
}


async function getLiveDashboardSubmissionAttempts() {
  const result = await chrome.storage.local.get([LIVE_DASHBOARD_SUBMISSION_ATTEMPTS_KEY]);
  return Array.isArray(result[LIVE_DASHBOARD_SUBMISSION_ATTEMPTS_KEY])
    ? result[LIVE_DASHBOARD_SUBMISSION_ATTEMPTS_KEY]
    : [];
}

async function saveLiveDashboardSubmissionAttempt(attempt = {}) {
  const current = await getLiveDashboardSubmissionAttempts();
  const next = [
    attempt,
    ...current.filter((item) => item.attemptId !== attempt.attemptId),
  ]
    .sort((left, right) =>
      String(right.updatedAt || right.attemptedAt || "").localeCompare(
        String(left.updatedAt || left.attemptedAt || "")
      )
    )
    .slice(0, 240);
  await chrome.storage.local.set({ [LIVE_DASHBOARD_SUBMISSION_ATTEMPTS_KEY]: next });
  return attempt;
}

async function latestLiveDashboardSubmissionAttempt(executor = {}, schedule = null) {
  const attempts = await getLiveDashboardSubmissionAttempts();
  return attempts.find((item) =>
    item.executorInstanceId === executor.id &&
    (!schedule || Number(item.scheduleEntryId) === Number(schedule.id))
  ) || null;
}

async function saveLiveDashboardFinalizeRun(value = {}) {
  await chrome.storage.local.set({ [LIVE_DASHBOARD_FINALIZE_LAST_RUN_KEY]: value });
  return value;
}

async function getLiveDashboardFinalizeRun() {
  const result = await chrome.storage.local.get([LIVE_DASHBOARD_FINALIZE_LAST_RUN_KEY]);
  return result[LIVE_DASHBOARD_FINALIZE_LAST_RUN_KEY] || null;
}

function createLiveDashboardSubmissionAttempt(executor = {}, schedule = {}, now = new Date(), targetSheet = null) {
  const attemptedAt = now.toISOString();
  const scheduledStartAt = LiveDashboardSubmission.scheduleEntryStartAt(schedule)?.toISOString() || "";
  const scheduledEndAt = LiveDashboardSubmission.scheduleEntryEndAt(schedule)?.toISOString() || "";
  return {
    attemptId: [
      "auto",
      executor.id || "executor",
      Number(schedule.id) || "schedule",
      attemptedAt,
    ].join(":"),
    executorInstanceId: String(executor.id || ""),
    profileId: String(executor.profileId || ""),
    roomName: String(executor.roomName || ""),
    accountName: String(executor.accountName || ""),
    scheduleEntryId: Number(schedule.id) || null,
    sheetId: Number(targetSheet?.id) || null,
    targetSheetId: Number(targetSheet?.id) || null,
    segmentNo: Number(targetSheet?.segmentNo ?? targetSheet?.segment_no) || 1,
    autoSubmissionKey: targetSheet
      ? LiveDashboardSubmission.autoSubmissionKey({
        executorInstanceId: executor.id,
        targetSheetId: targetSheet.id,
      })
      : "",
    scheduledStartAt,
    scheduledEndAt,
    triggerType: "schedule_end",
    status: "attempting",
    failureNode: "",
    errorMessage: "",
    extensionVersion: browserExtensionVersion(),
    attemptedAt,
    updatedAt: attemptedAt,
  };
}

async function recordBrowserSessionUploadAttempt(input = {}) {
  const context = await registerBrowserSessionInstallation();
  return requestBrowserSessionJson("/api/browser-sessions/upload-attempts", {
    method: "POST",
    body: {
      installationId: context.installationId,
      deviceCredential: context.deviceCredential,
      executorInstanceId: input.executorInstanceId || "",
      profileId: input.profileId || "",
      roomName: input.roomName || "",
      accountName: input.accountName || "",
      scheduleEntryId: input.scheduleEntryId || null,
      triggerType: input.triggerType || "",
      status: input.status || "failed",
      failureNode: input.failureNode || "",
      errorMessage: input.errorMessage || "",
      extensionVersion: browserExtensionVersion(),
      attemptedAt: input.attemptedAt || new Date().toISOString(),
      details: input.details || {},
    },
  });
}

async function safelyRecordBrowserSessionUploadAttempt(input = {}) {
  try {
    const saved = await recordBrowserSessionUploadAttempt(input);
    return { ok: true, data: saved };
  } catch (error) {
    return { ok: false, errorMessage: error.message || "上传日志写入失败" };
  }
}

async function finalizeLiveDashboardSubmissionAttempt(attempt, patch = {}) {
  const finalized = {
    ...attempt,
    ...patch,
    updatedAt: patch.updatedAt || new Date().toISOString(),
  };
  await saveLiveDashboardSubmissionAttempt(finalized);
  const logResult = await safelyRecordBrowserSessionUploadAttempt({
    ...finalized,
    details: {
      sheetId: finalized.sheetId || null,
      scheduledEndAt: finalized.scheduledEndAt || "",
      snapshotCapturedAt: finalized.snapshotCapturedAt || "",
    },
  });
  if (logResult.ok) {
    return saveLiveDashboardSubmissionAttempt({ ...finalized, logStatus: "saved" });
  }
  return saveLiveDashboardSubmissionAttempt({
    ...finalized,
    logStatus: "failed",
    logError: logResult.errorMessage,
  });
}
function liveDashboardExecutorRoomId(executor = {}) {
  const pageUrl = String(executor.runtimeTarget?.pageUrl || executor.pageUrl || "");
  try {
    return new URL(pageUrl).searchParams.get("live_room_id") || "";
  } catch {
    return "";
  }
}

function liveDashboardStateForExecutor(states = {}, executor = {}) {
  const expectedTabId = Number(executor.runtimeTarget?.tabId || executor.tabId || 0);
  const expectedPageUrl = String(executor.runtimeTarget?.pageUrl || executor.pageUrl || "");
  return Object.values(states)
    .filter((state) => {
      const snapshotPageUrl = String(state?.snapshot?.page?.url || "");
      const tabMatches = expectedTabId > 0 && Number(state.tabId) === expectedTabId;
      const pageMatches = expectedPageUrl && liveDashboardExecutorMatchesPage(executor, snapshotPageUrl);
      // Keep a tab update from reusing a previous account's snapshot after its URL has changed.
      return Boolean((expectedTabId ? tabMatches : true) && (expectedPageUrl ? pageMatches : true));
    })
    .sort((left, right) => String(right.lastSeenAt || "").localeCompare(String(left.lastSeenAt || "")))[0] || null;
}

function liveDashboardSubmissionScope(executor = {}) {
  return {
    roomName: String(executor.roomName || "").trim(),
    accountName: String(executor.accountName || "").trim(),
  };
}

async function liveDashboardSourceForExecutor(executor = {}) {
  const scope = liveDashboardSubmissionScope(executor);
  const sourceType = liveDashboardSourceTypeForProfile(executor.profileId);
  const source = (await getLiveDashboardDataSources()).find(
    (item) =>
      item.sourceType === sourceType &&
      item.roomName === scope.roomName &&
      item.accountName === scope.accountName
  );
  if (!source) {
    throw new Error(
      sourceType === "qianchuan"
        ? "当前巨量千川还没有可提交的数据连接"
        : "当前直播大屏还没有可提交的罗盘连接"
    );
  }
  return source;
}

function liveDashboardSubmissionErrorMessage(error) {
  const code = classifyBrowserSessionError(error);
  if (code !== "unknown") {
    return browserSessionErrorMessage(error);
  }
  return String(error?.message || error || "直播大屏提交失败");
}
function dashboardSubmissionKey(executor = {}, schedule = {}, state = {}, targetSheet = null) {
  const snapshot = state.snapshot || {};
  const isQianchuan = executor.profileId === "qianchuan_dashboard";
  const targetSheetId = Number(targetSheet?.id) || 0;
  return LiveDashboardSubmission.submissionKey({
    scheduleEntryId: schedule.id,
    liveRoomId: snapshot.context?.liveRoomId || "",
    // 没有页面开播时间时，必须按实际数据单去重，不能把续播写回第 1 段。
    liveStartTime: snapshot.session?.liveStartTime || (
      isQianchuan
        ? `schedule:${Number(schedule.id) || ""}:sheet:${targetSheetId || "default"}`
        : `${snapshot.contentFingerprint || "snapshot"}:sheet:${targetSheetId || "default"}`
    ),
  });
}

function dashboardActualEndAt(snapshot = {}, fallback = "") {
  return LiveDashboardSubmission.sessionEndedAt(snapshot.session || {}) || fallback;
}

async function findLiveDataSheetForSchedule(schedule = {}) {
  const businessDate = String(schedule.scheduleDate || schedule.schedule_date || "").slice(0, 10);
  if (!businessDate) throw new Error("排班缺少业务日期，无法定位直播数据单");
  const day = await requestJson("/api/live-data-sheets?date=" + encodeURIComponent(businessDate));
  const sheets = Array.isArray(day?.sheets) ? day.sheets : [];
  const sheet = sheets.find(
    (item) => Number(item.scheduleEntryId || item.schedule_entry_id) === Number(schedule.id)
  );
  if (!sheet?.id) throw new Error("当前排班尚未生成直播数据单");
  return sheet;
}

async function findQianchuanDataSheetForSchedule(schedule = {}) {
  const businessDate = String(schedule.scheduleDate || schedule.schedule_date || "").slice(0, 10);
  if (!businessDate) throw new Error("排班缺少业务日期，无法定位千川数据单");
  const day = await requestJson("/api/qianchuan-data-sheets?date=" + encodeURIComponent(businessDate));
  const sheets = Array.isArray(day?.sheets) ? day.sheets : [];
  const sheet = sheets.find(
    (item) => Number(item.scheduleEntryId || item.schedule_entry_id) === Number(schedule.id)
  );
  if (!sheet?.id) throw new Error("当前排班尚未生成千川数据单");
  return sheet;
}

async function saveLiveDashboardAutoUploadState(executor, targetSheet, patch = {}) {
  const base = liveDashboardAutoUploadRecord(executor, targetSheet, {
    phase: patch.status || patch.phase || "submitting",
    status: patch.status || patch.phase || "submitting",
    ...patch,
  });
  return saveLiveDashboardAutoUploadRecord(base.autoSubmissionKey, base);
}

async function submitLiveDashboardSchedule({ executor, schedule, state, triggerType, targetSheet = null, now = new Date() }) {
  let failureNode = "validate_snapshot";
  if (!LiveDashboardSubmission.isSnapshotFresh(state, now)) {
    throw errorWithFailureNode(
      new Error("直播大屏最近数据已过期，未提交到数据单"),
      failureNode
    );
  }
  const snapshot = state.snapshot || {};
  const profileId = executor.profileId;
  const isQianchuan = profileId === "qianchuan_dashboard";
  const metrics = isQianchuan
    ? snapshot.metrics || {}
    : LiveDashboardSubmission.mapLiveDashboardMetrics(snapshot.metrics || {});
  if (!Object.keys(metrics).length) {
    throw errorWithFailureNode(new Error("当前直播大屏没有可提交的核心指标"), failureNode);
  }
  if (isQianchuan && snapshot.completeness?.readyForStructuredImport !== true) {
    throw errorWithFailureNode(
      new Error("请先在巨量千川点击业务全屏，读取完整 36 个字段后再提交"),
      failureNode
    );
  }
  const isManual = triggerType === "manual";
  if (!isManual && !targetSheet?.id) {
    throw autoUploadError("auto_upload_target_unavailable", "当前没有可自动上传的实际数据单");
  }
  const key = !isManual
    ? LiveDashboardSubmission.autoSubmissionKey({
      executorInstanceId: executor.id,
      targetSheetId: targetSheet.id,
    })
    : dashboardSubmissionKey(executor, schedule, state, targetSheet);
  const submissions = isManual
    ? await getLiveDashboardSubmissions()
    : await getLiveDashboardAutoUploadRecords();
  const existing = isManual ? submissions[key] : submissions.records?.[key];
  if (!isManual && ["submitted", "protected", "submitting"].includes(existing?.phase || existing?.status)) {
    return existing;
  }

  const scheduledEndAt = LiveDashboardSubmission.scheduleEntryEndAt(schedule);
  const submittedAt = now.toISOString();
  const importSubmissionKey = isManual ? `${key}|manual:${submittedAt}` : key;
  const actualEndAt = dashboardActualEndAt(
    snapshot,
    triggerType === "manual" ? submittedAt : scheduledEndAt?.toISOString() || submittedAt
  );
  const saveSubmission = (patch) => isManual
    ? saveLiveDashboardSubmission(key, { key, ...patch })
    : saveLiveDashboardAutoUploadState(executor, targetSheet, patch);
  await saveSubmission({
    status: "submitting",
    scheduleEntryId: Number(schedule.id),
    triggerType,
    scheduledEndAt: scheduledEndAt?.toISOString() || "",
    actualEndAt,
    updatedAt: submittedAt,
  });
  try {
    failureNode = "resolve_connection";
    const source = await liveDashboardSourceForExecutor(executor);
    failureNode = "claim_connection";
    const { captureContext } = await claimLiveDashboardConnection(source);
    let savedSheet;
    let sheetId;
    if (isQianchuan) {
      failureNode = "find_data_sheet";
      const sheet = targetSheet || await findQianchuanDataSheetForSchedule(schedule);
      sheetId = Number(sheet.id);
      failureNode = "upload_data_sheet";
      savedSheet = await requestJson(
        "/api/qianchuan-data-sheets/" + encodeURIComponent(sheet.id) + "/structured-import",
        {
          method: "POST",
          body: {
            fingerprint: snapshot.contentFingerprint || "",
            submissionKey: isManual
              ? `sheet:${sheetId}:manual:${submittedAt}`
              : `sheet:${sheetId}`,
            forceOverwrite: isManual,
            metrics,
            capture: {
              source: "qianchuan_dashboard",
              capturedAt: snapshot.capturedAt || submittedAt,
              page: snapshot.page || {},
              pageUrl: snapshot.page?.url || "",
              context: snapshot.context || {},
              scope: liveDashboardSubmissionScope(executor),
              captureContext,
              trend: snapshot.network?.totalTrend || { availability: "not_captured" },
              actionLog: snapshot.network?.actionLog || { availability: "not_captured" },
              extensionVersion: browserExtensionVersion(),
              triggerType,
              uploadStage: failureNode,
            },
          },
        }
      );
    } else {
      failureNode = "find_data_sheet";
      const sheet = targetSheet || await findLiveDataSheetForSchedule(schedule);
      sheetId = Number(sheet.id);
      failureNode = "upload_data_sheet";
      savedSheet = await requestJson("/api/live-data-sheets/" + encodeURIComponent(sheet.id) + "/import", {
        method: "POST",
        body: LiveDashboardSubmission.buildStructuredImportPayload({
          metrics,
          captureContext,
          source: "compass_dashboard",
          submissionKey: importSubmissionKey,
          forceOverwrite: isManual,
          extensionVersion: browserExtensionVersion(),
          triggerType,
          uploadStage: failureNode,
        }),
      });
    }
    const importResult = savedSheet || {};
    const importedSheet = importResult.sheet || importResult;
    if (importResult.pending) {
      return await saveSubmission({
        status: "pending",
        sheetId,
        scheduleEntryId: Number(schedule.id),
        triggerType,
        scheduledEndAt: scheduledEndAt?.toISOString() || "",
        actualEndAt,
        updatedAt: new Date().toISOString(),
      });
    }
    const savedStatus = String(importedSheet?.status || "needs_review");
    return await saveSubmission({
      status: importResult.protected ? "protected" : "submitted",
      sheetId,
      scheduleEntryId: Number(schedule.id),
      triggerType,
      scheduledEndAt: scheduledEndAt?.toISOString() || "",
      actualEndAt,
      snapshotCapturedAt: String(snapshot.capturedAt || ""),
      submittedAt,
      updatedAt: new Date().toISOString(),
      sheetStatus: savedStatus,
    });
  } catch (error) {
    const errorMessage = liveDashboardSubmissionErrorMessage(error);
    await saveSubmission({
      status: "failed",
      scheduleEntryId: Number(schedule.id),
      triggerType,
      scheduledEndAt: scheduledEndAt?.toISOString() || "",
      actualEndAt,
      errorMessage,
      failureNode: error.failureNode || failureNode,
      updatedAt: new Date().toISOString(),
    });
    const submissionError = new Error(errorMessage);
    submissionError.failureNode = error.failureNode || failureNode;
    throw submissionError;
  }
}

async function currentLiveDashboardSchedule(executor, { now = new Date() } = {}) {
  const schedules = await listTodayScheduleEntries();
  return LiveDashboardSubmission.currentSchedule(
    schedules,
    liveDashboardSubmissionScope(executor),
    now
  );
}

async function closestLiveDashboardSchedule(executor, { now = new Date() } = {}) {
  const schedules = await listTodayScheduleEntries();
  return LiveDashboardSubmission.closestEndSchedule(
    schedules,
    liveDashboardSubmissionScope(executor),
    now
  );
}

async function getLiveDashboardAutoUploadStatusForExecutor(executor, { now = new Date() } = {}) {
  const scope = liveDashboardSubmissionScope(executor);
  const [dataSheetResult, policy, records, attempts, states] = await Promise.all([
    listRecentDataSheetsForScope({ profileId: executor.profileId, ...scope }),
    getLiveDashboardAutoUploadPolicy(executor),
    getLiveDashboardAutoUploadRecords(),
    getLiveDashboardSubmissionAttempts(),
    getLiveDashboardBridgeStates(),
  ]);
  const plan = LiveDashboardSubmission.planAutoUpload({
    executor,
    sheets: dataSheetResult.sheets,
    records,
    attempts,
    delayMinutes: policy.delayMinutes,
    now,
  });
  const state = liveDashboardStateForExecutor(states, executor);
  return decorateAutoUploadRuntime(plan, {
    state,
    queue: captureExecutorQueueState(),
  });
}

async function getLiveDashboardSubmissionStatus(input = {}) {
  const executors = await getCaptureLabExecutors();
  const executor = executors.find((item) => item.id === input.executorInstanceId) || null;
  if (!executor || !AUTO_FOLLOW_PROFILE_IDS.has(executor.profileId)) {
    return {
      schemaVersion: LIVE_DASHBOARD_AUTO_UPLOAD_SCHEMA_VERSION,
      status: "unbound",
      autoUpload: { schemaVersion: LIVE_DASHBOARD_AUTO_UPLOAD_SCHEMA_VERSION, status: "unbound" },
    };
  }
  const autoUpload = await getLiveDashboardAutoUploadStatusForExecutor(executor);
  return {
    schemaVersion: LIVE_DASHBOARD_AUTO_UPLOAD_SCHEMA_VERSION,
    status: autoUpload.status,
    autoUpload,
    sheetId: autoUpload.current?.sheetId || null,
    scheduleEntryId: autoUpload.current?.scheduleEntryId || null,
    segmentNo: autoUpload.current?.segmentNo || null,
    lastAutomaticAttempt: autoUpload.latestResult || null,
  };
}

async function retryLiveDashboardAutoUpload(input = {}) {
  const executors = await getCaptureLabExecutors();
  const executor = executors.find((item) => item.id === input.executorInstanceId) || null;
  if (!executor || !AUTO_FOLLOW_PROFILE_IDS.has(executor.profileId)) {
    throw autoUploadError("auto_upload_unbound", "当前页面没有已绑定的数据大屏账号");
  }
  const autoUpload = await getLiveDashboardAutoUploadStatusForExecutor(executor);
  if (autoUpload.status !== "attention" || !autoUpload.current?.sheetId) {
    throw autoUploadError("auto_upload_target_unavailable", "当前没有需要人工重试的实际数据单");
  }
  const dataSheetResult = await listRecentDataSheetsForScope({
    profileId: executor.profileId,
    ...liveDashboardSubmissionScope(executor),
  });
  const targetSheet = dataSheetResult.sheets.find(
    (sheet) => Number(sheet.id) === Number(autoUpload.current.sheetId)
  );
  if (!targetSheet) {
    throw autoUploadError("auto_upload_target_unavailable", "目标实际数据单已不可用，请刷新后重试");
  }
  const schedule = LiveDashboardSubmission.scheduleFromDataSheet(targetSheet);
  if (!schedule) {
    throw autoUploadError("auto_upload_target_unavailable", "目标实际数据单缺少排班信息");
  }
  let state;
  try {
    state = await prepareScheduledLiveDashboardState(executor);
  } catch (error) {
    await saveLiveDashboardAutoUploadState(executor, targetSheet, {
      status: "failed",
      triggerType: "manual_retry",
      failureNode: error.failureNode || "prepare_snapshot",
      errorMessage: error.message || "未能准备最新快照",
    });
    throw error;
  }
  return submitLiveDashboardSchedule({
    executor,
    schedule,
    state,
    targetSheet,
    triggerType: "manual_retry",
  });
}

async function submitCurrentLiveDashboard(input = {}) {
  const executors = await getCaptureLabExecutors();
  const executor = executors.find((item) => item.id === input.executorInstanceId);
  if (!executor || !AUTO_FOLLOW_PROFILE_IDS.has(executor.profileId)) {
    throw new Error("当前页面没有已绑定的数据大屏账号");
  }
  const dataSheetId = Number(input.dataSheetId);
  if (!Number.isInteger(dataSheetId) || dataSheetId <= 0) {
    throw new Error("请选择当前或上一业务日要写入的数据单");
  }
  const day = await listRecentDataSheetsForScope({
    profileId: executor.profileId,
    ...liveDashboardSubmissionScope(executor),
  });
  const targetSheet = day.sheets.find((sheet) => Number(sheet.id) === dataSheetId) || null;
  if (!targetSheet) {
    throw new Error("所选数据单不属于当前或上一业务日的直播间和账号，请刷新后重选");
  }
  const schedule = LiveDashboardSubmission.scheduleFromDataSheet(targetSheet);
  if (!schedule) throw new Error("所选数据单缺少有效排班标识");
  const states = await getLiveDashboardBridgeStates();
  const state = liveDashboardStateForExecutor(states, executor);
  if (!state) throw new Error("尚未读取到当前直播大屏数据");
  return submitLiveDashboardSchedule({
    executor,
    schedule,
    state,
    targetSheet,
    triggerType: "manual",
  });
}

async function prepareScheduledLiveDashboardState(executor) {
  let failureNode = "find_dashboard_page";
  try {
    const resolution = await resolveCaptureLabTab(executor);
    if (!resolution.tab?.id) {
      throw new Error(captureLabResolutionError(resolution));
    }
    failureNode = "persist_runtime_target";
    await persistCaptureRuntimeTarget(executor, resolution.tab, resolution.matchMode);
    failureNode = "refresh_dashboard_page";
    const refreshedTab = await refreshCaptureTab(resolution.tab, executor);
    failureNode = "inject_content_script";
    await ensureContentScript(refreshedTab, executor);
    failureNode = "read_final_snapshot";
    const response = await sendTabMessage(refreshedTab.id, {
      type: "LIVE_DASHBOARD_PREPARE_FINAL_SNAPSHOT",
    });
    if (!response?.ok) {
      throw new Error(response?.error || "刷新后的大屏数据准备失败");
    }
    failureNode = "sync_final_snapshot";
    const states = await getLiveDashboardBridgeStates();
    const state = liveDashboardStateForExecutor(states, executor);
    if (!state) throw new Error("刷新页面后尚未同步到对应数据连接");
    return state;
  } catch (error) {
    throw errorWithFailureNode(error, failureNode);
  }
}

async function runScheduledLiveDashboardSubmissions() {
  const now = new Date();
  const executors = await getCaptureLabExecutors();
  const results = [];
  for (const executor of executors.filter((item) => AUTO_FOLLOW_PROFILE_IDS.has(item.profileId))) {
    const scope = liveDashboardSubmissionScope(executor);
    const [dataSheetResult, policy, records, attempts] = await Promise.all([
      listRecentDataSheetsForScope({ profileId: executor.profileId, ...scope }),
      getLiveDashboardAutoUploadPolicy(executor),
      getLiveDashboardAutoUploadRecords(),
      getLiveDashboardSubmissionAttempts(),
    ]);
    const autoUpload = LiveDashboardSubmission.planAutoUpload({
      executor,
      sheets: dataSheetResult.sheets,
      records,
      attempts,
      delayMinutes: policy.delayMinutes,
      now,
    });
    if (!autoUpload.current || !["due_now", "retrying"].includes(autoUpload.status)) continue;
    const targetSheet = dataSheetResult.sheets.find(
      (sheet) => Number(sheet.id) === Number(autoUpload.current.sheetId)
    );
    const schedule = LiveDashboardSubmission.scheduleFromDataSheet(targetSheet);
    if (!targetSheet || !schedule) continue;
    let state = null;
    let prepareError = null;
    try {
      state = await prepareScheduledLiveDashboardState(executor);
    } catch (error) {
      prepareError = error;
    }
    const attempt = createLiveDashboardSubmissionAttempt(executor, schedule, now, targetSheet);
    await saveLiveDashboardSubmissionAttempt(attempt);
    if (!state || !LiveDashboardSubmission.isSnapshotFresh(state, now)) {
      await saveLiveDashboardAutoUploadState(executor, targetSheet, {
        status: "waiting_snapshot",
        triggerType: "actual_segment_end",
        failureNode: prepareError?.failureNode || "validate_snapshot",
        errorMessage: prepareError?.message || "刷新后尚未获得新快照",
      });
      const waiting = await finalizeLiveDashboardSubmissionAttempt(attempt, {
        status: "waiting_snapshot",
        failureNode: prepareError?.failureNode || "validate_snapshot",
        errorMessage: prepareError?.message || "刷新后尚未获得新快照",
        scheduledEndAt: LiveDashboardSubmission.scheduleEntryEndAt(schedule)?.toISOString() || "",
      });
      results.push(waiting);
      continue;
    }
    try {
      const result = await submitLiveDashboardSchedule({
        executor,
        schedule,
        state,
        targetSheet,
        triggerType: "actual_segment_end",
        now,
      });
      const finalized = await finalizeLiveDashboardSubmissionAttempt(attempt, {
        status: result.status || result.phase || "submitted",
        sheetId: result.sheetId || targetSheet.id,
        scheduledEndAt: result.scheduledEndAt || "",
        snapshotCapturedAt: result.snapshotCapturedAt || state.snapshot?.capturedAt || "",
        errorMessage: "",
        failureNode: "",
      });
      results.push(finalized);
    } catch (error) {
      const failed = await finalizeLiveDashboardSubmissionAttempt(attempt, {
        status: "failed",
        failureNode: error.failureNode || "upload_data_sheet",
        errorMessage: error.message || "直播大屏定时提交失败",
        scheduledEndAt: LiveDashboardSubmission.scheduleEntryEndAt(schedule)?.toISOString() || "",
      });
      results.push(failed);
    }
  }
  return results;
}


async function executeLiveDashboardFinalizeRun() {
  const startedAt = new Date().toISOString();
  try {
    const results = await runScheduledLiveDashboardSubmissions();
    const hasAttention = results.some((item) =>
      item.status === "failed" || item.status === "waiting_snapshot"
    );
    const finished = await saveLiveDashboardFinalizeRun({
      status: hasAttention ? "attention" : "succeeded",
      startedAt,
      finishedAt: new Date().toISOString(),
      attemptCount: results.length,
      results,
    });
    return finished;
  } catch (error) {
    const failed = {
      status: "failed",
      startedAt,
      finishedAt: new Date().toISOString(),
      attemptCount: 0,
      failureNode: error.failureNode || "load_finalize_context",
      errorMessage: error.message || "自动提交任务启动失败",
      extensionVersion: browserExtensionVersion(),
    };
    await saveLiveDashboardFinalizeRun(failed);
    await safelyRecordBrowserSessionUploadAttempt({
      profileId: "live_dashboard_finalize",
      triggerType: "schedule_end",
      status: "failed",
      failureNode: failed.failureNode,
      errorMessage: failed.errorMessage,
      attemptedAt: startedAt,
    });
    throw errorWithFailureNode(error, failed.failureNode);
  }
}
async function restoreLiveDashboardFinalizeAlarm() {
  const alarms = alarmApi();
  if (!alarms?.create) return null;
  alarms.create(LIVE_DASHBOARD_FINALIZE_ALARM_NAME, {
    periodInMinutes: LIVE_DASHBOARD_FINALIZE_PERIOD_MINUTES,
  });
  return { periodInMinutes: LIVE_DASHBOARD_FINALIZE_PERIOD_MINUTES };
}

async function getImageCleanupStatus() {
  const settings = await getImageCleanupSettings();
  const registry = await getCaptureDownloadRegistry();
  return {
    ...settings,
    registeredCount: registry.length,
  };
}

function nextImageCleanupAt(nowMs = Date.now()) {
  const next = new Date(nowMs);
  next.setHours(3, 30, 0, 0);
  if (next.getTime() <= nowMs) next.setDate(next.getDate() + 1);
  return next.getTime();
}

async function restoreImageCleanupAlarm() {
  const alarms = alarmApi();
  if (!alarms?.create || !alarms?.get) return null;
  const existing = await new Promise((resolve) => {
    alarms.get(IMAGE_CLEANUP_ALARM_NAME, (alarm) => resolve(alarm || null));
  });
  if (!existing) {
    alarms.create(IMAGE_CLEANUP_ALARM_NAME, {
      when: nextImageCleanupAt(),
      periodInMinutes: 24 * 60,
    });
  }
  return getImageCleanupStatus();
}

function downloadDataUrl({ url, filename }) {
  return new Promise((resolve, reject) => {
    if (!chrome.downloads?.download) {
      reject(new Error("当前插件没有 downloads 权限，请重新加载扩展。"));
      return;
    }
    chrome.downloads.download(
      {
        url,
        filename,
        saveAs: false,
        conflictAction: "uniquify",
      },
      (downloadId) => {
        const lastError = chrome.runtime.lastError;
        if (lastError) {
          reject(new Error(lastError.message));
          return;
        }
        resolve(downloadId);
      }
    );
  });
}

async function captureScreenshotToLocal(sender, input = {}) {
  const tab = sender?.tab;
  if (!tab?.id || !tab?.windowId) {
    throw new Error("没有找到当前采集页面，无法截图");
  }
  const profile = captureProfile(input.profileId);
  const scope = assertCaptureScope(captureScreenshotScope(input), "截图采集");
  let windowFullscreen = {
    requested: false,
    applied: false,
    beforeState: "",
    afterState: "",
    errorMessage: "",
  };

  try {
    if (input.fullscreenWindow === true) {
      windowFullscreen = {
        requested: true,
        applied: false,
        beforeState: "",
        afterState: "",
        errorMessage: "CDP 后台截图模式不会切换浏览器窗口全屏",
      };
    }

    await wait(profile.id === "qianchuan_dashboard" ? 1800 : windowFullscreen.requested ? 900 : 800);
    const capturedAt = new Date();
    const dataUrl = await captureTabWithDebugger(tab.id);
    const fileName = structuredCaptureFilename({
      capturedAt,
      roomName: scope.roomName,
      accountName: scope.accountName,
      profileId: profile.id,
      profileLabel: profile.label,
      pageTitle: tab.title || input.pageTitle || "",
    });
    const filename = [
      "qianchuan-captures",
      sanitizeFilenamePart(scope.roomName, "直播间"),
      sanitizeFilenamePart(scope.accountName, "账号"),
      sanitizeFilenamePart(profile.label || profile.id, "采集页面"),
      fileName,
    ].join("/");
    const downloadId = await downloadDataUrl({ url: dataUrl, filename });
    await rememberCaptureDownload({
      downloadId,
      filename,
      capturedAt: capturedAt.toISOString(),
      profileId: profile.id,
      executorInstanceId: input.executorInstanceId || "",
      roomName: scope.roomName,
      accountName: scope.accountName,
    });
    return {
      downloadId,
      filename,
      imageDataUrl: dataUrl,
      profileId: profile.id,
      profileLabel: profile.label,
      pageUrl: tab.url || input.pageUrl || "",
      pageTitle: tab.title || input.pageTitle || "",
      capturedAt: capturedAt.toISOString(),
      captureEngine: "cdp-debugger",
      backgroundCapture: true,
      windowFullscreen,
      restoredActiveTabId: null,
    };
  } finally {
    // CDP 截图不切前台、不改窗口状态，因此不需要恢复用户当前桌面。
  }
}

async function uploadCaptureLabFailure(config, errorCode, errorMessage) {
  const now = new Date().toISOString();
  const tabs =
    Array.isArray(config?.tabs) && config.tabs.length
      ? config.tabs
      : ["live_room", "video", "aigc"];
  await uploadLabRun({
    pageUrl:
      config?.pageUrl || "https://qianchuan.jinritemai.com/uni-prom/detail",
    pageTitle: config?.pageTitle || "",
    triggerType: "scheduled",
    intervalMs: config?.intervalMs || DEFAULT_CAPTURE_LAB_INTERVAL_MS,
    status: "failed",
    startedAt: now,
    finishedAt: now,
    durationMs: 1,
    tabs: tabs.map((tabType) => ({
      tabType,
      status: "failed",
      recordCount: 0,
      fieldCompleteness: 0,
      errorMessage,
    })),
    errorCode,
    errorMessage,
    rawPayload: {
      uploadedBy: "qianchuan-material-capture-extension-background",
      mode: "capture_lab",
      reason: errorCode,
      executorInstanceId: config?.id || "",
      profileId: config?.profileId || DEFAULT_CAPTURE_PROFILE_ID,
      configuredPageUrl: config?.pageUrl || "",
    },
  });
}

function captureLabResponseSucceeded(response) {
  return Boolean(response?.ok && response.data && response.data.status !== "failed");
}

function captureLabResponseError(response, fallback) {
  const payload = response?.data || {};
  if (response?.ok && !response.data) {
    return "页面正在采集中，或采集脚本没有返回结果。";
  }
  return (
    payload.errorMessage ||
    payload.errorCode ||
    response?.error ||
    fallback ||
    "采集失败"
  );
}

async function sendTabMessage(tabId, message) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, message, (response) => {
      const lastError = chrome.runtime.lastError;
      if (lastError) {
        reject(new Error(lastError.message));
        return;
      }
      resolve(response);
    });
  });
}

async function waitForTabComplete(tabId, timeoutMs = 15 * 1000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab?.id) break;
    if (tab.status === "complete") return tab;
    await wait(500);
  }
  return chrome.tabs.get(tabId).catch(() => null);
}

function captureTabSettleMs(profileId) {
  return profileId === "qianchuan_dashboard"
    ? HEAVY_CAPTURE_TAB_SETTLE_MS
    : CAPTURE_TAB_SETTLE_MS;
}

function captureExecutorGapMs(profileId) {
  return profileId === "qianchuan_dashboard"
    ? HEAVY_CAPTURE_EXECUTOR_GAP_MS
    : CAPTURE_EXECUTOR_GAP_MS;
}

function isScreenshotProfile(profileId) {
  return AUTO_FOLLOW_PROFILE_IDS.has(captureProfile(profileId).id);
}

async function activateCaptureTab(tab, config = {}) {
  if (!tab?.id) {
    throw new Error("没有找到可执行采集的页面");
  }
  const profile = captureProfile(config.profileId);
  await chrome.tabs.update(tab.id, { active: true }).catch(() => {});
  if (tab.windowId && chrome.windows?.update) {
    await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
  }
  const current = await waitForTabComplete(tab.id);
  const pageUrl = current?.url || tab.url || "";
  if (!isSupportedCaptureUrl(pageUrl, profile.id)) {
    throw new Error(`当前页面不是${profile.label}，无法执行采集`);
  }
  return current?.id ? current : tab;
}

async function refreshCaptureTab(tab, config = {}) {
  if (!tab?.id) {
    throw new Error("没有找到可刷新的采集页面");
  }
  const profile = captureProfile(config.profileId);
  await chrome.tabs.reload(tab.id, { bypassCache: true });
  const current = await waitForTabComplete(tab.id, 30 * 1000);
  const pageUrl = current?.url || tab.url || "";
  if (!isSupportedCaptureUrl(pageUrl, profile.id)) {
    throw new Error(`刷新后当前页面不是${profile.label}，无法执行采集`);
  }
  // 采集前统一刷新，刷新完成后再按页面类型等待数据区稳定。
  await wait(captureTabSettleMs(profile.id));
  return current?.id ? current : tab;
}

async function injectContentScript(tab, config = {}) {
  if (!tab?.id) {
    throw new Error("没有找到可注入的采集页面");
  }
  const current = await waitForTabComplete(tab.id);
  const pageUrl = current?.url || tab.url || "";
  const profile = captureProfile(config.profileId);
  if (!isSupportedCaptureUrl(pageUrl, profile.id)) {
    throw new Error(`当前页面不是${profile.label}，无法注入采集脚本`);
  }
  if (!chrome.scripting?.executeScript) {
    throw new Error("当前插件没有 scripting 权限，请在 chrome://extensions 重新加载扩展。");
  }
  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    files: [CONTENT_SCRIPT_FILE],
  });
  await wait(500);
}

async function injectBuyinContentScript(tab) {
  if (!tab?.id) {
    throw new Error("没有找到可注入的 buyin 页面");
  }
  const current = await waitForTabComplete(tab.id);
  const pageUrl = current?.url || tab.url || "";
  if (!isBuyinUrl(pageUrl)) {
    throw new Error("当前页面不是 buyin，无法注入同行采集脚本");
  }
  if (!chrome.scripting?.executeScript) {
    throw new Error("当前插件没有 scripting 权限，请在 chrome://extensions 重新加载扩展。");
  }
  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    files: [CONTENT_SCRIPT_FILE],
  });
  await wait(500);
}

async function ensureBuyinContentScript(tab) {
  try {
    const response = await sendTabMessage(tab.id, {
      type: "BUYIN_COMPETITOR_PING",
    });
    if (response?.ok) return response;
  } catch (error) {
    if (!isReceiverMissingError(error)) throw error;
  }
  await injectBuyinContentScript(tab);
  return sendTabMessage(tab.id, {
    type: "BUYIN_COMPETITOR_PING",
  });
}

async function ensureContentScript(tab, config = {}) {
  try {
    const response = await sendTabMessage(tab.id, {
      type: CONTENT_SCRIPT_READY_MESSAGE,
    });
    if (response?.ok) return response;
    // 旧版页面脚本能收到消息但不认识 ping 时，Chrome 会返回 undefined。
    // 这说明接收端存在，不能重复注入同一个 content script，直接继续发送正式采集消息。
    if (response === undefined) {
      return { ok: true, legacy: true };
    }
  } catch (error) {
    if (!isReceiverMissingError(error)) throw error;
  }

  await injectContentScript(tab, config);
  return sendTabMessage(tab.id, {
    type: CONTENT_SCRIPT_READY_MESSAGE,
  });
}

async function sendCaptureLabMessage(tab, message, config = {}) {
  const readyTab = isScreenshotProfile(config.profileId)
    ? tab
    : await activateCaptureTab(tab, config);
  const refreshedTab = await refreshCaptureTab(readyTab, config);
  try {
    await ensureContentScript(refreshedTab, config);
    return await sendTabMessage(refreshedTab.id, message);
  } catch (error) {
    if (!isReceiverMissingError(error)) throw error;
    await injectContentScript(refreshedTab, config);
    return sendTabMessage(refreshedTab.id, message);
  }
}

async function getCaptureLabPageState(config = null) {
  const profile = captureProfile(config?.profileId);
  if (!config?.enabled) {
    return {
      tone: "warn",
      label: "未开启",
      detail: `执行器已注册；开启开关后会按自然刻度抓取该${profile.label}。`,
      profile: captureProfileSummary(profile),
      pageUrl: config?.pageUrl || "",
      pageTitle: config?.pageTitle || "",
    };
  }

  const resolution = await resolveCaptureLabTab(config);
  const tab = resolution.tab;
  if (!tab?.id) {
    return {
      tone: "bad",
      label: "页面未找到",
      detail: isAutoFollowProfile(profile.id)
        ? "没有找到匹配" + (config.roomName || "当前直播间") + " · " + (config.accountName || "账号") + "的" + profile.label + "，请保持新一轮大屏标签页打开。"
        : `没有找到定时采集绑定的${profile.label}，整点会失败。`,
      profile: captureProfileSummary(profile),
      pageUrl: config.pageUrl || "",
      pageTitle: config.pageTitle || "",
    };
  }

  const resolvedConfig = await persistCaptureRuntimeTarget(config, tab, resolution.matchMode);
  try {
    const response = await withTimeout(
      sendTabMessage(tab.id, {
        type: CONTENT_SCRIPT_READY_MESSAGE,
      }),
      PAGE_STATE_TIMEOUT_MS,
      "页面脚本状态检测超时"
    );
    if (response?.ok) {
      return {
        tone: "good",
        label: "脚本在线",
        detail: isAutoFollowProfile(profile.id)
          ? "已自动跟随当前" + profile.label + "（" + resolution.matchMode + "）。"
          : "已找到绑定页，页面脚本可通信。",
        profile: captureProfileSummary(profile),
        followMode: resolvedConfig.followMode,
        matchMode: resolution.matchMode,
        pageUrl: tab.url || config.pageUrl || "",
        pageTitle: tab.title || config.pageTitle || "",
      };
    }
    return {
      tone: "warn",
      label: "旧版脚本",
      detail: "页面能收到插件消息，但建议刷新千川页以使用新版状态检测。",
      profile: captureProfileSummary(profile),
      pageUrl: tab.url || config.pageUrl || "",
      pageTitle: tab.title || config.pageTitle || "",
    };
  } catch (error) {
    if (isReceiverMissingError(error)) {
      try {
        const response = await withTimeout(
          ensureContentScript(tab, config),
          PAGE_INJECT_TIMEOUT_MS,
          "页面脚本自动注入超时"
        );
        if (response?.ok) {
          return {
            tone: "good",
            label: "脚本在线",
            detail: "已找到绑定页，并自动补注入页面脚本。",
            profile: captureProfileSummary(profile),
            pageUrl: tab.url || config.pageUrl || "",
            pageTitle: tab.title || config.pageTitle || "",
          };
        }
        return {
          tone: "warn",
          label: "旧版脚本",
          detail: "页面脚本已存在，但建议刷新页面以使用新版状态检测。",
          profile: captureProfileSummary(profile),
          pageUrl: tab.url || config.pageUrl || "",
          pageTitle: tab.title || config.pageTitle || "",
        };
      } catch (injectError) {
        return {
          tone: "bad",
          label: "注入失败",
          detail: injectError.message || "已找到绑定页，但自动注入页面脚本失败。",
          profile: captureProfileSummary(profile),
          pageUrl: tab.url || config.pageUrl || "",
          pageTitle: tab.title || config.pageTitle || "",
        };
      }
    }
    return {
      tone: "bad",
      label: "检测异常",
      detail: error.message || "页面状态检测失败。",
      profile: captureProfileSummary(profile),
      pageUrl: tab.url || config.pageUrl || "",
      pageTitle: tab.title || config.pageTitle || "",
    };
  }
}

async function runScheduledCaptureLabExecutor(config) {
  if (!config?.enabled) {
    return { ok: true, skipped: true, reason: "disabled" };
  }
  const profile = captureProfile(config.profileId);
  const resolution = await resolveCaptureLabTab(config);
  const tab = resolution.tab;
  if (!tab?.id) {
    await uploadCaptureLabFailure(
      config,
      "capture_lab_no_tab",
      `没有找到已打开的${profile.label}`
    );
    return { ok: false, error: `没有找到已打开的${profile.label}` };
  }

  try {
    await persistCaptureRuntimeTarget(config, tab, resolution.matchMode);
    const response = await sendCaptureLabMessage(tab, {
      type: "CAPTURE_LAB_RUN_SCHEDULED",
      payload: {
        executorInstanceId: config.id,
        profileId: config.profileId || DEFAULT_CAPTURE_PROFILE_ID,
        roomName: config.roomName || "",
        accountName: config.accountName || "",
        intervalMs: config.intervalMs,
        scheduleMode: config.scheduleMode,
        scheduleMinute: config.scheduleMinute,
        tabs: config.tabs || ["live_room", "video", "aigc"],
      },
    }, config);
    if (!response?.ok) {
      const errorMessage = captureLabResponseError(
        response,
        `${profile.label}采集脚本执行失败`
      );
      await uploadCaptureLabFailure(
        {
          ...config,
          pageUrl: tab.url || config.pageUrl,
          pageTitle: tab.title || config.pageTitle,
        },
        "capture_lab_tab_failed",
        errorMessage
      );
      return { ok: false, error: errorMessage };
    }
    if (!captureLabResponseSucceeded(response)) {
      return {
        ok: false,
        error: captureLabResponseError(response, `${profile.label}采集结果为空`),
      };
    }
    return { ok: true, response };
  } catch (error) {
    await uploadCaptureLabFailure(
      {
        ...config,
        pageUrl: tab.url || config.pageUrl,
        pageTitle: tab.title || config.pageTitle,
      },
      "capture_lab_tab_unreachable",
      error.message || `${profile.label}采集脚本未响应`
    );
    return { ok: false, error: error.message || `${profile.label}采集脚本未响应` };
  }
}

async function runCaptureLabExecutorOnce(input = {}) {
  if (!input.instanceId) {
    throw new Error("缺少执行器实例 ID，无法执行采集。");
  }
  const executors = await getCaptureLabExecutors();
  const config = executors.find((executor) => executor.id === input.instanceId);
  if (!config) {
    throw new Error("没有找到这个执行器实例。");
  }
  if (AUTO_FOLLOW_PROFILE_IDS.has(config.profileId)) {
    return { ok: false, error: "数据大屏不再走截图采集，请在页面抽屉提交本场结构化数据。" };
  }
  setActiveCaptureExecutorStep(config, 0, 1, "manual");
  const profile = captureProfile(config.profileId);
  const resolution = await resolveCaptureLabTab(config);
  const tab = resolution.tab;
  if (!tab?.id) {
    return { ok: false, error: `没有找到已打开的${profile.label}` };
  }

  try {
    await persistCaptureRuntimeTarget(config, tab, resolution.matchMode);
    const response = await sendCaptureLabMessage(tab, {
      type: "CAPTURE_LAB_RUN_ONCE",
      payload: {
        executorInstanceId: config.id,
        profileId: config.profileId || DEFAULT_CAPTURE_PROFILE_ID,
        roomName: config.roomName || "",
        accountName: config.accountName || "",
        intervalMs: config.intervalMs,
        scheduleMode: config.scheduleMode,
        scheduleMinute: config.scheduleMinute,
        tabs: config.tabs || ["live_room", "video", "aigc"],
      },
    }, config);
    const ok = captureLabResponseSucceeded(response);
    const errorMessage = captureLabResponseError(
      response,
      `${profile.label}采集脚本执行失败`
    );
    const finishedAt = new Date().toISOString();
    const latestExecutors = await getCaptureLabExecutors();
    await saveCaptureLabExecutors(
      latestExecutors.map((executor) =>
        executor.id === config.id
          ? normalizeCaptureLabExecutor({
              ...executor,
              lastRunAt: finishedAt,
              lastStatus: ok ? "succeeded" : "failed",
              lastError: ok ? "" : errorMessage,
              updatedAt: finishedAt,
            })
          : executor
      )
    );
    if (!ok) {
      return { ok: false, error: errorMessage };
    }
    return { ok: true, response };
  } catch (error) {
    const finishedAt = new Date().toISOString();
    const latestExecutors = await getCaptureLabExecutors();
    await saveCaptureLabExecutors(
      latestExecutors.map((executor) =>
        executor.id === config.id
          ? normalizeCaptureLabExecutor({
              ...executor,
              lastRunAt: finishedAt,
              lastStatus: "failed",
              lastError: error.message || `${profile.label}采集脚本未响应`,
              updatedAt: finishedAt,
            })
          : executor
      )
    );
    return { ok: false, error: error.message || `${profile.label}采集脚本未响应` };
  }
}

async function runScheduledCaptureLab() {
  const nowMs = Date.now();
  const executors = await getCaptureLabExecutors();
  const dueExecutors = executors.filter((executor) => {
    if (AUTO_FOLLOW_PROFILE_IDS.has(executor.profileId)) return false;
    if (!executor.enabled) return false;
    const nextRunMs = new Date(executor.nextRunAt).getTime();
    return !Number.isFinite(nextRunMs) || nextRunMs <= nowMs + 5000;
  });

  if (!dueExecutors.length) {
    await createCaptureLabAlarm(executors, { clearExisting: true });
    return [];
  }

  const results = [];
  for (const [index, executor] of dueExecutors.entries()) {
    setActiveCaptureExecutorStep(executor, index, dueExecutors.length, "scheduled");
    const result = await runScheduledCaptureLabExecutor(executor);
    results.push({ executorId: executor.id, ...result });
    await wait(captureExecutorGapMs(executor.profileId));
  }

  const finishedAt = new Date().toISOString();
  const resultById = new Map(results.map((result) => [result.executorId, result]));
  const currentExecutors = await getCaptureLabExecutors();
  const updatedExecutors = currentExecutors.map((executor) => {
    const result = resultById.get(executor.id);
    if (!result) return executor;
    return normalizeCaptureLabExecutor({
      ...executor,
      nextRunAt: new Date(
        nextScheduledCaptureTime(executor.scheduleMode, Date.now())
      ).toISOString(),
      lastRunAt: finishedAt,
      lastStatus: result.ok ? "succeeded" : "failed",
      lastError: result.ok ? "" : result.error || "定时采集失败",
      updatedAt: finishedAt,
    });
  });
  await createCaptureLabAlarm(updatedExecutors, { clearExisting: true });
  return results;
}

function captureLabExecutorMatchesPage(executor, profile, pageUrl) {
  return (
    executor.profileId === profile.id &&
    (profile.sameTargetUrl(executor.pageUrl, pageUrl) ||
      executor.pageUrl === pageUrl)
  );
}

function nextCaptureLabRunAt(enabled, scheduleMode, existing = null) {
  if (!enabled) return null;
  const currentNextRun = new Date(existing?.nextRunAt).getTime();
  if (
    existing?.enabled &&
    existing.scheduleMode === scheduleMode &&
    Number.isFinite(currentNextRun) &&
    currentNextRun >= Date.now() - 5000
  ) {
    return existing.nextRunAt;
  }
  return new Date(
    nextScheduledCaptureTime(scheduleMode, Date.now(), { allowNow: true })
  ).toISOString();
}

async function upsertCaptureLabExecutor(
  input = {},
  { defaultEnabled = false, forceEnabled = null } = {}
) {
  requireAlarmApi();
  const tab = await activeTab();
  const profileId = input.profileId || DEFAULT_CAPTURE_PROFILE_ID;
  const profile = captureProfile(profileId);
  const pageUrl = input.pageUrl || tab?.url || "";
  if (!isSupportedCaptureUrl(pageUrl, profile.id)) {
    throw new Error(`请先打开${profile.label}，再注册执行器。`);
  }
  const tabMatchesPage =
    tab?.url &&
    (profile.sameTargetUrl(tab.url, pageUrl) || tab.url === pageUrl);
  const intervalMs = DEFAULT_CAPTURE_LAB_INTERVAL_MS;
  const scheduleMode = normalizeCaptureScheduleMode(
    input.scheduleMode,
    normalizeCaptureScheduleMinute(input.scheduleMinute) === 30
      ? "half_hourly"
      : "hourly"
  );
  const scheduleMinute = scheduleMode === "half_hourly" ? 30 : 0;
  const executors = await getCaptureLabExecutors();
  const now = new Date().toISOString();
  const existingById = input.instanceId
    ? executors.find((executor) => executor.id === input.instanceId)
    : null;
  const roomName = String(input.roomName || existingById?.roomName || "").trim();
  const accountName = String(input.accountName || existingById?.accountName || "").trim();
  const matchesCurrentTarget = (executor) =>
    captureLabExecutorMatchesPage(executor, profile, pageUrl) ||
    (isAutoFollowProfile(profile.id) &&
      executor.profileId === profile.id &&
      executor.roomName === roomName &&
      executor.accountName === accountName);
  const existingIndex = input.instanceId
    ? executors.findIndex((executor) => executor.id === input.instanceId)
    : executors.findIndex(matchesCurrentTarget);
  const existing = existingIndex >= 0 ? executors[existingIndex] : null;
  if (!roomName) {
    throw new Error("请选择系统直播间后再注册执行器。");
  }
  if (!accountName) {
    throw new Error("请选择账号后再注册执行器。");
  }
  const enabled =
    forceEnabled === null ? (existing ? existing.enabled : defaultEnabled) : forceEnabled;
  const config = normalizeCaptureLabExecutor({
    ...existing,
    id: existing?.id || input.instanceId || createCaptureLabExecutorId(),
    name: captureLabExecutorAutoName({ roomName, accountName }, profile),
    enabled,
    profileId: profile.id,
    profileLabel: profile.label,
    intervalMs,
    scheduleMode,
    scheduleMinute,
    tabs: input.tabs || profile.defaultTabs,
    pageUrl,
    pageTitle: input.pageTitle || (tabMatchesPage ? tab?.title : existing?.pageTitle) || "",
    tabId: tabMatchesPage ? tab?.id || null : existing?.tabId || null,
    windowId: tabMatchesPage ? tab?.windowId || null : existing?.windowId || null,
    followMode: normalizeFollowMode(input.followMode || existing?.followMode, profile.id),
    runtimeTarget: normalizeRuntimeTarget({
      runtimeTarget: {
        ...(existing?.runtimeTarget || {}),
        tabId: tabMatchesPage ? tab?.id || null : existing?.tabId || null,
        windowId: tabMatchesPage ? tab?.windowId || null : existing?.windowId || null,
        pageUrl,
        pageTitle: input.pageTitle || (tabMatchesPage ? tab?.title : existing?.pageTitle) || "",
        resolvedAt: tabMatchesPage ? now : existing?.runtimeTarget?.resolvedAt || "",
        matchMode: tabMatchesPage ? "manual_connection" : existing?.runtimeTarget?.matchMode || "strict",
      },
    }),
    roomName,
    accountName,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    nextRunAt: nextCaptureLabRunAt(enabled, scheduleMode, existing),
    lastError: enabled ? "" : existing?.lastError || "",
  });
  const nextExecutors = [
    ...executors.filter(
      (executor, index) =>
        index !== existingIndex &&
        executor.id !== input.instanceId &&
        !matchesCurrentTarget(executor)
    ),
    config,
  ];
  await createCaptureLabAlarm(nextExecutors, { clearExisting: true });
  return {
    active: config,
    executors: await getCaptureLabExecutors(),
  };
}

async function registerCaptureLabExecutor(input = {}) {
  return upsertCaptureLabExecutor(input, { defaultEnabled: false });
}

async function startCaptureLabSchedule(input = {}) {
  return upsertCaptureLabExecutor(input, { forceEnabled: true });
}

async function toggleCaptureLabSchedule(input = {}) {
  requireAlarmApi();
  if (!input.instanceId) {
    throw new Error("缺少执行器实例 ID，无法切换定时状态。");
  }
  const executors = await getCaptureLabExecutors();
  const enabled = input.enabled !== false;
  let active = null;
  const nextExecutors = executors.map((executor) => {
    if (executor.id !== input.instanceId) return executor;
    const scheduleMode = normalizeCaptureScheduleMode(
      input.scheduleMode || executor.scheduleMode,
      normalizeCaptureScheduleMinute(input.scheduleMinute, executor.scheduleMinute) === 30
        ? "half_hourly"
        : executor.scheduleMode
    );
    active = normalizeCaptureLabExecutor({
      ...executor,
      enabled,
      scheduleMode,
      scheduleMinute: scheduleMode === "half_hourly" ? 30 : 0,
      tabs: input.tabs || executor.tabs,
      updatedAt: new Date().toISOString(),
      nextRunAt: nextCaptureLabRunAt(enabled, scheduleMode),
      lastError: enabled ? "" : executor.lastError || "",
    });
    return active;
  });
  if (!active) {
    throw new Error("没有找到当前页已注册的执行器。");
  }
  await createCaptureLabAlarm(nextExecutors, { clearExisting: true });
  return {
    active,
    executors: await getCaptureLabExecutors(),
  };
}

async function stopCaptureLabSchedule(input = {}) {
  const executors = await getCaptureLabExecutors();
  const nextExecutors = input.instanceId
    ? executors.filter((executor) => executor.id !== input.instanceId)
    : [];
  const savedExecutors = await createCaptureLabAlarm(nextExecutors, { clearExisting: true });
  return {
    enabled: savedExecutors.some((executor) => executor.enabled),
    executors: savedExecutors,
  };
}

async function reidentifyCaptureLabExecutor(input = {}) {
  if (!input.instanceId) throw new Error("缺少执行器实例 ID，无法重新识别页面。");
  const executors = await getCaptureLabExecutors();
  const config = executors.find((executor) => executor.id === input.instanceId);
  if (!config) throw new Error("没有找到这个执行器实例。");
  const resolution = await resolveCaptureLabTab(config);
  if (!resolution.tab?.id) {
    throw new Error(
      resolution.matchMode === "ambiguous"
        ? "找到多个可能的大屏页面，请暂时只保留一个对应直播间的大屏标签页。"
        : "没有找到匹配的大屏页面，请打开新一轮直播的大屏后重试。"
    );
  }
  const active = await persistCaptureRuntimeTarget(config, resolution.tab, resolution.matchMode);
  return {
    active,
    pageState: await getCaptureLabPageState(active),
  };
}

async function restoreCaptureLabAlarm() {
  return ensureCaptureLabAlarm();
}

function normalizeCompetitorTimeOfDay(value) {
  const text = String(value || "").trim();
  const match = text.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return DEFAULT_COMPETITOR_SCHEDULE_TIME;
  const hour = Math.max(0, Math.min(23, Number(match[1]) || 0));
  const minute = Math.max(0, Math.min(59, Number(match[2]) || 0));
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function nextCompetitorRunAt(enabled, timeOfDay) {
  if (!enabled) return "";
  const [hour, minute] = normalizeCompetitorTimeOfDay(timeOfDay)
    .split(":")
    .map((value) => Number(value));
  const nextRun = new Date();
  nextRun.setHours(hour, minute, 0, 0);
  if (nextRun.getTime() <= Date.now() + 1000) {
    nextRun.setDate(nextRun.getDate() + 1);
  }
  return nextRun.toISOString();
}

function normalizeCompetitorSchedule(input = {}) {
  const enabled = input.enabled === true;
  const timeOfDay = normalizeCompetitorTimeOfDay(input.timeOfDay);
  return {
    enabled,
    timeOfDay,
    nextRunAt: input.nextRunAt || nextCompetitorRunAt(enabled, timeOfDay),
    lastRunAt: input.lastRunAt || "",
    lastResult: input.lastResult || null,
    lastError: input.lastError || "",
  };
}

async function getCompetitorSchedule() {
  const result = await chrome.storage.local.get([COMPETITOR_SCHEDULE_KEY]);
  return normalizeCompetitorSchedule(result[COMPETITOR_SCHEDULE_KEY] || {});
}

async function saveCompetitorSchedule(schedule) {
  const normalized = normalizeCompetitorSchedule(schedule);
  await chrome.storage.local.set({ [COMPETITOR_SCHEDULE_KEY]: normalized });
  return normalized;
}

async function createCompetitorAlarm(schedule, { clearExisting = false } = {}) {
  const alarms = requireAlarmApi();
  const normalized = normalizeCompetitorSchedule(schedule);
  if (clearExisting) {
    await alarms.clear(COMPETITOR_ALARM_NAME);
  }
  if (!normalized.enabled) {
    await alarms.clear(COMPETITOR_ALARM_NAME);
    return saveCompetitorSchedule({
      ...normalized,
      nextRunAt: "",
    });
  }
  const nextRunAt = nextCompetitorRunAt(true, normalized.timeOfDay);
  alarms.create(COMPETITOR_ALARM_NAME, {
    when: Date.parse(nextRunAt),
    periodInMinutes: 24 * 60,
  });
  return saveCompetitorSchedule({
    ...normalized,
    nextRunAt,
    lastError: "",
  });
}

async function ensureCompetitorAlarm() {
  const schedule = await getCompetitorSchedule();
  if (!schedule.enabled) {
    await alarmApi()?.clear?.(COMPETITOR_ALARM_NAME);
    return schedule;
  }
  const existing = await alarmApi()?.get?.(COMPETITOR_ALARM_NAME);
  if (!existing || Math.round(Number(existing.periodInMinutes) || 0) !== 24 * 60) {
    return createCompetitorAlarm(schedule, { clearExisting: true });
  }
  return schedule;
}

async function restoreCompetitorAlarm() {
  return ensureCompetitorAlarm();
}

async function captureLabExecutorsWithPageState(executors = []) {
  const states = [];
  for (const executor of executors) {
    const pageState = await getCaptureLabPageState(executor);
    states.push({
      ...executor,
      pageUrl: pageState?.pageUrl || executor.pageUrl,
      pageTitle: pageState?.pageTitle || executor.pageTitle,
      pageState,
    });
  }
  return states;
}

async function competitorStatus() {
  const tab = await findBuyinTab();
  if (!tab?.id) {
    return {
      connected: false,
      pageUrl: "",
      pageTitle: "",
      label: "未打开 buyin",
      tone: "warn",
    };
  }
  const current = await waitForTabComplete(tab.id, 3000);
  try {
    const page = await ensureBuyinContentScript(current || tab);
    return {
      connected: true,
      pageUrl: page?.pageUrl || current?.url || tab.url || "",
      pageTitle: page?.pageTitle || current?.title || tab.title || "",
      isLoginPage: Boolean(page?.isLoginPage),
      isBuyinDarenSquarePage: Boolean(page?.isBuyinDarenSquarePage),
      isBuyinDarenProfilePage: Boolean(page?.isBuyinDarenProfilePage),
      label: page?.isLoginPage
        ? "buyin 需要登录"
        : page?.isBuyinDarenSquarePage
          ? "达人广场"
          : page?.isBuyinDarenProfilePage
            ? "达人详情"
            : "buyin 页面",
      tone: page?.isLoginPage ? "warn" : "good",
    };
  } catch (error) {
    return {
      connected: false,
      pageUrl: current?.url || tab.url || "",
      pageTitle: current?.title || tab.title || "",
      label: "脚本未就绪",
      tone: "bad",
      error: error.message || "无法检测 buyin 页面",
    };
  }
}

async function importCompetitorCapture(capture) {
  if (!capture?.payload) {
    return {
      imported: false,
      message: capture?.message || "当前页面没有可导入的同行数据。",
      capture,
    };
  }
  const imported = await requestJson("/api/competitors/import", {
    method: "POST",
    body: capture.payload,
  });
  return {
    imported: true,
    kind: capture.kind,
    capture,
    imported,
    summary: imported?.summary || {},
  };
}

function competitorSummaryCount(summary = {}, key) {
  return Number(summary?.[key]) || 0;
}

function competitorSearchItems(capture = {}) {
  return Array.isArray(capture?.payload?.items) ? capture.payload.items : [];
}

async function captureBuyinTab(tab, input = {}) {
  const current = await waitForTabComplete(tab.id, 20 * 1000);
  await ensureBuyinContentScript(current || tab);
  const response = await sendTabMessage((current || tab).id, {
    type: "BUYIN_COMPETITOR_CAPTURE",
    payload: input,
  });
  if (!response?.ok) {
    throw new Error(response?.error || "同行采集失败");
  }
  return response.data || {};
}

async function createCompetitorCdpTab(url = BUYIN_COMPETITOR_DEFAULT_PAGE) {
  const tab = await chrome.tabs.create({
    url: "about:blank",
    active: false,
  });
  try {
    return await navigateBuyinTabWithCdp(tab, url);
  } catch (error) {
    await closeCompetitorCdpTab(tab);
    throw error;
  }
}

async function closeCompetitorCdpTab(tab) {
  if (!tab?.id) return;
  await chrome.tabs.remove(tab.id).catch(() => {});
}

async function navigateBuyinTabWithCdp(tab, url) {
  if (!tab?.id) throw new Error("没有找到可后台采集的 buyin 标签页");
  let attached = false;
  try {
    await attachDebugger(tab.id);
    attached = true;
    await sendDebuggerCommand(tab.id, "Page.enable").catch(() => {});
    await sendDebuggerCommand(tab.id, "Page.navigate", { url });
    const current = await waitForTabComplete(tab.id, 30 * 1000);
    await wait(COMPETITOR_CDP_SETTLE_MS);
    return current?.id ? current : await chrome.tabs.get(tab.id).catch(() => tab);
  } catch (error) {
    throw new Error(
      `CDP 后台导航失败：${debuggerCaptureErrorMessage(error)}`
    );
  } finally {
    if (attached) {
      await detachDebugger(tab.id);
    }
  }
}

async function captureCompetitorSearchAndDetails(tab, input = {}, searchCapture) {
  const keyword = String(input.keyword || "").trim();
  const captureLimit = Math.max(1, Math.min(Number(input.limit) || 1, 1));
  const listItems = competitorSearchItems(searchCapture).slice(0, captureLimit);
  if (!listItems.length) {
    return {
      imported: false,
      kind: "search_and_detail",
      message: "已搜索抖音号，但没有抓到同行达人列表。",
      capture: searchCapture,
      summary: {
        profileCount: 0,
        sessionCount: 0,
        detailProfileCount: 0,
        failedDetailCount: 0,
      },
      captureEngine: "cdp-debugger",
      backgroundCapture: true,
    };
  }

  const listImport = await importCompetitorCapture(searchCapture);
  const details = [];
  const failures = [];
  let sessionCount = 0;
  let detailProfileCount = 0;
  let currentTab = tab;

  for (const item of listItems) {
    const profileUrl = item.profileUrl || item.profile_url || "";
    if (!profileUrl) {
      failures.push({
        uid: item.uid || "",
        name: item.name || "",
        error: "缺少达人详情页 URL",
      });
      continue;
    }
    try {
      currentTab = await navigateBuyinTabWithCdp(currentTab, profileUrl);
      const detailCapture = await captureBuyinTab(currentTab, {
        keyword,
        profile: item,
        limit: 1,
      });
      if (detailCapture.loginRequired) {
        return {
          imported: Boolean(listImport.imported),
          loginRequired: true,
          kind: "search_and_detail",
          message: "buyin 需要登录，请在打开的页面完成登录后再采集。",
          capture: searchCapture,
          details,
          failures,
          summary: {
            profileCount: listItems.length,
            sessionCount,
            detailProfileCount,
            failedDetailCount: failures.length,
          },
          captureEngine: "cdp-debugger",
          backgroundCapture: true,
        };
      }
      if (detailCapture.kind !== "profile_detail") {
        throw new Error(
          detailCapture.message ||
            `达人详情页未返回场景分析数据：kind=${detailCapture.kind || "unknown"} page=${
              detailCapture.pageUrl || ""
            }`
        );
      }
      const detailImport = await importCompetitorCapture(detailCapture);
      const detailSessionCount = competitorSummaryCount(
        detailImport.summary,
        "sessionCount"
      );
      sessionCount += detailSessionCount;
      detailProfileCount += detailImport.imported ? 1 : 0;
      details.push({
        uid: item.uid || detailCapture.payload?.opened?.uid || "",
        name: item.name || detailCapture.payload?.opened?.name || "",
        profileUrl,
        imported: detailImport.imported,
        sessionCount: detailSessionCount,
      });
    } catch (error) {
      failures.push({
        uid: item.uid || "",
        name: item.name || "",
        profileUrl,
        error: error.message || "达人详情采集失败",
      });
    }
  }

  return {
    imported: Boolean(listImport.imported || detailProfileCount),
    kind: "search_and_detail",
    capture: searchCapture,
    details,
    failures,
    summary: {
      profileCount: listItems.length,
      sessionCount,
      detailProfileCount,
      failedDetailCount: failures.length,
    },
    captureEngine: "cdp-debugger",
    backgroundCapture: true,
  };
}

async function captureCompetitorProfileDetail(input = {}) {
  const profile = input.profile || {};
  const profileUrl = input.profileUrl || profile.profileUrl || profile.profile_url || "";
  const keyword = String(input.keyword || profile.sourceKeyword || "").trim();
  const baseFailure = {
    uid: profile.uid || "",
    name: profile.name || "",
    profileUrl,
  };
  if (!profileUrl) {
    return {
      imported: false,
      kind: "profile_detail",
      details: [],
      failures: [
        {
          ...baseFailure,
          error: "缺少达人详情页 URL",
        },
      ],
      summary: {
        profileCount: 1,
        sessionCount: 0,
        detailProfileCount: 0,
        failedDetailCount: 1,
      },
      captureEngine: "cdp-debugger",
      backgroundCapture: true,
    };
  }

  let captureTab = null;
  try {
    captureTab = await createCompetitorCdpTab(profileUrl);
    const detailCapture = await captureBuyinTab(captureTab, {
      keyword,
      profile,
      limit: 1,
      backgroundCapture: true,
      captureEngine: "cdp-debugger",
    });
    if (detailCapture.loginRequired) {
      return {
        imported: false,
        loginRequired: true,
        kind: "profile_detail",
        message: "buyin 需要登录，请在打开的页面完成登录后再采集。",
        details: [],
        failures: [],
        summary: {
          profileCount: 1,
          sessionCount: 0,
          detailProfileCount: 0,
          failedDetailCount: 0,
        },
        captureEngine: "cdp-debugger",
        backgroundCapture: true,
      };
    }
    if (detailCapture.kind !== "profile_detail") {
      throw new Error(
        detailCapture.message ||
          `达人详情页未返回场景分析数据：kind=${detailCapture.kind || "unknown"} page=${
            detailCapture.pageUrl || ""
          }`
      );
    }

    const detailImport = await importCompetitorCapture(detailCapture);
    const sessionCount = competitorSummaryCount(detailImport.summary, "sessionCount");
    return {
      imported: Boolean(detailImport.imported),
      kind: "profile_detail",
      capture: detailCapture,
      details: [
        {
          uid: profile.uid || detailCapture.payload?.opened?.uid || "",
          name: profile.name || detailCapture.payload?.opened?.name || "",
          profileUrl,
          imported: detailImport.imported,
          sessionCount,
        },
      ],
      failures: [],
      summary: {
        profileCount: detailImport.imported ? 1 : 0,
        sessionCount,
        detailProfileCount: detailImport.imported ? 1 : 0,
        failedDetailCount: 0,
      },
      captureEngine: "cdp-debugger",
      backgroundCapture: true,
    };
  } catch (error) {
    return {
      imported: false,
      kind: "profile_detail",
      details: [],
      failures: [
        {
          ...baseFailure,
          error: error.message || "达人详情采集失败",
        },
      ],
      summary: {
        profileCount: 1,
        sessionCount: 0,
        detailProfileCount: 0,
        failedDetailCount: 1,
      },
      captureEngine: "cdp-debugger",
      backgroundCapture: true,
    };
  } finally {
    if (captureTab) await closeCompetitorCdpTab(captureTab);
  }
}

async function captureActiveBuyinCompetitor(input = {}) {
  const douyinAccountId = String(input.douyinAccountId || input.uid || "").trim();
  const directProfileUrl =
    input.profileUrl || input.profile?.profileUrl || input.profile?.profile_url || "";
  // 只有已经持有有效详情页 URL（含 Buyin 内部 uid）时才直接采集详情；
  // 不能拿抖音号直接拼详情页 URL，否则 uid 参数错误。
  if (input.mode === "profile_detail" && directProfileUrl) {
    return captureCompetitorProfileDetail({
      ...input,
      mode: "profile_detail",
      profileUrl: directProfileUrl,
      profile: input.profile || { uid: douyinAccountId },
      keyword: input.keyword || "",
    });
  }

  const captureTab = await createCompetitorCdpTab(BUYIN_COMPETITOR_DEFAULT_PAGE);
  try {
    const capture = await captureBuyinTab(captureTab, {
      ...input,
      backgroundCapture: true,
      captureEngine: "cdp-debugger",
    });
    if (capture.loginRequired) {
      return {
        imported: false,
        loginRequired: true,
        kind: "login_required",
        message: "buyin 需要登录，请先点“打开 buyin”完成登录，再回到系统后台采集。",
        capture,
        captureEngine: "cdp-debugger",
        backgroundCapture: true,
      };
    }
    if (["search_not_ready", "search_empty", "search_mismatch"].includes(capture.kind)) {
      const payload = capture.payload || {};
      return {
        imported: false,
        kind: capture.kind,
        message: payload.message || "Buyin 搜索未返回可用结果",
        capture,
        captureEngine: "cdp-debugger",
        backgroundCapture: true,
      };
    }
    if (capture.kind === "search_list") {
      if (input.mode === "search_and_detail") {
        return captureCompetitorSearchAndDetails(captureTab, input, capture);
      }
      return {
        ...(await importCompetitorCapture(capture)),
        kind: "search_list",
        captureEngine: "cdp-debugger",
        backgroundCapture: true,
      };
    }
    return {
      ...(await importCompetitorCapture(capture)),
      captureEngine: "cdp-debugger",
      backgroundCapture: true,
    };
  } finally {
    await closeCompetitorCdpTab(captureTab);
  }
}

function competitorProfileUrl(profile = {}) {
  return profile.profileUrl || profile.profile_url || "";
}

function competitorProfileNeedsBackfill(profile = {}) {
  const sessionCount = Number(profile.sessionCount || profile.session_count || 0);
  return Boolean(competitorProfileUrl(profile)) && (sessionCount === 0 || sessionCount === 20);
}

function competitorProfileCanCollect(profile = {}) {
  return Boolean(competitorProfileUrl(profile));
}

function competitorBatchLimit(value) {
  const limit = Math.round(Number(value) || COMPETITOR_BACKFILL_BATCH_LIMIT);
  return Math.max(1, Math.min(limit, 50));
}

async function listCompetitorProfilesForBackfill() {
  const profiles = await requestJson("/api/competitors/profiles");
  return Array.isArray(profiles) ? profiles : [];
}

async function runScheduledCompetitorBackfill({
  triggerType = "scheduled",
  collectMode = "missing",
  limit = COMPETITOR_BACKFILL_BATCH_LIMIT,
} = {}) {
  const schedule = await getCompetitorSchedule();
  if (triggerType === "scheduled" && !schedule.enabled) {
    return { skipped: true, reason: "disabled", schedule };
  }

  const startedAt = new Date().toISOString();
  const profiles = await listCompetitorProfilesForBackfill();
  const candidateProfiles =
    collectMode === "all"
      ? profiles.filter(competitorProfileCanCollect)
      : profiles.filter(competitorProfileNeedsBackfill);
  const targets = candidateProfiles.slice(0, competitorBatchLimit(limit));
  const details = [];
  const failures = [];
  let sessionCount = 0;
  let loginRequired = false;

  for (const [index, profile] of targets.entries()) {
    updateActiveCaptureExecutorJob({
      label: `同行采集 ${index + 1}/${targets.length}`,
      triggerType,
      competitorUid: profile.uid || "",
      competitorName: profile.name || profile.sourceKeyword || "",
      stepIndex: index + 1,
      stepTotal: targets.length,
      stepStartedAt: new Date().toISOString(),
    });

    const result = await captureCompetitorProfileDetail({
      mode: "profile_detail",
      keyword: profile.sourceKeyword || profile.source_keyword || "",
      profileUrl: competitorProfileUrl(profile),
      profile,
    });
    if (result.loginRequired) {
      loginRequired = true;
      failures.push({
        uid: profile.uid || "",
        name: profile.name || profile.sourceKeyword || "",
        profileUrl: competitorProfileUrl(profile),
        error: result.message || "buyin 需要登录",
      });
      break;
    }
    details.push(...(result.details || []));
    failures.push(...(result.failures || []));
    sessionCount += competitorSummaryCount(result.summary, "sessionCount");
  }

  const summary = {
    profileCount: targets.length,
    detailProfileCount: details.length,
    failedDetailCount: failures.length,
    targetCount: targets.length,
    successCount: details.length,
    failedCount: failures.length,
    sessionCount,
    remainingCount: Math.max(0, candidateProfiles.length - targets.length),
    loginRequired,
    collectMode,
    startedAt,
    finishedAt: new Date().toISOString(),
  };
  const nextSchedule = await saveCompetitorSchedule({
    ...schedule,
    lastRunAt: summary.finishedAt,
    nextRunAt: nextCompetitorRunAt(schedule.enabled, schedule.timeOfDay),
    lastResult: summary,
    lastError: failures[0]?.error || "",
  });
  return {
    imported: details.length > 0,
    kind: "profile_details",
    backgroundCapture: true,
    captureEngine: "cdp-debugger",
    details,
    failures,
    summary,
    schedule: nextSchedule,
  };
}

async function competitorScheduleStatus() {
  const schedule = await ensureCompetitorAlarm();
  const profiles = await listCompetitorProfilesForBackfill().catch(() => []);
  return {
    schedule,
    dueCount: profiles.filter(competitorProfileNeedsBackfill).length,
    queue: captureExecutorQueueState(),
  };
}

async function startCompetitorSchedule(input = {}) {
  const schedule = await createCompetitorAlarm(
    {
      ...(await getCompetitorSchedule()),
      enabled: true,
      timeOfDay: input.timeOfDay,
    },
    { clearExisting: true }
  );
  return competitorScheduleStatus().then((status) => ({
    ...status,
    schedule,
  }));
}

async function stopCompetitorSchedule() {
  const schedule = await createCompetitorAlarm(
    {
      ...(await getCompetitorSchedule()),
      enabled: false,
    },
    { clearExisting: true }
  );
  return {
    schedule,
    dueCount: 0,
    queue: captureExecutorQueueState(),
  };
}

alarmApi()?.onAlarm?.addListener((alarm) => {
  if (alarm?.name === LIVE_DASHBOARD_FINALIZE_ALARM_NAME) {
    enqueueCaptureExecutorJob(
      "live-dashboard-finalize",
      () => executeLiveDashboardFinalizeRun(),
      { triggerType: "schedule_end", label: "直播大屏排班结束提交" }
    ).catch((error) => {
      console.error("Live dashboard automatic submission failed", error);
    });
    return;
  }
  if (alarm?.name === CAPTURE_LAB_ALARM_NAME) {
    enqueueCaptureExecutorJob("scheduled-capture", () => runScheduledCaptureLab(), {
      triggerType: "scheduled",
    }).catch(() => {});
    return;
  }
  if (alarm?.name === IMAGE_CLEANUP_ALARM_NAME) {
    runImageCleanup().catch(() => {});
    return;
  }
  if (alarm?.name === COMPETITOR_ALARM_NAME) {
    // 旧版本的本地 alarm 不能再执行，否则会和服务器 12:00 排程双跑。
    migrateLegacyCompetitorSchedule().catch(() => {});
    return;
  }
  if (alarm?.name === COLLECTION_SESSION_DISPATCH_ALARM) {
    // 被动执行器的兜底轮询：终端已确认任务在等，插件按周期响应分派。
    pollCollectionSessionTaskOnce().catch(() => {});
    return;
  }
  if (alarm?.name === BROWSER_SESSION_HEARTBEAT_ALARM_NAME) {
    sendBrowserSessionHeartbeat().catch(() => {});
  }
});

ensureCaptureLabAlarm().catch(() => {});
migrateLegacyCompetitorSchedule().catch(() => {});
restoreImageCleanupAlarm().catch(() => {});
restoreLiveDashboardFinalizeAlarm().catch(() => {});
ensureCollectionSessionDispatchAlarm().catch(() => {});

chrome.tabs?.onUpdated?.addListener((tabId, changeInfo, tab) => {
  const pageUrl = String(changeInfo?.url || tab?.url || "");
  const terminalBootstrap = terminalSessionBootstrapPayloadFromUrl(pageUrl);
  if (terminalBootstrap) {
    const pending = bootstrapTerminalSessionContext(pageUrl).catch((error) => {
      console.error("Terminal session context bootstrap failed", error);
      return null;
    });
    terminalSessionBootstrapByTab.set(tabId, pending);
  }
  const payload = browserSessionPairingPayloadFromUrl(pageUrl);
  if (payload) {
    completeBrowserSessionPairing(payload, { tab: { id: tabId, url: pageUrl } }).catch((error) => {
      console.error("Browser session pairing completion failed", error);
    });
  }

  if (changeInfo?.status === "complete") {
    Promise.resolve(terminalSessionBootstrapByTab.get(tabId))
      .catch(() => null)
      .finally(() => {
        terminalSessionBootstrapByTab.delete(tabId);
        runCollectionSessionTaskForTab({ id: tabId, url: pageUrl, title: tab?.title || "" }).catch(() => {});
        runCollectorTaskForTab({ id: tabId, url: pageUrl, title: tab?.title || "" }).catch(() => {});
      });
  }
});
// ===== 直播评论采集 (live comment capture) =====
// 会话存 storage.local：3s 一批直接写，仅 capturing 时接收批次。
const LIVE_COMMENT_STORAGE_KEY = LiveCommentStore.STORAGE_KEY;

async function readLiveCommentSession() {
  const result = await chrome.storage.local.get([LIVE_COMMENT_STORAGE_KEY]);
  return LiveCommentStore.normalizeSession(result?.[LIVE_COMMENT_STORAGE_KEY]);
}

async function writeLiveCommentSession(session) {
  await chrome.storage.local.set({ [LIVE_COMMENT_STORAGE_KEY]: session });
  return session;
}

function liveCommentStatus(session) {
  return {
    capturing: Boolean(session?.capturing),
    count: Array.isArray(session?.comments) ? session.comments.length : 0,
    startedAt: session?.startedAt || null,
    lastReceivedAt: session?.lastReceivedAt || null,
  };
}

async function startLiveCommentCapture() {
  const session = await readLiveCommentSession();
  // 不清空已有评论，继续同一场采集 (keep existing comments)
  const next = {
    ...session,
    capturing: true,
    startedAt: session.startedAt || new Date().toISOString(),
  };
  await writeLiveCommentSession(next);
  return liveCommentStatus(next);
}

async function stopLiveCommentCapture() {
  const session = await readLiveCommentSession();
  const next = { ...session, capturing: false };
  await writeLiveCommentSession(next);
  return liveCommentStatus(next);
}

async function appendLiveCommentBatch(payload = {}) {
  const session = await readLiveCommentSession();
  // 未开始采集时直接丢弃批次 (drop when not capturing)
  if (!session.capturing) return liveCommentStatus(session);
  const next = LiveCommentStore.appendBatch(session, payload);
  await writeLiveCommentSession(next);
  return liveCommentStatus(next);
}

function liveCommentExportTimestamp(date = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
}

async function exportLiveCommentCapture(payload = {}) {
  const session = await readLiveCommentSession();
  const format = payload.format === "txt" ? "txt" : "md";
  const body =
    format === "md"
      ? LiveCommentStore.renderMarkdown(session)
      : LiveCommentStore.renderText(session);
  const mime = format === "md" ? "text/markdown" : "text/plain";
  // data URL 用 encodeURIComponent 组装，中文安全 (utf-8 safe)
  const url = `data:${mime};charset=utf-8,${encodeURIComponent(body)}`;
  const filename = `live-comments-${liveCommentExportTimestamp()}.${format}`;
  await downloadDataUrl({ url, filename });
  return { filename, ...liveCommentStatus(session) };
}

async function clearLiveCommentCapture() {
  const session = LiveCommentStore.createSession();
  await writeLiveCommentSession(session);
  return liveCommentStatus(session);
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message?.type) return false;

  (async () => {
    if (LEGACY_COMPETITOR_MESSAGE_TYPES.has(message.type)) {
      sendResponse({
        ok: false,
        error: "同行采集已迁移到采集终端，请在工作台的采集管理中发起任务。",
        errorCode: "competitor_collection_migrated",
      });
      return;
    }

    if (message.type === "EXECUTOR_REGISTER") {
      const executor = await registerExecutor(message.payload || {});
      sendResponse({ ok: true, executor });
      return;
    }

    if (message.type === "BROWSER_SESSION_LAUNCHER_STATUS") {
      sendResponse({ ok: true, data: await getBrowserSessionLauncherStatus() });
      return;
    }

    if (message.type === "BROWSER_SESSION_DEVICE_STATUS") {
      sendResponse({ ok: true, data: await getBrowserSessionDeviceStatus() });
      return;
    }

    if (message.type === "BROWSER_SESSION_ENSURE_REGISTRATION") {
      try {
        await registerBrowserSessionInstallation();
        sendResponse({ ok: true, data: await getBrowserSessionDeviceStatus() });
      } catch (error) {
        sendResponse({ ok: false, error: error.message || "设备登记失败" });
      }
      return;
    }

    if (message.type === "COMPETITOR_MANUAL_CAPTURE") {
      const payload = message.payload || {};
      const rawInput = String(payload.input || "").trim();
      let captureInput;
      try {
        const url = new URL(rawInput);
        if (url.hostname === "buyin.jinritemai.com" && url.pathname.startsWith("/dashboard/servicehall/daren-profile")) {
          const uid = url.searchParams.get("uid") || "";
          captureInput = {
            mode: "profile_detail",
            keyword: "",
            douyinAccountId: uid,
            profileUrl: rawInput,
            profile: { uid, profileUrl: rawInput },
          };
        }
      } catch (_error) {
        // 不是 URL，按抖音号/昵称走搜索+详情
      }
      if (!captureInput) {
        captureInput = {
          mode: "search_and_detail",
          keyword: rawInput,
          douyinAccountId: rawInput,
        };
      }
      sendResponse({
        ok: true,
        data: await captureActiveBuyinCompetitor(captureInput),
      });
      return;
    }

    if (message.type === "BROWSER_SESSION_CONTAINER_CREATE") {
      sendResponse({
        ok: true,
        data: await createIsolatedBrowserSessionContainer(message.payload || {}),
      });
      return;
    }

    if (message.type === "BROWSER_SESSION_CONTAINER_OPEN") {
      sendResponse({
        ok: true,
        data: await openBrowserSessionContainer(message.payload || {}),
      });
      return;
    }

    if (message.type === "BROWSER_SESSION_CONTAINER_RENAME") {
      sendResponse({
        ok: true,
        data: await renameBrowserSessionContainer(message.payload || {}),
      });
      return;
    }

    if (message.type === "BROWSER_SESSION_CONTAINER_BEGIN_PAIRING") {
      sendResponse({
        ok: true,
        data: await beginBrowserSessionContainerPairing(message.payload || {}),
      });
      return;
    }
    if (message.type === "BROWSER_SESSION_BINDING_STATUS") {
      sendResponse({
        ok: true,
        data: await getBrowserSessionBindingWizardStatus(message.payload || {}),
      });
      return;
    }

    if (message.type === "BROWSER_SESSION_BINDING_RETRY") {
      sendResponse({
        ok: true,
        data: await retryBrowserSessionBinding(message.payload || {}),
      });
      return;
    }

    if (message.type === "BROWSER_SESSION_BINDING_OPEN") {
      sendResponse({
        ok: true,
        data: await openBrowserSessionBinding(message.payload || {}),
      });
      return;
    }
    if (message.type === "BROWSER_SESSION_BINDING_CANCEL") {
      sendResponse({
        ok: true,
        data: await cancelBrowserSessionBinding(message.payload || {}),
      });
      return;
    }

    if (message.type === "BROWSER_SESSION_CONTAINER_USE") {
      sendResponse({
        ok: true,
        data: await useBrowserSessionContainer(message.payload || {}),
      });
      return;
    }

    if (message.type === "BROWSER_SESSION_CONTAINER_DELETE") {
      sendResponse({
        ok: true,
        data: await deleteBrowserSessionContainer(message.payload || {}),
      });
      return;
    }

    if (message.type === "BROWSER_SESSION_PAIRING_PAGE_DETECTED") {
      sendResponse({
        ok: true,
        data: await completeBrowserSessionPairing(message.payload || {}, sender),
      });
      return;
    }
    if (message.type === "BROWSER_SESSION_CONNECTIONS_GET") {
      sendResponse({
        ok: true,
        data: await getLiveDashboardConnectionSources(),
      });
      return;
    }
    if (message.type === "BROWSER_SESSION_CONNECTION_OPEN") {
      sendResponse({
        ok: true,
        data: await openLiveDashboardConnection(message.payload || {}),
      });
      return;
    }
    if (message.type === "BROWSER_SESSION_CONNECTION_MIGRATE") {
      sendResponse({
        ok: true,
        data: await migrateLiveDashboardConnection(message.payload || {}),
      });
      return;
    }
    if (message.type === "BROWSER_SESSION_CONNECTION_UNBIND") {
      sendResponse({
        ok: true,
        data: await unbindLiveDashboardConnection(message.payload || {}),
      });
      return;
    }
    if (message.type === "BROWSER_SESSION_CONNECTION_DELETE") {
      sendResponse({
        ok: true,
        data: await deleteLiveDashboardConnection(message.payload || {}),
      });
      return;
    }
    if (message.type === "LIVE_DASHBOARD_PAGE_RELOAD") {
      const tabId = Number(sender.tab?.id);
      if (!Number.isInteger(tabId)) {
        throw new Error("没有找到当前直播大屏页面");
      }
      await chrome.tabs.reload(tabId);
      sendResponse({ ok: true });
      return;
    }

    if (message.type === "LIVE_DASHBOARD_SCHEDULES_GET") {
      sendResponse({
        ok: true,
        data: await listTodayScheduleEntries(),
      });
      return;
    }

    if (message.type === "LIVE_DASHBOARD_DATA_SHEETS_GET") {
      sendResponse({
        ok: true,
        data: await listRecentDataSheetsForScope(message.payload || {}),
      });
      return;
    }

    if (message.type === "LIVE_DASHBOARD_SUBMISSION_GET") {
      sendResponse({
        ok: true,
        data: await getLiveDashboardSubmissionStatus(message.payload || {}),
      });
      return;
    }

    if (message.type === "LIVE_DASHBOARD_AUTO_UPLOAD_POLICY_SAVE") {
      const saved = await saveLiveDashboardAutoUploadPolicy(message.payload || {});
      sendResponse({
        ok: true,
        data: await getLiveDashboardSubmissionStatus({
          executorInstanceId: message.payload?.executorInstanceId || "",
          policy: saved,
        }),
      });
      return;
    }

    if (message.type === "LIVE_DASHBOARD_AUTO_UPLOAD_RETRY_NOW") {
      const payload = message.payload || {};
      sendResponse({
        ok: true,
        data: await enqueueCaptureExecutorJob(
          "live-dashboard-auto-upload-retry",
          () => retryLiveDashboardAutoUpload(payload),
          {
            triggerType: "manual_retry",
            executorInstanceId: payload.executorInstanceId || "",
            label: "直播大屏自动上传重试",
          }
        ),
      });
      return;
    }

    if (message.type === "LIVE_DASHBOARD_SUBMIT_NOW") {
      const payload = message.payload || {};
      sendResponse({
        ok: true,
        data: await enqueueCaptureExecutorJob(
          "live-dashboard-manual-submit",
          () => submitCurrentLiveDashboard(payload),
          {
            triggerType: "manual",
            executorInstanceId: payload.executorInstanceId || "",
            label: "直播大屏手动提交",
          }
        ),
      });
      return;
    }

    if (message.type === "LIVE_DASHBOARD_SOURCES_GET") {
      sendResponse({
        ok: true,
        data: await getLiveDashboardDataSources(),
      });
      return;
    }

    if (message.type === "LIVE_DASHBOARD_SOURCE_RESERVE") {
      sendResponse({
        ok: true,
        data: await reserveLiveDashboardConnection(message.payload || {}),
      });
      return;
    }
    if (message.type === "LIVE_DASHBOARD_SOURCE_SAVE") {
      sendResponse({
        ok: true,
        data: await saveLiveDashboardDataSource(message.payload || {}),
      });
      return;
    }

    if (message.type === "LIVE_DASHBOARD_CONNECTION_PAGE_SYNC") {
      const payload = message.payload || {};
      sendResponse({
        ok: true,
        data: await syncLiveDashboardConnectionPage(
          payload.source || {},
          payload.pageUrl
        ),
      });
      return;
    }

    if (message.type === "LIVE_DASHBOARD_STATE_SYNC") {
      sendResponse({
        ok: true,
        data: await syncLiveDashboardBridgeState(message.payload || {}, sender),
      });
      return;
    }

    if (message.type === "LIVE_DASHBOARD_STATE_GET") {
      sendResponse({
        ok: true,
        data: await getLiveDashboardBridgeState(message.payload || {}),
      });
      return;
    }

    if (message.type === "EXECUTOR_STATUS") {
      const captureLabExecutors = await ensureCaptureLabAlarm();
      const captureLabExecutorStates = await captureLabExecutorsWithPageState(
        captureLabExecutors
      );
      const captureLabSchedule =
        captureLabExecutorStates.find((executor) => executor.enabled) ||
        captureLabExecutorStates[0] ||
        null;
      sendResponse({
        ok: true,
        executor: await getExecutor(),
        baseUrl: await getBaseUrl(),
        captureProfiles: Object.values(CAPTURE_PAGE_PROFILES).map(captureProfileSummary),
        scheduleRooms: await listScheduleRoomOptions(),
        captureLabExecutors: captureLabExecutorStates,
        captureLabSchedule,
        captureLabPageState: captureLabSchedule?.pageState || null,
        captureExecutorQueue: captureExecutorQueueState(),
        imageCleanup: await getImageCleanupStatus(),
      });
      return;
    }

    if (message.type === "WORKBENCH_SETTINGS_SAVE") {
      sendResponse({
        ok: true,
        data: await saveWorkbenchSettings(message.payload || {}),
      });
      return;
    }

    if (message.type === "EXECUTOR_CLEAR") {
      await clearExecutor();
      sendResponse({ ok: true });
      return;
    }

    if (message.type === "EXECUTOR_HEARTBEAT") {
      sendResponse({ ok: true, executor: await heartbeat(message.payload || {}) });
      return;
    }

    if (message.type === "EXECUTOR_CLAIM_TASK") {
      sendResponse({ ok: true, task: await claimTask(message.payload || {}) });
      return;
    }

    if (message.type === "EXECUTOR_UPLOAD_TASK") {
      sendResponse({ ok: true, data: await uploadTask(message.payload || {}) });
      return;
    }

    if (message.type === "EXECUTOR_FAIL_TASK") {
      sendResponse({ ok: true, data: await failTask(message.payload || {}) });
      return;
    }

    if (message.type === "CAPTURE_LAB_UPLOAD") {
      sendResponse({ ok: true, data: await uploadLabRun(message.payload || {}) });
      return;
    }

    if (message.type === "FORMAL_CAPTURE_UPLOAD") {
      sendResponse({
        ok: true,
        data: await uploadFormalCapture(message.payload || {}),
      });
      return;
    }

    if (message.type === "CAPTURE_SCREENSHOT_DOWNLOAD") {
      sendResponse({
        ok: true,
        data: await captureScreenshotWithQueue(sender, message.payload || {}),
      });
      return;
    }

    if (message.type === "CAPTURE_LAB_REGISTER") {
      sendResponse({
        ok: true,
        data: await registerCaptureLabExecutor(message.payload || {}),
      });
      return;
    }

    if (message.type === "CAPTURE_LAB_START") {
      sendResponse({
        ok: true,
        data: await startCaptureLabSchedule(message.payload || {}),
      });
      return;
    }

    if (message.type === "CAPTURE_LAB_TOGGLE") {
      sendResponse({
        ok: true,
        data: await toggleCaptureLabSchedule(message.payload || {}),
      });
      return;
    }

    if (message.type === "CAPTURE_LAB_REIDENTIFY") {
      sendResponse({
        ok: true,
        data: await reidentifyCaptureLabExecutor(message.payload || {}),
      });
      return;
    }

    if (message.type === "CAPTURE_LAB_RUN_EXECUTOR_ONCE") {
      const payload = message.payload || {};
      sendResponse({
        ok: true,
        data: await enqueueCaptureExecutorJob(
          "manual-capture",
          () => runCaptureLabExecutorOnce(payload),
          {
            triggerType: "manual",
            executorInstanceId: payload.instanceId || "",
          }
        ),
      });
      return;
    }

    if (message.type === "CAPTURE_LAB_STOP") {
      sendResponse({
        ok: true,
        data: await stopCaptureLabSchedule(message.payload || {}),
      });
      return;
    }

    if (message.type === "COMPETITOR_STATUS") {
      sendResponse({
        ok: true,
        data: await competitorStatus(),
      });
      return;
    }

    if (message.type === "COMPETITOR_SCHEDULE_STATUS") {
      sendResponse({
        ok: true,
        data: await competitorScheduleStatus(),
      });
      return;
    }

    if (message.type === "COMPETITOR_SCHEDULE_START") {
      sendResponse({
        ok: true,
        data: await startCompetitorSchedule(message.payload || {}),
      });
      return;
    }

    if (message.type === "COMPETITOR_SCHEDULE_STOP") {
      sendResponse({
        ok: true,
        data: await stopCompetitorSchedule(),
      });
      return;
    }

    if (message.type === "COMPETITOR_SCHEDULE_RUN_ONCE") {
      const payload = message.payload || {};
      sendResponse({
        ok: true,
        data: await enqueueCaptureExecutorJob(
          "manual-competitor-backfill",
          () =>
            runScheduledCompetitorBackfill({
              triggerType: "manual",
              collectMode: payload.collectMode || "all",
              limit: payload.limit,
            }),
          { triggerType: "manual", label: "同行立即批量采集" }
        ),
      });
      return;
    }

    if (message.type === "CAPTURE_IMAGE_CLEANUP_STATUS") {
      sendResponse({ ok: true, data: await getImageCleanupStatus() });
      return;
    }

    if (message.type === "CAPTURE_IMAGE_CLEANUP_SAVE") {
      const settings = await saveImageCleanupSettings(message.payload || {});
      await restoreImageCleanupAlarm();
      sendResponse({ ok: true, data: settings });
      return;
    }

    if (message.type === "CAPTURE_IMAGE_CLEANUP_RUN") {
      sendResponse({ ok: true, data: await runImageCleanup({ force: true }) });
      return;
    }

    if (message.type === "COMPETITOR_OPEN_BUYIN") {
      sendResponse({
        ok: true,
        data: await openBuyinCompetitorPage(message.payload || {}),
      });
      return;
    }

    if (message.type === "COMPETITOR_CAPTURE_ACTIVE_TAB") {
      sendResponse({
        ok: true,
        data: await captureActiveBuyinCompetitor(message.payload || {}),
      });
      return;
    }

    if (message.type === "LIVE_COMMENT_BATCH") {
      sendResponse({
        ok: true,
        data: await appendLiveCommentBatch(message.payload || {}),
      });
      return;
    }

    if (message.type === "LIVE_COMMENT_START") {
      sendResponse({ ok: true, data: await startLiveCommentCapture() });
      return;
    }

    if (message.type === "LIVE_COMMENT_STOP") {
      sendResponse({ ok: true, data: await stopLiveCommentCapture() });
      return;
    }

    if (message.type === "LIVE_COMMENT_STATUS") {
      sendResponse({
        ok: true,
        data: liveCommentStatus(await readLiveCommentSession()),
      });
      return;
    }

    if (message.type === "LIVE_COMMENT_EXPORT") {
      sendResponse({
        ok: true,
        data: await exportLiveCommentCapture(message.payload || {}),
      });
      return;
    }

    if (message.type === "LIVE_COMMENT_CLEAR") {
      sendResponse({ ok: true, data: await clearLiveCommentCapture() });
      return;
    }

    sendResponse({ ok: false, error: `未知消息类型: ${String(message.type || "未提供")}` });
  })().catch((error) => {
    sendResponse({
      ok: false,
      error: error.message || "插件后台处理失败",
      ...(error.code ? { errorCode: error.code } : {}),
    });
  });

  return true;
});
