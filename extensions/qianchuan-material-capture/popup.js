const DEFAULT_BASE_URL = "http://159.75.92.235:27890";
const CONTENT_SCRIPT_FILE = "content-script.js";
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
const labIncludeAigcInput = document.getElementById("labIncludeAigc");
const statusBox = document.getElementById("status");
const captureLabScheduleBox = document.getElementById("captureLabSchedule");
const competitorDashboardButton = document.getElementById("competitorDashboardButton");
const competitorOpenButton = document.getElementById("competitorOpenButton");
const competitorStatusBox = document.getElementById("competitorStatus");
const competitorStatusBadge = document.getElementById("competitorStatusBadge");
const openQianchuanButton = document.getElementById("openQianchuanButton");
const openCompassButton = document.getElementById("openCompassButton");
const imageRetentionDays = document.getElementById("imageRetentionDays");
const imageCleanupStatus = document.getElementById("imageCleanupStatus");
const saveImageCleanupButton = document.getElementById("saveImageCleanupButton");
const runImageCleanupButton = document.getElementById("runImageCleanupButton");
const browserSessionStatusBadge = document.getElementById("browserSessionStatusBadge");
const browserSessionContextBox = document.getElementById("browserSessionContext");
const browserSessionDeviceStatusBadge = document.getElementById("browserSessionDeviceStatusBadge");
const browserSessionDeviceStatusBox = document.getElementById("browserSessionDeviceStatus");
const browserSessionLauncherStatusBox = document.getElementById("browserSessionLauncherStatus");
const browserSessionContainerLabelInput = document.getElementById("browserSessionContainerLabel");
const createBrowserSessionContainerButton = document.getElementById("createBrowserSessionContainerButton");
const browserSessionContainerList = document.getElementById("browserSessionContainerList");
const browserSessionConnectionList = document.getElementById("browserSessionConnectionList");
const refreshBrowserSessionButton = document.getElementById("refreshBrowserSessionButton");
let currentCaptureLabExecutors = [];
let currentCaptureExecutorQueue = { running: false, pending: 0, active: null };
let currentActiveTab = null;
let browserSessionContext = {};
let browserSessionContainers = [];
let scheduleRooms = [];
let captureProfiles = [
  { id: "qianchuan_material", label: "千川素材页" },
  { id: "qianchuan_dashboard", label: "千川大屏" },
];

function setStatus(message, tone = "") {
  statusBox.textContent = message;
  statusBox.className = `status ${tone}`.trim();
}

function renderBrowserSessionStatus(data = {}) {
  const context = data.context || {};
  const containers = Array.isArray(data.containers) ? data.containers : [];
  browserSessionContext = context;
  browserSessionContainers = containers;
  const available = Boolean(data.available);
  const contextLabel = context.label || "默认浏览器";
  const contextMode = context.mode === "isolated" ? "独立" : "共享";
  browserSessionStatusBadge.className = `badge ${available ? "good" : "warn"}`;
  browserSessionStatusBadge.textContent = available ? "本机可用" : "未启动";
  browserSessionContextBox.textContent = `当前：${contextLabel} · ${contextMode}容器`;
  browserSessionLauncherStatusBox.textContent = available
    ? "浏览器会话代理仅保存在本机的浏览器登录态；工作台不会接收路径或 Cookie。"
    : data.errorCode === "browser_session_agent_outdated"
      ? "浏览器会话代理版本过旧，请重新安装当前版本。"
      : "浏览器会话代理未启动，请安装或启动浏览器会话代理。";
  createBrowserSessionContainerButton.disabled = !available;
  if (!containers.length) {
    browserSessionContainerList.innerHTML = available
      ? '<div class="muted">尚未创建独立浏览器容器。</div>'
      : "";
    return;
  }
  browserSessionContainerList.innerHTML = containers
    .map((container) => {
      const current = container.id === context.containerId;
      return [
        '<div class="instance-item">',
        '<div class="instance-head">',
        `<span class="instance-title">${escapeHtml(container.label || "未命名容器")}</span>`,
        `<span class="badge ${current ? "good" : "warn"}">${current ? "当前" : "独立"}</span>`,
        "</div>",
        `<div class="instance-meta"><span>${escapeHtml(container.mode === "isolated" ? "独立登录环境" : "共享浏览器")}</span></div>`,
        "</div>",
      ].join("");
    })
    .join("");
}

function renderBrowserSessionDeviceStatus(data = {}) {
  const device = data.device || {};
  const error = data.error || null;
  const status = device.status || "pending";
  const statusLabels = {
    pending: "待授权",
    authorized: "已授权",
    revoked: "已撤销",
  };
  const statusTone = {
    pending: "warn",
    authorized: "good",
    revoked: "danger",
  };
  browserSessionDeviceStatusBadge.className = `badge ${statusTone[status] || "warn"}`;
  browserSessionDeviceStatusBadge.textContent = statusLabels[status] || "待授权";
  if (error?.message) {
    browserSessionDeviceStatusBox.textContent = error.message;
    browserSessionDeviceStatusBox.className = "status error";
  } else if (status === "authorized") {
    browserSessionDeviceStatusBox.textContent = "当前设备已授权，可以正常提交数据。";
    browserSessionDeviceStatusBox.className = "muted";
  } else if (status === "revoked") {
    browserSessionDeviceStatusBox.textContent = "当前设备已被撤销，无法继续提交数据。请联系运营。";
    browserSessionDeviceStatusBox.className = "status error";
  } else {
    browserSessionDeviceStatusBox.textContent = "当前设备等待运营授权，授权后才能提交数据。";
    browserSessionDeviceStatusBox.className = "status error";
  }
}

function renderBrowserSessionConnections(connections = []) {
  if (!browserSessionConnectionList) return;
  if (!connections.length) {
    browserSessionConnectionList.innerHTML = '<div class="muted">尚未分配直播大屏连接。</div>';
    return;
  }
  browserSessionConnectionList.innerHTML = connections
    .map((connection) => {
      const label = [
        connection.sourceType === "qianchuan" ? "千川" : "罗盘",
        connection.roomName,
        connection.accountName,
      ]
        .filter(Boolean)
        .join(" · ");
      const container = connection.sessionContainer || {};
      const isOwner = container.id === browserSessionContext.containerId;
      const canOpen = Boolean(connection.pageUrl && container.id);
      const migrationTargets = browserSessionContainers.filter(
        (candidate) => candidate.id && candidate.id !== container.id
      );
      const migrationControl = isOwner && migrationTargets.length
        ? [
            '<div class="field-row">',
            '<select aria-label="迁移目标浏览器容器" data-browser-session-target-id="' + escapeHtml(connection.id || "") + '">',
            migrationTargets
              .map((candidate) =>
                '<option value="' + escapeHtml(candidate.id) + '">' +
                escapeHtml(candidate.label || candidate.id) +
                "</option>"
              )
              .join(""),
            "</select>",
            '<button class="secondary" type="button" data-browser-session-migrate-id="' +
              escapeHtml(connection.id || "") + '">迁移</button>',
            "</div>",
          ].join("")
        : '<div class="instance-meta"><span>' +
          escapeHtml(
            isOwner
              ? "没有可迁移的已登记容器"
              : "迁移需在当前归属浏览器中执行"
          ) +
          "</span></div>";
      return [
        '<div class="instance-item">',
        '<div class="instance-head">',
        '<span class="instance-title">' + escapeHtml(label) + '</span>',
        '<span class="badge ' + (canOpen ? "good" : "warn") + '">' +
          (canOpen ? escapeHtml(container.label || "已分配") : "待连接") +
          "</span>",
        "</div>",
        '<div class="instance-meta"><span>' +
          escapeHtml(canOpen ? "打开已分配浏览器" : "先在目标页面连接当前页") +
          "</span></div>",
        '<button class="secondary" type="button" data-browser-session-connection-id="' +
          escapeHtml(connection.id || "") +
          '"' + (canOpen ? "" : " disabled") + ">打开</button>",
        migrationControl,
        "</div>",
      ].join("");
    })
    .join("");
}


function renderBrowserSessionConnectionError(error) {
  if (!browserSessionConnectionList) return;
  browserSessionConnectionList.innerHTML = `<div class="muted">${escapeHtml(error?.message || "工作台浏览器会话连接读取失败。")}</div>`;
}

async function loadBrowserSessionStatus() {
  const [launcherResult, connectionsResult, deviceResult] = await Promise.allSettled([
    sendRuntimeMessage({ type: "BROWSER_SESSION_LAUNCHER_STATUS" }),
    sendRuntimeMessage({ type: "BROWSER_SESSION_CONNECTIONS_GET" }),
    sendRuntimeMessage({ type: "BROWSER_SESSION_DEVICE_STATUS" }),
  ]);
  const launcherData = launcherResult.status === "fulfilled"
    ? launcherResult.value.data || {}
    : { available: false, errorCode: "browser_session_agent_offline" };
  renderBrowserSessionStatus(launcherData);
  if (deviceResult.status === "fulfilled") {
    const status = deviceResult.value.data || {};
    renderBrowserSessionDeviceStatus(status);
    if (launcherData.available && (status.status === "unknown" || !status.device)) {
      sendRuntimeMessage({ type: "BROWSER_SESSION_ENSURE_REGISTRATION" }).catch(() => {});
    }
  } else {
    renderBrowserSessionDeviceStatus({ error: { message: "设备状态读取失败" } });
  }
  if (connectionsResult.status === "fulfilled") {
    renderBrowserSessionConnections(connectionsResult.value.data || []);
  } else {
    renderBrowserSessionConnectionError(connectionsResult.reason);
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

function accountOptions() {
  return Array.from(labAccountNameInput.options || [])
    .map((option) => normalizeScopeText(option.value))
    .filter(Boolean);
}

function readScopeInput(fallback = {}) {
  return {
    roomName:
      normalizeScopeText(labRoomNameInput.value) ||
      normalizeScopeText(fallback.roomName),
    accountName:
      normalizeScopeText(labAccountNameInput.value) ||
      normalizeScopeText(fallback.accountName),
  };
}

function requireScopeInput(fallback = {}) {
  const scope = readScopeInput(fallback);
  if (!scheduleRooms.length) {
    throw new Error("没有读取到系统直播间，请先检查工作台地址或刷新插件。");
  }
  if (!scope.roomName) {
    throw new Error("请先从系统直播间下拉框选择直播间。");
  }
  if (!selectedRoomIsKnown(scope.roomName)) {
    throw new Error(`直播间不在系统排班直播间中：${scope.roomName}`);
  }
  if (!scope.accountName) {
    throw new Error("请先选择账号（大号/小号）。执行器需要用账号匹配对应排班数据单。");
  }
  if (!accountOptions().includes(scope.accountName)) {
    throw new Error(`账号不在可选项中：${scope.accountName}`);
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
    !labRoomNameInput.value.trim() &&
    (!scheduleRooms.length || selectedRoomIsKnown(executor.roomName))
  ) {
    labRoomNameInput.value = executor.roomName;
  }
  if (executor.accountName && !labAccountNameInput.value.trim()) {
    labAccountNameInput.value = executor.accountName;
  }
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
    files: [CONTENT_SCRIPT_FILE],
  });
  await wait(500);
}

async function sendActiveTabMessage(message) {
  const tab = await getActiveTab();
  const profileId = message.payload?.profileId || selectedProfileId();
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

function renderCompetitorStatus(status = {}) {
  const tone = status.tone || (status.connected ? "good" : "warn");
  const label = status.label || (status.connected ? "buyin 已打开" : "未打开 buyin");
  competitorStatusBadge.className = `badge ${tone}`;
  competitorStatusBadge.textContent = label;
  competitorStatusBox.innerHTML = [
    '<div class="instance-foot">',
    `<span class="badge ${tone}">${escapeHtml(label)}</span>`,
    `<span title="${escapeHtml(status.pageUrl || "")}">${escapeHtml(
      status.pageTitle || "未检测到 buyin 页面"
    )}</span>`,
    "</div>",
    status.error ? `<div class="muted">${escapeHtml(status.error)}</div>` : "",
  ].join("");
}

async function loadCompetitorStatus() {
  try {
    const response = await sendRuntimeMessage({ type: "COMPETITOR_STATUS" });
    renderCompetitorStatus(response.data || {});
  } catch (error) {
    renderCompetitorStatus({
      tone: "bad",
      label: "检测失败",
      error: error.message || "无法检测 buyin 页面",
    });
  }
}

function renderCaptureLabSchedule(executors = []) {
  const safeExecutors = (Array.isArray(executors) ? executors : []).sort((left, right) => {
    if (left.enabled !== right.enabled) return left.enabled ? -1 : 1;
    return new Date(right.updatedAt || 0).getTime() - new Date(left.updatedAt || 0).getTime();
  });
  renderLabControls();
  if (!safeExecutors.length) {
    captureLabScheduleBox.innerHTML = [
      '<div class="instance-foot">',
      '<span class="badge warn">未注册</span>',
      `<span>${escapeHtml(
        queueStatusLabel()
      )}</span>`,
      "</div>",
      '<div class="muted">展开下方“注册或调整当前页”即可新增执行器。</div>',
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
      const lastStatus =
        executor.lastStatus === "succeeded"
          ? "上次成功"
          : executor.lastStatus === "failed"
            ? "上次失败"
            : "暂无结果";
      const bindingText = hasScope
        ? `${executor.roomName} · ${executor.accountName}`
        : "缺直播间/账号";
      const nextRun = executor.enabled ? formatScheduleNextRun(executor) : "已停止";
      const autoFollow = isAutoFollowProfile(executor.profileId) && executor.followMode !== "strict";
      const followText = autoFollow ? "自动跟随新一轮直播" : "严格匹配当前页面";
      const reidentifyAction = autoFollow
        ? `<button class="mini-button" data-reidentify-instance="${escapeHtml(executor.id)}">重新识别</button>`
        : "";
      const updateLabel = autoFollow ? "修改绑定" : "更新绑定";
      return [
        '<div class="instance-item">',
        '<div class="instance-head">',
        `<span class="instance-title" title="${escapeHtml(executor.name || "")}">${escapeHtml(
          executor.name || executor.profileLabel || "采集执行器"
        )}</span>`,
        '<div class="instance-actions">',
        `<span class="switch-state">${executor.enabled ? "已开启" : "已停止"}</span>`,
        `<button class="switch-control ${executor.enabled ? "is-on" : ""}" type="button" role="switch" aria-checked="${
          executor.enabled ? "true" : "false"
        }" aria-label="${escapeHtml(
          `${executor.enabled ? "关闭" : "开启"}${executor.name || executor.profileLabel || "采集执行器"}定时`
        )}" data-toggle-instance="${escapeHtml(executor.id)}" data-enabled="${
          executor.enabled ? "true" : "false"
        }"><span class="switch-thumb"></span></button>`,
        "</div>",
        "</div>",
        '<div class="instance-meta">',
        `<span title="${escapeHtml(bindingText)}">${escapeHtml(bindingText)}</span>`,
        `<span>${escapeHtml(executor.profileLabel || profileLabel(executor.profileId))}</span>`,
        `<span>${escapeHtml(followText)}</span>`,
        "</div>",
        '<div class="instance-foot">',
        `<span class="badge ${pageTone}">${escapeHtml(pageLabel)}</span>`,
        `<span>${escapeHtml(nextRun)}</span>`,
        `<span>${escapeHtml(lastStatus)}</span>`,
        "</div>",
        executor.lastError
          ? `<div class="muted">${escapeHtml(executor.lastError)}</div>`
          : "",
        '<div class="item-actions">',
        `<button class="mini-button" data-open-instance="${escapeHtml(executor.id)}" title="${escapeHtml(
          pageTitle
        )}" ${canOpenPage ? "" : "disabled"}>打开</button>`,
        reidentifyAction,
        `<button class="mini-button" data-update-instance="${escapeHtml(executor.id)}">${updateLabel}</button>`,
        `<button class="mini-button" data-run-instance="${escapeHtml(executor.id)}">采集</button>`,
        `<button class="mini-button danger" data-remove-instance="${escapeHtml(executor.id)}">移除</button>`,
        "</div>",
        "</div>",
      ].join("");
    })
    .join("");
  captureLabScheduleBox.innerHTML = [
    '<div class="instance-foot">',
    `<span>${enabledCount} 个运行中 / 共 ${safeExecutors.length} 个</span>`,
    `<span class="badge ${queueStatusTone()}">${escapeHtml(
      queueStatusLabel()
    )}</span>`,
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
  const selected = preferredProfileId || labProfileSelect.value || "qianchuan_material";
  captureProfiles = (profiles.length ? profiles : captureProfiles).filter(
    (profile) => profile.id !== "compass_live_dashboard"
  );
  labProfileSelect.innerHTML = captureProfiles
    .map(
      (profile) =>
        `<option value="${escapeHtml(profile.id)}">${escapeHtml(profile.label)}</option>`
    )
    .join("");
  labProfileSelect.value = captureProfiles.some((profile) => profile.id === selected)
    ? selected
    : captureProfiles[0]?.id || "qianchuan_material";
}

function renderScheduleRoomOptions(rooms = []) {
  const previousValue = normalizeScopeText(labRoomNameInput.value);
  const seen = new Set();
  scheduleRooms = (Array.isArray(rooms) ? rooms : [])
    .map((room) => ({
      slotIndex: Number(room?.slotIndex ?? room?.slot_index ?? 0),
      name: normalizeScopeText(room?.name || room),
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
  updateExecutorNamePreview();
}

function renderLabControls() {
  const matching = currentMatchingLabExecutor();
  const liveDashboardPage = detectProfileIdForUrl(currentActiveTab?.url || "") === "compass_live_dashboard";
  const materialProfileSelected = selectedProfileId() === "qianchuan_material";
  if (labMaterialOptionsBox) {
    labMaterialOptionsBox.style.display = materialProfileSelected ? "block" : "none";
  }
  labProfileSelect.disabled = liveDashboardPage;
  labRegisterButton.disabled = liveDashboardPage;
  if (labLiveDashboardNotice) labLiveDashboardNotice.hidden = !liveDashboardPage;
  if (matching) {
    syncScopeInputs(matching);
    if (labIncludeAigcInput) {
      labIncludeAigcInput.checked = true;
    }
  } else if (labIncludeAigcInput) {
    labIncludeAigcInput.checked = true;
  }
  updateExecutorNamePreview(matching || {});
}

async function loadStatus() {
  currentActiveTab = await getActiveTab().catch(() => currentActiveTab);
  const detectedProfileId = detectProfileIdForUrl(currentActiveTab?.url || "");
  const response = await sendRuntimeMessage({ type: "EXECUTOR_STATUS" });
  baseUrlInput.value = response.baseUrl || DEFAULT_BASE_URL;
  renderProfileOptions(response.captureProfiles || [], detectedProfileId);
  renderScheduleRoomOptions(response.scheduleRooms || []);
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
    labAccountNameInput.value = matching.accountName || "";
    labScheduleModeSelect.value =
      matching.scheduleMode === "half_hourly" || Number(matching.scheduleMinute) === 30
        ? "half_hourly"
        : "hourly";
    updateExecutorNamePreview(matching);
  }
  renderCaptureLabSchedule(currentCaptureLabExecutors);
  await loadCompetitorStatus();
  await loadBrowserSessionStatus().catch(() => {});
}

async function initializeActiveTabProfile() {
  currentActiveTab = await getActiveTab().catch(() => null);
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

async function openBusinessSite(site, button, label) {
  if (!button) return;
  button.disabled = true;
  setStatus("正在打开" + label + "...");
  try {
    await sendRuntimeMessage({ type: "OPEN_BUSINESS_PAGE", payload: { site } });
    setStatus("已打开" + label + "。", "success");
  } catch (error) {
    setStatus(error.message || "打开" + label + "失败", "error");
  } finally {
    button.disabled = false;
  }
}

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

browserSessionConnectionList?.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-browser-session-migrate-id]");
  const sourceId = String(button?.dataset.browserSessionMigrateId || "").trim();
  if (!button || !sourceId || button.disabled) return;
  const parent = button.closest(".instance-item");
  const target = parent?.querySelector("[data-browser-session-target-id]");
  const targetContainerId = String(target?.value || "").trim();
  if (!targetContainerId) return;
  button.disabled = true;
  try {
    await sendRuntimeMessage({
      type: "BROWSER_SESSION_CONNECTION_MIGRATE",
      payload: { sourceId, targetContainerId },
    });
    await loadBrowserSessionStatus();
    setStatus("连接已迁移到所选浏览器容器。", "success");
  } catch (error) {
    setStatus(error.message || "迁移浏览器连接失败", "error");
  } finally {
    button.disabled = false;
  }
});

browserSessionConnectionList?.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-browser-session-connection-id]");
  const sourceId = String(button?.dataset.browserSessionConnectionId || "").trim();
  if (!button || !sourceId || button.disabled) return;
  button.disabled = true;
  try {
    await sendRuntimeMessage({
      type: "BROWSER_SESSION_CONNECTION_OPEN",
      payload: { sourceId },
    });
    setStatus("已打开连接所属浏览器窗口。", "success");
  } catch (error) {
    setStatus(error.message || "打开已分配浏览器失败", "error");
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
  setStatus("正在创建独立 Chrome 窗口...");
  try {
    await sendRuntimeMessage({
      type: "BROWSER_SESSION_CONTAINER_CREATE",
      payload: { label },
    });
    browserSessionContainerLabelInput.value = "";
    setStatus("独立窗口已打开。请在新窗口安装插件并刷新配对页。", "success");
    await loadBrowserSessionStatus();
  } catch (error) {
    setStatus(error.message || "创建独立浏览器容器失败", "error");
  } finally {
    createBrowserSessionContainerButton.disabled = false;
  }
});
openQianchuanButton?.addEventListener("click", () => openBusinessSite("qianchuan", openQianchuanButton, "千川"));
openCompassButton?.addEventListener("click", () => openBusinessSite("compass", openCompassButton, "抖音罗盘"));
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

competitorDashboardButton.addEventListener("click", async () => {
  competitorDashboardButton.disabled = true;
  setStatus("正在打开系统同行对比页...");
  try {
    await chrome.tabs.create({
      url: `${normalizeBaseUrl(baseUrlInput.value)}/competitors`,
    });
    setStatus("已打开系统同行对比页。", "success");
  } catch (error) {
    setStatus(error.message || "打开系统页失败", "error");
  } finally {
    competitorDashboardButton.disabled = false;
  }
});

competitorOpenButton.addEventListener("click", async () => {
  competitorOpenButton.disabled = true;
  setStatus("正在打开 buyin 达人广场...");
  try {
    await sendRuntimeMessage({ type: "COMPETITOR_OPEN_BUYIN" });
    setStatus("已打开 buyin；登录后可采集当前列表或详情。", "success");
    await wait(800);
    await loadCompetitorStatus();
  await loadBrowserSessionStatus().catch(() => {});
  } catch (error) {
    setStatus(error.message || "打开 buyin 失败", "error");
  } finally {
    competitorOpenButton.disabled = false;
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
    const scope = requireScopeInput();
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
      const scope = requireScopeInput(executor);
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

initializeActiveTabProfile().catch(() => {});

loadStatus().catch((error) => {
  renderCaptureLabScheduleError(error);
  setStatus(error.message || "读取状态失败", "error");
});
