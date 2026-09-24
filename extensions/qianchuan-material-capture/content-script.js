// manifest 是唯一版本源；页面初始化、心跳和后台探测不得各自维护版本常量。
(function initializeContentScript() {
const BROWSER_EXTENSION_VERSION = chrome.runtime.getManifest().version;
const initializationKey = "__jarvisContentScriptInitialization";
const previousInitialization = globalThis[initializationKey];
if (previousInitialization) {
  if (previousInitialization.version === BROWSER_EXTENSION_VERSION
    && previousInitialization.status === "ready" && chrome.runtime?.id) return;
  throw new Error("CONTENT_SCRIPT_REFRESH_REQUIRED");
}
const initialization = { version: BROWSER_EXTENSION_VERSION, status: "initializing" };
globalThis[initializationKey] = initialization;
const initializationCleanup = [];
function registerPageListener(target, type, listener, options) {
  target.addEventListener(type, listener, options);
  initializationCleanup.push(() => target.removeEventListener(type, listener, options));
}
try {

const BindingWizardStateApi = globalThis.BrowserSessionBindingWizardState;
const BindingWizardViewApi = globalThis.BrowserSessionBindingWizardView;
const ContentPageStateApi = globalThis.ContentPageState;
const CaptureLabPageAdapterApi = globalThis.CaptureLabPageAdapter;
const LiveDashboardPageAdapterApi = globalThis.LiveDashboardPageAdapter;
const CompassCompetitorPageAdapterApi = globalThis.CompassCompetitorPageAdapter;
const BuyinSearchPageAdapterApi = globalThis.BuyinSearchPageAdapter;
const BuyinProfilePageAdapterApi = globalThis.BuyinProfilePageAdapter;
const BuyinCandidatePageAdapterApi = globalThis.BuyinCandidatePageAdapter;
const BuyinCaptureCoordinatorApi = globalThis.BuyinCaptureCoordinator;
const CompetitorCategoryPageAdapterApi = globalThis.CompetitorCategoryPageAdapter;
const CompetitorPageMessageControllerApi = globalThis.CompetitorPageMessageController;
const contentPageState = ContentPageStateApi.create({ document, location, URL });
const LIVE_DASHBOARD_BINDING_WIZARD_STORAGE_KEY = "liveDashboardBindingWizard";
const LIVE_DASHBOARD_SELECTED_SOURCE_STORAGE_KEY = "liveDashboardSelectedSource";
const LIVE_DASHBOARD_BINDING_WIZARD_POLL_MS = 2 * 1000;
const LIVE_DASHBOARD_BINDING_WIZARD_TIMEOUT_MS = 10 * 60 * 1000;
const TAB_LABELS = {
  live_room: ["直播间画面", "直播间"],
  video: ["视频"],
  aigc: ["AIGC"],
};

const BUYIN_COMPETITOR_DEFAULT_PAGE =
  "https://buyin.jinritemai.com/dashboard/servicehall/daren-square?previous_page_name=3&previous_page_type=4";
const BUYIN_TARGET_METRICS = [
  "viewer",
  "viewer_peak",
  "exposed_num",
  "average_online_number",
  "transaction_num",
];
const BUYIN_METRIC_VALUES = [
  "viewer",
  "viewer_peak",
  "exposed_num",
  "average_online_number",
  "transaction_num",
  "goods_main_cate",
  "main_price",
  "live_sale_settle",
  "average_watching_time",
  "live_gpm_settle",
  "engagement_sum",
];
const DASHBOARD_BRIDGE_SOURCE = "table-extraction-dashboard";
const EXTENSION_BRIDGE_SOURCE = "page-capture-extension";

const HEARTBEAT_INTERVAL_MS = 60 * 1000;
const AUTO_CAPTURE_INTERVAL_MS = 60 * 60 * 1000;
const OPTIONAL_MATERIAL_TABS = new Set(["aigc"]);
const MATERIAL_TABLE_STABLE_ATTEMPTS = 18;
const MATERIAL_TABLE_STABLE_INTERVAL_MS = 700;
const BUYIN_SCENE_TABLE_MAX_PAGES = 20;
const COMPASS_CATEGORY_CAPABILITY_ATTEMPTS = 10;
const COMPASS_CATEGORY_CAPABILITY_RETRY_MS = 1000;
const LIVE_DASHBOARD_BRIDGE_INTERVAL_MS = 30 * 1000;
const LIVE_DASHBOARD_STATUS_REFRESH_INTERVAL_MS = 60 * 1000;
const LIVE_DASHBOARD_AUTO_UPLOAD_REFRESH_INTERVAL_MS = 30 * 1000;
const LIVE_DASHBOARD_AUTO_UPLOAD_ACTIVE_REFRESH_INTERVAL_MS = 5 * 1000;
const LIVE_DASHBOARD_BRIDGE_DEBOUNCE_MS = 1200;
const LIVE_DASHBOARD_BASE_INFO_EVENT = "qianchuan-live-base-info";
const QIANCHUAN_DASHBOARD_NETWORK_EVENT = "qianchuan-dashboard-network";
const COMPASS_IDENTITY_LOOKUP_REQUEST_EVENT = "compass-identity-lookup-request";
const COMPASS_IDENTITY_LOOKUP_RESPONSE_EVENT = "compass-identity-lookup-response";
const COMPASS_IDENTITY_LOOKUP_REQUEST_ATTRIBUTE = "data-compass-identity-lookup-request";
const COMPASS_IDENTITY_LOOKUP_RESPONSE_ATTRIBUTE = "data-compass-identity-lookup-response";
const BUYIN_IDENTITY_LOOKUP_REQUEST_EVENT = "buyin-identity-lookup-request";
const BUYIN_IDENTITY_LOOKUP_RESPONSE_EVENT = "buyin-identity-lookup-response";
const BUYIN_IDENTITY_LOOKUP_REQUEST_ATTRIBUTE = "data-buyin-identity-lookup-request";
const BUYIN_IDENTITY_LOOKUP_RESPONSE_ATTRIBUTE = "data-buyin-identity-lookup-response";
let liveDashboardBridgeTimer = null;
let liveDashboardBridgeObserver = null;
let liveDashboardBridgeDebounce = null;
let liveDashboardBridgeSnapshot = null;
let liveDashboardDrawer = null;
let liveDashboardSessionRefreshTimer = null;
let liveDashboardStatusRefreshTimer = null;
let liveDashboardAutoUploadRefreshTimer = null;
let liveDashboardBindingRequestVersion = 0;
let liveDashboardSelectedSourceRestored = false;
let liveDashboardBindingState = {
  rooms: [],
  accounts: [],
  schedules: [],
  submission: null,
  manualDataSheets: [],
  selectedManualDataSheetId: "",
  executors: [],
  sources: [],
  launcher: { available: false, context: {}, containers: [] },
  currentExecutor: null,
  selectedSourceId: "",
  rebindRequiredSourceId: "",
  error: "",
};
let liveDashboardBindingWizard = {
  containerId: "",
  sessionLabel: "",
  sourceType: "",
  roomName: "",
  accountName: "",
  accountId: null,
  connectionId: null,
  reservationToken: "",
  startedAt: 0,
  facts: null,
  view: null,
  loading: false,
  error: "",
  pollTimer: null,
};
let liveDashboardSourceDraft = {
  id: "",
  sourceType: "compass",
  roomName: "",
  accountName: "",
  accountId: null,
  sessionMode: "current",
  sessionContainerId: "",
  sessionLabel: "",
};

const MATERIAL_COLUMNS = {
  video: {
    materialInfo: 0,
    reviewStatus: 2,
    materialSuggestion: 3,
    tags: 4,
    legacyVideoData: 5,
    chaseStatus: 6,
    videoType: 7,
    createdAt: 8,
    impressions: 9,
    clicks: 10,
    clickRate: 11,
    conversionRate: 12,
    orders: 13,
    revenue: 14,
    revenueShare: 15,
    spend: 16,
    spendShare: 17,
    baseSpend: 18,
    payRoi: 19,
    costPerOrder: 20,
    actualPayAmount: 21,
    cpm: 22,
    clickCost: 23,
    netRoi: 29,
    netRevenue: 30,
    netOrders: 31,
    netCostPerOrder: 32,
    netSettlementRate: 33,
    oneHourRefundRate: 34,
  },
  live_room: {
    materialInfo: 0,
    impressions: 2,
    clicks: 3,
    clickRate: 4,
    conversionRate: 5,
    orders: 6,
    revenue: 7,
    revenueShare: 8,
    spend: 9,
    spendShare: 10,
    baseSpend: 11,
    costPerOrder: 12,
    actualPayAmount: 13,
    cpm: 14,
    clickCost: 15,
    netRoi: 21,
    netRevenue: 22,
    netOrders: 23,
    netCostPerOrder: 24,
    netSettlementRate: 25,
    oneHourRefundRate: 26,
    newFans: 27,
    comments: 28,
    likes: 29,
  },
  aigc: {
    materialInfo: 1,
    createdAt: 2,
    impressions: 3,
    clicks: 4,
    clickRate: 5,
    conversionRate: 6,
    orders: 7,
    revenue: 8,
    revenueShare: 9,
    spend: 10,
    spendShare: 11,
    baseSpend: 12,
    payRoi: 13,
    costPerOrder: 14,
    actualPayAmount: 15,
    cpm: 16,
    clickCost: 17,
    netRoi: 23,
    netRevenue: 24,
    netOrders: 25,
    netCostPerOrder: 26,
    netSettlementRate: 27,
    oneHourRefundRate: 28,
  },
};

const DEFAULT_MATERIAL_COLUMNS = MATERIAL_COLUMNS.video;

let captureRunning = false;
let lastCompletedTaskId = null;
let labRunning = false;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const captureLabPageAdapter = CaptureLabPageAdapterApi.create({
  document,
  window,
  wait,
  isQianchuanDashboardPage,
  tabLabels: TAB_LABELS,
  materialColumns: MATERIAL_COLUMNS,
  defaultMaterialColumns: DEFAULT_MATERIAL_COLUMNS,
  optionalMaterialTabs: OPTIONAL_MATERIAL_TABS,
  materialTableStableAttempts: MATERIAL_TABLE_STABLE_ATTEMPTS,
  materialTableStableIntervalMs: MATERIAL_TABLE_STABLE_INTERVAL_MS,
});

const liveDashboardPageAdapter = LiveDashboardPageAdapterApi.create({
  document,
  location,
  globalObject: globalThis,
  wait,
  sendRuntimeMessage,
  isQianchuanDashboardPage,
  isCompassLiveDashboardPage,
  liveDashboardDataScope,
  renderLiveDashboardDrawer,
  enterDashboardFullscreen,
  getBridgeSnapshot: () => liveDashboardBridgeSnapshot,
  setBridgeSnapshot: (snapshot) => { liveDashboardBridgeSnapshot = snapshot; },
  getBridgeDebounce: () => liveDashboardBridgeDebounce,
  setBridgeDebounce: (timer) => { liveDashboardBridgeDebounce = timer; },
  bridgeDebounceMs: LIVE_DASHBOARD_BRIDGE_DEBOUNCE_MS,
});

const compassCompetitorPageAdapter = CompassCompetitorPageAdapterApi.create({
  document,
  location,
  KeyboardEvent,
  wait,
  normalizeInlineText,
  cellText,
  setNativeInputValue,
  waitForInputValueSettled,
  clickElement,
  imageUrlFromElement,
  isCompassCompetitorRankPage,
  compassDomDiagnostic,
  requestCompassIdentityCandidatesFromMainWorld,
});

const buyinSearchPageAdapter = BuyinSearchPageAdapterApi.create({
  document,
  location,
  wait,
  normalizeInlineText,
  isVisible,
  findTextAction,
  setNativeInputValue,
  waitForInputValueSettled,
  dispatchKeyboardEnter,
  clickElement,
  collectBuyinDarenList,
});

const buyinCandidatePageAdapter = BuyinCandidatePageAdapterApi.create({
  document,
  normalizeInlineText,
  normalizeImageUrl,
  isUsableImageUrl,
  imageUrlFromElement,
  buyinProfileUrl,
});

const buyinProfilePageAdapter = BuyinProfilePageAdapterApi.create({
  document,
  location,
  URL,
  wait,
  normalizeInlineText,
  isVisible,
  closestClickable,
  clickElement,
  collectBuyinProfileAvatar,
  extensionVersion: BROWSER_EXTENSION_VERSION,
  buyinMetricValues: BUYIN_METRIC_VALUES,
  buyinTargetMetrics: BUYIN_TARGET_METRICS,
  buyinSceneTableMaxPages: BUYIN_SCENE_TABLE_MAX_PAGES,
});

const buyinCaptureCoordinator = BuyinCaptureCoordinatorApi.create({
  document,
  location,
  normalizeInlineText,
  runBuyinSearch,
  requestBuyinIdentityCandidatesFromMainWorld,
  collectBuyinDarenList,
  collectBuyinProfileDetail,
  isBuyinPage,
  isBuyinLoginPage,
  isBuyinAccessDenied,
  isBuyinWorkbenchMismatch,
  isBuyinDarenProfilePage,
  isBuyinDarenSquarePage,
  extensionVersion: BROWSER_EXTENSION_VERSION,
});

const competitorPageMessageController = CompetitorPageMessageControllerApi.create({
  document, location, isBuyinPage, isBuyinDarenSquarePage, isBuyinDarenProfilePage,
  isBuyinLoginPage, isBuyinAccessDenied, isBuyinWorkbenchMismatch,
  isCompassCompetitorRankPage, isCompassLoginPage, collectBuyinCategoryCatalog,
  collectCompassCategoryCapability, collectDoudianAccountIdentity, captureCollectorTask,
  collectorTaskTarget, openCompassCompetitorDetail, collectCompassIdentityCandidates,
  openCompassIdentityCandidate, captureBuyinCompetitor,
  readBuyinProfileMetadata: (expectedPageUid, requireAvatar) => buyinProfilePageAdapter.readProfileMetadata(expectedPageUid, requireAvatar),
  hasProfileMetadataReader: () => typeof buyinProfilePageAdapter.readProfileMetadata === "function"
    && typeof globalThis.CompetitorProfileUrl?.parsePersistentProfileUrl === "function",
});

function normalizeRuntimeMessageError(error) {
  const message = String(error?.message || error || "插件消息处理失败");
  return new Error(
    message.includes("Extension context invalidated")
      ? "浏览器插件刚重载，请刷新当前页面后重试。"
      : message
  );
}

function sendRuntimeMessage(message) {
  return new Promise((resolve, reject) => {
    try {
      chrome.runtime.sendMessage(message, (response) => {
        if (chrome.runtime.lastError) {
          reject(normalizeRuntimeMessageError(chrome.runtime.lastError));
          return;
        }
        if (!response?.ok) {
          reject(new Error(response?.error || "插件消息处理失败"));
          return;
        }
        resolve(response);
      });
    } catch (error) {
      reject(normalizeRuntimeMessageError(error));
    }
  });
}

function isQianchuanCapturePage() {
  return contentPageState.isQianchuanCapturePage();
}

function isQianchuanMaterialPage() {
  return contentPageState.isQianchuanMaterialPage();
}

function isQianchuanDashboardPage() {
  return contentPageState.isQianchuanDashboardPage();
}

function isCompassLiveDashboardPage() {
  return contentPageState.isCompassLiveDashboardPage();
}

function isShopBusinessPage() {
  return contentPageState.isShopBusinessPage();
}

function isLiveDashboardRuntimePage(sourceType, pageUrl = location.href) {
  return contentPageState.isLiveDashboardRuntimePage(sourceType, pageUrl);
}

function isManagedDataConnectionPage() {
  return contentPageState.isManagedDataConnectionPage();
}

function captureContextSnapshot(expected = {}) {
  return contentPageState.captureContextSnapshot(expected);
}

function isBuyinPage() {
  return contentPageState.isBuyinPage();
}

function isBuyinDarenSquarePage() {
  return contentPageState.isBuyinDarenSquarePage();
}

function isBuyinDarenProfilePage() {
  return contentPageState.isBuyinDarenProfilePage();
}

function isCompassPage() {
  return contentPageState.isCompassPage();
}

function isCompassCompetitorRankPage() {
  return contentPageState.isCompassCompetitorRankPage();
}

function isCompassLoginPage() {
  return contentPageState.isCompassLoginPage();
}

const CATEGORY_PATH_SEPARATOR = "__RC_CASCADER_SPLIT__";
// 精选联盟真实完整目录已超过 7,600 节点；10,000 是异常保护，不能截断
// 正常平台目录，否则后续罗盘叶子无法与完整目录正确关联。
const CATEGORY_CATALOG_MAX_NODES = 10000;
const BUYIN_CATEGORY_CATALOG_ATTEMPTS = 3;
const BUYIN_CATEGORY_CATALOG_RETRY_MS = 1000;

const competitorCategoryPageAdapter = CompetitorCategoryPageAdapterApi.create({
  document,
  fetch,
  isBuyinPage,
  isBuyinLoginPage,
  isCompassCompetitorRankPage,
  isCompassLoginPage,
  categoryPathSeparator: CATEGORY_PATH_SEPARATOR,
  categoryCatalogMaxNodes: CATEGORY_CATALOG_MAX_NODES,
  buyinCategoryCatalogAttempts: BUYIN_CATEGORY_CATALOG_ATTEMPTS,
  buyinCategoryCatalogRetryMs: BUYIN_CATEGORY_CATALOG_RETRY_MS,
  compassCategoryCapabilityAttempts: COMPASS_CATEGORY_CAPABILITY_ATTEMPTS,
  compassCategoryCapabilityRetryMs: COMPASS_CATEGORY_CAPABILITY_RETRY_MS,
});

async function collectBuyinCategoryCatalog() {
  return competitorCategoryPageAdapter.collectBuyinCategoryCatalog();
}

async function collectCompassCategoryCapability() {
  return competitorCategoryPageAdapter.collectCompassCategoryCapability();
}

function isWorkbenchCompetitorPage() {
  return (
    ["127.0.0.1", "localhost", "159.75.92.235"].includes(location.hostname) &&
    location.pathname.startsWith("/competitors")
  );
}

function browserSessionPairingPayload() {
  const url = new URL(location.href);
  const legacyPairingPage =
    ["127.0.0.1", "localhost", "159.75.92.235"].includes(location.hostname) &&
    location.pathname === "/browser-session-pair";
  const platformByHost = {
    "compass.jinritemai.com": "compass",
    "qianchuan.jinritemai.com": "qianchuan",
    "buyin.jinritemai.com": "buyin",
    "fxg.jinritemai.com": "shop",
  };
  const platformSite = platformByHost[location.hostname] || "";
  const platformPairingPage = Boolean(platformSite && url.searchParams.get("__jarvis_pairing_code"));
  if (!legacyPairingPage && !platformPairingPage) return null;

  const containerId = String(
    url.searchParams.get(legacyPairingPage ? "containerId" : "__jarvis_container_id") || ""
  ).trim();
  const code = String(
    url.searchParams.get(legacyPairingPage ? "code" : "__jarvis_pairing_code") || ""
  ).trim();
  const site = String(
    url.searchParams.get(legacyPairingPage ? "site" : "__jarvis_platform") || ""
  ).trim();
  if (!containerId || !code || !["compass", "qianchuan", "shop", "buyin"].includes(site)) return null;
  if (platformSite && site !== platformSite) return null;
  return { containerId, code, site };
}

async function setupBrowserSessionPairing() {
  const payload = browserSessionPairingPayload();
  if (!payload || !document.body) return false;
  const status = document.createElement("div");
  status.id = "browserSessionPairingStatus";
  status.setAttribute("role", "status");
  status.textContent = "正在确认账号会话…";
  Object.assign(status.style, {
    position: "fixed",
    inset: "24px auto auto 24px",
    zIndex: "2147483647",
    maxWidth: "340px",
    padding: "14px 16px",
    border: "1px solid #bfdbfe",
    borderRadius: "10px",
    background: "#eff6ff",
    color: "#1d4ed8",
    font: "600 14px/1.5 system-ui, sans-serif",
    boxShadow: "0 10px 30px rgb(15 23 42 / 18%)",
  });
  document.body.appendChild(status);
  try {
    await sendRuntimeMessage({ type: "BROWSER_SESSION_PAIRING_PAGE_DETECTED", payload });
    status.textContent = "账号会话已确认，正在打开业务页面…";
  } catch (error) {
    status.textContent = "账号会话配对失败：" + (error.message || "请关闭此页面后重试");
    status.style.borderColor = "#fecaca";
    status.style.background = "#fef2f2";
    status.style.color = "#b91c1c";
  }
  return true;
}

function normalizeInlineText(value) {
  return String(value || "").trim().replace(/\s+/g, " ");
}

function isBuyinLoginPage() {
  return contentPageState.isBuyinLoginPage();
}

function isBuyinWorkbenchMismatch() {
  // 这是“当前账号/工作台类型不匹配”，不是已登录会话失效。
  return contentPageState.isBuyinWorkbenchMismatch();
}

function isBuyinAccessDenied() {
  return contentPageState.isBuyinAccessDenied();
}

function setNativeInputValue(input, value) {
  if (input?.isContentEditable) {
    input.textContent = value;
    input.dispatchEvent(new InputEvent("input", { bubbles: true, data: value }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }
  const proto = Object.getPrototypeOf(input);
  const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
  if (descriptor?.set) descriptor.set.call(input, value);
  else input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function inputTextValue(input) {
  return normalizeInlineText(input?.isContentEditable ? input.textContent : input?.value);
}

// Buyin 的搜索框由前端框架受控；派发 input 事件后，必须等框架回写稳定，
// 否则紧接着点击“搜索”会使用上一次关键词或空值。
async function waitForInputValueSettled(input, expectedValue, timeoutMs = 5000) {
  const expected = normalizeInlineText(expectedValue);
  const startedAt = Date.now();
  let stableSince = 0;
  while (Date.now() - startedAt < timeoutMs) {
    if (input?.isConnected && inputTextValue(input) === expected) {
      if (!stableSince) stableSince = Date.now();
      if (Date.now() - stableSince >= 500) return true;
    } else {
      stableSince = 0;
    }
    await wait(80);
  }
  return false;
}

function closestClickable(element) {
  return (
    element?.closest?.(
      'button,a,[role="button"],[tabindex],[class*="btn"],[class*="button"]'
    ) || element
  );
}

function findTextAction(text) {
  const seen = new Set();
  const elements = Array.from(
    document.querySelectorAll(
      'button, div, span, a, [role="button"], [tabindex], [class*="btn"], [class*="button"]'
    )
  );
  for (const element of elements) {
    if (!isVisible(element) || normalizeInlineText(element.textContent) !== text) {
      continue;
    }
    const clickable = closestClickable(element);
    if (!clickable || seen.has(clickable)) continue;
    seen.add(clickable);
    return clickable;
  }
  return null;
}

function dispatchKeyboardEnter(element) {
  for (const type of ["keydown", "keypress", "keyup"]) {
    element.dispatchEvent(
      new KeyboardEvent(type, {
        key: "Enter",
        code: "Enter",
        keyCode: 13,
        which: 13,
        bubbles: true,
        cancelable: true,
      })
    );
  }
}

function clickElement(element) {
  if (!element) return false;
  const target = closestClickable(element);
  target.scrollIntoView({ block: "center", inline: "center" });
  target.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  target.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true }));
  target.click();
  return true;
}

async function runBuyinSearch(keyword) {
  return buyinSearchPageAdapter.runBuyinSearch(keyword);
}

function buyinProfileUrl(uid) {
  return `https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=${encodeURIComponent(
    uid
  )}&enter_from=1&scene=1&author_type=1`;
}

function normalizeImageUrl(value) {
  const text = normalizeInlineText(value);
  if (!text) return "";
  if (text.startsWith("//")) return `https:${text}`;
  return text;
}

function isUsableImageUrl(value) {
  const text = normalizeImageUrl(value);
  if (!text) return false;
  if (/^data:image\/(gif|svg\+xml)/i.test(text)) return false;
  if (/auxo_empty_no_content|empty|placeholder/i.test(text)) return false;
  return /^https?:\/\//i.test(text);
}

function firstImageFromSrcset(value) {
  return (
    normalizeInlineText(value)
      .split(",")
      .map((item) => normalizeImageUrl(item.trim().split(/\s+/)[0]))
      .find(isUsableImageUrl) || ""
  );
}

function imageUrlFromElement(element) {
  if (!element) return "";
  const candidates = [
    element.currentSrc ||
    element.src ||
    element.getAttribute("src") ||
      "",
    firstImageFromSrcset(element.getAttribute("srcset")),
    element.getAttribute("data-src") ||
      element.getAttribute("data-original") ||
      element.getAttribute("data-lazy-src") ||
      "",
  ];
  return candidates.map(normalizeImageUrl).find(isUsableImageUrl) || "";
}

function collectBuyinProfileAvatar(sourceProfile = {}, uid = "") {
  return buyinCandidatePageAdapter.collectBuyinProfileAvatar(sourceProfile, uid);
}

function collectBuyinDarenList(limit = 20, keyword = "", identityCandidates = []) {
  return buyinCandidatePageAdapter.collectBuyinDarenList(limit, keyword, identityCandidates);
}

async function collectBuyinProfileDetail(keyword = "", sourceProfile = {}) {
  return buyinProfilePageAdapter.collectBuyinProfileDetail(keyword, sourceProfile);
}

async function captureBuyinCompetitor(payload = {}) {
  return buyinCaptureCoordinator.captureBuyinCompetitor(payload);
}

function collectorTaskTarget(payload = {}) {
  const task = payload.task && typeof payload.task === "object" ? payload.task : {};
  const target = task.target && typeof task.target === "object" ? task.target : {};
  return {
    runId: Number(task.id),
    sourceType: normalizeInlineText(target.sourceType).toLowerCase(),
    targetKind: normalizeInlineText(target.targetKind).toLowerCase(),
    douyinAccountId: normalizeInlineText(target.douyinAccountId),
    name: normalizeInlineText(target.name),
    primaryCategory: normalizeInlineText(target.primaryCategory),
  };
}

function collectorPageEvidence() {
  return {
    pageUrl: location.href,
    pageTitle: document.title,
    capturedAt: new Date().toISOString(),
  };
}

function compactCollectorDiagnosticText(value, maxLength = 80) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  return text.length > maxLength ? text.slice(0, maxLength) + "…" : text;
}

function uniqueCollectorDiagnosticTexts(elements, maxItems = 8) {
  const seen = new Set();
  const texts = [];
  for (const element of elements) {
    const text = compactCollectorDiagnosticText(
      element.getAttribute?.("aria-label") ||
        element.getAttribute?.("placeholder") ||
        element.textContent
    );
    if (!text || seen.has(text)) continue;
    seen.add(text);
    texts.push(text);
    if (texts.length >= maxItems) break;
  }
  return texts;
}

function compassDomDiagnostic() {
  const inputs = Array.from(document.querySelectorAll("input, textarea, select"))
    .slice(0, 8)
    .map((element) => ({
      tag: String(element.tagName || "").toLowerCase(),
      type: compactCollectorDiagnosticText(element.getAttribute("type"), 24),
      placeholder: compactCollectorDiagnosticText(element.getAttribute("placeholder")),
      ariaLabel: compactCollectorDiagnosticText(element.getAttribute("aria-label")),
      role: compactCollectorDiagnosticText(element.getAttribute("role"), 24),
    }));
  const tables = Array.from(document.querySelectorAll("table, [role='table'], [role='grid']"))
    .slice(0, 6)
    .map((element) => ({
      tag: String(element.tagName || "").toLowerCase(),
      role: compactCollectorDiagnosticText(element.getAttribute("role"), 24),
      ariaLabel: compactCollectorDiagnosticText(element.getAttribute("aria-label")),
    }));
  return {
    schemaVersion: 1,
    pagePath: location.pathname,
    inputs,
    buttonLabels: uniqueCollectorDiagnosticTexts(
      document.querySelectorAll("button, [role='button']")
    ),
    tableHeaders: uniqueCollectorDiagnosticTexts(
      document.querySelectorAll("th, [role='columnheader']")
    ),
    tables,
    selectorCounts: {
      inputs: document.querySelectorAll("input, textarea, select").length,
      buttons: document.querySelectorAll("button, [role='button']").length,
      tables: document.querySelectorAll("table, [role='table'], [role='grid']").length,
    },
  };
}

function compassRankTable() {
  return compassCompetitorPageAdapter.compassRankTable();
}

async function captureCompassCompetitor(target) {
  return compassCompetitorPageAdapter.captureCompassCompetitor(target);
}

async function openCompassCompetitorDetail(target) {
  return compassCompetitorPageAdapter.openCompassCompetitorDetail(target);
}

async function captureCollectorTask(payload = {}) {
  const target = collectorTaskTarget(payload);
  if (!Number.isInteger(target.runId) || target.runId <= 0) {
    throw new Error("同行采集任务缺少有效 run ID");
  }

  if (target.sourceType === "buyin") {
    const capture = await captureBuyinCompetitor({
      keyword: target.douyinAccountId,
      name: target.name,
      targetKind: target.targetKind,
      profile: payload.profile || {},
    });
    return {
      ...collectorPageEvidence(),
      sourceType: "buyin",
      target,
      capture,
      loginRequired: capture?.loginRequired === true,
    };
  }

  if (target.sourceType === "compass") {
    if (isCompassLoginPage()) {
      return {
        ...collectorPageEvidence(),
        sourceType: "compass",
        target,
        loginRequired: true,
        errorCode: "login_required",
        errorMessage: "商家视角抖音罗盘需要重新登录",
      };
    }
    if (!isCompassCompetitorRankPage()) {
      return {
        ...collectorPageEvidence(),
        sourceType: "compass",
        target,
        errorCode: "page_context_lost",
        errorMessage: "同行任务未打开商家视角罗盘的市场-达人榜单页面",
      };
    }
    const captured = await captureCompassCompetitor(target);
    if (captured.errorCode) {
      return {
        ...collectorPageEvidence(),
        sourceType: "compass",
        target,
        diagnostic: captured.diagnostic,
        errorCode: captured.errorCode,
        errorMessage: captured.errorMessage,
      };
    }
    return {
      ...collectorPageEvidence(),
      sourceType: "compass",
      target,
      resultSnapshot: captured.resultSnapshot,
    };
  }

  return {
    ...collectorPageEvidence(),
    sourceType: target.sourceType,
    target,
    errorCode: "unsupported_source",
    errorMessage: "当前同行任务来源不受插件支持",
  };
}

function pageMatchesTask(task = {}) {
  if (!task.qianchuanUrl) return false;
  try {
    const current = new URL(location.href);
    const target = new URL(task.qianchuanUrl);
    const currentAdId = current.searchParams.get("adId");
    const targetAdId = target.searchParams.get("adId");
    return (
      current.hostname === "qianchuan.jinritemai.com" &&
      current.hostname === target.hostname &&
      current.pathname === target.pathname &&
      Boolean(currentAdId) &&
      currentAdId === targetAdId
    );
  } catch {
    return false;
  }
}

function visibleText(element) {
  return captureLabPageAdapter.visibleText(element);
}

function isVisible(element) {
  return captureLabPageAdapter.isVisible(element);
}

function cellText(cell) {
  return captureLabPageAdapter.cellText(cell);
}

function comparableText(value) {
  return captureLabPageAdapter.comparableText(value);
}

function isOptionalMaterialTab(tabType) {
  return captureLabPageAdapter.isOptionalMaterialTab(tabType);
}

function isMaterialTabNotFoundError(error, tabType) {
  return captureLabPageAdapter.isMaterialTabNotFoundError(error, tabType);
}

function materialTabEmptyMessage(tabType) {
  return captureLabPageAdapter.materialTabEmptyMessage(tabType);
}

function collectMaterialRecords(tabType) {
  return captureLabPageAdapter.collectMaterialRecords(tabType);
}

function collectTabSummary(tabType) {
  return captureLabPageAdapter.collectTabSummary(tabType);
}

async function clickMaterialTypeTab(tabType) {
  return captureLabPageAdapter.clickMaterialTypeTab(tabType);
}

async function clickByText(labels) {
  return captureLabPageAdapter.clickByText(labels);
}

async function enterDashboardFullscreen() {
  return captureLabPageAdapter.enterDashboardFullscreen();
}

function reloadPageAfterCapture(delayMs = 1200) {
  return captureLabPageAdapter.reloadPageAfterCapture(delayMs);
}

async function collectAllMaterialPages(tabType) {
  return captureLabPageAdapter.collectAllMaterialPages(tabType);
}
let statusPanelHideTimer = null;
let statusPanelVersion = 0;

function ensureStatusPanel() {
  let panel = document.getElementById("qianchuan-material-capture-status");
  if (panel) return panel;
  panel = document.createElement("div");
  panel.id = "qianchuan-material-capture-status";
  panel.style.cssText = [
    "position: fixed",
    "right: 16px",
    "bottom: 16px",
    "z-index: 2147483647",
    "max-width: 360px",
    "padding: 12px 14px",
    "border-radius: 12px",
    "box-shadow: 0 16px 36px rgba(15, 23, 42, .18)",
    "background: #14213d",
    "color: white",
    "font-size: 13px",
    "line-height: 1.6",
    "cursor: pointer",
    "opacity: 1",
    "transform: translateY(0)",
    "transition: opacity .2s ease, transform .2s ease",
    "font-family: system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif",
  ].join(";");
  panel.title = "点击关闭";
  panel.addEventListener("click", () => hideStatusPanel(statusPanelVersion));
  document.documentElement.appendChild(panel);
  return panel;
}

function hideStatusPanel(version = statusPanelVersion) {
  const panel = document.getElementById("qianchuan-material-capture-status");
  if (!panel || version !== statusPanelVersion) return;
  panel.style.opacity = "0";
  panel.style.transform = "translateY(8px)";
  window.setTimeout(() => {
    if (version === statusPanelVersion) panel.remove();
  }, 220);
}

function setStatus(message, tone = "info") {
  statusPanelVersion += 1;
  if (statusPanelHideTimer) {
    window.clearTimeout(statusPanelHideTimer);
    statusPanelHideTimer = null;
  }
  const panel = ensureStatusPanel();
  panel.textContent = message;
  panel.style.background = tone === "error" ? "#991b1b" : tone === "success" ? "#047857" : "#14213d";
  panel.style.opacity = "1";
  panel.style.transform = "translateY(0)";

  const currentVersion = statusPanelVersion;
  const hideDelayMs = tone === "error" ? 12000 : tone === "success" ? 6000 : 10000;
  statusPanelHideTimer = window.setTimeout(
    () => hideStatusPanel(currentVersion),
    hideDelayMs
  );
}

async function captureTab(tabType) {
  const labels = TAB_LABELS[tabType] || [tabType];
  setStatus(`正在切换到${labels[0]}...`);
  await clickByText(["素材"]);
  const tabClicked = await clickMaterialTypeTab(tabType);
  if (!tabClicked) {
    throw new Error(materialTabNotFoundMessage(tabType));
  }
  setStatus(`正在按当前表格顺序读取${labels[0]}全量分页数据...`);
  const table = await collectAllMaterialPages(tabType);
  const records = table.records;
  return {
    tabType,
    records,
    tabSummary: table.tabSummary,
    rawPayload: {
      pageUrl: location.href,
      pageTitle: document.title,
      tabType,
      tableCount: table.meta.tableCount,
      tableIndex: table.meta.tableIndex,
      rowCount: table.meta.rowCount,
      maxColumnCount: table.meta.maxColumnCount,
      source: table.meta.source,
      recordCount: records.length,
      tabSummary: table.tabSummary,
      pages: table.meta.pages || [],
      pageCount: table.meta.pageCount || 1,
      stopReason: table.meta.stopReason || "",
      capturedAt: new Date().toISOString(),
      pageScope: "all_pages",
      collectionMode: "all_pages_natural_order",
      sortBy: "current_table_order",
      uploadedBy: "qianchuan-material-capture-extension",
    },
  };
}

async function runPendingCapture() {
  if (captureRunning) return;
  captureRunning = true;
  let task = null;

  try {
    const response = await sendRuntimeMessage({
      type: "EXECUTOR_CLAIM_TASK",
      payload: {
        pageUrl: location.href,
        pageTitle: document.title,
      },
    });
    task = response.task;
    if (!task?.id || task.id === lastCompletedTaskId) {
      captureRunning = false;
      return;
    }
    if (!pageMatchesTask(task)) {
      if (task.qianchuanUrl) {
        setStatus("已领取任务，正在切换到对应千川推广页...");
        location.href = task.qianchuanUrl;
        return;
      }
      await sendRuntimeMessage({
        type: "EXECUTOR_FAIL_TASK",
        payload: {
          taskId: task.id,
          errorCode: "page_mismatch",
          errorMessage: "当前页面与采集任务不匹配",
          pageUrl: location.href,
          pageTitle: document.title,
        },
      });
      captureRunning = false;
      return;
    }

    const sheet = task.sheet || {};
    setStatus(
      `开始抓取：${sheet.roomName || ""} · ${sheet.accountName || ""} · ${sheet.hostName || ""}`
    );
    const tabs = Array.isArray(task.tabs) && task.tabs.length
      ? task.tabs
      : ["live_room", "video", "aigc"];
    const capturedTabs = [];
    const tabLogs = [];

    for (const tabType of tabs) {
      try {
        const captured = await captureTab(tabType);
        if (!captured.records.length && !captured.tabSummary) {
          const errorMessage = materialTabEmptyMessage(tabType);
          tabLogs.push({
            tabType,
            status: isOptionalMaterialTab(tabType) ? "empty" : "failed",
            recordCount: 0,
            errorMessage,
          });
          if (isOptionalMaterialTab(tabType)) {
            setStatus(`${errorMessage}，已记为空数据。`);
            continue;
          }
          throw new Error(errorMessage);
        }
        capturedTabs.push(captured);
        tabLogs.push({
          tabType,
          status: "succeeded",
          recordCount: captured.records.length,
          hasTabSummary: Boolean(captured.tabSummary),
        });
      } catch (error) {
        if (isOptionalMaterialTab(tabType)) {
          const status = isMaterialTabNotFoundError(error, tabType) ? "skipped" : "failed";
          tabLogs.push({
            tabType,
            status,
            recordCount: 0,
            errorMessage: error.message || "可选素材区域采集失败",
          });
          setStatus(
            status === "skipped"
              ? `${error.message || "可选素材区域不存在"}，已记为跳过。`
              : `${error.message || "可选素材区域采集失败"}，已记为失败。`
          );
          continue;
        }
        throw error;
      }
    }
    if (!capturedTabs.length) throw new Error("没有识别到可上传的素材表格");

    setStatus("素材数据已读取，正在上传...");
    const uploadResponse = await sendRuntimeMessage({
      type: "EXECUTOR_UPLOAD_TASK",
      payload: {
        taskId: task.id,
        pageUrl: location.href,
        pageTitle: document.title,
        payload: {
          tabs: capturedTabs,
          rawPayload: {
            pageUrl: location.href,
            pageTitle: document.title,
            uploadedAt: new Date().toISOString(),
            requestedTabs: tabs,
            capturedTabs: tabLogs
              .filter((tab) => tab.status === "succeeded")
              .map((tab) => tab.tabType),
            emptyTabs: tabLogs
              .filter((tab) => tab.status === "empty")
              .map((tab) => tab.tabType),
            skippedTabs: tabLogs
              .filter((tab) => tab.status === "skipped")
              .map((tab) => tab.tabType),
            failedTabs: tabLogs
              .filter((tab) => tab.status === "failed")
              .map((tab) => tab.tabType),
            tabLogs,
          },
        },
      },
    });
    const batchCount = uploadResponse.data?.batches?.length || capturedTabs.length;
    setStatus(`上传成功：${batchCount} 个素材区域已保存。`, "success");
    lastCompletedTaskId = task.id;
  } catch (error) {
    if (task?.id) {
      await sendRuntimeMessage({
        type: "EXECUTOR_FAIL_TASK",
        payload: {
          taskId: task.id,
          errorCode: "capture_failed",
          errorMessage: error.message || "素材抓取失败",
          pageUrl: location.href,
          pageTitle: document.title,
        },
      }).catch(() => {});
    }
    setStatus(
      `${error.message || "素材抓取失败"}。已记录到系统，请在素材页查看失败原因。`,
      "error"
    );
  } finally {
    captureRunning = false;
  }
}

function collectFromTables(tabType = "video") {
  const result = collectMaterialRecords(tabType);
  return {
    records: result.records,
    tabSummary: collectTabSummary(tabType),
    meta: {
      ...result.meta,
      pageTextPreview: visibleText(document.body).slice(0, 500),
    },
  };
}

function fieldCompleteness(records = []) {
  const fields = [
    "materialId",
    "title",
    "impressions",
    "clicks",
    "orders",
    "revenue",
    "spend",
    "payRoi",
    "averageOrderValue",
    "costPerOrder",
    "thousandImpressionRevenue",
    "thousandImpressionOrders",
  ];
  if (!records.length) return 0;
  const filled = records.reduce(
    (sum, record) =>
      sum +
      fields.filter((field) => {
        const value = record[field];
        return value !== null && value !== undefined && String(value).trim() !== "";
      }).length,
    0
  );
  return Number((filled / (records.length * fields.length)).toFixed(4));
}

async function runMaterialCaptureLab({
  executorInstanceId = "",
  roomName = "",
  accountName = "",
  triggerType = "manual",
  intervalMs = null,
  scheduleMode = null,
  scheduleMinute = null,
  tabs = ["live_room", "video", "aigc"],
} = {}) {
  if (!isQianchuanMaterialPage()) {
    throw new Error("请先打开千川推广详情页，再执行页面采集。");
  }
  if (labRunning) return null;
  labRunning = true;
  const startedAt = new Date();
  const startedMs = performance.now();
  const tabResults = [];

  try {
    for (const tabType of tabs) {
      const tabLabel = TAB_LABELS[tabType]?.[0] || tabType;
      const optionalTab = isOptionalMaterialTab(tabType);
      try {
        const captured = await captureTab(tabType);
        const records = captured.records || [];
        const hasTabData = records.length > 0 || Boolean(captured.tabSummary);
        tabResults.push({
          tabType,
          status: hasTabData ? "succeeded" : optionalTab ? "empty" : "failed",
          recordCount: records.length,
          fieldCompleteness: fieldCompleteness(records),
          records,
          tabSummary: captured.tabSummary || null,
          meta: captured.rawPayload || {},
          rawPayload: captured.rawPayload || {},
          errorMessage: hasTabData
            ? ""
            : optionalTab
              ? materialTabEmptyMessage(tabType)
              : materialTabEmptyMessage(tabType),
        });
      } catch (error) {
        const optionalStatus =
          optionalTab && isMaterialTabNotFoundError(error, tabType)
            ? "skipped"
            : "failed";
        tabResults.push({
          tabType,
          status: optionalTab ? optionalStatus : "failed",
          recordCount: 0,
          fieldCompleteness: 0,
          records: [],
          meta: {
            pageUrl: location.href,
            pageTitle: document.title,
            capturedAt: new Date().toISOString(),
          },
          errorMessage: optionalTab
            ? error.message || "采集失败"
            : error.message || "采集失败",
        });
      }
    }

    const failedTabs = tabResults.filter((tab) => tab.status === "failed");
    const skippedTabs = tabResults.filter((tab) => tab.status === "skipped");
    const emptyTabs = tabResults.filter((tab) => tab.status === "empty");
    const totalRecords = tabResults.reduce((sum, tab) => sum + tab.recordCount, 0);
    const hasCapturedData = tabResults.some(
      (tab) => tab.recordCount > 0 || Boolean(tab.tabSummary)
    );
    const runStatus = hasCapturedData ? "succeeded" : "failed";
    const finishedAt = new Date();
    const payload = {
      pageUrl: location.href,
      pageTitle: document.title,
      triggerType,
      intervalMs,
      status: runStatus,
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationMs: Math.max(1, Math.round(performance.now() - startedMs)),
      tabs: tabResults,
      requestedTabs: tabs,
      capturedTabs: tabResults
        .filter((tab) => tab.status === "succeeded")
        .map((tab) => tab.tabType),
      emptyTabs: emptyTabs.map((tab) => tab.tabType),
      skippedTabs: skippedTabs.map((tab) => tab.tabType),
      failedTabs: failedTabs.map((tab) => tab.tabType),
      errorCode: failedTabs.length
        ? runStatus === "succeeded"
          ? "tab_capture_partial"
          : "tab_capture_failed"
        : "",
      errorMessage: failedTabs.map((tab) => tab.errorMessage).filter(Boolean).join("；"),
      roomName,
      accountName,
      uploadedAt: finishedAt.toISOString(),
      rawPayload: {
        uploadedBy: "qianchuan-material-capture-extension",
        mode: "formal_capture",
        executorInstanceId,
        profileId: "qianchuan_material",
        roomName,
        accountName,
        scheduleMode,
        scheduleMinute,
        requestedTabs: tabs,
        capturedTabs: tabResults
          .filter((tab) => tab.status === "succeeded")
          .map((tab) => tab.tabType),
        emptyTabs: emptyTabs.map((tab) => tab.tabType),
        skippedTabs: skippedTabs.map((tab) => tab.tabType),
        failedTabs: failedTabs.map((tab) => tab.tabType),
        tabLogs: tabResults.map((tab) => ({
          tabType: tab.tabType,
          status: tab.status,
          recordCount: tab.recordCount,
          hasTabSummary: Boolean(tab.tabSummary),
          errorMessage: tab.errorMessage || "",
          source: tab.meta?.source || "",
          pageCount: tab.meta?.pageCount || 0,
          rowCount: tab.meta?.rowCount || 0,
          maxColumnCount: tab.meta?.maxColumnCount || 0,
          stopReason: tab.meta?.stopReason || "",
          pages: tab.meta?.pages || [],
        })),
        pageTextPreview: visibleText(document.body).slice(0, 500),
      },
    };

    await sendRuntimeMessage({
      type: "FORMAL_CAPTURE_UPLOAD",
      payload,
    });
    setStatus(
      failedTabs.length
        ? `采集完成：已抓到 ${totalRecords} 条；未识别 ${failedTabs.length} 个区域。`
        : skippedTabs.length
          ? `采集成功：${totalRecords} 条记录；已跳过 ${skippedTabs.length} 个可选区域。`
        : `采集成功：${totalRecords} 条记录。`,
      runStatus === "succeeded" ? "success" : "error"
    );
    return payload;
  } finally {
    labRunning = false;
  }
}

const SCREENSHOT_CAPTURE_PROFILES = {
  qianchuan_dashboard: {
    label: "千川大屏",
    tabType: "dashboard_screenshot",
    isCurrentPage: isQianchuanDashboardPage,
    prepareStatus: "正在尝试进入千川大屏模式...",
    captureStatus: "正在保存千川大屏截图到本地...",
    afterSuccess: () => {
      setStatus("千川大屏截图已上传，页面即将刷新以恢复下次采集入口。", "success");
      return reloadPageAfterCapture();
    },
    prepare: async () => {
      try {
        return await enterDashboardFullscreen();
      } catch (error) {
        const message = error.message || "千川页面全屏按钮未生效";
        throw new Error(`${message}，已停止截图。`);
      }
    },
  },
};

function screenshotUploadStatusMessage(uploadResult, filename) {
  const attachment = uploadResult?.data?.screenshotAttachment || uploadResult?.data;
  if (attachment?.status === "attached") {
    return {
      tone: "success",
      message: `截图已保存本地，并已归档到${attachment.targetLabel || "数据单"} #${attachment.sheetId}。`,
    };
  }
  if (attachment?.status === "skipped") {
    const reason =
      attachment.reason === "missing_scope"
        ? "执行器没有绑定直播间和账号，无法安全匹配排班数据单，未调用 OCR"
        : attachment.reason === "no_match"
          ? "上传时间未匹配到排班结束时间 ±5 分钟内的数据单，未调用 OCR"
          : attachment.reason === "ambiguous"
            ? "匹配到多个候选排班，未调用 OCR"
            : "当前页面未进入 OCR 归档范围";
    return {
      tone: attachment.reason === "no_match" ? "success" : "error",
      message: `截图已保存本地并上传系统：${reason}。`,
    };
  }
  if (attachment?.status === "failed") {
    return {
      tone: "error",
      message: `截图已保存本地，但自动归档失败：${attachment.errorMessage || attachment.reason || "未知错误"}。`,
    };
  }
  return {
    tone: "success",
    message: `截图已保存到本地：${filename || "Downloads"}。`,
  };
}

async function runScreenshotCaptureLab({
  profileId,
  executorInstanceId = "",
  roomName = "",
  accountName = "",
  triggerType = "manual",
  intervalMs = null,
  scheduleMode = null,
  scheduleMinute = null,
} = {}) {
  const profile = SCREENSHOT_CAPTURE_PROFILES[profileId];
  if (!profile) {
    throw new Error("未知截图页面类型。");
  }
  if (!profile.isCurrentPage()) {
    throw new Error(`请先打开${profile.label}页面，再执行截图采集。`);
  }
  if (labRunning) return null;
  labRunning = true;
  const startedAt = new Date();
  const startedMs = performance.now();

  try {
    setStatus(profile.prepareStatus);
    const prepareResult = await profile.prepare();
    setStatus(profile.captureStatus);
    const screenshotResponse = await sendRuntimeMessage({
      type: "CAPTURE_SCREENSHOT_DOWNLOAD",
      payload: {
        executorInstanceId,
        profileId,
        roomName,
        accountName,
        pageUrl: location.href,
        pageTitle: document.title,
        triggerType,
        startedAt: startedAt.toISOString(),
      },
    });
    const finishedAt = new Date();
    const screenshot = screenshotResponse.data || {};
    const payload = {
      pageUrl: location.href,
      pageTitle: document.title,
      triggerType,
      intervalMs,
      status: "succeeded",
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationMs: Math.max(1, Math.round(performance.now() - startedMs)),
      tabs: [
        {
          tabType: profile.tabType,
          status: "succeeded",
          recordCount: 1,
          fieldCompleteness: 1,
          records: [],
          meta: {
            ...screenshot,
            prepare: prepareResult,
          },
          errorMessage: "",
        },
      ],
      summary: {
        status: "succeeded",
        tabCount: 1,
        durationMs: Math.max(1, Math.round(performance.now() - startedMs)),
        failedTabs: 0,
        totalRecords: 1,
        succeededTabs: 1,
        averageFieldCompleteness: 1,
      },
      errorCode: "",
      errorMessage: "",
      roomName,
      accountName,
      uploadedAt: finishedAt.toISOString(),
      rawPayload: {
        uploadedBy: "qianchuan-material-capture-extension",
        mode: "formal_capture",
        executorInstanceId,
        profileId,
        roomName,
        accountName,
        scheduleMode,
        scheduleMinute,
        screenshot,
      },
    };

    let uploadResult = null;
    try {
      uploadResult = await sendRuntimeMessage({
        type: "FORMAL_CAPTURE_UPLOAD",
        payload,
      });
    } catch (error) {
      const uploadErrorMessage = error.message || "上传系统失败";
      payload.status = "failed";
      payload.errorCode = "formal_capture_upload_failed";
      payload.errorMessage = `截图已保存本地，但上传/归档失败：${uploadErrorMessage}`;
      payload.summary = {
        ...payload.summary,
        status: "failed",
        failedTabs: 1,
        succeededTabs: 0,
      };
      payload.tabs = payload.tabs.map((tab) => ({
        ...tab,
        status: "failed",
        errorMessage: payload.errorMessage,
      }));
      payload.rawPayload = {
        ...payload.rawPayload,
        screenshotSavedLocally: true,
        uploadErrorMessage,
      };
      setStatus(payload.errorMessage, "error");
      return payload;
    }
    const uploadStatus = screenshotUploadStatusMessage(
      uploadResult,
      screenshot.filename
    );
    setStatus(uploadStatus.message, uploadStatus.tone);
    const afterSuccessResult =
      typeof profile.afterSuccess === "function"
        ? profile.afterSuccess({ uploadResult, screenshot, payload })
        : null;
    if (afterSuccessResult) {
      payload.rawPayload.afterSuccess = afterSuccessResult;
    }
    return payload;
  } finally {
    labRunning = false;
  }
}

async function runDashboardScreenshotLab(options = {}) {
  return runScreenshotCaptureLab({
    ...options,
    profileId: "qianchuan_dashboard",
  });
}

async function runCompassLiveDashboardScreenshotLab(options = {}) {
  return runScreenshotCaptureLab({
    ...options,
    profileId: "compass_live_dashboard",
  });
}

async function runCaptureLab({
  executorInstanceId = "",
  profileId = "qianchuan_material",
  roomName = "",
  accountName = "",
  triggerType = "manual",
  intervalMs = null,
  scheduleMode = null,
  scheduleMinute = null,
  tabs = ["live_room", "video", "aigc"],
} = {}) {
  if (profileId === "qianchuan_dashboard") {
    return runDashboardScreenshotLab({
      executorInstanceId,
      roomName,
      accountName,
      triggerType,
      intervalMs,
      scheduleMode,
      scheduleMinute,
    });
  }
  if (profileId === "compass_live_dashboard") {
    return runCompassLiveDashboardScreenshotLab({
      executorInstanceId,
      roomName,
      accountName,
      triggerType,
      intervalMs,
      scheduleMode,
      scheduleMinute,
    });
  }
  return runMaterialCaptureLab({
    executorInstanceId,
    roomName,
    accountName,
    triggerType,
    intervalMs,
    scheduleMode,
    scheduleMinute,
    tabs,
  });
}

function postDashboardBridgeResponse(requestId, response) {
  window.postMessage(
    {
      source: EXTENSION_BRIDGE_SOURCE,
      requestId,
      ...response,
    },
    "*"
  );
}

function setupDashboardBridge() {
  if (!isWorkbenchCompetitorPage()) return;
  registerPageListener(window, "message", (event) => {
    if (event.source !== window) return;
    const data = event.data || {};
    if (data.source !== DASHBOARD_BRIDGE_SOURCE || !data.type || !data.requestId) {
      return;
    }
    sendRuntimeMessage({
      type: data.type,
      payload: data.payload || {},
    })
      .then((response) => postDashboardBridgeResponse(data.requestId, response))
      .catch((error) =>
        postDashboardBridgeResponse(data.requestId, {
          ok: false,
          error: error.message || "插件调用失败",
        })
      );
  });
}


function liveDashboardDrawerMetric(metric, kind = "number", { ratioAsPercentagePoints = false } = {}) {
  if (!metric || metric.value === null || metric.value === undefined || metric.value === "") return "—";
  const value = Number(metric.value);
  if (!Number.isFinite(value)) return String(metric.displayValue || metric.value);
  if (kind === "currency") return "¥" + value.toLocaleString("zh-CN", { maximumFractionDigits: 2 });
  if (kind === "ratio") return (ratioAsPercentagePoints ? value : value * 100).toFixed(2) + "%";
  if (kind === "multiple") return value.toLocaleString("zh-CN", { maximumFractionDigits: 2 });
  if (kind === "seconds") return value.toLocaleString("zh-CN", { maximumFractionDigits: 0 }) + " 秒";
  return value.toLocaleString("zh-CN", { maximumFractionDigits: 2 });
}

function liveDashboardDrawerTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString("zh-CN", { hour12: false });
}

function ensureLiveDashboardDrawer() {
  if (liveDashboardDrawer?.host?.isConnected) return liveDashboardDrawer;
  document.getElementById("jarvis-live-dashboard-drawer")?.remove();
  const host = document.createElement("div");
  host.id = "jarvis-live-dashboard-drawer";
  host.dataset.version = BROWSER_EXTENSION_VERSION;
  host.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483647;";
  const shadowRoot = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = [
    ":host{all:initial}*[hidden]{display:none!important}*{box-sizing:border-box}#app{font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;color:#172033}button,select,input{font:inherit}",
    "#liveDashboardDrawerToggle{position:fixed;right:0;top:50%;transform:translateY(-50%);pointer-events:auto;border:1px solid #d7e3f5;border-right:0;border-radius:12px 0 0 12px;padding:12px 9px;background:#fff;color:#1d4ed8;font-size:12px;font-weight:800;writing-mode:vertical-rl;box-shadow:0 10px 32px rgba(15,23,42,.16);cursor:pointer}#app.is-open #liveDashboardDrawerToggle{opacity:0;pointer-events:none}",
    "#liveDashboardDrawerPanel{position:fixed;top:16px;right:16px;bottom:16px;width:min(500px,calc(100vw - 32px));display:flex;flex-direction:column;pointer-events:auto;border:1px solid #dfe5ee;border-radius:18px;background:rgba(255,255,255,.98);box-shadow:0 22px 70px rgba(15,23,42,.2);transform:translateX(calc(100% + 24px));transition:transform .2s ease;overflow:hidden}#app.is-open #liveDashboardDrawerPanel{transform:translateX(0)}",
    ".drawer-shell{display:grid;grid-template-columns:104px minmax(0,1fr);min-height:0;flex:1;overflow:hidden}.drawer-sidebar{display:flex;flex-direction:column;min-height:0;padding:12px 8px;background:#f7f9fc;border-right:1px solid #edf0f5}.sidebar-label{padding:2px 4px 8px;color:#98a2b3;font-size:10px;font-weight:800;letter-spacing:.06em}.connection-list{display:grid;align-content:start;gap:6px;overflow:auto}.connection-group{padding:6px 4px 2px;color:#98a2b3;font-size:10px;font-weight:800}.connection-tab{display:grid;gap:3px;width:100%;min-height:54px;padding:8px 7px;border:1px solid transparent;border-radius:10px;background:transparent;color:#667085;text-align:left;cursor:pointer}.connection-tab:hover{background:#eef4ff;color:#1d4ed8}.connection-tab.active{border-color:#c9dcff;background:#eaf2ff;color:#1d4ed8;box-shadow:0 2px 8px rgba(29,78,216,.08)}.connection-tab-name{font-size:12px;font-weight:800;line-height:1.2;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.connection-tab-meta{display:flex;align-items:center;gap:4px;font-size:10px;line-height:1.2;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.connection-dot{width:6px;height:6px;flex:0 0 auto;border-radius:999px;background:#cbd5e1}.connection-dot.live{background:#16a34a}.connection-dot.bound{background:#2f80ed}.connection-dot.wait{background:#d97706}.connection-empty{padding:12px 5px;color:#98a2b3;font-size:11px;line-height:1.45}.sidebar-spacer{flex:1}.source-add{display:flex;flex-direction:column;align-items:center;gap:3px;width:100%;min-height:52px;padding:8px 6px;border:1px dashed #b8c7dd;border-radius:10px;background:#fff;color:#1d4ed8;font-size:11px;font-weight:800;cursor:pointer}.source-add:hover,.source-add.active{border-style:solid;border-color:#8db4ff;background:#eaf2ff}.source-add-mark{font-size:18px;line-height:14px}",
    ".drawer-main{display:flex;min-width:0;min-height:0;flex-direction:column}.drawer-main .drawer-body{flex:1}.drawer-header{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:14px 16px 12px;border-bottom:1px solid #edf0f5}.drawer-header>div:first-child{min-width:0;flex:1 1 auto}.eyebrow{color:#718096;font-size:11px;font-weight:700;letter-spacing:.04em}.title{margin-top:3px;font-size:17px;font-weight:800;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.connection-meta,.browser-session-context{margin-top:4px;color:#667085;font-size:11px;line-height:1.3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.browser-session-context{color:#475467}.actions{display:flex;flex:0 0 auto;align-items:center;gap:6px;white-space:nowrap}.status{border-radius:999px;padding:4px 7px;background:#fff7e6;color:#a45b00;font-size:11px;font-weight:800;white-space:nowrap}.status.good{background:#ecfdf3;color:#047857}.status.bad{background:#fef3f2;color:#b42318}.compact-button,.icon-button{height:30px;border:1px solid #cfd9e8;border-radius:8px;background:#fff;color:#1d4ed8;font-size:11px;font-weight:800;cursor:pointer;white-space:nowrap;flex:0 0 auto}.compact-button{min-width:52px;padding:0 9px}.icon-button{width:30px;color:#475467;font-size:17px;line-height:1}.drawer-body{min-height:0;overflow:auto;padding:14px 16px}.source-view[hidden]{display:none}",
    ".session-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border:1px solid #e5eaf1;border-radius:10px;overflow:hidden}.session-field{min-height:58px;padding:9px;border-right:1px solid #edf0f5}.session-field:last-child{border-right:0}.session-label{display:block;color:#718096;font-size:10px}.session-value{display:block;margin-top:5px;color:#172033;font-size:12px;font-weight:800;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.work-area{margin-top:14px;padding:12px 0;border-top:1px solid #edf0f5;border-bottom:1px solid #edf0f5}.work-head{display:flex;align-items:center;justify-content:space-between;gap:10px}.work-head h3,section h3{margin:0;color:#344054;font-size:12px;font-weight:800}.work-head button{height:28px;border:1px solid #cfd9e8;border-radius:8px;padding:0 8px;background:#fff;color:#1d4ed8;font-size:11px;font-weight:750;cursor:pointer}.schedule-list{display:grid;gap:6px;margin-top:10px}.schedule-card{display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px;border-left:3px solid #16a34a;padding:2px 0 2px 9px}.schedule-kind{align-self:start;border-radius:999px;padding:3px 6px;background:#ecfdf3;color:#047857;font-size:10px;font-weight:800}.schedule-time{color:#172033;font-size:13px;font-weight:800;font-variant-numeric:tabular-nums}.schedule-meta{margin-top:3px;color:#667085;font-size:11px;overflow-wrap:anywhere}.schedule-current-empty{padding-left:9px;border-left:3px solid #cbd5e1;color:#475467;font-size:13px;font-weight:800}.schedule-next-hint{padding-left:12px;color:#98a2b3;font-size:11px;line-height:1.45}",
    ".submission-bar{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:8px;margin-top:10px}.submission-target{grid-column:1/-1;display:grid;grid-template-columns:74px minmax(0,1fr);align-items:center;gap:8px;color:#475467;font-size:11px}.submission-target select{min-width:0;height:32px;border:1px solid #d0d5dd;border-radius:8px;background:#fff;padding:0 28px 0 9px;color:#172033;font-size:12px}.submission-copy{min-width:0;color:#667085;font-size:11px;line-height:1.45}.submission-copy.good{color:#047857}.submission-copy.bad{color:#b42318}.submission-button{height:34px;flex:0 0 auto;border:1px solid #1d4ed8;border-radius:8px;padding:0 10px;background:#1d4ed8;color:#fff;font-size:12px;font-weight:800;cursor:pointer}.submission-button:disabled{cursor:not-allowed;opacity:.55}section{margin-top:14px}.metrics-head{display:flex;align-items:center;justify-content:space-between;gap:8px}.metrics-head h3{margin:0}.metrics-count{color:#718096;font-size:11px;font-variant-numeric:tabular-nums}.metrics{display:grid;grid-template-columns:1fr 1fr;margin-top:8px;border-top:1px solid #edf0f5;border-left:1px solid #edf0f5}.metric{min-height:60px;border-right:1px solid #edf0f5;border-bottom:1px solid #edf0f5;padding:9px}.metrics.full .metric{min-height:52px;padding:8px}.metrics.empty{display:flex;min-height:112px;align-items:center;justify-content:center;border:1px dashed #d8dee8;border-radius:10px;color:#667085;font-size:12px;line-height:1.5;text-align:center;padding:12px}.metrics.full .metric-label{font-size:10px;line-height:1.3}.metrics.full .metric-value{margin-top:4px;font-size:13px}.metric-label{color:#718096;font-size:11px}.metric-value{margin-top:5px;color:#172033;font-size:14px;font-weight:800;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}",
    ".source-empty{display:flex;min-height:220px;align-items:center;justify-content:center;flex-direction:column;gap:7px;border:1px dashed #d8dee8;border-radius:12px;color:#98a2b3;text-align:center}.source-empty strong{color:#344054;font-size:15px}.source-empty span{max-width:220px;font-size:12px;line-height:1.55}.source-config-panel{border:1px solid #e5eaf1;border-radius:12px;padding:14px;background:#fff}.source-config-title{font-size:15px;font-weight:800;color:#172033}.source-config-copy{margin-top:4px;color:#718096;font-size:12px;line-height:1.5}.source-type-switch{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:14px}.source-type-switch button{min-height:50px;border:1px solid #d8dee8;border-radius:10px;background:#fff;color:#475467;text-align:left;padding:9px;font-size:12px;font-weight:800;cursor:pointer}.source-type-switch button.active{border-color:#8db4ff;background:#eaf2ff;color:#1d4ed8}.binding-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px}.binding-field{display:grid;gap:5px;color:#667085;font-size:11px;font-weight:700}.binding-field select,.binding-field input{width:100%;min-width:0;height:34px;border:1px solid #d8dee8;border-radius:8px;padding:0 8px;background:#fff;color:#172033;font:inherit}.binding-session-field{margin-top:10px}.bound-session{display:grid;gap:4px;margin-top:12px;border:1px solid #bcd3ff;border-radius:10px;padding:10px;background:#f5f9ff}.bound-session-label{color:#667085;font-size:10px;font-weight:800}.bound-session strong{color:#1d4ed8;font-size:13px}.bound-session span:last-child{color:#667085;font-size:11px;line-height:1.4}.session-mode-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:12px}.session-mode-grid button{min-height:48px;border:1px solid #d8dee8;border-radius:9px;padding:7px;background:#fff;color:#475467;font-size:11px;font-weight:800;text-align:left;cursor:pointer}.session-mode-grid button.active{border-color:#8db4ff;background:#eaf2ff;color:#1d4ed8}.session-mode-grid button:disabled{cursor:not-allowed;opacity:.45}.session-policy{min-height:18px;margin-top:8px;color:#667085;font-size:11px;line-height:1.45}.session-policy.warn{color:#b54708}.connection-overview{display:flex;min-height:220px;align-items:center;justify-content:center;flex-direction:column;gap:7px;border:1px dashed #d8dee8;border-radius:12px;color:#98a2b3;text-align:center}.connection-overview strong{color:#344054;font-size:15px}.connection-overview span{max-width:260px;font-size:12px;line-height:1.55}.source-config-status{min-height:18px;margin-top:10px;color:#667085;font-size:12px;line-height:1.5}.source-config-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:14px}.source-config-actions button{height:36px;border:1px solid #cfd9e8;border-radius:8px;padding:0 11px;background:#fff;color:#1d4ed8;font-size:12px;font-weight:800;cursor:pointer}.source-config-actions button.primary{border-color:#1d4ed8;background:#1d4ed8;color:#fff}.source-config-actions button.danger{border-color:#fda29b;color:#b42318}.source-config-actions button:disabled{cursor:wait;opacity:.6}.drawer-footer{display:flex;justify-content:space-between;gap:12px;padding:10px 16px;border-top:1px solid #edf0f5;color:#718096;font-size:11px}.drawer-footer strong{color:#344054}@media(max-width:720px){#liveDashboardDrawerPanel{top:8px;right:8px;bottom:8px;width:calc(100vw - 16px)}.drawer-shell{grid-template-columns:92px minmax(0,1fr)}}",
    ".binding-wizard{margin-top:12px;border:1px solid #c9dcff;border-radius:12px;background:#f8fbff;overflow:hidden}.binding-wizard-summary{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding:11px 12px;border-bottom:1px solid #dbe8ff}.binding-wizard-summary-copy{min-width:0}.binding-wizard-kicker{color:#667085;font-size:10px;font-weight:800}.binding-wizard-identity{margin-top:3px;color:#172033;font-size:13px;font-weight:800;overflow-wrap:anywhere}.binding-wizard-session{flex:0 0 auto;border-radius:999px;padding:4px 7px;background:#eaf2ff;color:#1d4ed8;font-size:10px;font-weight:800}.binding-steps{display:grid;gap:0;padding:5px 12px}.binding-step{display:grid;grid-template-columns:22px minmax(0,1fr);gap:8px;align-items:center;min-height:36px;position:relative}.binding-step:not(:last-child):after{content:'';position:absolute;left:10px;top:29px;bottom:-7px;width:1px;background:#d8e1ef}.binding-step-mark{display:grid;place-items:center;width:22px;height:22px;border:1px solid #cfd9e8;border-radius:999px;background:#fff;color:#667085;font-size:10px;font-weight:800;z-index:1}.binding-step-title{color:#667085;font-size:11px;font-weight:750}.binding-step.done .binding-step-mark{border-color:#86d7a8;background:#ecfdf3;color:#047857}.binding-step.done .binding-step-title{color:#344054}.binding-step.active .binding-step-mark{border-color:#8db4ff;background:#eaf2ff;color:#1d4ed8}.binding-step.active .binding-step-title{color:#1d4ed8}.binding-step.error .binding-step-mark{border-color:#f5a3a0;background:#fef3f2;color:#b42318}.binding-step.error .binding-step-title{color:#b42318}.binding-wizard-state{padding:10px 12px 12px;border-top:1px solid #dbe8ff}.binding-wizard-state-head{display:flex;align-items:center;gap:7px}.binding-wizard-state-dot{width:7px;height:7px;border-radius:999px;background:#d97706}.binding-wizard-state.success .binding-wizard-state-dot{background:#16a34a}.binding-wizard-state.danger .binding-wizard-state-dot{background:#d92d20}.binding-wizard-state strong{font-size:13px;color:#172033}.binding-wizard-detail{margin-top:5px;color:#667085;font-size:11px;line-height:1.5}.binding-wizard-alert{margin-top:8px;border-left:3px solid #d97706;padding:7px 8px;background:#fff7e6;color:#8a4b00;font-size:11px;line-height:1.45}.binding-wizard-actions{position:sticky;bottom:-14px;display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:7px;margin:10px -12px -12px;padding:10px 12px;background:rgba(248,251,255,.98);border-top:1px solid #dbe8ff}.binding-wizard-actions button{height:34px;border:1px solid #cfd9e8;border-radius:8px;padding:0 10px;background:#fff;color:#1d4ed8;font-size:11px;font-weight:800;cursor:pointer}.binding-wizard-actions button.primary{border-color:#1d4ed8;background:#1d4ed8;color:#fff}.binding-wizard-actions button.danger{color:#b42318}.binding-wizard-actions button:disabled{cursor:wait;opacity:.55}@media(max-width:768px){#liveDashboardDrawerPanel{top:0;right:0;bottom:0;width:100vw;border-radius:0}.drawer-shell{grid-template-columns:82px minmax(0,1fr)}.binding-grid,.source-type-switch,.session-mode-grid{grid-template-columns:1fr}.binding-wizard-summary{display:grid}.binding-wizard-session{justify-self:start}.binding-wizard-actions{grid-template-columns:1fr}.binding-wizard-actions button{width:100%}}",
    ".connection-list{gap:4px}.connection-current{display:grid;gap:4px;margin:2px 0 5px}.connection-current-label{padding:2px 4px;color:#98a2b3;font-size:10px;font-weight:800;letter-spacing:.05em}.connection-room{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:4px;width:100%;min-height:32px;padding:6px 5px;border:0;border-radius:8px;background:transparent;color:#667085;text-align:left;cursor:pointer}.connection-room:hover{background:#eef4ff;color:#1d4ed8}.connection-room[aria-expanded=true]{color:#344054}.connection-room-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;font-weight:800}.connection-room-count{color:#98a2b3;font-size:10px;font-variant-numeric:tabular-nums}.connection-room-toggle{color:#98a2b3;font-size:11px;line-height:1}.connection-room-items{display:grid;gap:2px;padding:1px 0 4px 4px}.connection-tab{min-height:40px;padding:6px 7px;border-radius:8px}.connection-tab.pinned{min-height:44px;border-color:#c9dcff;background:#f5f9ff}.connection-tab-name{font-size:11px}.connection-tab-meta{font-size:10px}.connection-tab-subtle{color:#98a2b3}.connection-room-empty{padding:2px 7px 6px;color:#98a2b3;font-size:10px;line-height:1.35}",
    "#app{font-family:'Noto Sans SC','Microsoft YaHei',sans-serif;color:#161511}#liveDashboardDrawerPanel{top:12px;right:12px;bottom:12px;width:min(620px,calc(100vw - 24px));border-color:#ded8ca;border-radius:12px;background:#fffefa;box-shadow:0 24px 64px rgba(36,31,22,.22)}.drawer-shell{grid-template-columns:136px minmax(0,1fr)}.drawer-sidebar{padding:12px 8px;background:#f4f2ed;border-right-color:#e2dccc}.sidebar-label{order:0;padding:2px 5px 8px;color:#80796e;font-size:10px;letter-spacing:.08em}.sidebar-spacer{display:none}.source-add{order:1;display:flex;flex-direction:row;justify-content:center;min-height:34px;margin:0 1px 10px;padding:0 8px;border-color:#cfc5b3;border-radius:8px;background:#fffefa;color:#2b2923;font-size:11px}.source-add-mark{font-size:17px;line-height:1}.connection-list{order:2;gap:7px;padding-right:1px}.connection-group,.connection-current-label{padding:5px 5px 2px;color:#80796e;font-size:10px}.connection-room{min-height:30px;padding:5px 6px;color:#4f4b43}.connection-room:hover{background:#ebe7dc;color:#161511}.connection-room[aria-expanded=true]{background:#ebe7dc;color:#161511}.connection-tab{min-height:42px;padding:7px 8px;border-radius:8px;color:#4f4b43}.connection-tab:hover{background:#ebe7dc;color:#161511}.connection-tab.active,.connection-tab.pinned{border-color:#cab18d;background:#fff9ef;color:#161511;box-shadow:none}.connection-tab-name{font-size:11px}.connection-tab-meta{color:#80796e}.connection-dot.bound{background:#9a6a3b}.drawer-header{align-items:flex-start;padding:16px 18px 13px;border-bottom-color:#e2dccc;background:#fffefa}.eyebrow{color:#80796e;font-size:10px;letter-spacing:.08em}.title{margin-top:4px;color:#161511;font-size:19px;line-height:1.22}.connection-meta,.browser-session-context{margin-top:4px;color:#80796e;font-size:11px}.browser-session-context{color:#4f4b43}.actions{gap:6px}.status{margin-top:1px;background:#f2efe5;color:#80796e}.status.good{background:#e9f4ec;color:#3f7156}.status.bad{background:#faece9;color:#9f4c43}.compact-button,.icon-button{height:32px;border-color:#ded8ca;border-radius:8px;background:#fffefa;color:#2b2923}.compact-button:hover,.icon-button:hover{border-color:#9a6a3b;background:#fff9ef}.icon-button{width:32px}.drawer-body{padding:14px 18px 20px;background:#fffefa}.session-grid{border-color:#e2dccc;border-radius:8px;background:#f8f6f0}.session-field{min-height:54px;padding:9px 10px;border-right-color:#e2dccc}.session-label{color:#80796e}.session-value{margin-top:4px;color:#161511;font-size:12px}.work-area{margin-top:14px;padding:12px 0;border-color:#e2dccc}.work-head h3,section h3{color:#161511;font-size:13px}.work-head button{border-color:#ded8ca;background:#fffefa;color:#2b2923}.schedule-list{margin-top:9px}.schedule-card{border-left-color:#3f7156;padding-left:10px}.schedule-time{color:#161511}.schedule-meta,.schedule-next-hint{color:#80796e}.submission-bar{gap:9px;margin-top:12px}.submission-target{grid-template-columns:64px minmax(0,1fr);color:#4f4b43}.submission-target select{height:34px;border-color:#ded8ca;border-radius:8px;background:#fffefa;color:#161511}.submission-copy{padding:7px 0 7px 9px;border-left:2px solid #d8cfbe;color:#4f4b43}.submission-copy.good{border-left-color:#3f7156;color:#3f7156}.submission-copy.bad{border-left-color:#9f4c43;color:#9f4c43}.submission-button{height:36px;border-color:#2b2923;border-radius:8px;background:#2b2923}.metrics-head{margin-top:2px}.metrics-count{color:#80796e}.metrics{margin-top:8px;border-color:#e2dccc;background:#fffefa}.metric{min-height:54px;padding:8px 10px;border-color:#e8e3d8}.metrics.full .metric{min-height:48px;padding:7px 10px}.metric-label,.metrics.full .metric-label{color:#80796e}.metric-value,.metrics.full .metric-value{color:#161511;font-size:13px}.drawer-footer{padding:10px 18px;border-top-color:#e2dccc;background:#fffefa;color:#80796e}.drawer-footer strong{color:#2b2923}@media(max-width:768px){#liveDashboardDrawerPanel{top:0;right:0;bottom:0;width:100vw;border:0;border-radius:0}.drawer-shell{grid-template-columns:112px minmax(0,1fr)}.drawer-sidebar{padding:11px 7px}.drawer-header{padding:14px 14px 12px}.drawer-body{padding:12px 14px 18px}.drawer-footer{padding:10px 14px}.actions{flex-wrap:wrap;justify-content:flex-end}.status{order:3}.compact-button{padding:0 7px}.session-grid{grid-template-columns:1fr 1fr}.session-field:last-child{grid-column:1/-1;border-top:1px solid #e2dccc;border-right:0}.submission-target{grid-template-columns:1fr;gap:5px}.submission-copy{grid-column:1/-1}.submission-button{width:100%}}",
  ].join("");
  const app = document.createElement("div");
  app.id = "app";
  app.innerHTML = [
    "<button id=\"liveDashboardDrawerToggle\" type=\"button\" aria-label=\"打开直播大屏数据抽屉\">数据</button>",
    "<aside id=\"liveDashboardDrawerPanel\" aria-label=\"直播大屏数据\"><div class=\"drawer-shell\"><nav class=\"drawer-sidebar\" aria-label=\"已绑定数据连接\"><div class=\"sidebar-label\">数据连接</div><div id=\"liveDashboardDrawerConnectionList\" class=\"connection-list\"></div><div class=\"sidebar-spacer\"></div><button id=\"liveDashboardDrawerAddSource\" class=\"source-add\" type=\"button\" aria-label=\"添加数据连接\"><span class=\"source-add-mark\">＋</span><span>添加</span></button></nav>",
    "<div class=\"drawer-main\"><header class=\"drawer-header\"><div><div id=\"liveDashboardDrawerSourceType\" class=\"eyebrow\">数据连接</div><div id=\"liveDashboardDrawerTitle\" class=\"title\">未选择连接</div><div id=\"liveDashboardDrawerConnectionMeta\" class=\"connection-meta\">平台 + 全局账号</div><div id=\"liveDashboardDrawerBrowserSession\" class=\"browser-session-context\">当前浏览器会话：正在识别…</div></div><div class=\"actions\"><span id=\"liveDashboardDrawerStatus\" class=\"status\">读取中</span><button id=\"liveDashboardDrawerReconnect\" class=\"compact-button\" type=\"button\" hidden>连接当前页</button><button id=\"liveDashboardDrawerOpenSession\" class=\"compact-button\" type=\"button\" hidden>\u6253\u5f00\u4f1a\u8bdd</button><button id=\"liveDashboardDrawerEditSource\" class=\"icon-button\" type=\"button\" aria-label=\"编辑连接\" title=\"编辑连接\">⋯</button><button id=\"liveDashboardDrawerClose\" class=\"icon-button\" type=\"button\" aria-label=\"收起直播大屏数据\">×</button></div></header>",
    "<div class=\"drawer-body\"><div id=\"liveDashboardDrawerCompass\" class=\"source-view\"><div class=\"session-grid\"><div class=\"session-field\"><span class=\"session-label\">开播</span><strong id=\"liveDashboardDrawerStart\" class=\"session-value\">—</strong></div><div class=\"session-field\"><span class=\"session-label\">结束</span><strong id=\"liveDashboardDrawerEnd\" class=\"session-value\">—</strong></div><div class=\"session-field\"><span class=\"session-label\">最近同步</span><strong id=\"liveDashboardDrawerUpdated\" class=\"session-value\">—</strong></div></div><section class=\"work-area\"><div class=\"work-head\"><h3>当前排班</h3><button id=\"liveDashboardDrawerScheduleRefresh\" type=\"button\" aria-label=\"刷新排班\">刷新</button></div><div id=\"liveDashboardDrawerScheduleList\" class=\"schedule-list\">正在读取排班…</div><section id=\"liveDashboardAutoUploadWorkspace\" class=\"auto-upload-workspace\" aria-labelledby=\"liveDashboardAutoUploadTitle\"><div class=\"auto-upload-head\"><div><span class=\"auto-upload-kicker\">自动上传</span><h3 id=\"liveDashboardAutoUploadTitle\" tabindex=\"-1\">当前自动任务</h3></div><span id=\"liveDashboardAutoUploadBadge\" class=\"auto-upload-badge\">读取中</span></div><div id=\"liveDashboardAutoUploadTarget\" class=\"auto-upload-target\">正在读取该连接的实际数据单…</div><div class=\"auto-upload-policy\"><span>结束后延迟</span><div class=\"auto-upload-delay\"><input id=\"liveDashboardAutoUploadDelay\" type=\"number\" min=\"0\" max=\"15\" step=\"1\" inputmode=\"numeric\" aria-label=\"自动上传延迟分钟数\"><span>分钟</span></div></div><div id=\"liveDashboardAutoUploadLatest\" class=\"auto-upload-latest\">尚无自动上传结果。</div><button id=\"liveDashboardAutoUploadRetry\" class=\"auto-upload-retry\" type=\"button\" hidden>立即重试</button></section><div class=\"submission-bar\"><label id=\"liveDashboardDrawerDataSheetField\" class=\"submission-target\"><span>手动写入（兜底）</span><select id=\"liveDashboardDrawerDataSheet\"><option value=\"\">请选择今天的数据单</option></select></label><span id=\"liveDashboardDrawerSubmissionStatus\" class=\"submission-copy\">请选择要写入的数据单。</span><button id=\"liveDashboardDrawerSubmit\" class=\"submission-button\" type=\"button\" disabled>提交所选数据单</button></div></section><section><div class='metrics-head'><h3 id='liveDashboardDrawerMetricsTitle'>核心指标</h3><span id='liveDashboardDrawerMetricsCount' class='metrics-count'></span></div><div id='liveDashboardDrawerMetrics' class='metrics'></div></section></div>",
    "<div id=\"liveDashboardDrawerConnectionOverview\" class=\"source-view connection-overview\" hidden><strong id=\"liveDashboardDrawerConnectionOverviewTitle\">巨量千川</strong><span id=\"liveDashboardDrawerConnectionOverviewCopy\">选择连接后显示会话与页面状态。</span></div><div id=\"liveDashboardDrawerSourceConfig\" class=\"source-view\" hidden><section class=\"source-config-panel\"><div id=\"liveDashboardSourceConfigTitle\" class=\"source-config-title\">添加连接</div><div class=\"source-config-copy\">每个数据连接由“平台 + 直播间 + 账号”唯一确定；浏览器会话只保存登录态和负责打开页面。</div><div id=\"liveDashboardSourceTypeSwitch\" class=\"source-type-switch\"><button id=\"liveDashboardSourceTypeCompass\" class=\"active\" type=\"button\" aria-pressed=\"true\">抖音罗盘</button><button id=\"liveDashboardSourceTypeQianchuan\" type=\"button\" aria-pressed=\"false\">巨量千川</button><button id=\"liveDashboardSourceTypeShop\" type=\"button\" aria-pressed=\"false\">抖店</button></div><div id=\"liveDashboardSourceScopeGrid\" class=\"binding-grid\"><label class=\"binding-field\">直播间<select id=\"liveDashboardSourceRoom\"><option value=\"\">正在读取直播间…</option></select></label><label class=\"binding-field\">账号<select id=\"liveDashboardSourceAccount\"><option value=\"\">请先选择直播间</option></select></label></div><div id=\"liveDashboardSourceBoundSession\" class=\"bound-session\" hidden><span class=\"bound-session-label\">当前所属会话</span><strong id=\"liveDashboardSourceBoundSessionName\">—</strong><span id=\"liveDashboardSourceBoundSessionCopy\">连接页面只会在此会话中打开。</span></div><div id=\"liveDashboardSourceSessionModeField\" class=\"binding-field binding-session-field\"><span>选择登录会话</span><div class=\"session-mode-grid\"><button id=\"liveDashboardSourceUseCurrentSession\" class=\"active\" type=\"button\">默认浏览器</button><button id=\"liveDashboardSourceUseExistingSession\" type=\"button\">已有独立会话</button><button id=\"liveDashboardSourceUseNewSession\" type=\"button\">新建独立会话</button></div></div><label id=\"liveDashboardSourceExistingSessionField\" class=\"binding-field binding-session-field\" hidden>选择已有会话<select id=\"liveDashboardSourceSessionSelect\"><option value=\"\">正在读取会话…</option></select></label><label id=\"liveDashboardSourceNewSessionField\" class=\"binding-field binding-session-field\" hidden>新建独立会话名（可选）<input id=\"liveDashboardSourceSessionLabel\" type=\"text\" maxlength=\"48\" placeholder=\"例如：水泵小号 罗盘\"></label><div id=\"liveDashboardSourceSessionPolicy\" class=\"session-policy\">连接只能在所属浏览器会话中读写。</div><div id=\"liveDashboardBindingWizard\" class=\"binding-wizard\" role=\"status\" aria-live=\"polite\" hidden><div class=\"binding-wizard-summary\"><div class=\"binding-wizard-summary-copy\"><div class=\"binding-wizard-kicker\">正在绑定的数据连接</div><div id=\"liveDashboardBindingWizardIdentity\" class=\"binding-wizard-identity\">—</div></div><span id=\"liveDashboardBindingWizardSession\" class=\"binding-wizard-session\">独立会话</span></div><div id=\"liveDashboardBindingWizardSteps\" class=\"binding-steps\"><div class=\"binding-step\" data-binding-step=\"0\"><span class=\"binding-step-mark\">1</span><span class=\"binding-step-title\">预留数据连接</span></div><div class=\"binding-step\" data-binding-step=\"1\"><span class=\"binding-step-mark\">2</span><span class=\"binding-step-title\">绑定独立会话</span></div><div class=\"binding-step\" data-binding-step=\"2\"><span class=\"binding-step-mark\">3</span><span class=\"binding-step-title\">连接实际页面</span></div></div><div id=\"liveDashboardBindingWizardState\" class=\"binding-wizard-state pending\"><div class=\"binding-wizard-state-head\"><span class=\"binding-wizard-state-dot\" aria-hidden=\"true\"></span><strong id=\"liveDashboardBindingWizardTitle\" tabindex=\"-1\">正在准备</strong></div><div id=\"liveDashboardBindingWizardDetail\" class=\"binding-wizard-detail\">正在读取绑定状态…</div><div id=\"liveDashboardBindingWizardAlert\" class=\"binding-wizard-alert\" role=\"alert\" hidden></div><div class=\"binding-wizard-actions\"><button id=\"liveDashboardBindingWizardPrimary\" class=\"primary\" type=\"button\">检查连接状态</button><button id=\"liveDashboardBindingWizardCheck\" type=\"button\">检查状态</button><button id=\"liveDashboardBindingWizardCancel\" class=\"danger\" type=\"button\">取消本次设置</button></div></div></div><div id=\"liveDashboardSourceConfigStatus\" class=\"source-config-status\">请选择直播间和账号。</div><div id=\"liveDashboardSourceConfigActions\" class=\"source-config-actions\"><button id=\"liveDashboardSourceDelete\" class=\"danger\" type=\"button\" hidden>\u5220\u9664\u8fde\u63a5</button><button id=\"liveDashboardSourceUnbind\" type=\"button\" hidden>\u89e3\u9664\u7ed1\u5b9a</button><button id=\"liveDashboardSourceCreateSession\" type=\"button\">\u65b0\u5efa\u72ec\u7acb\u4f1a\u8bdd</button><button id=\"liveDashboardSourceCancel\" type=\"button\">\u53d6\u6d88</button><button id=\"liveDashboardSourceSave\" class=\"primary\" type=\"button\">保存连接</button></div></section></div></div>",
    "<footer class=\"drawer-footer\"><span id=\"liveDashboardDrawerSync\">等待同步</span><div class=\"drawer-footer-actions\"><button id=\"liveDashboardDrawerUnbind\" class=\"footer-danger-button\" type=\"button\" hidden>解除绑定</button><strong>本场结构化数据</strong></div></footer></div></div></aside>",
  ].join("");
  shadowRoot.append(style, app);
  style.textContent += ".auto-upload-workspace{display:grid;gap:9px;margin-top:14px;padding:12px;border:1px solid #d9cfbd;border-radius:10px;background:#f8f5ed}.auto-upload-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}.auto-upload-kicker{display:block;color:#80796e;font-size:10px;font-weight:800;letter-spacing:.08em}.auto-upload-head h3{margin-top:3px}.auto-upload-badge{flex:0 0 auto;border-radius:999px;padding:4px 7px;background:#eee8dc;color:#5f594e;font-size:11px;font-weight:800}.auto-upload-badge.good{background:#e9f4ec;color:#3f7156}.auto-upload-badge.warn{background:#faeee3;color:#8a572e}.auto-upload-badge.bad{background:#faece9;color:#9f4c43}.auto-upload-target,.auto-upload-latest{min-height:34px;padding:8px 9px;border-left:2px solid #c9b791;background:#fffefa;color:#4f4b43;font-size:11px;line-height:1.5}.auto-upload-latest{border-left-color:#d8cfbe}.auto-upload-policy{display:flex;align-items:center;justify-content:space-between;gap:10px;color:#4f4b43;font-size:11px;font-weight:800}.auto-upload-delay{display:flex;align-items:center;gap:5px}.auto-upload-delay input:disabled{opacity:.5;cursor:not-allowed}.auto-upload-delay input{width:62px;height:28px;border:1px solid #ded8ca;border-radius:7px;background:#fffefa;color:#161511;text-align:center;font:inherit;font-variant-numeric:tabular-nums}.auto-upload-delay span{color:#80796e}.auto-upload-retry{justify-self:end;height:34px;border:1px solid #9f4c43;border-radius:8px;padding:0 10px;background:#fffefa;color:#9f4c43;font-size:12px;font-weight:800;cursor:pointer}.auto-upload-retry:disabled{opacity:.55;cursor:wait}@media(max-width:768px){.auto-upload-policy{align-items:flex-start;flex-direction:column}.auto-upload-delay{width:100%}.auto-upload-delay input{flex:0 0 66px}}";
  style.textContent += ".auto-upload-delay input{width:66px;height:44px;min-width:66px}.auto-upload-retry{min-height:44px}.drawer-footer{align-items:center}.drawer-footer-actions{display:flex;align-items:center;gap:8px;margin-left:auto}.footer-danger-button{height:30px;border:1px solid #c87a70;border-radius:8px;padding:0 9px;background:#fffefa;color:#9f4c43;font-size:11px;font-weight:800;cursor:pointer}.footer-danger-button:hover{background:#faece9}.footer-danger-button:disabled{cursor:wait;opacity:.6}";
  style.textContent += ".binding-grid-single{grid-template-columns:1fr}.account-scope{display:grid;gap:4px;margin-top:10px;border:1px solid #ded8ca;border-radius:8px;padding:9px 10px;background:#f8f6f0}.account-scope-label{color:#80796e;font-size:10px;font-weight:800}.account-scope strong{color:#161511;font-size:12px}.account-scope span:last-child{color:#80796e;font-size:11px;line-height:1.4}";
  const refs = {
    app, host,
    toggle: app.querySelector("#liveDashboardDrawerToggle"), close: app.querySelector("#liveDashboardDrawerClose"), status: app.querySelector("#liveDashboardDrawerStatus"), sourceType: app.querySelector("#liveDashboardDrawerSourceType"), title: app.querySelector("#liveDashboardDrawerTitle"), connectionMeta: app.querySelector("#liveDashboardDrawerConnectionMeta"), browserSession: app.querySelector("#liveDashboardDrawerBrowserSession"), connectionList: app.querySelector("#liveDashboardDrawerConnectionList"), addSource: app.querySelector("#liveDashboardDrawerAddSource"), compassView: app.querySelector("#liveDashboardDrawerCompass"), connectionOverview: app.querySelector("#liveDashboardDrawerConnectionOverview"), connectionOverviewTitle: app.querySelector("#liveDashboardDrawerConnectionOverviewTitle"), connectionOverviewCopy: app.querySelector("#liveDashboardDrawerConnectionOverviewCopy"), configView: app.querySelector("#liveDashboardDrawerSourceConfig"), configTitle: app.querySelector("#liveDashboardSourceConfigTitle"), start: app.querySelector("#liveDashboardDrawerStart"), end: app.querySelector("#liveDashboardDrawerEnd"), updated: app.querySelector("#liveDashboardDrawerUpdated"), metricsTitle: app.querySelector("#liveDashboardDrawerMetricsTitle"), metricsCount: app.querySelector("#liveDashboardDrawerMetricsCount"), metrics: app.querySelector("#liveDashboardDrawerMetrics"), sync: app.querySelector("#liveDashboardDrawerSync"), reconnect: app.querySelector("#liveDashboardDrawerReconnect"), openSession: app.querySelector("#liveDashboardDrawerOpenSession"), editSource: app.querySelector("#liveDashboardDrawerEditSource"), drawerUnbind: app.querySelector("#liveDashboardDrawerUnbind"), dataSheetField: app.querySelector("#liveDashboardDrawerDataSheetField"), dataSheet: app.querySelector("#liveDashboardDrawerDataSheet"), submissionStatus: app.querySelector("#liveDashboardDrawerSubmissionStatus"), submit: app.querySelector("#liveDashboardDrawerSubmit"), scheduleRefresh: app.querySelector("#liveDashboardDrawerScheduleRefresh"), scheduleList: app.querySelector("#liveDashboardDrawerScheduleList"), sourceTypeCompass: app.querySelector("#liveDashboardSourceTypeCompass"), sourceTypeQianchuan: app.querySelector("#liveDashboardSourceTypeQianchuan"), sourceTypeShop: app.querySelector("#liveDashboardSourceTypeShop"), sourceRoom: app.querySelector("#liveDashboardSourceRoom"), sourceAccount: app.querySelector("#liveDashboardSourceAccount"), sourceSessionLabel: app.querySelector("#liveDashboardSourceSessionLabel"), sourceBoundSession: app.querySelector("#liveDashboardSourceBoundSession"), sourceBoundSessionName: app.querySelector("#liveDashboardSourceBoundSessionName"), sourceBoundSessionCopy: app.querySelector("#liveDashboardSourceBoundSessionCopy"), sourceSessionModeField: app.querySelector("#liveDashboardSourceSessionModeField"), sourceUseCurrentSession: app.querySelector("#liveDashboardSourceUseCurrentSession"), sourceUseExistingSession: app.querySelector("#liveDashboardSourceUseExistingSession"), sourceUseNewSession: app.querySelector("#liveDashboardSourceUseNewSession"), sourceExistingSessionField: app.querySelector("#liveDashboardSourceExistingSessionField"), sourceNewSessionField: app.querySelector("#liveDashboardSourceNewSessionField"), sourceSessionSelect: app.querySelector("#liveDashboardSourceSessionSelect"), sourceSessionPolicy: app.querySelector("#liveDashboardSourceSessionPolicy"), sourceDelete: app.querySelector("#liveDashboardSourceDelete"), sourceUnbind: app.querySelector("#liveDashboardSourceUnbind"), sourceCreateSession: app.querySelector("#liveDashboardSourceCreateSession"), sourceConfigStatus: app.querySelector("#liveDashboardSourceConfigStatus"), sourceCancel: app.querySelector("#liveDashboardSourceCancel"), sourceSave: app.querySelector("#liveDashboardSourceSave"), sourceTypeSwitch: app.querySelector("#liveDashboardSourceTypeSwitch"), sourceScopeGrid: app.querySelector("#liveDashboardSourceScopeGrid"), sourceConfigActions: app.querySelector("#liveDashboardSourceConfigActions"), bindingWizard: app.querySelector("#liveDashboardBindingWizard"), bindingWizardIdentity: app.querySelector("#liveDashboardBindingWizardIdentity"), bindingWizardSession: app.querySelector("#liveDashboardBindingWizardSession"), bindingWizardSteps: app.querySelector("#liveDashboardBindingWizardSteps"), bindingWizardState: app.querySelector("#liveDashboardBindingWizardState"), bindingWizardTitle: app.querySelector("#liveDashboardBindingWizardTitle"), bindingWizardDetail: app.querySelector("#liveDashboardBindingWizardDetail"), bindingWizardAlert: app.querySelector("#liveDashboardBindingWizardAlert"), bindingWizardPrimary: app.querySelector("#liveDashboardBindingWizardPrimary"), bindingWizardCheck: app.querySelector("#liveDashboardBindingWizardCheck"), bindingWizardCancel: app.querySelector("#liveDashboardBindingWizardCancel"),
  };
  Object.assign(refs, {
    autoUploadWorkspace: app.querySelector("#liveDashboardAutoUploadWorkspace"),
    autoUploadTitle: app.querySelector("#liveDashboardAutoUploadTitle"),
    autoUploadBadge: app.querySelector("#liveDashboardAutoUploadBadge"),
    autoUploadTarget: app.querySelector("#liveDashboardAutoUploadTarget"),
    autoUploadDelay: app.querySelector("#liveDashboardAutoUploadDelay"),
    autoUploadLatest: app.querySelector("#liveDashboardAutoUploadLatest"),
    autoUploadRetry: app.querySelector("#liveDashboardAutoUploadRetry"),
  });
  refs.channelRelease = document.createElement("button");
  refs.channelRelease.type = "button";
  refs.channelRelease.className = "compact-button";
  refs.channelRelease.textContent = "释放采集通道";
  refs.channelRelease.hidden = true;
  refs.openSession.after(refs.channelRelease);
  // 连接身份已升级为“平台 + 全局账号”。保留隐藏 roomName 仅给旧服务端别名兼容，
  // 不让运营在此选择直播间，实际目标由账号和排班时段在服务端判定。
  refs.sourceRoom?.closest("label")?.remove();
  refs.sourceScopeGrid?.classList.add("binding-grid-single");
  const sourceConfigCopy = refs.configView?.querySelector(".source-config-copy");
  if (sourceConfigCopy) {
    sourceConfigCopy.textContent = "每个数据连接由“平台 + 全局账号”唯一确定；直播间由排班自动判定，浏览器会话只保存登录态和负责打开页面。";
  }
  if (refs.sourceConfigStatus) refs.sourceConfigStatus.textContent = "请选择已确认的全局账号。";
  const accountScope = document.createElement("div");
  accountScope.id = "liveDashboardSourceAccountScope";
  accountScope.className = "account-scope";
  accountScope.hidden = true;
  accountScope.innerHTML = "<span class=\"account-scope-label\">可用排班直播间</span><strong id=\"liveDashboardSourceAccountScopeName\">—</strong><span id=\"liveDashboardSourceAccountScopeCopy\">直播间由排班自动判定。</span>";
  refs.sourceScopeGrid?.after(accountScope);
  Object.assign(refs, {
    sourceAccountScope: accountScope,
    sourceAccountScopeName: accountScope.querySelector("#liveDashboardSourceAccountScopeName"),
    sourceAccountScopeCopy: accountScope.querySelector("#liveDashboardSourceAccountScopeCopy"),
  });
  refs.autoUploadTarget?.setAttribute("aria-live", "polite");
  refs.autoUploadLatest?.setAttribute("aria-live", "polite");
  let activeView = "data";
  const setView = (view = "data") => {
    activeView = view;
    const selected = selectedLiveDashboardDataSource();
    const isConfig = view === "config";
    const showCurrentPageData = Boolean(
      !isConfig &&
        selected &&
        selected.sourceType !== "shop" &&
        selected.sourceType === liveDashboardPageSourceType()
    );
    refs.addSource.classList.toggle("active", isConfig);
    refs.compassView.hidden = !showCurrentPageData;
    refs.connectionOverview.hidden = isConfig || showCurrentPageData;
    refs.configView.hidden = !isConfig;
    if (isConfig) {
      renderLiveDashboardSourceConfig();
      scheduleLiveDashboardBindingWizardPoll();
    } else {
      stopLiveDashboardBindingWizardPoll();
    }
    setLiveDashboardAutoUploadRefresh(!isConfig && app.classList.contains("is-open"));
  };
  const setOpen = (open) => {
    app.classList.toggle("is-open", open);
    refs.toggle.setAttribute("aria-expanded", String(open));
    if (open && activeView === "config") scheduleLiveDashboardBindingWizardPoll();
    else if (!open) stopLiveDashboardBindingWizardPoll();
    setLiveDashboardAutoUploadRefresh(Boolean(open) && activeView === "data");
  };
  refs.toggle.addEventListener("click", () => setOpen(true));
  refs.close.addEventListener("click", () => { setOpen(false); refs.toggle.focus(); });
  refs.addSource.addEventListener("click", () => openLiveDashboardSourceConfig({ isNew: true }));
  refs.editSource.addEventListener("click", () => openLiveDashboardSourceConfig());
  refs.reconnect.addEventListener("click", () => {
    const rebindConnectionId = liveDashboardRebindConnectionId();
    if (rebindConnectionId) {
      openLiveDashboardSourceConfig({ isNew: true, rebindConnectionId });
      return;
    }
    reconnectLiveDashboardBinding();
  });
  refs.openSession.addEventListener("click", () => openLiveDashboardSourceSession());
  refs.drawerUnbind.addEventListener("click", () => unbindLiveDashboardSource({ trigger: refs.drawerUnbind }));
  refs.channelRelease.addEventListener("click", async () => {
    const source = selectedLiveDashboardDataSource();
    if (!source?.id) return;
    const paused = Boolean(liveDashboardBindingState.submission?.autoUpload?.policy?.paused);
    refs.channelRelease.disabled = true;
    try {
      const response = await sendRuntimeMessage({
        type: paused ? "BROWSER_SESSION_CAPTURE_CHANNEL_RESUME" : "BROWSER_SESSION_CAPTURE_CHANNEL_RELEASE",
        payload: { sourceId: source.id },
      });
      if (Array.isArray(response.data?.sources)) liveDashboardBindingState.sources = response.data.sources;
      await loadLiveDashboardBinding();
      refs.sync.textContent = paused
        ? "已恢复自动采集；下次任务到期时重新申请通道。"
        : "已释放采集通道并暂停本会话自动采集；保存的链接仍保留。";
    } catch (error) {
      refs.sync.textContent = error.message || "释放采集通道失败";
    } finally {
      refs.channelRelease.disabled = false;
    }
  });
  refs.dataSheet.addEventListener("change", () => {
    liveDashboardBindingState.selectedManualDataSheetId = String(refs.dataSheet.value || "");
    liveDashboardSubmissionMessage(selectedLiveDashboardManualDataSheet());
  });
  refs.autoUploadDelay.addEventListener("change", () => saveLiveDashboardAutoUploadPolicy());
  refs.autoUploadRetry.addEventListener("click", () => retryLiveDashboardAutoUpload());
  refs.submit.addEventListener("click", () => submitLiveDashboardNow());
  refs.scheduleRefresh.addEventListener("click", async () => { refs.scheduleRefresh.disabled = true; try { await loadLiveDashboardBinding(); } finally { refs.scheduleRefresh.disabled = false; } });
  const selectSourceType = (sourceType) => {
    liveDashboardSourceDraft.sourceType = sourceType;
    liveDashboardSourceDraft.sessionContainerId = "";
    renderLiveDashboardSourceConfig();
  };
  const selectSessionMode = (sessionMode) => {
    liveDashboardSourceDraft.sessionMode = sessionMode;
    renderLiveDashboardSourceConfig();
  };
  refs.sourceTypeCompass.addEventListener("click", () => selectSourceType("compass"));
  refs.sourceTypeQianchuan.addEventListener("click", () => selectSourceType("qianchuan"));
  // 抖店只通过插件绑定同行采集会话，不能在直播看板抽屉创建数据连接。
  refs.sourceTypeShop.remove();
  refs.sourceTypeShop.addEventListener("click", () => selectSourceType("shop"));
  refs.sourceUseCurrentSession.addEventListener("click", () => selectSessionMode("current"));
  refs.sourceUseExistingSession.addEventListener("click", () => selectSessionMode("existing"));
  refs.sourceUseNewSession.addEventListener("click", () => selectSessionMode("new"));
  refs.sourceAccount.addEventListener("change", () => {
    const account = liveDashboardAccountById(refs.sourceAccount.value);
    const previousAccountId = Number(liveDashboardSourceDraft.accountId) || null;
    liveDashboardSourceDraft.accountName = account?.displayName || "";
    liveDashboardSourceDraft.accountId = Number(account?.id) || null;
    liveDashboardSourceDraft.roomName = liveDashboardLegacyRoomNameForAccount(
      liveDashboardSourceDraft.accountId,
      previousAccountId === liveDashboardSourceDraft.accountId
        ? liveDashboardSourceDraft.roomName
        : ""
    );
    renderLiveDashboardSourceConfig();
  });
  refs.sourceSessionSelect.addEventListener("change", () => { liveDashboardSourceDraft.sessionContainerId = refs.sourceSessionSelect.value; renderLiveDashboardSourceConfig(); });
  refs.sourceSessionLabel.addEventListener("input", () => { liveDashboardSourceDraft.sessionLabel = refs.sourceSessionLabel.value; });
  refs.sourceDelete.addEventListener("click", () => deleteLiveDashboardSource());
  refs.sourceUnbind.addEventListener("click", () => unbindLiveDashboardSource());
  refs.sourceCreateSession.addEventListener("click", () => createLiveDashboardSourceSession());
  refs.bindingWizardPrimary.addEventListener("click", () => runLiveDashboardBindingWizardPrimaryAction());
  refs.bindingWizardCheck.addEventListener("click", () => refreshLiveDashboardBindingWizard({ manual: true }));
  refs.bindingWizardCancel.addEventListener("click", () => cancelLiveDashboardBindingWizard());
  registerPageListener(document, "visibilitychange", () => {
    if (document.visibilityState === "visible") {
      scheduleLiveDashboardBindingWizardPoll();
      setLiveDashboardAutoUploadRefresh(
        Boolean(liveDashboardDrawer?.refs?.app.classList.contains("is-open")) && liveDashboardDrawer?.activeView === "data"
      );
    } else {
      stopLiveDashboardBindingWizardPoll();
      setLiveDashboardAutoUploadRefresh(false);
    }
  });
  refs.sourceCancel.addEventListener("click", () => setView("data"));
  refs.sourceSave.addEventListener("click", () => saveLiveDashboardSourceConfig());

  document.documentElement.appendChild(host);
  liveDashboardDrawer = { refs, host, setOpen, setView, get activeView() { return activeView; } };
  setOpen(false);
  loadLiveDashboardBinding().catch(() => {});
  return liveDashboardDrawer;
}
function normalizeLiveDashboardBindingRooms(rooms = []) {
  const seen = new Set();
  return (Array.isArray(rooms) ? rooms : [])
    .map((room) => {
      const accounts = (Array.isArray(room?.accounts) ? room.accounts : [])
        .map((account) => ({
          id: Number(account?.id),
          displayName: String(account?.displayName ?? account?.display_name ?? "").trim(),
          status: String(account?.status || "").trim(),
        }))
        .filter((account) => Number.isSafeInteger(account.id) && account.id > 0 && account.displayName && account.status === "confirmed");
      const accountNames = accounts.length
        ? accounts.map((account) => account.displayName)
        : (Array.isArray(room?.accountNames)
          ? room.accountNames
          : Array.isArray(room?.account_names)
            ? room.account_names
            : [])
          .map((accountName) => String(accountName || "").trim())
          .filter(Boolean);
      return {
        name: String(room?.name || room || "").trim(),
        slotIndex: Number(room?.slotIndex ?? room?.slot_index ?? 0),
        accounts,
        accountNames: [...new Set(accountNames)],
      };
    })
    .filter((room) => {
      if (!room.name || seen.has(room.name)) return false;
      seen.add(room.name);
      return true;
    })
    .sort((left, right) => left.slotIndex - right.slotIndex || left.name.localeCompare(right.name, "zh-Hans-CN"));
}

function normalizeLiveDashboardBindingAccounts(accounts = []) {
  const seen = new Set();
  return (Array.isArray(accounts) ? accounts : [])
    .map((account) => ({
      id: Number(account?.id),
      displayName: String(account?.displayName ?? account?.display_name ?? "").trim(),
      status: String(account?.status || "").trim(),
      roomNames: (Array.isArray(account?.roomNames) ? account.roomNames : account?.room_names || [])
        .map((roomName) => String(roomName || "").trim())
        .filter(Boolean),
    }))
    .filter((account) => {
      if (!Number.isSafeInteger(account.id) || account.id <= 0 || !account.displayName || account.status !== "confirmed") {
        return false;
      }
      if (seen.has(account.id)) return false;
      seen.add(account.id);
      return true;
    })
    .map((account) => ({
      ...account,
      roomNames: [...new Set(account.roomNames)],
    }))
    .sort((left, right) => left.displayName.localeCompare(right.displayName, "zh-Hans-CN") || left.id - right.id);
}

function liveDashboardAccountById(accountId) {
  const normalizedAccountId = Number(accountId);
  if (!Number.isSafeInteger(normalizedAccountId) || normalizedAccountId <= 0) return null;
  return liveDashboardBindingState.accounts.find((account) => account.id === normalizedAccountId) || null;
}

function liveDashboardAccountRoomNames(accountId, historicalRoomName = "") {
  const normalizedAccountId = Number(accountId);
  const names = [];
  const account = liveDashboardAccountById(normalizedAccountId);
  if (account?.roomNames?.length) names.push(...account.roomNames);
  liveDashboardBindingState.rooms.forEach((room) => {
    if ((room.accounts || []).some((candidate) => Number(candidate.id) === normalizedAccountId)) {
      names.push(room.name);
    }
  });
  const historical = String(historicalRoomName || "").trim();
  if (historical) names.push(historical);
  return [...new Set(names.filter(Boolean))];
}

function liveDashboardLegacyRoomNameForAccount(accountId, historicalRoomName = "") {
  const roomNames = liveDashboardAccountRoomNames(accountId, historicalRoomName);
  const historical = String(historicalRoomName || "").trim();
  return roomNames.includes(historical) ? historical : roomNames[0] || "";
}

function liveDashboardAccountOptions(selectedSource = null) {
  const accounts = [...liveDashboardBindingState.accounts];
  const selectedId = Number(liveDashboardSourceDraft.accountId || selectedSource?.accountId);
  const selectedName = String(liveDashboardSourceDraft.accountName || selectedSource?.accountName || "").trim();
  if (
    Number.isSafeInteger(selectedId) &&
    selectedId > 0 &&
    selectedName &&
    !accounts.some((account) => account.id === selectedId)
  ) {
    accounts.push({
      id: selectedId,
      displayName: selectedName,
      status: "legacy",
      roomNames: liveDashboardAccountRoomNames(selectedId, liveDashboardSourceDraft.roomName || selectedSource?.roomName),
    });
  }
  return accounts.sort((left, right) => left.displayName.localeCompare(right.displayName, "zh-Hans-CN") || left.id - right.id);
}

function currentLiveDashboardRoomId() {
  try {
    return new URL(location.href).searchParams.get("live_room_id") || "";
  } catch {
    return "";
  }
}

function liveDashboardPageSourceType() {
  if (location.hostname === "qianchuan.jinritemai.com") return "qianchuan";
  if (location.hostname === "compass.jinritemai.com") return "compass";
  if (location.hostname === "buyin.jinritemai.com") return "buyin";
  if (isShopBusinessPage()) return "shop";
  return "";
}

function liveDashboardProfileIdForSource(source = {}) {
  if (source.sourceType === "qianchuan") return "qianchuan_dashboard";
  if (source.sourceType === "compass") return "compass_live_dashboard";
  return "";
}

function liveDashboardPageMatchesSource(source = {}, executor = liveDashboardExecutorForSource(source)) {
  const sourceType = String(source.sourceType || "").trim();
  if (!sourceType || sourceType !== liveDashboardPageSourceType() || sourceType === "shop") return false;
  const boundUrl = executor?.runtimeTarget?.pageUrl || executor?.pageUrl || "";
  return Boolean(
    boundUrl &&
      globalThis.LiveDashboardPageScope?.sameDashboardPageUrl?.(sourceType, location.href, boundUrl)
  );
}

function isCurrentLiveDashboardExecutor(executor = {}) {
  const expectedSourceType = liveDashboardPageSourceType();
  if (!expectedSourceType || executor.profileId !== liveDashboardProfileIdForSource({ sourceType: expectedSourceType })) return false;
  const source = liveDashboardBindingState.sources.find(
    (item) => item.sourceType === expectedSourceType &&
      liveDashboardExecutorMatchesSource(executor, item)
  );
  return liveDashboardPageMatchesSource(source || { sourceType: expectedSourceType }, executor);
}

function currentLiveDashboardDataSource() {
  const executor = liveDashboardBindingState.currentExecutor;
  if (!executor) return null;
  const sourceType = liveDashboardPageSourceType();
  return (
    liveDashboardBindingState.sources.find(
      (source) =>
        source.sourceType === sourceType &&
        liveDashboardExecutorMatchesSource(executor, source)
    ) || null
  );
}

const LIVE_DASHBOARD_SOURCE_TYPES = [
  ["compass", "抖音罗盘"],
  ["qianchuan", "巨量千川"],
];

function liveDashboardSourceTypeLabel(sourceType = "") {
  return LIVE_DASHBOARD_SOURCE_TYPES.find(([value]) => value === sourceType)?.[1] || "数据连接";
}

function liveDashboardSourceLabel(source = {}) {
  // accountName 是历史兼容键；标题和侧边栏必须始终以全局账号展示名为准。
  const account = liveDashboardAccountById(source.accountId);
  const canonicalDisplayName = String(account?.displayName || "").trim();
  const accountDisplayName = String(source.accountDisplayName || "").trim();
  const accountName = String(source.accountName || "").trim();
  return canonicalDisplayName || accountDisplayName || accountName || "未选账号";
}

function liveDashboardSessionContext() {
  return liveDashboardBindingState.launcher?.context || {};
}

function liveDashboardSessionLabel(source = {}) {
  const container = source?.sessionContainer || {};
  if (container.mode === "shared") return "默认浏览器";
  return String(container.label || "独立浏览器会话").trim() || "独立浏览器会话";
}

function liveDashboardConnectionMeta(source = {}) {
  if (!source?.id) return "平台 + 账号（直播间为可用范围）";
  if (source.bindingStatus === "unbound") return "未绑定浏览器会话";
  const sessionLabel = liveDashboardSessionLabel(source);
  if (isSelectedLiveDashboardPageConnected(source)) return "会话：" + sessionLabel + " · 当前页已连接";
  if (isCurrentLiveDashboardConnection(source)) return "会话：" + sessionLabel + " · 当前浏览器";
  return "会话：" + sessionLabel;
}

function liveDashboardCurrentBrowserSessionMeta() {
  const context = liveDashboardSessionContext();
  const label = String(context.label || "").trim();
  if (String(context.containerId || "").trim()) {
    return "当前浏览器会话：" + (label || "独立账号会话");
  }
  return "当前浏览器会话：未识别";
}

function liveDashboardCurrentSessionContainerId() {
  return String(liveDashboardSessionContext().containerId || "").trim();
}

function isCurrentLiveDashboardConnection(source = selectedLiveDashboardDataSource()) {
  return Boolean(
    source &&
      source.sourceType === liveDashboardPageSourceType() &&
      source.bindingStatus !== "unbound" &&
      source.sessionContainerId &&
      source.sessionContainerId === liveDashboardCurrentSessionContainerId()
  );
}

function liveDashboardConnectionState(source = {}) {
  if (!source || source.bindingStatus === "unbound") return { label: "待绑定", tone: "wait" };
  if (isSelectedLiveDashboardPageConnected(source)) return { label: "当前页", tone: "live" };
  if (isCurrentLiveDashboardConnection(source)) return { label: "当前会话", tone: "live" };
  return { label: "已绑定", tone: "bound" };
}

function liveDashboardRoomName(source = {}) {
  return String(source.roomName || "").trim() || "未命名直播间";
}

function liveDashboardConnectionSortRank(source = {}) {
  if (source.id === liveDashboardBindingState.selectedSourceId) return 0;
  const state = liveDashboardConnectionState(source);
  if (state.label === "当前页") return 1;
  if (state.label === "当前会话") return 2;
  if (state.label === "已绑定") return 3;
  return 4;
}

function liveDashboardConnectionGroups(sources = []) {
  const groups = new Map();
  sources.forEach((source) => {
    const sourceType = String(source.sourceType || "").trim();
    const group = groups.get(sourceType) || { sourceType, sources: [] };
    group.sources.push(source);
    groups.set(sourceType, group);
  });
  return Array.from(groups.values())
    .map((group) => ({
      ...group,
      sources: group.sources.sort((left, right) => {
        const rankDifference = liveDashboardConnectionSortRank(left) - liveDashboardConnectionSortRank(right);
        if (rankDifference) return rankDifference;
        return liveDashboardSourceLabel(left).localeCompare(liveDashboardSourceLabel(right), "zh-CN");
      }),
    }))
    .sort((left, right) =>
      liveDashboardSourceTypeLabel(left.sourceType).localeCompare(
        liveDashboardSourceTypeLabel(right.sourceType),
        "zh-CN"
      )
    );
}

function liveDashboardConnectionButton(source, { pinned = false } = {}) {
  const state = liveDashboardConnectionState(source);
  const isActive = source.id === liveDashboardBindingState.selectedSourceId;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "connection-tab" + (pinned ? " pinned" : "") + (isActive ? " active" : "");
  button.setAttribute("aria-current", isActive ? "page" : "false");
  button.setAttribute(
    "aria-label",
    [liveDashboardSourceLabel(source), liveDashboardSourceTypeLabel(source.sourceType), state.label].join("，")
  );
  button.title = [liveDashboardSourceLabel(source), liveDashboardSourceTypeLabel(source.sourceType), state.label].join(" · ");

  const name = document.createElement("span");
  name.className = "connection-tab-name";
  name.textContent = liveDashboardSourceLabel(source);

  const meta = document.createElement("span");
  meta.className = "connection-tab-meta";
  const dot = document.createElement("i");
  dot.className = "connection-dot " + state.tone;
  const label = document.createElement("span");
  label.textContent = [liveDashboardSourceTypeLabel(source.sourceType), state.label].join(" · ");
  meta.append(dot, label);
  button.append(name, meta);
  button.addEventListener("click", () => {
    liveDashboardBindingState.selectedSourceId = source.id;
    liveDashboardBindingState.rebindRequiredSourceId = "";
    liveDashboardBindingState.selectedManualDataSheetId = "";
    persistLiveDashboardSelectedSource().catch(() => {});
    liveDashboardDrawer?.setView("data");
    loadLiveDashboardBinding().catch(() => {});
  });
  return button;
}

function liveDashboardSessionPolicy(
  sourceType,
  existingSources = [],
  sourceId = "",
  containerMode = "shared"
) {
  const types = new Set(
    existingSources
      .filter((source) => source.id !== sourceId && source.bindingStatus !== "unbound")
      .map((source) => source.sourceType)
  );
  if (sourceType === "compass" && types.has("compass")) {
    return { ok: false, message: "该会话已绑定一个抖音罗盘账号。" };
  }
  if (sourceType === "shop" || sourceType === "buyin") {
    return { ok: false, message: "抖店同行采集只通过插件绑定独立会话，不创建数据连接。" };
  }
  return { ok: true, message: sourceType === "qianchuan" ? "该会话可继续绑定多个巨量千川连接。" : "该会话可用于此连接。" };
}

function liveDashboardEligibleSessions(draft = liveDashboardSourceDraft) {
  const containers = Array.isArray(liveDashboardBindingState.launcher?.containers)
    ? liveDashboardBindingState.launcher.containers
    : [];
  return containers.map((container) => {
    const containerId = String(container.id || "").trim();
    const sources = liveDashboardBindingState.sources.filter(
      (source) => source.sessionContainerId === containerId
    );
    return {
      ...container,
      policy: liveDashboardSessionPolicy(draft.sourceType, sources, draft.id, container.mode),
    };
  });
}

function liveDashboardExistingIndependentSessions(draft = liveDashboardSourceDraft) {
  return liveDashboardEligibleSessions(draft).filter((container) => container.mode === "isolated");
}

function liveDashboardPageMatchesDraft(sourceType = liveDashboardSourceDraft.sourceType) {
  return isLiveDashboardRuntimePage(sourceType, location.href);
}

function selectedLiveDashboardDataSource() {
  const sources = Array.isArray(liveDashboardBindingState.sources)
    ? liveDashboardBindingState.sources
    : [];
  if (liveDashboardBindingState.selectedSourceId) {
    return sources.find((source) => source.id === liveDashboardBindingState.selectedSourceId) || null;
  }
  if (liveDashboardBindingState.rebindRequiredSourceId) return null;
  return (
    currentLiveDashboardDataSource() ||
    sources.find((source) => source.sourceType === "compass") ||
    sources[0] ||
    null
  );
}

function liveDashboardExecutorMatchesSource(executor = {}, source = {}) {
  return executor.profileId === liveDashboardProfileIdForSource(source) &&
    (!source.sessionContainerId ||
      String(executor.containerId || "") === String(source.sessionContainerId)) &&
    (!Number(source.connectionId) || Number(executor.connectionId) === Number(source.connectionId)) &&
    (Number(executor.accountId) > 0 && Number(source.accountId) > 0
      ? Number(executor.accountId) === Number(source.accountId)
      : executor.roomName === source.roomName && executor.accountName === source.accountName);
}

function liveDashboardExecutorForSource(source = {}) {
  if (!source?.sourceType) return null;
  return liveDashboardBindingState.executors.find((executor) =>
    liveDashboardExecutorMatchesSource(executor, source)) || null;
}

function liveDashboardRebindConnectionId() {
  const sourceId = String(liveDashboardBindingState.rebindRequiredSourceId || "").trim();
  const match = /^connection:(\d+)$/.exec(sourceId);
  const connectionId = Number(match?.[1]);
  return Number.isSafeInteger(connectionId) && connectionId > 0 ? connectionId : null;
}

async function restoreLiveDashboardSelectedSource() {
  if (liveDashboardSelectedSourceRestored) return;
  liveDashboardSelectedSourceRestored = true;
  const stored = await chrome.storage.local.get(LIVE_DASHBOARD_SELECTED_SOURCE_STORAGE_KEY);
  const selection = stored?.[LIVE_DASHBOARD_SELECTED_SOURCE_STORAGE_KEY] || {};
  liveDashboardBindingState.selectedSourceId = String(selection.selectedSourceId || "").trim();
  liveDashboardBindingState.rebindRequiredSourceId = String(selection.rebindRequiredSourceId || "").trim();
}

async function persistLiveDashboardSelectedSource() {
  await chrome.storage.local.set({
    [LIVE_DASHBOARD_SELECTED_SOURCE_STORAGE_KEY]: {
      selectedSourceId: String(liveDashboardBindingState.selectedSourceId || "").trim(),
      rebindRequiredSourceId: String(liveDashboardBindingState.rebindRequiredSourceId || "").trim(),
    },
  });
}

function liveDashboardDataScope(source = selectedLiveDashboardDataSource()) {
  if (!source) return { matched: false, message: "请先选择一个数据连接。" };
  const sourceType = liveDashboardPageSourceType();
  if (source.sourceType !== sourceType) {
    return { matched: false, message: "当前页面不属于所选数据连接，未读取字段。" };
  }
  if (source.bindingStatus === "unbound") {
    return { matched: false, message: "该数据连接尚未绑定浏览器会话，未读取字段。" };
  }
  if (sourceType === "shop") {
    return isCurrentLiveDashboardConnection(source)
      ? { matched: true, source }
      : { matched: false, message: "当前浏览器不属于该数据连接的会话，未读取字段。" };
  }
  const executor = liveDashboardExecutorForSource(source);
  if (!executor || !liveDashboardPageMatchesSource(source, executor)) {
    return { matched: false, message: "当前页面不属于所选数据连接，未读取字段。" };
  }
  return { matched: true, source, executor };
}

function isSelectedLiveDashboardPageConnected(source = selectedLiveDashboardDataSource()) {
  return liveDashboardDataScope(source).matched;
}
function setLiveDashboardBindingOptions(select, options, selectedValue, placeholder) {
  const selected = String(selectedValue || "").trim();
  select.textContent = "";
  const first = document.createElement("option");
  first.value = "";
  first.textContent = placeholder;
  select.appendChild(first);
  options.forEach((option) => {
    const node = document.createElement("option");
    node.value = option.value;
    node.textContent = option.label;
    select.appendChild(node);
  });
  select.value = selected && Array.from(select.options).some((option) => option.value === selected) ? selected : "";
}

function normalizeLiveDashboardSchedules(entries = []) {
  return (Array.isArray(entries) ? entries : [])
    .map((entry) => ({
      id: String(entry?.id || ""),
      roomName: String(entry?.roomName || entry?.room_name || "").trim(),
      accountName: String(entry?.accountName || entry?.account_name || "").trim(),
      accountId: Number(entry?.accountId ?? entry?.account_id) || null,
      scheduleDate: String(entry?.scheduleDate || entry?.schedule_date || "").slice(0, 10),
      hostNames: Array.isArray(entry?.hostNames || entry?.host_names)
        ? entry.hostNames || entry.host_names
        : [],
      startMinute: Number(entry?.startMinute ?? entry?.start_minute),
      endMinute: Number(entry?.endMinute ?? entry?.end_minute),
    }))
    .filter(
      (entry) =>
        entry.roomName &&
        entry.accountName &&
        Number.isFinite(entry.startMinute) &&
        Number.isFinite(entry.endMinute)
    )
    .sort((left, right) => left.startMinute - right.startMinute || left.endMinute - right.endMinute);
}

function liveDashboardScheduleTimes(entry = {}) {
  const scheduleDate = String(entry.scheduleDate || "").slice(0, 10);
  const startMinute = Number(entry.startMinute);
  const endMinute = Number(entry.endMinute);
  if (!scheduleDate || !Number.isFinite(startMinute) || !Number.isFinite(endMinute)) return null;
  const dayStart = new Date(scheduleDate + "T00:00:00+08:00").getTime();
  return {
    startAt: dayStart + startMinute * 60 * 1000,
    endAt: dayStart + endMinute * 60 * 1000,
  };
}

function formatLiveDashboardScheduleMinute(value, { end = false } = {}) {
  const minute = Number(value);
  if (!Number.isFinite(minute) || minute < 0) return "—";
  const nextDay = minute >= 24 * 60;
  const normalized = minute % (24 * 60);
  const hours = Math.floor(normalized / 60);
  const minutes = normalized % 60;
  const time = String(hours).padStart(2, "0") + ":" + String(minutes).padStart(2, "0");
  return end && nextDay ? "次日 " + time : time;
}

function liveDashboardScheduleScope() {
  const source = selectedLiveDashboardDataSource();
  return {
    roomName: String(source?.roomName || "").trim(),
    accountName: String(source?.accountName || "").trim(),
    accountId: Number(source?.accountId) || null,
  };
}

function liveDashboardSchedulesForScope({ roomName = "", accountName = "", accountId = null } = {}) {
  const canonicalAccountId = Number(accountId);
  const hasCanonicalAccountId = Number.isSafeInteger(canonicalAccountId) && canonicalAccountId > 0;
  return liveDashboardBindingState.schedules
    .filter((entry) => hasCanonicalAccountId
      ? Number(entry.accountId) === canonicalAccountId
      : entry.roomName === roomName && entry.accountName === accountName)
    .map((entry) => ({ ...entry, ...liveDashboardScheduleTimes(entry) }))
    .filter((entry) => Number.isFinite(entry.startAt) && Number.isFinite(entry.endAt))
    .sort((left, right) => left.startAt - right.startAt || left.endAt - right.endAt || left.id.localeCompare(right.id));
}

function currentLiveDashboardSchedule(entries = [], now = new Date()) {
  const nowAt = now instanceof Date ? now.getTime() : Number(now);
  return entries.find((entry) => entry.startAt <= nowAt && nowAt < entry.endAt) || null;
}

function nextLiveDashboardSchedule(entries = [], now = new Date()) {
  const nowAt = now instanceof Date ? now.getTime() : Number(now);
  return entries.find((entry) => entry.startAt > nowAt) || null;
}

function selectedLiveDashboardManualDataSheet() {
  const selectedId = Number(liveDashboardBindingState.selectedManualDataSheetId);
  return liveDashboardBindingState.manualDataSheets.find((sheet) => Number(sheet.id) === selectedId) || null;
}

function liveDashboardDataSheetText(sheet = {}) {
  const dateLabel = relativeLiveDashboardScheduleDate(sheet.businessDate);
  const timeLabel = formatLiveDashboardScheduleMinute(sheet.startMinute) + " - " +
    formatLiveDashboardScheduleMinute(sheet.endMinute, { end: true });
  return [dateLabel, sheet.roomName, timeLabel, sheet.hostName || "未安排主播", sheet.status || "pending"]
    .filter(Boolean)
    .join(" · ");
}

function renderLiveDashboardManualDataSheets() {
  const refs = liveDashboardDrawer?.refs;
  if (!refs?.dataSheet) return;
  const source = selectedLiveDashboardDataSource();
  const supported = ["compass", "qianchuan"].includes(source?.sourceType);
  refs.dataSheetField.hidden = !supported;
  refs.dataSheet.textContent = "";
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = liveDashboardBindingState.manualDataSheets.length
    ? "请选择数据单（含上一业务日）"
    : "当前或上一业务日没有该直播间/账号的数据单";
  refs.dataSheet.appendChild(placeholder);
  liveDashboardBindingState.manualDataSheets.forEach((sheet) => {
    const option = document.createElement("option");
    option.value = String(sheet.id);
    option.textContent = liveDashboardDataSheetText(sheet);
    refs.dataSheet.appendChild(option);
  });
  const selectedId = String(liveDashboardBindingState.selectedManualDataSheetId || "");
  refs.dataSheet.value = Array.from(refs.dataSheet.options).some((option) => option.value === selectedId)
    ? selectedId
    : "";
  if (!refs.dataSheet.value) liveDashboardBindingState.selectedManualDataSheetId = "";
}

function liveDashboardAutoUploadStatusPresentation(status = "") {
  return globalThis.SheetSubmissionPresentation.present(status);
}

async function collectCompassIdentityCandidates(accountName) {
  if (!isCompassCompetitorRankPage() || isCompassLoginPage()) {
    throw new Error("电商罗盘未处于已登录达人榜单页");
  }
  const query = normalizeInlineText(accountName);
  if (!query) throw new Error("缺少企业号账号名");
  // React 的 author_id 对隔离世界不可见。通过 MAIN world bridge 只读取当前榜单行的
  // 公开候选字段，避免“表格有结果却回传空数组”。
  return requestCompassIdentityCandidatesFromMainWorld(query);
}

function requestCompassIdentityCandidatesFromMainWorld(accountName, timeoutMs = 15000) {
  const root = document.documentElement;
  if (!root) return Promise.reject(new Error("罗盘页面尚未就绪"));
  const requestId = `compass-identity-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("罗盘候选读取超时，请确认页面采集插件已重新加载"));
    }, timeoutMs);
    const cleanup = () => {
      clearTimeout(timer);
      document.removeEventListener(COMPASS_IDENTITY_LOOKUP_RESPONSE_EVENT, onResponse);
    };
    const onResponse = () => {
      let response = {};
      try {
        response = JSON.parse(root.getAttribute(COMPASS_IDENTITY_LOOKUP_RESPONSE_ATTRIBUTE) || "{}");
      } catch {}
      if (response.requestId !== requestId) return;
      cleanup();
      if (response.error) {
        reject(new Error(String(response.error)));
        return;
      }
      resolve(Array.isArray(response.candidates) ? response.candidates : []);
    };
    document.addEventListener(COMPASS_IDENTITY_LOOKUP_RESPONSE_EVENT, onResponse);
    root.setAttribute(COMPASS_IDENTITY_LOOKUP_REQUEST_ATTRIBUTE, JSON.stringify({ requestId, accountName }));
    document.dispatchEvent(new CustomEvent(COMPASS_IDENTITY_LOOKUP_REQUEST_EVENT));
  });
}

function requestBuyinIdentityCandidatesFromMainWorld(timeoutMs = 3000) {
  const root = document.documentElement;
  if (!root) return Promise.resolve([]);
  const requestId = `buyin-identity-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      cleanup();
      resolve([]);
    }, timeoutMs);
    const cleanup = () => {
      clearTimeout(timer);
      document.removeEventListener(BUYIN_IDENTITY_LOOKUP_RESPONSE_EVENT, onResponse);
    };
    const onResponse = () => {
      let response = {};
      try {
        response = JSON.parse(root.getAttribute(BUYIN_IDENTITY_LOOKUP_RESPONSE_ATTRIBUTE) || "{}");
      } catch {}
      if (response.requestId !== requestId) return;
      cleanup();
      resolve(Array.isArray(response.candidates) ? response.candidates : []);
    };
    document.addEventListener(BUYIN_IDENTITY_LOOKUP_RESPONSE_EVENT, onResponse);
    root.setAttribute(BUYIN_IDENTITY_LOOKUP_REQUEST_ATTRIBUTE, JSON.stringify({ requestId }));
    document.dispatchEvent(new CustomEvent(BUYIN_IDENTITY_LOOKUP_REQUEST_EVENT));
  });
}

async function openCompassIdentityCandidate(rowIndex) {
  const rankTable = compassRankTable();
  const rows = Array.from(rankTable?.table?.querySelectorAll("tbody tr") || [])
    .filter((row) => !row.classList.contains("aurora-table-measure-row"));
  const row = rows[Number(rowIndex)];
  const detailButton = Array.from(row?.querySelectorAll("button, a") || []).find(
    (element) => normalizeInlineText(element.textContent) === "查看详情"
  );
  if (!detailButton) throw new Error("罗盘候选未找到“查看详情”入口");
  clickElement(detailButton);
  return { rowIndex: Number(rowIndex) };
}

function liveDashboardAutoUploadTaskText(current = {}, delayMinutes = 1) {
  const segment = Number(current.segmentNo || current.record?.segmentNo) || 1;
  const sheetId = Number(current.sheetId || current.record?.sheetId) || 0;
  const endAt = current.endAt || current.record?.endedAt;
  const targetAt = current.targetAt || current.record?.targetAt;
  const status = String(current.status || current.record?.status || "idle");
  const subject = sheetId ? `实际数据单 #${sheetId} · 第${segment}段` : "暂无实际数据单";
  const remainingMinutes = (value) => {
    const timestamp = new Date(value || "").getTime();
    if (!Number.isFinite(timestamp)) return "";
    const minutes = Math.max(0, Math.ceil((timestamp - Date.now()) / (60 * 1000)));
    return `，约还有 ${minutes} 分钟`;
  };
  if (!sheetId) return "实际直播分段生成后，会以数据单为唯一目标自动上传。";
  if (status === "waiting_end") return `${subject}：结束于 ${liveDashboardDrawerTime(endAt)}，结束后延迟 ${delayMinutes} 分钟上传${remainingMinutes(targetAt)}。`;
  if (status === "scheduled") return `${subject}：计划 ${liveDashboardDrawerTime(targetAt)} 自动上传${remainingMinutes(targetAt)}。`;
  if (status === "due_now") return `${subject}：已到上传时间，正在等待本轮自动执行。`;
  if (status === "retrying") return `${subject}：${liveDashboardDrawerTime(current.nextAttemptAt)} 自动重试${remainingMinutes(current.nextAttemptAt)}。`;
  if (["preparing_snapshot", "waiting_snapshot", "submitting"].includes(status)) return `${subject}：正在读取并写入本段实际直播数据。`;
  if (status === "attention") return `${subject}：已超过自动上传窗口，请人工确认后重试。`;
  return `${subject}：${liveDashboardAutoUploadStatusPresentation(status)[0]}。`;
}

function liveDashboardAutoUploadLatestText(latest = null) {
  if (!latest) return "尚无自动上传结果。";
  const segment = Number(latest.segmentNo) || 1;
  const sheetId = Number(latest.sheetId) || 0;
  const time = latest.finishedAt || latest.updatedAt || latest.attemptedAt || latest.createdAt;
  const [label] = liveDashboardAutoUploadStatusPresentation(latest.status || latest.phase);
  const target = sheetId ? `数据单 #${sheetId} · 第${segment}段` : `第${segment}段`;
  const captureId = String(latest.captureId || latest.record?.captureId || "").trim();
  const captureText = captureId ? ` · 采集 ID ${captureId}` : "";
  if (["failed", "attention", "waiting_snapshot"].includes(String(latest.status || latest.phase))) {
    return `最近结果：${target} ${label}${captureText}；可点击“立即重试”。`;
  }
  return `最近结果：${target} ${label}${time ? ` · ${liveDashboardDrawerTime(time)}` : ""}${captureText}`;
}

function renderLiveDashboardAutoUpload() {
  const refs = liveDashboardDrawer?.refs;
  if (!refs?.autoUploadWorkspace) return;
  const source = selectedLiveDashboardDataSource();
  const executor = liveDashboardExecutorForSource(source);
  const connected = isSelectedLiveDashboardPageConnected(source);
  const autoUpload = liveDashboardBindingState.submission?.autoUpload || {};
  const policy = autoUpload.policy || { delayMinutes: 1 };
  const current = autoUpload.current || null;
  const [label, tone] = liveDashboardAutoUploadStatusPresentation(current?.status || autoUpload.status);
  refs.autoUploadBadge.textContent = policy.paused ? "已暂停" : label;
  refs.autoUploadBadge.className = `auto-upload-badge${tone ? ` ${tone}` : ""}`;
  refs.autoUploadDelay.value = String(Math.max(0, Math.min(15, Number(policy.delayMinutes) || 0)));
  const isSubmitting = ["submitting", "preparing_snapshot"].includes(String(current?.status || ""));
  const canManage = Boolean(executor?.id && connected && !isSubmitting);
  refs.autoUploadDelay.disabled = !canManage;
  refs.autoUploadTarget.textContent = policy.paused
    ? "本会话自动采集已暂停，点击“恢复自动采集”后才会重新申请通道。"
    : !source
    ? "添加并连接数据源后，才能管理该账号的自动上传。"
    : !connected
      ? "请在该数据连接所属的页面中打开抽屉，自动状态才会刷新。"
      : isSubmitting
        ? `${liveDashboardAutoUploadTaskText(current || {}, Number(policy.delayMinutes) || 0)} 正在上传，暂不能调整本段延迟。`
        : liveDashboardAutoUploadTaskText(current || {}, Number(policy.delayMinutes) || 0);
  refs.autoUploadLatest.textContent = liveDashboardAutoUploadLatestText(autoUpload.latest || null);
  const canRetry = Boolean(canManage && current?.status === "attention");
  refs.autoUploadRetry.hidden = !canRetry;
  refs.autoUploadRetry.disabled = !canRetry;
}

async function saveLiveDashboardAutoUploadPolicy() {
  const refs = liveDashboardDrawer?.refs;
  const source = selectedLiveDashboardDataSource();
  const executor = liveDashboardExecutorForSource(source);
  if (!refs || !executor?.id || !isSelectedLiveDashboardPageConnected(source)) return;
  const delayMinutes = Math.max(0, Math.min(15, Number.parseInt(refs.autoUploadDelay.value, 10) || 0));
  refs.autoUploadDelay.value = String(delayMinutes);
  refs.autoUploadDelay.disabled = true;
  try {
    await sendRuntimeMessage({
      type: "LIVE_DASHBOARD_AUTO_UPLOAD_POLICY_SAVE",
      payload: { executorInstanceId: executor.id, delayMinutes },
    });
    await loadLiveDashboardBinding();
  } catch (_error) {
    refs.autoUploadLatest.textContent = "延迟设置未保存，请检查连接后重试。";
  } finally {
    renderLiveDashboardAutoUpload();
  }
}

async function retryLiveDashboardAutoUpload() {
  const refs = liveDashboardDrawer?.refs;
  const source = selectedLiveDashboardDataSource();
  const executor = liveDashboardExecutorForSource(source);
  if (!refs || !executor?.id || refs.autoUploadRetry.hidden) return;
  refs.autoUploadRetry.disabled = true;
  refs.autoUploadLatest.textContent = "正在请求重新上传当前实际数据单…";
  try {
    await sendRuntimeMessage({
      type: "LIVE_DASHBOARD_AUTO_UPLOAD_RETRY_NOW",
      payload: { executorInstanceId: executor.id },
    });
    await loadLiveDashboardBinding();
  } catch (_error) {
    refs.autoUploadLatest.textContent = "无法发起重试，请刷新页面后再试。";
  } finally {
    renderLiveDashboardAutoUpload();
  }
}

function setLiveDashboardAutoUploadRefresh(enabled) {
  if (liveDashboardAutoUploadRefreshTimer) clearInterval(liveDashboardAutoUploadRefreshTimer);
  liveDashboardAutoUploadRefreshTimer = null;
  if (!enabled || document.visibilityState !== "visible") return;
  const status = String(liveDashboardBindingState.submission?.autoUpload?.current?.status || "");
  const interval = ["preparing_snapshot", "submitting"].includes(status)
    ? LIVE_DASHBOARD_AUTO_UPLOAD_ACTIVE_REFRESH_INTERVAL_MS
    : LIVE_DASHBOARD_AUTO_UPLOAD_REFRESH_INTERVAL_MS;
  liveDashboardAutoUploadRefreshTimer = setInterval(() => {
    loadLiveDashboardBinding().catch(() => {});
  }, interval);
}

function liveDashboardSubmissionMessage(dataSheet = null) {
  const refs = liveDashboardDrawer?.refs;
  if (!refs?.submissionStatus || !refs?.submit) return;
  const source = selectedLiveDashboardDataSource();
  const executor = liveDashboardExecutorForSource(source);
  const connected = isSelectedLiveDashboardPageConnected(source);
  const submission = connected ? liveDashboardBindingState.submission || {} : {};
  const submissionMatchesTarget = Boolean(
    dataSheet && Number(submission.sheetId) === Number(dataSheet.id)
  );
  const targetStatus = submissionMatchesTarget ? submission.status : "";
  const targetText = dataSheet ? liveDashboardDataSheetText(dataSheet) : "";
  const captureId = String(submission.captureId || "").trim();
  const captureText = captureId ? `（采集 ID ${captureId}）` : "";
  const showMessage = (message) => {
    refs.submissionStatus.textContent = message;
  };
  const canSubmit = Boolean(
    ["compass", "qianchuan"].includes(source?.sourceType) &&
      connected &&
      executor?.id &&
      dataSheet
  );
  refs.submit.disabled = !canSubmit || submission.status === "submitting";
  refs.submissionStatus.className = "submission-copy";
  refs.submit.textContent = "提交所选数据单";
  if (!source) {
    showMessage("添加连接后可匹配排班。");
    return;
  }
  if (!connected) {
    showMessage("连接当前页后可提交本场数据。");
    return;
  }
  if (targetStatus === "protected") {
    refs.submissionStatus.classList.add("good");
    showMessage("数据单已确认，系统会保留人工复核结果。");
    refs.submit.textContent = "已确认";
    refs.submit.disabled = true;
    return;
  }
  if (targetStatus === "submitted") {
    refs.submissionStatus.classList.add("good");
    showMessage(targetText + " 已提交" + captureText + "；需要更新时可再次覆盖。");
    refs.submit.textContent = "再次覆盖";
    refs.submit.disabled = false;
    return;
  }
  if (targetStatus === "failed") {
    refs.submissionStatus.classList.add("bad");
    showMessage((submission.errorMessage || "本场提交失败，可重试。") + captureText);
    refs.submit.textContent = "重新提交";
    return;
  }
  if (targetStatus === "waiting_snapshot") {
    refs.submissionStatus.classList.add("bad");
    showMessage(submission.errorMessage || "尚未读取到可提交的大屏数据。");
    return;
  }
  if (!dataSheet) {
    showMessage("请选择当前或上一业务日的数据单；手动提交不按时间自动判断。");
    return;
  }
  if (!executor?.id) {
    showMessage("当前页面执行器正在恢复，请刷新后再提交。");
    return;
  }
  showMessage("手动目标：" + targetText + "；自动提交按实际数据单结束执行。");
}

async function submitLiveDashboardNow() {
  const refs = liveDashboardDrawer?.refs;
  const source = selectedLiveDashboardDataSource();
  const executor = liveDashboardExecutorForSource(source);
  if (!refs || !executor?.id || !isSelectedLiveDashboardPageConnected(source)) return;
  refs.submit.disabled = true;
  refs.submissionStatus.className = "submission-copy";
  refs.submissionStatus.textContent = "正在提交当前结构化数据…";
  try {
    await syncLiveDashboardState();
    const response = await sendRuntimeMessage({
      type: "LIVE_DASHBOARD_SUBMIT_NOW",
      payload: { executorInstanceId: executor.id, dataSheetId: Number(liveDashboardBindingState.selectedManualDataSheetId) },
    });
    liveDashboardBindingState.submission = response.data || null;
  } catch (error) {
    liveDashboardBindingState.submission = {
      status: "failed",
      errorMessage: error.message || "本场数据提交失败",
    };
  }
  renderLiveDashboardBinding();
}

function shanghaiDateStamp(value = new Date()) {
  const parts = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const item = (type) => parts.find((part) => part.type === type)?.value || "";
  return [item("year"), item("month"), item("day")].join("-");
}

function relativeLiveDashboardScheduleDate(scheduleDate, now = new Date()) {
  const value = String(scheduleDate || "").slice(0, 10);
  if (!value) return "";
  const today = shanghaiDateStamp(now);
  if (value === today) return "今天";
  const yesterday = new Date(new Date(today + "T00:00:00+08:00").getTime() - 24 * 60 * 60 * 1000);
  if (value === shanghaiDateStamp(yesterday)) return "昨天";
  const tomorrow = new Date(new Date(today + "T00:00:00+08:00").getTime() + 24 * 60 * 60 * 1000);
  if (value === shanghaiDateStamp(tomorrow)) return "明天";
  return value.slice(5).replace("-", "/");
}

function liveDashboardScheduleText(entry = {}) {
  return (
    relativeLiveDashboardScheduleDate(entry.scheduleDate) +
    " " +
    formatLiveDashboardScheduleMinute(entry.startMinute) +
    " - " +
    formatLiveDashboardScheduleMinute(entry.endMinute, { end: true })
  ).trim();
}

function renderLiveDashboardSchedule() {
  const refs = liveDashboardDrawer?.refs;
  if (!refs?.scheduleList) return;
  renderLiveDashboardManualDataSheets();
  const { roomName, accountName, accountId } = liveDashboardScheduleScope();
  refs.scheduleList.textContent = "";
  if (!accountName) {
    refs.scheduleList.className = "schedule-list";
    const empty = document.createElement("div");
    empty.className = "schedule-current-empty";
    empty.textContent = "请选择连接";
    refs.scheduleList.appendChild(empty);
    liveDashboardSubmissionMessage(null);
    return;
  }
  const matches = liveDashboardSchedulesForScope({ roomName, accountName, accountId });
  const now = new Date();
  const current = currentLiveDashboardSchedule(matches, now);
  const next = nextLiveDashboardSchedule(matches, now);

  refs.scheduleList.className = "schedule-list";
  if (current) {
    const card = document.createElement("div");
    card.className = "schedule-card";
    const badge = document.createElement("span");
    badge.className = "schedule-kind";
    badge.textContent = "当前";
    const content = document.createElement("div");
    const time = document.createElement("div");
    time.className = "schedule-time";
    time.textContent = liveDashboardScheduleText(current);
    const meta = document.createElement("div");
    meta.className = "schedule-meta";
    meta.textContent = [current.hostNames.filter(Boolean).join(" / ") || "未安排主播", current.roomName, current.accountName]
      .filter(Boolean)
      .join(" · ");
    content.append(time, meta);
    card.append(badge, content);
    refs.scheduleList.appendChild(card);
  } else {
    const empty = document.createElement("div");
    empty.className = "schedule-current-empty";
    empty.textContent = "当前无排班";
    refs.scheduleList.appendChild(empty);
  }
  if (next) {
    const hint = document.createElement("div");
    hint.className = "schedule-next-hint";
    hint.textContent = "下一场：" + liveDashboardScheduleText(next) + " · " +
      [next.hostNames.filter(Boolean).join(" / ") || "未安排主播", next.roomName].filter(Boolean).join(" · ");
    refs.scheduleList.appendChild(hint);
  } else if (!current && !matches.length) {
    const hint = document.createElement("div");
    hint.className = "schedule-next-hint";
    hint.textContent = "暂无后续排班";
    refs.scheduleList.appendChild(hint);
  }
  liveDashboardSubmissionMessage(selectedLiveDashboardManualDataSheet());
}

function renderLiveDashboardConnectionList() {
  const refs = liveDashboardDrawer?.refs;
  if (!refs?.connectionList) return;
  const sources = Array.isArray(liveDashboardBindingState.sources)
    ? liveDashboardBindingState.sources
    : [];
  refs.connectionList.textContent = "";
  if (!sources.length) {
    const empty = document.createElement("div");
    empty.className = "connection-empty";
    empty.textContent = "暂无数据连接";
    refs.connectionList.appendChild(empty);
    return;
  }
  const currentPageSource = sources.find((source) => isSelectedLiveDashboardPageConnected(source)) || null;
  if (currentPageSource) {
    const current = document.createElement("section");
    current.className = "connection-current";
    const label = document.createElement("div");
    label.className = "connection-current-label";
    label.textContent = "当前页";
    current.append(label, liveDashboardConnectionButton(currentPageSource, { pinned: true }));
    refs.connectionList.appendChild(current);
  }

  liveDashboardConnectionGroups(sources).forEach((group) => {
    const groupLabel = document.createElement("div");
    groupLabel.className = "connection-group";
    groupLabel.textContent = liveDashboardSourceTypeLabel(group.sourceType) + "（" + group.sources.length + "）";
    refs.connectionList.appendChild(groupLabel);
    group.sources
      .filter((source) => source.id !== currentPageSource?.id)
      .forEach((source) => refs.connectionList.appendChild(liveDashboardConnectionButton(source)));
  });
}

function renderLiveDashboardBinding() {
  const drawer = liveDashboardDrawer;
  if (!drawer?.refs) return;
  const { refs } = drawer;
  const selected = selectedLiveDashboardDataSource();
  const rebindConnectionId = liveDashboardRebindConnectionId();
  const rebindRequired = Boolean(liveDashboardBindingState.rebindRequiredSourceId);
  const unbound = selected?.bindingStatus === "unbound";
  const isCurrentSession = isCurrentLiveDashboardConnection(selected);
  refs.channelRelease.hidden = true;
  refs.browserSession.textContent = liveDashboardCurrentBrowserSessionMeta();
  const connected = isSelectedLiveDashboardPageConnected(selected);
  const currentPageType = liveDashboardPageSourceType();
  const samePlatform = Boolean(selected && selected.sourceType === currentPageType);
  renderLiveDashboardConnectionList();
  renderLiveDashboardAutoUpload();
  refs.editSource.hidden = !selected;
  refs.drawerUnbind.hidden = true;
  if (liveDashboardBindingState.error) {
    refs.drawerUnbind.hidden = !selected || unbound;
    refs.sourceType.textContent = "数据连接";
    refs.title.textContent = selected ? liveDashboardSourceLabel(selected) : "系统连接不可用";
    refs.connectionMeta.textContent = selected ? liveDashboardConnectionMeta(selected) : "无法读取连接状态";
    refs.sync.textContent = liveDashboardBindingState.error;
    refs.status.textContent = "错误";
    refs.status.className = "status bad";
    refs.reconnect.hidden = true;
    refs.openSession.hidden = true;
    return;
  }
  if (rebindRequired) {
    refs.sourceType.textContent = "数据连接";
    refs.title.textContent = "需要重新绑定";
    refs.connectionMeta.textContent = "该连接已在工作台完成账号迁移";
    refs.status.textContent = "待重新绑定";
    refs.status.className = "status bad";
    refs.reconnect.hidden = !rebindConnectionId;
    refs.reconnect.textContent = "确认重新绑定";
    refs.openSession.hidden = true;
    refs.connectionOverviewTitle.textContent = "重新绑定数据连接";
    refs.connectionOverviewCopy.textContent = rebindConnectionId
      ? "浏览器登录态和页面不会改动。请选择平台和全局账号后，确认将当前页重新绑定到迁移后的规范连接。"
      : "此旧来源没有稳定连接 ID，不能安全自动改选其他连接。请重新添加平台和全局账号后再连接当前页。";
    if (drawer.activeView !== "config") drawer.setView("data");
    renderLiveDashboardSchedule();
    return;
  }
  if (!selected) {
    refs.sourceType.textContent = "数据连接";
    refs.title.textContent = "未选择连接";
    refs.connectionMeta.textContent = "平台 + 账号（直播间为可用范围）";
    refs.status.textContent = "待绑定";
    refs.status.className = "status";
    refs.reconnect.hidden = true;
    refs.openSession.hidden = true;
    refs.connectionOverviewTitle.textContent = "添加数据连接";
    refs.connectionOverviewCopy.textContent = "从左下角添加平台和全局账号，再把当前页面连接到对应账号会话。";
    if (drawer.activeView !== "config") drawer.setView("data");
    renderLiveDashboardSchedule();
    return;
  }
  const platformLabel = liveDashboardSourceTypeLabel(selected.sourceType);
  const state = liveDashboardConnectionState(selected);
  refs.sourceType.textContent = platformLabel;
  refs.title.textContent = liveDashboardSourceLabel(selected);
  refs.connectionMeta.textContent = liveDashboardConnectionMeta(selected);
  refs.status.textContent = state.label;
  refs.status.className = "status " + (state.tone === "live" ? "good" : "");
  const captureChannel = selected.captureChannel;
  const capturePaused = Boolean(liveDashboardBindingState.submission?.autoUpload?.policy?.paused);
  if (isCurrentSession && capturePaused) {
    refs.channelRelease.hidden = false;
    refs.channelRelease.textContent = "恢复自动采集";
  } else {
    refs.channelRelease.textContent = "释放采集通道";
  }
  if (captureChannel?.status === "occupied") {
    refs.status.textContent = "采集通道被占用";
    refs.status.className = "status bad";
    refs.sync.textContent = `${captureChannel.occupiedBy || "其他会话"}正在采集，约至 ${captureChannel.expiresAt || "稍后"}；本会话链接已保存，不会自动上传。`;
  } else if (captureChannel?.status === "active") {
    refs.channelRelease.hidden = !isCurrentSession;
  }
  refs.openSession.textContent = "打开会话";
  refs.openSession.hidden = unbound || isCurrentSession || !selected.sessionContainerId;
  refs.reconnect.hidden = !samePlatform || (!unbound && !isCurrentSession);
  refs.reconnect.textContent = unbound ? "连接当前页" : "更新网址";
  refs.drawerUnbind.hidden = unbound;

  refs.connectionOverviewTitle.textContent = platformLabel + " · " + liveDashboardSourceLabel(selected);
  if (unbound) {
    refs.connectionOverviewCopy.textContent = "此连接尚未绑定。请在目标账号已经登录的" + platformLabel + "页面中，点击“连接当前页”。";
  } else if (!isCurrentSession) {
    const sessionLabel = selected.sessionContainer?.label || "所属账号会话";
    refs.connectionOverviewCopy.textContent = "此连接归属“" + sessionLabel + "”。点击“打开会话”后，在该窗口查看或更新页面网址。";
  } else if (!samePlatform) {
    refs.connectionOverviewCopy.textContent = "当前账号会话已绑定此连接。请打开对应的" + platformLabel + "页面后更新网址。";
  } else {
    refs.connectionOverviewCopy.textContent = "当前页面与账号会话已连接。";
  }
  if (drawer.activeView !== "config") drawer.setView("data");
  renderLiveDashboardSchedule();
}

async function openLiveDashboardSourceSession() {
  const refs = liveDashboardDrawer?.refs;
  const source = selectedLiveDashboardDataSource();
  if (!refs || !source?.id) return;
  refs.openSession.disabled = true;
  try {
    await sendRuntimeMessage({ type: "BROWSER_SESSION_CONNECTION_OPEN", payload: { sourceId: source.id } });
    refs.sync.textContent = "已在该连接所属的账号会话中打开页面。";
  } catch (error) {
    refs.sync.textContent = error.message || "无法打开所属账号会话";
  } finally {
    refs.openSession.disabled = false;
  }
}

function liveDashboardBindingWizardIsActive() {
  return Boolean(String(liveDashboardBindingWizard.containerId || "").trim()) &&
    liveDashboardBindingWizardScopeMatches(liveDashboardBindingWizard);
}

function liveDashboardBindingWizardScopeMatches(scope = {}) {
  const scopeAccountId = Number(scope.accountId) || Number(
    liveDashboardBindingState.accounts.find(
      (account) => account.displayName === String(scope.accountName || "").trim()
    )?.id
  );
  const draftAccountId = Number(liveDashboardSourceDraft.accountId);
  if (Number.isSafeInteger(scopeAccountId) && scopeAccountId > 0 &&
    Number.isSafeInteger(draftAccountId) && draftAccountId > 0) {
    return String(scope.sourceType || "") === String(liveDashboardSourceDraft.sourceType || "") &&
      scopeAccountId === draftAccountId;
  }
  return (
    String(scope.sourceType || "") === String(liveDashboardSourceDraft.sourceType || "") &&
    String(scope.roomName || "") === String(liveDashboardSourceDraft.roomName || "") &&
    String(scope.accountName || "") === String(liveDashboardSourceDraft.accountName || "")
  );
}

function liveDashboardBindingWizardSource(scope = {}) {
  const connectionId = Number(scope.connectionId);
  const containerId = String(scope.containerId || liveDashboardBindingWizard.containerId || "").trim();
  const sourceType = String(scope.sourceType || "").trim();
  const accountId = Number(scope.accountId) || Number(
    liveDashboardBindingState.accounts.find(
      (account) => account.displayName === String(scope.accountName || "").trim()
    )?.id
  );
  const sources = (Array.isArray(liveDashboardBindingState.sources)
    ? liveDashboardBindingState.sources : []).filter((source) =>
      !containerId || source.sessionContainerId === containerId);
  if (Number.isSafeInteger(connectionId) && connectionId > 0) {
    return sources.find((source) => Number(source.connectionId) === connectionId) || null;
  }
  if (sourceType && Number.isSafeInteger(accountId) && accountId > 0) {
    return sources.find(
      (source) => source.sourceType === sourceType && Number(source.accountId) === accountId
    ) || null;
  }
  return sources.find(
    (source) => source.sourceType === sourceType &&
      source.roomName === String(scope.roomName || "").trim() &&
      source.accountName === String(scope.accountName || "").trim()
  ) || null;
}

function liveDashboardBindingWizardPersistable() {
  if (!liveDashboardBindingWizardIsActive()) return null;
  return {
    containerId: liveDashboardBindingWizard.containerId,
    sessionLabel: liveDashboardBindingWizard.sessionLabel,
    sourceType: liveDashboardBindingWizard.sourceType,
    roomName: liveDashboardBindingWizard.roomName,
    accountName: liveDashboardBindingWizard.accountName,
    accountId: liveDashboardBindingWizard.accountId,
    connectionId: liveDashboardBindingWizard.connectionId,
    reservationToken: liveDashboardBindingWizard.reservationToken,
    startedAt: liveDashboardBindingWizard.startedAt,
  };
}

async function persistLiveDashboardBindingWizard() {
  const record = liveDashboardBindingWizardPersistable();
  if (record) await chrome.storage.local.set({ [LIVE_DASHBOARD_BINDING_WIZARD_STORAGE_KEY]: record });
  else await chrome.storage.local.remove(LIVE_DASHBOARD_BINDING_WIZARD_STORAGE_KEY);
}

function stopLiveDashboardBindingWizardPoll() {
  if (liveDashboardBindingWizard.pollTimer) clearTimeout(liveDashboardBindingWizard.pollTimer);
  liveDashboardBindingWizard.pollTimer = null;
}

function liveDashboardBindingWizardCanPoll() {
  const drawer = liveDashboardDrawer;
  if (!drawer || !liveDashboardBindingWizardIsActive()) return false;
  if (document.visibilityState !== "visible") return false;
  if (drawer.activeView !== "config" || !drawer.refs.app.classList.contains("is-open")) return false;
  if (Date.now() - Number(liveDashboardBindingWizard.startedAt || 0) >= LIVE_DASHBOARD_BINDING_WIZARD_TIMEOUT_MS) return false;
  return Boolean(liveDashboardBindingWizard.view?.shouldPoll);
}

function scheduleLiveDashboardBindingWizardPoll() {
  stopLiveDashboardBindingWizardPoll();
  if (!liveDashboardBindingWizardCanPoll()) return;
  liveDashboardBindingWizard.pollTimer = setTimeout(() => {
    liveDashboardBindingWizard.pollTimer = null;
    refreshLiveDashboardBindingWizard().catch(() => {});
  }, LIVE_DASHBOARD_BINDING_WIZARD_POLL_MS);
}

function renderLiveDashboardBindingWizard() {
  const refs = liveDashboardDrawer?.refs;
  if (!refs) return;
  const active = liveDashboardBindingWizardIsActive();
  refs.bindingWizard.hidden = !active;
  refs.sourceTypeSwitch.hidden = active;
  refs.sourceScopeGrid.hidden = active;
  refs.sourceSessionModeField.hidden = active || refs.sourceSessionModeField.hidden;
  refs.sourceExistingSessionField.hidden = active || refs.sourceExistingSessionField.hidden;
  refs.sourceNewSessionField.hidden = active || refs.sourceNewSessionField.hidden;
  refs.sourceSessionPolicy.hidden = active;
  refs.sourceBoundSession.hidden = active || refs.sourceBoundSession.hidden;
  refs.sourceConfigActions.hidden = active;
  refs.sourceConfigStatus.hidden = active;
  if (!active) return;

  const fallbackView = BindingWizardStateApi?.deriveBindingWizardState
    ? BindingWizardStateApi.deriveBindingWizardState(liveDashboardBindingWizard.facts || {})
    : { state: "reserved", primaryAction: "check_status", shouldPoll: false };
  const normalizedView = liveDashboardBindingWizard.view || fallbackView;
  const view = BindingWizardViewApi?.buildBindingWizardView
    ? BindingWizardViewApi.buildBindingWizardView(normalizedView, liveDashboardBindingWizard.facts || {})
    : {
        state: normalizedView.state || "reserved",
        title: "正在绑定数据连接",
        detail: "正在读取绑定状态…",
        primaryLabel: "检查连接状态",
        primaryAction: normalizedView.primaryAction || "check_status",
        tone: "pending",
        steps: [],
      };
  refs.configTitle.textContent = "完成数据连接";
  refs.bindingWizardIdentity.textContent = [
    liveDashboardSourceTypeLabel(liveDashboardBindingWizard.sourceType),
    liveDashboardBindingWizard.roomName,
    liveDashboardSourceLabel({
      accountId: liveDashboardBindingWizard.accountId,
      accountName: liveDashboardBindingWizard.accountName,
    }),
  ].filter(Boolean).join(" · ");
  refs.bindingWizardSession.textContent = liveDashboardBindingWizard.sessionLabel || "独立会话";
  refs.bindingWizardState.className = "binding-wizard-state " + view.tone;
  refs.bindingWizardTitle.textContent = liveDashboardBindingWizard.loading ? "正在检查连接状态" : view.title;
  refs.bindingWizardDetail.textContent = liveDashboardBindingWizard.error || view.detail;
  const alertText = view.helpText || view.errorText || "";
  refs.bindingWizardAlert.hidden = !alertText;
  refs.bindingWizardAlert.textContent = alertText;
  [...refs.bindingWizardSteps.querySelectorAll("[data-binding-step]")].forEach((step, index) => {
    const stepView = view.steps[index] || { status: "pending" };
    step.className = "binding-step " + stepView.status;
    if (["active", "error"].includes(stepView.status)) step.setAttribute("aria-current", "step");
    else step.removeAttribute("aria-current");
    const mark = step.querySelector(".binding-step-mark");
    if (mark) mark.textContent = stepView.status === "done" ? "✓" : String(index + 1);
  });
  refs.bindingWizardPrimary.textContent = view.primaryLabel;
  refs.bindingWizardPrimary.dataset.action = view.primaryAction;
  refs.bindingWizardPrimary.disabled = liveDashboardBindingWizard.loading;
  refs.bindingWizardCheck.disabled = liveDashboardBindingWizard.loading;
  refs.bindingWizardCancel.disabled = liveDashboardBindingWizard.loading;
}

async function activateLiveDashboardBindingWizard({
  containerId,
  sessionLabel,
  sourceType,
  roomName,
  accountName,
  accountId,
  connectionId,
  reservationToken,
  startedAt = Date.now(),
} = {}) {
  stopLiveDashboardBindingWizardPoll();
  liveDashboardBindingWizard = {
    ...liveDashboardBindingWizard,
    containerId: String(containerId || "").trim(),
    sessionLabel: String(sessionLabel || "").trim(),
    sourceType: String(sourceType || "").trim(),
    roomName: String(roomName || "").trim(),
    accountName: String(accountName || "").trim(),
    accountId: Number(accountId) || null,
    connectionId: Number(connectionId) || null,
    reservationToken: String(reservationToken || "").trim(),
    startedAt: Number(startedAt) || Date.now(),
    facts: null,
    view: null,
    loading: false,
    error: "",
    pollTimer: null,
  };
  await persistLiveDashboardBindingWizard();
  renderLiveDashboardSourceConfig();
  liveDashboardDrawer?.refs.bindingWizardPrimary.focus();
  await refreshLiveDashboardBindingWizard({ manual: true });
}

async function restoreLiveDashboardBindingWizard() {
  const stored = await chrome.storage.local.get(LIVE_DASHBOARD_BINDING_WIZARD_STORAGE_KEY);
  const record = stored?.[LIVE_DASHBOARD_BINDING_WIZARD_STORAGE_KEY];
  if (!record?.containerId || !liveDashboardBindingWizardScopeMatches(record)) return false;
  liveDashboardBindingWizard = {
    ...liveDashboardBindingWizard,
    ...record,
    startedAt: Number(record.startedAt) || Date.now(),
    facts: null,
    view: null,
    loading: false,
    error: "",
    pollTimer: null,
  };
  renderLiveDashboardSourceConfig();
  await refreshLiveDashboardBindingWizard({ manual: true });
  return true;
}

async function refreshLiveDashboardBindingWizard({ manual = false } = {}) {
  if (!liveDashboardBindingWizardIsActive() || liveDashboardBindingWizard.loading) return;
  liveDashboardBindingWizard.loading = true;
  liveDashboardBindingWizard.error = "";
  renderLiveDashboardBindingWizard();
  try {
    const response = await sendRuntimeMessage({
      type: "BROWSER_SESSION_BINDING_STATUS",
      payload: { containerId: liveDashboardBindingWizard.containerId },
    });
    liveDashboardBindingWizard.facts = response.data || null;
    liveDashboardBindingWizard.view = response.data?.view || null;
    const intent = response.data?.bindingIntent || {};
    const source = liveDashboardBindingWizardSource(intent);
    const reservationToken = String(intent.reservationToken || "").trim();
    const nextAccountId = Number(intent.accountId) || Number(source?.accountId) || Number(
      liveDashboardBindingState.accounts.find(
        (account) => account.displayName === String(intent.accountName || liveDashboardBindingWizard.accountName || "").trim()
      )?.id
    ) || null;
    const nextConnectionId = Number(intent.connectionId) || Number(source?.connectionId) || null;
    const nextRoomName = String(source?.roomName || intent.roomName || liveDashboardBindingWizard.roomName || "").trim();
    const nextAccountName = String(source?.accountName || intent.accountName || liveDashboardBindingWizard.accountName || "").trim();
    if (reservationToken !== liveDashboardBindingWizard.reservationToken ||
      nextAccountId !== liveDashboardBindingWizard.accountId ||
      nextConnectionId !== liveDashboardBindingWizard.connectionId ||
      nextRoomName !== liveDashboardBindingWizard.roomName ||
      nextAccountName !== liveDashboardBindingWizard.accountName) {
      liveDashboardBindingWizard.accountId = nextAccountId;
      liveDashboardBindingWizard.connectionId = nextConnectionId;
      liveDashboardBindingWizard.roomName = nextRoomName;
      liveDashboardBindingWizard.accountName = nextAccountName;
      liveDashboardBindingWizard.reservationToken = reservationToken;
      await persistLiveDashboardBindingWizard();
    }
    if (liveDashboardBindingWizard.view?.state === "ready") {
      liveDashboardSourceDraft.bindingStatus = "bound";
      await loadLiveDashboardBinding();
    }
  } catch (error) {
    liveDashboardBindingWizard.error = error.message || "读取连接状态失败";
  } finally {
    liveDashboardBindingWizard.loading = false;
    renderLiveDashboardBindingWizard();
    if (manual) liveDashboardDrawer?.refs.bindingWizardTitle.focus?.();
    scheduleLiveDashboardBindingWizardPoll();
  }
}

async function runLiveDashboardBindingWizardPrimaryAction() {
  if (!liveDashboardBindingWizardIsActive() || liveDashboardBindingWizard.loading) return;
  const action = liveDashboardDrawer?.refs.bindingWizardPrimary.dataset.action || "check_status";
  liveDashboardBindingWizard.loading = true;
  liveDashboardBindingWizard.error = "";
  renderLiveDashboardBindingWizard();
  try {
    if (["retry_pairing", "retry_claim", "start_pairing"].includes(action)) {
      await sendRuntimeMessage({
        type: action === "start_pairing" ? "BROWSER_SESSION_CONTAINER_BEGIN_PAIRING" : "BROWSER_SESSION_BINDING_RETRY",
        payload: {
          containerId: liveDashboardBindingWizard.containerId,
          site: liveDashboardBindingWizard.sourceType,
          sourceType: liveDashboardBindingWizard.sourceType,
          roomName: liveDashboardBindingWizard.roomName,
          accountName: liveDashboardBindingWizard.accountName,
          accountId: liveDashboardBindingWizard.accountId,
          connectionId: liveDashboardBindingWizard.connectionId,
          reservationToken: liveDashboardBindingWizard.reservationToken,
        },
      });
    } else if (action === "open_session") {
      await sendRuntimeMessage({
        type: "BROWSER_SESSION_BINDING_OPEN",
        payload: { containerId: liveDashboardBindingWizard.containerId, site: liveDashboardBindingWizard.sourceType },
      });
    }
  } catch (error) {
    liveDashboardBindingWizard.error = error.message || "连接操作失败";
  } finally {
    liveDashboardBindingWizard.loading = false;
    await refreshLiveDashboardBindingWizard({ manual: true });
  }
}

async function cancelLiveDashboardBindingWizard() {
  if (!liveDashboardBindingWizardIsActive() || liveDashboardBindingWizard.loading) return;
  liveDashboardBindingWizard.loading = true;
  renderLiveDashboardBindingWizard();
  try {
    await sendRuntimeMessage({
      type: "BROWSER_SESSION_BINDING_CANCEL",
      payload: {
        containerId: liveDashboardBindingWizard.containerId,
        sourceType: liveDashboardBindingWizard.sourceType,
        roomName: liveDashboardBindingWizard.roomName,
        accountName: liveDashboardBindingWizard.accountName,
        accountId: liveDashboardBindingWizard.accountId,
        connectionId: liveDashboardBindingWizard.connectionId,
        reservationToken: liveDashboardBindingWizard.reservationToken,
      },
    });
  } catch (error) {
    liveDashboardBindingWizard.error = error.message || "取消本次设置失败";
    liveDashboardBindingWizard.loading = false;
    renderLiveDashboardBindingWizard();
    return;
  }
  stopLiveDashboardBindingWizardPoll();
  liveDashboardBindingWizard = {
    containerId: "",
    sessionLabel: "",
    sourceType: "",
    roomName: "",
    accountName: "",
    accountId: null,
    connectionId: null,
    reservationToken: "",
    startedAt: 0,
    facts: null,
    view: null,
    loading: false,
    error: "",
    pollTimer: null,
  };
  await persistLiveDashboardBindingWizard();
  liveDashboardSourceDraft.sessionMode = "current";
  liveDashboardSourceDraft.sessionContainerId = "";
  liveDashboardSourceDraft.sessionLabel = "";
  renderLiveDashboardSourceConfig();
  liveDashboardDrawer?.refs.sourceUseCurrentSession.focus();
}
async function createLiveDashboardSourceSession() {
  const refs = liveDashboardDrawer?.refs;
  if (!refs) return;
  const account = liveDashboardAccountById(refs.sourceAccount.value);
  const accountId = Number(account?.id) || null;
  const accountName = String(account?.displayName || "").trim();
  const roomName = liveDashboardLegacyRoomNameForAccount(
    accountId,
    liveDashboardSourceDraft.roomName
  );
  const sessionMode = liveDashboardSourceDraft.sessionMode;
  if (!accountId || !accountName) {
    refs.sourceConfigStatus.textContent = "请先选择全局账号。";
    return;
  }
  liveDashboardSourceDraft = { ...liveDashboardSourceDraft, accountId, accountName, roomName };
  if (sessionMode === "current") {
    refs.sourceConfigStatus.textContent = "当前浏览器会话直接连接当前页，无需新建会话。";
    return;
  }
  refs.sourceCreateSession.disabled = true;
  try {
    const sourceType = liveDashboardSourceDraft.sourceType;
    const eligibleSessions = liveDashboardEligibleSessions();
    const selectedSession = eligibleSessions.find(
      (container) => container.id === liveDashboardSourceDraft.sessionContainerId
    );
    if (sessionMode === "existing" && !selectedSession) {
      throw new Error("请选择已有独立会话");
    }
    if (selectedSession && !selectedSession.policy.ok) {
      throw new Error(selectedSession.policy.message);
    }
    const reservation = await sendRuntimeMessage({
      type: "LIVE_DASHBOARD_SOURCE_RESERVE",
      payload: { sourceType, roomName, accountName, accountId },
    });
    const source = reservation.data?.source;
    if (!source?.id) throw new Error("待绑定数据连接创建失败");
    const reservationToken = String(source.reservationToken || "").trim();
    if (!reservationToken) throw new Error("待绑定数据连接缺少预留凭据，请重新创建会话");
    const sourceScope = {
      sourceType: String(source.sourceType || sourceType).trim(),
      roomName: String(source.roomName || "").trim(),
      accountName: String(source.accountName || "").trim(),
      accountId: Number(source.accountId) || accountId,
      connectionId: Number(source.connectionId) || null,
    };
    if (!sourceScope.sourceType || !sourceScope.accountName || !sourceScope.accountId || !sourceScope.connectionId) {
      throw new Error("待绑定数据连接缺少规范身份，请刷新连接后重试");
    }
    if (source.bindingStatus === "bound") {
      throw new Error("该数据连接已绑定账号会话，请在所属会话中更新页面网址");
    }
    const sourceLabel = liveDashboardSourceLabel(sourceScope);
    const platformLabel = sourceType === "qianchuan" ? "千川" : sourceType === "shop" ? "抖店" : "罗盘";
    let containerId = "";
    let sessionLabel = "";
    if (sessionMode === "existing") {
      containerId = selectedSession.id;
      sessionLabel = selectedSession.label || "所选账号会话";
    } else {
      const defaultLabel = [accountName, platformLabel].join(" · ");
      const response = await sendRuntimeMessage({
        type: "BROWSER_SESSION_CONTAINER_CREATE",
        payload: {
          site: sourceType,
          open: false,
          label: String(refs.sourceSessionLabel.value || "").trim() || defaultLabel,
        },
      });
      containerId = response.data?.container?.id || "";
      sessionLabel = response.data?.container?.label || defaultLabel;
    }
    if (!containerId) throw new Error("账号会话创建失败");
    let pairingError = null;
    try {
      await sendRuntimeMessage({
        type: "BROWSER_SESSION_CONTAINER_BEGIN_PAIRING",
        payload: {
          containerId,
          site: sourceScope.sourceType,
          ...sourceScope,
          reservationToken,
        },
      });
    } catch (error) {
      pairingError = error;
    }
    liveDashboardBindingState.selectedSourceId = source.id;
    liveDashboardSourceDraft = {
      ...liveDashboardSourceDraft,
      id: source.id,
      bindingStatus: "unbound",
      sessionContainerId: containerId,
      sessionLabel,
    };
    await loadLiveDashboardBinding();
    await activateLiveDashboardBindingWizard({
      containerId,
      sessionLabel,
      ...sourceScope,
      reservationToken,
    });
    if (pairingError) throw pairingError;
  } catch (error) {
    refs.sourceConfigStatus.textContent = error.message || "打开账号会话失败";
  } finally {
    refs.sourceCreateSession.disabled = false;
  }
}

async function unbindLiveDashboardSource({ trigger = null } = {}) {
  const refs = liveDashboardDrawer?.refs;
  const source = selectedLiveDashboardDataSource();
  if (!refs || !source?.id) return;
  const label = [
    liveDashboardSourceTypeLabel(source.sourceType),
    source.roomName,
    source.accountName,
  ].filter(Boolean).join(" · ");
  const confirmed = globalThis.confirm(
    "确定解除“" + label + "”吗？\n解除后该账号不再自动上传，需重新绑定才能恢复。不会删除账号会话、浏览器登录态或历史数据。"
  );
  if (!confirmed) return;
  const controls = [refs.sourceUnbind, refs.drawerUnbind, trigger].filter(Boolean);
  controls.forEach((control) => { control.disabled = true; });
  refs.sync.textContent = "正在解除数据连接…";
  try {
    const response = await sendRuntimeMessage({
      type: "BROWSER_SESSION_CONNECTION_UNBIND",
      payload: { sourceId: source.id },
    });
    liveDashboardBindingState.selectedSourceId = response.data?.source?.id || source.id;
    if (Array.isArray(response.data?.sources)) {
      liveDashboardBindingState.sources = response.data.sources;
    }
    await loadLiveDashboardBinding();
    liveDashboardSourceDraft = {
      ...liveDashboardSourceDraft,
      bindingStatus: "unbound",
      sessionMode: "current",
      sessionContainerId: "",
      sessionLabel: "",
    };
    renderLiveDashboardSourceConfig();
    if (response.data?.cleanupWarning) {
      refs.sync.textContent = response.data.cleanupWarning;
      refs.sourceConfigStatus.textContent = response.data.cleanupWarning;
    }
  } catch (error) {
    const message = error.message || "解除绑定失败";
    refs.sourceConfigStatus.textContent = message;
    refs.sync.textContent = message;
  } finally {
    controls.forEach((control) => { control.disabled = false; });
  }
}

async function deleteLiveDashboardSource() {
  const refs = liveDashboardDrawer?.refs;
  if (refs) refs.sourceConfigStatus.textContent = "删除连接请登录工作台操作；插件仅支持解除绑定";
}

function renderLiveDashboardSourceConfig() {
  const refs = liveDashboardDrawer?.refs;
  if (!refs) return;
  const sourceConfigCopy = refs.configView?.querySelector(".source-config-copy");
  if (sourceConfigCopy) {
    sourceConfigCopy.textContent = "数据连接以“平台 + 账号”为唯一身份；直播间仅说明该账号当前可用的排班范围。";
  }
  const sourceType = liveDashboardSourceDraft.sourceType;
  const isBound = liveDashboardSourceDraft.bindingStatus === "bound";
  const isRebind = Number.isSafeInteger(Number(liveDashboardSourceDraft.rebindConnectionId)) &&
    Number(liveDashboardSourceDraft.rebindConnectionId) > 0;
  const sessionMode = liveDashboardSourceDraft.sessionMode || "current";
  const platformLabel = liveDashboardSourceTypeLabel(sourceType);
  const matchesCurrentPage = liveDashboardPageMatchesDraft(sourceType);
  const selectedSource = selectedLiveDashboardDataSource();
  refs.configTitle.textContent = isRebind
    ? "重新绑定数据连接"
    : liveDashboardSourceDraft.id ? "编辑数据连接" : "添加数据连接";
  [
    [refs.sourceTypeCompass, "compass"],
    [refs.sourceTypeQianchuan, "qianchuan"],
  ].forEach(([button, value]) => {
    const active = sourceType === value;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
    button.disabled = isBound;
  });
  const accounts = liveDashboardAccountOptions(selectedSource);
  const selectedAccount = accounts.find(
    (account) => account.id === Number(liveDashboardSourceDraft.accountId)
  ) || null;
  if (selectedAccount) {
    liveDashboardSourceDraft.accountId = selectedAccount.id;
    liveDashboardSourceDraft.accountName = selectedAccount.displayName;
    liveDashboardSourceDraft.roomName = liveDashboardLegacyRoomNameForAccount(
      selectedAccount.id,
      liveDashboardSourceDraft.roomName
    );
  }
  setLiveDashboardBindingOptions(
    refs.sourceAccount,
    accounts.map((account) => ({ value: account.id, label: account.displayName })),
    selectedAccount?.id || "",
    accounts.length ? "请选择全局账号" : "未读取到已确认账号"
  );
  refs.sourceAccount.disabled = isBound || !accounts.length;
  const accountRoomNames = selectedAccount
    ? liveDashboardAccountRoomNames(selectedAccount.id, liveDashboardSourceDraft.roomName)
    : [];
  refs.sourceAccountScope.hidden = !selectedAccount;
  refs.sourceAccountScopeName.textContent = accountRoomNames.length
    ? accountRoomNames.join("、")
    : "尚未关联直播间";
  refs.sourceAccountScopeCopy.textContent = accountRoomNames.length
    ? "创建连接后，服务端会按账号和排班时段自动判定数据单。"
    : "暂未关联排班范围；仍可连接，后续由排班和实际时间自动判定数据单。";
  const hasSelectedAccount = Boolean(
    selectedAccount && String(liveDashboardSourceDraft.accountName || "").trim()
  );
  const boundSessionLabel = String(
    liveDashboardSourceDraft.sessionLabel ||
      (selectedSource?.sessionContainer?.mode === "shared" ? "默认浏览器" : "")
  ).trim() || "独立账号会话";
  refs.sourceBoundSession.hidden = !isBound;
  refs.sourceBoundSessionName.textContent = boundSessionLabel;
  refs.sourceBoundSessionCopy.textContent = "此连接的页面只能在“" + boundSessionLabel + "”中打开、更新和提交。";
  refs.sourceSessionModeField.hidden = isBound || isRebind;
  refs.sourceSessionLabel.value = sessionMode === "new" ? liveDashboardSourceDraft.sessionLabel || "" : "";

  [
    [refs.sourceUseCurrentSession, "current"],
    [refs.sourceUseExistingSession, "existing"],
    [refs.sourceUseNewSession, "new"],
  ].forEach(([button, value]) => {
    const active = sessionMode === value;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
    button.disabled = isBound;
  });

  const sessions = liveDashboardExistingIndependentSessions();
  const validSessions = sessions.filter((session) => session.policy.ok);
  if (!isBound && !validSessions.some((session) => session.id === liveDashboardSourceDraft.sessionContainerId)) {
    liveDashboardSourceDraft.sessionContainerId = "";
  }
  setLiveDashboardBindingOptions(
    refs.sourceSessionSelect,
    validSessions.map((session) => ({
      value: session.id,
      label: session.label + " · " + session.policy.message,
    })),
    isBound ? "" : liveDashboardSourceDraft.sessionContainerId,
    validSessions.length ? "请选择独立会话" : "暂无可用独立会话"
  );
  refs.sourceExistingSessionField.hidden = isBound || isRebind || sessionMode !== "existing";
  refs.sourceNewSessionField.hidden = isBound || isRebind || sessionMode !== "new";
  refs.sourceCreateSession.hidden = isBound || isRebind || sessionMode === "current" || sessionMode === "bound";
  refs.sourceCreateSession.textContent = sessionMode === "existing"
    ? "预留连接并打开会话"
    : "创建会话并预留连接";
  refs.sourceCreateSession.disabled =
    !hasSelectedAccount ||
    (sessionMode === "existing" && !liveDashboardSourceDraft.sessionContainerId);
  refs.sourceSave.hidden = isBound || sessionMode !== "current";
  refs.sourceSave.textContent = isRebind ? "确认重新绑定当前页" : "连接当前页";
  refs.sourceSave.disabled = !matchesCurrentPage || !hasSelectedAccount;
  refs.sourceDelete.hidden = !liveDashboardSourceDraft.id;
  refs.sourceDelete.disabled = true;
  refs.sourceDelete.textContent = "删除请到工作台";
  refs.sourceDelete.title = "请登录工作台管理数据连接；本插件可解除绑定";
  refs.sourceUnbind.hidden = !isBound;
  let policyText = "默认浏览器就是当前 Chrome，会直接保存本页网址与登录态。";
  let policyWarn = false;
  if (isBound) {
    policyText = "当前所属会话：\"" + boundSessionLabel + "\"。解除绑定后才能改用其他会话。";
  } else if (sessionMode === "existing") {
    const selectedSession = validSessions.find((session) => session.id === liveDashboardSourceDraft.sessionContainerId);
    policyText = selectedSession
      ? selectedSession.policy.message + " 打开后请登录并在新窗口连接当前页。"
      : "请选择一个兼容的独立会话。";
    policyWarn = !selectedSession;
  } else if (sessionMode === "new") {
    policyText = "先预留这条数据连接，再创建独立 Chrome 会话并打开平台官网；登录后在新窗口点击“连接当前页”。";
  } else if (!matchesCurrentPage) {
    policyText = "请先打开“" + platformLabel + "”页面，再用当前浏览器会话连接。";
    policyWarn = true;
  }
  refs.sourceSessionPolicy.textContent = policyText;
  refs.sourceSessionPolicy.classList.toggle("warn", policyWarn);
  refs.sourceConfigStatus.textContent = isRebind
    ? "请确认平台和全局账号；保存后只更新当前页的连接归属，不改动登录态或页面。"
    : isBound
    ? "当前已绑定到“" + boundSessionLabel + "”。本台已授权电脑可直接解除绑定，再到目标会话重新连接。"
    : hasSelectedAccount
      ? "可直接建立账号连接；直播间范围由排班自动判定。"
      : "请选择全局账号，直播间会由排班自动判定。";
  renderLiveDashboardBindingWizard();
}

function openLiveDashboardSourceConfig({ source = null, isNew = false, rebindConnectionId = null } = {}) {
  const selected = isNew ? null : source || selectedLiveDashboardDataSource();
  const executor = liveDashboardExecutorForSource(selected);
  liveDashboardSourceDraft = {
    id: selected?.id || "",
    sourceType: selected?.sourceType || liveDashboardPageSourceType() || "compass",
    roomName: selected?.roomName || "",
    accountName: selected?.accountName || "",
    accountId: Number(selected?.accountId) || null,
    rebindConnectionId: Number.isSafeInteger(Number(rebindConnectionId)) && Number(rebindConnectionId) > 0
      ? Number(rebindConnectionId)
      : selected?.bindingStatus === "unbound" ? Number(selected?.connectionId) || null : null,
    pageUrl: selected?.pageUrl || "",
    executorInstanceId: executor?.id || "",
    bindingStatus: selected?.bindingStatus || "unbound",
    sessionMode: selected?.bindingStatus === "bound" ? "bound" : "current",
    sessionContainerId: selected?.sessionContainerId || "",
    sessionLabel: selected?.sessionContainer?.label || "",
  };
  liveDashboardDrawer?.setView("config");
  restoreLiveDashboardBindingWizard().catch(() => {});
}

async function refreshLiveDashboardBrowserSession() {
  try {
    const response = await sendRuntimeMessage({ type: "BROWSER_SESSION_LAUNCHER_STATUS" });
    liveDashboardBindingState = {
      ...liveDashboardBindingState,
      launcher: response?.data || liveDashboardBindingState.launcher,
    };
    renderLiveDashboardBinding();
  } catch (_error) {
    // 会话代理暂不可用时保留上一次已知身份，避免抽屉因瞬时失败跳变。
  }
}

async function loadLiveDashboardBinding() {
  await restoreLiveDashboardSelectedSource();
  const requestVersion = ++liveDashboardBindingRequestVersion;
  const selectedSourceId = liveDashboardBindingState.selectedSourceId;
  try {
    const [response, sourceResponse, scheduleResponse, launcherResponse] = await Promise.all([
      sendRuntimeMessage({ type: "EXECUTOR_STATUS" }),
      sendRuntimeMessage({ type: "LIVE_DASHBOARD_SOURCES_GET" }),
      sendRuntimeMessage({ type: "LIVE_DASHBOARD_SCHEDULES_GET" }),
      sendRuntimeMessage({ type: "BROWSER_SESSION_LAUNCHER_STATUS" }).catch(() => ({ data: { available: false, context: {}, containers: [] } })),
    ]);
    let executors = Array.isArray(response.captureLabExecutors) ? response.captureLabExecutors : [];
    const sources = Array.isArray(sourceResponse.data) ? sourceResponse.data : [];
    const launcher = launcherResponse?.data || { available: false, context: {}, containers: [] };
    let currentExecutor = executors.find(isCurrentLiveDashboardExecutor) || null;
    const sourceType = liveDashboardPageSourceType();
    const currentSessionId = String(launcher.context?.containerId || "").trim();
    const currentSource = currentExecutor
      ? sources.find(
          (source) =>
            source.sourceType === sourceType &&
            source.sessionContainerId === currentSessionId &&
            liveDashboardExecutorMatchesSource(currentExecutor, source)
        ) || null
      : sources.find(
          (source) =>
            source.sourceType === sourceType &&
            source.bindingStatus !== "unbound" &&
            source.sessionContainerId === currentSessionId
        ) || null;
    const selectedSourceMissing = Boolean(selectedSourceId) &&
      !sources.some((source) => source.id === selectedSourceId);
    const rebindRequiredSourceId = selectedSourceMissing
      ? selectedSourceId
      : liveDashboardBindingState.rebindRequiredSourceId;
    const nextSelectedSourceId = rebindRequiredSourceId
      ? ""
      : sources.some((source) => source.id === selectedSourceId)
        ? selectedSourceId
        : currentSource?.id || sources.find((source) => source.sourceType === sourceType)?.id || sources[0]?.id || "";
    const selectedSource = sources.find((source) => source.id === nextSelectedSourceId) || null;
    let selectedExecutor = selectedSource
      ? executors.find((executor) => liveDashboardExecutorMatchesSource(executor, selectedSource)) || null
      : null;
    // 旧执行器曾只保存“直播间 + 账号名”。排班房间改名后会失去匹配；
    // 在已连接的当前页面补齐规范 accountId，后续都按账号而非旧名称工作。
    if (
      selectedSource &&
      !selectedExecutor &&
      selectedSource.sourceType !== "shop" &&
      selectedSource.bindingStatus !== "unbound" &&
      selectedSource.sourceType === sourceType &&
      selectedSource.sessionContainerId === currentSessionId
    ) {
      const repaired = await sendRuntimeMessage({
        type: "CAPTURE_LAB_REGISTER",
        payload: {
          profileId: liveDashboardProfileIdForSource(selectedSource),
          pageUrl: location.href,
          pageTitle: document.title,
          roomName: selectedSource.roomName,
          accountName: selectedSource.accountName,
          accountId: Number(selectedSource.accountId) || null,
          connectionId: Number(selectedSource.connectionId) || null,
          containerId: String(selectedSource.sessionContainerId || ""),
          tabs: [selectedSource.sourceType === "qianchuan" ? "qianchuan_dashboard_structured" : "live_dashboard_structured"],
          followMode: "auto",
          scheduleMode: "half_hourly",
          scheduleMinute: 30,
        },
      }).catch(() => null);
      if (Array.isArray(repaired?.data?.executors)) {
        executors = repaired.data.executors;
        currentExecutor = executors.find(isCurrentLiveDashboardExecutor) || currentExecutor;
        selectedExecutor = executors.find((executor) =>
          liveDashboardExecutorMatchesSource(executor, selectedSource)) || null;
      }
    }
    const [submissionResponse, dataSheetResponse] = await Promise.all([
      selectedExecutor
        ? sendRuntimeMessage({
            type: "LIVE_DASHBOARD_SUBMISSION_GET",
            payload: { executorInstanceId: selectedExecutor.id },
          })
        : null,
      selectedSource && liveDashboardProfileIdForSource(selectedSource)
        ? sendRuntimeMessage({
            type: "LIVE_DASHBOARD_DATA_SHEETS_GET",
            payload: {
              profileId: liveDashboardProfileIdForSource(selectedSource),
              roomName: selectedSource.roomName,
              accountName: selectedSource.accountName,
              accountId: selectedSource.accountId,
            },
          })
        : null,
    ]);
    const manualDataSheets = Array.isArray(dataSheetResponse?.data?.sheets)
      ? dataSheetResponse.data.sheets
      : [];
    const previousManualId = nextSelectedSourceId === selectedSourceId
      ? String(liveDashboardBindingState.selectedManualDataSheetId || "")
      : "";
    if (requestVersion !== liveDashboardBindingRequestVersion) return liveDashboardBindingState;
    liveDashboardBindingState = {
      rooms: normalizeLiveDashboardBindingRooms(response.scheduleRooms),
      accounts: normalizeLiveDashboardBindingAccounts(response.liveAccounts),
      schedules: normalizeLiveDashboardSchedules(scheduleResponse.data),
      submission: submissionResponse?.data || null,
      manualDataSheets,
      selectedManualDataSheetId: manualDataSheets.some((sheet) => String(sheet.id) === previousManualId)
        ? previousManualId
        : "",
      executors,
      sources,
      launcher,
      currentExecutor,
      selectedSourceId: nextSelectedSourceId,
      rebindRequiredSourceId,
      error: "",
    };
    persistLiveDashboardSelectedSource().catch(() => {});
  } catch (error) {
    if (requestVersion !== liveDashboardBindingRequestVersion) return liveDashboardBindingState;
    liveDashboardBindingState = {
      ...liveDashboardBindingState,
      error: error.message || "无法读取数据连接状态",
    };
  }
  renderLiveDashboardBinding();
  setLiveDashboardAutoUploadRefresh(
    Boolean(liveDashboardDrawer?.refs?.app.classList.contains("is-open")) &&
      liveDashboardDrawer?.activeView === "data"
  );
  return liveDashboardBindingState;
}

async function saveLiveDashboardSourceConfig() {
  const refs = liveDashboardDrawer?.refs;
  if (!refs) return;
  const account = liveDashboardAccountById(refs.sourceAccount.value);
  const accountId = Number(account?.id) || null;
  const accountName = String(account?.displayName || "").trim();
  const roomName = liveDashboardLegacyRoomNameForAccount(
    accountId,
    liveDashboardSourceDraft.roomName
  );
  const sourceType = liveDashboardSourceDraft.sourceType;
  if (!accountId || !accountName) {
    refs.sourceConfigStatus.textContent = "请选择全局账号后再保存。";
    return;
  }
  if (!liveDashboardPageMatchesDraft(sourceType)) {
    refs.sourceConfigStatus.textContent = "请先打开“" + liveDashboardSourceTypeLabel(sourceType) + "”页面，再连接当前页。";
    return;
  }
  const snapshot = sourceType === "shop" ? null : captureContextSnapshot({ roomName, accountName, pageUrl: location.href });
  const accountUnverified = Boolean(snapshot && !snapshot.scope.accountMatched);
  liveDashboardSourceDraft = { ...liveDashboardSourceDraft, accountId, accountName, roomName };
  refs.sourceSave.disabled = true;
  try {
    const rebindConnectionId = Number(liveDashboardSourceDraft.rebindConnectionId);
    const sourceResponse = await sendRuntimeMessage(
      Number.isSafeInteger(rebindConnectionId) && rebindConnectionId > 0
        ? {
          type: "LIVE_DASHBOARD_CONNECTION_REBIND",
          payload: {
            connectionId: rebindConnectionId,
            sourceType,
            accountId,
            pageUrl: location.href,
          },
        }
        : {
          type: "LIVE_DASHBOARD_SOURCE_SAVE",
          payload: {
            id: liveDashboardSourceDraft.id,
            sourceType,
            tags: [],
            roomName,
            accountName,
            ...(accountId ? { accountId } : {}),
            pageUrl: location.href,
          },
        }
    );
    const savedSource = sourceResponse.data?.source || {
      id: liveDashboardSourceDraft.id,
      sourceType,
      roomName,
      accountName,
      ...(accountId ? { accountId } : {}),
    };
    if (sourceType !== "shop") {
      const executor = liveDashboardExecutorForSource(savedSource);
      await sendRuntimeMessage({
        type: "CAPTURE_LAB_REGISTER",
        payload: {
          instanceId: liveDashboardSourceDraft.executorInstanceId || executor?.id || "",
          profileId: liveDashboardProfileIdForSource(savedSource),
          pageUrl: location.href,
          pageTitle: document.title,
          roomName,
          accountName,
          accountId: Number(savedSource.accountId) || accountId || null,
          connectionId: Number(savedSource.connectionId) || null,
          containerId: String(savedSource.sessionContainerId || ""),
          tabs: [sourceType === "qianchuan" ? "qianchuan_dashboard_structured" : "live_dashboard_structured"],
          followMode: "auto",
          scheduleMode: "half_hourly",
          scheduleMinute: 30,
        },
      });
    }
    liveDashboardBindingState.selectedSourceId = savedSource.id || "";
    liveDashboardBindingState.rebindRequiredSourceId = "";
    persistLiveDashboardSelectedSource().catch(() => {});
    await loadLiveDashboardBinding();
    liveDashboardDrawer?.setView("data");
    if (accountUnverified) {
      refs.sync.textContent = "已按所选账号连接；页面未能读取账号，仅作为当前页绑定。";
    }
  } catch (error) {
    refs.sourceConfigStatus.textContent = error.message || "保存连接失败";
  } finally {
    refs.sourceSave.disabled = false;
  }
}

async function reconnectLiveDashboardBinding() {
  const refs = liveDashboardDrawer?.refs;
  const source = selectedLiveDashboardDataSource();
  if (!refs || !source) return;
  if (source.bindingStatus === "unbound" && Number(source.connectionId) > 0) {
    openLiveDashboardSourceConfig({ rebindConnectionId: Number(source.connectionId) });
    return;
  }
  if (!liveDashboardPageMatchesDraft(source.sourceType)) {
    refs.sync.textContent = "请先打开“" + liveDashboardSourceTypeLabel(source.sourceType) + "”页面。";
    return;
  }
  if (source.bindingStatus !== "unbound" && !isCurrentLiveDashboardConnection(source)) {
    refs.sync.textContent = "当前页面不属于该连接的账号会话，请先打开所属会话。";
    return;
  }
  const executor = liveDashboardExecutorForSource(source);
  refs.reconnect.disabled = true;
  try {
    const snapshot = source.sourceType === "shop" ? null : captureContextSnapshot({ accountName: source.accountName, pageUrl: source.pageUrl });
    const accountUnverified = Boolean(snapshot && !snapshot.scope.accountMatched);
    await sendRuntimeMessage({
      type: source.bindingStatus === "unbound" ? "LIVE_DASHBOARD_SOURCE_SAVE" : "LIVE_DASHBOARD_CONNECTION_PAGE_SYNC",
      payload: source.bindingStatus === "unbound"
        ? {
          id: source.id,
          sourceType: source.sourceType,
          tags: [],
          roomName: source.roomName,
          accountName: source.accountName,
          ...(Number(source.accountId) > 0 ? { accountId: Number(source.accountId) } : {}),
          pageUrl: location.href,
        }
        : { source, pageUrl: location.href },
    });
    if (source.sourceType !== "shop") {
      await sendRuntimeMessage({
        type: "CAPTURE_LAB_REGISTER",
        payload: {
          instanceId: executor?.id || "",
          profileId: liveDashboardProfileIdForSource(source),
          pageUrl: location.href,
          pageTitle: document.title,
          roomName: source.roomName,
          accountName: source.accountName,
          accountId: Number(source.accountId) || null,
          connectionId: Number(source.connectionId) || null,
          containerId: String(source.sessionContainerId || ""),
          tabs: [source.sourceType === "qianchuan" ? "qianchuan_dashboard_structured" : "live_dashboard_structured"],
          followMode: "auto",
          scheduleMode: "half_hourly",
          scheduleMinute: 30,
        },
      });
    }
    await loadLiveDashboardBinding();
    if (accountUnverified) {
      refs.sync.textContent = "网址已更新；页面账号未读取，按已选账号归属。";
    }
  } catch (error) {
    refs.status.textContent = "失败";
    refs.status.className = "status bad";
    refs.sync.textContent = error.message || "连接当前页面失败";
  } finally {
    refs.reconnect.disabled = false;
  }
}
function qianchuanDrawerMetricDefinitions(metrics = {}) {
  const definitions = globalThis.QianchuanDashboardBridge?.RAW_METRIC_DEFINITIONS;
  if (Array.isArray(definitions) && definitions.length > 0) {
    return definitions.map(({ label, key, kind }) => [label, key, kind]);
  }

  return Object.entries(metrics).map(([key, metric]) => [
    metric?.sourceLabel || key,
    key,
    metric?.kind || "counter",
  ]);
}
function renderLiveDashboardDrawer(snapshot, { status = "reading", error = "" } = {}) {
  const drawer = ensureLiveDashboardDrawer();
  if (!drawer) return;
  const refs = drawer.refs;
  const metrics = snapshot?.metrics || {};
  const dataScope = liveDashboardDataScope();
  if (!snapshot || !dataScope.matched) {
    refs.start.textContent = "—";
    refs.end.textContent = "—";
    refs.updated.textContent = "—";
    refs.sync.textContent = error || dataScope.message || "当前页面未读取字段。";
    refs.metricsTitle.textContent = "本页字段";
    refs.metricsCount.textContent = "";
    refs.metrics.classList.remove("full");
    refs.metrics.classList.add("empty");
    refs.metrics.textContent = error || dataScope.message || "当前页面不属于所选数据连接，未读取也不展示字段。";
    renderLiveDashboardBinding();
    return;
  }
  refs.metrics.classList.remove("empty");
  refs.start.textContent = liveDashboardDrawerTime(snapshot?.session?.liveStartTime);
  refs.end.textContent = liveDashboardDrawerTime(snapshot?.session?.liveEndTime);
  refs.updated.textContent = liveDashboardDrawerTime(snapshot?.capturedAt);
  refs.sync.textContent = error || (status === "success" ? "已同步" : status === "error" ? "同步失败" : "正在读取页面数据");
  const isQianchuanDashboard = snapshot?.source === "qianchuan_dashboard";
  const metricDefinitions = isQianchuanDashboard
    ? qianchuanDrawerMetricDefinitions(metrics)
    : [
        ["直播间成交金额", "liveRevenue", "currency"],
        ["千次观看成交金额", "gpm", "currency"],
        ["成交人数", "dealPeople", "number"],
        ["成交件数", "dealItems", "number"],
        ["观看-成交率(人数)", "viewConversionRate", "ratio"],
        ["商品点击-成交率(人数)", "productClickConversionRate", "ratio"],
        ["直播间成交金额（含异常交易）", "liveRevenueWithAbnormal", "currency"],
        ["累计观看人数", "cumulativeViewers", "number"],
        ["曝光次数", "exposureCount", "number"],
        ["退款金额", "refundAmount", "currency"],
        ["千川消耗", "qianchuanSpend", "currency"],
        ["实时在线人数", "averageOnlineUsers", "number"],
      ];
  const requiredTotal = Number(snapshot?.completeness?.requiredTotal) || metricDefinitions.length;
  const requiredPresent = Number(snapshot?.completeness?.requiredPresent);
  refs.metricsTitle.textContent = isQianchuanDashboard ? "全屏原始字段" : "核心指标";
  refs.metricsCount.textContent = isQianchuanDashboard
    ? `${Number.isFinite(requiredPresent) ? requiredPresent : 0}/${requiredTotal} 项`
    : "";
  refs.metrics.classList.toggle("full", isQianchuanDashboard);
  refs.metrics.textContent = "";
  const metricFragment = document.createDocumentFragment();
  metricDefinitions.forEach(([label, key, kind]) => {
    const item = document.createElement("div");
    item.className = "metric";
    const labelNode = document.createElement("div");
    labelNode.className = "metric-label";
    labelNode.textContent = label;
    const valueNode = document.createElement("div");
    valueNode.className = "metric-value";
    valueNode.textContent = liveDashboardDrawerMetric(metrics[key], kind, {
      ratioAsPercentagePoints: isQianchuanDashboard,
    });
    item.append(labelNode, valueNode);
    metricFragment.append(item);
  });
  refs.metrics.appendChild(metricFragment);
  renderLiveDashboardBinding();
}

function currentLiveDashboardBridge() {
  return liveDashboardPageAdapter.currentLiveDashboardBridge();
}

async function syncLiveDashboardState() {
  return liveDashboardPageAdapter.syncLiveDashboardState();
}

function scheduleLiveDashboardStateSync() {
  return liveDashboardPageAdapter.scheduleLiveDashboardStateSync();
}

async function prepareLiveDashboardFinalSnapshot(options = {}) {
  return liveDashboardPageAdapter.prepareLiveDashboardFinalSnapshot(options);
}
function setupLiveDashboardStateSync() {
  if (!isManagedDataConnectionPage()) return;
  ensureLiveDashboardDrawer();
  loadLiveDashboardBinding().catch(() => {});
  if (!currentLiveDashboardBridge()) return;
  syncLiveDashboardState().catch(() => {});
  registerPageListener(document, LIVE_DASHBOARD_BASE_INFO_EVENT, scheduleLiveDashboardStateSync);
  registerPageListener(document, QIANCHUAN_DASHBOARD_NETWORK_EVENT, scheduleLiveDashboardStateSync);
  liveDashboardBridgeTimer = setInterval(() => {
    syncLiveDashboardState().catch(() => {});
  }, LIVE_DASHBOARD_BRIDGE_INTERVAL_MS);
  liveDashboardSessionRefreshTimer = setInterval(() => {
    refreshLiveDashboardBrowserSession().catch(() => {});
  }, LIVE_DASHBOARD_BRIDGE_INTERVAL_MS);
  liveDashboardStatusRefreshTimer = setInterval(() => {
    loadLiveDashboardBinding().catch(() => {});
  }, LIVE_DASHBOARD_STATUS_REFRESH_INTERVAL_MS);
  if (document.body && globalThis.MutationObserver) {
    liveDashboardBridgeObserver = new MutationObserver(scheduleLiveDashboardStateSync);
    liveDashboardBridgeObserver.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  }
  registerPageListener(window,
    "beforeunload",
    () => {
      if (liveDashboardBridgeTimer) clearInterval(liveDashboardBridgeTimer);
      if (liveDashboardSessionRefreshTimer) clearInterval(liveDashboardSessionRefreshTimer);
      if (liveDashboardStatusRefreshTimer) clearInterval(liveDashboardStatusRefreshTimer);
      if (liveDashboardAutoUploadRefreshTimer) clearInterval(liveDashboardAutoUploadRefreshTimer);
      if (liveDashboardBridgeDebounce) clearTimeout(liveDashboardBridgeDebounce);
      liveDashboardBridgeObserver?.disconnect();
      document.removeEventListener(LIVE_DASHBOARD_BASE_INFO_EVENT, scheduleLiveDashboardStateSync);
      document.removeEventListener(QIANCHUAN_DASHBOARD_NETWORK_EVENT, scheduleLiveDashboardStateSync);
      liveDashboardDrawer?.host?.remove();
    },
    { once: true }
  );
}

initializationCleanup.push(() => {
  for (const timer of [liveDashboardBridgeTimer, liveDashboardSessionRefreshTimer,
    liveDashboardStatusRefreshTimer, liveDashboardAutoUploadRefreshTimer]) {
    if (timer) clearInterval(timer);
  }
  if (liveDashboardBridgeDebounce) clearTimeout(liveDashboardBridgeDebounce);
  liveDashboardBridgeObserver?.disconnect();
  liveDashboardDrawer?.host?.remove();
});
setupBrowserSessionPairing();
setupDashboardBridge();
setupLiveDashboardStateSync();


// ===== 真实账号身份读取（目标架构 §4.3）=====
// 从已登录的受控页面读取稳定账号展示标识/账号 ID。
// 只返回标准化文本与受限诊断，不读 Cookie、Token、页面全文。
const IDENTITY_DOM_SELECTORS = [
  '[class*="shop-name"]',
  '[class*="shopName"]',
  '[class*="account-name"]',
  '[data-e2e*="shop"]',
];
// 只保留店铺/账号专属键：nickname、anchor_name 这类通用键在达人详情页
// 会抓到同行达人的名字（eng-review M2），不能当店铺身份。
const IDENTITY_JSON_KEYS = [
  "shop_name", "shopName", "shop_id", "shopId",
  "account_name", "accountName",
];

function normalizeAccountIdentityText(value) {
  return String(value || "").replace(/\s+/g, "").trim().slice(0, 120);
}

function identityFromDom() {
  for (const selector of IDENTITY_DOM_SELECTORS) {
    try {
      const el = document.querySelector(selector);
      const text = normalizeAccountIdentityText(el?.textContent || "");
      if (text && text.length >= 2 && !/登录|注册/.test(text)) {
        return { identity: text, source: "dom:" + selector };
      }
    } catch (_error) {
      // 继续尝试下一个选择器
    }
  }
  return null;
}

function identityFromStateScripts() {
  const scripts = Array.from(document.querySelectorAll("script"));
  for (const script of scripts) {
    const text = String(script.textContent || "");
    if (!text || text.length > 2 * 1024 * 1024) continue;
    for (const key of IDENTITY_JSON_KEYS) {
      const match = text.match(new RegExp('"' + key + '"\\s*:\\s*"([^"\\]{2,120})"'));
      const identity = normalizeAccountIdentityText(match?.[1] || "");
      if (identity) {
        return { identity, source: "state:" + key };
      }
    }
  }
  return null;
}

function collectDoudianAccountIdentity() {
  const fromDom = identityFromDom();
  const fromState = identityFromStateScripts();
  // DOM 优先：登录用户区域的展示身份比页面 state 更贴近真实账号（eng-review M2）
  const picked = fromDom || fromState || { identity: "", source: "none" };
  return {
    identity: picked.identity,
    identitySource: picked.source,
    pageHost: location.host,
    // 受限诊断：只报告各策略是否命中，不上传页面内容
    diagnostics: {
      domHit: Boolean(fromDom),
      stateHit: Boolean(fromState),
      scriptCount: document.scripts.length,
    },
  };
}

const contentMessageListener = (message, sender, sendResponse) => {
  if (message?.type === "LIVE_DASHBOARD_DRAWER_OPEN") {
    Promise.resolve()
      .then(async () => {
        const drawer = ensureLiveDashboardDrawer();
        drawer.setView("data");
        drawer.setOpen(true);
        await loadLiveDashboardBinding();
        drawer.refs.autoUploadTitle?.focus();
        return { opened: true };
      })
      .then((data) => sendResponse({ ok: true, data }))
      .catch((error) => sendResponse({ ok: false, error: error.message || "无法打开自动上传面板" }));
    return true;
  }

  if (message?.type === "LIVE_DASHBOARD_AUTO_UPLOAD_SUMMARY_GET") {
    Promise.resolve()
      .then(async () => {
        ensureLiveDashboardDrawer();
        await loadLiveDashboardBinding();
        const source = selectedLiveDashboardDataSource();
        return {
          sourceLabel: source ? liveDashboardSourceLabel(source) : "",
          connected: isSelectedLiveDashboardPageConnected(source),
          autoUpload: liveDashboardBindingState.submission?.autoUpload || null,
        };
      })
      .then((data) => sendResponse({ ok: true, data }))
      .catch((error) => sendResponse({ ok: false, error: error.message || "无法读取自动上传状态" }));
    return true;
  }

  if (competitorPageMessageController.handle(message, sendResponse)) return true;


  if (message?.type === "QIANCHUAN_CAPTURE_CONTEXT_PING") {
    sendResponse({ ok: true, ...captureContextSnapshot(message.payload || {}) });
    return true;
  }

  if (message?.type === "QIANCHUAN_CAPTURE_SCRIPT_PING") {
    sendResponse({
      ok: true,
      pageUrl: location.href,
      pageTitle: document.title,
      isCapturePage: isQianchuanCapturePage(),
      isBuyinPage: isBuyinPage(),
    });
    return true;
  }

  if (message?.type === "LIVE_DASHBOARD_PREPARE_FINAL_SNAPSHOT") {
    prepareLiveDashboardFinalSnapshot()
      .then((snapshot) => sendResponse({ ok: true, data: snapshot }))
      .catch((error) =>
        sendResponse({ ok: false, error: error.message || "最终数据准备失败" })
      );
    return true;
  }

  if (message?.type === "EXECUTOR_RUN_NOW") {
    runPendingCapture()
      .then(() => sendResponse({ ok: true }))
      .catch((error) =>
        sendResponse({ ok: false, error: error.message || "执行失败" })
      );
    return true;
  }

  if (message?.type === "CAPTURE_LAB_RUN_ONCE") {
    runCaptureLab({
      triggerType: "manual",
      executorInstanceId: message.payload?.executorInstanceId || "",
      profileId: message.payload?.profileId || "qianchuan_material",
      roomName: message.payload?.roomName || "",
      accountName: message.payload?.accountName || "",
      intervalMs: message.payload?.intervalMs || null,
      scheduleMode: message.payload?.scheduleMode || null,
      scheduleMinute: message.payload?.scheduleMinute ?? null,
      tabs: message.payload?.tabs || ["live_room", "video", "aigc"],
    })
      .then((result) => sendResponse({ ok: true, data: result }))
      .catch((error) =>
        sendResponse({ ok: false, error: error.message || "采集失败" })
      );
    return true;
  }

  if (message?.type === "CAPTURE_LAB_RUN_SCHEDULED") {
    runCaptureLab({
      triggerType: "scheduled",
      executorInstanceId: message.payload?.executorInstanceId || "",
      profileId: message.payload?.profileId || "qianchuan_material",
      roomName: message.payload?.roomName || "",
      accountName: message.payload?.accountName || "",
      intervalMs: message.payload?.intervalMs || AUTO_CAPTURE_INTERVAL_MS,
      scheduleMode: message.payload?.scheduleMode || null,
      scheduleMinute: message.payload?.scheduleMinute ?? null,
      tabs: message.payload?.tabs || ["live_room", "video", "aigc"],
    })
      .then((result) => sendResponse({ ok: true, data: result }))
      .catch((error) =>
        sendResponse({ ok: false, error: error.message || "定时采集失败" })
      );
    return true;
  }

  if (message?.type !== "QIANCHUAN_COLLECT_MATERIALS") return false;

  try {
    const tabType = message.tabType || "video";
    const result = collectFromTables(tabType);
    sendResponse({
      ok: true,
      tabType,
      records: result.records,
      tabSummary: result.tabSummary || null,
      meta: result.meta,
    });
  } catch (error) {
    sendResponse({
      ok: false,
      error: error.message || "采集失败",
    });
  }
  return true;
};
chrome.runtime.onMessage.addListener(contentMessageListener);
initializationCleanup.push(() => chrome.runtime.onMessage.removeListener(contentMessageListener));

if (isQianchuanCapturePage()) {
  const sendExecutorHeartbeat = () =>
    sendRuntimeMessage({
      type: "EXECUTOR_HEARTBEAT",
      payload: {
        status: captureRunning ? "running" : "idle",
        pageUrl: location.href,
        pageTitle: document.title,
      },
    }).catch(() => {});
  sendExecutorHeartbeat();
  const heartbeatTimer = window.setInterval(sendExecutorHeartbeat, HEARTBEAT_INTERVAL_MS);
  initializationCleanup.push(() => window.clearInterval(heartbeatTimer));
}

function formatLiveDashboardAttemptTime(value) {
  const date = new Date(value || "");
  if (!Number.isFinite(date.getTime())) return "时间未知";
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

function liveDashboardAutomaticAttemptText(submission = {}) {
  const attempt = submission.lastAutomaticAttempt || null;
  if (!attempt) {
    const run = submission.lastFinalizeRun || null;
    if (run?.status === "failed") {
      return [
        "上次自动任务 " + formatLiveDashboardAttemptTime(run.finishedAt || run.startedAt),
        "失败",
        run.failureNode || "scheduler",
        run.errorMessage || "任务启动失败",
      ].join(" · ");
    }
    return "尚无自动尝试记录";
  }
  const labels = {
    attempting: "执行中",
    waiting_snapshot: "等待快照",
    pending: "后端处理中",
    submitted: "成功",
    protected: "已保护",
    succeeded: "成功",
    failed: "失败",
  };
  const parts = [
    "上次自动尝试 " + formatLiveDashboardAttemptTime(attempt.updatedAt || attempt.attemptedAt),
    labels[attempt.status] || attempt.status || "未知结果",
  ];
  if (attempt.scheduledEndAt) {
    parts.push("目标结束 " + formatLiveDashboardAttemptTime(attempt.scheduledEndAt));
  }
  if (attempt.failureNode) parts.push("节点 " + attempt.failureNode);
  if (attempt.errorMessage) parts.push(String(attempt.errorMessage).slice(0, 100));
  if (attempt.extensionVersion) parts.push("插件 v" + attempt.extensionVersion);
  if (attempt.logStatus === "failed") {
    parts.push("在线日志未写入" + (attempt.logError ? "：" + String(attempt.logError).slice(0, 80) : ""));
  }
  return parts.join(" · ");
}
initialization.status = "ready";
} catch (error) {
  let cleaned = true;
  for (const cleanup of initializationCleanup.reverse()) {
    try { cleanup(); } catch (_) { cleaned = false; }
  }
  if (cleaned) delete globalThis[initializationKey];
  else initialization.status = "failed";
  // 不把页面错误原文带到后台日志；失败的初始化可以在清理后重试。
  throw new Error("CONTENT_SCRIPT_INITIALIZATION_FAILED");
}
})();
