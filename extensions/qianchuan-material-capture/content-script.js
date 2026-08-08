// 唯一插件版本源：必须与 manifest.json 同步，心跳与页面诊断都从这里读取。
const BROWSER_EXTENSION_VERSION = "0.2.17";

const BindingWizardStateApi = globalThis.BrowserSessionBindingWizardState;
const BindingWizardViewApi = globalThis.BrowserSessionBindingWizardView;
const LIVE_DASHBOARD_BINDING_WIZARD_STORAGE_KEY = "liveDashboardBindingWizard";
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
const LIVE_DASHBOARD_BRIDGE_DEBOUNCE_MS = 1200;
const LIVE_DASHBOARD_BASE_INFO_EVENT = "qianchuan-live-base-info";
const QIANCHUAN_DASHBOARD_NETWORK_EVENT = "qianchuan-dashboard-network";
const COMPASS_IDENTITY_LOOKUP_REQUEST_EVENT = "compass-identity-lookup-request";
const COMPASS_IDENTITY_LOOKUP_RESPONSE_EVENT = "compass-identity-lookup-response";
const COMPASS_IDENTITY_LOOKUP_REQUEST_ATTRIBUTE = "data-compass-identity-lookup-request";
const COMPASS_IDENTITY_LOOKUP_RESPONSE_ATTRIBUTE = "data-compass-identity-lookup-response";
let liveDashboardBridgeTimer = null;
let liveDashboardBridgeObserver = null;
let liveDashboardBridgeDebounce = null;
let liveDashboardBridgeSnapshot = null;
let liveDashboardDrawer = null;
let liveDashboardSessionRefreshTimer = null;
let liveDashboardStatusRefreshTimer = null;
let liveDashboardAutoUploadRefreshTimer = null;
let liveDashboardBindingState = {
  rooms: [],
  schedules: [],
  submission: null,
  manualDataSheets: [],
  selectedManualDataSheetId: "",
  executors: [],
  sources: [],
  launcher: { available: false, context: {}, containers: [] },
  currentExecutor: null,
  selectedSourceId: "",
  expandedRoomNames: new Set(),
  connectionGroupsInitialized: false,
  error: "",
};
let liveDashboardBindingWizard = {
  containerId: "",
  sessionLabel: "",
  sourceType: "",
  roomName: "",
  accountName: "",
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
  return (
    isQianchuanMaterialPage() ||
    isQianchuanDashboardPage() ||
    isCompassLiveDashboardPage()
  );
}

function isQianchuanMaterialPage() {
  return (
    location.hostname === "qianchuan.jinritemai.com" &&
    location.pathname.startsWith("/uni-prom/detail")
  );
}

function isQianchuanDashboardPage() {
  return (
    location.hostname === "qianchuan.jinritemai.com" &&
    location.pathname.startsWith("/board-next")
  );
}

function isCompassLiveDashboardPage() {
  return (
    location.hostname === "compass.jinritemai.com" &&
    location.pathname.startsWith("/screen/live/talent")
  );
}

function isShopBusinessPage() {
  return location.hostname === "fxg.jinritemai.com";
}

function isLiveDashboardRuntimePage(sourceType, pageUrl = location.href) {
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

function isManagedDataConnectionPage() {
  return [
    "compass.jinritemai.com",
    "qianchuan.jinritemai.com",
    "buyin.jinritemai.com",
    "fxg.jinritemai.com",
  ].includes(location.hostname);
}

function captureContextText(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/[|·•:：/\\()[\]{}]/g, "");
}

function sameNonEmptySearchParam(current, target, key) {
  const currentValue = current.searchParams.get(key);
  const targetValue = target.searchParams.get(key);
  return Boolean(currentValue) && currentValue === targetValue;
}

function sameCompassAccountScope(currentUrl, boundUrl) {
  try {
    const current = new URL(currentUrl);
    const target = new URL(boundUrl);
    if (current.hostname !== target.hostname) return false;
    const sameAnchor =
      sameNonEmptySearchParam(current, target, "anchorId") ||
      sameNonEmptySearchParam(current, target, "anchor_id");
    const sameAccount =
      sameNonEmptySearchParam(current, target, "aavid") ||
      sameNonEmptySearchParam(current, target, "account_id");
    return sameAnchor || sameAccount;
  } catch {
    return false;
  }
}

function captureContextSnapshot(expected = {}) {
  const url = new URL(location.href);
  const bodyText = captureContextText(document.body?.innerText || "");
  const titleText = captureContextText(document.title || "");
  const visibleText = bodyText + titleText;
  const roomName = String(expected.roomName || "").trim();
  const accountName = String(expected.accountName || "").trim();
  const boundPageUrl = String(expected.pageUrl || "").trim();
  const liveRoomId =
    url.searchParams.get("live_room_id") ||
    url.searchParams.get("liveRoomId") ||
    url.searchParams.get("room_id") ||
    url.searchParams.get("roomId") ||
    "";
  const anchorId = url.searchParams.get("anchorId") || url.searchParams.get("anchor_id") || "";
  const accountId = url.searchParams.get("aavid") || url.searchParams.get("account_id") || "";
  const roomMatched = !roomName || visibleText.includes(captureContextText(roomName));
  const hasAccountParams = Boolean(anchorId || accountId);
  const accountMatched =
    !accountName ||
    visibleText.includes(captureContextText(accountName)) ||
    (boundPageUrl && sameCompassAccountScope(url.href, boundPageUrl)) ||
    (!boundPageUrl && hasAccountParams);
  const profileId = isQianchuanDashboardPage()
    ? "qianchuan_dashboard"
    : isCompassLiveDashboardPage()
      ? "compass_live_dashboard"
      : isQianchuanMaterialPage()
        ? "qianchuan_material"
        : "";
  return {
    profileId,
    pageUrl: location.href,
    pageTitle: document.title,
    pageReady: document.readyState !== "loading" && Boolean(document.body),
    liveRoomId,
    anchorId,
    accountId,
    contextKey: [profileId, liveRoomId, anchorId, accountId].filter(Boolean).join("|"),
    scope: {
      roomMatched,
      accountMatched,
      scopeMatched: roomMatched && accountMatched,
    },
  };
}

function isBuyinPage() {
  return location.hostname === "buyin.jinritemai.com";
}

function isBuyinDarenSquarePage() {
  return (
    isBuyinPage() &&
    location.pathname.startsWith("/dashboard/servicehall/daren-square")
  );
}

function isBuyinDarenProfilePage() {
  return (
    isBuyinPage() &&
    location.pathname.startsWith("/dashboard/servicehall/daren-profile")
  );
}

function isCompassPage() {
  return location.hostname === "compass.jinritemai.com";
}

function isCompassCompetitorRankPage() {
  return isCompassPage() && location.pathname.startsWith("/shop/chance/rank-talent");
}

function isCompassLoginPage() {
  return isCompassPage() && (/login|passport/i.test(location.href) || document.title.includes("登录"));
}

const CATEGORY_PATH_SEPARATOR = "__RC_CASCADER_SPLIT__";
// 精选联盟真实完整目录已超过 7,600 节点；10,000 是异常保护，不能截断
// 正常平台目录，否则后续罗盘叶子无法与完整目录正确关联。
const CATEGORY_CATALOG_MAX_NODES = 10000;
const BUYIN_CATEGORY_CATALOG_ATTEMPTS = 3;
const BUYIN_CATEGORY_CATALOG_RETRY_MS = 1000;

function categoryText(value) {
  return String(value || "").trim();
}

function categoryValue(node) {
  if (!node || typeof node !== "object") return "";
  return categoryText(
    node.value || node.id || node.cate_id || node.category_id || node.categoryId ||
    node.cateId || node.categoryCode || node.code
  );
}

function categoryLabel(node) {
  if (!node || typeof node !== "object") return "";
  return categoryText(
    node.label || node.name || node.cate_name || node.category_name || node.categoryName ||
    node.cateName || node.title
  );
}

function categoryChildren(node) {
  if (!node || typeof node !== "object") return [];
  return [
    node.children,
    node.child_list,
    node.children_list,
    node.sub_categories,
    node.sub_category_list,
    node.category_children,
    node.category_list,
  ]
    .find((value) => Array.isArray(value)) || [];
}

// 精选联盟只提供完整目录。此处从同源接口读取后立即归一化为节点，绝不把
// 原始响应、Cookie 或页面文本传给终端和服务端。
function normalizeBuyinCategoryNodes(value, { parentId = null, level = 1, output = [], seen = new Set() } = {}) {
  if (!Array.isArray(value)) return output;
  for (const candidate of value) {
    // 深层递归到达上限后会返回到父级循环；必须在追加前再次检查，
    // 否则每层父级都会多写一个节点，导致服务端拒绝超过统一安全上限的目录快照。
    if (output.length >= CATEGORY_CATALOG_MAX_NODES) return output;
    const id = categoryValue(candidate);
    const name = categoryLabel(candidate);
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    output.push({ id, parentId, name, level });
    normalizeBuyinCategoryNodes(categoryChildren(candidate), {
      parentId: id,
      level: level + 1,
      output,
      seen,
    });
  }
  return output;
}

function buyinCategoryTreeScore(nodes) {
  const normalized = normalizeBuyinCategoryNodes(nodes);
  if (!normalized.length) return 0;
  // 接口响应同时包含排序、筛选等数组。完整目录节点多且存在父子关系，
  // 不能继续沿用“找到第一个像类目的数组就返回”的脆弱判断。
  const branchCount = normalized.filter((node) => node.parentId).length;
  return normalized.length + branchCount * 100;
}

function findBuyinCategoryRoot(value, depth = 0, candidates = []) {
  if (depth > 8 || !value) return candidates;
  if (Array.isArray(value)) {
    if (value.some((item) => categoryValue(item) && categoryLabel(item))) {
      candidates.push(value);
    }
    for (const item of value) findBuyinCategoryRoot(item, depth + 1, candidates);
    return candidates;
  }
  if (typeof value !== "object") return candidates;
  for (const child of Object.values(value)) findBuyinCategoryRoot(child, depth + 1, candidates);
  return candidates;
}

function bestBuyinCategoryRoot(value) {
  return findBuyinCategoryRoot(value)
    .map((nodes) => ({ nodes, score: buyinCategoryTreeScore(nodes) }))
    .sort((left, right) => right.score - left.score)[0]?.nodes || [];
}

function delayCategoryCatalogRetry() {
  return new Promise((resolve) => setTimeout(resolve, BUYIN_CATEGORY_CATALOG_RETRY_MS));
}

async function collectBuyinCategoryCatalog() {
  if (!isBuyinPage() || isBuyinLoginPage()) throw new Error("精选联盟未处于已登录页面");
  let lastError = null;
  for (let attempt = 1; attempt <= BUYIN_CATEGORY_CATALOG_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch("/square_pc_api/square/filter?type=1&req_scene=1", {
        credentials: "include",
        headers: { accept: "application/json" },
      });
      if (!response.ok) throw new Error(`精选联盟类目目录请求失败 (${response.status})`);
      const root = bestBuyinCategoryRoot(await response.json());
      const nodes = normalizeBuyinCategoryNodes(root);
      if (!nodes.length) throw new Error("精选联盟未返回可识别的类目目录");
      return { source: "buyin_daren_square", nodes };
    } catch (error) {
      lastError = error;
      if (attempt < BUYIN_CATEGORY_CATALOG_ATTEMPTS) await delayCategoryCatalogRetry();
    }
  }
  throw lastError || new Error("精选联盟类目目录读取失败");
}

// 电商罗盘只负责当前店铺的范围。Aurora 级联控件在收起时会移除菜单项，
// 因此必须从展开后的、已选中的 menuitemcheckbox 读取平台节点 ID。
// 这里只输出最后一级叶子，不上传 DOM 或账户信息。
function compassCategoryLeafId() {
  const selectedPathKeys = [...document.querySelectorAll("li[role='menuitemcheckbox'][aria-checked='true'][data-path-key]")]
    .map((node) => categoryText(node.getAttribute("data-path-key")))
    .filter((value) => value.includes(CATEGORY_PATH_SEPARATOR));
  const pathKey = selectedPathKeys.sort((left, right) => right.length - left.length)[0] || "";
  return pathKey.split(CATEGORY_PATH_SEPARATOR).map(categoryText).filter(Boolean).at(-1) || "";
}

function readCompassCategoryCapability() {
  if (!isCompassCompetitorRankPage() || isCompassLoginPage()) throw new Error("电商罗盘未处于已登录达人榜单页");
  const leafId = compassCategoryLeafId();
  if (!leafId) throw new Error("电商罗盘未读取到店铺类目范围");
  return {
    source: "compass_rank_talent",
    state: "category_confirmed",
    supportedLeafIds: [leafId],
    checkedAt: new Date().toISOString(),
  };
}

async function openCompassCategoryMenuIfNeeded() {
  const input = document.querySelector("#_manual__category[role='combobox']");
  if (!input) throw new Error("电商罗盘类目控件尚未加载");
  if (input.getAttribute("aria-expanded") === "true") return false;

  const trigger = input.closest(".aurora-cascader") || input.parentElement;
  trigger?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  trigger?.click();
  await new Promise((resolve) => setTimeout(resolve, 120));
  return true;
}

function closeCompassCategoryMenu() {
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
}

async function collectCompassCategoryCapability() {
  let lastError = null;
  // 罗盘是 SPA；tabs.onUpdated 的 complete 早于级联类目控件的挂载。
  // 等待实际 DOM，而不是仅凭页面地址就把这次确认标记为失败。
  for (let attempt = 1; attempt <= COMPASS_CATEGORY_CAPABILITY_ATTEMPTS; attempt += 1) {
    let openedByCollector = false;
    try {
      if (!compassCategoryLeafId()) openedByCollector = await openCompassCategoryMenuIfNeeded();
      return readCompassCategoryCapability();
    } catch (error) {
      lastError = error;
      if (attempt < COMPASS_CATEGORY_CAPABILITY_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, COMPASS_CATEGORY_CAPABILITY_RETRY_MS));
      }
    } finally {
      if (openedByCollector) closeCompassCategoryMenu();
    }
  }
  throw lastError || new Error("电商罗盘未读取到店铺类目范围");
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
  return /login|passport/i.test(location.href) || document.title.includes("登录");
}

function isBuyinWorkbenchMismatch() {
  // 这是“当前账号/工作台类型不匹配”，不是已登录会话失效。
  const bodyText = document.body?.innerText || "";
  return bodyText.includes("该链接不属于作者工作台") && bodyText.includes("确认重新登录");
}

function isBuyinAccessDenied() {
  const bodyText = document.body?.innerText || "";
  return (
    bodyText.includes("您已被关闭推广") ||
    bodyText.includes("暂未入驻达人广场") ||
    bodyText.includes("无法使用平台功能")
  );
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

function buyinSearchCandidateText(element) {
  const wrapper = element.closest?.(
    ".auxo-input-affix-wrapper, .auxo-select, .auxo-form-item, .auxo-space, td, div"
  );
  return normalizeInlineText(
    [
      element.placeholder,
      element.getAttribute("aria-label"),
      element.getAttribute("title"),
      element.getAttribute("data-placeholder"),
      wrapper?.textContent,
    ].join(" ")
  );
}

function findBuyinSearchInput() {
  const selectors = [
    'input[placeholder*="搜索"]',
    'input[placeholder*="达人"]',
    'input[placeholder*="昵称"]',
    'input[placeholder*="关键词"]',
    'input[aria-label*="搜索"]',
    'input[role="combobox"]',
    "textarea",
    '[contenteditable="true"]',
    ".auxo-select-selection-search-input",
    ".auxo-input",
    "input",
  ];
  const elements = selectors.flatMap((selector) =>
    Array.from(document.querySelectorAll(selector))
  );
  const visibleCandidates = Array.from(new Set(elements)).filter((element) => {
    const tagName = element.tagName?.toLowerCase();
    if (tagName === "input" && element.type === "hidden") return false;
    return isVisible(element) || element.id === "rc_select_0";
  });
  const idInput = document.querySelector("#rc_select_0, [id^='rc_select_']");
  const candidates =
    idInput && !visibleCandidates.includes(idInput)
      ? [idInput, ...visibleCandidates.filter((input) => input !== idInput)]
      : visibleCandidates;
  return (
    candidates.find((element) =>
      /搜索|达人|请输入|昵称|关键词|厂商/.test(
        buyinSearchCandidateText(element)
      )
    ) ||
    candidates[0] ||
    null
  );
}

async function waitForBuyinSearchInput(timeoutMs = 20000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const input = findBuyinSearchInput();
    if (input) return input;
    await wait(500);
  }
  return null;
}

function buyinSearchDebugText() {
  return normalizeInlineText(
    [
      `url=${location.href}`,
      `title=${document.title}`,
      `ready=${document.readyState}`,
      `inputs=${document.querySelectorAll("input").length}`,
      `rows=${document.querySelectorAll("tr[data-row-key]").length}`,
      normalizeInlineText(document.body?.innerText || "").slice(0, 160),
    ].join(" | ")
  );
}

function findBuyinSearchButton() {
  return ["搜索", "查询"].map(findTextAction).find(Boolean) || null;
}

// 页面 `complete` 不代表 Buyin 的 React 搜索区已经可用。先等输入框和按钮
// 同时稳定，避免把关键词写进旧页面实例后立刻触发上一轮搜索。
async function waitForBuyinSearchPageReady(timeoutMs = 20000) {
  const startedAt = Date.now();
  let stableSince = 0;
  while (Date.now() - startedAt < timeoutMs) {
    const input = findBuyinSearchInput();
    const button = findBuyinSearchButton();
    const ready =
      document.readyState !== "loading" &&
      Boolean(input?.isConnected) &&
      Boolean(button?.isConnected) &&
      !button.disabled &&
      button.getAttribute("aria-disabled") !== "true";
    if (ready) {
      if (!stableSince) stableSince = Date.now();
      if (Date.now() - stableSince >= 800) return input;
    } else {
      stableSince = 0;
    }
    await wait(120);
  }
  return null;
}

async function waitForBuyinSearchButton(timeoutMs = 8000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const button = findBuyinSearchButton();
    if (button && !button.disabled && button.getAttribute("aria-disabled") !== "true") return button;
    await wait(120);
  }
  return null;
}

function findBuyinSearchDropdownItem(keyword) {
  const keywordLower = normalizeInlineText(keyword).toLowerCase();
  const selectors = [
    ".auxo-select-item",
    ".ant-select-item",
    ".auxo-select-dropdown-menu-item",
    ".ant-select-dropdown-menu-item",
    "[class*='select-item-option']",
  ];
  const items = selectors.flatMap((selector) =>
    Array.from(document.querySelectorAll(selector))
  );
  return (
    Array.from(new Set(items)).find((item) => {
      if (!isVisible(item)) return false;
      const text = normalizeInlineText(item.textContent).toLowerCase();
      return text && text.includes(keywordLower);
    }) || null
  );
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

function buyinListSignature() {
  return collectBuyinDarenList(20)
    .map((item) => `${item.uid}:${item.name}`)
    .join("|");
}

function buyinSearchIsEmpty() {
  const candidates = Array.from(
    document.querySelectorAll(
      ".auxo-empty, .ant-empty, [class*='empty'], [class*='Empty']"
    )
  );
  return candidates.some((element) => {
    if (!isVisible(element)) return false;
    return /暂无数据|未找到.*达人|没有相关达人/.test(
      normalizeInlineText(element.textContent)
    );
  });
}

async function waitForBuyinSearchResult(previousSignature, timeoutMs = 12000) {
  const startedAt = Date.now();
  let currentSignature = previousSignature;
  let changedAt = 0;
  let emptySince = 0;
  while (Date.now() - startedAt < timeoutMs) {
    await wait(250);
    if (buyinSearchIsEmpty()) {
      if (!emptySince) emptySince = Date.now();
      if (Date.now() - emptySince >= 900) {
        return { changed: true, empty: true, settled: true };
      }
      continue;
    }
    emptySince = 0;
    const nextSignature = buyinListSignature();
    if (nextSignature && nextSignature !== previousSignature) {
      if (nextSignature !== currentSignature) {
        currentSignature = nextSignature;
        changedAt = Date.now();
      }
      // 列表会经历清空、骨架、首行和完整行的多次渲染；最后一次变化后
      // 再静默 1 秒，才允许读取候选与点击详情。
      if (changedAt && Date.now() - changedAt >= 1000) {
        return { changed: true, empty: false, settled: true };
      }
    }
  }
  return { changed: false, empty: false, settled: false };
}

async function runBuyinSearch(keyword) {
  const safeKeyword = normalizeInlineText(keyword);
  if (!safeKeyword) return { searched: false, keyword: "" };
  const input = await waitForBuyinSearchPageReady();
  if (!input) {
    throw new Error(`达人广场搜索区尚未准备完成：${buyinSearchDebugText()}`);
  }

  async function attemptSearch() {
    const previousSignature = buyinListSignature();
    input.scrollIntoView({ block: "center", inline: "center" });
    input.focus();
    setNativeInputValue(input, "");
    if (!await waitForInputValueSettled(input, "")) {
      return { searched: true, keyword: safeKeyword, clicked: false, changed: false, settled: false, empty: false, inputReady: false, itemCount: 0 };
    }
    setNativeInputValue(input, safeKeyword);
    const inputReady = await waitForInputValueSettled(input, safeKeyword);
    if (!inputReady) {
      return {
        searched: true,
        keyword: safeKeyword,
        clicked: false,
        changed: false,
        settled: false,
        empty: false,
        matched: false,
        inputReady: false,
        firstItemName: "",
        firstItemUid: "",
        firstItemAwemeId: "",
        firstItemDouyinAccountId: "",
        itemCount: 0,
      };
    }

    // Buyin 会对输入做异步防抖；输入稳定后再留出一小段时间，让查询状态进入页面模型。
    await wait(650);
    dispatchKeyboardEnter(input);
    await wait(450);
    const dropdownItem = findBuyinSearchDropdownItem(safeKeyword);
    const dropdownClicked = dropdownItem ? clickElement(dropdownItem) : false;
    const searchButton = await waitForBuyinSearchButton();
    const clicked = dropdownClicked || clickElement(searchButton);
    const result = await waitForBuyinSearchResult(previousSignature);
    const items = collectBuyinDarenList(5, safeKeyword);
    const matched = items.some((item) => item.matched);
    return {
      searched: true,
      keyword: safeKeyword,
      clicked,
      changed: result.changed,
      settled: result.settled,
      empty: result.empty,
      matched,
      firstItemName: items[0]?.name || "",
      firstItemUid: items[0]?.uid || "",
      firstItemAwemeId: items[0]?.awemeId || "",
      firstItemDouyinAccountId: items[0]?.douyinAccountId || "",
      itemCount: items.length,
    };
  }

  const firstAttempt = await attemptSearch();
  // 搜索触发后，以结果列表（或空态）稳定为准；抖音号字段名不固定，matched 只作提示。
  if (firstAttempt.changed && firstAttempt.settled) return firstAttempt;

  // 首次列表未更新时重试一次，常用于 Ant Design Select 搜索未真正触发的情况
  await wait(800);
  return attemptSearch();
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

function isBuyinAuthorRecord(value, rowUid = "") {
  const base = value?.author_base;
  if (!base || typeof base !== "object") return false;
  return !rowUid || base.uid === rowUid || Boolean(base.nickname || base.avatar);
}

function findBuyinAuthorRecord(value, rowUid = "") {
  const queue = [value];
  const seen = new WeakSet();
  let inspected = 0;
  while (queue.length && inspected < 160) {
    const current = queue.shift();
    if (!current || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    inspected += 1;
    if (isBuyinAuthorRecord(current, rowUid)) return current;
    [
      current.props?.record,
      current.record,
      current.memoizedProps,
      current.pendingProps,
      current.props,
      current.ref?.current,
      current.children,
    ].forEach((item) => {
      if (!item) return;
      if (Array.isArray(item)) {
        item.forEach((child) => queue.push(child));
        return;
      }
      queue.push(item);
    });
  }
  return null;
}

function buyinAuthorRecordFromRow(row, uid = "") {
  if (!row) return null;
  for (const key of Object.keys(row)) {
    if (!key.startsWith("__react")) continue;
    const record = findBuyinAuthorRecord(row[key], uid);
    if (record) return record;
  }
  return null;
}

function buyinAuthorRecordFromPage(uid = "") {
  const candidates = Array.from(
    document.querySelectorAll(
      [
        '[class*="info-card"]',
        '[class*="info-wrapper"]',
        '[class*="profile"]',
        '[class*="avatar"]',
        ".auxo-dorami-info-card",
        "img",
      ].join(",")
    )
  ).slice(0, 160);

  for (const element of candidates) {
    for (const key of Object.keys(element)) {
      if (!key.startsWith("__react")) continue;
      const record = findBuyinAuthorRecord(element[key], uid);
      if (record) return record;
    }
  }
  return null;
}

function buyinAuthorAvatarFromRecord(record = {}) {
  const base = record?.author_base || {};
  return normalizeImageUrl(base.avatar) || normalizeImageUrl(base.avatar_big) || "";
}

function buyinProfileAvatarFromMeta() {
  const selectors = [
    'meta[property="og:image"]',
    'meta[property="og:image:secure_url"]',
    'meta[name="twitter:image"]',
    'link[rel~="image_src"]',
  ];
  return (
    selectors
      .map((selector) => document.querySelector(selector))
      .map((element) => element?.content || element?.href || "")
      .map(normalizeImageUrl)
      .find(isUsableImageUrl) || ""
  );
}

function buyinProfileAvatarFromImage() {
  const selectors = [
    'img[alt*="达人头像"]',
    'img[alt*="头像"]',
    '[class*="avatar"] img',
    '[class*="Avatar"] img',
    '[class*="info-card"] img',
    '[class*="info-wrapper"] img',
    ".auxo-dorami-info-card img",
    'img[src*="avatar"]',
    'img[src*="aweme"]',
    'img[src*="douyinpic"]',
  ];
  return (
    selectors
      .flatMap((selector) => Array.from(document.querySelectorAll(selector)))
      .map(imageUrlFromElement)
      .find(isUsableImageUrl) || ""
  );
}

function collectBuyinProfileAvatar(sourceProfile = {}, uid = "") {
  const pageRecord = buyinAuthorRecordFromPage(uid);
  return (
    [
      sourceProfile.avatar,
      buyinAuthorAvatarFromRecord(pageRecord),
      buyinProfileAvatarFromImage(),
      buyinProfileAvatarFromMeta(),
    ]
      .map(normalizeImageUrl)
      .find(isUsableImageUrl) || ""
  );
}

function buyinDouyinAccountIdFromCells(cells, authorBaseId = "") {
  const normalizedCells = cells.map(normalizeInlineText).filter(Boolean);
  // 达人广场列表中，抖音号常以 @xxx 形式出现在单元格文本里
  const atMatch = normalizedCells.find((text) => /^@[A-Za-z0-9_.-]{2,30}$/.test(text));
  if (atMatch) return atMatch.replace(/^@/, "");
  if (authorBaseId) return authorBaseId;
  // 兜底：找一个看起来像短 ID 的单元格文本，但避免纯数字（那是 uid）
  const shortId = normalizedCells.find(
    (text) => /^[A-Za-z][A-Za-z0-9_.-]{1,29}$/.test(text) && !/^\d+$/.test(text)
  );
  return shortId || "";
}

function collectBuyinDarenList(limit = 20, keyword = "") {
  const rows = Array.from(document.querySelectorAll("tr.auxo-table-row, tr")).filter(
    (row) => row.getAttribute("data-row-key")
  );
  const normalizedKeyword = normalizeInlineText(keyword);
  const keywordLower = normalizedKeyword.toLowerCase();
  return rows.slice(0, Math.max(1, Number(limit) || 20)).map((row, index) => {
    const rowUid = row.getAttribute("data-row-key") || "";
    const record = buyinAuthorRecordFromRow(row, rowUid);
    const authorBase = record?.author_base || {};
    const nameElement =
      row.querySelector(".index-module__title___MZNea") ||
      row.querySelector(".auxo-dorami-info-card-title-content span");
    const avatarElement = row.querySelector('img[alt="达人头像"], img');
    const cells = Array.from(row.querySelectorAll("td"))
      .map((cell) => normalizeInlineText(cell.textContent))
      .filter(Boolean);
    // DOM 优先：Ant Design 列表的 data-row-key 就是 uid；React props 里的 author_base 字段名不稳定，只做 fallback。
    const uid = rowUid || authorBase.uid || "";
    const awemeId = normalizeInlineText(authorBase.aweme_id);
    const authorBaseDouyinAccountId = normalizeInlineText(
      authorBase.aweme_id ||
        authorBase.awemeId ||
        authorBase.unique_id ||
        authorBase.short_id ||
        authorBase.douyin_id ||
        authorBase.account_id ||
        record?.aweme_id ||
        record?.awemeId ||
        record?.unique_id ||
        record?.short_id ||
        record?.account_id ||
        ""
    );
    const douyinAccountId = buyinDouyinAccountIdFromCells(cells, authorBaseDouyinAccountId);
    // 昵称优先读可见 DOM，而不是 author_base.nickname；避免 React 属性为空时 name 丢失。
    const name = normalizeInlineText(nameElement?.textContent || authorBase.nickname || "");
    const matched = Boolean(
      normalizedKeyword &&
        (name.toLowerCase().includes(keywordLower) ||
          uid === normalizedKeyword ||
          awemeId === normalizedKeyword ||
          douyinAccountId === normalizedKeyword ||
          cells.some((cell) => cell.toLowerCase().includes(keywordLower)))
    );
    return {
      index,
      uid,
      awemeId,
      douyinAccountId,
      name,
      summary: buyinFollowerCountText(authorBase, cells),
      followerCount: buyinFollowerCountText(authorBase, cells),
      avatar:
        [buyinAuthorAvatarFromRecord(record), imageUrlFromElement(avatarElement)]
          .map(normalizeImageUrl)
          .find(isUsableImageUrl) || "",
      profileUrl: uid ? buyinProfileUrl(uid) : "",
      matched,
    };
  });
}

function formatBuyinFollowerNumber(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return "";
  if (number >= 100000000) {
    return `${Number((number / 100000000).toFixed(2))}亿`;
  }
  if (number >= 10000) {
    return `${Number((number / 10000).toFixed(2))}万`;
  }
  return new Intl.NumberFormat("zh-CN").format(Math.round(number));
}

function buyinFollowerCountText(authorBase = {}, cells = []) {
  const numeric = [
    authorBase.follower_count,
    authorBase.fans_count,
    authorBase.fans_num,
    authorBase.followers,
    authorBase.followerNum,
    authorBase.fansNum,
  ]
    .map(formatBuyinFollowerNumber)
    .find(Boolean);
  if (numeric) return numeric;
  return (
    cells.find((cell) => /粉丝/.test(cell))?.replace(/粉丝/g, "").trim() ||
    cells.find((cell) => /^\d+(?:\.\d+)?[万亿]?$/.test(cell)) ||
    cells[1] ||
    ""
  );
}

function buyinUidFromLocation() {
  try {
    return new URL(location.href).searchParams.get("uid") || "";
  } catch {
    return "";
  }
}

function isInvalidBuyinProfileName(value) {
  const text = normalizeInlineText(value);
  return (
    !text ||
    text === "达人主页" ||
    text === "达人昵称" ||
    text === "达人名称" ||
    text === "达人名" ||
    text === "详情" ||
    text === "添加达人库" ||
    text === "在线沟通" ||
    /^(首页|推商品|找达人|管合作|看数据)$/.test(text) ||
    /粉丝|履约分|带货评价|关联企业|签约机构|达人简介/.test(text)
  );
}

function inferBuyinProfileName() {
  const selectors = [
    '[class*="info-card"] [class*="title"]',
    '[class*="info-wrapper"] [class*="title"]',
    ".auxo-dorami-info-card-title-content span",
    ".index-module__title___MZNea",
    "h1",
    "h2",
  ];
  const candidates = selectors
    .flatMap((selector) => Array.from(document.querySelectorAll(selector)))
    .map((element) => normalizeInlineText(element.textContent))
    .filter((text) => !isInvalidBuyinProfileName(text));
  if (candidates[0]) return candidates[0];

  const infoText =
    document.querySelector('[class*="info-card"]')?.innerText ||
    document.querySelector('[class*="info-wrapper"]')?.innerText ||
    "";
  const line = String(infoText)
    .split(/\n+/)
    .map(normalizeInlineText)
    .find((text) => !isInvalidBuyinProfileName(text) && text.length <= 40);
  if (line) return line;

  const title = normalizeInlineText(document.title).replace(/[-_].*$/, "");
  return isInvalidBuyinProfileName(title) ? "" : title;
}

function collectBuyinOverview() {
  const overview = {};
  const matchItems = Array.from(
    document.querySelectorAll(
      '[class*="index-module__match-data-item"], [class*="index-module__match-data-highlight"]'
    )
  );
  overview.match = matchItems.map((element) => normalizeInlineText(element.textContent)).filter(Boolean);
  const cards = Array.from(
    document.querySelectorAll('[class*="index-module__detail-data-container"]')
  );
  overview.cards = cards.map((card) => {
    const title = card.querySelector(".card-title");
    const num = card.querySelector('[class*="index-module__detail-data-num"]');
    const desc = card.querySelector('[class*="index-module__detail-data-desc"]');
    return {
      title: normalizeInlineText(title?.textContent),
      num: normalizeInlineText(num?.textContent),
      desc: normalizeInlineText(desc?.textContent),
    };
  });
  overview.baseInfo = Array.from(
    document.querySelectorAll('[class*="auxo-dorami-info-card"]')
  )
    .map((element) => normalizeInlineText(element.textContent))
    .filter((text) => text.length > 0 && text.length < 300);
  return overview;
}

function findBuyinSceneAnalysisTab() {
  const selectors = ['[role="tab"]', "a", "button"];
  const candidates = selectors.flatMap((selector) =>
    Array.from(document.querySelectorAll(selector))
  );
  const visibleCandidates = Array.from(new Set(candidates)).filter(isVisible);
  return (
    visibleCandidates.find(
      (element) => normalizeInlineText(element.textContent) === "场景分析"
    ) ||
    visibleCandidates.find((element) =>
      normalizeInlineText(element.textContent).includes("场景分析")
    ) ||
    null
  );
}

async function waitForBuyinSceneAnalysisTab(timeoutMs = 15000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const tab = findBuyinSceneAnalysisTab();
    if (tab) return tab;
    await wait(500);
  }
  return null;
}

function buyinProfileDebugText() {
  const visibleTabs = Array.from(document.querySelectorAll('[role="tab"], button'))
    .map((element) => normalizeInlineText(element.textContent))
    .filter(Boolean)
    .slice(0, 12)
    .join(" / ");
  return normalizeInlineText(
    [
      `url=${location.href}`,
      `title=${document.title}`,
      `ready=${document.readyState}`,
      `tabs=${visibleTabs || "-"}`,
      normalizeInlineText(document.body?.innerText || "").slice(0, 160),
    ].join(" | ")
  );
}

async function waitForBuyinSceneAnalysisReady(timeoutMs = 15000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const pageText = normalizeInlineText(document.body?.innerText || "");
    const hasLiveSelector = Boolean(
      document.querySelector('input[type="radio"][value="2"]')
    );
    if (hasLiveSelector && pageText.includes("数据详情")) return true;
    await wait(500);
  }
  return false;
}

async function clickBuyinSceneAnalysis() {
  const tab = await waitForBuyinSceneAnalysisTab();
  if (!tab) {
    throw new Error(`未找到场景分析 tab：${buyinProfileDebugText()}`);
  }
  clickElement(tab);
  const ready = await waitForBuyinSceneAnalysisReady();
  if (!ready) {
    throw new Error(`场景分析区域未加载完成：${buyinProfileDebugText()}`);
  }
}

function findBuyinLiveSceneRadio() {
  return Array.from(document.querySelectorAll('input[type="radio"]')).find(
    (radio) =>
      radio.value === "2" &&
      normalizeInlineText(radio.closest("label")?.textContent) === "直播"
  );
}

async function selectBuyinLiveSceneType() {
  const startedAt = Date.now();
  while (Date.now() - startedAt < 12000) {
    const radio = findBuyinLiveSceneRadio();
    if (radio?.checked) {
      await wait(1000);
      return true;
    }
    if (radio) {
      clickElement(radio.closest("label") || radio);
      await wait(2000);
      const refreshed = findBuyinLiveSceneRadio();
      if (refreshed?.checked) return true;
    }
    await wait(500);
  }
  throw new Error(`未能切换到直播场景分析：${buyinProfileDebugText()}`);
}

function buyinMetricCheckbox(value) {
  return Array.from(document.querySelectorAll('input[type="checkbox"]')).find(
    (checkbox) => checkbox.value === value
  );
}

function buyinCheckedMetricValues() {
  return BUYIN_METRIC_VALUES.filter((value) => buyinMetricCheckbox(value)?.checked);
}

async function selectBuyinTargetMetrics() {
  const clickBox = (checkbox) => {
    const label = checkbox.closest("label");
    const inner =
      checkbox.parentElement &&
      checkbox.parentElement.querySelector(".auxo-checkbox-inner");
    clickElement(label || inner || checkbox);
  };
  for (let round = 0; round < 6; round += 1) {
    let changed = 0;
    for (const value of BUYIN_METRIC_VALUES) {
      if (BUYIN_TARGET_METRICS.includes(value)) continue;
      const checkbox = buyinMetricCheckbox(value);
      if (checkbox?.checked) {
        clickBox(checkbox);
        changed += 1;
        await wait(500);
      }
    }
    for (const value of BUYIN_TARGET_METRICS) {
      const checkbox = buyinMetricCheckbox(value);
      if (checkbox && !checkbox.checked) {
        clickBox(checkbox);
        changed += 1;
        await wait(700);
      }
    }
    const checked = buyinCheckedMetricValues();
    const targetReady = BUYIN_TARGET_METRICS.every((value) => checked.includes(value));
    const extraChecked = checked.some((value) => !BUYIN_TARGET_METRICS.includes(value));
    if (targetReady && !extraChecked) break;
    if (changed === 0) break;
    await wait(500);
  }
  await wait(1500);
}

function collectBuyinSceneTable() {
  const tables = Array.from(document.querySelectorAll("table"));
  const dataTable = tables.reduce((best, table) => {
    const rows = table.querySelectorAll("tbody tr").length;
    return rows > (best ? best.rows : 0) ? { element: table, rows } : best;
  }, null);
  if (!dataTable) return { headers: [], rowCount: 0, rows: [], element: null };
  const table = dataTable.element;
  const headers = Array.from(table.querySelectorAll("thead th, th")).map((header) =>
    normalizeInlineText(header.textContent)
  );
  const rows = Array.from(table.querySelectorAll("tbody tr"))
    .map((row) =>
      Array.from(row.querySelectorAll("td")).map((cell) =>
        normalizeInlineText(cell.textContent)
      )
    )
    .filter((row) => row.length > 1 && !row.join("").includes("暂无数据"));
  return { headers, rowCount: rows.length, rows, element: table };
}

function buyinSceneTableSignature(tableData = collectBuyinSceneTable()) {
  return tableData.rows
    .map((row) => row.join("\u0001"))
    .join("\u0002");
}

function isDisabledBuyinPaginationElement(element) {
  if (!element) return true;
  const disabledScope = element.closest?.(
    '[aria-disabled="true"], .auxo-pagination-disabled, .ant-pagination-disabled, [class*="disabled"]'
  );
  return (
    element.disabled ||
    element.getAttribute("aria-disabled") === "true" ||
    element.classList.contains("auxo-pagination-disabled") ||
    /disabled/i.test(element.className || "") ||
    Boolean(disabledScope)
  );
}

function paginationScoreFromTable(pagination, tableElement) {
  if (!tableElement) return 0;
  const tableRect = tableElement.getBoundingClientRect();
  const rect = pagination.getBoundingClientRect();
  const tableCenter = (tableRect.left + tableRect.right) / 2;
  const paginationCenter = (rect.left + rect.right) / 2;
  const beforePenalty = rect.bottom < tableRect.top ? 100000 : 0;
  return (
    beforePenalty +
    Math.abs(rect.top - tableRect.bottom) +
    Math.abs(paginationCenter - tableCenter) / 10
  );
}

function buyinSceneTablePaginationScopes(tableElement = null) {
  const paginations = Array.from(
    document.querySelectorAll(
      ".auxo-pagination, .ant-pagination, [class*='pagination']"
    )
  )
    .filter(isVisible)
    .sort(
      (a, b) =>
        paginationScoreFromTable(a, tableElement) -
        paginationScoreFromTable(b, tableElement)
    );
  return paginations.length ? paginations : [document];
}

function findBuyinSceneTableNextButton(tableElement = null) {
  const scopes = buyinSceneTablePaginationScopes(tableElement);
  const selectors = [
    ".auxo-pagination-next",
    ".ant-pagination-next",
    '[title="下一页"]',
    '[aria-label="Next Page"]',
    '[aria-label*="下一页"]',
    "button",
    "li",
  ];

  for (const scope of scopes) {
    const candidates = selectors.flatMap((selector) =>
      Array.from(scope.querySelectorAll(selector))
    );
    const next = Array.from(new Set(candidates)).find((element) => {
      if (!isVisible(element)) return false;
      const text = normalizeInlineText(element.textContent);
      const label = normalizeInlineText(
        [
          element.getAttribute("aria-label"),
          element.getAttribute("title"),
          element.getAttribute("class"),
        ].join(" ")
      );
      return (
        (text === "下一页" ||
          text === ">" ||
          text === "›" ||
          /下一页|Next|pagination-next/.test(label)) &&
        !isDisabledBuyinPaginationElement(element) &&
        !isDisabledBuyinPaginationElement(closestClickable(element))
      );
    });
    if (next) return closestClickable(next);
  }
  return null;
}

function findBuyinSceneTablePageButton(tableElement = null, pageNumber = 1) {
  const scopes = buyinSceneTablePaginationScopes(tableElement);
  const itemSelectors = [
    `.auxo-pagination-item-${pageNumber}`,
    `.ant-pagination-item-${pageNumber}`,
    `[title="${pageNumber}"]`,
  ];

  for (const scope of scopes) {
    const candidates = itemSelectors.flatMap((selector) =>
      Array.from(scope.querySelectorAll(selector))
    );
    const item = Array.from(new Set(candidates)).find((element) => {
      if (!isVisible(element)) return false;
      if (/active/i.test(element.className || "")) return false;
      return normalizeInlineText(element.textContent) === String(pageNumber);
    });
    if (!item || isDisabledBuyinPaginationElement(item)) continue;
    return closestClickable(item.querySelector("a,button") || item);
  }
  return null;
}

async function waitForBuyinSceneTableChange(previousSignature, timeoutMs = 10000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    await wait(500);
    const current = buyinSceneTableSignature();
    if (current && current !== previousSignature) return true;
  }
  return false;
}

async function resetBuyinSceneTableToFirstPage() {
  const current = collectBuyinSceneTable();
  const firstButton = findBuyinSceneTablePageButton(current.element, 1);
  if (!firstButton) return false;
  const previousSignature = buyinSceneTableSignature(current);
  clickElement(firstButton);
  return waitForBuyinSceneTableChange(previousSignature, 8000);
}

async function collectBuyinSceneTablePages(maxPages = BUYIN_SCENE_TABLE_MAX_PAGES) {
  const pages = [];
  const rows = [];
  const rowKeys = new Set();
  let headers = [];

  await resetBuyinSceneTableToFirstPage();

  for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
    const current = collectBuyinSceneTable();
    if (current.headers.length) headers = current.headers;
    const newRows = current.rows.filter((row) => {
      const key = row.join("\u0001");
      if (!key || rowKeys.has(key)) return false;
      rowKeys.add(key);
      return true;
    });
    rows.push(...newRows);
    pages.push({
      pageIndex: pageIndex + 1,
      rowCount: current.rows.length,
      newRowCount: newRows.length,
    });

    const nextButton = findBuyinSceneTableNextButton(current.element);
    if (!nextButton || isDisabledBuyinPaginationElement(nextButton)) break;
    const previousSignature = buyinSceneTableSignature(current);
    clickElement(nextButton);
    const changed = await waitForBuyinSceneTableChange(previousSignature);
    if (!changed) break;
  }

  return {
    headers,
    rowCount: rows.length,
    rows,
    pageCount: pages.length,
    pages,
  };
}

async function collectBuyinProfileDetail(keyword = "", sourceProfile = {}) {
  const uid = buyinUidFromLocation();
  if (!uid) throw new Error("当前达人详情页缺少 uid");
  const sourceProfileUrl = sourceProfile.profileUrl || sourceProfile.profile_url || "";
  const expectedUid = String(sourceProfile.uid || "").trim() ||
    (sourceProfileUrl.match(/[?&]uid=([^&]+)/)?.[1] || "");
  if (expectedUid && expectedUid !== uid) {
    throw new Error(
      `达人详情页 uid 不匹配：搜索结果是 ${expectedUid}，当前页面是 ${uid}，可能打开了错误的达人页，请重试。`
    );
  }
  const sourceName = normalizeInlineText(sourceProfile.name);
  const inferredName = inferBuyinProfileName();
  const opened = {
    uid,
    profileUrl: sourceProfile.profileUrl || sourceProfile.profile_url || location.href,
    name: isInvalidBuyinProfileName(sourceName) ? inferredName : sourceName,
    summary: normalizeInlineText(sourceProfile.summary),
    followerCount: normalizeInlineText(sourceProfile.followerCount || sourceProfile.summary),
    avatar: collectBuyinProfileAvatar(sourceProfile, uid),
    // 抖音号是跨采集稳定的达人身份；buyin uid 每次会话轮换，不能作为档案归属键。
    douyinAccountId: normalizeInlineText(sourceProfile.douyinAccountId),
  };
  const overview = collectBuyinOverview();
  await clickBuyinSceneAnalysis();
  await selectBuyinLiveSceneType();
  await selectBuyinTargetMetrics();
  const sceneTable = await collectBuyinSceneTablePages();
  return {
    kind: "profile_detail",
    extensionVersion: BROWSER_EXTENSION_VERSION,
    payload: {
      keyword: normalizeInlineText(keyword),
      opened,
      overview,
      sceneTable,
    },
  };
}

async function runBuyinSearchAndEvaluate(keyword) {
  const limit = 1;
  const searchResult = keyword
    ? await runBuyinSearch(keyword)
    : { searched: false, keyword: "" };
  const items = collectBuyinDarenList(limit, keyword);
  const matchedItem = items.find((item) => item.matched);
  const selectedItem = matchedItem || items[0] || null;

  // 1. 搜索触发但列表没刷新：直接失败，不进错人。
  if (keyword && searchResult.searched && (!searchResult.changed || !searchResult.settled)) {
    return {
      kind: "search_not_ready",
      extensionVersion: BROWSER_EXTENSION_VERSION,
      payload: {
        keyword,
        search: searchResult,
        count: items.length,
        items,
        message: `搜索“${keyword}”后列表未刷新（搜索按钮${searchResult.clicked ? "已点击" : "未点到"}），未能确认目标达人。当前列表第一项是“${selectedItem?.name || "未知"}”。请检查页面是否加载完成，或手动在达人广场搜索确认。`,
      },
    };
  }

  // 2. 列表刷新了，但没有任何一行匹配关键词：说明搜索没生效或关键词不对，失败。
  if (keyword && searchResult.searched && items.length && !matchedItem) {
    return {
      kind: "search_mismatch",
      extensionVersion: BROWSER_EXTENSION_VERSION,
      payload: {
        keyword,
        search: searchResult,
        count: items.length,
        items,
        message: `搜索“${keyword}”后列表已刷新，但没有找到明显匹配的达人（搜索按钮${searchResult.clicked ? "已点击" : "未点到"}）。当前列表第一项是“${selectedItem?.name || "未知"}”。请检查关键词是否正确，或换用 Buyin 详情页 URL 直接采集。`,
      },
    };
  }

  // 3. 列表刷新了且有匹配项，用匹配项；没有 keyword 时用第一项。
  if (keyword && searchResult.searched && (searchResult.empty || !items.length)) {
    return {
      kind: "search_empty",
      extensionVersion: BROWSER_EXTENSION_VERSION,
      payload: {
        keyword,
        search: searchResult,
        count: 0,
        items: [],
        message: `搜索“${keyword}”后没有返回任何达人结果，请检查抖音号/昵称是否输入正确。`,
      },
    };
  }
  return {
    kind: "search_list",
    extensionVersion: BROWSER_EXTENSION_VERSION,
    payload: {
      keyword,
      search: searchResult,
      count: items.length,
      items,
      selectedItem,
    },
  };
}

async function captureBuyinCompetitor(payload = {}) {
  if (!isBuyinPage()) throw new Error("当前页面不是 buyin 页面");
  if (isBuyinLoginPage()) {
    return {
      kind: "login_required",
      extensionVersion: BROWSER_EXTENSION_VERSION,
      loginRequired: true,
      errorCode: "SESSION_AUTH_EXPIRED",
      pageState: "actual_login",
      pageUrl: location.href,
      pageTitle: document.title,
      message: "精选联盟要求重新登录，请在绑定的独立浏览器会话中完成登录。",
    };
  }
  if (isBuyinAccessDenied()) {
    return {
      kind: "access_restricted",
      extensionVersion: BROWSER_EXTENSION_VERSION,
      loginRequired: false,
      errorCode: "ACCOUNT_PERMISSION_DENIED",
      pageState: "access_denied",
      pageUrl: location.href,
      pageTitle: document.title,
      message: "当前账号没有精选联盟/达人广场访问权限；会话登录态未被判定为失效。",
    };
  }
  if (isBuyinWorkbenchMismatch()) {
    return {
      kind: "route_unavailable",
      extensionVersion: BROWSER_EXTENSION_VERSION,
      loginRequired: false,
      errorCode: "TARGET_ROUTE_UNAVAILABLE",
      pageState: "workbench_mismatch",
      pageUrl: location.href,
      pageTitle: document.title,
      message: "当前账号工作台不支持达人广场路由；会话登录态未被判定为失效。",
    };
  }
  const keyword = normalizeInlineText(payload.keyword);
  const fallbackName = normalizeInlineText(payload.name);
  const targetKind = normalizeInlineText(payload.targetKind).toLowerCase();
  if (isBuyinDarenProfilePage()) {
    return collectBuyinProfileDetail(keyword, payload.profile || {});
  }
  if (!isBuyinDarenSquarePage()) {
    return {
      kind: "unsupported",
      extensionVersion: BROWSER_EXTENSION_VERSION,
      pageUrl: location.href,
      pageTitle: document.title,
      message: "请打开 buyin 达人广场或达人详情页后再采集。",
    };
  }

  const primaryResult = await runBuyinSearchAndEvaluate(keyword);
  if (primaryResult.kind === "search_list") return primaryResult;

  // 达人号只按抖音号确认，不能为了“搜到一些相似名字”再退回店铺名并误采。
  // Buyin 没有返回可确认的对应达人时，交由运营改建企业号目标并填写罗盘店铺名。
  if (targetKind === "creator" && ["search_mismatch", "search_empty"].includes(primaryResult.kind)) {
    const result = primaryResult.payload || {};
    return {
      kind: "creator_not_found",
      extensionVersion: BROWSER_EXTENSION_VERSION,
      payload: {
        ...result,
        message: `精选联盟按抖音号“${keyword}”未返回可确认的对应达人/店铺。该账号可能是企业号；请改为企业号并填写罗盘榜单中的店铺名。`,
      },
    };
  }

  // 旧目标缺少目标类型时才保留账号名兜底，避免升级后把达人号错误采成同名店铺。
  if (
    !targetKind &&
    fallbackName &&
    fallbackName !== keyword &&
    ["search_mismatch", "search_empty"].includes(primaryResult.kind)
  ) {
    const fallbackResult = await runBuyinSearchAndEvaluate(fallbackName);
    if (fallbackResult.kind === "search_list") {
      return {
        ...fallbackResult,
        payload: {
          ...fallbackResult.payload,
          fallbackFrom: keyword,
          fallbackBy: "name",
        },
      };
    }
  }

  return primaryResult;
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

// 真实页面采样（2026-07-23）：商家视角罗盘「市场 - 达人榜单」使用 aurora table，
// 搜索框只接受达人名称。这里以表头而不是 CSS hash 识别页面，避免把其他罗盘表格误采集。
const COMPASS_RANK_REQUIRED_HEADERS = new Set(["排名", "账号", "品牌", "机构"]);

function compassComparableText(value) {
  return normalizeInlineText(value).replace(/\s+/g, "").toLowerCase();
}

function compassRankTable() {
  for (const table of Array.from(document.querySelectorAll("table"))) {
    const headers = Array.from(table.querySelectorAll("thead th, thead [role='columnheader']"))
      .map(cellText)
      .filter(Boolean);
    if (headers.length && Array.from(COMPASS_RANK_REQUIRED_HEADERS).every((name) => headers.includes(name))) {
      return { table, headers };
    }
  }
  return null;
}

function compassRankRows(rankTable = compassRankTable()) {
  if (!rankTable?.table) return [];
  return Array.from(rankTable.table.querySelectorAll("tbody tr"))
    .filter((row) => !row.classList.contains("aurora-table-measure-row"))
    .map((row) => Array.from(row.querySelectorAll("td")).map(cellText))
    .filter((cells) => cells.length === rankTable.headers.length && cells.some(Boolean));
}

function compassRankSignature() {
  const rankTable = compassRankTable();
  if (!rankTable) return "";
  return [rankTable.headers.join("|"), ...compassRankRows(rankTable).slice(0, 3).map((row) => row.join("|"))].join("||");
}

function findCompassRankSearchInput() {
  return Array.from(document.querySelectorAll("input[type='text'], input:not([type])"))
    .find((input) => String(input.placeholder || "").includes("达人名"));
}

async function waitForCompassRankSearchInput(timeoutMs = 15000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const input = findCompassRankSearchInput();
    if (input) return input;
    await wait(300);
  }
  return null;
}

function compassRankIsEmpty() {
  const rankTable = compassRankTable();
  if (!rankTable?.table) return false;
  const scope =
    rankTable.table.closest("[class*='table'], [role='grid']") ||
    rankTable.table.parentElement;
  return Array.from(scope?.querySelectorAll("*") || []).some(
    (element) => normalizeInlineText(element.textContent) === "暂无数据"
  );
}

async function waitForCompassRankResultsSettled(previousSignature, timeoutMs = 12000) {
  const startedAt = Date.now();
  let signature = previousSignature;
  let changedAt = 0;
  while (Date.now() - startedAt < timeoutMs) {
    await wait(250);
    if (compassRankIsEmpty()) return { empty: true, timedOut: false };
    const currentSignature = compassRankSignature();
    if (currentSignature !== signature) {
      signature = currentSignature;
      changedAt = Date.now();
    }
    // 罗盘会先清空旧榜单再异步渲染。等新榜单稳定后再定位“查看详情”，
    // 不能在输入事件刚发出时读取上一轮搜索结果。
    if (signature && changedAt && Date.now() - changedAt >= 800) {
      return { empty: false, timedOut: false };
    }
  }
  return { empty: false, timedOut: true };
}

async function searchCompassRankByName(name) {
  const query = normalizeInlineText(name);
  if (!query) return { searched: false, query: "" };
  const input = await waitForCompassRankSearchInput();
  if (!input) throw new Error("罗盘达人榜单未找到按达人名搜索框");
  const previousSignature = compassRankSignature();
  setNativeInputValue(input, query);
  if (!await waitForInputValueSettled(input, query)) {
    throw new Error("罗盘搜索框未完成关键词更新");
  }
  await wait(200);
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }));
  input.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", code: "Enter", bubbles: true }));
  return { searched: true, query, ...await waitForCompassRankResultsSettled(previousSignature) };
}

function compassAccountName(value) {
  return normalizeInlineText(value).replace(/\s*粉丝数[:：].*$/u, "").trim();
}

function compassFollowerCount(value) {
  return normalizeInlineText(value).match(/粉丝数[:：]\s*([^\s]+)/u)?.[1] || "";
}

function compassRankRecord(headers, cells) {
  const fields = Object.fromEntries(headers.map((header, index) => [header, cells[index] || ""]));
  const account = fields["账号"] || "";
  return {
    rank: fields["排名"] || "",
    accountName: compassAccountName(account),
    followerCount: compassFollowerCount(account),
    brand: fields["品牌"] || "",
    organization: fields["机构"] || "",
    paymentAmount: fields["用户支付金额"] || "",
    dealCount: fields["成交件数"] || "",
    productClicks: fields["商品点击次数"] || "",
    paymentGrowth: fields["用户支付金额增速"] || "",
    fields,
  };
}

// 罗盘榜单 DOM 不把 author_id 写进 data-* 或链接；它保留在当前行的
// React record 中。只读取这一行的公开榜单字段，避免打开详情页再依赖
// 不稳定的 CDP response body。
function compassAuthorFromRow(row, expectedAccountName) {
  const expected = compassComparableText(expectedAccountName);
  const seeds = [row, ...row?.querySelectorAll?.("*") || []];
  for (const seed of seeds) {
    const fiberKey = Object.keys(seed || {}).find((key) => key.startsWith("__reactFiber$"));
    let fiber = fiberKey ? seed[fiberKey] : null;
    for (let depth = 0; fiber && depth < 24; depth += 1, fiber = fiber.return) {
      const author = fiber.memoizedProps?.record?.author;
      if (!author || typeof author !== "object") continue;
      const canonicalPlatformUid = normalizeInlineText(author.author_id);
      if (!canonicalPlatformUid) continue;
      const candidate = {
        canonicalPlatformUid,
        shortId: normalizeInlineText(author.short_id),
        accountName: normalizeInlineText(author.nick_name),
        followerCount: normalizeInlineText(author.fans_cnt),
      };
      if (expected && compassComparableText(candidate.accountName) !== expected) continue;
      return candidate;
    }
  }
  return null;
}

function compassRankRecordFromRow(headers, row) {
  const cells = Array.from(row?.querySelectorAll?.("td") || []).map(cellText);
  const record = compassRankRecord(headers, cells);
  const author = compassAuthorFromRow(row, record.accountName);
  // 罗盘榜单的头像只存在于当前行 img，不在 React 的 author record 内。
  // 先随榜单记录回传，详情页的 DOM 读取失败时仍能写入达人档案。
  const avatar = imageUrlFromElement(row?.querySelector?.("img"));
  return {
    ...record,
    ...(author || {}),
    accountName: author?.accountName || record.accountName,
    followerCount: author?.followerCount || record.followerCount,
    avatar,
  };
}

function compassTargetMatchesRow(target, row, headers) {
  const record = compassRankRecordFromRow(headers, row);
  const targetId = normalizeInlineText(target?.douyinAccountId);
  if (targetId && record.canonicalPlatformUid === targetId) return { matched: true, record };
  const targetName = compassComparableText(target?.name);
  return {
    matched: Boolean(targetName && compassComparableText(record.accountName) === targetName),
    record,
  };
}

async function captureCompassCompetitor(target) {
  if (!isCompassCompetitorRankPage()) {
    return { errorCode: "page_context_lost", errorMessage: "同行任务未打开商家视角罗盘的市场-达人榜单页面" };
  }
  const accountName = normalizeInlineText(target.name);
  if (!accountName) {
    return {
      errorCode: "target_name_required",
      errorMessage: "企业号需要填写与罗盘榜单完全一致的账号名；罗盘不支持按纯数字抖音号搜索",
    };
  }
  const search = await searchCompassRankByName(accountName);
  const rankTable = compassRankTable();
  const rows = Array.from(rankTable?.table?.querySelectorAll("tbody tr") || [])
    .filter((row) => !row.classList.contains("aurora-table-measure-row"));
  // 新建目标优先按罗盘 author_id 精确命中；旧目标未保存 author_id 时才按名称兼容。
  const matched = rows.map((row) => ({ row, ...compassTargetMatchesRow(target, row, rankTable?.headers || []) }))
    .find((item) => item.matched);
  if (!matched) {
    return {
      errorCode: search.timedOut ? "search_not_settled" : "category_scope_mismatch",
      errorMessage: search.timedOut
        ? "罗盘搜索结果未刷新完成，未进入详情采集"
        : search.empty
        ? "罗盘按店铺名“" + accountName + "”搜索返回“暂无数据”。当前抖店会话的一级、二级类目范围不一致，请换同类目会话后重试"
        : "罗盘当前类目范围内没有与配置店铺名完全一致的企业号，请换同一级、二级类目的抖店会话后重试",
      diagnostic: {
        ...compassDomDiagnostic(),
        search: { query: accountName, empty: Boolean(search.empty), timedOut: Boolean(search.timedOut) },
      },
    };
  }
  const record = matched.record;
  return {
    resultSnapshot: {
      schemaVersion: 1,
      snapshotState: "records",
      sourceType: "compass",
      pageRoute: "compass",
      target: {
        douyinAccountId: target.douyinAccountId,
        targetKind: target.targetKind,
        name: accountName,
      },
      capturedAt: new Date().toISOString(),
      search: { query: accountName, searched: Boolean(search.searched) },
      profile: {
        // 罗盘榜单不公开 Buyin uid；用目标抖音号作为稳定的企业号归属键。
        uid: "compass:" + normalizeInlineText(target.douyinAccountId),
        profileUrl: location.href,
        name: record.accountName,
        avatar: record.avatar || "",
        followerCount: record.followerCount,
        summary: "罗盘达人榜单 · 排名 " + (record.rank || "-") + " · " + (record.paymentAmount || "用户支付金额未公开"),
      },
      overview: { cards: [
        { title: "排名", num: record.rank || "-", desc: "罗盘达人榜单" },
        { title: "用户支付金额", num: record.paymentAmount || "-", desc: "榜单区间" },
        { title: "成交件数", num: record.dealCount || "-", desc: "榜单区间" },
        { title: "粉丝数", num: record.followerCount || "-", desc: "账号公开信息" },
      ] },
      history: { headers: rankTable.headers, rows: [Array.from(matched.row.querySelectorAll("td")).map(cellText)], rowCount: 1 },
      records: [record],
      recordCount: 1,
    },
  };
}

// 详情 URL 由罗盘页面在点击后向平台请求，不能从抖音号或榜单文本猜测。
// 此处只负责精确定位并触发真实按钮；后台通过 CDP 读取该次请求返回的官方 URL。
async function openCompassCompetitorDetail(target) {
  const captured = await captureCompassCompetitor(target);
  if (captured.errorCode) return captured;
  const rankTable = compassRankTable();
  const matchedRow = Array.from(rankTable?.table?.querySelectorAll("tbody tr") || [])
    .filter((row) => !row.classList.contains("aurora-table-measure-row"))
    .find((row) => compassTargetMatchesRow(target, row, rankTable?.headers || []).matched);
  const detailButton = Array.from(matchedRow?.querySelectorAll("button, a") || []).find(
    (element) => normalizeInlineText(element.textContent) === "查看详情"
  );
  if (!detailButton) {
    return {
      errorCode: "detail_entry_not_found",
      errorMessage: "罗盘榜单已找到企业号，但未找到“查看详情”入口",
    };
  }
  clickElement(detailButton);
  return {
    detail: {
      rankRecord: captured.resultSnapshot.records[0],
      profile: captured.resultSnapshot.profile,
    },
  };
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
  return Array.from(element.querySelectorAll("*"))
    .filter((node) => {
      const style = window.getComputedStyle(node);
      return style.display !== "none" && style.visibility !== "hidden";
    })
    .map((node) => node.textContent)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

function isVisible(element) {
  if (!element) return false;
  const rect = element.getBoundingClientRect();
  const style = window.getComputedStyle(element);
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    style.display !== "none" &&
    style.visibility !== "hidden"
  );
}

function cellText(cell) {
  return String(cell?.innerText || cell?.textContent || "")
    .replace(/\s+/g, " ")
    .trim();
}

function comparableText(value) {
  return String(value || "")
    .replace(/[↑↓↕▲▼△▽]/g, "")
    .replace(/\s+/g, "")
    .trim();
}

function columnsForTab(tabType) {
  return MATERIAL_COLUMNS[tabType] || DEFAULT_MATERIAL_COLUMNS;
}

function materialInfoLabelsForTab(tabType) {
  if (tabType === "live_room") return ["直播间画面"];
  if (tabType === "aigc") return ["AIGC素材", "AIGC"];
  return ["视频"];
}

function isOptionalMaterialTab(tabType) {
  return OPTIONAL_MATERIAL_TABS.has(tabType);
}

function isSummaryOnlyMaterialTab(tabType) {
  return tabType === "aigc";
}

function materialTabNotFoundMessage(tabType) {
  const label = TAB_LABELS[tabType]?.[0] || tabType;
  return `没有找到${label}标签`;
}

function isMaterialTabNotFoundError(error, tabType) {
  return String(error?.message || "").includes(materialTabNotFoundMessage(tabType));
}

function materialTabEmptyMessage(tabType) {
  const label = TAB_LABELS[tabType]?.[0] || tabType;
  return `${label}没有识别到汇总行或素材表格`;
}

function headerColumnsFromCells(cells, tabType) {
  const normalized = cells.map(comparableText);
  const findExact = (labels) => {
    const labelSet = new Set(labels.map(comparableText));
    return normalized.findIndex((text) => labelSet.has(text));
  };
  const findMatched = (labels, reject = []) => {
    const normalizedLabels = labels.map(comparableText);
    const normalizedReject = reject.map(comparableText);
    return normalized.findIndex((text) => {
      if (!text) return false;
      if (normalizedReject.some((label) => text.includes(label))) return false;
      return normalizedLabels.some((label) => text === label || text.includes(label));
    });
  };

  const detected = {};
  const assign = (key, index) => {
    if (index >= 0) detected[key] = index;
  };
  const firstFound = (...indexes) =>
    indexes.find((index) => Number.isInteger(index) && index >= 0) ?? -1;

  assign(
    "materialInfo",
    firstFound(
      findExact(materialInfoLabelsForTab(tabType)),
      findMatched(materialInfoLabelsForTab(tabType), ["素材建议", "素材追投"])
    )
  );
  assign("reviewStatus", findExact(["审核状态"]));
  assign("materialSuggestion", findExact(["素材建议"]));
  assign("tags", findExact(["标签"]));
  assign("legacyVideoData", findMatched(["视频追投(旧版数据)", "视频追投旧版数据", "视频追投"]));
  assign("chaseStatus", findExact(["素材追投"]));
  assign("videoType", findExact(["视频类型"]));
  assign("createdAt", findExact(["创建时间"]));
  assign("impressions", findMatched(["整体展现次数", "整体展示次数", "展现次数", "展示次数", "曝光次数"]));
  assign("clicks", findMatched(["整体点击次数", "点击次数"], ["点击率"]));
  assign("clickRate", findMatched(["整体点击率", "点击率"], ["点击次数"]));
  assign("conversionRate", findMatched(["整体转化率", "转化率"]));
  assign("orders", findMatched(["整体成交订单数", "成交订单数"]));
  assign("revenueShare", findMatched(["整体成交金额占比", "成交金额占比"]));
  assign("revenue", findMatched(["整体成交金额", "成交金额"], ["占比"]));
  assign("spendShare", findMatched(["整体消耗占比", "消耗占比"]));
  assign("spend", findMatched(["整体消耗(元)", "整体消耗", "消耗(元)", "消耗"], ["占比"]));
  assign("baseSpend", findMatched(["基础消耗"]));
  assign("payRoi", findMatched(["整体支付ROI", "支付ROI"]));
  assign("averageOrderValue", findMatched(["客单价"]));
  assign("costPerOrder", findMatched(["整体成交订单成本", "成交订单成本"]));
  assign("actualPayAmount", findMatched(["用户实际支付金额", "实际支付金额"]));
  assign("cpm", findMatched(["整体千次展现费用", "千次展现费用"]));
  assign("clickCost", findMatched(["整体点击单价", "点击单价"]));
  assign("thousandImpressionRevenue", findExact(["千次展现成交金额"]));
  assign("thousandImpressionOrders", findExact(["千次展现成交订单"]));
  assign("netRoi", findMatched(["净成交ROI"]));
  assign("netRevenue", findMatched(["净成交金额"]));
  assign("netOrders", findMatched(["净成交订单数"]));
  assign("netCostPerOrder", findMatched(["净成交订单成本"]));
  assign("netSettlementRate", findMatched(["净成交金额结算率"]));
  assign("oneHourRefundRate", findMatched(["1小时内退款率", "1小时退款率", "1H退款率"]));
  assign("newFans", findMatched(["新增粉丝数"]));
  assign("comments", findMatched(["直播间评论次数", "评论次数"]));
  assign("likes", findMatched(["直播间点赞次数", "点赞次数"]));

  const metricCount = Object.keys(detected).filter((key) => key !== "materialInfo").length;
  if (metricCount < 3) return null;
  return detected;
}

function headerColumnsFromRows(rows, tabType) {
  for (const row of rows) {
    const cells = row.cells || row;
    const columns = headerColumnsFromCells(cells, tabType);
    if (columns) return columns;
  }
  return null;
}

function materialInfoIndex(cells, columns) {
  const fixed = Number(columns?.materialInfo);
  if (Number.isFinite(fixed) && splitMaterialInfo(cells[fixed])) return fixed;
  return cells.findIndex((cell) => Boolean(splitMaterialInfo(cell)));
}

function splitMaterialInfo(value) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  const match = text.match(/素材\s*ID[:：]\s*([0-9A-Za-z_-]+)/i);
  if (!match) return null;
  return {
    materialId: match[1],
    title: text.slice(0, match.index).trim(),
  };
}

function hashText(value) {
  const text = String(value || "");
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function valueAt(cells, key, columns, offset = 0) {
  const index = columns?.[key];
  if (!Number.isFinite(index)) return "";
  const actualIndex = index + offset;
  if (actualIndex < 0) return "";
  return cells[actualIndex] || "";
}

function recordWithMetricCells(cells, tabType, material, offset, columnsOverride) {
  const columns = columnsOverride || columnsForTab(tabType);

  return {
    tabType,
    materialId: material.materialId,
    title: material.title,
    reviewStatus: valueAt(cells, "reviewStatus", columns, offset),
    materialSuggestion: valueAt(cells, "materialSuggestion", columns, offset),
    tags: valueAt(cells, "tags", columns, offset),
    legacyVideoData: valueAt(cells, "legacyVideoData", columns, offset),
    chaseStatus: valueAt(cells, "chaseStatus", columns, offset),
    videoType: valueAt(cells, "videoType", columns, offset),
    createdAt: valueAt(cells, "createdAt", columns, offset),
    impressions: valueAt(cells, "impressions", columns, offset),
    clicks: valueAt(cells, "clicks", columns, offset),
    clickRate: valueAt(cells, "clickRate", columns, offset),
    conversionRate: valueAt(cells, "conversionRate", columns, offset),
    orders: valueAt(cells, "orders", columns, offset),
    revenue: valueAt(cells, "revenue", columns, offset),
    revenueShare: valueAt(cells, "revenueShare", columns, offset),
    spend: valueAt(cells, "spend", columns, offset),
    spendShare: valueAt(cells, "spendShare", columns, offset),
    baseSpend: valueAt(cells, "baseSpend", columns, offset),
    cpm: valueAt(cells, "cpm", columns, offset),
    clickCost: valueAt(cells, "clickCost", columns, offset),
    payRoi: valueAt(cells, "payRoi", columns, offset),
    actualPayAmount: valueAt(cells, "actualPayAmount", columns, offset),
    averageOrderValue: valueAt(cells, "averageOrderValue", columns, offset),
    costPerOrder: valueAt(cells, "costPerOrder", columns, offset),
    thousandImpressionRevenue: valueAt(
      cells,
      "thousandImpressionRevenue",
      columns,
      offset
    ),
    thousandImpressionOrders: valueAt(
      cells,
      "thousandImpressionOrders",
      columns,
      offset
    ),
    netRoi: valueAt(cells, "netRoi", columns, offset),
    netRevenue: valueAt(cells, "netRevenue", columns, offset),
    netOrders: valueAt(cells, "netOrders", columns, offset),
    netCostPerOrder: valueAt(cells, "netCostPerOrder", columns, offset),
    netSettlementRate: valueAt(cells, "netSettlementRate", columns, offset),
    oneHourRefundRate: valueAt(cells, "oneHourRefundRate", columns, offset),
    newFans: valueAt(cells, "newFans", columns, offset),
    comments: valueAt(cells, "comments", columns, offset),
    likes: valueAt(cells, "likes", columns, offset),
    rawCells: cells,
  };
}

function recordFromVideoCells(cells, tabType, columnsOverride) {
  if (!columnsOverride) return null;
  const columns = columnsOverride;
  const infoIndex = materialInfoIndex(cells, columns);
  if (infoIndex < 0) return null;

  const material = splitMaterialInfo(cells[infoIndex]);
  if (!material) return null;
  const offset = infoIndex - Number(columns.materialInfo || 0);
  return recordWithMetricCells(cells, tabType, material, offset, columns);
}

function isSummaryOrHeaderRow(cells) {
  const text = comparableText(cells.join(" "));
  if (!text) return true;
  if (/^共\d+/.test(text) || /条记录$/.test(text)) return true;
  return /^(视频|直播间画面|操作|审核状态|素材建议|标签|创建时间|整体展现)/.test(
    text
  );
}

function cleanLiveRoomTitle(value) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  const compact = comparableText(text);
  if (!compact || compact === "-" || compact === "—") return "";
  if (/^\d+(\.\d+)?%?$/.test(compact)) return "";
  if (/^(分析|追投|编辑|操作|审核通过|未追投|已暂停|自选投放视频)$/.test(compact)) {
    return "";
  }
  if (
    /^(直播间画面|视频|审核状态|素材建议|标签|创建时间|整体|基础|用户|成交|消耗|ROI|千次)/.test(
      compact
    )
  ) {
    return "";
  }
  if (/^共\d+/.test(compact) || /条记录$/.test(compact)) return "";
  return text;
}

function liveRoomMaterialInfo(cells, columns) {
  const idIndex = materialInfoIndex(cells, columns);
  if (idIndex >= 0) {
    const material = splitMaterialInfo(cells[idIndex]);
    if (material) return { ...material, index: idIndex, generated: false };
  }

  const fixed = Number(columns?.materialInfo);
  if (Number.isFinite(fixed)) {
    const fixedTitle = cleanLiveRoomTitle(cells[fixed]);
    if (fixedTitle) {
      return {
        index: fixed,
        materialId: `live_room:${hashText(fixedTitle)}`,
        title: fixedTitle,
        generated: true,
      };
    }
  }

  const index = cells.findIndex((cell) => cleanLiveRoomTitle(cell));
  if (index < 0) return null;
  const title = cleanLiveRoomTitle(cells[index]);
  return {
    index,
    materialId: `live_room:${hashText(title || cells.join("|"))}`,
    title,
    generated: true,
  };
}

function recordFromLiveRoomCells(cells, tabType, columnsOverride) {
  if (!columnsOverride) return null;
  if (isSummaryOrHeaderRow(cells)) return null;
  const columns = columnsOverride;
  const material = liveRoomMaterialInfo(cells, columns);
  if (!material) return null;
  const offset = material.index - Number(columns.materialInfo || 0);
  const record = recordWithMetricCells(cells, tabType, material, offset, columns);
  record.materialIdSource = material.generated ? "generated_from_live_room" : "native";
  return record;
}

function recordFromMaterialCells(cells, tabType, columnsOverride) {
  if (!columnsOverride) return null;
  if (tabType === "aigc") return null;
  if (tabType === "live_room") {
    return recordFromLiveRoomCells(cells, tabType, columnsOverride);
  }
  return recordFromVideoCells(cells, tabType, columnsOverride);
}

function rowCellsFromTable(table) {
  return Array.from(table.querySelectorAll("tbody tr, tr, [role='row'], .ovui-tr"))
    .filter(isVisible)
    .map((row) =>
      Array.from(
        row.querySelectorAll(
          "td,th,[role='cell'],[role='columnheader'],.ovui-td,.ovui-th"
        )
      ).map(cellText)
    )
    .filter((cells) => cells.some(Boolean));
}

function materialRowsFromTable(table, tabType) {
  const rows = rowCellsFromTable(table);
  const columns = headerColumnsFromRows(rows, tabType);
  if (!columns) return [];
  return rows.filter((cells) => Boolean(recordFromMaterialCells(cells, tabType, columns)));
}

function collectTableFragmentRows() {
  const rows = Array.from(document.querySelectorAll("table tr, [role='row'], .ovui-tr"))
    .filter(isVisible)
    .map((row) => {
      const rect = row.getBoundingClientRect();
      const cells = Array.from(
        row.querySelectorAll(
          "td,th,[role='cell'],[role='columnheader'],.ovui-td,.ovui-th"
        )
      )
        .map(cellText);
      return {
        cells,
        left: rect.left,
        top: rect.top,
        centerY: rect.top + rect.height / 2,
      };
    })
    .filter((row) => row.cells.some(Boolean));

  const groups = [];
  rows
    .sort((left, right) => left.centerY - right.centerY || left.left - right.left)
    .forEach((row) => {
      const group = groups.find(
        (item) => Math.abs(item.centerY - row.centerY) <= 4
      );
      if (group) {
        group.parts.push(row);
        group.centerY =
          (group.centerY * (group.parts.length - 1) + row.centerY) /
          group.parts.length;
        return;
      }
      groups.push({ centerY: row.centerY, parts: [row] });
    });

  return groups.map((group) => {
    const cells = group.parts
      .sort((left, right) => left.left - right.left)
      .flatMap((part) => part.cells);
    return {
      cells,
      partCount: group.parts.length,
      maxColumnCount: cells.length,
    };
  });
}

function recordsFromCellsRows(rows, tabType, columnsOverride = null) {
  const columns = columnsOverride || headerColumnsFromRows(rows, tabType);
  if (!columns) return [];
  return rows
    .map((row) => recordFromMaterialCells(row.cells || row, tabType, columns))
    .filter(Boolean);
}

function summaryLabelPattern(tabType) {
  if (tabType === "live_room") return /^共\s*\d+\s*(个)?(直播间画面|直播间)/;
  if (tabType === "aigc") {
    return /^(共\s*\d+\s*(个)?(AIGC素材|AIGC)|AIGC动态创意.*素材集合)$/i;
  }
  return /^共\s*\d+\s*(个)?视频/;
}

function isTabSummaryRow(cells, tabType) {
  return tabSummaryLabelIndex(cells, tabType) >= 0;
}

function tabSummaryLabelIndex(cells, tabType) {
  if (!Array.isArray(cells)) return -1;
  return cells.findIndex((cell) =>
    summaryLabelPattern(tabType).test(comparableText(cell))
  );
}

function totalItemsFromSummaryLabel(value) {
  const match = String(value || "").match(/共\s*(\d+)/);
  return match ? Number(match[1]) : null;
}

function aigcTotalItemsFromBanners() {
  const text = visibleText(document.body);
  const match = text.match(/AIGC动态创意为您提升在投素材数\s*(\d+)\s*条/);
  return match ? Number(match[1]) : null;
}

function totalItemsFromTabSummary(tabType, label) {
  const labelTotal = totalItemsFromSummaryLabel(label);
  if (Number.isFinite(labelTotal)) return labelTotal;
  if (tabType === "aigc") return aigcTotalItemsFromBanners() || 1;
  return labelTotal;
}

function isMetricLikeCell(value) {
  const text = comparableText(value);
  return /^[-—]?$/.test(text) || /^[￥¥]?\d[\d,]*(\.\d+)?%?$/.test(text);
}

function firstSummaryMetricIndex(cells, labelIndex) {
  for (let index = labelIndex + 1; index < cells.length; index += 1) {
    const value = comparableText(cells[index]);
    if (!value) continue;
    if (!isMetricLikeCell(value)) continue;

    const nextValues = cells
      .slice(index + 1, index + 5)
      .filter((cell) => comparableText(cell));
    const metricLikeNextCount = nextValues.filter(isMetricLikeCell).length;
    if (metricLikeNextCount >= 2) return index;
  }
  return -1;
}

function summaryMetricColumnsFromCells(cells, labelIndex) {
  const start = firstSummaryMetricIndex(cells, labelIndex);
  if (start < 0) return null;
  return {
    materialInfo: labelIndex,
    impressions: start,
    clicks: start + 1,
    clickRate: start + 2,
    conversionRate: start + 3,
    orders: start + 4,
    revenue: start + 5,
    revenueShare: start + 6,
    spend: start + 7,
    spendShare: start + 8,
    baseSpend: start + 9,
    payRoi: start + 10,
    costPerOrder: start + 11,
    actualPayAmount: start + 12,
    cpm: start + 13,
    clickCost: start + 14,
    netRoi: start + 20,
    netRevenue: start + 21,
    netOrders: start + 22,
    netCostPerOrder: start + 23,
    netSettlementRate: start + 24,
    oneHourRefundRate: start + 25,
  };
}

function tabSummaryFromCells(cells, tabType, columns) {
  if (!columns || !isTabSummaryRow(cells, tabType)) return null;
  const labelIndex = tabSummaryLabelIndex(cells, tabType);
  if (labelIndex < 0) return null;
  const label = String(cells[labelIndex] || "").trim();
  if (tabType === "aigc") {
    const offset = labelIndex - Number(columns.materialInfo || 0);
    const summary = recordWithMetricCells(
      cells,
      tabType,
      {
        materialId: null,
        title: label,
      },
      offset,
      columns
    );
    return {
      ...summary,
      totalItems: totalItemsFromTabSummary(tabType, label),
      label,
      rawCells: cells,
    };
  }
  const summaryColumns = summaryMetricColumnsFromCells(cells, labelIndex);
  if (!summaryColumns) return null;
  const summary = recordWithMetricCells(
    cells,
    tabType,
    {
      materialId: null,
      title: label,
    },
    0,
    summaryColumns
  );
  return {
    ...summary,
    totalItems: totalItemsFromSummaryLabel(label),
    label,
    rawCells: cells,
  };
}

function collectTabSummary(tabType) {
  const rows = collectTableFragmentRows();
  const columns =
    headerColumnsFromRows(rows, tabType) ||
    (tabType === "aigc" ? columnsForTab(tabType) : null);
  if (!columns) return null;
  for (const row of rows) {
    const cells = row.cells || row;
    const summary = tabSummaryFromCells(cells, tabType, columns);
    if (summary) return summary;
  }
  return null;
}

function collectMaterialRecords(tabType) {
  const tables = Array.from(document.querySelectorAll("table,.ovui-table"));
  const fragmentRows = collectTableFragmentRows();
  const fragmentRecords = recordsFromCellsRows(fragmentRows, tabType);
  if (fragmentRecords.length) {
    return {
      records: fragmentRecords,
      meta: {
        source: "table_fragments",
        tableCount: tables.length,
        tableIndex: null,
        rowCount: fragmentRows.length,
        maxColumnCount: fragmentRows.reduce(
          (max, row) => Math.max(max, row.maxColumnCount || 0),
          0
        ),
        pageTextPreview: visibleText(document.body).slice(0, 500),
      },
    };
  }

  const candidates = tables
    .map((table, tableIndex) => {
      const cellsRows = rowCellsFromTable(table);
      const columns = headerColumnsFromRows(cellsRows, tabType);
      const records = recordsFromCellsRows(cellsRows, tabType, columns);
      return {
        tableIndex,
        records,
        rowCount: cellsRows.length,
        maxColumnCount: cellsRows.reduce(
          (max, cells) => Math.max(max, cells.length),
          0
        ),
      };
    })
    .filter((candidate) => candidate.records.length);
  const best = candidates.sort(
    (left, right) => right.records.length - left.records.length
  )[0];
  // 这里不能再用整页 visible text 兜底。
  // 千川页面未加载完成或 DOM 结构不匹配时，整页文案会被误识别成素材行，
  // 造成“39 条全 0”的污染数据。宁可失败，也不要保存假数据。
  const fallbackRecords = [];
  return {
    records: best?.records || fallbackRecords,
    meta: {
      source: best ? "table" : "none",
      tableCount: tables.length,
      tableIndex: best?.tableIndex ?? null,
      rowCount: best?.rowCount || fallbackRecords.length || 0,
      maxColumnCount: best?.maxColumnCount || 0,
      pageTextPreview: visibleText(document.body).slice(0, 500),
    },
  };
}

function materialRecordKey(record) {
  return [
    record.tabType || "",
    record.materialId || "",
    comparableText(record.title || ""),
  ].join("::");
}

function dedupeMaterialRecords(records) {
  const byKey = new Map();
  for (const record of records) {
    const key = materialRecordKey(record);
    if (!key.replace(/:/g, "")) continue;
    if (!byKey.has(key)) {
      byKey.set(key, record);
    }
  }
  return Array.from(byKey.values());
}

function materialPageSignature(records) {
  return records.map(materialRecordKey).join("|");
}

function paginationRoot() {
  return (
    Array.from(document.querySelectorAll(".oc-table-pagination,.ovui-pagination"))
      .filter(isVisible)
      .at(-1) || document
  );
}

function isDisabledPaginationControl(element) {
  if (!element) return true;
  const ariaDisabled = String(element.getAttribute?.("aria-disabled") || "");
  const className = String(element.className || "");
  return Boolean(
    element.disabled ||
      ariaDisabled === "true" ||
      /disabled|disable|forbid|ban/i.test(className) ||
      element.closest?.("[disabled],[aria-disabled='true'],[class*='disabled']")
  );
}

function pageNumberFromElement(element) {
  const text = comparableText(cellText(element));
  if (!/^\d+$/.test(text)) return null;
  return Number(text);
}

function currentMaterialPageNumber() {
  const root = paginationRoot();
  const active = Array.from(
    root.querySelectorAll(
      ".ovui-page-turner__item-active,[class*='page'][class*='active'],[aria-current='page']"
    )
  )
    .filter(isVisible)
    .map(pageNumberFromElement)
    .find((value) => Number.isInteger(value));
  return active || 1;
}

function nextMaterialPageButton() {
  const root = paginationRoot();
  const current = currentMaterialPageNumber();
  const candidates = Array.from(
    root.querySelectorAll("button,a,[role='button'],.ovui-page-turner__item")
  ).filter((element) => isVisible(element) && !isDisabledPaginationControl(element));
  const nextNumber = candidates.find(
    (element) => pageNumberFromElement(element) === current + 1
  );
  if (nextNumber) return nextNumber;

  return candidates.find((element) => {
    const text = comparableText(
      [
        cellText(element),
        element.getAttribute?.("aria-label"),
        element.getAttribute?.("title"),
        element.className,
      ].join(" ")
    ).toLowerCase();
    return (
      /下一页|下一|next|pageright|right|arrowright/.test(text) ||
      text === ">" ||
      text === "›" ||
      text === "»"
    );
  });
}

async function clickMaterialPage(pageNumber) {
  const root = paginationRoot();
  const target = Array.from(
    root.querySelectorAll("button,a,[role='button'],.ovui-page-turner__item")
  )
    .filter(isVisible)
    .find((element) => pageNumberFromElement(element) === pageNumber);
  if (!target) return false;
  target.scrollIntoView({ block: "center", inline: "center" });
  target.click();
  await wait(1200);
  return true;
}

async function clickNextMaterialPage() {
  const beforePage = currentMaterialPageNumber();
  const target = nextMaterialPageButton();
  if (!target) {
    return {
      moved: false,
      reason: "no_next_page_control",
      beforePage,
      afterPage: beforePage,
    };
  }
  target.scrollIntoView({ block: "center", inline: "center" });
  target.click();
  await wait(1200);
  const afterPage = currentMaterialPageNumber();
  return {
    moved: true,
    reason: afterPage === beforePage ? "clicked_next_but_page_number_unchanged" : "",
    beforePage,
    afterPage,
  };
}

function findClickableByText(labels) {
  const candidates = Array.from(
    document.querySelectorAll(
      "button,a,[role='tab'],[role='button'],th,td,span,div"
    )
  ).filter(isVisible);
  return (
    candidates.find((element) =>
      labels.some((label) => cellText(element) === label)
    ) ||
    candidates.find((element) =>
      labels.some((label) => cellText(element).includes(label))
    )
  );
}

function findMaterialTypeTabByText(labels) {
  const candidates = Array.from(
    document.querySelectorAll(
      ".ovui-radio-group .ovui-radio-item,.ovui-radio-item,[role='tab'],[role='radio']"
    )
  ).filter(isVisible);
  const matches = (element) => {
    const text = comparableText(cellText(element));
    return labels.some((label) => text === comparableText(label));
  };
  return candidates.find(matches) || null;
}

function activeMaterialTypeTabText() {
  const active = Array.from(
    document.querySelectorAll(
      ".ovui-radio-item--checked,.ovui-radio-item[aria-checked='true'],[role='tab'][aria-selected='true'],[role='radio'][aria-checked='true']"
    )
  ).find(isVisible);
  return comparableText(cellText(active));
}

async function clickMaterialTypeTab(tabType) {
  const labels = TAB_LABELS[tabType] || [tabType];
  const normalizedLabels = labels.map(comparableText);
  const activeText = activeMaterialTypeTabText();
  if (normalizedLabels.includes(activeText)) return true;

  const target = findMaterialTypeTabByText(labels);
  if (!target) return false;
  target.click();
  await wait(1000);

  const nextActiveText = activeMaterialTypeTabText();
  return normalizedLabels.includes(nextActiveText);
}

async function clickByText(labels) {
  const target = findClickableByText(labels);
  if (!target) return false;
  target.click();
  await wait(900);
  return true;
}

const DASHBOARD_MODULE_FULLSCREEN_ICON = 'iconpark-icon[name="oc-icon-full-screen"]';
const DASHBOARD_MODULE_EXIT_FULLSCREEN_ICON = 'iconpark-icon[name="oc-icon-off-screen"]';

function isDashboardPageLevelControl(element) {
  return Boolean(
    element?.closest?.(
      ".header-op,.op-item,.board-common-button,[class*='header-op']"
    )
  );
}

function dashboardModuleIconControl(icon) {
  if (!isVisible(icon) || isDashboardPageLevelControl(icon)) return null;
  const control =
    icon.closest?.(".board-common-icon-container-content") ||
    icon.closest?.(".board-common-icon-container") ||
    icon.closest?.(".custom-icon-op-wrapper") ||
    icon;
  if (!isVisible(control) || isDashboardPageLevelControl(control)) return null;
  return control;
}

function dashboardModuleIconControls(selector) {
  return Array.from(document.querySelectorAll(selector))
    .map((icon) => {
      const control = dashboardModuleIconControl(icon);
      if (!control) return null;
      const rect = control.getBoundingClientRect();
      return { element: control, rect };
    })
    .filter(Boolean)
    .sort(
      (left, right) =>
        left.rect.top - right.rect.top ||
        right.rect.left - left.rect.left
    );
}

function dashboardModuleFullscreenButton() {
  const [candidate] = dashboardModuleIconControls(DASHBOARD_MODULE_FULLSCREEN_ICON);
  if (!candidate) return null;
  return {
    element: candidate.element,
    strategy: "module-icon:oc-icon-full-screen:first-visible",
  };
}

function dashboardModuleExitFullscreenButtons() {
  return dashboardModuleIconControls(DASHBOARD_MODULE_EXIT_FULLSCREEN_ICON);
}

function clickDashboardModuleControl(element) {
  if (typeof element?.click !== "function") {
    throw new Error("千川大屏数据模块全屏按钮不可点击");
  }
  // 侧边抽屉可能覆盖同一屏幕坐标；直接点击已定位的 DOM 控件，避免坐标重新命中抽屉。
  element.click();
}

function isDashboardModuleFullscreenLike() {
  return dashboardModuleExitFullscreenButtons().length > 0;
}

async function waitForDashboardModuleFullscreen(attempts = 12) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (isDashboardModuleFullscreenLike()) return true;
    await wait(300);
  }
  return false;
}

function reloadPageAfterCapture(delayMs = 1200) {
  window.setTimeout(() => {
    window.location.reload();
  }, delayMs);
  return {
    reloadScheduled: true,
    delayMs,
  };
}

async function enterDashboardFullscreen() {
  if (!isQianchuanDashboardPage()) {
    throw new Error("请先打开千川大屏页面。");
  }
  if (isDashboardModuleFullscreenLike()) {
    return {
      clicked: false,
      alreadyFullscreen: true,
      strategy: "module-icon:already-fullscreen",
      moduleFullscreenLike: true,
    };
  }

  const target = dashboardModuleFullscreenButton();
  if (!target?.element) {
    throw new Error(
      "没有找到千川大屏数据模块内的「全屏」按钮：需要可见的 iconpark-icon[name='oc-icon-full-screen']，且不能是页面右上角全屏。"
    );
  }
  clickDashboardModuleControl(target.element);
  const moduleFullscreenLike = await waitForDashboardModuleFullscreen();
  if (!moduleFullscreenLike) {
    throw new Error(
      `已点击千川大屏数据模块全屏按钮，但没有检测到 oc-icon-off-screen，策略：${target.strategy}`
    );
  }
  return {
    clicked: true,
    strategy: target.strategy,
    moduleFullscreenLike,
  };
}

async function waitForRecords(tabType, attempts = 12) {
  let latest = {
    ...collectMaterialRecords(tabType),
    tabSummary: collectTabSummary(tabType),
  };
  let previousSignature = "";
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const result = collectMaterialRecords(tabType);
    const tabSummary = collectTabSummary(tabType);
    latest = {
      ...result,
      tabSummary,
    };

    const hasData = result.records.length || tabSummary;
    const signature = hasData
      ? materialTableStableSignature(result.records, tabSummary)
      : "";
    if (signature && signature === previousSignature) return latest;

    previousSignature = signature;
    await wait(hasData ? MATERIAL_TABLE_STABLE_INTERVAL_MS : 500);
  }
  return latest;
}

function materialTableStableSignature(records = [], tabSummary = null) {
  const summaryCells = Array.isArray(tabSummary?.rawCells)
    ? tabSummary.rawCells.join("|")
    : "";
  const recordSignature = records
    .slice(0, 8)
    .map((record) =>
      [
        record.materialId,
        record.title,
        record.impressions,
        record.clicks,
        record.orders,
        record.revenue,
        record.spend,
      ].join(":")
    )
    .join("|");
  return `${records.length}:${summaryCells}:${recordSignature}`;
}

async function collectAllMaterialPages(tabType) {
  const collectedRecords = [];
  const pages = [];
  let tabSummary = null;
  let previousSignature = "";
  let stopReason = "";
  const maxPages = 20;

  if (isSummaryOnlyMaterialTab(tabType)) {
    const result = await waitForRecords(tabType, MATERIAL_TABLE_STABLE_ATTEMPTS);
    const summary = result.tabSummary || collectTabSummary(tabType);
    return {
      records: [],
      tabSummary: summary,
      meta: {
        source: "summary_only",
        pageCount: 1,
        pages: [
          {
            page: 1,
            recordCount: 0,
            hasTabSummary: Boolean(summary),
            source: result.meta?.source || "",
          },
        ],
        stopReason: "summary_only_tab",
        tableCount: result.meta?.tableCount,
        tableIndex: result.meta?.tableIndex ?? null,
        rowCount: result.meta?.rowCount || 0,
        maxColumnCount: result.meta?.maxColumnCount || 0,
        pageTextPreview: visibleText(document.body).slice(0, 500),
      },
    };
  }

  await clickMaterialPage(1);

  for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
    const currentPage = currentMaterialPageNumber();
    const result = await waitForRecords(tabType, MATERIAL_TABLE_STABLE_ATTEMPTS);
    const records = result.records || [];
    const signature = materialPageSignature(records);
    const summary = result.tabSummary || collectTabSummary(tabType);
    if (!tabSummary && summary) tabSummary = summary;

    pages.push({
      page: currentPage,
      recordCount: records.length,
      source: result.meta?.source || "",
      signature,
    });
    collectedRecords.push(...records);

    if (pageIndex > 0 && signature && signature === previousSignature) {
      stopReason = "duplicated_page_signature";
      break;
    }
    previousSignature = signature;

    const moveResult = await clickNextMaterialPage();
    pages[pages.length - 1].nextPage = moveResult;
    if (!moveResult.moved) {
      stopReason = moveResult.reason || "no_next_page";
      break;
    }
  }
  if (!stopReason && pages.length >= maxPages) {
    stopReason = "max_pages_reached";
  }

  return {
    records: dedupeMaterialRecords(collectedRecords),
    tabSummary,
    meta: {
      source: "all_pages",
      pageCount: pages.length,
      pages,
      stopReason,
      tableCount: pages.length ? undefined : 0,
      rowCount: collectedRecords.length,
      maxColumnCount: 0,
      pageTextPreview: visibleText(document.body).slice(0, 500),
    },
  };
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
  window.addEventListener("message", (event) => {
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
    "<div class=\"drawer-main\"><header class=\"drawer-header\"><div><div id=\"liveDashboardDrawerSourceType\" class=\"eyebrow\">数据连接</div><div id=\"liveDashboardDrawerTitle\" class=\"title\">未选择连接</div><div id=\"liveDashboardDrawerConnectionMeta\" class=\"connection-meta\">平台 + 直播间 + 账号</div><div id=\"liveDashboardDrawerBrowserSession\" class=\"browser-session-context\">当前浏览器会话：正在识别…</div></div><div class=\"actions\"><span id=\"liveDashboardDrawerStatus\" class=\"status\">读取中</span><button id=\"liveDashboardDrawerReconnect\" class=\"compact-button\" type=\"button\" hidden>连接当前页</button><button id=\"liveDashboardDrawerOpenSession\" class=\"compact-button\" type=\"button\" hidden>\u6253\u5f00\u4f1a\u8bdd</button><button id=\"liveDashboardDrawerEditSource\" class=\"icon-button\" type=\"button\" aria-label=\"编辑连接\" title=\"编辑连接\">⋯</button><button id=\"liveDashboardDrawerClose\" class=\"icon-button\" type=\"button\" aria-label=\"收起直播大屏数据\">×</button></div></header>",
    "<div class=\"drawer-body\"><div id=\"liveDashboardDrawerCompass\" class=\"source-view\"><div class=\"session-grid\"><div class=\"session-field\"><span class=\"session-label\">开播</span><strong id=\"liveDashboardDrawerStart\" class=\"session-value\">—</strong></div><div class=\"session-field\"><span class=\"session-label\">结束</span><strong id=\"liveDashboardDrawerEnd\" class=\"session-value\">—</strong></div><div class=\"session-field\"><span class=\"session-label\">最近同步</span><strong id=\"liveDashboardDrawerUpdated\" class=\"session-value\">—</strong></div></div><section class=\"work-area\"><div class=\"work-head\"><h3>当前排班</h3><button id=\"liveDashboardDrawerScheduleRefresh\" type=\"button\" aria-label=\"刷新排班\">刷新</button></div><div id=\"liveDashboardDrawerScheduleList\" class=\"schedule-list\">正在读取排班…</div><section id=\"liveDashboardAutoUploadWorkspace\" class=\"auto-upload-workspace\" aria-labelledby=\"liveDashboardAutoUploadTitle\"><div class=\"auto-upload-head\"><div><span class=\"auto-upload-kicker\">自动上传</span><h3 id=\"liveDashboardAutoUploadTitle\" tabindex=\"-1\">当前自动任务</h3></div><span id=\"liveDashboardAutoUploadBadge\" class=\"auto-upload-badge\">读取中</span></div><div id=\"liveDashboardAutoUploadTarget\" class=\"auto-upload-target\">正在读取该连接的实际数据单…</div><div class=\"auto-upload-policy\"><span>结束后延迟</span><div class=\"auto-upload-delay\"><input id=\"liveDashboardAutoUploadDelay\" type=\"number\" min=\"0\" max=\"15\" step=\"1\" inputmode=\"numeric\" aria-label=\"自动上传延迟分钟数\"><span>分钟</span></div></div><div id=\"liveDashboardAutoUploadLatest\" class=\"auto-upload-latest\">尚无自动上传结果。</div><button id=\"liveDashboardAutoUploadRetry\" class=\"auto-upload-retry\" type=\"button\" hidden>立即重试</button></section><div class=\"submission-bar\"><label id=\"liveDashboardDrawerDataSheetField\" class=\"submission-target\"><span>手动写入（兜底）</span><select id=\"liveDashboardDrawerDataSheet\"><option value=\"\">请选择今天的数据单</option></select></label><span id=\"liveDashboardDrawerSubmissionStatus\" class=\"submission-copy\">请选择要写入的数据单。</span><button id=\"liveDashboardDrawerSubmit\" class=\"submission-button\" type=\"button\" disabled>提交所选数据单</button></div></section><section><div class='metrics-head'><h3 id='liveDashboardDrawerMetricsTitle'>核心指标</h3><span id='liveDashboardDrawerMetricsCount' class='metrics-count'></span></div><div id='liveDashboardDrawerMetrics' class='metrics'></div></section></div>",
    "<div id=\"liveDashboardDrawerConnectionOverview\" class=\"source-view connection-overview\" hidden><strong id=\"liveDashboardDrawerConnectionOverviewTitle\">巨量千川</strong><span id=\"liveDashboardDrawerConnectionOverviewCopy\">选择连接后显示会话与页面状态。</span></div><div id=\"liveDashboardDrawerSourceConfig\" class=\"source-view\" hidden><section class=\"source-config-panel\"><div id=\"liveDashboardSourceConfigTitle\" class=\"source-config-title\">添加连接</div><div class=\"source-config-copy\">每个数据连接由“平台 + 直播间 + 账号”唯一确定；浏览器会话只保存登录态和负责打开页面。</div><div id=\"liveDashboardSourceTypeSwitch\" class=\"source-type-switch\"><button id=\"liveDashboardSourceTypeCompass\" class=\"active\" type=\"button\" aria-pressed=\"true\">抖音罗盘</button><button id=\"liveDashboardSourceTypeQianchuan\" type=\"button\" aria-pressed=\"false\">巨量千川</button><button id=\"liveDashboardSourceTypeShop\" type=\"button\" aria-pressed=\"false\">抖店</button></div><div id=\"liveDashboardSourceScopeGrid\" class=\"binding-grid\"><label class=\"binding-field\">直播间<select id=\"liveDashboardSourceRoom\"><option value=\"\">正在读取直播间…</option></select></label><label class=\"binding-field\">账号<select id=\"liveDashboardSourceAccount\"><option value=\"\">请先选择直播间</option></select></label></div><div id=\"liveDashboardSourceBoundSession\" class=\"bound-session\" hidden><span class=\"bound-session-label\">当前所属会话</span><strong id=\"liveDashboardSourceBoundSessionName\">—</strong><span id=\"liveDashboardSourceBoundSessionCopy\">连接页面只会在此会话中打开。</span></div><div id=\"liveDashboardSourceSessionModeField\" class=\"binding-field binding-session-field\"><span>选择登录会话</span><div class=\"session-mode-grid\"><button id=\"liveDashboardSourceUseCurrentSession\" class=\"active\" type=\"button\">默认浏览器</button><button id=\"liveDashboardSourceUseExistingSession\" type=\"button\">已有独立会话</button><button id=\"liveDashboardSourceUseNewSession\" type=\"button\">新建独立会话</button></div></div><label id=\"liveDashboardSourceExistingSessionField\" class=\"binding-field binding-session-field\" hidden>选择已有会话<select id=\"liveDashboardSourceSessionSelect\"><option value=\"\">正在读取会话…</option></select></label><label id=\"liveDashboardSourceNewSessionField\" class=\"binding-field binding-session-field\" hidden>新建独立会话名（可选）<input id=\"liveDashboardSourceSessionLabel\" type=\"text\" maxlength=\"48\" placeholder=\"例如：水泵小号 罗盘\"></label><div id=\"liveDashboardSourceSessionPolicy\" class=\"session-policy\">连接只能在所属浏览器会话中读写。</div><div id=\"liveDashboardBindingWizard\" class=\"binding-wizard\" role=\"status\" aria-live=\"polite\" hidden><div class=\"binding-wizard-summary\"><div class=\"binding-wizard-summary-copy\"><div class=\"binding-wizard-kicker\">正在绑定的数据连接</div><div id=\"liveDashboardBindingWizardIdentity\" class=\"binding-wizard-identity\">—</div></div><span id=\"liveDashboardBindingWizardSession\" class=\"binding-wizard-session\">独立会话</span></div><div id=\"liveDashboardBindingWizardSteps\" class=\"binding-steps\"><div class=\"binding-step\" data-binding-step=\"0\"><span class=\"binding-step-mark\">1</span><span class=\"binding-step-title\">预留数据连接</span></div><div class=\"binding-step\" data-binding-step=\"1\"><span class=\"binding-step-mark\">2</span><span class=\"binding-step-title\">绑定独立会话</span></div><div class=\"binding-step\" data-binding-step=\"2\"><span class=\"binding-step-mark\">3</span><span class=\"binding-step-title\">连接实际页面</span></div></div><div id=\"liveDashboardBindingWizardState\" class=\"binding-wizard-state pending\"><div class=\"binding-wizard-state-head\"><span class=\"binding-wizard-state-dot\" aria-hidden=\"true\"></span><strong id=\"liveDashboardBindingWizardTitle\" tabindex=\"-1\">正在准备</strong></div><div id=\"liveDashboardBindingWizardDetail\" class=\"binding-wizard-detail\">正在读取绑定状态…</div><div id=\"liveDashboardBindingWizardAlert\" class=\"binding-wizard-alert\" role=\"alert\" hidden></div><div class=\"binding-wizard-actions\"><button id=\"liveDashboardBindingWizardPrimary\" class=\"primary\" type=\"button\">检查连接状态</button><button id=\"liveDashboardBindingWizardCheck\" type=\"button\">检查状态</button><button id=\"liveDashboardBindingWizardCancel\" class=\"danger\" type=\"button\">取消本次设置</button></div></div></div><div id=\"liveDashboardSourceConfigStatus\" class=\"source-config-status\">请选择直播间和账号。</div><div id=\"liveDashboardSourceConfigActions\" class=\"source-config-actions\"><button id=\"liveDashboardSourceDelete\" class=\"danger\" type=\"button\" hidden>\u5220\u9664\u8fde\u63a5</button><button id=\"liveDashboardSourceUnbind\" type=\"button\" hidden>\u89e3\u9664\u7ed1\u5b9a</button><button id=\"liveDashboardSourceCreateSession\" type=\"button\">\u65b0\u5efa\u72ec\u7acb\u4f1a\u8bdd</button><button id=\"liveDashboardSourceCancel\" type=\"button\">\u53d6\u6d88</button><button id=\"liveDashboardSourceSave\" class=\"primary\" type=\"button\">保存连接</button></div></section></div></div>",
    "<footer class=\"drawer-footer\"><span id=\"liveDashboardDrawerSync\">等待同步</span><strong>本场结构化数据</strong></footer></div></div></aside>",
  ].join("");
  shadowRoot.append(style, app);
  style.textContent += ".auto-upload-workspace{display:grid;gap:9px;margin-top:14px;padding:12px;border:1px solid #d9cfbd;border-radius:10px;background:#f8f5ed}.auto-upload-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}.auto-upload-kicker{display:block;color:#80796e;font-size:10px;font-weight:800;letter-spacing:.08em}.auto-upload-head h3{margin-top:3px}.auto-upload-badge{flex:0 0 auto;border-radius:999px;padding:4px 7px;background:#eee8dc;color:#5f594e;font-size:11px;font-weight:800}.auto-upload-badge.good{background:#e9f4ec;color:#3f7156}.auto-upload-badge.warn{background:#faeee3;color:#8a572e}.auto-upload-badge.bad{background:#faece9;color:#9f4c43}.auto-upload-target,.auto-upload-latest{min-height:34px;padding:8px 9px;border-left:2px solid #c9b791;background:#fffefa;color:#4f4b43;font-size:11px;line-height:1.5}.auto-upload-latest{border-left-color:#d8cfbe}.auto-upload-policy{display:flex;align-items:center;justify-content:space-between;gap:10px;color:#4f4b43;font-size:11px;font-weight:800}.auto-upload-delay{display:flex;align-items:center;gap:5px}.auto-upload-delay input:disabled{opacity:.5;cursor:not-allowed}.auto-upload-delay input{width:62px;height:28px;border:1px solid #ded8ca;border-radius:7px;background:#fffefa;color:#161511;text-align:center;font:inherit;font-variant-numeric:tabular-nums}.auto-upload-delay span{color:#80796e}.auto-upload-retry{justify-self:end;height:34px;border:1px solid #9f4c43;border-radius:8px;padding:0 10px;background:#fffefa;color:#9f4c43;font-size:12px;font-weight:800;cursor:pointer}.auto-upload-retry:disabled{opacity:.55;cursor:wait}@media(max-width:768px){.auto-upload-policy{align-items:flex-start;flex-direction:column}.auto-upload-delay{width:100%}.auto-upload-delay input{flex:0 0 66px}}";
  style.textContent += ".auto-upload-delay input{width:66px;height:44px;min-width:66px}.auto-upload-retry{min-height:44px}";
  const refs = {
    app, host,
    toggle: app.querySelector("#liveDashboardDrawerToggle"), close: app.querySelector("#liveDashboardDrawerClose"), status: app.querySelector("#liveDashboardDrawerStatus"), sourceType: app.querySelector("#liveDashboardDrawerSourceType"), title: app.querySelector("#liveDashboardDrawerTitle"), connectionMeta: app.querySelector("#liveDashboardDrawerConnectionMeta"), browserSession: app.querySelector("#liveDashboardDrawerBrowserSession"), connectionList: app.querySelector("#liveDashboardDrawerConnectionList"), addSource: app.querySelector("#liveDashboardDrawerAddSource"), compassView: app.querySelector("#liveDashboardDrawerCompass"), connectionOverview: app.querySelector("#liveDashboardDrawerConnectionOverview"), connectionOverviewTitle: app.querySelector("#liveDashboardDrawerConnectionOverviewTitle"), connectionOverviewCopy: app.querySelector("#liveDashboardDrawerConnectionOverviewCopy"), configView: app.querySelector("#liveDashboardDrawerSourceConfig"), configTitle: app.querySelector("#liveDashboardSourceConfigTitle"), start: app.querySelector("#liveDashboardDrawerStart"), end: app.querySelector("#liveDashboardDrawerEnd"), updated: app.querySelector("#liveDashboardDrawerUpdated"), metricsTitle: app.querySelector("#liveDashboardDrawerMetricsTitle"), metricsCount: app.querySelector("#liveDashboardDrawerMetricsCount"), metrics: app.querySelector("#liveDashboardDrawerMetrics"), sync: app.querySelector("#liveDashboardDrawerSync"), reconnect: app.querySelector("#liveDashboardDrawerReconnect"), openSession: app.querySelector("#liveDashboardDrawerOpenSession"), editSource: app.querySelector("#liveDashboardDrawerEditSource"), dataSheetField: app.querySelector("#liveDashboardDrawerDataSheetField"), dataSheet: app.querySelector("#liveDashboardDrawerDataSheet"), submissionStatus: app.querySelector("#liveDashboardDrawerSubmissionStatus"), submit: app.querySelector("#liveDashboardDrawerSubmit"), scheduleRefresh: app.querySelector("#liveDashboardDrawerScheduleRefresh"), scheduleList: app.querySelector("#liveDashboardDrawerScheduleList"), sourceTypeCompass: app.querySelector("#liveDashboardSourceTypeCompass"), sourceTypeQianchuan: app.querySelector("#liveDashboardSourceTypeQianchuan"), sourceTypeShop: app.querySelector("#liveDashboardSourceTypeShop"), sourceRoom: app.querySelector("#liveDashboardSourceRoom"), sourceAccount: app.querySelector("#liveDashboardSourceAccount"), sourceSessionLabel: app.querySelector("#liveDashboardSourceSessionLabel"), sourceBoundSession: app.querySelector("#liveDashboardSourceBoundSession"), sourceBoundSessionName: app.querySelector("#liveDashboardSourceBoundSessionName"), sourceBoundSessionCopy: app.querySelector("#liveDashboardSourceBoundSessionCopy"), sourceSessionModeField: app.querySelector("#liveDashboardSourceSessionModeField"), sourceUseCurrentSession: app.querySelector("#liveDashboardSourceUseCurrentSession"), sourceUseExistingSession: app.querySelector("#liveDashboardSourceUseExistingSession"), sourceUseNewSession: app.querySelector("#liveDashboardSourceUseNewSession"), sourceExistingSessionField: app.querySelector("#liveDashboardSourceExistingSessionField"), sourceNewSessionField: app.querySelector("#liveDashboardSourceNewSessionField"), sourceSessionSelect: app.querySelector("#liveDashboardSourceSessionSelect"), sourceSessionPolicy: app.querySelector("#liveDashboardSourceSessionPolicy"), sourceDelete: app.querySelector("#liveDashboardSourceDelete"), sourceUnbind: app.querySelector("#liveDashboardSourceUnbind"), sourceCreateSession: app.querySelector("#liveDashboardSourceCreateSession"), sourceConfigStatus: app.querySelector("#liveDashboardSourceConfigStatus"), sourceCancel: app.querySelector("#liveDashboardSourceCancel"), sourceSave: app.querySelector("#liveDashboardSourceSave"), sourceTypeSwitch: app.querySelector("#liveDashboardSourceTypeSwitch"), sourceScopeGrid: app.querySelector("#liveDashboardSourceScopeGrid"), sourceConfigActions: app.querySelector("#liveDashboardSourceConfigActions"), bindingWizard: app.querySelector("#liveDashboardBindingWizard"), bindingWizardIdentity: app.querySelector("#liveDashboardBindingWizardIdentity"), bindingWizardSession: app.querySelector("#liveDashboardBindingWizardSession"), bindingWizardSteps: app.querySelector("#liveDashboardBindingWizardSteps"), bindingWizardState: app.querySelector("#liveDashboardBindingWizardState"), bindingWizardTitle: app.querySelector("#liveDashboardBindingWizardTitle"), bindingWizardDetail: app.querySelector("#liveDashboardBindingWizardDetail"), bindingWizardAlert: app.querySelector("#liveDashboardBindingWizardAlert"), bindingWizardPrimary: app.querySelector("#liveDashboardBindingWizardPrimary"), bindingWizardCheck: app.querySelector("#liveDashboardBindingWizardCheck"), bindingWizardCancel: app.querySelector("#liveDashboardBindingWizardCancel"),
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
  refs.reconnect.addEventListener("click", () => reconnectLiveDashboardBinding());
  refs.openSession.addEventListener("click", () => openLiveDashboardSourceSession());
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
  refs.sourceRoom.addEventListener("change", () => {
    liveDashboardSourceDraft.roomName = refs.sourceRoom.value;
    liveDashboardSourceDraft.accountName = "";
    renderLiveDashboardSourceConfig();
  });
  refs.sourceAccount.addEventListener("change", () => { liveDashboardSourceDraft.accountName = refs.sourceAccount.value; renderLiveDashboardSourceConfig(); });
  refs.sourceSessionSelect.addEventListener("change", () => { liveDashboardSourceDraft.sessionContainerId = refs.sourceSessionSelect.value; renderLiveDashboardSourceConfig(); });
  refs.sourceSessionLabel.addEventListener("input", () => { liveDashboardSourceDraft.sessionLabel = refs.sourceSessionLabel.value; });
  refs.sourceDelete.addEventListener("click", () => deleteLiveDashboardSource());
  refs.sourceUnbind.addEventListener("click", () => unbindLiveDashboardSource());
  refs.sourceCreateSession.addEventListener("click", () => createLiveDashboardSourceSession());
  refs.bindingWizardPrimary.addEventListener("click", () => runLiveDashboardBindingWizardPrimaryAction());
  refs.bindingWizardCheck.addEventListener("click", () => refreshLiveDashboardBindingWizard({ manual: true }));
  refs.bindingWizardCancel.addEventListener("click", () => cancelLiveDashboardBindingWizard());
  document.addEventListener("visibilitychange", () => {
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
    })
    .sort((left, right) => left.slotIndex - right.slotIndex || left.name.localeCompare(right.name, "zh-Hans-CN"));
}

function liveDashboardAccountOptionsForRoom(roomName = "", historicalAccountName = "") {
  const normalizedRoomName = String(roomName || "").trim();
  const room = liveDashboardBindingState.rooms.find(
    (candidate) => candidate.name === normalizedRoomName
  );
  const accountNames = Array.isArray(room?.accountNames)
    ? [...room.accountNames]
    : [];
  const historical = String(historicalAccountName || "").trim();
  if (historical && !accountNames.includes(historical)) accountNames.push(historical);
  return accountNames;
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
    (item) => item.sourceType === expectedSourceType && item.roomName === executor.roomName && item.accountName === executor.accountName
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
        source.roomName === executor.roomName &&
        source.accountName === executor.accountName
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
  const roomName = String(source.roomName || "").trim();
  const accountName = String(source.accountName || "").trim();
  return [roomName || "未命名直播间", accountName || "未选账号"].join(" · ");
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
  if (!source?.id) return "平台 + 直播间 + 账号";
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

function liveDashboardConnectionRooms(sources = []) {
  const groups = new Map();
  sources.forEach((source) => {
    const roomName = liveDashboardRoomName(source);
    const group = groups.get(roomName) || { roomName, sources: [] };
    group.sources.push(source);
    groups.set(roomName, group);
  });
  const selectedRoomName = liveDashboardRoomName(selectedLiveDashboardDataSource());
  const currentPageRoomName = liveDashboardRoomName(
    sources.find((source) => isSelectedLiveDashboardPageConnected(source))
  );
  const roomRank = (roomName) => {
    if (roomName === selectedRoomName) return 0;
    if (roomName === currentPageRoomName) return 1;
    return 2;
  };
  return Array.from(groups.values())
    .map((group) => ({
      ...group,
      sources: group.sources.sort((left, right) => {
        const rankDifference = liveDashboardConnectionSortRank(left) - liveDashboardConnectionSortRank(right);
        if (rankDifference) return rankDifference;
        return liveDashboardSourceTypeLabel(left.sourceType)
          .localeCompare(liveDashboardSourceTypeLabel(right.sourceType), "zh-CN") ||
          String(left.accountName || "").localeCompare(String(right.accountName || ""), "zh-CN");
      }),
    }))
    .sort((left, right) =>
      roomRank(left.roomName) - roomRank(right.roomName) || left.roomName.localeCompare(right.roomName, "zh-CN")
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
  name.textContent = pinned
    ? liveDashboardRoomName(source)
    : [liveDashboardSourceTypeLabel(source.sourceType), source.accountName || "未选账号"].join(" · ");

  const meta = document.createElement("span");
  meta.className = "connection-tab-meta";
  const dot = document.createElement("i");
  dot.className = "connection-dot " + state.tone;
  const label = document.createElement("span");
  label.textContent = pinned
    ? [liveDashboardSourceTypeLabel(source.sourceType), source.accountName || "未选账号", state.label].join(" · ")
    : state.label;
  meta.append(dot, label);
  button.append(name, meta);
  button.addEventListener("click", () => {
    liveDashboardBindingState.selectedSourceId = source.id;
    liveDashboardBindingState.selectedManualDataSheetId = "";
    liveDashboardBindingState.expandedRoomNames.add(liveDashboardRoomName(source));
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
  return (
    sources.find((source) => source.id === liveDashboardBindingState.selectedSourceId) ||
    currentLiveDashboardDataSource() ||
    sources.find((source) => source.sourceType === "compass") ||
    sources[0] ||
    null
  );
}

function liveDashboardExecutorForSource(source = {}) {
  if (!source?.sourceType) return null;
  const profileId = liveDashboardProfileIdForSource(source);
  return (
    liveDashboardBindingState.executors.find(
      (executor) =>
        executor.profileId === profileId &&
        executor.roomName === source.roomName &&
        executor.accountName === source.accountName
    ) || null
  );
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
  };
}

function selectedLiveDashboardManualDataSheet() {
  const selectedId = Number(liveDashboardBindingState.selectedManualDataSheetId);
  return liveDashboardBindingState.manualDataSheets.find((sheet) => Number(sheet.id) === selectedId) || null;
}

function liveDashboardDataSheetText(sheet = {}) {
  const dateLabel = relativeLiveDashboardScheduleDate(sheet.businessDate);
  const timeLabel = formatLiveDashboardScheduleMinute(sheet.startMinute) + " - " +
    formatLiveDashboardScheduleMinute(sheet.endMinute, { end: true });
  return [dateLabel, timeLabel, sheet.hostName || "未安排主播", sheet.status || "pending"].filter(Boolean).join(" · ");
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
  const value = String(status || "idle");
  const labels = {
    waiting_end: ["等待本段结束", ""],
    scheduled: ["等待自动上传", ""],
    due_now: ["即将上传", "warn"],
    retrying: ["自动重试中", "warn"],
    preparing_snapshot: ["正在准备快照", "warn"],
    waiting_snapshot: ["等待页面数据", "warn"],
    submitting: ["正在上传", "warn"],
    submitted: ["上传成功", "good"],
    protected: ["已人工确认", "good"],
    attention: ["需要人工处理", "bad"],
    failed: ["上传失败", "bad"],
    unready: ["页面尚未就绪", "bad"],
    unbound: ["尚未绑定", "bad"],
    idle: ["暂无待上传数据单", ""],
  };
  return labels[value] || ["等待自动上传", ""];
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
  if (["failed", "attention", "waiting_snapshot"].includes(String(latest.status || latest.phase))) {
    return `最近结果：${target} ${label}；可点击“立即重试”。`;
  }
  return `最近结果：${target} ${label}${time ? ` · ${liveDashboardDrawerTime(time)}` : ""}`;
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
  refs.autoUploadBadge.textContent = label;
  refs.autoUploadBadge.className = `auto-upload-badge${tone ? ` ${tone}` : ""}`;
  refs.autoUploadDelay.value = String(Math.max(0, Math.min(15, Number(policy.delayMinutes) || 0)));
  const isSubmitting = ["submitting", "preparing_snapshot"].includes(String(current?.status || ""));
  const canManage = Boolean(executor?.id && connected && !isSubmitting);
  refs.autoUploadDelay.disabled = !canManage;
  refs.autoUploadTarget.textContent = !source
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
  liveDashboardAutoUploadRefreshTimer = setInterval(() => {
    loadLiveDashboardBinding().catch(() => {});
  }, LIVE_DASHBOARD_AUTO_UPLOAD_REFRESH_INTERVAL_MS);
}

function liveDashboardSubmissionMessage(dataSheet = null) {
  const refs = liveDashboardDrawer?.refs;
  if (!refs?.submissionStatus || !refs?.submit) return;
  const source = selectedLiveDashboardDataSource();
  const connected = isSelectedLiveDashboardPageConnected(source);
  const submission = connected ? liveDashboardBindingState.submission || {} : {};
  const submissionMatchesTarget = Boolean(
    dataSheet && Number(submission.sheetId) === Number(dataSheet.id)
  );
  const targetStatus = submissionMatchesTarget ? submission.status : "";
  const targetText = dataSheet ? liveDashboardDataSheetText(dataSheet) : "";
  const showMessage = (message) => {
    refs.submissionStatus.textContent = message;
  };
  const canSubmit = Boolean(["compass", "qianchuan"].includes(source?.sourceType) && connected && dataSheet);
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
    showMessage(targetText + " 已提交；需要更新时可再次覆盖。");
    refs.submit.textContent = "再次覆盖";
    refs.submit.disabled = false;
    return;
  }
  if (targetStatus === "failed") {
    refs.submissionStatus.classList.add("bad");
    showMessage(submission.errorMessage || "本场提交失败，可重试。");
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
  const { roomName, accountName } = liveDashboardScheduleScope();
  refs.scheduleList.textContent = "";
  if (!roomName || !accountName) {
    refs.scheduleList.className = "schedule-list";
    const empty = document.createElement("div");
    empty.className = "schedule-current-empty";
    empty.textContent = "请选择连接";
    refs.scheduleList.appendChild(empty);
    liveDashboardSubmissionMessage(null);
    return;
  }
  const matches = liveDashboardBindingState.schedules.filter(
    (entry) => entry.roomName === roomName && entry.accountName === accountName
  );
  const scheduleModel = globalThis.LiveDashboardSubmission;
  const now = new Date();
  const current = scheduleModel?.currentSchedule
    ? scheduleModel.currentSchedule(matches, { roomName, accountName }, now)
    : null;
  const next = scheduleModel?.nextSchedule
    ? scheduleModel.nextSchedule(matches, { roomName, accountName }, now)
    : null;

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
    hint.textContent = "下一场：" + liveDashboardScheduleText(next) + " · " + (next.hostNames.filter(Boolean).join(" / ") || "未安排主播");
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

  const rooms = liveDashboardConnectionRooms(sources);
  const listLabel = document.createElement("div");
  listLabel.className = "connection-group";
  listLabel.textContent = "直播间（" + rooms.length + "）";
  refs.connectionList.appendChild(listLabel);

  rooms.forEach((room) => {
    const expanded = liveDashboardBindingState.expandedRoomNames.has(room.roomName);
    const roomButton = document.createElement("button");
    roomButton.type = "button";
    roomButton.className = "connection-room";
    roomButton.setAttribute("aria-expanded", String(expanded));
    roomButton.setAttribute("aria-label", room.roomName + "，" + room.sources.length + " 条数据连接");
    roomButton.title = room.roomName + " · " + room.sources.length + " 条数据连接";

    const name = document.createElement("span");
    name.className = "connection-room-name";
    name.textContent = room.roomName;
    const count = document.createElement("span");
    count.className = "connection-room-count";
    count.textContent = String(room.sources.length);
    const toggle = document.createElement("span");
    toggle.className = "connection-room-toggle";
    toggle.setAttribute("aria-hidden", "true");
    toggle.textContent = expanded ? "⌄" : "›";
    roomButton.append(name, count, toggle);
    roomButton.addEventListener("click", () => {
      if (liveDashboardBindingState.expandedRoomNames.has(room.roomName)) {
        liveDashboardBindingState.expandedRoomNames.delete(room.roomName);
      } else {
        liveDashboardBindingState.expandedRoomNames.add(room.roomName);
      }
      renderLiveDashboardConnectionList();
    });
    refs.connectionList.appendChild(roomButton);

    if (!expanded) return;
    const items = document.createElement("div");
    items.className = "connection-room-items";
    const roomSources = room.sources.filter((source) => source.id !== currentPageSource?.id);
    if (!roomSources.length) {
      const copy = document.createElement("div");
      copy.className = "connection-room-empty";
      copy.textContent = "当前页已置顶";
      items.appendChild(copy);
    } else {
      roomSources.forEach((source) => items.appendChild(liveDashboardConnectionButton(source)));
    }
    refs.connectionList.appendChild(items);
  });
}

function renderLiveDashboardBinding() {
  const drawer = liveDashboardDrawer;
  if (!drawer?.refs) return;
  const { refs } = drawer;
  const selected = selectedLiveDashboardDataSource();
  const unbound = selected?.bindingStatus === "unbound";
  const isCurrentSession = isCurrentLiveDashboardConnection(selected);
  refs.browserSession.textContent = liveDashboardCurrentBrowserSessionMeta();
  const connected = isSelectedLiveDashboardPageConnected(selected);
  const currentPageType = liveDashboardPageSourceType();
  const samePlatform = Boolean(selected && selected.sourceType === currentPageType);
  renderLiveDashboardConnectionList();
  renderLiveDashboardAutoUpload();
  refs.editSource.hidden = !selected;
  if (liveDashboardBindingState.error) {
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
  if (!selected) {
    refs.sourceType.textContent = "数据连接";
    refs.title.textContent = "未选择连接";
    refs.connectionMeta.textContent = "平台 + 直播间 + 账号";
    refs.status.textContent = "待绑定";
    refs.status.className = "status";
    refs.reconnect.hidden = true;
    refs.openSession.hidden = true;
    refs.connectionOverviewTitle.textContent = "添加数据连接";
    refs.connectionOverviewCopy.textContent = "从左下角添加平台、直播间和账号，再把当前页面连接到对应账号会话。";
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
  refs.openSession.textContent = "打开会话";
  refs.openSession.hidden = unbound || isCurrentSession || !selected.sessionContainerId;
  refs.reconnect.hidden = !samePlatform || (!unbound && !isCurrentSession);
  refs.reconnect.textContent = unbound ? "连接当前页" : "更新网址";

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
  return (
    String(scope.sourceType || "") === String(liveDashboardSourceDraft.sourceType || "") &&
    String(scope.roomName || "") === String(liveDashboardSourceDraft.roomName || "") &&
    String(scope.accountName || "") === String(liveDashboardSourceDraft.accountName || "")
  );
}

function liveDashboardBindingWizardPersistable() {
  if (!liveDashboardBindingWizardIsActive()) return null;
  return {
    containerId: liveDashboardBindingWizard.containerId,
    sessionLabel: liveDashboardBindingWizard.sessionLabel,
    sourceType: liveDashboardBindingWizard.sourceType,
    roomName: liveDashboardBindingWizard.roomName,
    accountName: liveDashboardBindingWizard.accountName,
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
    liveDashboardBindingWizard.accountName,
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
    const reservationToken = String(response.data?.bindingIntent?.reservationToken || "").trim();
    if (reservationToken && reservationToken !== liveDashboardBindingWizard.reservationToken) {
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
  const roomName = String(refs.sourceRoom.value || "").trim();
  const accountName = String(refs.sourceAccount.value || "").trim();
  const sessionMode = liveDashboardSourceDraft.sessionMode;
  if (!roomName || !accountName) {
    refs.sourceConfigStatus.textContent = "请先选择直播间和账号。";
    return;
  }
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
      payload: { sourceType, roomName, accountName },
    });
    const source = reservation.data?.source;
    if (!source?.id) throw new Error("待绑定数据连接创建失败");
    const reservationToken = String(source.reservationToken || "").trim();
    if (!reservationToken) throw new Error("待绑定数据连接缺少预留凭据，请重新创建会话");
    if (source.bindingStatus === "bound") {
      throw new Error("该数据连接已绑定账号会话，请在所属会话中更新页面网址");
    }
    const sourceLabel = liveDashboardSourceLabel({ roomName, accountName });
    const platformLabel = sourceType === "qianchuan" ? "千川" : sourceType === "shop" ? "抖店" : "罗盘";
    let containerId = "";
    let sessionLabel = "";
    if (sessionMode === "existing") {
      containerId = selectedSession.id;
      sessionLabel = selectedSession.label || "所选账号会话";
    } else {
      const defaultLabel = [roomName, accountName, platformLabel].join(" · ");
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
        payload: { containerId, site: sourceType, sourceType, roomName, accountName, reservationToken },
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
      sourceType,
      roomName,
      accountName,
      reservationToken,
    });
    if (pairingError) throw pairingError;
  } catch (error) {
    refs.sourceConfigStatus.textContent = error.message || "打开账号会话失败";
  } finally {
    refs.sourceCreateSession.disabled = false;
  }
}

async function unbindLiveDashboardSource() {
  const refs = liveDashboardDrawer?.refs;
  const source = selectedLiveDashboardDataSource();
  if (!refs || !source?.id) return;
  refs.sourceUnbind.disabled = true;
  try {
    const response = await sendRuntimeMessage({
      type: "BROWSER_SESSION_CONNECTION_UNBIND",
      payload: { sourceId: source.id },
    });
    liveDashboardBindingState.selectedSourceId = response.data?.source?.id || source.id;
    await loadLiveDashboardBinding();
    liveDashboardSourceDraft = {
      ...liveDashboardSourceDraft,
      bindingStatus: "unbound",
      sessionMode: "current",
      sessionContainerId: "",
      sessionLabel: "",
    };
    renderLiveDashboardSourceConfig();
  } catch (error) {
    refs.sourceConfigStatus.textContent = error.message || "解除绑定失败";
  } finally {
    refs.sourceUnbind.disabled = false;
  }
}

async function deleteLiveDashboardSource() {
  const refs = liveDashboardDrawer?.refs;
  const source = selectedLiveDashboardDataSource();
  if (!refs || !source?.id) return;
  const label = [
    liveDashboardSourceTypeLabel(source.sourceType),
    source.roomName,
    source.accountName,
  ].filter(Boolean).join(" · ");
  const confirmed = globalThis.confirm(
    "确定删除“" + label + "”数据连接吗？\n删除后需重新添加并绑定，已有业务数据不会被删除。"
  );
  if (!confirmed) return;
  refs.sourceDelete.disabled = true;
  refs.sourceConfigStatus.textContent = "正在删除数据连接…";
  try {
    await sendRuntimeMessage({
      type: "BROWSER_SESSION_CONNECTION_DELETE",
      payload: { sourceId: source.id },
    });
    liveDashboardBindingState.selectedSourceId = "";
    liveDashboardBindingState.selectedManualDataSheetId = "";
    liveDashboardSourceDraft = {};
    await loadLiveDashboardBinding();
    liveDashboardDrawer.setView("data");
  } catch (error) {
    refs.sourceConfigStatus.textContent = error.message || "删除连接失败";
  } finally {
    refs.sourceDelete.disabled = false;
  }
}

function renderLiveDashboardSourceConfig() {
  const refs = liveDashboardDrawer?.refs;
  if (!refs) return;
  const sourceType = liveDashboardSourceDraft.sourceType;
  const isBound = liveDashboardSourceDraft.bindingStatus === "bound";
  const sessionMode = liveDashboardSourceDraft.sessionMode || "current";
  const hasConnectionScope = Boolean(
    String(liveDashboardSourceDraft.roomName || "").trim() &&
      String(liveDashboardSourceDraft.accountName || "").trim()
  );
  const platformLabel = liveDashboardSourceTypeLabel(sourceType);
  const matchesCurrentPage = liveDashboardPageMatchesDraft(sourceType);
  const selectedSource = selectedLiveDashboardDataSource();
  refs.configTitle.textContent = liveDashboardSourceDraft.id ? "编辑数据连接" : "添加数据连接";
  [
    [refs.sourceTypeCompass, "compass"],
    [refs.sourceTypeQianchuan, "qianchuan"],
  ].forEach(([button, value]) => {
    const active = sourceType === value;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
    button.disabled = isBound;
  });
  setLiveDashboardBindingOptions(
    refs.sourceRoom,
    liveDashboardBindingState.rooms.map((room) => ({
      value: room.name,
      label: room.slotIndex ? room.name + "（直播间 " + room.slotIndex + "）" : room.name,
    })),
    liveDashboardSourceDraft.roomName,
    liveDashboardBindingState.rooms.length ? "请选择直播间" : "未读取到系统直播间"
  );
  refs.sourceRoom.disabled = isBound;
  const historicalAccountName =
    selectedSource?.roomName === liveDashboardSourceDraft.roomName
      ? selectedSource.accountName
      : "";
  const accountNames = liveDashboardAccountOptionsForRoom(
    liveDashboardSourceDraft.roomName,
    historicalAccountName
  );
  const selectedAccountName = accountNames.includes(liveDashboardSourceDraft.accountName)
    ? liveDashboardSourceDraft.accountName
    : accountNames[0] || "";
  liveDashboardSourceDraft.accountName = selectedAccountName;
  setLiveDashboardBindingOptions(
    refs.sourceAccount,
    accountNames.map((accountName) => ({ value: accountName, label: accountName })),
    selectedAccountName,
    liveDashboardSourceDraft.roomName
      ? "该直播间尚未配置账号"
      : "请先选择直播间"
  );
  refs.sourceAccount.disabled = isBound || !accountNames.length;
  const boundSessionLabel = String(
    liveDashboardSourceDraft.sessionLabel ||
      (selectedSource?.sessionContainer?.mode === "shared" ? "默认浏览器" : "")
  ).trim() || "独立账号会话";
  refs.sourceBoundSession.hidden = !isBound;
  refs.sourceBoundSessionName.textContent = boundSessionLabel;
  refs.sourceBoundSessionCopy.textContent = "此连接的页面只能在“" + boundSessionLabel + "”中打开、更新和提交。";
  refs.sourceSessionModeField.hidden = isBound;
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
  refs.sourceExistingSessionField.hidden = isBound || sessionMode !== "existing";
  refs.sourceNewSessionField.hidden = isBound || sessionMode !== "new";
  refs.sourceCreateSession.hidden = isBound || sessionMode === "current" || sessionMode === "bound";
  refs.sourceCreateSession.textContent = sessionMode === "existing"
    ? "预留连接并打开会话"
    : "创建会话并预留连接";
  refs.sourceCreateSession.disabled =
    !hasConnectionScope ||
    (sessionMode === "existing" && !liveDashboardSourceDraft.sessionContainerId);
  refs.sourceSave.hidden = isBound || sessionMode !== "current";
  refs.sourceSave.textContent = "连接当前页";
  refs.sourceSave.disabled = !matchesCurrentPage || !hasConnectionScope;
  refs.sourceDelete.hidden = !liveDashboardSourceDraft.id;
  refs.sourceUnbind.hidden = !isBound || !isCurrentLiveDashboardConnection(selectedSource);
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
  refs.sourceConfigStatus.textContent = isBound
    ? "当前已绑定到“" + boundSessionLabel + "”。要更换会话，请先在该会话窗口解除绑定。"
    : hasConnectionScope
      ? "创建会话时会立即生成一条“待绑定”数据连接，登录后再连接当前页。"
      : "请先选择直播间和账号，系统才能创建对应的数据连接。";
  renderLiveDashboardBindingWizard();
}

function openLiveDashboardSourceConfig({ source = null, isNew = false } = {}) {
  const selected = isNew ? null : source || selectedLiveDashboardDataSource();
  const executor = liveDashboardExecutorForSource(selected);
  liveDashboardSourceDraft = {
    id: selected?.id || "",
    sourceType: selected?.sourceType || liveDashboardPageSourceType() || "compass",
    roomName: selected?.roomName || "",
    accountName: selected?.accountName || "",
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
  const selectedSourceId = liveDashboardBindingState.selectedSourceId;
  const expandedRoomNames = new Set(liveDashboardBindingState.expandedRoomNames || []);
  const connectionGroupsInitialized = Boolean(liveDashboardBindingState.connectionGroupsInitialized);
  const previousSourceIds = new Set(
    (Array.isArray(liveDashboardBindingState.sources) ? liveDashboardBindingState.sources : [])
      .map((source) => source.id)
      .filter(Boolean)
  );
  try {
    const [response, sourceResponse, scheduleResponse, launcherResponse] = await Promise.all([
      sendRuntimeMessage({ type: "EXECUTOR_STATUS" }),
      sendRuntimeMessage({ type: "LIVE_DASHBOARD_SOURCES_GET" }),
      sendRuntimeMessage({ type: "LIVE_DASHBOARD_SCHEDULES_GET" }),
      sendRuntimeMessage({ type: "BROWSER_SESSION_LAUNCHER_STATUS" }).catch(() => ({ data: { available: false, context: {}, containers: [] } })),
    ]);
    const executors = Array.isArray(response.captureLabExecutors) ? response.captureLabExecutors : [];
    const sources = Array.isArray(sourceResponse.data) ? sourceResponse.data : [];
    const launcher = launcherResponse?.data || { available: false, context: {}, containers: [] };
    const currentExecutor = executors.find(isCurrentLiveDashboardExecutor) || null;
    const sourceType = liveDashboardPageSourceType();
    const currentSessionId = String(launcher.context?.containerId || "").trim();
    const currentSource = currentExecutor
      ? sources.find(
          (source) =>
            source.sourceType === sourceType &&
            source.roomName === currentExecutor.roomName &&
            source.accountName === currentExecutor.accountName
        ) || null
      : sources.find(
          (source) =>
            source.sourceType === sourceType &&
            source.bindingStatus !== "unbound" &&
            source.sessionContainerId === currentSessionId
        ) || null;
    const nextSelectedSourceId = sources.some((source) => source.id === selectedSourceId)
      ? selectedSourceId
      : currentSource?.id || sources.find((source) => source.sourceType === sourceType)?.id || sources[0]?.id || "";
    const selectedSource = sources.find((source) => source.id === nextSelectedSourceId) || null;
    if (
      (!connectionGroupsInitialized || !previousSourceIds.has(nextSelectedSourceId)) &&
      selectedSource?.roomName
    ) {
      expandedRoomNames.add(liveDashboardRoomName(selectedSource));
    }
    const selectedExecutor = selectedSource
      ? executors.find(
          (executor) =>
            executor.profileId === liveDashboardProfileIdForSource(selectedSource) &&
            executor.roomName === selectedSource.roomName &&
            executor.accountName === selectedSource.accountName
        ) || null
      : null;
    const [submissionResponse, dataSheetResponse] = await Promise.all([
      selectedExecutor
        ? sendRuntimeMessage({
            type: "LIVE_DASHBOARD_SUBMISSION_GET",
            payload: { executorInstanceId: selectedExecutor.id },
          })
        : null,
      selectedExecutor
        ? sendRuntimeMessage({
            type: "LIVE_DASHBOARD_DATA_SHEETS_GET",
            payload: {
              profileId: selectedExecutor.profileId,
              roomName: selectedExecutor.roomName,
              accountName: selectedExecutor.accountName,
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
    liveDashboardBindingState = {
      rooms: normalizeLiveDashboardBindingRooms(response.scheduleRooms),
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
      expandedRoomNames,
      connectionGroupsInitialized: true,
      error: "",
    };
  } catch (error) {
    liveDashboardBindingState = {
      ...liveDashboardBindingState,
      error: error.message || "无法读取数据连接状态",
    };
  }
  renderLiveDashboardBinding();
}

async function saveLiveDashboardSourceConfig() {
  const refs = liveDashboardDrawer?.refs;
  if (!refs) return;
  const roomName = String(refs.sourceRoom.value || "").trim();
  const accountName = String(refs.sourceAccount.value || "").trim();
  const sourceType = liveDashboardSourceDraft.sourceType;
  if (!roomName || !accountName) {
    refs.sourceConfigStatus.textContent = "请选择直播间和账号后再保存。";
    return;
  }
  if (!liveDashboardPageMatchesDraft(sourceType)) {
    refs.sourceConfigStatus.textContent = "请先打开“" + liveDashboardSourceTypeLabel(sourceType) + "”页面，再连接当前页。";
    return;
  }
  const snapshot = sourceType === "shop" ? null : captureContextSnapshot({ roomName, accountName, pageUrl: location.href });
  const accountUnverified = Boolean(snapshot && !snapshot.scope.accountMatched);
  refs.sourceSave.disabled = true;
  try {
    const sourceResponse = await sendRuntimeMessage({
      type: "LIVE_DASHBOARD_SOURCE_SAVE",
      payload: { id: liveDashboardSourceDraft.id, sourceType, tags: [], roomName, accountName, pageUrl: location.href },
    });
    const savedSource = sourceResponse.data?.source || { id: liveDashboardSourceDraft.id, sourceType, roomName, accountName };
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
          tabs: [sourceType === "qianchuan" ? "qianchuan_dashboard_structured" : "live_dashboard_structured"],
          followMode: "auto",
          scheduleMode: "half_hourly",
          scheduleMinute: 30,
        },
      });
    }
    liveDashboardBindingState.selectedSourceId = savedSource.id || "";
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
        ? { id: source.id, sourceType: source.sourceType, tags: [], roomName: source.roomName, accountName: source.accountName, pageUrl: location.href }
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
}function currentLiveDashboardBridge() {
  if (isQianchuanDashboardPage()) {
    return {
      bridge: globalThis.QianchuanDashboardBridge,
      read: "readQianchuanDashboardSnapshot",
      shouldPublish: "shouldPublishQianchuanDashboardSnapshot",
    };
  }
  if (isCompassLiveDashboardPage()) {
    return {
      bridge: globalThis.LiveDashboardBridge,
      read: "readLiveDashboardSnapshot",
      shouldPublish: "shouldPublishLiveDashboardSnapshot",
    };
  }
  return null;
}

async function syncLiveDashboardState() {
  const adapter = currentLiveDashboardBridge();
  if (!adapter?.bridge?.[adapter.read]) return null;
  const dataScope = liveDashboardDataScope();
  if (!dataScope.matched) {
    liveDashboardBridgeSnapshot = null;
    renderLiveDashboardDrawer(null, { status: "error", error: dataScope.message });
    return { ok: true, data: { matched: false, matchStatus: "page_unmatched", lastUploadError: dataScope.message } };
  }
  const snapshot = adapter.bridge[adapter.read](document, {
    pageUrl: location.href,
    capturedAt: new Date().toISOString(),
  });
  const changed =
    !liveDashboardBridgeSnapshot ||
    !adapter.bridge[adapter.shouldPublish] ||
    adapter.bridge[adapter.shouldPublish](liveDashboardBridgeSnapshot, snapshot);
  liveDashboardBridgeSnapshot = snapshot;
  renderLiveDashboardDrawer(snapshot, { status: "reading" });
  try {
    const response = await sendRuntimeMessage({
      type: "LIVE_DASHBOARD_STATE_SYNC",
      payload: {
        ...snapshot,
        pageTitle: document.title,
        changed,
      },
    });
    const bridgeState = response?.data || {};
    if (bridgeState.matched === false) {
      liveDashboardBridgeSnapshot = null;
      renderLiveDashboardDrawer(null, { status: "error", error: bridgeState.lastUploadError || "当前页面未匹配数据连接，未读取字段。" });
      return response;
    }
    renderLiveDashboardDrawer(snapshot, {
      status: bridgeState.lastUploadStatus === "failed" ? "error" : "success",
      error: bridgeState.lastUploadError || "",
    });
    return response;
  } catch (error) {
    renderLiveDashboardDrawer(snapshot, {
      status: "error",
      error: error.message || "直播大屏同步失败",
    });
    throw error;
  }
}

function scheduleLiveDashboardStateSync() {
  if (liveDashboardBridgeDebounce) clearTimeout(liveDashboardBridgeDebounce);
  liveDashboardBridgeDebounce = setTimeout(() => {
    liveDashboardBridgeDebounce = null;
    syncLiveDashboardState().catch(() => {});
  }, LIVE_DASHBOARD_BRIDGE_DEBOUNCE_MS);
}

async function prepareLiveDashboardFinalSnapshot({ attempts = 20, intervalMs = 500 } = {}) {
  const adapter = currentLiveDashboardBridge();
  if (!adapter) throw new Error("当前页面不是可采集的数据大屏");

  if (isQianchuanDashboardPage()) {
    await enterDashboardFullscreen();
  }

  let previousFingerprint = "";
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    await syncLiveDashboardState();
    const snapshot = liveDashboardBridgeSnapshot;
    const metricCount = Object.keys(snapshot?.metrics || {}).length;
    const complete = isQianchuanDashboardPage()
      ? snapshot?.completeness?.readyForStructuredImport === true
      : metricCount > 0;
    const fingerprint = String(snapshot?.contentFingerprint || "");
    if (complete && fingerprint && fingerprint === previousFingerprint) {
      return snapshot;
    }
    previousFingerprint = complete ? fingerprint : "";
    await wait(intervalMs);
  }

  if (isQianchuanDashboardPage()) {
    const present = Number(liveDashboardBridgeSnapshot?.completeness?.requiredPresent) || 0;
    throw new Error(`千川业务全屏数据尚未稳定（${present}/36），稍后自动重试`);
  }
  throw new Error("抖音罗盘刷新后的数据尚未稳定，稍后自动重试");
}

function setupLiveDashboardStateSync() {
  if (!isManagedDataConnectionPage()) return;
  ensureLiveDashboardDrawer();
  loadLiveDashboardBinding().catch(() => {});
  if (!currentLiveDashboardBridge()) return;
  syncLiveDashboardState().catch(() => {});
  document.addEventListener(LIVE_DASHBOARD_BASE_INFO_EVENT, scheduleLiveDashboardStateSync);
  document.addEventListener(QIANCHUAN_DASHBOARD_NETWORK_EVENT, scheduleLiveDashboardStateSync);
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
  window.addEventListener(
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

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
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

  if (message?.type === "COLLECTOR_TASK_PING") {
    sendResponse({
      ok: true,
      pageUrl: location.href,
      pageTitle: document.title,
      isBuyinPage: isBuyinPage(),
      isCompassCompetitorRankPage: isCompassCompetitorRankPage(),
      isLoginPage: isBuyinLoginPage() || isCompassLoginPage(),
      isAccessDenied: isBuyinAccessDenied(),
      isWorkbenchMismatch: isBuyinWorkbenchMismatch(),
    });
    return true;
  }

  if (message?.type === "COLLECTOR_SESSION_CATEGORY_EVIDENCE") {
    Promise.resolve()
      .then(async () => {
        if (isBuyinPage()) return { kind: "catalog", catalogSnapshot: await collectBuyinCategoryCatalog() };
        if (isCompassCompetitorRankPage()) return { kind: "capability", capabilitySnapshot: await collectCompassCategoryCapability() };
        throw new Error("当前页面不是同行会话类目确认页");
      })
      .then((data) => sendResponse({ ok: true, data }))
      .catch((error) => sendResponse({ ok: false, error: error.message || "类目证据读取失败" }));
    return true;
  }

  if (message?.type === "COLLECT_DOUDIAN_IDENTITY") {
    try {
      sendResponse({ ok: true, ...collectDoudianAccountIdentity() });
    } catch (error) {
      sendResponse({ ok: false, error: error.message || "身份读取失败" });
    }
    return true;
  }

  if (message?.type === "COLLECTOR_TASK_CAPTURE") {
    captureCollectorTask(message.payload || {})
      .then((data) => sendResponse({ ok: true, data }))
      .catch((error) =>
        sendResponse({ ok: false, error: error.message || "同行任务页面采集失败" })
      );
    return true;
  }

  if (message?.type === "COLLECTOR_TASK_OPEN_COMPASS_DETAIL") {
    openCompassCompetitorDetail(collectorTaskTarget(message.payload || {}))
      .then((data) => sendResponse({ ok: true, data }))
      .catch((error) =>
        sendResponse({ ok: false, error: error.message || "无法打开罗盘达人详情" })
      );
    return true;
  }

  if (message?.type === "IDENTITY_LOOKUP_SEARCH_COMPASS") {
    collectCompassIdentityCandidates(message.payload?.accountName)
      .then((candidates) => sendResponse({ ok: true, data: { candidates } }))
      .catch((error) => sendResponse({ ok: false, error: error.message || "无法查询罗盘企业号" }));
    return true;
  }

  if (message?.type === "IDENTITY_LOOKUP_OPEN_COMPASS_CANDIDATE") {
    openCompassIdentityCandidate(message.payload?.rowIndex)
      .then((data) => sendResponse({ ok: true, data }))
      .catch((error) => sendResponse({ ok: false, error: error.message || "无法打开罗盘企业号详情" }));
    return true;
  }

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

  if (message?.type === "BUYIN_COMPETITOR_PING") {
    sendResponse({
      ok: true,
      pageUrl: location.href,
      pageTitle: document.title,
      isBuyinPage: isBuyinPage(),
      isBuyinDarenSquarePage: isBuyinDarenSquarePage(),
      isBuyinDarenProfilePage: isBuyinDarenProfilePage(),
      isLoginPage: isBuyinPage() && isBuyinLoginPage(),
    });
    return true;
  }

  if (message?.type === "BUYIN_COMPETITOR_CAPTURE") {
    captureBuyinCompetitor(message.payload || {})
      .then((result) => sendResponse({ ok: true, data: result }))
      .catch((error) =>
        sendResponse({ ok: false, error: error.message || "同行采集失败" })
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
});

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
  window.setInterval(sendExecutorHeartbeat, HEARTBEAT_INTERVAL_MS);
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
