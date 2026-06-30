const DEFAULT_BASE_URL = "http://159.75.92.235:27890";
const EXECUTOR_KEY = "captureExecutor";
const ACTIVE_TASK_KEY = "activeCaptureTask";
const CAPTURE_LAB_CONFIG_KEY = "captureLabSchedule";
const CAPTURE_LAB_ALARM_NAME = "capture-lab-scheduled-run";
const DEFAULT_CAPTURE_LAB_INTERVAL_MS = 60 * 60 * 1000;

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.sync.set({
    baseUrl: DEFAULT_BASE_URL,
  });
  restoreCaptureLabAlarm();
});

chrome.runtime.onStartup.addListener(() => {
  restoreCaptureLabAlarm();
});

function normalizeBaseUrl(value) {
  return String(value || DEFAULT_BASE_URL).replace(/\/+$/, "");
}

async function getBaseUrl() {
  const settings = await chrome.storage.sync.get(["baseUrl"]);
  return normalizeBaseUrl(settings.baseUrl);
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
    throw new Error("当前插件没有 alarms 权限，请在 chrome://extensions 重新加载扩展后再启动定时实验。");
  }
  return alarms;
}

async function getCaptureLabConfig() {
  const result = await chrome.storage.local.get([CAPTURE_LAB_CONFIG_KEY]);
  return result[CAPTURE_LAB_CONFIG_KEY] || null;
}

async function saveCaptureLabConfig(config) {
  await chrome.storage.local.set({ [CAPTURE_LAB_CONFIG_KEY]: config });
}

async function clearCaptureLabConfig() {
  await chrome.storage.local.remove([CAPTURE_LAB_CONFIG_KEY]);
}

function nextAlignedCaptureDelay(intervalMs, nowMs = Date.now()) {
  const safeIntervalMs = Math.max(60 * 1000, Number(intervalMs || 0));
  const remainder = nowMs % safeIntervalMs;
  return remainder === 0 ? 0 : safeIntervalMs - remainder;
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

async function queryTabs(query) {
  return chrome.tabs.query(query);
}

async function activeTab() {
  const [tab] = await queryTabs({ active: true, currentWindow: true });
  return tab || null;
}

async function findCaptureLabTab(config = {}) {
  const tabs = await queryTabs({
    url: "https://qianchuan.jinritemai.com/uni-prom/detail*",
  });
  if (!tabs.length) return null;
  if (config.pageUrl) {
    return (
      tabs.find((tab) => sameQianchuanTaskUrl(tab.url, config.pageUrl)) ||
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
  return requestJson("/api/capture-lab/runs", {
    method: "POST",
    body: input,
  });
}

async function uploadCaptureLabFailure(config, errorCode, errorMessage) {
  const now = new Date().toISOString();
  const tabs =
    Array.isArray(config?.tabs) && config.tabs.length
      ? config.tabs
      : ["live_room", "video"];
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
      configuredPageUrl: config?.pageUrl || "",
    },
  });
}

async function sendTabMessage(tabId, message) {
  return chrome.tabs.sendMessage(tabId, message);
}

async function runScheduledCaptureLab() {
  const config = await getCaptureLabConfig();
  if (!config?.enabled) return null;
  const tab = await findCaptureLabTab(config);
  if (!tab?.id) {
    await uploadCaptureLabFailure(
      config,
      "capture_lab_no_tab",
      "没有找到已打开的千川推广详情页"
    );
    return null;
  }

  try {
    const response = await sendTabMessage(tab.id, {
      type: "CAPTURE_LAB_RUN_SCHEDULED",
      payload: {
        intervalMs: config.intervalMs,
        tabs: config.tabs || ["live_room", "video"],
      },
    });
    if (!response?.ok) {
      await uploadCaptureLabFailure(
        {
          ...config,
          pageUrl: tab.url || config.pageUrl,
          pageTitle: tab.title || config.pageTitle,
        },
        "capture_lab_tab_failed",
        response?.error || "千川页面采集脚本执行失败"
      );
    }
    return response;
  } catch (error) {
    await uploadCaptureLabFailure(
      {
        ...config,
        pageUrl: tab.url || config.pageUrl,
        pageTitle: tab.title || config.pageTitle,
      },
      "capture_lab_tab_unreachable",
      error.message || "千川页面采集脚本未响应"
    );
    return null;
  }
}

async function startCaptureLabSchedule(input = {}) {
  const alarms = requireAlarmApi();
  const tab = await activeTab();
  const pageUrl = input.pageUrl || tab?.url || "";
  if (!isQianchuanCaptureUrl(pageUrl)) {
    throw new Error("请先打开千川推广详情页，再启动定时实验。");
  }
  const intervalMs = Math.max(
    60 * 1000,
    Number(input.intervalMs || DEFAULT_CAPTURE_LAB_INTERVAL_MS)
  );
  const delayMs = nextAlignedCaptureDelay(intervalMs);
  const nextRunAt = new Date(Date.now() + delayMs).toISOString();
  const config = {
    enabled: true,
    intervalMs,
    tabs: input.tabs || ["live_room", "video"],
    pageUrl,
    pageTitle: input.pageTitle || tab?.title || "",
    nextRunAt,
    updatedAt: new Date().toISOString(),
  };
  await saveCaptureLabConfig(config);
  await alarms.clear(CAPTURE_LAB_ALARM_NAME);
  alarms.create(CAPTURE_LAB_ALARM_NAME, {
    when: Date.now() + delayMs,
    periodInMinutes: intervalMs / 60000,
  });
  return config;
}

async function stopCaptureLabSchedule() {
  await alarmApi()?.clear?.(CAPTURE_LAB_ALARM_NAME);
  await clearCaptureLabConfig();
  return { enabled: false };
}

async function restoreCaptureLabAlarm() {
  const alarms = alarmApi();
  if (!alarms?.create) return null;
  const config = await getCaptureLabConfig();
  if (!config?.enabled) return null;
  const intervalMs = Math.max(
    60 * 1000,
    Number(config.intervalMs || DEFAULT_CAPTURE_LAB_INTERVAL_MS)
  );
  const delayMs = nextAlignedCaptureDelay(intervalMs);
  alarms.create(CAPTURE_LAB_ALARM_NAME, {
    when: Date.now() + delayMs,
    periodInMinutes: intervalMs / 60000,
  });
  return config;
}

alarmApi()?.onAlarm?.addListener((alarm) => {
  if (alarm?.name !== CAPTURE_LAB_ALARM_NAME) return;
  runScheduledCaptureLab().catch(() => {});
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message?.type) return false;

  (async () => {
    if (message.type === "EXECUTOR_REGISTER") {
      const executor = await registerExecutor(message.payload || {});
      sendResponse({ ok: true, executor });
      return;
    }

    if (message.type === "EXECUTOR_STATUS") {
      sendResponse({
        ok: true,
        executor: await getExecutor(),
        baseUrl: await getBaseUrl(),
        captureLabSchedule: await getCaptureLabConfig(),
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

    if (message.type === "CAPTURE_LAB_START") {
      sendResponse({
        ok: true,
        data: await startCaptureLabSchedule(message.payload || {}),
      });
      return;
    }

    if (message.type === "CAPTURE_LAB_STOP") {
      sendResponse({ ok: true, data: await stopCaptureLabSchedule() });
      return;
    }

    sendResponse({ ok: false, error: "未知消息类型" });
  })().catch((error) => {
    sendResponse({ ok: false, error: error.message || "插件后台处理失败" });
  });

  return true;
});
