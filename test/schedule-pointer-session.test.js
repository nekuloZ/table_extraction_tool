const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const moduleUrl = pathToFileURL(
  path.join(
    __dirname,
    "..",
    "frontend",
    "dashboard",
    "src",
    "schedule",
    "lib",
    "pointer-session.js"
  )
).href;

function createTarget() {
  const listeners = new Map();
  const calls = [];
  return {
    listeners,
    calls,
    addEventListener(type, handler, options) {
      calls.push({ method: "add", type, options });
      listeners.set(type, handler);
    },
    removeEventListener(type, handler) {
      calls.push({ method: "remove", type });
      if (listeners.get(type) === handler) {
        listeners.delete(type);
      }
    },
  };
}

test("指针会话在 pointerup 时只提交一次并清理监听", async () => {
  const { startPointerSession } = await import(moduleUrl);
  const target = createTarget();
  const events = [];
  const session = { type: "drag", id: 1 };

  const control = startPointerSession({
    target,
    session,
    onMove: (event, activeSession) =>
      events.push(["move", event.clientX, activeSession]),
    onUp: (event, activeSession) =>
      events.push(["up", event.clientX, activeSession]),
  });

  target.listeners.get("pointermove")({ clientX: 10 });
  target.listeners.get("pointerup")({ clientX: 20 });
  control.stop();

  assert.deepEqual(events, [
    ["move", 10, session],
    ["up", 20, session],
  ]);
  assert.equal(target.listeners.has("pointermove"), false);
  assert.equal(target.listeners.has("pointerup"), false);
  assert.equal(
    target.calls.filter((call) => call.method === "remove" && call.type === "pointermove")
      .length,
    1
  );
});

test("指针会话 stop 可重复执行且不会触发回调", async () => {
  const { startPointerSession } = await import(moduleUrl);
  const target = createTarget();
  let moveCount = 0;
  let upCount = 0;

  const control = startPointerSession({
    target,
    session: { type: "resize" },
    onMove: () => {
      moveCount += 1;
    },
    onUp: () => {
      upCount += 1;
    },
  });

  control.stop();
  control.stop();

  assert.equal(moveCount, 0);
  assert.equal(upCount, 0);
  assert.equal(target.listeners.has("pointermove"), false);
  assert.equal(target.listeners.has("pointerup"), false);
  assert.equal(
    target.calls.filter((call) => call.method === "remove" && call.type === "pointerup")
      .length,
    1
  );
});

test("指针会话缺少 target 时安全降级", async () => {
  const { startPointerSession } = await import(moduleUrl);
  const session = { type: "create" };

  const control = startPointerSession({
    target: null,
    session,
    onMove: () => {
      throw new Error("should not move");
    },
    onUp: () => {
      throw new Error("should not complete");
    },
  });

  assert.equal(control.session, session);
  assert.doesNotThrow(() => control.stop());
});

test("指针会话在 pointercancel 时取消并清理，不提交 pointerup", async () => {
  const { startPointerSession } = await import(moduleUrl);
  const target = createTarget();
  const events = [];
  const session = { type: "create", id: 2 };

  startPointerSession({
    target,
    session,
    onMove: () => events.push("move"),
    onUp: () => events.push("up"),
    onCancel: (event, activeSession) =>
      events.push(["cancel", event.reason, activeSession]),
  });

  target.listeners.get("pointercancel")({ reason: "scroll" });

  assert.deepEqual(events, [["cancel", "scroll", session]]);
  assert.equal(target.listeners.has("pointermove"), false);
  assert.equal(target.listeners.has("pointerup"), false);
  assert.equal(target.listeners.has("pointercancel"), false);
  assert.equal(
    target.calls.filter(
      (call) => call.method === "remove" && call.type === "pointercancel"
    ).length,
    1
  );
});
