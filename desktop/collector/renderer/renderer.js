const elements = {
  pageTitle: document.querySelector("#page-title"),
  pageDescription: document.querySelector("#page-description"),
  refresh: document.querySelector("#refresh-button"),
  addSession: document.querySelector("#add-session-button"),
  emptyAddSession: document.querySelector("#empty-add-session-button"),
  systemInfoButton: document.querySelector("#system-info-button"),
  runtimeStatus: document.querySelector("#runtime-status"),
  error: document.querySelector("#runtime-error"),
  sessionsPage: document.querySelector("#sessions-page"),
  systemInfoPage: document.querySelector("#system-info-page"),
  systemInfoRefresh: document.querySelector("#system-info-refresh-button"),
  systemInfoStatus: document.querySelector("#system-info-status"),
  systemInfoWarnings: document.querySelector("#system-info-warnings"),
  terminalInfoList: document.querySelector("#terminal-info-list"),
  agentInfoList: document.querySelector("#agent-info-list"),
  connectionInfoList: document.querySelector("#connection-info-list"),
  sourcesList: document.querySelector("#sources-list"),
  sourcesEmpty: document.querySelector("#sources-empty"),
  renameDialog: document.querySelector("#rename-dialog"),
  renameForm: document.querySelector("#rename-session-form"),
  renameInput: document.querySelector("#rename-session-label"),
  renameCancel: document.querySelector("#rename-session-cancel"),
  deleteDialog: document.querySelector("#delete-dialog"),
  deleteForm: document.querySelector("#delete-session-form"),
  deleteCancel: document.querySelector("#delete-session-cancel"),
};

let currentStatus = null;
let currentPage = "sessions";
let dialogTarget = null;
let lastTrigger = null;

function formatTime(value) {
  if (!value) return "尚未确认";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "尚未确认";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function formatVersion(value, fallback = "未确认") {
  return String(value || "").trim() || fallback;
}

function renderInfoList(list, rows) {
  list.replaceChildren();
  for (const [label, value] of rows) {
    const row = document.createElement("div");
    const term = document.createElement("dt");
    const description = document.createElement("dd");
    term.textContent = label;
    description.textContent = formatVersion(value);
    row.append(term, description);
    list.append(row);
  }
}

function renderSystemInfo(info) {
  const warnings = Array.isArray(info?.warnings) ? info.warnings : [];
  elements.systemInfoWarnings.replaceChildren();
  elements.systemInfoWarnings.hidden = warnings.length === 0;
  if (warnings.length) {
    const list = document.createElement("ul");
    for (const warning of warnings) {
      const item = document.createElement("li");
      item.textContent = warning?.message || "系统信息存在无法确认的项目。";
      list.append(item);
    }
    elements.systemInfoWarnings.append(list);
  }
  const terminal = info?.terminal || {};
  const agent = info?.browserSessionAgent || {};
  const collection = info?.collection || {};
  renderInfoList(elements.terminalInfoList, [
    ["终端版本", terminal.version],
    ["运行来源", terminal.source?.label],
    ["运行路径", terminal.executablePath],
  ]);
  renderInfoList(elements.agentInfoList, [
    ["代理版本", agent.version],
    ["页面采集插件", agent.extensionVersion],
    ["安装路径", agent.rootPath],
  ]);
  renderInfoList(elements.connectionInfoList, [
    ["采集协议", `v${formatVersion(collection.protocolVersion)}`],
    ["工作台", collection.workbenchUrl],
    ["连接状态", collection.status === "connected" ? "已连接" : "未连接"],
    ["上次轮询", formatTime(collection.lastPollAt)],
    ["待同步通知", `${Number(collection.pendingTerminalSessionOutbox) || 0} 项`],
    ["待提交采集结果", `${Number(collection.pendingCollectionReports) || 0} 项`],
    ["待人工核对结果", `${Number(collection.collectionReportConflicts) || 0} 项`],
  ]);
  elements.systemInfoStatus.textContent = `已读取 ${formatTime(info?.checkedAt)}`;
}

function setPage(page) {
  currentPage = page;
  const showingSystemInfo = page === "system";
  elements.sessionsPage.hidden = showingSystemInfo;
  elements.systemInfoPage.hidden = !showingSystemInfo;
  elements.runtimeStatus.hidden = showingSystemInfo;
  elements.error.hidden = showingSystemInfo || !currentStatus?.lastError?.message;
  elements.addSession.hidden = showingSystemInfo;
  elements.refresh.hidden = showingSystemInfo;
  elements.pageTitle.textContent = showingSystemInfo ? "系统信息" : "抖店会话";
  elements.pageDescription.textContent = showingSystemInfo
    ? "确认当前终端是否来自正确的安装包，以及浏览器会话代理、插件和协议版本。"
    : "本机管理抖店登录态；同行目标、品类和采集任务在网页工作台配置。";
  elements.systemInfoButton.textContent = showingSystemInfo ? "会话管理" : "系统信息";
}

function terminalStatusLabel(status = {}) {
  if (status.status !== "running") {
    const reason = String(status.lastError?.message || "终端暂未连接").trim();
    return `终端未连接：${reason}`;
  }
  const pending = Number(status.pendingTerminalSessionOutbox) || 0;
  const sessions = (status.terminalSessions || []).filter((session) => session.remoteSessionId && !["retiring", "retired"].includes(session.state));
  const connected = sessions.filter((session) => session.connection?.connected).length;
  if (!sessions.length) return "终端运行中 · 尚无已登记会话";
  if (connected !== sessions.length) return `工作台已确认 ${connected}/${sessions.length} 个会话 · 其余连接待重试`;
  if (!pending) return "终端已连接 · 工作台已确认";
  const reason = String(status.lastError?.message || "等待下一次自动重试").trim();
  return `终端已连接 · 工作台同步待重试（${pending} 项）：${reason}`;
}

function sessionMetaLabel(source = {}, view = {}) {
  const timestamp = formatTime(source.verifiedAt || source.confirmation?.updatedAt);
  if (view.displayState === "ready" && source.categoryConfirmation?.state === "confirmed") return `类目确认 ${timestamp}`;
  if (view.displayState === "ready") return `登录确认 ${timestamp}`;
  if (source.confirmation?.phase === "unconfirmed") return `上次确认未完成 ${timestamp}`;
  return `等待终端确认 ${timestamp}`;
}

function showError(error) {
  elements.error.hidden = false;
  elements.error.textContent = error?.message || String(error || "会话操作失败");
}

function clearError() {
  elements.error.hidden = true;
  elements.error.textContent = "";
}

function renderList(rows) {
  elements.sourcesList.replaceChildren();
  for (const row of rows) elements.sourcesList.append(sessionRow(row));
  elements.sourcesEmpty.hidden = rows.length > 0;
}

function createAction({ action, containerId, label, className = "secondary", disabled = false }) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.dataset.action = action;
  button.dataset.containerId = containerId;
  button.textContent = label;
  button.disabled = disabled;
  return button;
}

function sessionRow(source) {
  const item = document.createElement("li");
  item.className = "session-row";
  const view = source.display || {
    label: "暂时无法确认",
    primaryAction: "recheck",
    primaryLabel: "重新检测",
    primaryDisabled: false,
    canRename: true,
    canDelete: true,
    notice: "请刷新终端状态。",
  };
  const content = document.createElement("div");
  content.className = "session-content";
  const title = document.createElement("strong");
  title.textContent = source.label || "未命名抖店会话";
  const state = document.createElement("span");
  state.className = `state-badge state-${view.displayState || "unknown"}`;
  state.textContent = view.label;
  const meta = document.createElement("span");
  meta.className = "session-meta";
  meta.textContent = sessionMetaLabel(source, view);
  content.append(title, state, meta);
  const connection = document.createElement("p");
  connection.className = "session-notice";
  connection.textContent = source.connection?.connected
    ? `工作台已确认连接 · ${formatTime(source.connection.receivedAt)}`
    : `连接待确认：${source.connection?.error || "等待下一次心跳"}`;
  content.append(connection);
  if (view.notice) {
    const notice = document.createElement("p");
    notice.className = "session-notice";
    notice.textContent = view.notice;
    content.append(notice);
  }

  const actions = document.createElement("div");
  actions.className = "row-actions";
  if (view.primaryAction !== "wait") {
    actions.append(createAction({
      action: view.primaryAction,
      containerId: source.containerId,
      label: view.primaryLabel,
      className: "primary compact",
      disabled: Boolean(view.primaryDisabled),
    }));
  } else {
    actions.append(createAction({
      action: "wait",
      containerId: source.containerId,
      label: view.primaryLabel,
      className: "secondary compact",
      disabled: true,
    }));
  }
  const more = document.createElement("details");
  more.className = "more-actions";
  const summary = document.createElement("summary");
  summary.textContent = "更多";
  more.append(summary);
  const menu = document.createElement("div");
  menu.className = "more-menu";
  menu.append(
    createAction({ action: "rename", containerId: source.containerId, label: "重命名", disabled: !view.canRename }),
    createAction({ action: "delete", containerId: source.containerId, label: "删除", className: "danger", disabled: !view.canDelete })
  );
  more.append(menu);
  actions.append(more);
  item.append(content, actions);
  return item;
}

function render(status) {
  currentStatus = status || { status: "stopped", terminalSessions: [] };
  elements.runtimeStatus.textContent = terminalStatusLabel(currentStatus);
  if (currentStatus.status !== "running" && currentStatus.lastError?.message) {
    showError(currentStatus.lastError);
  } else {
    clearError();
  }
  const sessions = Array.isArray(currentStatus.terminalSessions) ? currentStatus.terminalSessions : [];
  renderList(sessions);
}

async function refreshSystemInfo() {
  elements.systemInfoRefresh.disabled = true;
  elements.systemInfoRefresh.textContent = "读取中…";
  elements.systemInfoStatus.textContent = "正在读取本机版本和连接状态…";
  try {
    renderSystemInfo(await window.collectorTerminal.getSystemInfo());
  } catch (error) {
    elements.systemInfoWarnings.hidden = false;
    elements.systemInfoWarnings.textContent = error?.message || "系统信息读取失败";
    elements.systemInfoStatus.textContent = "读取失败";
  } finally {
    elements.systemInfoRefresh.disabled = false;
    elements.systemInfoRefresh.textContent = "刷新信息";
  }
}

function sessionByContainerId(containerId) {
  return (currentStatus?.terminalSessions || []).find((session) => session.containerId === containerId) || null;
}

async function refresh() {
  elements.refresh.disabled = true;
  elements.refresh.textContent = "刷新中…";
  try {
    clearError();
    render(await window.collectorTerminal.poll());
  } catch (error) {
    showError(error);
  } finally {
    elements.refresh.disabled = false;
    elements.refresh.textContent = "刷新";
  }
}

async function createSession() {
  elements.addSession.disabled = true;
  if (elements.emptyAddSession) elements.emptyAddSession.disabled = true;
  try {
    clearError();
    const session = await window.collectorTerminal.createSession({});
    await window.collectorTerminal.startSessionLogin(session.containerId);
    render(await window.collectorTerminal.getStatus());
  } catch (error) {
    showError(error);
  } finally {
    elements.addSession.disabled = false;
    if (elements.emptyAddSession) elements.emptyAddSession.disabled = false;
  }
}

function openDialog(dialog, target, trigger) {
  dialogTarget = target;
  lastTrigger = trigger;
  dialog.showModal();
}

function closeDialog(dialog) {
  dialog.close();
}

function restoreDialogFocus() {
  dialogTarget = null;
  lastTrigger?.focus();
  lastTrigger = null;
}

elements.refresh.addEventListener("click", refresh);
elements.addSession.addEventListener("click", createSession);
elements.emptyAddSession?.addEventListener("click", createSession);
elements.systemInfoButton.addEventListener("click", async () => {
  if (currentPage === "system") {
    setPage("sessions");
    return;
  }
  setPage("system");
  await refreshSystemInfo();
});
elements.systemInfoRefresh.addEventListener("click", refreshSystemInfo);
elements.renameCancel.addEventListener("click", () => closeDialog(elements.renameDialog));
elements.deleteCancel.addEventListener("click", () => closeDialog(elements.deleteDialog));
elements.renameDialog.addEventListener("close", restoreDialogFocus);
elements.deleteDialog.addEventListener("close", restoreDialogFocus);

elements.renameForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const label = elements.renameInput.value.trim();
  if (!dialogTarget || !label) return;
  try {
    clearError();
    await window.collectorTerminal.renameSession(dialogTarget.containerId, { label });
    closeDialog(elements.renameDialog);
    render(await window.collectorTerminal.getStatus());
  } catch (error) {
    showError(error);
  }
});

elements.deleteForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!dialogTarget) return;
  try {
    clearError();
    await window.collectorTerminal.deleteSession(dialogTarget.containerId);
    closeDialog(elements.deleteDialog);
    render(await window.collectorTerminal.getStatus());
  } catch (error) {
    showError(error);
  }
});

elements.sourcesList.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const source = sessionByContainerId(button.dataset.containerId);
  if (!source) return;
  const { action } = button.dataset;
  if (action === "rename") {
    elements.renameInput.value = source.label || "";
    openDialog(elements.renameDialog, source, button);
    elements.renameInput.focus();
    return;
  }
  if (action === "delete") {
    openDialog(elements.deleteDialog, source, button);
    return;
  }
  if (action === "wait") return;
  button.disabled = true;
  try {
    clearError();
    if (action === "login" || action === "recheck") await window.collectorTerminal.startSessionLogin(source.containerId);
    if (action === "confirm_category") await window.collectorTerminal.confirmSessionCategory(source.containerId);
    if (action === "open") await window.collectorTerminal.openSession(source.containerId);
    render(await window.collectorTerminal.getStatus());
  } catch (error) {
    showError(error);
    button.disabled = false;
  }
});

window.collectorTerminal.onStatus(render);
window.collectorTerminal.getStatus().then(render).catch(() => render(null));
