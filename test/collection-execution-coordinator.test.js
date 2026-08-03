const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const { createCollectionExecutionCoordinator } = require("../desktop/collector/collection-execution-coordinator");
const { createTerminalSessionRegistry } = require("../desktop/collector/terminal-session-registry");

async function createFixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "collection-execution-coordinator-"));
  let current = new Date("2026-08-03T00:00:00.000Z");
  const registry = createTerminalSessionRegistry({
    registryPath: path.join(root, "terminal-session-registry.v1.json"),
    now: () => current,
  });
  await registry.load();
  await registry.upsertSession({
    containerId: "container-1",
    label: "水泵抖店",
    installationId: "install-1",
    deviceCredential: "terminal-only-secret",
    remoteSessionId: 44,
    state: "ready",
  });
  const coordinator = createCollectionExecutionCoordinator({
    registry,
    now: () => current,
    createAttemptId: () => `attempt-${registry.listAttempts().length + 1}`,
    attemptTtlMs: 60_000,
  });
  return {
    root,
    registry,
    coordinator,
    advance(milliseconds) { current = new Date(current.getTime() + milliseconds); },
  };
}

test("同一容器只有一个活跃 attempt，结束后可签发更高 revision", async () => {
  const fixture = await createFixture();
  try {
    const first = await fixture.coordinator.issue({ containerId: "container-1", remoteSessionId: 44, runId: 91, kind: "collect" });
    assert.equal(first.revision, 1);
    assert.equal(fixture.registry.listSessions()[0].state, "busy");
    await assert.rejects(
      fixture.coordinator.issue({ containerId: "container-1", remoteSessionId: 44, runId: 92, kind: "collect" }),
      (error) => error.code === "terminal_session_registry_attempt_active"
    );
    assert.equal((await fixture.coordinator.dispatch({ attemptId: first.id, revision: first.revision })).accepted, true);
    assert.equal((await fixture.coordinator.accept({ attemptId: first.id, revision: first.revision })).accepted, true);
    assert.equal((await fixture.coordinator.finalize({ attemptId: first.id, revision: first.revision })).accepted, true);
    assert.equal(fixture.registry.listSessions()[0].state, "ready");

    const second = await fixture.coordinator.issue({ containerId: "container-1", remoteSessionId: 44, runId: 92, kind: "collect" });
    assert.equal(second.revision, 2);
    const stale = await fixture.coordinator.accept({ attemptId: first.id, revision: first.revision + 1 });
    assert.equal(stale.accepted, false);
    assert.equal(stale.reason, "stale");
  } finally {
    await fs.rm(fixture.root, { recursive: true, force: true });
  }
});

test("重启恢复时过期 attempt 只会过期一次，不能继续被接受", async () => {
  const fixture = await createFixture();
  try {
    const attempt = await fixture.coordinator.issue({ containerId: "container-1", remoteSessionId: 44, runId: 91, kind: "validation" });
    fixture.advance(61_000);
    const recovered = await fixture.coordinator.recover();
    assert.equal(recovered.expired[0].id, attempt.id);
    assert.equal(recovered.active.length, 0);
    assert.equal(fixture.registry.listSessions()[0].state, "ready");
    const late = await fixture.coordinator.accept({ attemptId: attempt.id, revision: attempt.revision });
    assert.equal(late.accepted, false);
    assert.equal(late.reason, "invalid_transition");
  } finally {
    await fs.rm(fixture.root, { recursive: true, force: true });
  }
});
