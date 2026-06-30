const DEFAULT_BASE_URL = "http://159.75.92.235:27890";

const baseUrlInput = document.getElementById("baseUrl");
const executorNameInput = document.getElementById("executorName");
const roomNameInput = document.getElementById("roomName");
const accountNameInput = document.getElementById("accountName");
const executorTypeSelect = document.getElementById("executorType");
const registerButton = document.getElementById("registerButton");
const runButton = document.getElementById("runButton");
const clearButton = document.getElementById("clearButton");
const statusBox = document.getElementById("status");
const currentExecutorBox = document.getElementById("currentExecutor");

function setStatus(message, tone = "") {
  statusBox.textContent = message;
  statusBox.className = `status ${tone}`.trim();
}

function normalizeBaseUrl(value) {
  return String(value || DEFAULT_BASE_URL).replace(/\/+$/, "");
}

function sendRuntimeMessage(message) {
  return new Promise((resolve, reject) => {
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
  });
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error("没有找到当前页面");
  return tab;
}

async function loadStatus() {
  const response = await sendRuntimeMessage({ type: "EXECUTOR_STATUS" });
  baseUrlInput.value = response.baseUrl || DEFAULT_BASE_URL;
  const executor = response.executor;
  if (!executor?.id) {
    currentExecutorBox.innerHTML =
      '<strong>未绑定执行器</strong><div class="muted">请填写直播间和账号后绑定。</div>';
    return;
  }
  executorNameInput.value = executor.name || "";
  roomNameInput.value = executor.roomName || "";
  accountNameInput.value = executor.accountName || "";
  executorTypeSelect.value = executor.executorType || "qianchuan_material";
  currentExecutorBox.innerHTML = [
    `<strong>${executor.name || "已绑定执行器"}</strong>`,
    `<div class="muted">${executor.roomName || "-"} · ${
      executor.accountName || "-"
    } · ${statusLabel(executor.status)}</div>`,
    `<div class="muted">最近心跳：${executor.heartbeatAt || "暂无"}</div>`,
  ].join("");
}

function statusLabel(status) {
  const labels = {
    online: "在线",
    idle: "空闲",
    running: "执行中",
    blocked: "受阻",
    offline: "离线",
    error: "异常",
  };
  return labels[status] || status || "未知";
}

registerButton.addEventListener("click", async () => {
  const baseUrl = normalizeBaseUrl(baseUrlInput.value);
  const roomName = roomNameInput.value.trim();
  const accountName = accountNameInput.value.trim();
  if (!roomName || !accountName) {
    setStatus("请填写直播间和账号。", "error");
    return;
  }

  registerButton.disabled = true;
  setStatus("正在绑定执行器...");
  try {
    const tab = await getActiveTab();
    const response = await sendRuntimeMessage({
      type: "EXECUTOR_REGISTER",
      payload: {
        baseUrl,
        name: executorNameInput.value.trim(),
        executorType: executorTypeSelect.value,
        roomName,
        accountName,
        pageKind: executorTypeSelect.value,
        pageUrl: tab.url,
        pageTitle: tab.title,
      },
    });
    setStatus(`绑定成功：${response.executor.name}`, "success");
    await loadStatus();
  } catch (error) {
    setStatus(error.message || "绑定失败", "error");
  } finally {
    registerButton.disabled = false;
  }
});

runButton.addEventListener("click", async () => {
  runButton.disabled = true;
  setStatus("正在唤起当前页面执行任务...");
  try {
    const tab = await getActiveTab();
    const response = await chrome.tabs.sendMessage(tab.id, {
      type: "EXECUTOR_RUN_NOW",
    });
    if (!response?.ok) {
      throw new Error(response?.error || "当前页面未响应，请确认已打开千川推广详情页。");
    }
    setStatus("已唤起执行器，请看页面右下角状态。", "success");
  } catch (error) {
    setStatus(error.message || "执行失败", "error");
  } finally {
    runButton.disabled = false;
  }
});

clearButton.addEventListener("click", async () => {
  clearButton.disabled = true;
  setStatus("正在解除绑定...");
  try {
    await sendRuntimeMessage({ type: "EXECUTOR_CLEAR" });
    setStatus("已解除本机执行器绑定。", "success");
    await loadStatus();
  } catch (error) {
    setStatus(error.message || "解除绑定失败", "error");
  } finally {
    clearButton.disabled = false;
  }
});

loadStatus().catch((error) => {
  setStatus(error.message || "读取状态失败", "error");
});
