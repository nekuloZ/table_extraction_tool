const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const {
  createTerminalSessionRegistry,
} = require("../desktop/collector/terminal-session-registry");

function sessionInput(overrides = {}) {
  return {
    containerId: "container-11111111-2222-4333-8444-555555555555",
    label: "水泵抖店",
    installationId: "chrome-stable",
    deviceCredential: "terminal-only-device-credential",
    remoteSessionId: 44,
    state: "ready",
    verifiedAt: "2026-08-03T00:00:00.000Z",
    ...overrides,
  };
}

test("注册表替换短暂 EPERM/EBUSY 时只重试 rename，保留同一份完整内容", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "registry-rename-retry-"));
  const registryPath = path.join(root, "registry.json");
  let writes = 0;
  let renames = 0;
  const fileSystem = {
    ...fs,
    async writeFile(...args) { writes += 1; return fs.writeFile(...args); },
    async rename(...args) {
      renames += 1;
      if (renames <= 2) throw Object.assign(new Error("fixture sharing failure"), { code: renames === 1 ? "EPERM" : "EBUSY" });
      return fs.rename(...args);
    },
  };
  try {
    const registry = createTerminalSessionRegistry({ registryPath, fileSystem });
    await registry.load();
    await registry.upsertSession(sessionInput());
    assert.equal(writes, 1);
    assert.equal(renames, 3);
    const reloaded = createTerminalSessionRegistry({ registryPath });
    await reloaded.load();
    assert.equal(reloaded.listSessions()[0].label, sessionInput().label);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test("注册表持续替换失败有上限，不删除或覆盖旧文件，后续保存仍可执行", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "registry-rename-failure-"));
  const registryPath = path.join(root, "registry.json");
  let failureCode = null;
  let failures = 0;
  const fileSystem = {
    ...fs,
    async rename(...args) {
      if (failureCode) {
        failures += 1;
        throw Object.assign(new Error("fixture rename failure"), { code: failureCode });
      }
      return fs.rename(...args);
    },
  };
  try {
    const registry = createTerminalSessionRegistry({ registryPath, fileSystem });
    await registry.load();
    await registry.upsertSession(sessionInput());
    const original = await fs.readFile(registryPath, "utf8");
    failureCode = "EPERM";
    await assert.rejects(registry.renameSession(sessionInput().containerId, "未落盘"), { code: "EPERM" });
    assert.equal(failures, 5);
    assert.equal(await fs.readFile(registryPath, "utf8"), original);
    failureCode = "ENOSPC";
    failures = 0;
    await assert.rejects(registry.renameSession(sessionInput().containerId, "磁盘不足"), { code: "ENOSPC" });
    assert.equal(failures, 1);
    assert.equal(await fs.readFile(registryPath, "utf8"), original);
    failureCode = null;
    await registry.renameSession(sessionInput().containerId, "恢复后保存");
    assert.equal(JSON.parse(await fs.readFile(registryPath, "utf8")).sessions[0].label, "恢复后保存");
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test("注册表并发保存串行落盘，重试不与后续快照共用临时文件", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "registry-rename-order-"));
  const registryPath = path.join(root, "registry.json");
  let hold = false;
  let entered;
  let release;
  const firstRename = new Promise((resolve) => { entered = resolve; });
  const resume = new Promise((resolve) => { release = resolve; });
  let writes = 0;
  const fileSystem = {
    ...fs,
    async writeFile(...args) { writes += 1; return fs.writeFile(...args); },
    async rename(...args) {
      if (hold) {
        hold = false;
        entered();
        await resume;
        throw Object.assign(new Error("fixture busy rename"), { code: "EBUSY" });
      }
      return fs.rename(...args);
    },
  };
  let results;
  try {
    const registry = createTerminalSessionRegistry({ registryPath, fileSystem });
    await registry.load();
    await registry.upsertSession(sessionInput());
    writes = 0;
    hold = true;
    const first = registry.renameSession(sessionInput().containerId, "第一次");
    await firstRename;
    const second = registry.renameSession(sessionInput().containerId, "第二次");
    results = Promise.allSettled([first, second]);
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(writes, 1, "等待替换时后续快照不得改写临时文件");
    release();
    assert.deepEqual((await results).map((result) => result.status), ["fulfilled", "fulfilled"]);
    assert.equal(writes, 2);
    const reloaded = createTerminalSessionRegistry({ registryPath });
    await reloaded.load();
    assert.equal(reloaded.listSessions()[0].label, "第二次");
    assert.equal(reloaded.listSessions()[0].revision, 3);
  } finally {
    release();
    if (results) await results;
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("终端注册表是会话唯一持久化，并且列表不暴露设备凭据", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "terminal-session-registry-"));
  const registryPath = path.join(root, "terminal-session-registry.v1.json");
  const registry = createTerminalSessionRegistry({ registryPath });
  try {
    await registry.load();
    const created = await registry.upsertSession(sessionInput());
    assert.equal(created.remoteSessionId, 44);
    assert.equal(created.deviceCredential, undefined);
    assert.equal(registry.listSessions()[0].state, "ready");
    assert.equal(registry.getSessionByRemoteId(44).containerId, sessionInput().containerId);

    const reloaded = createTerminalSessionRegistry({ registryPath });
    await reloaded.load();
    assert.equal(reloaded.listSessions()[0].label, "水泵抖店");
    assert.equal(reloaded.listSessions()[0].deviceCredential, undefined);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("旧 v2 会话配置只迁移一次，保留只读备份且不继续双写", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "terminal-session-registry-migration-"));
  const registryPath = path.join(root, "terminal-session-registry.v1.json");
  const legacyPath = path.join(root, "collector-runtime-sessions.v2.json");
  const legacy = {
    version: 2,
    sessions: [{
      collectionSessionId: 88,
      label: "旧抖店会话",
      containerId: "container-legacy",
      installationId: "install-legacy",
      deviceCredential: "legacy-device-credential",
      verification: { verifiedAt: "2026-08-01T00:00:00.000Z" },
      validation: { state: "needs_login" },
      registeredAt: "2026-08-01T00:00:00.000Z",
    }],
  };
  try {
    await fs.writeFile(legacyPath, JSON.stringify(legacy), "utf8");
    const registry = createTerminalSessionRegistry({ registryPath, legacySessionPath: legacyPath });
    const status = await registry.load();
    assert.equal(status.repairRequired, null);
    assert.equal(status.sessions[0].remoteSessionId, 88);
    assert.equal(status.sessions[0].state, "needs_login");
    assert.equal(await fs.readFile(`${legacyPath}.v2.backup`, "utf8"), JSON.stringify(legacy));

    await registry.upsertSession(sessionInput({ containerId: "container-new", remoteSessionId: 89 }));
    const legacyAfter = JSON.parse(await fs.readFile(legacyPath, "utf8"));
    assert.equal(legacyAfter.sessions.length, 1);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("损坏的旧 v2 文件停在需修复，不删除或自动重绑", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "terminal-session-registry-repair-"));
  const registryPath = path.join(root, "terminal-session-registry.v1.json");
  const legacyPath = path.join(root, "collector-runtime-sessions.v2.json");
  try {
    await fs.writeFile(legacyPath, "{broken", "utf8");
    const registry = createTerminalSessionRegistry({ registryPath, legacySessionPath: legacyPath });
    const status = await registry.load();
    assert.equal(status.repairRequired.code, "terminal_session_registry_legacy_repair_required");
    await assert.rejects(
      registry.upsertSession(sessionInput()),
      (error) => error.code === "terminal_session_registry_legacy_repair_required"
    );
    assert.equal(await fs.readFile(legacyPath, "utf8"), "{broken");
    await assert.rejects(fs.access(registryPath));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("本机 Profile 删除成功后，终端可持久化 retire tombstone 并完成远端退役", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "terminal-session-registry-outbox-"));
  const registryPath = path.join(root, "terminal-session-registry.v1.json");
  const registry = createTerminalSessionRegistry({ registryPath });
  try {
    await registry.load();
    await registry.upsertSession(sessionInput());
    const retired = await registry.retireSession(sessionInput().containerId, {
      installationId: "chrome-stable",
      deviceCredential: "terminal-only-device-credential",
      protocolVersion: 2,
    });
    assert.equal(retired.session.state, "retiring");
    assert.equal(retired.outboxItem.operation, "retire");
    assert.equal(retired.outboxItem.revision, 2);

    const persisted = JSON.parse(await fs.readFile(registryPath, "utf8"));
    assert.equal(persisted.outbox[0].operation, "retire");
    assert.equal(persisted.outbox[0].payload.deviceCredential, "terminal-only-device-credential");
    await registry.replaceExecutionSessions([]);
    assert.equal(registry.listSessions()[0].state, "retiring");
    const completed = await registry.finalizeRetirement({
      containerId: sessionInput().containerId,
      outboxId: retired.outboxItem.id,
    });
    assert.equal(completed, true);
    assert.equal(registry.listSessions().length, 0);
    assert.equal(registry.getStatus().outboxCount, 0);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("未登记远端的本机会话可以重命名和安全放弃，不误删远端退役记录", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "terminal-session-registry-local-only-"));
  const registry = createTerminalSessionRegistry({ registryPath: path.join(root, "terminal-session-registry.v1.json") });
  try {
    await registry.load();
    await registry.upsertSession(sessionInput({ remoteSessionId: null, state: "created" }));
    await registry.renameSession(sessionInput().containerId, "待登录抖店");
    await registry.setSessionState(sessionInput().containerId, "login_required");
    assert.equal(registry.listSessions()[0].label, "待登录抖店");
    assert.equal(registry.listSessions()[0].state, "login_required");
    assert.equal(await registry.discardUnregisteredSession(sessionInput().containerId), true);
    assert.equal(registry.listSessions().length, 0);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("登录确认写入本机 verifiedAt，重启后仍可展示真实确认时间", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "terminal-session-registry-verified-at-"));
  const registryPath = path.join(root, "terminal-session-registry.v1.json");
  const registry = createTerminalSessionRegistry({ registryPath });
  try {
    await registry.load();
    await registry.upsertSession(sessionInput({ remoteSessionId: null, state: "verifying", verifiedAt: null }));
    await registry.setSessionState(sessionInput().containerId, "ready", {
      verifiedAt: "2026-08-05T09:10:32.000Z",
    });
    assert.equal(registry.listSessions()[0].verifiedAt, "2026-08-05T09:10:32.000Z");
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("本机会话变更与投影 outbox 原子落盘，退役会淘汰尚未发送的中间意图", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "terminal-session-registry-projection-"));
  const registryPath = path.join(root, "terminal-session-registry.v1.json");
  const registry = createTerminalSessionRegistry({ registryPath });
  try {
    await registry.load();
    await registry.upsertSession(sessionInput({ remoteSessionId: null, state: "created" }), {
      outbox: { operation: "projection", payload: { deviceId: "chrome-stable" } },
    });
    await registry.setSessionState(sessionInput().containerId, "login_required", {
      outbox: { operation: "upsert", payload: { state: "login_required" } },
    });
    const persistedBeforeRetire = JSON.parse(await fs.readFile(registryPath, "utf8"));
    assert.deepEqual(
      persistedBeforeRetire.outbox.map((item) => [item.operation, item.revision]),
      [["projection", 1], ["upsert", 2]]
    );

    await registry.retireSession(sessionInput().containerId, { remoteSessionId: 44 });
    assert.deepEqual(registry.listOutbox().map((item) => item.operation), ["retire"]);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("会话投影确认原子回写远端 ID 并移除对应 outbox", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "terminal-session-registry-projection-ack-"));
  const registry = createTerminalSessionRegistry({ registryPath: path.join(root, "terminal-session-registry.v1.json") });
  try {
    await registry.load();
    await registry.upsertSession(sessionInput({ remoteSessionId: null }), {
      outbox: { operation: "upsert", payload: { state: "ready" } },
    });
    const [outbox] = registry.listOutbox();
    assert.equal(await registry.acknowledgeSessionProjection({
      containerId: sessionInput().containerId,
      outboxId: outbox.id,
      remoteSessionId: 71,
    }), true);
    assert.equal(registry.getSessionByRemoteId(71).containerId, sessionInput().containerId);
    assert.equal(registry.getStatus().outboxCount, 0);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
