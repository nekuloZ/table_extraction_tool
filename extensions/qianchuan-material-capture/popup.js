const DEFAULT_BASE_URL = "http://159.75.92.235:27890";

const baseUrlInput = document.getElementById("baseUrl");
const taskTokenInput = document.getElementById("taskToken");
const tabTypeSelect = document.getElementById("tabType");
const captureButton = document.getElementById("captureButton");
const statusBox = document.getElementById("status");

function setStatus(message, tone = "") {
  statusBox.textContent = message;
  statusBox.className = `status ${tone}`.trim();
}

function normalizeBaseUrl(value) {
  return String(value || DEFAULT_BASE_URL).replace(/\/+$/, "");
}

async function loadSettings() {
  const settings = await chrome.storage.sync.get([
    "baseUrl",
    "taskToken",
    "tabType",
  ]);
  baseUrlInput.value = settings.baseUrl || DEFAULT_BASE_URL;
  taskTokenInput.value = settings.taskToken || "";
  tabTypeSelect.value = settings.tabType || "video";
}

async function saveSettings() {
  await chrome.storage.sync.set({
    baseUrl: normalizeBaseUrl(baseUrlInput.value),
    taskToken: taskTokenInput.value.trim(),
    tabType: tabTypeSelect.value,
  });
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error("没有找到当前页面");
  return tab;
}

async function collectMaterials(tab, tabType) {
  const response = await chrome.tabs.sendMessage(tab.id, {
    type: "QIANCHUAN_COLLECT_MATERIALS",
    tabType,
  });
  if (!response?.ok) {
    throw new Error(response?.error || "页面采集失败");
  }
  return response;
}

async function uploadMaterials({ baseUrl, taskToken, tabType, records, meta }) {
  const response = await fetch(
    `${baseUrl}/api/qianchuan-materials/tasks/${encodeURIComponent(
      taskToken
    )}/upload`,
    {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        tabType,
        records,
        rawPayload: {
          ...meta,
          uploadedBy: "qianchuan-material-capture-extension",
          uploadedAt: new Date().toISOString(),
        },
      }),
    }
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `HTTP ${response.status}`);
  }
  return data.data;
}

captureButton.addEventListener("click", async () => {
  const baseUrl = normalizeBaseUrl(baseUrlInput.value);
  const taskToken = taskTokenInput.value.trim();
  const tabType = tabTypeSelect.value;

  if (!taskToken) {
    setStatus("请先填写工作台生成的任务 token。", "error");
    return;
  }

  captureButton.disabled = true;
  setStatus("正在读取当前千川页面...");
  try {
    await saveSettings();
    const tab = await getActiveTab();
    const collected = await collectMaterials(tab, tabType);
    if (!collected.records.length) {
      throw new Error("当前页面没有识别到素材表格，请确认已打开素材 tab。");
    }
    const result = await uploadMaterials({
      baseUrl,
      taskToken,
      tabType,
      records: collected.records,
      meta: {
        pageUrl: tab.url,
        pageTitle: tab.title,
        tableCount: collected.meta?.tableCount || 0,
        recordCount: collected.records.length,
      },
    });
    setStatus(
      `上传成功：${result.batches?.[0]?.totalItems || collected.records.length} 条素材。`,
      "success"
    );
  } catch (error) {
    setStatus(error.message || "抓取失败", "error");
  } finally {
    captureButton.disabled = false;
  }
});

loadSettings();
