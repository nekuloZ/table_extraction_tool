const DEFAULT_BASE_URL = "http://159.75.92.235:27890";
const CONTENT_SCRIPT_FILES = ["content-page-state.js", "capture-lab-page-adapter.js", "live-dashboard-page-adapter.js", "competitor-page-message-controller.js", "competitor-category-page-adapter.js", "compass-competitor-page-adapter.js", "buyin-candidate-page-adapter.js", "buyin-search-page-adapter.js", "competitor-profile-url.js", "buyin-profile-page-adapter.js", "buyin-capture-coordinator.js", "sheet-submission-presentation.js", "content-script.js"];
const RUNTIME_MESSAGE_TIMEOUT_MS = 4000;
const CAPTURE_RUN_MESSAGE_TIMEOUT_MS = 120000;
const RECEIVER_MISSING_RE =
  /Receiving end does not exist|Could not establish connection|No tab with id|Extension context invalidated/i;

const baseUrlInput = document.getElementById("baseUrl");
const saveSettingsButton = document.getElementById("saveSettingsButton");
const labExecutorNameInput = document.getElementById("labExecutorName");
const labRoomNameInput = document.getElementById("labRoomName");
const labAccountNameInput = document.getElementById("labAccountName");
const labProfileSelect = document.getElementById("labProfile");
const labScheduleModeSelect = document.getElementById("labScheduleMode");
const labRegisterButton = document.getElementById("labRegisterButton");
const labMaterialOptionsBox = document.getElementById("labMaterialOptions");
const labLiveDashboardNotice = document.getElementById("labLiveDashboardNotice");
const labSetupPanel = document.getElementById("labSetupPanel");
const currentPageDescription = document.getElementById("currentPageDescription");
const currentPageBadge = document.getElementById("currentPageBadge");
const liveDashboardAutoUploadCard = document.getElementById("liveDashboardAutoUploadCard");
const liveDashboardAutoUploadSummary = document.getElementById("liveDashboardAutoUploadSummary");
const liveDashboardAutoUploadBadge = document.getElementById("liveDashboardAutoUploadBadge");
const liveDashboardOpenUploadPanel = document.getElementById("liveDashboardOpenUploadPanel");
const labIncludeAigcInput = document.getElementById("labIncludeAigc");
const statusBox = document.getElementById("status");
const captureLabScheduleBox = document.getElementById("captureLabSchedule");
const imageRetentionDays = document.getElementById("imageRetentionDays");
const imageCleanupStatus = document.getElementById("imageCleanupStatus");
const saveImageCleanupButton = document.getElementById("saveImageCleanupButton");
const runImageCleanupButton = document.getElementById("runImageCleanupButton");
const browserSessionStatusBadge = document.getElementById("browserSessionStatusBadge");
const browserSessionContextBox = document.getElementById("browserSessionContext");
const browserSessionLauncherStatusBox = document.getElementById("browserSessionLauncherStatus");
const browserSessionContainerLabelInput = document.getElementById("browserSessionContainerLabel");
const createBrowserSessionContainerButton = document.getElementById("createBrowserSessionContainerButton");
const browserSessionContainerList = document.getElementById("browserSessionContainerList");
const refreshBrowserSessionButton = document.getElementById("refreshBrowserSessionButton");
const liveCommentStatusBadge = document.getElementById("liveCommentStatusBadge");
const liveCommentBanner = document.getElementById("liveCommentBanner");
const liveCommentOpenButton = document.getElementById("liveCommentOpenButton");
const liveCommentGuide = document.getElementById("liveCommentGuide");
const liveCommentStatusRow = document.getElementById("liveCommentStatusRow");
const liveCommentCountValue = document.getElementById("liveCommentCountValue");
const liveCommentMeta = document.getElementById("liveCommentMeta");
const liveCommentLiveDot = document.getElementById("liveCommentLiveDot");
const liveCommentMetaText = document.getElementById("liveCommentMetaText");
const liveCommentPrimaryButton = document.getElementById("liveCommentPrimaryButton");
const liveCommentExportMdButton = document.getElementById("liveCommentExportMdButton");
const liveCommentExportTxtButton = document.getElementById("liveCommentExportTxtButton");
const liveCommentClearButton = document.getElementById("liveCommentClearButton");
const liveCommentFoot = document.getElementById("liveCommentFoot");
let currentCaptureLabExecutors = [];
let currentCaptureExecutorQueue = { running: false, pending: 0, active: null };
let currentActiveTab = null;
let browserSessionContext = {};
let browserSessionContainers = [];
let browserSessionStatusData = {};
const browserSessionOpenChoices = new Map();
let scheduleRooms = [];
let ownedAccountConnections = [];
let captureProfiles = [
  { id: "qianchuan_material", label: "千川素材页" },
  { id: "qianchuan_dashboard", label: "千川大屏" },
];

function renderCurrentPageContext(tab = currentActiveTab) {
  const profileId = detectProfileIdForUrl(tab?.url || "");
  const pageMeta = {
    qianchuan_material: { label: "千川素材页", badge: "可采集", tone: "good", copy: "可设置每 30 分钟或每小时的素材采集。" },
    qianchuan_dashboard: { label: "巨量千川大屏", badge: "侧栏维护", tone: "warn", copy: "连接、36 项字段和本场提交都在右侧抽屉维护。" },
    compass_live_dashboard: { label: "抖音罗盘直播大屏", badge: "侧栏维护", tone: "warn", copy: "连接、排班匹配和本场提交都在右侧抽屉维护。" },
  }[profileId] || { label: "未支持的页面", badge: "仅设置", tone: "", copy: "打开千川素材页后，可在这里设置页面采集。" };
  if (currentPageDescription) currentPageDescription.textContent = `${pageMeta.label} · ${pageMeta.copy}`;
  if (currentPageBadge) {
    currentPageBadge.className = `badge ${pageMeta.tone}`.trim();
    currentPageBadge.textContent = pageMeta.badge;
  }
}

function setStatus(message, tone = "") {
  statusBox.textContent = message;
  statusBox.className = `status ${tone}`.trim();
}

function formatCacheSize(bytes) {
  const value = Math.max(0, Number(bytes) || 0);
  if (value < 1024 * 1024) return `${Math.round(value / 1024)} KB`;
  return `${(value / (1024 * 1024)).toFixed(value >= 1024 * 1024 * 1024 ? 2 : 0)} MB`;
}

function renderBrowserSessionStatus(data = {}) {
  const context = data.context || {};
  const containers = Array.isArray(data.containers) ? data.containers : [];
  browserSessionContext = context;
  browserSessionContainers = containers;
  browserSessionStatusData = data;
  const available = Boolean(data.available);
  const contextLabel = context.label || "默认浏览器";
  const contextMode = context.mode === "isolated" ? "独立登录环境" : "默认共享浏览器";
  browserSessionStatusBadge.className = `badge ${available ? "good" : "warn"}`;
  browserSessionStatusBadge.textContent = available ? "已连接" : "需安装";
  browserSessionContextBox.textContent = `当前：${contextLabel} · ${contextMode}`;
  const supportsProfileBootstrap = Boolean(data.agent?.capabilities?.profileBootstrap);
  const supportsProfileCacheCleanup = Boolean(data.agent?.capabilities?.profileCacheCleanup);
  browserSessionLauncherStatusBox.textContent = available && supportsProfileBootstrap && supportsProfileCacheCleanup
    ? "独立会话只保存在这台电脑；关闭会话后可清理可再生缓存，登录态会保留。"
    : available && supportsProfileBootstrap
      ? "浏览器会话代理版本过旧，请重新加载插件并运行最新安装包。"
    : available
      ? "浏览器会话代理版本过旧，请重新加载插件并运行最新安装包。"
    : data.errorCode === "browser_session_agent_not_installed"
      ? "请先安装浏览器会话代理，然后刷新此处。"
      : "浏览器会话代理暂不可用，请重新安装后重试。";
  createBrowserSessionContainerButton.disabled = !available || !supportsProfileBootstrap;
  if (!containers.length) {
    browserSessionContainerList.innerHTML = available
      ? '<div class="muted">尚未创建独立账号会话。</div>'
      : "";
    return;
  }

  const renderContainer = (container) => {
    const current = container.id === context.containerId;
    const isolated = container.mode === "isolated";
    const id = escapeHtml(container.id || "");
    const label = escapeHtml(container.label || "未命名会话");
    const modeLabel = isolated ? "独立登录环境" : "系统默认 Chrome";
    const stateLabel = current ? "当前浏览器" : isolated ? "可打开" : "固定";
    const sessionCode = isolated ? String(container.id || "").slice(-6) : "";
    const choices = browserSessionOpenChoices.get(String(container.id || "")) || [];
    const choiceControl = choices.length
      ? [
          `<label class="muted" for="browser-session-source-${id}">选择要打开的数据连接</label>`,
          `<select id="browser-session-source-${id}" data-browser-session-source-id="${id}">`,
          '<option value="">请选择数据连接</option>',
          ...choices.map((item) => `<option value="${escapeHtml(item.id || "")}">${escapeHtml(item.sourceType || "数据连接")} · ${escapeHtml(item.roomName || item.accountName || item.pageUrl || "未命名页面")}</option>`),
          "</select>",
          `<button class="secondary" type="button" data-browser-session-open-selected-id="${id}">打开所选页面</button>`,
        ].join("")
      : "";
    const deleteControl = isolated && !current
      ? `<button class="session-delete" type="button" data-browser-session-delete-id="${id}" data-browser-session-label="${label}">删除会话</button>`
      : current && isolated
        ? '<span class="session-fixed">请从其他会话删除</span>'
        : '<span class="session-fixed">默认会话不可删除</span>';
    const cacheControl = isolated && !current && supportsProfileCacheCleanup
      ? `<button class="secondary" type="button" data-browser-session-clear-cache-id="${id}" data-browser-session-label="${label}">清理缓存</button>`
      : current && isolated
        ? '<span class="session-fixed">关闭后可从其他会话清理缓存</span>'
        : "";
    return [
      `<div class="instance-item session-item ${isolated ? "is-isolated" : "is-shared"}${current ? " is-current" : ""}">`,
      '<div class="instance-head">',
      `<span class="instance-title">${label}</span>`,
      `<span class="badge ${current ? "good" : isolated ? "warn" : ""}">${stateLabel}</span>`,
      "</div>",
      `<div class="instance-meta"><span>${modeLabel}</span><span>${isolated ? `会话 ${sessionCode} · 登录态仅保存在本机` : "连接绑定在页面侧栏"}</span></div>`,
      isolated ? '<div class="session-actions">' : '<div class="session-actions session-actions-fixed">',
      isolated ? `<button class="secondary" type="button" data-browser-session-open-id="${id}">打开会话</button>` : "",
      isolated ? `<button class="secondary" type="button" data-browser-session-rename-id="${id}" data-browser-session-label="${label}">重命名</button>` : "",
      cacheControl,
      deleteControl,
      "</div>",
      choiceControl,
      "</div>",
    ].join("");
  };

  const sharedContainers = containers.filter((container) => container.mode !== "isolated");
  const isolatedContainers = containers.filter((container) => container.mode === "isolated");
  const renderGroup = (title, description, items) =>
    items.length
      ? [
          '<section class="session-group">',
          `<div class="session-group-head"><span>${title}</span><small>${description}</small></div>`,
          items.map(renderContainer).join(""),
          "</section>",
        ].join("")
      : "";
  browserSessionContainerList.innerHTML = [
    renderGroup("默认浏览器", "固定使用当前 Chrome 登录态", sharedContainers),
    renderGroup("独立会话", "仅管理本机登录态", isolatedContainers),
  ].join("");
}

async function loadBrowserSessionStatus() {
  try {
    const result = await sendRuntimeMessage({ type: "BROWSER_SESSION_LAUNCHER_STATUS" });
    renderBrowserSessionStatus(result.data || {});
  } catch (error) {
    renderBrowserSessionStatus({
      available: false,
      errorCode: error?.code || "browser_session_agent_unavailable",
    });
  }
}
function normalizeBaseUrl(value) {
  return String(value || DEFAULT_BASE_URL).replace(/\/+$/, "");
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

function isReceiverMissingError(error) {
  return RECEIVER_MISSING_RE.test(String(error?.message || error || ""));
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

function browserSessionTargetForTab(tab = currentActiveTab) {
  try {
    const url = new URL(String(tab?.url || ""));
    const site = {
      "compass.jinritemai.com": "compass",
      "qianchuan.jinritemai.com": "qianchuan",
      "buyin.jinritemai.com": "buyin",
      "fxg.jinritemai.com": "shop",
    }[url.hostname];
    return site ? { site, url: url.toString() } : { site: "compass" };
  } catch {
    return { site: "compass" };
  }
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
  return Boolean(globalThis.LiveDashboardPageScope?.sameQianchuanDashboardUrl?.(left, right));
}

function sameCompassLiveDashboardUrl(left, right) {
  try {
    const current = new URL(left);
    const target = new URL(right);
    if (current.hostname !== target.hostname || current.pathname !== target.pathname) {
      return false;
    }
    const roomMatched = sameNonEmptySearchParam(current, target, "live_room_id");
    const anchorMatched = sameNonEmptySearchParam(current, target, "anchorId");
    const accountMatched = sameNonEmptySearchParam(current, target, "aavid");
    return roomMatched || (anchorMatched && accountMatched);
  } catch {
    return false;
  }
}

function sameCaptureTargetUrl(profileId, left, right) {
  if (!left || !right) return false;
  if (profileId === "qianchuan_material") return sameQianchuanTaskUrl(left, right);
  if (profileId === "qianchuan_dashboard") return sameQianchuanDashboardUrl(left, right);
  if (profileId === "compass_live_dashboard") return sameCompassLiveDashboardUrl(left, right);
  return left === right;
}

function profileLabel(profileId) {
  return captureProfiles.find((profile) => profile.id === profileId)?.label || "采集页面";
}

function isScreenshotProfile(profileId = selectedProfileId()) {
  return profileId === "qianchuan_dashboard" || profileId === "compass_live_dashboard";
}

function isAutoFollowProfile(profileId = selectedProfileId()) {
  return isScreenshotProfile(profileId);
}

function profileDefaultUrl(profileId) {
  if (profileId === "qianchuan_dashboard") return "https://qianchuan.jinritemai.com/board-next";
  if (profileId === "compass_live_dashboard") return "https://compass.jinritemai.com/screen/live/talent";
  return "https://qianchuan.jinritemai.com/uni-prom/detail";
}

function selectedProfileId() {
  return labProfileSelect.value || "qianchuan_material";
}

function isSupportedCaptureUrl(value, profileId = selectedProfileId()) {
  if (profileId === "qianchuan_material") return isQianchuanCaptureUrl(value);
  if (profileId === "qianchuan_dashboard") return isQianchuanDashboardUrl(value);
  if (profileId === "compass_live_dashboard") return isCompassLiveDashboardUrl(value);
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function detectProfileIdForUrl(value) {
  if (isQianchuanCaptureUrl(value)) return "qianchuan_material";
  if (isQianchuanDashboardUrl(value)) return "qianchuan_dashboard";
  if (isCompassLiveDashboardUrl(value)) return "compass_live_dashboard";
  return "";
}

function hasCaptureProfile(profileId) {
  return captureProfiles.some((profile) => profile.id === profileId);
}

function syncProfileFromCurrentTab(tab = currentActiveTab) {
  const detectedProfileId = detectProfileIdForUrl(tab?.url || "");
  if (!detectedProfileId || !hasCaptureProfile(detectedProfileId)) return "";
  labProfileSelect.value = detectedProfileId;
  return detectedProfileId;
}

function selectedProfileTabs(profileId = selectedProfileId()) {
  if (profileId === "qianchuan_dashboard") return ["dashboard_screenshot"];
  if (profileId === "compass_live_dashboard") return ["live_dashboard_screenshot"];
  return ["live_room", "video", "aigc"];
}

function normalizeScopeText(value) {
  return String(value || "").trim();
}

function autoExecutorName(scope = readScopeInput(), profileId = selectedProfileId()) {
  return [scope.roomName, scope.accountName, profileLabel(profileId)]
    .map(normalizeScopeText)
    .filter(Boolean)
    .join(" · ");
}

function updateExecutorNamePreview(fallback = {}) {
  const scope = readScopeInput(fallback);
  labExecutorNameInput.value =
    autoExecutorName(scope, selectedProfileId()) || profileLabel(selectedProfileId());
}

function scheduleRoomSet() {
  return new Set(scheduleRooms.map((room) => room.name));
}

function selectedRoomIsKnown(roomName) {
  return scheduleRoomSet().has(normalizeScopeText(roomName));
}

function materialAccountConnections() {
  return ownedAccountConnections.filter(connection =>
    connection.sourceType === "qianchuan" && connection.bindingStatus === "bound" &&
    Number.isSafeInteger(connection.accountId) && connection.accountId > 0 &&
    Number.isSafeInteger(connection.connectionId) && connection.connectionId > 0 &&
    connection.roomName && connection.accountName);
}

async function loadOwnedAccountConnections() {
  // This list is already scoped by the background's native device identity.
  // Display names are labels, never a fallback identity for legacy executors.
  ownedAccountConnections = [];
  const response = await sendRuntimeMessage({ type: "BROWSER_SESSION_CONNECTIONS_GET" });
  ownedAccountConnections = (Array.isArray(response.data) ? response.data : []).map(connection => ({
    ...connection,
    accountId: Number(connection.accountId),
    connectionId: Number(connection.connectionId),
    roomName: normalizeScopeText(connection.roomName),
    accountName: normalizeScopeText(connection.accountName),
  }));
}

function scheduleRoomByName(roomName = labRoomNameInput.value) {
  const normalizedRoomName = normalizeScopeText(roomName);
  return scheduleRooms.find((room) => room.name === normalizedRoomName) || null;
}

function renderScheduleAccountOptions(preferred = {}) {
  const room = scheduleRoomByName();
  const connections = materialAccountConnections().filter(connection => connection.roomName === room?.name);
  const selected = connections.find(connection =>
    connection.connectionId === Number(preferred.connectionId) &&
    connection.accountId === Number(preferred.accountId));
  const placeholder = room
    ? (connections.length ? "请选择已绑定账号" : "无已绑定账号，请先在工作台绑定连接")
    : "请先选择直播间";
  labAccountNameInput.innerHTML = [
    `<option value="">${escapeHtml(placeholder)}</option>`,
    ...connections.map(
      (connection) =>
        `<option value="${connection.connectionId}">#${connection.accountId} · ${escapeHtml(connection.accountName)} / 连接 #${connection.connectionId}</option>`
    ),
  ].join("");
  labAccountNameInput.value = selected ? String(selected.connectionId) : "";
  labAccountNameInput.disabled = !connections.length;
}

function readScopeInput() {
  const roomName = normalizeScopeText(labRoomNameInput.value);
  const connection = materialAccountConnections().find(item =>
    item.connectionId === Number(labAccountNameInput.value) && item.roomName === roomName);
  return {
    roomName,
    accountName: connection?.accountName || "",
    accountId: connection?.accountId,
    connectionId: connection?.connectionId,
  };
}

async function requireScopeInput() {
  const scope = readScopeInput();
  if (!scheduleRooms.length) {
    throw new Error("没有读取到本机已绑定账号，请在工作台绑定连接后刷新插件。");
  }
  if (!scope.roomName) {
    throw new Error("请先从系统直播间下拉框选择直播间。");
  }
  if (!selectedRoomIsKnown(scope.roomName)) {
    throw new Error(`直播间不在系统排班直播间中：${scope.roomName}`);
  }
  if (!scope.accountId || !scope.connectionId) {
    throw new Error("请明确选择已绑定账号；旧执行器需要重新选择后更新。");
  }
  try {
    await loadOwnedAccountConnections();
    const current = readScopeInput();
    if (["accountId", "connectionId", "roomName", "accountName"].some(key => current[key] !== scope[key])) {
      throw new Error("账号连接已变化，请重新选择后再注册或更新。");
    }
  } catch (error) {
    renderScheduleAccountOptions();
    throw error;
  }
  return scope;
}

function requireExecutorScope(executor = {}) {
  const scope = {
    roomName: normalizeScopeText(executor.roomName),
    accountName: normalizeScopeText(executor.accountName),
  };
  if (!scope.roomName || !scope.accountName) {
    throw new Error("这个执行器还没有保存直播间/账号。请先在上方填写后点击「更新」。");
  }
  return scope;
}

function syncScopeInputs(executor = {}) {
  if (
    executor.roomName &&
    (!scheduleRooms.length || selectedRoomIsKnown(executor.roomName))
  ) {
    labRoomNameInput.value = executor.roomName;
  }
  renderScheduleAccountOptions(executor);
  updateExecutorNamePreview(executor);
}

function sendRuntimeMessage(message, options = {}) {
  const timeoutMs = Number(options.timeoutMs) || RUNTIME_MESSAGE_TIMEOUT_MS;
  return withTimeout(
    new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(message, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        if (!response?.ok) {
          reject(new Error(response?.error || "插件消息处理失败"));
          return;
        }
        resolve(response);
      });
    }),
    timeoutMs,
    "插件后台响应超时，请在 chrome://extensions 重新加载扩展后重试。"
  );
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error("没有找到当前页面");
  return tab;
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

async function injectActiveTabScript(tab, profileId = selectedProfileId()) {
  const current = await waitForTabComplete(tab.id);
  const pageUrl = current?.url || tab.url || "";
  if (!isSupportedCaptureUrl(pageUrl, profileId)) {
    throw new Error(`请打开${profileLabel(profileId)}后再操作。`);
  }
  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    files: CONTENT_SCRIPT_FILES,
  });
  await wait(500);
}

async function sendActiveTabMessage(message) {
  const tab = await getActiveTab();
  const profileId = message.payload?.profileId || detectProfileIdForUrl(tab?.url || "") || selectedProfileId();
  try {
    const response = await chrome.tabs.sendMessage(tab.id, message);
    if (!response?.ok) {
      throw new Error(response?.error || "当前页面未响应");
    }
    return response;
  } catch (error) {
    if (!isReceiverMissingError(error)) {
      throw error;
    }
    try {
      await injectActiveTabScript(tab, profileId);
      const response = await chrome.tabs.sendMessage(tab.id, message);
      if (!response?.ok) {
        throw new Error(response?.error || "当前页面未响应");
      }
      return response;
    } catch (retryError) {
      if (isReceiverMissingError(retryError)) {
        throw new Error("当前标签页没有采集脚本。请刷新采集页面，或在 chrome://extensions 重新加载扩展后重试。");
      }
      throw retryError;
    }
  }
}

function labIntervalMs() {
  return 30 * 60 * 1000;
}

function labScheduleMode() {
  return labScheduleModeSelect.value === "half_hourly" ? "half_hourly" : "hourly";
}

function scheduleMinuteForMode(mode = labScheduleMode()) {
  return mode === "half_hourly" ? 30 : 0;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function pad2(value) {
  return String(value).padStart(2, "0");
}

function normalizedLabPageState(pageState) {
  return pageState && typeof pageState === "object" ? pageState : {};
}

function labPageRows(pageState = {}) {
  const safePageState = normalizedLabPageState(pageState);
  const tone = safePageState.tone || "warn";
  const label = safePageState.label || "未检测";
  const detail =
    safePageState.detail || "打开对应采集页面后再开启定时采集。";
  const profile =
    safePageState.profile?.label || profileLabel(selectedProfileId());
  return [
    `<div class="state-row"><span class="state-label">类型</span><span class="state-value">${escapeHtml(profile)}</span></div>`,
    `<div class="state-row"><span class="state-label">页面</span><span class="badge ${tone}">${label}</span></div>`,
    `<div class="muted">${escapeHtml(detail)}</div>`,
  ].join("");
}

function nextScheduledDate(scheduleMode = labScheduleMode(), nowMs = Date.now()) {
  const mode = scheduleMode === "half_hourly" ? "half_hourly" : "hourly";
  const hourStart = new Date(nowMs);
  hourStart.setMinutes(0, 0, 0);
  const candidateMinutes = mode === "half_hourly" ? [0, 30, 60] : [0, 60];
  for (const minute of candidateMinutes) {
    const next = new Date(hourStart);
    next.setMinutes(minute);
    if (next.getTime() > nowMs) return next;
  }
  const next = new Date(hourStart);
  next.setHours(next.getHours() + 1);
  return next;
}

function formatNextNaturalRun(scheduleMode = labScheduleMode()) {
  const next = nextScheduledDate(scheduleMode);
  return `${pad2(next.getHours())}:${pad2(next.getMinutes())}`;
}

function formatScheduleNextRun(schedule) {
  const date = new Date(schedule?.nextRunAt);
  if (Number.isFinite(date.getTime())) {
    return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  }
  return formatNextNaturalRun(schedule?.scheduleMode);
}

function currentMatchingLabExecutor() {
  const profileId = selectedProfileId();
  const pageUrl = currentActiveTab?.url || "";
  if (!pageUrl) return null;
  return (
    currentCaptureLabExecutors.find(
      (executor) =>
        executor.profileId === profileId &&
        (sameCaptureTargetUrl(profileId, executor.pageUrl, pageUrl) ||
          executor.pageUrl === pageUrl)
    ) || null
  );
}

function captureLabExecutorById(instanceId) {
  return (
    currentCaptureLabExecutors.find((executor) => executor.id === instanceId) ||
    null
  );
}

function canOpenPageUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

async function openExecutorPage(executor) {
  const autoFollow = isAutoFollowProfile(executor?.profileId) && executor.followMode !== "strict";
  const targetUrl = autoFollow ? profileDefaultUrl(executor.profileId) : executor?.pageUrl;
  if (!canOpenPageUrl(targetUrl)) {
    throw new Error("这个执行器没有可打开的网页绑定。");
  }
  const tabs = await chrome.tabs.query({});
  const existingTab = tabs.find((tab) => {
    if (!tab?.url) return false;
    if (autoFollow) return isSupportedCaptureUrl(tab.url, executor.profileId);
    return tab.url === executor.pageUrl || sameCaptureTargetUrl(executor.profileId, tab.url, executor.pageUrl);
  });
  if (existingTab?.id) {
    await chrome.tabs.update(existingTab.id, { active: true });
    if (existingTab.windowId && chrome.windows?.update) {
      await chrome.windows.update(existingTab.windowId, { focused: true }).catch(() => {});
    }
    return;
  }
  await chrome.tabs.create({ url: targetUrl });
}

function naturalScheduleRule(scheduleMode = labScheduleMode()) {
  return scheduleMode === "half_hourly"
    ? "每半小时触发：00 分和 30 分"
    : "每小时整点 00 分触发";
}

function queueStatusLabel(queue = currentCaptureExecutorQueue) {
  const pending = Math.max(0, Number(queue?.pending) || 0);
  const waiting = Math.max(0, pending - (queue?.running ? 1 : 0));
  if (queue?.running) {
    const active = queue?.active || {};
    const activeLabel = active.executorName || active.label || "";
    const step =
      Number(active.stepTotal) > 1
        ? ` ${Number(active.stepIndex) || 1}/${Number(active.stepTotal)}`
        : "";
    const prefix = activeLabel ? `执行中：${activeLabel}${step}` : "执行中";
    return waiting > 0 ? `${prefix} · 等待 ${waiting} 个` : prefix;
  }
  return waiting > 0 ? `等待 ${waiting} 个` : "空闲 · 顺序执行";
}

function queueStatusTone(queue = currentCaptureExecutorQueue) {
  if (queue?.running) return "warn";
  return (Number(queue?.pending) || 0) > 0 ? "warn" : "good";
}

function renderImageCleanupStatus(status = {}) {
  if (!imageCleanupStatus) return;
  const retentionDays = Number(status.retentionDays) || 7;
  if (imageRetentionDays) imageRetentionDays.value = String(retentionDays);
  const lastResult = status.lastResult || {};
  const resultText = status.lastRunAt
    ? "上次清理 " + new Date(status.lastRunAt).toLocaleString() + "，删除 " + (Number(lastResult.removed) || 0) + " 张"
    : "尚未执行过清理";
  imageCleanupStatus.textContent = "已登记 " + (Number(status.registeredCount) || 0) + " 张本机截图；" + resultText + "。仅清理插件自己的截图目录。";
}

function isMaterialCapturePage(tab = currentActiveTab) {
  return detectProfileIdForUrl(tab?.url || "") === "qianchuan_material";
}

function renderCaptureLabSchedule(executors = []) {
  const materialPage = isMaterialCapturePage();
  renderLabControls();

  if (!materialPage) {
    captureLabScheduleBox.innerHTML = [
      '<div class="instance-foot">',
      '<span class="badge warn">侧栏维护</span>',
      `<span>${escapeHtml(profileLabel(detectProfileIdForUrl(currentActiveTab?.url || "")))}</span>`,
      "</div>",
      '<div class="muted">当前不是素材页。数据连接、实时字段和本场提交都在页面右侧抽屉维护。</div>',
    ].join("");
    return;
  }

  const safeExecutors = (Array.isArray(executors) ? executors : [])
    .filter((executor) => executor?.profileId === "qianchuan_material")
    .sort((left, right) => {
      if (left.enabled !== right.enabled) return left.enabled ? -1 : 1;
      return new Date(right.updatedAt || 0).getTime() - new Date(left.updatedAt || 0).getTime();
    });
  if (!safeExecutors.length) {
    captureLabScheduleBox.innerHTML = [
      '<div class="instance-foot">',
      '<span class="badge warn">未设置</span>',
      `<span>${escapeHtml(queueStatusLabel())}</span>`,
      "</div>",
      '<div class="muted">展开“添加或调整素材采集”，可为当前素材页设置采集频率。</div>',
    ].join("");
    return;
  }

  const enabledCount = safeExecutors.filter((executor) => executor.enabled).length;
  const items = safeExecutors
    .map((executor) => {
      const pageState = normalizedLabPageState(executor.pageState);
      const pageTone = pageState.tone || (executor.enabled ? "warn" : "bad");
      const pageLabel = pageState.label || (executor.enabled ? "未检测" : "已停止");
      const pageTitle = executor.pageTitle || executor.pageUrl || "未记录";
      const canOpenPage = canOpenPageUrl(executor.pageUrl);
      const hasScope = Boolean(executor.roomName && executor.accountName);
      const lastStatus = executor.lastStatus === "succeeded"
        ? "上次成功"
        : executor.lastStatus === "failed"
          ? "上次失败"
          : "暂无结果";
      const bindingText = hasScope ? `${executor.roomName} · ${executor.accountName}` : "缺直播间/账号";
      const nextRun = executor.enabled ? formatScheduleNextRun(executor) : "已停止";
      return [
        '<div class="instance-item">',
        '<div class="instance-head">',
        `<span class="instance-title" title="${escapeHtml(executor.name || "")}">${escapeHtml(executor.name || "素材采集")}</span>`,
        '<div class="instance-actions">',
        `<span class="switch-state">${executor.enabled ? "已开启" : "已停止"}</span>`,
        `<button class="switch-control ${executor.enabled ? "is-on" : ""}" type="button" role="switch" aria-checked="${executor.enabled ? "true" : "false"}" aria-label="${escapeHtml(`${executor.enabled ? "关闭" : "开启"}${executor.name || "素材采集"}定时`)}" data-toggle-instance="${escapeHtml(executor.id)}" data-enabled="${executor.enabled ? "true" : "false"}"><span class="switch-thumb"></span></button>`,
        "</div>",
        "</div>",
        '<div class="instance-meta">',
        `<span title="${escapeHtml(bindingText)}">${escapeHtml(bindingText)}</span>`,
        `<span>${escapeHtml(nextRun)}</span>`,
        `<span>${escapeHtml(lastStatus)}</span>`,
        "</div>",
        executor.lastError ? `<div class="muted">${escapeHtml(executor.lastError)}</div>` : "",
        '<div class="item-actions">',
        `<button class="mini-button" data-open-instance="${escapeHtml(executor.id)}" title="${escapeHtml(pageTitle)}" ${canOpenPage ? "" : "disabled"}>打开</button>`,
        `<button class="mini-button" data-update-instance="${escapeHtml(executor.id)}">调整</button>`,
        `<button class="mini-button" data-run-instance="${escapeHtml(executor.id)}">采集一次</button>`,
        `<button class="mini-button danger" data-remove-instance="${escapeHtml(executor.id)}">移除</button>`,
        "</div>",
        "</div>",
      ].join("");
    })
    .join("");
  captureLabScheduleBox.innerHTML = [
    '<div class="instance-foot">',
    `<span>${enabledCount} 个运行中 / 共 ${safeExecutors.length} 个</span>`,
    `<span class="badge ${queueStatusTone()}">${escapeHtml(queueStatusLabel())}</span>`,
    "</div>",
    `<div class="instance-list">${items}</div>`,
  ].join("");
}

function renderCaptureLabScheduleError(error) {
  renderLabControls();
  captureLabScheduleBox.innerHTML = [
    '<div class="state-row"><span class="state-label">定时状态</span><span class="badge bad">读取失败</span></div>',
    `<div class="state-row"><span class="state-label">当前页面</span><span class="state-value">${escapeHtml(
      profileLabel(selectedProfileId())
    )}</span></div>`,
    `<div class="muted">${escapeHtml(
      error?.message || "无法读取后台定时状态，请重新加载插件后再试。"
    )}</div>`,
    '<div class="muted">页面类型已按当前网址识别；可以先手动采集一次确认页面状态。</div>',
  ].join("");
}

function renderProfileOptions(profiles = [], preferredProfileId = "") {
  const requestedProfiles = profiles.length ? profiles : captureProfiles;
  captureProfiles = requestedProfiles.filter((profile) => profile.id === "qianchuan_material");
  if (!captureProfiles.length) {
    captureProfiles = [{ id: "qianchuan_material", label: "千川素材页" }];
  }
  labProfileSelect.innerHTML = captureProfiles
    .map((profile) => `<option value="${escapeHtml(profile.id)}">${escapeHtml(profile.label)}</option>`)
    .join("");
  labProfileSelect.value = "qianchuan_material";
}

function renderScheduleRoomOptions(rooms = []) {
  const previousValue = normalizeScopeText(labRoomNameInput.value);
  const seen = new Set();
  scheduleRooms = (Array.isArray(rooms) ? rooms : [])
    .map((room) => ({
      slotIndex: Number(room?.slotIndex ?? room?.slot_index ?? 0),
      name: normalizeScopeText(room?.name || room),
      accountNames: [
        ...new Set(
          (Array.isArray(room?.accountNames)
            ? room.accountNames
            : Array.isArray(room?.account_names)
              ? room.account_names
              : [])
            .map(normalizeScopeText)
            .filter(Boolean)
        ),
      ],
    }))
    .filter((room) => {
      if (!room.name || seen.has(room.name)) return false;
      seen.add(room.name);
      return true;
    })
    .sort((left, right) => {
      if (left.slotIndex && right.slotIndex) return left.slotIndex - right.slotIndex;
      if (left.slotIndex) return -1;
      if (right.slotIndex) return 1;
      return left.name.localeCompare(right.name, "zh-Hans-CN");
    });

  if (!scheduleRooms.length) {
    labRoomNameInput.innerHTML = '<option value="">未读取到系统直播间</option>';
    labRoomNameInput.value = "";
    renderScheduleAccountOptions();
    updateExecutorNamePreview();
    return;
  }

  labRoomNameInput.innerHTML = [
    '<option value="">请选择直播间</option>',
    ...scheduleRooms.map((room) => {
      const label = room.slotIndex ? `${room.name}（直播间 ${room.slotIndex}）` : room.name;
      return `<option value="${escapeHtml(room.name)}">${escapeHtml(label)}</option>`;
    }),
  ].join("");

  labRoomNameInput.value = selectedRoomIsKnown(previousValue) ? previousValue : "";
  renderScheduleAccountOptions();
  updateExecutorNamePreview();
}

function renderLabControls() {
  const matching = currentMatchingLabExecutor();
  const currentProfileId = detectProfileIdForUrl(currentActiveTab?.url || "");
  const materialPage = currentProfileId === "qianchuan_material";
  const dashboardPage = currentProfileId === "qianchuan_dashboard" || currentProfileId === "compass_live_dashboard";

  if (labMaterialOptionsBox) labMaterialOptionsBox.style.display = materialPage ? "block" : "none";
  if (labSetupPanel) labSetupPanel.hidden = !materialPage;
  labProfileSelect.disabled = true;
  labRegisterButton.disabled = !materialPage;
  if (labLiveDashboardNotice) {
    labLiveDashboardNotice.hidden = !dashboardPage;
    labLiveDashboardNotice.textContent = dashboardPage
      ? "数据连接和提交在页面右侧抽屉维护；这里不会创建普通截图或定时任务。"
      : "";
  }

  if (materialPage && matching) {
    syncScopeInputs(matching);
  }
  if (labIncludeAigcInput) labIncludeAigcInput.checked = true;
  updateExecutorNamePreview(materialPage ? matching || {} : {});
}

function isLiveDashboardTab(tab = currentActiveTab) {
  const profileId = detectProfileIdForUrl(tab?.url || "");
  return profileId === "qianchuan_dashboard" || profileId === "compass_live_dashboard";
}

function autoUploadPopupPresentation(status = "") {
  return globalThis.SheetSubmissionPresentation.present(status);
}

function renderLiveDashboardAutoUploadSummary(data = {}) {
  if (!liveDashboardAutoUploadCard) return;
  const autoUpload = data.autoUpload || null;
  const current = autoUpload?.current || null;
  const [label, tone] = autoUploadPopupPresentation(current?.status || autoUpload?.status);
  liveDashboardAutoUploadCard.hidden = false;
  liveDashboardAutoUploadBadge.className = `badge ${tone}`.trim();
  liveDashboardAutoUploadBadge.textContent = label;
  if (!data.connected) {
    liveDashboardAutoUploadSummary.textContent = "当前页未连接到所选数据源。打开上传面板后可切换连接或查看原因。";
    return;
  }
  if (!current?.sheetId) {
    liveDashboardAutoUploadSummary.textContent = "当前数据连接暂无待上传的实际数据单；延迟和重试均在上传面板维护。";
    return;
  }
  const segment = Number(current.segmentNo || current.record?.segmentNo) || 1;
  const sheetId = Number(current.sheetId || current.record?.sheetId);
  liveDashboardAutoUploadSummary.textContent = `数据单 #${sheetId} · 第${segment}段：${label}。打开上传面板可调整延迟、查看最近结果或在需要时重试。`;
}

async function loadLiveDashboardAutoUploadSummary() {
  if (!liveDashboardAutoUploadCard) return;
  if (!isLiveDashboardTab()) {
    liveDashboardAutoUploadCard.hidden = true;
    return;
  }
  try {
    const response = await sendActiveTabMessage({ type: "LIVE_DASHBOARD_AUTO_UPLOAD_SUMMARY_GET", payload: {} });
    renderLiveDashboardAutoUploadSummary(response.data || {});
  } catch (_error) {
    renderLiveDashboardAutoUploadSummary({ connected: false, autoUpload: { status: "unready" } });
  }
}

async function loadStatus() {
  currentActiveTab = await getActiveTab().catch(() => currentActiveTab);
  renderCurrentPageContext(currentActiveTab);
  const detectedProfileId = detectProfileIdForUrl(currentActiveTab?.url || "");
  const response = await sendRuntimeMessage({ type: "EXECUTOR_STATUS" });
  baseUrlInput.value = response.baseUrl || DEFAULT_BASE_URL;
  renderProfileOptions(response.captureProfiles || [], detectedProfileId);
  if (detectedProfileId === "qianchuan_material") {
    await loadOwnedAccountConnections().catch(error => setStatus(error.message, "error"));
  }
  renderScheduleRoomOptions(materialAccountConnections().map(connection => ({ name: connection.roomName })));
  syncProfileFromCurrentTab();
  currentCaptureLabExecutors = Array.isArray(response.captureLabExecutors)
    ? response.captureLabExecutors
    : response.captureLabSchedule
      ? [response.captureLabSchedule]
      : [];
  currentCaptureExecutorQueue = response.captureExecutorQueue || {
    running: false,
    pending: 0,
    active: null,
  };
  renderImageCleanupStatus(response.imageCleanup || {});
  const matching = currentMatchingLabExecutor();
  if (matching?.profileId) {
    labProfileSelect.value = matching.profileId;
    labRoomNameInput.value = matching.roomName || "";
    renderScheduleAccountOptions(matching);
    labScheduleModeSelect.value =
      matching.scheduleMode === "half_hourly" || Number(matching.scheduleMinute) === 30
        ? "half_hourly"
        : "hourly";
    updateExecutorNamePreview(matching);
  }
  renderCaptureLabSchedule(currentCaptureLabExecutors);
  await loadBrowserSessionStatus().catch(() => {});
  await loadLiveDashboardAutoUploadSummary();
}

async function initializeActiveTabProfile() {
  currentActiveTab = await getActiveTab().catch(() => null);
  renderCurrentPageContext(currentActiveTab);
  syncProfileFromCurrentTab();
  renderLabControls();
}

saveSettingsButton.addEventListener("click", async () => {
  saveSettingsButton.disabled = true;
  setStatus("正在保存工作台地址...");
  try {
    const response = await sendRuntimeMessage({
      type: "WORKBENCH_SETTINGS_SAVE",
      payload: { baseUrl: normalizeBaseUrl(baseUrlInput.value) },
    });
    baseUrlInput.value = response.data?.baseUrl || normalizeBaseUrl(baseUrlInput.value);
    setStatus("工作台地址已保存。", "success");
  } catch (error) {
    setStatus(error.message || "保存工作台地址失败", "error");
  } finally {
    saveSettingsButton.disabled = false;
  }
});


refreshBrowserSessionButton?.addEventListener("click", async () => {
  refreshBrowserSessionButton.disabled = true;
  try {
    await loadBrowserSessionStatus();
    setStatus("浏览器会话状态已刷新。", "success");
  } catch (error) {
    setStatus(error.message || "读取浏览器会话失败", "error");
  } finally {
    refreshBrowserSessionButton.disabled = false;
  }
});

browserSessionContainerList?.addEventListener("click", async (event) => {
  const openButton = event.target.closest("[data-browser-session-open-id], [data-browser-session-open-selected-id]");
  const renameButton = event.target.closest("[data-browser-session-rename-id]");
  const deleteButton = event.target.closest("[data-browser-session-delete-id]");
  const cacheClearButton = event.target.closest("[data-browser-session-clear-cache-id]");
  const button = openButton || renameButton || deleteButton || cacheClearButton;
  if (!button || button.disabled) return;
  if (deleteButton) {
    const label = String(deleteButton.dataset.browserSessionLabel || "该账号会话").trim();
    if (!window.confirm(`删除“${label}”账号会话？系统会先关闭这个会话窗口，再清理本机登录状态；其他浏览器会话不会受影响。`)) return;
  }
  if (cacheClearButton) {
    const label = String(cacheClearButton.dataset.browserSessionLabel || "该账号会话").trim();
    if (!window.confirm(`清理“${label}”的可再生浏览器缓存？请先关闭该会话窗口。Cookie、登录态、扩展和配置不会删除。`)) return;
  }
  if (renameButton) {
    const currentLabel = String(renameButton.dataset.browserSessionLabel || "").trim();
    const label = window.prompt("会话名称", currentLabel);
    if (label === null) return;
    const normalizedLabel = String(label).trim();
    if (!normalizedLabel) {
      setStatus("请填写账号会话名称。", "error");
      return;
    }
    renameButton.disabled = true;
    try {
      await sendRuntimeMessage({
        type: "BROWSER_SESSION_CONTAINER_RENAME",
        payload: {
          containerId: String(renameButton.dataset.browserSessionRenameId || "").trim(),
          label: normalizedLabel,
        },
      });
      await loadBrowserSessionStatus();
      setStatus("账号会话名称已更新。", "success");
    } catch (error) {
      setStatus(error.message || "重命名账号会话失败", "error");
    } finally {
      renameButton.disabled = false;
    }
    return;
  }
  button.disabled = true;
  try {

    if (cacheClearButton) {
      const response = await sendRuntimeMessage({
        type: "BROWSER_SESSION_CONTAINER_CLEAR_CACHE",
        payload: { containerId: String(cacheClearButton.dataset.browserSessionClearCacheId || "").trim() },
      });
      const clearedBytes = Number(response.data?.clearedBytes) || 0;
      setStatus(
        clearedBytes > 0
          ? `已清理 ${formatCacheSize(clearedBytes)} 浏览器缓存；登录态已保留。`
          : "没有可清理的浏览器缓存；登录态已保留。",
        "success"
      );
      return;
    }

    if (deleteButton) {
      await sendRuntimeMessage({
        type: "BROWSER_SESSION_CONTAINER_DELETE",
        payload: { containerId: String(deleteButton.dataset.browserSessionDeleteId || "").trim() },
      });
      await loadBrowserSessionStatus();
      setStatus("账号会话及本机登录状态已删除。", "success");
      return;
    }
    const containerId = String(
      openButton.dataset.browserSessionOpenId || openButton.dataset.browserSessionOpenSelectedId || ""
    ).trim();
    const sourceSelect = browserSessionContainerList.querySelector(
      `[data-browser-session-source-id="${CSS.escape(containerId)}"]`
    );
    const response = await sendRuntimeMessage({
      type: "BROWSER_SESSION_CONTAINER_OPEN",
      payload: {
        containerId,
        sourceId: String(sourceSelect?.value || "").trim(),
        ...browserSessionTargetForTab(),
      },
    });
    if (response.data?.action === "select_connection") {
      browserSessionOpenChoices.set(containerId, Array.isArray(response.data.connections) ? response.data.connections : []);
      renderBrowserSessionStatus(browserSessionStatusData);
      setStatus("该会话有多个数据连接，请选择要打开的页面。", "");
      return;
    }
    browserSessionOpenChoices.delete(containerId);
    setStatus(
      response.data?.action === "profile_bootstrap"
        ? "已打开抖店登录初始化页；登录完成后会自动确认当前独立会话。"
        : "已打开所选账号会话窗口。",
      "success"
    );
  } catch (error) {
    setStatus(error.message || "账号会话操作失败", "error");
  } finally {
    button.disabled = false;
  }
});

createBrowserSessionContainerButton?.addEventListener("click", async () => {
  const label = String(browserSessionContainerLabelInput.value || "").trim();
  if (!label) {
    setStatus("请填写独立浏览器容器名称。", "error");
    browserSessionContainerLabelInput.focus();
    return;
  }
  createBrowserSessionContainerButton.disabled = true;
  setStatus("正在创建独立 Chrome 会话...");
  try {
    await sendRuntimeMessage({
      type: "BROWSER_SESSION_CONTAINER_CREATE",
      payload: { label, open: false },
    });
    browserSessionContainerLabelInput.value = "";
    setStatus("新账号会话已创建。点击“打开会话”后会进入抖店登录初始化。", "success");
    await loadBrowserSessionStatus();
  } catch (error) {
    setStatus(error.message || "创建独立浏览器容器失败", "error");
  } finally {
    createBrowserSessionContainerButton.disabled = false;
  }
});
saveImageCleanupButton?.addEventListener("click", async () => {
  saveImageCleanupButton.disabled = true;
  try {
    const response = await sendRuntimeMessage({
      type: "CAPTURE_IMAGE_CLEANUP_SAVE",
      payload: { retentionDays: Number(imageRetentionDays?.value) || 7 },
    });
    await loadStatus();
    setStatus("截图清理规则已保存。", "success");
  } catch (error) {
    setStatus(error.message || "保存截图清理规则失败", "error");
  } finally {
    saveImageCleanupButton.disabled = false;
  }
});

runImageCleanupButton?.addEventListener("click", async () => {
  runImageCleanupButton.disabled = true;
  setStatus("正在清理过期截图...");
  try {
    const response = await sendRuntimeMessage({ type: "CAPTURE_IMAGE_CLEANUP_RUN" });
    await loadStatus();
    setStatus("截图清理完成，删除 " + (Number(response.data?.removed) || 0) + " 张。", "success");
  } catch (error) {
    setStatus(error.message || "清理截图失败", "error");
  } finally {
    runImageCleanupButton.disabled = false;
  }
});

labRegisterButton.addEventListener("click", async () => {
  labRegisterButton.disabled = true;
  setStatus("正在注册当前页执行器...");
  try {
    const tab = await getActiveTab();
    const profileId = selectedProfileId();
    if (!isSupportedCaptureUrl(tab.url, profileId)) {
      throw new Error(`请先打开${profileLabel(profileId)}，再注册执行器。`);
    }
    const scope = await requireScopeInput();
    const name = autoExecutorName(scope, profileId);
    const response = await sendRuntimeMessage({
      type: "CAPTURE_LAB_REGISTER",
      payload: {
        name,
        profileId,
        intervalMs: labIntervalMs(),
        scheduleMode: labScheduleMode(),
        scheduleMinute: scheduleMinuteForMode(),
        tabs: selectedProfileTabs(),
        ...scope,
        pageUrl: tab.url,
        pageTitle: tab.title,
      },
    });
    setStatus(
      `注册成功：${response.data?.active?.name || "当前页执行器"}，已绑定当前网址。`,
      "success"
    );
    await loadStatus();
  } catch (error) {
    setStatus(error.message || "注册执行器失败", "error");
  } finally {
    labRegisterButton.disabled = false;
    renderLabControls();
  }
});

labProfileSelect.addEventListener("change", () => {
  renderLabControls();
  renderCaptureLabSchedule(currentCaptureLabExecutors);
});

labRoomNameInput.addEventListener("change", () => {
  renderScheduleAccountOptions();
  updateExecutorNamePreview();
});

labAccountNameInput.addEventListener("change", () => {
  updateExecutorNamePreview();
});

captureLabScheduleBox.addEventListener("click", async (event) => {
  const openButton = event.target.closest("[data-open-instance]");
  if (openButton) {
    openButton.disabled = true;
    setStatus("正在打开绑定网页...");
    try {
      const executor = captureLabExecutorById(openButton.dataset.openInstance);
      if (!executor) {
        throw new Error("没有找到这个执行器实例，请刷新状态后重试。");
      }
      await openExecutorPage(executor);
      setStatus("已打开绑定网页。", "success");
    } catch (error) {
      setStatus(error.message || "打开绑定网页失败", "error");
    } finally {
      openButton.disabled = false;
    }
    return;
  }

  const reidentifyButton = event.target.closest("[data-reidentify-instance]");
  if (reidentifyButton) {
    reidentifyButton.disabled = true;
    setStatus("正在重新识别当前大屏...");
    try {
      const response = await sendRuntimeMessage({
        type: "CAPTURE_LAB_REIDENTIFY",
        payload: { instanceId: reidentifyButton.dataset.reidentifyInstance },
      });
      const mode = response.data?.pageState?.matchMode || "semantic";
      setStatus("已重新识别大屏（" + mode + "）。", "success");
      await loadStatus();
    } catch (error) {
      setStatus(error.message || "重新识别大屏失败", "error");
    } finally {
      reidentifyButton.disabled = false;
    }
    return;
  }

  const updateButton = event.target.closest("[data-update-instance]");
  if (updateButton) {
    updateButton.disabled = true;
    setStatus("正在修改执行器绑定...");
    try {
      const executor = captureLabExecutorById(updateButton.dataset.updateInstance);
      if (!executor) {
        throw new Error("没有找到这个执行器实例，请刷新状态后重试。");
      }
      const tab = await getActiveTab();
      const profileId = detectProfileIdForUrl(tab.url) || executor.profileId;
      if (!isSupportedCaptureUrl(tab.url, profileId)) {
        throw new Error(`请先打开${profileLabel(profileId)}，再更新执行器。`);
      }
      const scope = await requireScopeInput();
      const name = autoExecutorName(scope, profileId);
      await sendRuntimeMessage({
        type: "CAPTURE_LAB_REGISTER",
        payload: {
          instanceId: executor.id,
          name,
          profileId,
          intervalMs: labIntervalMs(),
          scheduleMode: labScheduleMode(),
          scheduleMinute: scheduleMinuteForMode(),
          tabs: selectedProfileTabs(profileId),
          ...scope,
          pageUrl: tab.url,
          pageTitle: tab.title,
        },
      });
      setStatus("执行器绑定已修改，自动跟随规则仍保留。", "success");
      await loadStatus();
    } catch (error) {
      setStatus(error.message || "更新执行器失败", "error");
    } finally {
      updateButton.disabled = false;
    }
    return;
  }

  const runButton = event.target.closest("[data-run-instance]");
  if (runButton) {
    runButton.disabled = true;
    setStatus("正在执行一次采集...");
    try {
      const executor = captureLabExecutorById(runButton.dataset.runInstance);
      requireExecutorScope(executor || {});
      const response = await sendRuntimeMessage({
        type: "CAPTURE_LAB_RUN_EXECUTOR_ONCE",
        payload: { instanceId: runButton.dataset.runInstance },
      }, {
        timeoutMs: CAPTURE_RUN_MESSAGE_TIMEOUT_MS,
      });
      if (!response.data?.ok) {
        throw new Error(response.data?.error || "采集执行失败");
      }
      setStatus("采集完成，结果已上传。", "success");
      await loadStatus();
    } catch (error) {
      setStatus(error.message || "采集失败", "error");
    } finally {
      runButton.disabled = false;
    }
    return;
  }

  const switchButton = event.target.closest("[data-toggle-instance]");
  if (switchButton) {
    switchButton.disabled = true;
    const nextEnabled = switchButton.dataset.enabled !== "true";
    setStatus(nextEnabled ? "正在开启执行器定时..." : "正在关闭执行器定时...");
    try {
      const executor = captureLabExecutorById(switchButton.dataset.toggleInstance);
      if (nextEnabled) {
        requireExecutorScope(executor || {});
      }
      await sendRuntimeMessage({
        type: "CAPTURE_LAB_TOGGLE",
        payload: {
          instanceId: switchButton.dataset.toggleInstance,
          enabled: nextEnabled,
        },
      });
      setStatus(
        nextEnabled
          ? "执行器定时已开启。"
          : "执行器定时已关闭，网页绑定仍保留。",
        "success"
      );
      await loadStatus();
    } catch (error) {
      setStatus(error.message || "切换定时失败", "error");
    } finally {
      switchButton.disabled = false;
    }
    return;
  }

  const button = event.target.closest("[data-remove-instance]");
  if (!button) return;
  const executor = captureLabExecutorById(button.dataset.removeInstance);
  const confirmed = window.confirm(
    `确认移除「${executor?.name || "这个执行器"}」的注册吗？\n\n移除后不会再定时采集该网页，已上传结果不受影响。`
  );
  if (!confirmed) return;
  button.disabled = true;
  setStatus("正在移除执行器注册...");
  try {
    await sendRuntimeMessage({
      type: "CAPTURE_LAB_STOP",
      payload: { instanceId: button.dataset.removeInstance },
    });
    setStatus("执行器注册已移除。", "success");
    await loadStatus();
  } catch (error) {
    setStatus(error.message || "移除注册失败", "error");
  } finally {
    button.disabled = false;
  }
});

// ===== 直播评论采集卡片 (live comment capture card) =====
// 采集与导出都在 background 完成，popup 只发消息、检测当前页并展示状态。
const BUYIN_LIVE_CONTROL_URL = "https://buyin.jinritemai.com/dashboard/live/control";
let liveCommentCapturing = false;

function isBuyinLiveControlUrl(url) {
  return String(url || "").includes("buyin.jinritemai.com/dashboard/live/control");
}

// 相对时间：X 秒前 / X 分钟前 (relative time)
function formatRelativeTime(isoString, nowMs = Date.now()) {
  const time = new Date(isoString).getTime();
  if (Number.isNaN(time)) return "";
  const diffSeconds = Math.max(0, Math.round((nowMs - time) / 1000));
  if (diffSeconds < 60) return `${diffSeconds} 秒前`;
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes} 分钟前`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours} 小时前`;
  return `${Math.floor(diffHours / 24)} 天前`;
}

function formatClockTime(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function renderLiveCommentStatus(status = {}) {
  const capturing = Boolean(status.capturing);
  const count = Number(status.count) || 0;
  const hasComments = count > 0;
  liveCommentCapturing = capturing;

  if (liveCommentStatusBadge) {
    liveCommentStatusBadge.className = `badge ${capturing ? "good" : "warn"}`;
    liveCommentStatusBadge.textContent = capturing ? "采集中" : "已停止";
  }

  // 状态区只在采集中或已有评论时展示；空状态展示三步引导 (status vs guide)
  const showStatus = capturing || hasComments;
  if (liveCommentStatusRow) liveCommentStatusRow.hidden = !showStatus;
  if (liveCommentMeta) liveCommentMeta.hidden = !showStatus;
  if (liveCommentGuide) liveCommentGuide.hidden = hasComments;
  if (liveCommentCountValue) liveCommentCountValue.textContent = String(count);
  if (liveCommentLiveDot) liveCommentLiveDot.hidden = !capturing;

  let metaText = "";
  if (capturing && !hasComments) {
    metaText = "等待第一条评论…";
  } else if (status.lastReceivedAt) {
    const parts = [`最新一条 ${formatRelativeTime(status.lastReceivedAt)}`];
    const startedText = formatClockTime(status.startedAt);
    if (startedText) parts.push(`开始于 ${startedText}`);
    metaText = parts.join(" · ");
  } else if (status.startedAt) {
    metaText = `开始于 ${formatClockTime(status.startedAt)}`;
  }
  if (liveCommentMetaText) liveCommentMetaText.textContent = metaText;

  if (liveCommentPrimaryButton) {
    liveCommentPrimaryButton.textContent = capturing ? "停止采集" : "开始采集";
  }
  if (liveCommentExportMdButton) liveCommentExportMdButton.disabled = !hasComments;
  if (liveCommentExportTxtButton) liveCommentExportTxtButton.disabled = !hasComments;
  if (liveCommentFoot) liveCommentFoot.hidden = !hasComments;
}

async function refreshLiveCommentStatus() {
  try {
    const response = await sendRuntimeMessage({ type: "LIVE_COMMENT_STATUS" });
    renderLiveCommentStatus(response.data || {});
  } catch (error) {
    if (liveCommentStatusRow) liveCommentStatusRow.hidden = false;
    if (liveCommentMeta) liveCommentMeta.hidden = false;
    if (liveCommentMetaText) {
      liveCommentMetaText.textContent = error.message || "读取评论采集状态失败";
    }
  }
}

// 当前页检测：不是中控台时给出横幅 + 一键打开 (page detection)
async function refreshLiveCommentPageContext() {
  if (!liveCommentBanner) return;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    liveCommentBanner.hidden = isBuyinLiveControlUrl(tab?.url);
  } catch {
    liveCommentBanner.hidden = true;
  }
}

liveCommentOpenButton?.addEventListener("click", async () => {
  try {
    await chrome.tabs.create({ url: BUYIN_LIVE_CONTROL_URL });
  } catch (error) {
    setStatus(error.message || "打开中控台失败", "error");
  }
});

async function runLiveCommentAction(type, successMessage) {
  const response = await sendRuntimeMessage({ type });
  renderLiveCommentStatus(response.data || {});
  if (successMessage) setStatus(successMessage, "success");
}

// 主按钮：按 capturing 在开始/停止间切换 (primary toggle)
liveCommentPrimaryButton?.addEventListener("click", async () => {
  const stopping = liveCommentCapturing;
  setStatus(stopping ? "正在停止评论采集..." : "正在开始评论采集...");
  try {
    await runLiveCommentAction(
      stopping ? "LIVE_COMMENT_STOP" : "LIVE_COMMENT_START",
      stopping ? "评论采集已停止。" : "评论采集已开始，请保持中控台页面打开。"
    );
  } catch (error) {
    setStatus(error.message || "操作评论采集失败", "error");
  }
});

async function exportLiveComments(format) {
  setStatus("正在导出评论...");
  try {
    const response = await sendRuntimeMessage({
      type: "LIVE_COMMENT_EXPORT",
      payload: { format },
    });
    renderLiveCommentStatus(response.data || {});
    setStatus(`已导出 ${response.data?.filename || "评论文件"}`, "success");
  } catch (error) {
    setStatus(error.message || "导出评论失败", "error");
  }
}

liveCommentExportMdButton?.addEventListener("click", () => exportLiveComments("md"));
liveCommentExportTxtButton?.addEventListener("click", () => exportLiveComments("txt"));

liveCommentClearButton?.addEventListener("click", async () => {
  const confirmed = window.confirm("确认清空已采集的评论吗？\n\n清空后不可恢复，已导出的文件不受影响。");
  if (!confirmed) return;
  setStatus("正在清空评论...");
  try {
    await runLiveCommentAction("LIVE_COMMENT_CLEAR", "已清空采集的评论。");
  } catch (error) {
    setStatus(error.message || "清空评论失败", "error");
  }
});

liveDashboardOpenUploadPanel?.addEventListener("click", async () => {
  liveDashboardOpenUploadPanel.disabled = true;
  try {
    await sendActiveTabMessage({ type: "LIVE_DASHBOARD_DRAWER_OPEN", payload: {} });
    window.close();
  } catch (error) {
    setStatus(error.message || "无法打开上传面板", "error");
  } finally {
    liveDashboardOpenUploadPanel.disabled = false;
  }
});

// popup 打开期间每 3 秒自动刷新状态，相对时间随之更新 (auto refresh)
setInterval(() => {
  refreshLiveCommentStatus().catch(() => {});
}, 3000);

initializeActiveTabProfile().catch(() => {});

loadStatus().catch((error) => {
  renderCaptureLabScheduleError(error);
  setStatus(error.message || "读取状态失败", "error");
});

refreshLiveCommentStatus().catch(() => {});
refreshLiveCommentPageContext().catch(() => {});
