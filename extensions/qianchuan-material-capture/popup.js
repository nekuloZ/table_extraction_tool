const DEFAULT_BASE_URL = "http://159.75.92.235:27890";

const baseUrlInput = document.getElementById("baseUrl");
const executorNameInput = document.getElementById("executorName");
const roomNameInput = document.getElementById("roomName");
const accountNameInput = document.getElementById("accountName");
const executorTypeSelect = document.getElementById("executorType");
const registerButton = document.getElementById("registerButton");
const runButton = document.getElementById("runButton");
const clearButton = document.getElementById("clearButton");
const labIntervalMinutesInput = document.getElementById("labIntervalMinutes");
const labRunButton = document.getElementById("labRunButton");
const labStartButton = document.getElementById("labStartButton");
const labStopButton = document.getElementById("labStopButton");
const statusBox = document.getElementById("status");
const currentExecutorBox = document.getElementById("currentExecutor");
const heartbeatHintBox = document.getElementById("heartbeatHint");
const captureLabScheduleBox = document.getElementById("captureLabSchedule");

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

async function sendActiveTabMessage(message) {
  const tab = await getActiveTab();
  try {
    const response = await chrome.tabs.sendMessage(tab.id, message);
    if (!response?.ok) {
      throw new Error(response?.error || "当前页面未响应");
    }
    return response;
  } catch (error) {
    if (String(error.message || "").includes("Receiving end does not exist")) {
      throw new Error("当前标签页没有采集脚本。请打开千川推广详情页后再操作，或刷新页面后重试。");
    }
    throw error;
  }
}

function labIntervalMs() {
  const minutes = Number(labIntervalMinutesInput.value || 60);
  return Math.max(1, minutes) * 60 * 1000;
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

function formatDateTime(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "暂无";
  return `${pad2(date.getMonth() + 1)}/${pad2(date.getDate())} ${pad2(
    date.getHours()
  )}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

function relativeTime(value) {
  const date = new Date(value);
  const time = date.getTime();
  if (!Number.isFinite(time)) return "暂无";
  const diffMs = Date.now() - time;
  if (diffMs < 90 * 1000) return "刚刚";
  const minutes = Math.round(diffMs / 60000);
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  return formatDateTime(value);
}

function heartbeatState(heartbeatAt) {
  const date = new Date(heartbeatAt);
  const time = date.getTime();
  if (!Number.isFinite(time)) {
    return {
      tone: "warn",
      label: "等待心跳",
      hint: "打开千川推广详情页后会立即上报心跳，之后每 1 分钟一次。",
    };
  }
  const ageMs = Date.now() - time;
  if (ageMs <= 2 * 60 * 1000) {
    return {
      tone: "good",
      label: "在线",
      hint: "页面脚本正在运行，定时抓取具备触发条件。",
    };
  }
  if (ageMs <= 5 * 60 * 1000) {
    return {
      tone: "warn",
      label: "可能休眠",
      hint: "心跳有延迟，建议保持千川标签页打开并可见。",
    };
  }
  return {
    tone: "bad",
    label: "心跳断开",
    hint: "超过 5 分钟未上报，定时抓取大概率不会触发。",
  };
}

function renderHeartbeatHint(executor) {
  if (!executor?.id) {
    heartbeatHintBox.innerHTML = [
      '<div class="state-row"><span class="state-label">心跳状态</span><span class="badge warn">未绑定</span></div>',
      '<div class="muted">绑定执行器并打开千川推广详情页后，页面会立即上报心跳，之后每 1 分钟一次。</div>',
    ].join("");
    return;
  }

  const state = heartbeatState(executor.heartbeatAt);
  heartbeatHintBox.innerHTML = [
    `<div class="state-row"><span class="state-label">心跳状态</span><span class="badge ${state.tone}">${state.label}</span></div>`,
    `<div class="state-row"><span class="state-label">最近心跳</span><span class="state-value">${relativeTime(
      executor.heartbeatAt
    )}</span></div>`,
    `<div class="muted">${state.hint}</div>`,
  ].join("");
}

function nextAlignedDelay(intervalMs, nowMs = Date.now()) {
  const safeIntervalMs = Math.max(60 * 1000, Number(intervalMs || 0));
  const remainder = nowMs % safeIntervalMs;
  return remainder === 0 ? 0 : safeIntervalMs - remainder;
}

function formatNextNaturalRun(intervalMs) {
  const next = new Date(Date.now() + nextAlignedDelay(intervalMs));
  return `${pad2(next.getHours())}:${pad2(next.getMinutes())}`;
}

function naturalScheduleRule(intervalMs) {
  const minutes = Math.max(1, Math.round(Number(intervalMs || 0) / 60000));
  if (minutes === 60) return "60 分钟 = 每个整点 00 分触发";
  if (60 % minutes === 0) {
    const points = [];
    for (let minute = 0; minute < 60; minute += minutes) {
      points.push(`${pad2(minute)} 分`);
    }
    return `${minutes} 分钟 = 每小时 ${points.join(" / ")}触发`;
  }
  return `${minutes} 分钟 = 按自然时钟对齐，不从点击时刻倒计时`;
}

function renderCaptureLabSchedule(schedule) {
  if (!schedule?.enabled) {
    captureLabScheduleBox.innerHTML = [
      '<div class="state-row"><span class="state-label">定时状态</span><span class="badge warn">未开启</span></div>',
      '<div class="state-row"><span class="state-label">触发规则</span><span class="state-value">自然整点</span></div>',
      '<div class="muted">60 分钟 = 每个整点 00 分；不是从点击“开始”后倒计时。</div>',
    ].join("");
    return;
  }

  const intervalMs = schedule.intervalMs || labIntervalMs();
  captureLabScheduleBox.innerHTML = [
    '<div class="state-row"><span class="state-label">定时状态</span><span class="badge good">已开启</span></div>',
    `<div class="state-row"><span class="state-label">触发规则</span><span class="state-value">${naturalScheduleRule(
      intervalMs
    )}</span></div>`,
    `<div class="state-row"><span class="state-label">下次抓取</span><span class="state-value">${formatNextNaturalRun(
      intervalMs
    )}</span></div>`,
    '<div class="muted">后台会在自然刻度唤醒；成功、失败、找不到页面都会写入采集实验台。</div>',
  ].join("");
}

async function loadStatus() {
  const response = await sendRuntimeMessage({ type: "EXECUTOR_STATUS" });
  baseUrlInput.value = response.baseUrl || DEFAULT_BASE_URL;
  const executor = response.executor;
  renderHeartbeatHint(executor);
  renderCaptureLabSchedule(response.captureLabSchedule);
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
    `<strong>${escapeHtml(executor.name || "已绑定执行器")}</strong>`,
    `<div class="muted">${escapeHtml(executor.roomName || "-")} · ${
      escapeHtml(executor.accountName || "-")
    } · ${statusLabel(executor.status)}</div>`,
    `<div class="muted">最近心跳：${formatDateTime(executor.heartbeatAt)}</div>`,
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
    await sendActiveTabMessage({
      type: "EXECUTOR_RUN_NOW",
    });
    setStatus("已唤起执行器，请看页面右下角状态。", "success");
  } catch (error) {
    setStatus(error.message || "执行失败", "error");
  } finally {
    runButton.disabled = false;
  }
});

labRunButton.addEventListener("click", async () => {
  labRunButton.disabled = true;
  setStatus("正在执行一次采集实验...");
  try {
    await sendActiveTabMessage({
      type: "CAPTURE_LAB_RUN_ONCE",
      payload: {
        intervalMs: labIntervalMs(),
        tabs: ["live_room", "video"],
      },
    });
    setStatus("实验抓取已完成，结果已上传到采集实验台。", "success");
  } catch (error) {
    setStatus(error.message || "实验抓取失败", "error");
  } finally {
    labRunButton.disabled = false;
  }
});

labStartButton.addEventListener("click", async () => {
  labStartButton.disabled = true;
  setStatus("正在启动定时采集实验...");
  try {
    const tab = await getActiveTab();
    await sendRuntimeMessage({
      type: "CAPTURE_LAB_START",
      payload: {
        intervalMs: labIntervalMs(),
        tabs: ["live_room", "video"],
        pageUrl: tab.url,
        pageTitle: tab.title,
      },
    });
    setStatus("定时实验已启动，插件后台会按自然整点抓取。保持千川页面打开即可。", "success");
    await loadStatus();
  } catch (error) {
    setStatus(error.message || "启动定时实验失败", "error");
  } finally {
    labStartButton.disabled = false;
  }
});

labStopButton.addEventListener("click", async () => {
  labStopButton.disabled = true;
  setStatus("正在停止定时采集实验...");
  try {
    await sendRuntimeMessage({ type: "CAPTURE_LAB_STOP" });
    setStatus("定时实验已停止。", "success");
    await loadStatus();
  } catch (error) {
    setStatus(error.message || "停止实验失败", "error");
  } finally {
    labStopButton.disabled = false;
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
