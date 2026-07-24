const elements = {
  refresh: document.querySelector("#refresh-button"),
  workbench: document.querySelector("#workbench-button"),
  runtimeStatus: document.querySelector("#runtime-status"),
  endpoint: document.querySelector("#endpoint-value"),
  poll: document.querySelector("#poll-value"),
  sourceCount: document.querySelector("#source-count"),
  taskCount: document.querySelector("#task-count"),
  error: document.querySelector("#runtime-error"),
  sourcesList: document.querySelector("#sources-list"),
  sourcesEmpty: document.querySelector("#sources-empty"),
  tasksList: document.querySelector("#tasks-list"),
  tasksEmpty: document.querySelector("#tasks-empty"),
};

function formatTime(value) {
  if (!value) return "尚无记录";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "尚无记录";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);
}

function runtimeLabel(status) {
  return status === "running" ? "运行中" : "已停止";
}

function sourceLabel(source) {
  if (source.collectionSessionId) return "抖店同行采集会话";
  return source.sourceType === "buyin" ? "精选联盟 / 达人号" : "抖音罗盘 / 企业号";
}

function renderList(list, rows, createRow, empty) {
  list.replaceChildren();
  for (const row of rows) list.append(createRow(row));
  empty.hidden = rows.length > 0;
}

function sourceRow(source) {
  const item = document.createElement("li");
  item.className = "list-row";
  const name = document.createElement("strong");
  name.textContent = sourceLabel(source);
  const detail = document.createElement("span");
  detail.textContent = source.collectionSessionId
    ? `${source.label || "未命名会话"} · 容器 ${source.containerId}`
    : `${source.accountName} · ${source.containerId}`;
  const state = document.createElement("span");
  state.className = "row-state";
  if (source.reconciliation?.state === "retiring") {
    state.textContent = "正在回收";
  } else if (source.reconciliation?.state === "pending_retirement") {
    state.textContent = "待回收";
    state.title = source.reconciliation.errorMessage || "本机容器已缺失，正在等待退役确认";
  } else {
    state.textContent = source.activeTask ? `任务 ${source.activeTask.state}` : "空闲";
  }
  item.append(name, detail, state);
  return item;
}

function taskRow(task) {
  const item = document.createElement("li");
  item.className = "list-row";
  const title = document.createElement("strong");
  title.textContent = task.target?.douyinAccountId || `同行任务 #${task.id}`;
  const detail = document.createElement("span");
  detail.textContent = `${task.target?.targetKind === "enterprise" ? task.target?.primaryCategory || "企业号" : "达人号"} · ${task.triggerType || "manual"}`;
  const state = document.createElement("span");
  state.className = "row-state";
  state.textContent = task.state || task.status || "等待中";
  item.append(title, detail, state);
  return item;
}

function render(status) {
  const value = status || { status: "stopped", collectionSessions: [], activeTasks: [] };
  const sources = Array.isArray(value.collectionSessions) && value.collectionSessions.length
    ? value.collectionSessions
    : Array.isArray(value.sources) ? value.sources : [];
  const tasks = Array.isArray(value.activeTasks) ? value.activeTasks : [];
  elements.runtimeStatus.textContent = runtimeLabel(value.status);
  elements.runtimeStatus.dataset.state = value.status || "stopped";
  elements.endpoint.textContent = value.endpoint
    ? `${value.endpoint.host}:${value.endpoint.port}`
    : "未启动";
  elements.poll.textContent = formatTime(value.lastPollAt);
  elements.sourceCount.textContent = String(sources.length);
  elements.taskCount.textContent = String(tasks.length);
  elements.error.hidden = !value.lastError;
  elements.error.textContent = value.lastError?.message || "";
  renderList(elements.sourcesList, sources, sourceRow, elements.sourcesEmpty);
  renderList(elements.tasksList, tasks, taskRow, elements.tasksEmpty);
}

async function refresh() {
  elements.refresh.disabled = true;
  elements.refresh.textContent = "刷新中…";
  try {
    render(await window.collectorTerminal.poll());
  } finally {
    elements.refresh.disabled = false;
    elements.refresh.textContent = "刷新状态";
  }
}

elements.refresh.addEventListener("click", refresh);
elements.workbench.addEventListener("click", () => window.collectorTerminal.openWorkbench());
window.collectorTerminal.onStatus(render);
window.collectorTerminal.getStatus().then(render).catch(() => render(null));
