const DEFAULT_BASE_URL = "http://159.75.92.235:27890";
const EXECUTOR_KEY = "captureExecutor";
const ACTIVE_TASK_KEY = "activeCaptureTask";
const CAPTURE_LAB_CONFIG_KEY = "captureLabSchedule";
const CAPTURE_LAB_EXECUTORS_KEY = "captureLabExecutors";
const CAPTURE_LAB_ALARM_NAME = "capture-lab-scheduled-run";
const COMPETITOR_SCHEDULE_KEY = "competitorSchedule";
const COMPETITOR_ALARM_NAME = "competitor-scheduled-backfill";
const DEFAULT_CAPTURE_LAB_INTERVAL_MS = 30 * 60 * 1000;
const DEFAULT_COMPETITOR_SCHEDULE_TIME = "03:00";
const COMPETITOR_BACKFILL_BATCH_LIMIT = 5;
const DEFAULT_CAPTURE_SCHEDULE_MINUTE = 30;
const DEFAULT_CAPTURE_SCHEDULE_MODE = "half_hourly";
const DEFAULT_CAPTURE_PROFILE_ID = "qianchuan_material";
const CONTENT_SCRIPT_FILE = "content-script.js";
const CONTENT_SCRIPT_READY_MESSAGE = "QIANCHUAN_CAPTURE_SCRIPT_PING";
const BUYIN_COMPETITOR_DEFAULT_PAGE =
  "https://buyin.jinritemai.com/dashboard/servicehall/daren-square?previous_page_name=3&previous_page_type=4";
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
const SCREENSHOT_PROFILE_IDS = new Set([
  "qianchuan_dashboard",
  "compass_live_dashboard",
]);
const CAPTURE_PAGE_PROFILES = {
  qianchuan_material: {
    id: "qianchuan_material",
    label: "千川素材页",
    tabUrlPatterns: ["https://qianchuan.jinritemai.com/uni-prom/detail*"],
    isValidUrl: isQianchuanCaptureUrl,
    sameTargetUrl: sameQianchuanTaskUrl,
    defaultTabs: ["live_room", "video", "aigc"],
  },
  qianchuan_dashboard: {
    id: "qianchuan_dashboard",
    label: "千川大屏",
    tabUrlPatterns: ["https://qianchuan.jinritemai.com/board-next*"],
    isValidUrl: isQianchuanDashboardUrl,
    sameTargetUrl: sameQianchuanDashboardUrl,
    defaultTabs: ["dashboard_screenshot"],
  },
  compass_live_dashboard: {
    id: "compass_live_dashboard",
    label: "直播大屏",
    tabUrlPatterns: ["https://compass.jinritemai.com/screen/live/talent*"],
    isValidUrl: isCompassLiveDashboardUrl,
    sameTargetUrl: sameCompassLiveDashboardUrl,
    defaultTabs: ["live_dashboard_screenshot"],
  },
};

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.sync.set({
    baseUrl: DEFAULT_BASE_URL,
  });
  restoreCaptureLabAlarm();
  restoreCompetitorAlarm();
});

chrome.runtime.onStartup.addListener(() => {
  restoreCaptureLabAlarm();
  restoreCompetitorAlarm();
});

function normalizeBaseUrl(value) {
  return String(value || DEFAULT_BASE_URL).replace(/\/+$/, "");
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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
  return normalizeBaseUrl(settings.baseUrl);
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
  if (!left?.pageUrl || !right?.pageUrl) return false;
  if (left.id && right.id && left.id === right.id) return true;
  const profile = captureProfile(left.profileId);
  if (profile.id !== captureProfile(right.profileId).id) return false;
  return (
    profile.sameTargetUrl(left.pageUrl, right.pageUrl) ||
    left.pageUrl === right.pageUrl
  );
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
  const next = nextEnabledCaptureLabExecutor(normalized, nowMs);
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
  if (!executors.some((executor) => executor.enabled)) {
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
    return (
      current.hostname === target.hostname &&
      current.pathname === target.pathname &&
      sameNonEmptySearchParam(current, target, "live_room_id")
    );
  } catch {
    return false;
  }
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

async function findCaptureLabTab(config = {}) {
  const profile = captureProfile(config.profileId);
  if (config.tabId) {
    const tab = await chrome.tabs.get(config.tabId).catch(() => null);
    if (
      tab?.id &&
      profile.isValidUrl(tab.url) &&
      (!config.pageUrl ||
        profile.sameTargetUrl(tab.url, config.pageUrl) ||
        tab.url === config.pageUrl)
    ) {
      return tab;
    }
  }
  const tabs = await queryTabs({ url: profile.tabUrlPatterns });
  if (!tabs.length) return null;
  if (config.pageUrl) {
    return (
      tabs.find((tab) => profile.sameTargetUrl(tab.url, config.pageUrl)) ||
      tabs.find((tab) => tab.url === config.pageUrl) ||
      tabs[0]
    );
  }
  return tabs[0];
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
    throw new Error(data.error || `HTTP ${response.status}`);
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
  return [
    ...new Set(
      rooms
        .map((room) => String(room?.name || room || "").trim())
        .filter(Boolean)
    ),
  ];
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
    throw new Error(data.error || `HTTP ${response.status}`);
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
  const imageDataUrl = firstImageDataUrl(input);
  if (imageDataUrl) {
    const blob = dataUrlToBlob(imageDataUrl);
    if (blob) {
      const payload = stripImageDataUrls({
        ...input,
        uploadedAt: new Date().toISOString(),
      });
      const formData = new FormData();
      formData.append("payload", JSON.stringify(payload));
      formData.append("image", blob, `${sanitizeFilenamePart(input.rawPayload?.profileId || "capture")}.png`);
      return requestFormData("/api/capture-lab/runs", formData);
    }
  }
  return requestJson("/api/capture-lab/runs", {
    method: "POST",
    body: {
      ...input,
      uploadedAt: input.uploadedAt || new Date().toISOString(),
    },
  });
}

const FORMAL_CAPTURE_ENDPOINTS = {
  compass_live_dashboard: {
    type: "screenshot",
    path: "/api/live-data-sheets/auto-upload",
  },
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
  const scopedInput = {
    ...input,
    ...scope,
    profileId,
    source: "extension",
    uploadedAt: captureUploadedAt(input),
  };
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

  if (endpoint.type === "json") {
    return requestJson(endpoint.path, {
      method: "POST",
      body: payload,
    });
  }

  const imageDataUrl = firstImageDataUrl(input);
  const blob = dataUrlToBlob(imageDataUrl);
  if (!blob) throw new Error("截图数据为空，无法上传到业务模块");

  const formData = new FormData();
  formData.append("payload", JSON.stringify(payload));
  formData.append("image", blob, fileName);
  return requestFormData(endpoint.path, formData);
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
  return SCREENSHOT_PROFILE_IDS.has(captureProfile(profileId).id);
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

  const tab = await findCaptureLabTab(config);
  if (!tab?.id) {
    return {
      tone: "bad",
      label: "页面未打开",
      detail: `没有找到定时采集绑定的${profile.label}，整点会失败。`,
      profile: captureProfileSummary(profile),
      pageUrl: config.pageUrl || "",
      pageTitle: config.pageTitle || "",
    };
  }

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
        detail: "已找到绑定页，页面脚本可通信。",
        profile: captureProfileSummary(profile),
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
  const tab = await findCaptureLabTab(config);
  if (!tab?.id) {
    await uploadCaptureLabFailure(
      config,
      "capture_lab_no_tab",
      `没有找到已打开的${profile.label}`
    );
    return { ok: false, error: `没有找到已打开的${profile.label}` };
  }

  try {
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
  setActiveCaptureExecutorStep(config, 0, 1, "manual");
  const profile = captureProfile(config.profileId);
  const tab = await findCaptureLabTab(config);
  if (!tab?.id) {
    return { ok: false, error: `没有找到已打开的${profile.label}` };
  }

  try {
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
    await saveCaptureLabExecutors(
      executors.map((executor) =>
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
    await saveCaptureLabExecutors(
      executors.map((executor) =>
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
  const updatedExecutors = executors.map((executor) => {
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
  const matchesCurrentTarget = (executor) =>
    captureLabExecutorMatchesPage(executor, profile, pageUrl);
  const existingIndex = input.instanceId
    ? executors.findIndex((executor) => executor.id === input.instanceId)
    : executors.findIndex(matchesCurrentTarget);
  const now = new Date().toISOString();
  const existing = existingIndex >= 0 ? executors[existingIndex] : null;
  const roomName = String(input.roomName || existing?.roomName || "").trim();
  const accountName = String(input.accountName || existing?.accountName || "").trim();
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
    states.push({
      ...executor,
      pageState: await getCaptureLabPageState(executor),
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
  if (input.mode === "profile_detail") {
    return captureCompetitorProfileDetail(input);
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
  if (alarm?.name === CAPTURE_LAB_ALARM_NAME) {
    enqueueCaptureExecutorJob("scheduled-capture", () => runScheduledCaptureLab(), {
      triggerType: "scheduled",
    }).catch(() => {});
    return;
  }
  if (alarm?.name === COMPETITOR_ALARM_NAME) {
    enqueueCaptureExecutorJob(
      "scheduled-competitor-backfill",
      () => runScheduledCompetitorBackfill({ triggerType: "scheduled" }),
      { triggerType: "scheduled", label: "同行定时采集" }
    ).catch(() => {});
  }
});

ensureCaptureLabAlarm().catch(() => {});
ensureCompetitorAlarm().catch(() => {});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message?.type) return false;

  (async () => {
    if (message.type === "EXECUTOR_REGISTER") {
      const executor = await registerExecutor(message.payload || {});
      sendResponse({ ok: true, executor });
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

    sendResponse({ ok: false, error: "未知消息类型" });
  })().catch((error) => {
    sendResponse({ ok: false, error: error.message || "插件后台处理失败" });
  });

  return true;
});
