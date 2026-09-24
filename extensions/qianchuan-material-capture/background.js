if (typeof importScripts === "function") {
  importScripts("background-dispatcher.js");
  importScripts("capture-job-queue.js");
  importScripts("capture-execution-queue-controller.js");
  importScripts("capture-executor-controller.js");
  importScripts("capture-upload-controller.js");
  importScripts("collector-task-runner.js");
  importScripts("competitor-profile-url.js");
  importScripts("collector-page-capture-controller.js");
  importScripts("browser-capture-controller.js");
  importScripts("browser-session-context.js");
  importScripts("browser-session-launcher-client.js");
  importScripts("browser-session-binding-wizard-state.js");
  importScripts("browser-session-binding-orchestrator.js");
  importScripts("browser-session-profile-bootstrap.js");
  importScripts("browser-session-binding-cancellation.js");
  importScripts("browser-session-controller.js");
  importScripts("live-dashboard-connection-controller.js");
  importScripts("live-dashboard-bridge-controller.js");
  importScripts("live-dashboard-submission.js");
  importScripts("plugin-sheet-access-client.js");
  importScripts("capture-page-controller.js");
  importScripts("content-script-injection.js");
  importScripts("capture-lab-scheduler-controller.js");
  importScripts("capture-tab-locator.js");
  importScripts("capture-image-maintenance-controller.js");
  importScripts("competitor-collection-controller.js");
  importScripts("live-dashboard-auto-submission-controller.js");
  importScripts("live-dashboard-page-scope.js");
  importScripts("live-comment-store.js");
  importScripts("live-comment-controller.js");
  importScripts("terminal-session-page-evidence.js");
}

const BackgroundDispatcher = globalThis.BackgroundDispatcher;
const CaptureJobQueue = globalThis.CaptureJobQueue;
const CaptureExecutionQueueController = globalThis.CaptureExecutionQueueController;
const CaptureExecutorController = globalThis.CaptureExecutorController;
const CaptureUploadController = globalThis.CaptureUploadController;
const CollectorTaskRunner = globalThis.CollectorTaskRunner;
const CollectorPageCaptureController = globalThis.CollectorPageCaptureController;
const BrowserCaptureController = globalThis.BrowserCaptureController;
const BrowserSessionContext = globalThis.BrowserSessionContext;
const BrowserSessionLauncherClient = globalThis.BrowserSessionLauncherClient;
const BrowserSessionBindingWizardState = globalThis.BrowserSessionBindingWizardState;
const BrowserSessionBindingOrchestrator = globalThis.BrowserSessionBindingOrchestrator;
const BrowserSessionProfileBootstrap = globalThis.BrowserSessionProfileBootstrap;
const BrowserSessionBindingCancellation = globalThis.BrowserSessionBindingCancellation;
const BrowserSessionController = globalThis.BrowserSessionController;
const LiveDashboardConnectionController = globalThis.LiveDashboardConnectionController;
const LiveDashboardBridgeController = globalThis.LiveDashboardBridgeController;
const CapturePageController = globalThis.CapturePageController;
const CaptureLabSchedulerController = globalThis.CaptureLabSchedulerController;
const CaptureTabLocator = globalThis.CaptureTabLocator;
const CaptureImageMaintenanceController = globalThis.CaptureImageMaintenanceController;
const CompetitorCollectionController = globalThis.CompetitorCollectionController;
const LiveDashboardAutoSubmissionController = globalThis.LiveDashboardAutoSubmissionController;
const LiveDashboardSubmission = globalThis.LiveDashboardSubmission;
const LiveDashboardPageScope = globalThis.LiveDashboardPageScope;
const LiveCommentStore = globalThis.LiveCommentStore;
const LiveCommentController = globalThis.LiveCommentController;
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
const CONTENT_SCRIPT_FILES = ["content-page-state.js", "capture-lab-page-adapter.js", "live-dashboard-page-adapter.js", "competitor-page-message-controller.js", "competitor-category-page-adapter.js", "compass-competitor-page-adapter.js", "buyin-candidate-page-adapter.js", "buyin-search-page-adapter.js", "competitor-profile-url.js", "buyin-profile-page-adapter.js", "buyin-capture-coordinator.js", "sheet-submission-presentation.js", "content-script.js"];
const COMPASS_IDENTITY_MAIN_BRIDGE_FILE = "compass-identity-main-bridge.js";
const BUYIN_IDENTITY_MAIN_BRIDGE_FILE = "buyin-identity-main-bridge.js";
const CONTENT_SCRIPT_READY_MESSAGE = "QIANCHUAN_CAPTURE_SCRIPT_PING";
const COLLECTOR_TASK_PING_MESSAGE = "COLLECTOR_TASK_PING";
const COLLECTOR_TASK_CAPTURE_MESSAGE = "COLLECTOR_TASK_CAPTURE";
const COLLECTOR_SESSION_CATEGORY_EVIDENCE_MESSAGE = "COLLECTOR_SESSION_CATEGORY_EVIDENCE";
const COLLECTOR_SOURCE_TYPES = new Set(["buyin", "compass"]);
const COMPETITOR_COLLECTION_PROTOCOL_VERSION = 3;
const COLLECTION_SESSION_DISPATCH_ALARM = "collection-session-dispatch-poll";
const terminalSessionBootstrapByTab = new Map();
const LEGACY_COMPETITOR_MESSAGE_TYPES = new Set([
  "COMPETITOR_STATUS",
  "COMPETITOR_SCHEDULE_STATUS",
  "COMPETITOR_SCHEDULE_START",
  "COMPETITOR_SCHEDULE_STOP",
  "COMPETITOR_SCHEDULE_RUN_ONCE",
  "COMPETITOR_OPEN_BUYIN",
  "COMPETITOR_CAPTURE_ACTIVE_TAB",
  "COMPETITOR_MANUAL_CAPTURE",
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

const contentScriptInjection = globalThis.ContentScriptInjection.create({
  chrome, files: CONTENT_SCRIPT_FILES, version: chrome.runtime.getManifest().version,
});
const collectorPageCaptureController = CollectorPageCaptureController.create({
  ensureContentScriptInjected: contentScriptInjection.ensure,
  attachDebugger,
  buyinIdentityMainBridgeFile: BUYIN_IDENTITY_MAIN_BRIDGE_FILE,
  chrome,
  collectorTaskCaptureMessage: COLLECTOR_TASK_CAPTURE_MESSAGE,
  collectorTaskPingMessage: COLLECTOR_TASK_PING_MESSAGE,
  compassIdentityMainBridgeFile: COMPASS_IDENTITY_MAIN_BRIDGE_FILE,
  contentScriptFiles: CONTENT_SCRIPT_FILES,
  detachDebugger,
  isReceiverMissingError,
  sendDebuggerCommand,
  sendTabMessage,
  wait,
  waitForTabComplete,
});

async function ensureCollectorContentScript(tab) {
  return collectorPageCaptureController.ensureCollectorContentScript(tab);
}

async function ensureCompassIdentityMainBridge(tab) {
  return collectorPageCaptureController.ensureCompassIdentityMainBridge(tab);
}

async function captureBuyinCollectorTask(tab, task) {
  return collectorPageCaptureController.captureBuyinCollectorTask(tab, task);
}

async function captureCollectorTaskForTab(tab, task, pageRoute) {
  return collectorPageCaptureController.captureCollectorTaskForTab(tab, task, pageRoute);
}

function collectorTaskFailure(capture = {}) {
  return collectorPageCaptureController.collectorTaskFailure(capture);
}

const collectorTaskRunner = CollectorTaskRunner.create({
  supportsDirectProfile: () => collectorPageCaptureController.supportsDirectProfile?.() === true,
  confirmProfileForLookup: (tab, lookup, pageRoute) => collectorPageCaptureController.confirmProfileForLookup(tab, lookup, pageRoute),
  BrowserSessionContext,
  TerminalSessionPageEvidence,
  captureBuyinCollectorTask,
  captureCollectorTaskForTab,
  chrome,
  collectorProtocolVersion: COMPETITOR_COLLECTION_PROTOCOL_VERSION,
  collectorSourceTypes: COLLECTOR_SOURCE_TYPES,
  collectorTaskFailure,
  contentScriptCaptureMessage: COLLECTOR_TASK_CAPTURE_MESSAGE,
  dispatchAlarmName: COLLECTION_SESSION_DISPATCH_ALARM,
  ensureCollectorContentScript,
  ensureCompassIdentityMainBridge,
  getBrowserSessionContext,
  getBrowserSessionLauncherClient,
  registerBrowserSessionInstallation,
  requestBrowserSessionJson,
  saveBrowserSessionContainerContext,
  sendTabMessage,
  sessionCategoryEvidenceMessage: COLLECTOR_SESSION_CATEGORY_EVIDENCE_MESSAGE,
});

function collectorSourceTypeForUrl(value) {
  return collectorTaskRunner.collectorSourceTypeForUrl(value);
}

function collectorConnectionFromRow(connection = {}, context = {}) {
  return collectorTaskRunner.collectorConnectionFromRow(connection, context);
}

async function getCollectorConnectionSources() {
  return collectorTaskRunner.getCollectorConnectionSources();
}

async function registerCollectorSourcesForCurrentContext() {
  return collectorTaskRunner.registerCollectorSourcesForCurrentContext();
}

function terminalSessionBootstrapPayloadFromUrl(value) {
  return collectorTaskRunner.terminalSessionBootstrapPayloadFromUrl(value);
}

async function bootstrapTerminalSessionContext(value) {
  return collectorTaskRunner.bootstrapTerminalSessionContext(value);
}

async function runCollectionSessionTaskForTab(tab) {
  return collectorTaskRunner.runCollectionSessionTaskForTab(tab);
}

async function ensureCollectionSessionDispatchAlarm() {
  return collectorTaskRunner.ensureCollectionSessionDispatchAlarm();
}

async function pollCollectionSessionTaskOnce() {
  return collectorTaskRunner.pollCollectionSessionTaskOnce();
}

async function runCollectorTaskForTab(tab) {
  return collectorTaskRunner.runCollectorTaskForTab(tab);
}
const captureExecutionQueueController = CaptureExecutionQueueController.create({
  CaptureJobQueue,
  captureProfile,
  captureScreenshotToLocal,
});

function captureExecutorQueueState() {
  return captureExecutionQueueController.captureExecutorQueueState();
}

function enqueueCaptureExecutorJob(label, job, meta = {}) {
  return captureExecutionQueueController.enqueueCaptureExecutorJob(label, job, meta);
}

function captureExecutorLabel(input = {}) {
  return captureExecutionQueueController.captureExecutorLabel(input);
}

function updateActiveCaptureExecutorJob(updates = {}) {
  return captureExecutionQueueController.updateActiveCaptureExecutorJob(updates);
}

function setActiveCaptureExecutorStep(executor = {}, index = 0, total = 1, triggerType = "manual") {
  return captureExecutionQueueController.setActiveCaptureExecutorStep(
    executor,
    index,
    total,
    triggerType
  );
}

function isInternalCaptureScreenshotRequest(input = {}) {
  return captureExecutionQueueController.isInternalCaptureScreenshotRequest(input);
}

function captureScreenshotScope(input = {}) {
  return captureExecutionQueueController.captureScreenshotScope(input);
}

async function captureScreenshotWithQueue(sender, input = {}) {
  return captureExecutionQueueController.captureScreenshotWithQueue(sender, input);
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

const browserSessionController = BrowserSessionController.create({
  BrowserSessionBindingCancellation,
  BrowserSessionBindingOrchestrator,
  BrowserSessionBindingWizardState,
  BrowserSessionContext,
  BrowserSessionLauncherClient,
  BrowserSessionProfileBootstrap,
  browserExtensionVersion,
  browserSessionErrorMessage,
  browserSessionHeartbeatAlarmName: BROWSER_SESSION_HEARTBEAT_ALARM_NAME,
  browserSessionHeartbeatPeriodMinutes: BROWSER_SESSION_HEARTBEAT_PERIOD_MINUTES,
  browserSessionContextKey: BROWSER_SESSION_CONTEXT_KEY,
  browserSessionDeviceStatusKey: BROWSER_SESSION_DEVICE_STATUS_KEY,
  cancelLiveDashboardConnectionReservation,
  claimLiveDashboardConnection,
  classifyBrowserSessionError,
  competitorCollectionStartUrl: "https://buyin.jinritemai.com/dashboard/servicehall/daren-square",
  createBrowserSessionId,
  chrome,
  getBaseUrl,
  getLiveDashboardConnectionSources,
  requestBrowserSessionJson,
});

async function getBrowserSessionContext() {
  return browserSessionController.getBrowserSessionContext();
}

async function registerBrowserSessionInstallation() {
  return browserSessionController.registerBrowserSessionInstallation();
}

async function sendBrowserSessionHeartbeat() {
  return browserSessionController.sendBrowserSessionHeartbeat();
}

async function ensureBrowserSessionHeartbeatAlarm() {
  return browserSessionController.ensureBrowserSessionHeartbeatAlarm();
}

async function saveBrowserSessionDeviceStatus(status = {}) {
  return browserSessionController.saveBrowserSessionDeviceStatus(status);
}

async function getBrowserSessionDeviceStatus() {
  return browserSessionController.getBrowserSessionDeviceStatus();
}

function getBrowserSessionLauncherClient() {
  return browserSessionController.getBrowserSessionLauncherClient();
}

async function getBrowserSessionLauncherStatus() {
  return browserSessionController.getBrowserSessionLauncherStatus();
}

function browserSessionPairingPayloadFromUrl(value) {
  return browserSessionController.browserSessionPairingPayloadFromUrl(value);
}

async function createIsolatedBrowserSessionContainer(input = {}) {
  return browserSessionController.createIsolatedBrowserSessionContainer(input);
}

async function preferredBrowserSessionUrl(containerId, fallbackUrl = "") {
  return browserSessionController.preferredBrowserSessionUrl(containerId, fallbackUrl);
}

async function openBrowserSessionContainer(input = {}) {
  return browserSessionController.openBrowserSessionContainer(input);
}

async function renameBrowserSessionContainer(input = {}) {
  return browserSessionController.renameBrowserSessionContainer(input);
}

async function saveBrowserSessionContainerContext(container = {}) {
  return browserSessionController.saveBrowserSessionContainerContext(container);
}

async function useBrowserSessionContainer(input = {}) {
  return browserSessionController.useBrowserSessionContainer(input);
}

async function deleteBrowserSessionContainer(input = {}) {
  return browserSessionController.deleteBrowserSessionContainer(input);
}

async function clearBrowserSessionContainerCache(input = {}) {
  return browserSessionController.clearBrowserSessionContainerCache(input);
}

async function beginBrowserSessionContainerPairing(input = {}) {
  return browserSessionController.beginBrowserSessionContainerPairing(input);
}

async function beginBrowserSessionProfileBootstrap(input = {}) {
  return browserSessionController.beginBrowserSessionProfileBootstrap(input);
}

async function pairBrowserSessionContainer(input = {}) {
  return browserSessionController.pairBrowserSessionContainer(input);
}

async function completeBrowserSessionPairing(input = {}, sender = {}) {
  return browserSessionController.completeBrowserSessionPairing(input, sender);
}

async function getBrowserSessionBindingWizardStatus(input = {}) {
  return browserSessionController.getBrowserSessionBindingWizardStatus(input);
}

async function retryBrowserSessionBinding(input = {}) {
  return browserSessionController.retryBrowserSessionBinding(input);
}

async function openBrowserSessionBinding(input = {}) {
  return browserSessionController.openBrowserSessionBinding(input);
}

async function cancelBrowserSessionBinding(input = {}) {
  return browserSessionController.cancelBrowserSessionBinding(input);
}

async function updateCurrentBrowserSessionBindingIntent(patch = {}) {
  return browserSessionController.updateCurrentBrowserSessionBindingIntent(patch);
}
const liveDashboardConnectionController = LiveDashboardConnectionController.create({
  BrowserSessionContext,
  getBrowserSessionDeviceStatus,
  getBrowserSessionLauncherClient,
  isLiveDashboardRuntimePage,
  normalizeLiveDashboardDataSource,
  registerBrowserSessionInstallation,
  resolveBrowserSessionWorkstation: () => browserSessionController.resolveBrowserSessionWorkstation(),
  requestJson,
  saveBrowserSessionDeviceStatus,
  updateCurrentBrowserSessionBindingIntent,
});

async function claimLiveDashboardConnection(source = {}) {
  return liveDashboardConnectionController.claimLiveDashboardConnection(source);
}

async function openLiveDashboardConnection(input = {}) {
  return liveDashboardConnectionController.openLiveDashboardConnection(input);
}

async function rebindLiveDashboardConnection(input = {}) {
  return liveDashboardConnectionController.rebindLiveDashboardConnection(input);
}
async function saveWorkbenchSettings(input = {}) {
  const baseUrl = normalizeBaseUrl(input.baseUrl);
  await chrome.storage.sync.set({ baseUrl });
  return { baseUrl };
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

const captureLabSchedulerController = CaptureLabSchedulerController.create({
  chrome,
  activeTab,
  alarmApi,
  autoFollowProfileIds: AUTO_FOLLOW_PROFILE_IDS,
  captureExecutorGapMs,
  captureLabAlarmName: CAPTURE_LAB_ALARM_NAME,
  captureLabConfigKey: CAPTURE_LAB_CONFIG_KEY,
  captureLabExecutorsKey: CAPTURE_LAB_EXECUTORS_KEY,
  captureProfile,
  defaultCaptureIntervalMs: DEFAULT_CAPTURE_LAB_INTERVAL_MS,
  defaultCaptureProfileId: DEFAULT_CAPTURE_PROFILE_ID,
  defaultCaptureScheduleMinute: DEFAULT_CAPTURE_SCHEDULE_MINUTE,
  defaultCaptureScheduleMode: DEFAULT_CAPTURE_SCHEDULE_MODE,
  getCaptureLabPageState,
  isSupportedCaptureUrl,
  persistCaptureRuntimeTarget,
  requireAlarmApi,
  resolveCaptureLabTab,
  runScheduledCaptureLabExecutor,
  setActiveCaptureExecutorStep,
  wait,
});

function isAutoFollowProfile(profileId) {
  return captureLabSchedulerController.isAutoFollowProfile(profileId);
}

function normalizeFollowMode(value, profileId) {
  return captureLabSchedulerController.normalizeFollowMode(value, profileId);
}

function normalizeCaptureLabExecutor(input = {}) {
  return captureLabSchedulerController.normalizeCaptureLabExecutor(input);
}

async function saveCaptureLabExecutors(executors = []) {
  return captureLabSchedulerController.saveCaptureLabExecutors(executors);
}

async function getCaptureLabExecutors() {
  return captureLabSchedulerController.getCaptureLabExecutors();
}

async function ensureCaptureLabAlarm() {
  return captureLabSchedulerController.ensureCaptureLabAlarm();
}

async function runScheduledCaptureLab() {
  return captureLabSchedulerController.runScheduledCaptureLab();
}

async function registerCaptureLabExecutor(input = {}) {
  return captureLabSchedulerController.registerCaptureLabExecutor(input);
}

async function startCaptureLabSchedule(input = {}) {
  return captureLabSchedulerController.startCaptureLabSchedule(input);
}

async function toggleCaptureLabSchedule(input = {}) {
  return captureLabSchedulerController.toggleCaptureLabSchedule(input);
}

async function stopCaptureLabSchedule(input = {}) {
  return captureLabSchedulerController.stopCaptureLabSchedule(input);
}

async function reidentifyCaptureLabExecutor(input = {}) {
  return captureLabSchedulerController.reidentifyCaptureLabExecutor(input);
}

async function restoreCaptureLabAlarm() {
  return captureLabSchedulerController.restoreCaptureLabAlarm();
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

const captureTabLocator = CaptureTabLocator.create({
  captureProfile,
  chrome,
  defaultCaptureProfileId: DEFAULT_CAPTURE_PROFILE_ID,
  ensureContentScript,
  isReceiverMissingError,
  normalizeFollowMode,
  pageInjectTimeoutMs: PAGE_INJECT_TIMEOUT_MS,
  pageStateTimeoutMs: PAGE_STATE_TIMEOUT_MS,
  queryTabs,
  sendTabMessage,
  withTimeout,
});

async function captureTabContext(tab, config = {}) {
  return captureTabLocator.captureTabContext(tab, config);
}

async function resolveCaptureLabTab(config = {}) {
  return captureTabLocator.resolveCaptureLabTab(config);
}

function captureLabResolutionError(resolution = {}) {
  return captureTabLocator.captureLabResolutionError(resolution);
}

async function findCaptureLabTab(config = {}) {
  return captureTabLocator.findCaptureLabTab(config);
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

async function requestJson(path, { method = "GET", body, headers = {} } = {}) {
  const baseUrl = await getBaseUrl();
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      ...headers,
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

const captureExecutorController = CaptureExecutorController.create({
  activeTaskKey: ACTIVE_TASK_KEY,
  chrome,
  executorKey: EXECUTOR_KEY,
  normalizeBaseUrl,
  requestJson,
  resolveBrowserSessionWorkstation: () => browserSessionController.resolveBrowserSessionWorkstation(),
});

async function loadBindingCatalog() {
  const workstation = await browserSessionController.resolveBrowserSessionWorkstation();
  const catalog = await requestJson("/api/browser-sessions/binding-catalog", {
    method: "POST",
    body: { deviceId: workstation.id, deviceCredential: workstation.credential },
  });
  if (!Array.isArray(catalog?.rooms) || !Array.isArray(catalog?.accounts)) {
    throw new Error("绑定账号目录返回异常，请更新工作台后重试");
  }
  return catalog;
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
  return pluginSheetAccess.schedules();
}

const pluginSheetAccess = globalThis.PluginSheetAccessClient.create({
  resolveBrowserSessionWorkstation: () => browserSessionController.resolveBrowserSessionWorkstation(),
  requestJson,
});

async function listRecentDataSheetsForScope(input = {}) {
  return pluginSheetAccess.recent(input);
}

async function requestFormData(path, formData, { method = "POST", headers = {} } = {}) {
  const baseUrl = await getBaseUrl();
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Accept: "application/json",
      ...headers,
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

async function getExecutor() {
  return captureExecutorController.getExecutor();
}

async function clearExecutor() {
  return captureExecutorController.clearExecutor();
}

async function registerExecutor(input = {}) {
  return captureExecutorController.registerExecutor(input);
}

async function heartbeat(input = {}) {
  return captureExecutorController.heartbeat(input);
}

async function claimTask(input = {}) {
  return captureExecutorController.claimTask(input);
}

async function uploadTask(input = {}) {
  return captureExecutorController.uploadTask(input);
}

async function failTask(input = {}) {
  return captureExecutorController.failTask(input);
}

const captureUploadController = CaptureUploadController.create({
  browserExtensionVersion,
  captureProfile,
  resolveBrowserSessionWorkstation: () => browserSessionController.resolveBrowserSessionWorkstation(),
  resolveUploadScope: async (input) => {
    const executorId = input.executorInstanceId || input.rawPayload?.executorInstanceId;
    const executors = await getCaptureLabExecutors();
    const executor = executorId ? executors.find(item => item.id === executorId) : null;
    if (executorId && !executor) throw new Error("采集执行器已移除，请重新绑定");
    if (executor && executor.profileId !== (input.profileId || input.rawPayload?.profileId))
      throw new Error("采集执行器与上传来源不一致");
    // Page capture sends its executor ID; bridge supplies its already matched stable ID.
    return executor ? { accountId: executor.accountId, connectionId: executor.connectionId } :
      { accountId: input.accountId, connectionId: input.connectionId };
  },
  recordUploadAttempt: safelyRecordBrowserSessionUploadAttempt,
  requestFormData,
  requestJson,
});

function errorWithFailureNode(error, failureNode) {
  return captureUploadController.errorWithFailureNode(error, failureNode);
}

function assertCaptureScope(scope = {}, actionName = "采集") {
  return captureUploadController.assertCaptureScope(scope, actionName);
}

function sanitizeFilenamePart(value, fallback = "capture") {
  return captureUploadController.sanitizeFilenamePart(value, fallback);
}

function structuredCaptureFilename(input = {}) {
  return captureUploadController.structuredCaptureFilename(input);
}

async function uploadLabRun(input = {}) {
  return captureUploadController.uploadLabRun(input);
}

async function uploadFormalCapture(input = {}) {
  return captureUploadController.uploadFormalCapture(input);
}

const browserCaptureController = BrowserCaptureController.create({
  chrome,
  debuggerProtocolVersion: DEBUGGER_PROTOCOL_VERSION,
  screenshotFocusSettleMs: SCREENSHOT_FOCUS_SETTLE_MS,
  screenshotRetryDelaysMs: SCREENSHOT_RETRY_DELAYS_MS,
  wait,
  waitForTabComplete,
});

function attachDebugger(tabId) {
  return browserCaptureController.attachDebugger(tabId);
}

function detachDebugger(tabId) {
  return browserCaptureController.detachDebugger(tabId);
}

function sendDebuggerCommand(tabId, method, params = {}) {
  return browserCaptureController.sendDebuggerCommand(tabId, method, params);
}

function debuggerCaptureErrorMessage(error) {
  return browserCaptureController.debuggerCaptureErrorMessage(error);
}

async function captureTabWithDebugger(tabId, options = {}) {
  return browserCaptureController.captureTabWithDebugger(tabId, options);
}

const captureImageMaintenanceController = CaptureImageMaintenanceController.create({
  alarmApi,
  captureDownloadRegistryKey: CAPTURE_DOWNLOAD_REGISTRY_KEY,
  chrome,
  defaultImageCleanupTime: DEFAULT_IMAGE_CLEANUP_TIME,
  defaultImageRetentionDays: DEFAULT_IMAGE_RETENTION_DAYS,
  imageCleanupAlarmName: IMAGE_CLEANUP_ALARM_NAME,
  imageCleanupSettingsKey: IMAGE_CLEANUP_SETTINGS_KEY,
  imageRetentionOptions: IMAGE_RETENTION_OPTIONS,
});

async function getImageCleanupSettings() {
  return captureImageMaintenanceController.getImageCleanupSettings();
}

async function saveImageCleanupSettings(input = {}) {
  return captureImageMaintenanceController.saveImageCleanupSettings(input);
}

async function getCaptureDownloadRegistry() {
  return captureImageMaintenanceController.getCaptureDownloadRegistry();
}

async function rememberCaptureDownload(record = {}) {
  return captureImageMaintenanceController.rememberCaptureDownload(record);
}

async function runImageCleanup(input = {}) {
  return captureImageMaintenanceController.runImageCleanup(input);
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
  const connectionId = BrowserSessionContext.normalizeOptionalConnectionId(input.connectionId);
  if (connectionId) {
    const containerId = String(input.containerId || input.sessionContainerId || "").trim();
    return input.primaryBinding === false && containerId
      ? `connection:${connectionId}:container:${encodeURIComponent(containerId)}`
      : `connection:${connectionId}`;
  }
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
  const accountDisplayName = String(input.accountDisplayName || "").trim();
  const connectionId = BrowserSessionContext.normalizeOptionalConnectionId(input.connectionId);
  const accountId = BrowserSessionContext.normalizeOptionalAccountId(input.accountId);
  const container = input.container && typeof input.container === "object"
    ? input.container
    : {};
  return {
    id: String(input.id || liveDashboardSourceId({ sourceType, roomName, accountName,
      connectionId, containerId: input.containerId || container.id, primaryBinding: input.primaryBinding })),
    sourceType,
    ...(connectionId ? { connectionId } : {}),
    ...(accountId ? { accountId } : {}),
    tags: normalizeLiveDashboardSourceTags(input.tags),
    bindingStatus: input.bindingStatus === "unbound" || !(input.sessionContainerId || input.containerId || container.id) ? "unbound" : "bound",
    primaryBinding: input.primaryBinding !== false,
    captureChannel: input.captureChannel || null,
    roomName,
    accountName,
    ...(accountDisplayName ? { accountDisplayName } : {}),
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
  return liveDashboardConnectionController.liveDashboardSourceFromConnection(connection);
}

function browserSessionWorkbenchError(error) {
  return liveDashboardConnectionController.browserSessionWorkbenchError(error);
}

function classifyBrowserSessionError(error) {
  return liveDashboardConnectionController.classifyBrowserSessionError(error);
}

function browserSessionErrorMessage(error) {
  return liveDashboardConnectionController.browserSessionErrorMessage(error);
}

async function requestBrowserSessionJson(path, options) {
  return liveDashboardConnectionController.requestBrowserSessionJson(path, options);
}

async function getLiveDashboardConnectionSources() {
  return liveDashboardConnectionController.getLiveDashboardConnectionSources();
}

async function getLiveDashboardDataSources() {
  return liveDashboardConnectionController.getLiveDashboardDataSources();
}

async function reserveLiveDashboardConnection(input = {}) {
  return liveDashboardConnectionController.reserveLiveDashboardConnection(input);
}

async function cancelLiveDashboardConnectionReservation(input = {}) {
  return liveDashboardConnectionController.cancelLiveDashboardConnectionReservation(input);
}

async function unbindLiveDashboardConnection(input = {}) {
  return liveDashboardConnectionController.unbindLiveDashboardConnection(input);
}

async function releaseLiveDashboardCaptureChannel(input = {}) {
  const executor = await captureChannelExecutorForCurrentSession(input);
  const submission = await liveDashboardAutoSubmissionController.getLiveDashboardSubmissionStatus({
    executorInstanceId: executor.id,
  });
  if (["submitting", "preparing_snapshot"].includes(String(submission.status || ""))) {
    throw new Error("当前数据单正在上传，请等待本次任务结束后释放采集通道");
  }
  await liveDashboardAutoSubmissionController.setLiveDashboardCapturePaused(executor, true);
  try {
    return await liveDashboardConnectionController.releaseLiveDashboardCaptureChannel(input);
  } catch (error) {
    await liveDashboardAutoSubmissionController.setLiveDashboardCapturePaused(executor, false);
    throw error;
  }
}

async function captureChannelExecutorForCurrentSession(input = {}) {
  const source = (await getLiveDashboardConnectionSources())
    .find((item) => item.id === String(input.sourceId || "") && item.bindingStatus === "bound");
  const context = await registerBrowserSessionInstallation();
  if (!source || String(source.sessionContainerId) !== String(context.containerId)) {
    throw new Error("只能在当前已绑定的账号会话中管理采集通道");
  }
  const executor = (await getCaptureLabExecutors()).find((item) =>
    Number(item.connectionId) === Number(source.connectionId) &&
    String(item.containerId || "") === String(source.sessionContainerId)
  );
  if (!executor) throw new Error("当前会话采集执行器不存在，请重新连接当前页");
  return executor;
}

async function resumeLiveDashboardCaptureChannel(input = {}) {
  const executor = await captureChannelExecutorForCurrentSession(input);
  await liveDashboardAutoSubmissionController.setLiveDashboardCapturePaused(executor, false);
  return { status: "resumed", sources: await getLiveDashboardConnectionSources() };
}

async function deleteLiveDashboardConnection(input = {}) {
  return liveDashboardConnectionController.deleteLiveDashboardConnection(input);
}

async function syncLiveDashboardConnectionPage(source = {}, pageUrl) {
  return liveDashboardConnectionController.syncLiveDashboardConnectionPage(source, pageUrl);
}

async function saveLiveDashboardDataSource(input = {}) {
  return liveDashboardConnectionController.saveLiveDashboardDataSource(input);
}
const liveDashboardBridgeController = LiveDashboardBridgeController.create({
  bridgeStateKey: LIVE_DASHBOARD_BRIDGE_STATE_KEY,
  bridgeUploadIntervalMs: LIVE_DASHBOARD_BRIDGE_UPLOAD_INTERVAL_MS,
  captureProfile,
  chrome,
  getCaptureLabExecutors,
  normalizeCaptureLabExecutor,
  saveCaptureLabExecutors,
  uploadLabRun,
});

async function getLiveDashboardBridgeStates() {
  return liveDashboardBridgeController.getLiveDashboardBridgeStates();
}

function liveDashboardBridgeContextKey(snapshot = {}, sender = {}) {
  return liveDashboardBridgeController.liveDashboardBridgeContextKey(snapshot, sender);
}

async function saveLiveDashboardBridgeState(contextKey, state) {
  return liveDashboardBridgeController.saveLiveDashboardBridgeState(contextKey, state);
}

function liveDashboardStateForTab(states, input = {}) {
  return liveDashboardBridgeController.liveDashboardStateForTab(states, input);
}

function liveDashboardBridgeUploadPayload(snapshot, contextKey, sender) {
  return liveDashboardBridgeController.liveDashboardBridgeUploadPayload(snapshot, contextKey, sender);
}

function liveDashboardProfileIdForSnapshot(snapshot = {}) {
  return liveDashboardBridgeController.liveDashboardProfileIdForSnapshot(snapshot);
}

function liveDashboardSourceTypeForProfile(profileId) {
  return liveDashboardBridgeController.liveDashboardSourceTypeForProfile(profileId);
}

function liveDashboardExecutorMatchesPage(executor = {}, pageUrl = "") {
  return liveDashboardBridgeController.liveDashboardExecutorMatchesPage(executor, pageUrl);
}

async function syncLiveDashboardExecutorRuntimeTarget(executor = {}, sender = {}, pageUrl = "") {
  return liveDashboardBridgeController.syncLiveDashboardExecutorRuntimeTarget(executor, sender, pageUrl);
}

async function syncLiveDashboardBridgeState(input = {}, sender = {}) {
  return liveDashboardBridgeController.syncLiveDashboardBridgeState(input, sender);
}

async function getLiveDashboardBridgeState(input = {}) {
  return liveDashboardBridgeController.getLiveDashboardBridgeState(input);
}

function liveDashboardStateForExecutor(states = {}, executor = {}) {
  return liveDashboardBridgeController.liveDashboardStateForExecutor(states, executor);
}

const liveDashboardAutoSubmissionController = LiveDashboardAutoSubmissionController.create({
  chrome,
  LiveDashboardSubmission,
  autoFollowProfileIds: AUTO_FOLLOW_PROFILE_IDS,
  autoUploadPoliciesKey: LIVE_DASHBOARD_AUTO_UPLOAD_POLICIES_KEY,
  autoUploadSchemaVersion: LIVE_DASHBOARD_AUTO_UPLOAD_SCHEMA_VERSION,
  autoUploadRecordsKey: LIVE_DASHBOARD_AUTO_UPLOAD_RECORDS_V2_KEY,
  autoUploadRecordsSchemaVersion: LIVE_DASHBOARD_AUTO_UPLOAD_RECORDS_SCHEMA_VERSION,
  submissionsKey: LIVE_DASHBOARD_SUBMISSIONS_KEY,
  submissionAttemptsKey: LIVE_DASHBOARD_SUBMISSION_ATTEMPTS_KEY,
  finalizeLastRunKey: LIVE_DASHBOARD_FINALIZE_LAST_RUN_KEY,
  finalizeAlarmName: LIVE_DASHBOARD_FINALIZE_ALARM_NAME,
  finalizePeriodMinutes: LIVE_DASHBOARD_FINALIZE_PERIOD_MINUTES,
  getCaptureLabExecutors,
  listRecentDataSheetsForScope,
  pluginSheetAccess,
  getLiveDashboardBridgeStates,
  findLiveDashboardState: liveDashboardStateForExecutor,
  captureExecutorQueueState,
  getLiveDashboardDataSources,
  liveDashboardSourceTypeForProfile,
  claimLiveDashboardConnection,
  classifyBrowserSessionError,
  browserSessionErrorMessage,
  requestJson,
  browserExtensionVersion,
  errorWithFailureNode,
  listTodayScheduleEntries,
  resolveCaptureLabTab,
  captureLabResolutionError,
  persistCaptureRuntimeTarget,
  refreshCaptureTab,
  ensureContentScript,
  sendTabMessage,
  alarmApi,
  registerBrowserSessionInstallation,
  requestBrowserSessionJson,
});

async function safelyRecordBrowserSessionUploadAttempt(input = {}) {
  return liveDashboardAutoSubmissionController.safelyRecordUploadAttempt(input);
}

async function saveLiveDashboardAutoUploadPolicy(input = {}) {
  return liveDashboardAutoSubmissionController.saveLiveDashboardAutoUploadPolicy(input);
}

async function getLiveDashboardSubmissionStatus(input = {}) {
  return liveDashboardAutoSubmissionController.getLiveDashboardSubmissionStatus(input);
}

async function retryLiveDashboardAutoUpload(input = {}) {
  return liveDashboardAutoSubmissionController.retryLiveDashboardAutoUpload(input);
}

async function submitCurrentLiveDashboard(input = {}) {
  return liveDashboardAutoSubmissionController.submitCurrentLiveDashboard(input);
}

async function executeLiveDashboardFinalizeRun() {
  return liveDashboardAutoSubmissionController.executeLiveDashboardFinalizeRun();
}

async function restoreLiveDashboardFinalizeAlarm() {
  return liveDashboardAutoSubmissionController.restoreLiveDashboardFinalizeAlarm();
}

async function getImageCleanupStatus() {
  return captureImageMaintenanceController.getImageCleanupStatus();
}

async function restoreImageCleanupAlarm() {
  return captureImageMaintenanceController.restoreImageCleanupAlarm();
}

const capturePageController = CapturePageController.create({
  ensureContentScriptInjected: contentScriptInjection.ensure,
  chrome,
  autoFollowProfileIds: AUTO_FOLLOW_PROFILE_IDS,
  contentScriptFiles: CONTENT_SCRIPT_FILES,
  defaultCaptureIntervalMs: DEFAULT_CAPTURE_LAB_INTERVAL_MS,
  defaultCaptureProfileId: DEFAULT_CAPTURE_PROFILE_ID,
  heavyCaptureExecutorGapMs: HEAVY_CAPTURE_EXECUTOR_GAP_MS,
  heavyCaptureTabSettleMs: HEAVY_CAPTURE_TAB_SETTLE_MS,
  captureTabSettleMs: CAPTURE_TAB_SETTLE_MS,
  pageInjectTimeoutMs: PAGE_INJECT_TIMEOUT_MS,
  pageStateTimeoutMs: PAGE_STATE_TIMEOUT_MS,
  assertCaptureScope,
  captureProfile,
  captureProfileSummary,
  captureScreenshotScope,
  captureTabWithDebugger,
  getCaptureLabExecutors,
  isAutoFollowProfile,
  isBuyinUrl,
  isReceiverMissingError,
  isSupportedCaptureUrl,
  normalizeCaptureLabExecutor,
  persistCaptureRuntimeTarget,
  rememberCaptureDownload,
  resolveCaptureLabTab,
  sanitizeFilenamePart,
  saveCaptureLabExecutors,
  setActiveCaptureExecutorStep,
  structuredCaptureFilename,
  uploadLabRun,
  wait,
  withTimeout,
});

function downloadDataUrl(input) {
  return capturePageController.downloadDataUrl(input);
}

async function captureScreenshotToLocal(sender, input = {}) {
  return capturePageController.captureScreenshotToLocal(sender, input);
}

async function sendTabMessage(tabId, message) {
  return capturePageController.sendTabMessage(tabId, message);
}

async function waitForTabComplete(tabId, timeoutMs = 15 * 1000) {
  return capturePageController.waitForTabComplete(tabId, timeoutMs);
}

function captureExecutorGapMs(profileId) {
  return capturePageController.captureExecutorGapMs(profileId);
}

async function refreshCaptureTab(tab, config = {}) {
  return capturePageController.refreshCaptureTab(tab, config);
}

async function ensureBuyinContentScript(tab) {
  return capturePageController.ensureBuyinContentScript(tab);
}

async function ensureContentScript(tab, config = {}) {
  return capturePageController.ensureContentScript(tab, config);
}

async function getCaptureLabPageState(config = null) {
  return capturePageController.getCaptureLabPageState(config);
}

async function runScheduledCaptureLabExecutor(config) {
  return capturePageController.runScheduledCaptureLabExecutor(config);
}

async function runCaptureLabExecutorOnce(input = {}) {
  return capturePageController.runCaptureLabExecutorOnce(input);
}
const competitorCollectionController = CompetitorCollectionController.create({
  chrome,
  alarmApi,
  attachDebugger,
  buyinCompetitorDefaultPage: BUYIN_COMPETITOR_DEFAULT_PAGE,
  captureExecutorQueueState,
  competitorAlarmName: COMPETITOR_ALARM_NAME,
  competitorBackfillBatchLimit: COMPETITOR_BACKFILL_BATCH_LIMIT,
  competitorCdpSettleMs: COMPETITOR_CDP_SETTLE_MS,
  competitorScheduleKey: COMPETITOR_SCHEDULE_KEY,
  debuggerCaptureErrorMessage,
  defaultCompetitorScheduleTime: DEFAULT_COMPETITOR_SCHEDULE_TIME,
  detachDebugger,
  ensureBuyinContentScript,
  findBuyinTab,
  getCaptureLabPageState,
  requestJson,
  requireAlarmApi,
  sendDebuggerCommand,
  sendTabMessage,
  updateActiveCaptureExecutorJob,
  wait,
  waitForTabComplete,
});

async function captureLabExecutorsWithPageState(executors = []) {
  return competitorCollectionController.captureLabExecutorsWithPageState(executors);
}

async function competitorStatus() {
  return competitorCollectionController.competitorStatus();
}

async function runScheduledCompetitorBackfill(input = {}) {
  return competitorCollectionController.runScheduledCompetitorBackfill(input);
}

async function competitorScheduleStatus() {
  return competitorCollectionController.competitorScheduleStatus();
}

async function startCompetitorSchedule(input = {}) {
  return competitorCollectionController.startCompetitorSchedule(input);
}

async function stopCompetitorSchedule() {
  return competitorCollectionController.stopCompetitorSchedule();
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
// 控制器只通过显式依赖访问 storage 与下载器，避免在新经典脚本里读取隐式全局。
const liveCommentController = LiveCommentController.create({
  store: LiveCommentStore,
  storage: chrome.storage.local,
  downloadDataUrl,
});

const backgroundMessageDispatcher = BackgroundDispatcher.create({
  onError: (error) => ({
    ok: false,
    error: error.message || "插件后台处理失败",
    ...(error.code ? { errorCode: error.code } : {}),
  }),
});

backgroundMessageDispatcher.registerMany({
  LIVE_COMMENT_BATCH: async (message) => ({
    ok: true,
    data: await liveCommentController.appendBatch(message.payload || {}),
  }),
  LIVE_COMMENT_START: async () => ({ ok: true, data: await liveCommentController.start() }),
  LIVE_COMMENT_STOP: async () => ({ ok: true, data: await liveCommentController.stop() }),
  LIVE_COMMENT_STATUS: async () => ({
    ok: true,
    data: liveCommentController.status(await liveCommentController.readSession()),
  }),
  LIVE_COMMENT_EXPORT: async (message) => ({
    ok: true,
    data: await liveCommentController.exportComments(message.payload || {}),
  }),
  LIVE_COMMENT_CLEAR: async () => ({ ok: true, data: await liveCommentController.clear() }),
});

const competitorCollectionMigratedResponse = () => ({
  ok: false,
  error: "同行采集已迁移到采集终端，请在工作台的采集管理中发起任务。",
  errorCode: "competitor_collection_migrated",
});

for (const type of LEGACY_COMPETITOR_MESSAGE_TYPES) {
  backgroundMessageDispatcher.register(type, async () => competitorCollectionMigratedResponse());
}

function dispatchData(resolve) {
  return async (message, sender) => ({
    ok: true,
    data: await resolve(message.payload || {}, sender, message),
  });
}

backgroundMessageDispatcher.registerMany({
  EXECUTOR_REGISTER: async (message) => ({
    ok: true,
    executor: await registerExecutor(message.payload || {}),
  }),
  LIVE_DASHBOARD_PAGE_RELOAD: async (_message, sender) => {
    const tabId = Number(sender.tab?.id);
    if (!Number.isInteger(tabId)) {
      throw new Error("没有找到当前直播大屏页面");
    }
    await chrome.tabs.reload(tabId);
    return { ok: true };
  },
  LIVE_DASHBOARD_SCHEDULES_GET: dispatchData(() => listTodayScheduleEntries()),
  LIVE_DASHBOARD_DATA_SHEETS_GET: dispatchData((payload) => listRecentDataSheetsForScope(payload)),
  LIVE_DASHBOARD_SUBMISSION_GET: dispatchData((payload) => getLiveDashboardSubmissionStatus(payload)),
  LIVE_DASHBOARD_AUTO_UPLOAD_POLICY_SAVE: async (message) => {
    const payload = message.payload || {};
    const saved = await saveLiveDashboardAutoUploadPolicy(payload);
    return {
      ok: true,
      data: await getLiveDashboardSubmissionStatus({
        executorInstanceId: payload.executorInstanceId || "",
        policy: saved,
      }),
    };
  },
  LIVE_DASHBOARD_AUTO_UPLOAD_RETRY_NOW: async (message) => {
    const payload = message.payload || {};
    return {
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
    };
  },
  LIVE_DASHBOARD_SUBMIT_NOW: async (message) => {
    const payload = message.payload || {};
    return {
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
    };
  },
  LIVE_DASHBOARD_SOURCES_GET: dispatchData(() => getLiveDashboardDataSources()),
  LIVE_DASHBOARD_SOURCE_RESERVE: dispatchData((payload) => reserveLiveDashboardConnection(payload)),
  LIVE_DASHBOARD_SOURCE_SAVE: dispatchData((payload) => saveLiveDashboardDataSource(payload)),
  LIVE_DASHBOARD_CONNECTION_PAGE_SYNC: dispatchData((payload) =>
    syncLiveDashboardConnectionPage(payload.source || {}, payload.pageUrl)
  ),
  LIVE_DASHBOARD_STATE_SYNC: dispatchData((payload, sender) =>
    syncLiveDashboardBridgeState(payload, sender)
  ),
  LIVE_DASHBOARD_STATE_GET: dispatchData((payload) => getLiveDashboardBridgeState(payload)),
  EXECUTOR_STATUS: async () => {
    const captureLabExecutors = await ensureCaptureLabAlarm();
    const captureLabExecutorStates = await captureLabExecutorsWithPageState(captureLabExecutors);
    const { rooms: scheduleRooms, accounts: liveAccounts } = await loadBindingCatalog();
    const captureLabSchedule =
      captureLabExecutorStates.find((executor) => executor.enabled) ||
      captureLabExecutorStates[0] ||
      null;
    return {
      ok: true,
      executor: await getExecutor(),
      baseUrl: await getBaseUrl(),
      captureProfiles: Object.values(CAPTURE_PAGE_PROFILES).map(captureProfileSummary),
      scheduleRooms,
      liveAccounts,
      captureLabExecutors: captureLabExecutorStates,
      captureLabSchedule,
      captureLabPageState: captureLabSchedule?.pageState || null,
      captureExecutorQueue: captureExecutorQueueState(),
      imageCleanup: await getImageCleanupStatus(),
    };
  },
  WORKBENCH_SETTINGS_SAVE: dispatchData((payload) => saveWorkbenchSettings(payload)),
  EXECUTOR_CLEAR: async () => {
    await clearExecutor();
    return { ok: true };
  },
  EXECUTOR_HEARTBEAT: async (message) => ({
    ok: true,
    executor: await heartbeat(message.payload || {}),
  }),
  EXECUTOR_CLAIM_TASK: async (message) => ({
    ok: true,
    task: await claimTask(message.payload || {}),
  }),
  EXECUTOR_UPLOAD_TASK: dispatchData((payload) => uploadTask(payload)),
  EXECUTOR_FAIL_TASK: dispatchData((payload) => failTask(payload)),
  CAPTURE_LAB_UPLOAD: dispatchData((payload) => uploadLabRun(payload)),
  FORMAL_CAPTURE_UPLOAD: dispatchData((payload) => uploadFormalCapture(payload)),
  CAPTURE_SCREENSHOT_DOWNLOAD: dispatchData((payload, sender) =>
    captureScreenshotWithQueue(sender, payload)
  ),
  CAPTURE_LAB_REGISTER: dispatchData((payload) => registerCaptureLabExecutor(payload)),
  CAPTURE_LAB_START: dispatchData((payload) => startCaptureLabSchedule(payload)),
  CAPTURE_LAB_TOGGLE: dispatchData((payload) => toggleCaptureLabSchedule(payload)),
  CAPTURE_LAB_REIDENTIFY: dispatchData((payload) => reidentifyCaptureLabExecutor(payload)),
  CAPTURE_LAB_RUN_EXECUTOR_ONCE: async (message) => {
    const payload = message.payload || {};
    return {
      ok: true,
      data: await enqueueCaptureExecutorJob(
        "manual-capture",
        () => runCaptureLabExecutorOnce(payload),
        { triggerType: "manual", executorInstanceId: payload.instanceId || "" }
      ),
    };
  },
  CAPTURE_LAB_STOP: dispatchData((payload) => stopCaptureLabSchedule(payload)),
  CAPTURE_IMAGE_CLEANUP_STATUS: dispatchData(() => getImageCleanupStatus()),
  CAPTURE_IMAGE_CLEANUP_SAVE: async (message) => {
    const settings = await saveImageCleanupSettings(message.payload || {});
    await restoreImageCleanupAlarm();
    return { ok: true, data: settings };
  },
  CAPTURE_IMAGE_CLEANUP_RUN: dispatchData(() => runImageCleanup({ force: true })),
});

backgroundMessageDispatcher.registerMany({
  BROWSER_SESSION_LAUNCHER_STATUS: dispatchData(() => getBrowserSessionLauncherStatus()),
  BROWSER_SESSION_DEVICE_STATUS: dispatchData(() => getBrowserSessionDeviceStatus()),
  BROWSER_SESSION_ENSURE_REGISTRATION: async () => {
    try {
      await registerBrowserSessionInstallation();
      return { ok: true, data: await getBrowserSessionDeviceStatus() };
    } catch (error) {
      return { ok: false, error: error.message || "设备登记失败" };
    }
  },
  BROWSER_SESSION_CONTAINER_CREATE: dispatchData((payload) =>
    createIsolatedBrowserSessionContainer(payload)
  ),
  BROWSER_SESSION_CONTAINER_OPEN: dispatchData((payload) => openBrowserSessionContainer(payload)),
  BROWSER_SESSION_CONTAINER_RENAME: dispatchData((payload) =>
    renameBrowserSessionContainer(payload)
  ),
  BROWSER_SESSION_CONTAINER_BEGIN_PAIRING: dispatchData((payload) =>
    beginBrowserSessionContainerPairing(payload)
  ),
  BROWSER_SESSION_BINDING_STATUS: dispatchData((payload) =>
    getBrowserSessionBindingWizardStatus(payload)
  ),
  BROWSER_SESSION_BINDING_RETRY: dispatchData((payload) => retryBrowserSessionBinding(payload)),
  BROWSER_SESSION_BINDING_OPEN: dispatchData((payload) => openBrowserSessionBinding(payload)),
  BROWSER_SESSION_BINDING_CANCEL: dispatchData((payload) => cancelBrowserSessionBinding(payload)),
  BROWSER_SESSION_CONTAINER_USE: dispatchData((payload) => useBrowserSessionContainer(payload)),
  BROWSER_SESSION_CONTAINER_DELETE: dispatchData((payload) =>
    deleteBrowserSessionContainer(payload)
  ),
  BROWSER_SESSION_CONTAINER_CLEAR_CACHE: dispatchData((payload) =>
    clearBrowserSessionContainerCache(payload)
  ),
  BROWSER_SESSION_PAIRING_PAGE_DETECTED: dispatchData((payload, sender) =>
    completeBrowserSessionPairing(payload, sender)
  ),
  BROWSER_SESSION_CONNECTIONS_GET: dispatchData(() => getLiveDashboardConnectionSources()),
  BROWSER_SESSION_CONNECTION_OPEN: dispatchData((payload) => openLiveDashboardConnection(payload)),
  LIVE_DASHBOARD_CONNECTION_REBIND: dispatchData((payload) =>
    rebindLiveDashboardConnection(payload)
  ),
  BROWSER_SESSION_CONNECTION_UNBIND: dispatchData((payload) =>
    unbindLiveDashboardConnection(payload)
  ),
  BROWSER_SESSION_CAPTURE_CHANNEL_RELEASE: dispatchData((payload) =>
    releaseLiveDashboardCaptureChannel(payload)
  ),
  BROWSER_SESSION_CAPTURE_CHANNEL_RESUME: dispatchData((payload) =>
    resumeLiveDashboardCaptureChannel(payload)
  ),
  BROWSER_SESSION_CONNECTION_DELETE: dispatchData((payload) =>
    deleteLiveDashboardConnection(payload)
  ),
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) =>
  backgroundMessageDispatcher.handle(
    message,
    sender,
    sendResponse,
    handleLegacyBackgroundMessage
  )
);

function handleLegacyBackgroundMessage(message, _sender, sendResponse) {
  if (!message?.type) return false;
  sendResponse({ ok: false, error: `未知消息类型: ${String(message.type)}` });
  return true;
}
