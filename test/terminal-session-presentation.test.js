const assert = require("node:assert/strict");
const test = require("node:test");

const {
  nextDefaultTerminalSessionLabel,
  toTerminalSessionView,
} = require("../desktop/collector/terminal-session-presentation");

test("终端会话展示层把内部状态收敛为四种用户状态", () => {
  const cases = [
    [{ state: "created" }, "not_logged_in", "login"],
    [{ state: "login_required" }, "not_logged_in", "login"],
    [{ state: "verifying", confirmation: { phase: "confirming" } }, "verifying", "wait"],
    [{ state: "verifying" }, "verifying", "wait"],
    [{ state: "ready" }, "ready", "confirm_category"],
    [{ state: "busy" }, "ready", "confirm_category"],
    [{ state: "ready", categoryConfirmation: { state: "confirmed" } }, "ready", "open"],
    [{ state: "needs_login" }, "needs_login", "login"],
    [{ state: "retiring" }, "verifying", "wait"],
    [{ state: "unknown" }, "verifying", "wait"],
  ];
  for (const [session, displayState, primaryAction] of cases) {
    const view = toTerminalSessionView(session);
    assert.equal(view.displayState, displayState);
    assert.equal(view.primaryAction, primaryAction);
  }
});

test("未确认与删除失败只改变展示操作，不改写原始登录状态", () => {
  const unconfirmed = toTerminalSessionView({
    state: "ready",
    confirmation: { phase: "unconfirmed" },
  });
  assert.equal(unconfirmed.displayState, "ready");
  assert.equal(unconfirmed.primaryAction, "recheck");
  assert.match(unconfirmed.notice, /暂时无法确认/);

  const deletionFailed = toTerminalSessionView({
    state: "needs_login",
    deletion: { phase: "failed" },
  });
  assert.equal(deletionFailed.displayState, "needs_login");
  assert.match(deletionFailed.notice, /删除/);
});

test("已可采集会话不会被残留登录确认记录锁住重命名", () => {
  const view = toTerminalSessionView({
    state: "ready",
    confirmation: { phase: "confirming" },
    categoryConfirmation: { state: "confirmed" },
  });

  assert.equal(view.label, "已确认，可采集");
  assert.equal(view.canRename, true);
  assert.equal(view.canDelete, false);
});

test("默认抖店会话名称只取当前最大序号，不复用已删除名称", () => {
  assert.equal(nextDefaultTerminalSessionLabel([]), "抖店会话 1");
  assert.equal(nextDefaultTerminalSessionLabel([
    { label: "抖店会话 1" },
    { label: "水泵抖店" },
    { label: "抖店会话 7" },
  ]), "抖店会话 8");
});
