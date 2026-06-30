const DEFAULT_BASE_URL = "http://159.75.92.235:27890";
const EXECUTOR_KEY = "captureExecutor";
const ACTIVE_TASK_KEY = "activeCaptureTask";

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.sync.set({
    baseUrl: DEFAULT_BASE_URL,
  });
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

    sendResponse({ ok: false, error: "未知消息类型" });
  })().catch((error) => {
    sendResponse({ ok: false, error: error.message || "插件后台处理失败" });
  });

  return true;
});
