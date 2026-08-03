const elements = {
  refresh: document.querySelector("#refresh-button"),
  addSession: document.querySelector("#add-session-button"),
  createSessionForm: document.querySelector("#create-session-form"),
  sessionLabel: document.querySelector("#session-label"),
  createSessionSubmit: document.querySelector("#create-session-submit"),
  createSessionCancel: document.querySelector("#create-session-cancel"),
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
  return source.platform === "doudian" ? "抖店同行采集会话" : "本机会话";
}

function sessionStateLabel(state) {
  return {
    created: "待启动登录",
    login_required: "等待登录",
    verifying: "验证中",
    ready: "可采集",
    busy: "执行中",
    needs_login: "需要重新登录",
    retiring: "正在回收",
    retired: "已回收",
  }[state] || "状态未知";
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
  detail.textContent = `${source.label || "未命名会话"} · 独立浏览器容器`;
  const state = document.createElement("span");
  state.className = "row-state";
  state.textContent = sessionStateLabel(source.state);
  const actions = document.createElement("span");
  actions.className = "row-actions";
  if (["created", "login_required", "needs_login"].includes(source.state)) {
    const login = document.createElement("button");
    login.type = "button";
    login.className = "compact primary";
    login.dataset.action = "login";
    login.dataset.containerId = source.containerId;
    login.textContent = "启动登录";
    actions.append(login);
  }
  if (!['retiring', 'retired'].includes(source.state)) {
    const open = document.createElement("button");
    open.type = "button";
    open.className = "compact secondary";
    open.dataset.action = "open";
    open.dataset.containerId = source.containerId;
    open.textContent = "打开";
    actions.append(open);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "compact danger";
    remove.dataset.action = "delete";
    remove.dataset.containerId = source.containerId;
    remove.textContent = "删除";
    actions.append(remove);
  }
  item.append(name, detail, state, actions);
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
  const value = status || { status: "stopped", terminalSessions: [], activeTasks: [] };
  const sources = Array.isArray(value.terminalSessions) ? value.terminalSessions : [];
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

function showSessionForm() {
  elements.createSessionForm.hidden = false;
  elements.addSession.disabled = true;
  elements.sessionLabel.focus();
}

function hideSessionForm() {
  elements.createSessionForm.hidden = true;
  elements.addSession.disabled = false;
  elements.createSessionForm.reset();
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
elements.addSession.addEventListener("click", showSessionForm);
elements.createSessionCancel.addEventListener("click", hideSessionForm);
elements.createSessionForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const label = elements.sessionLabel.value.trim();
  if (!label) return;
  elements.createSessionSubmit.disabled = true;
  try {
    const session = await window.collectorTerminal.createSession({ label });
    await window.collectorTerminal.startSessionLogin(session.containerId);
    hideSessionForm();
    render(await window.collectorTerminal.getStatus());
  } catch (error) {
    elements.error.hidden = false;
    elements.error.textContent = error?.message || "创建本机会话失败";
  } finally {
    elements.createSessionSubmit.disabled = false;
  }
});
elements.sourcesList.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const { action, containerId } = button.dataset;
  if (action === "delete" && !window.confirm("删除会清理本机浏览器登录态，确定继续吗？")) return;
  button.disabled = true;
  try {
    if (action === "login") await window.collectorTerminal.startSessionLogin(containerId);
    if (action === "open") await window.collectorTerminal.openSession(containerId);
    if (action === "delete") await window.collectorTerminal.deleteSession(containerId);
    render(await window.collectorTerminal.getStatus());
  } catch (error) {
    elements.error.hidden = false;
    elements.error.textContent = error?.message || "会话操作失败";
    button.disabled = false;
  }
});
elements.workbench.addEventListener("click", () => window.collectorTerminal.openWorkbench());
window.collectorTerminal.onStatus(render);
window.collectorTerminal.getStatus().then(render).catch(() => render(null));
