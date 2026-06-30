const DEFAULT_BASE_URL = "http://159.75.92.235:27890";
const PENDING_TASK_KEY = "pendingMaterialCaptureTask";

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.sync.set({
    baseUrl: DEFAULT_BASE_URL,
  });
});

function normalizeBaseUrl(value) {
  return String(value || DEFAULT_BASE_URL).replace(/\/+$/, "");
}

async function setPendingTask(task) {
  const normalizedTask = {
    ...task,
    baseUrl: normalizeBaseUrl(task.baseUrl),
    createdAt: new Date().toISOString(),
  };
  await chrome.storage.local.set({
    [PENDING_TASK_KEY]: normalizedTask,
  });
  return normalizedTask;
}

async function getPendingTask() {
  const result = await chrome.storage.local.get([PENDING_TASK_KEY]);
  return result[PENDING_TASK_KEY] || null;
}

async function clearPendingTask() {
  await chrome.storage.local.remove([PENDING_TASK_KEY]);
}

async function uploadMaterials(task, payload) {
  const baseUrl = normalizeBaseUrl(task.baseUrl);
  const token = task.token;
  if (!token) throw new Error("缺少抓取任务 token");

  const response = await fetch(
    `${baseUrl}/api/qianchuan-materials/tasks/${encodeURIComponent(
      token
    )}/upload`,
    {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    }
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `HTTP ${response.status}`);
  }
  return data.data;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message?.type) return false;

  (async () => {
    if (message.type === "QIANCHUAN_SET_PENDING_TASK") {
      const task = await setPendingTask(message.task || {});
      sendResponse({ ok: true, task });
      return;
    }

    if (message.type === "QIANCHUAN_GET_PENDING_TASK") {
      sendResponse({ ok: true, task: await getPendingTask() });
      return;
    }

    if (message.type === "QIANCHUAN_CLEAR_PENDING_TASK") {
      await clearPendingTask();
      sendResponse({ ok: true });
      return;
    }

    if (message.type === "QIANCHUAN_UPLOAD_MATERIALS") {
      const task = message.task || (await getPendingTask());
      if (!task) throw new Error("没有待执行的素材抓取任务");
      const result = await uploadMaterials(task, message.payload || {});
      await clearPendingTask();
      sendResponse({ ok: true, data: result });
      return;
    }

    sendResponse({ ok: false, error: "未知消息类型" });
  })().catch((error) => {
    sendResponse({ ok: false, error: error.message || "插件后台处理失败" });
  });

  return true;
});
