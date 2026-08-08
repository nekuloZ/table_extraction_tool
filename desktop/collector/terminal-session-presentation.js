const DISPLAY_STATES = Object.freeze({
  NOT_LOGGED_IN: "not_logged_in",
  VERIFYING: "verifying",
  READY: "ready",
  NEEDS_LOGIN: "needs_login",
});

function text(value) {
  return String(value || "").trim();
}

function displayForRawState(state) {
  if (["ready", "busy"].includes(state)) return DISPLAY_STATES.READY;
  if (state === "needs_login") return DISPLAY_STATES.NEEDS_LOGIN;
  if (["created", "login_required"].includes(state)) return DISPLAY_STATES.NOT_LOGGED_IN;
  // 未确认、回收中或无法识别的本机状态都不能冒充为“已登录，可用”。
  return DISPLAY_STATES.VERIFYING;
}

function sessionDisplayCopy(displayState) {
  return {
    [DISPLAY_STATES.NOT_LOGGED_IN]: { label: "未登录", primaryAction: "login", primaryLabel: "登录" },
    [DISPLAY_STATES.VERIFYING]: { label: "正在确认", primaryAction: "wait", primaryLabel: "正在确认" },
    [DISPLAY_STATES.READY]: { label: "已登录，可用", primaryAction: "open", primaryLabel: "打开" },
    [DISPLAY_STATES.NEEDS_LOGIN]: { label: "需重新登录", primaryAction: "login", primaryLabel: "重新登录" },
  }[displayState];
}

function toTerminalSessionView(session = {}) {
  const confirmation = session.confirmation && typeof session.confirmation === "object"
    ? session.confirmation
    : {};
  const deletion = session.deletion && typeof session.deletion === "object"
    ? session.deletion
    : {};
  const rawState = text(session.state).toLowerCase() || "created";
  const categoryConfirmation = session.categoryConfirmation && typeof session.categoryConfirmation === "object"
    ? session.categoryConfirmation
    : {};
  const confirmationActive = confirmation.phase === "confirming";
  const isConfirming = confirmationActive && rawState === "verifying";
  const displayState = isConfirming ? DISPLAY_STATES.VERIFYING : displayForRawState(rawState);
  const copy = sessionDisplayCopy(displayState);
  const unconfirmed = confirmation.phase === "unconfirmed";
  const deleting = deletion.phase === "deleting";
  const deleteFailed = deletion.phase === "failed";
  const isBusy = rawState === "busy" || confirmationActive || ["retiring", "retired"].includes(rawState);
  // 登录确认记录可能因终端重启停留在 confirming；当会话已经 ready 时，
  // 它不应阻止仅修改本地显示名称的操作。
  const renameLocked = ["busy", "verifying", "retiring", "retired"].includes(rawState);

  const categoryConfirmed = categoryConfirmation.state === "confirmed";
  const categoryConfirming = categoryConfirmation.state === "confirming";
  const readyNeedsCategoryConfirmation = displayState === DISPLAY_STATES.READY && !categoryConfirmed;
  return {
    displayState,
    label: categoryConfirming
      ? "正在确认类目"
      : categoryConfirmed && displayState === DISPLAY_STATES.READY
        ? "已确认，可采集"
        : readyNeedsCategoryConfirmation
          ? "已登录，待确认类目"
          : copy.label,
    primaryAction: confirmationActive && rawState === "needs_login"
      ? "open"
      : categoryConfirming
        ? "wait"
        : unconfirmed
          ? "recheck"
          : readyNeedsCategoryConfirmation
            ? "confirm_category"
            : copy.primaryAction,
    primaryLabel: confirmationActive && rawState === "needs_login"
      ? "打开登录页"
      : categoryConfirming
        ? "正在确认"
        : unconfirmed
          ? "重新检测"
          : readyNeedsCategoryConfirmation
            ? "确认可采集类目"
            : copy.primaryLabel,
    primaryDisabled: isConfirming || categoryConfirming || deleting || ["retiring", "retired"].includes(rawState),
    canRename: !renameLocked && !deleting,
    canDelete: !isBusy && !deleting,
    notice: deleteFailed
      ? "未能删除本机会话，可重试。"
      : unconfirmed
        ? "暂时无法确认，可重新检测。"
        : readyNeedsCategoryConfirmation
          ? "登录已确认；点击后读取当前店铺在电商罗盘可用的叶子类目。"
        : "",
  };
}

function nextDefaultTerminalSessionLabel(sessions = []) {
  const maximum = (Array.isArray(sessions) ? sessions : []).reduce((current, session) => {
    const match = /^抖店会话\s+(\d+)$/.exec(text(session?.label));
    return match ? Math.max(current, Number(match[1])) : current;
  }, 0);
  return `抖店会话 ${maximum + 1}`;
}

module.exports = {
  DISPLAY_STATES,
  nextDefaultTerminalSessionLabel,
  toTerminalSessionView,
};
