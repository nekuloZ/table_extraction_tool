const elements = {
  refresh: document.querySelector("#refresh-button"),
  addSession: document.querySelector("#add-session-button"),
  emptyAddSession: document.querySelector("#empty-add-session-button"),
  runtimeStatus: document.querySelector("#runtime-status"),
  error: document.querySelector("#runtime-error"),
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

function terminalStatusLabel(status = {}) {
  if (status.status !== "running") {
    const reason = String(status.lastError?.message || "终端暂未连接").trim();
    return `终端未连接：${reason}`;
  }
  const pending = Number(status.pendingTerminalSessionOutbox) || 0;
  if (!pending) return "终端已连接 · 工作台已同步";
  const reason = String(status.lastError?.message || status.lastCollectionHeartbeatError?.message || "等待下一次自动重试").trim();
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
