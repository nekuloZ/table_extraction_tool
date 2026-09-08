const assert = require("node:assert/strict");
const test = require("node:test");
const { createBrowserSessionContainerService } = require("../src/services/browser-session-container-service");
const { createBrowserSessionContainerRepository } = require("../src/db/repositories/browser-session-container-repository");
const { hashBrowserSessionCredential } = require("../src/domain/browser-session-device");
const { createFakePool } = require("../test-support/fake-pool.cjs");
const { create } = require("../extensions/qianchuan-material-capture/live-dashboard-connection-controller");

function serviceFixture({ owner = "pc-1", status = "authorized", missing = false, conflict = false } = {}) {
  const writes = [];
  const row = { connection_id: 42, account_id: 41, source_type: "compass", room_name: "room", account_name: "account",
    container_id: "original", owner_device_id: owner, lifecycle_state: "active" };
  const repository = {
    getDevice: async () => ({ id: "pc-1", status, credential_hash: hashBrowserSessionCredential("secret") }),
    touchDevice: async () => {},
    getInstallation: async () => { throw new Error("must not identify original browser"); },
    getConnectionById: async () => missing ? null : row,
    listConnectionsByDevice: async (id) => { assert.equal(id, "pc-1"); return [row]; },
    unbindOwnedConnection: async (input) => {
      writes.push(input);
      if (conflict) return null;
      Object.assign(row, { container_id: null, owner_device_id: null });
      return row;
    },
  };
  return { service: createBrowserSessionContainerService({ repository }), row, writes,
    input: { connectionId: 42, deviceId: "pc-1", deviceCredential: "secret", expectedContainerId: "original" } };
}

test("同电脑失去浏览器识别仍可列出并按 ID 解绑，旧上传上下文拒绝", async () => {
  const { service, writes, input } = serviceFixture();
  assert.equal((await service.listConnectionsForDevice(input))[0].connectionId, 42);
  const result = await service.unbindConnection(input);
  assert.equal(result.bindingStatus, "unbound");
  assert.deepEqual(writes, [{ connectionId: 42, deviceId: "pc-1", containerId: "original" }]);
  await assert.rejects(service.assertCompassSubmission({
    captureContext: { connectionId: 42, accountId: 41, sourceType: "compass", roomName: "room", accountName: "account",
      containerId: "original", installationId: "old", deviceCredential: "secret" }, sheet: { account_id: 41 },
  }), { code: "CONNECTION_IDENTITY_CONFLICT" });
});

for (const [label, setup, patch, status] of [
  ["其他电脑", { owner: "pc-2" }, {}, 403],
  ["未知归属", { owner: null }, {}, 403],
  ["无凭据", {}, { deviceCredential: "" }, 409],
  ["伪造凭据", {}, { deviceCredential: "bad" }, 401],
  ["待授权", { status: "pending" }, {}, 409],
  ["撤销授权", { status: "revoked" }, {}, 409],
  ["连接删除", { missing: true }, {}, 404],
  ["缺少连接 ID", {}, { connectionId: null }, 400],
  ["容器已变化", {}, { expectedContainerId: "different" }, 409],
]) test(`人工解绑拒绝${label}且不修改连接`, async () => {
  const { service, input, writes } = serviceFixture(setup);
  await assert.rejects(service.unbindConnection({ ...input, ...patch }), { status });
  assert.equal(writes.length, 0);
});

test("解绑写入竞争失败返回冲突而非成功", async () => {
  const { service, input } = serviceFixture({ conflict: true });
  await assert.rejects(service.unbindConnection(input), { status: 409 });
});

for (const success of [false, true]) test(`解绑事务先锁定归属再撤销两代租约：${success}`, async () => {
  const fake = createFakePool((sql) => ({ rows: sql.startsWith("UPDATE") && success ? [{
    connection_id: 42, source_type: "compass", room_name: "room", account_name: "account",
  }] : [] }));
  const repository = createBrowserSessionContainerRepository(fake.pool);
  const result = await repository.unbindOwnedConnection({ connectionId: 42, deviceId: "pc-1", containerId: "original" });
  assert.equal(Boolean(result), success);
  const updates = fake.calls.filter(({ statement }) => statement.startsWith("UPDATE"));
  assert.match(updates[0].statement, /connection_id = \$1 AND owner_device_id = \$2 AND container_id = \$3/);
  assert.match(updates[0].statement, /reservation_state = 'cancelled'/);
  const deletes = fake.calls.filter(({ statement }) => statement.startsWith("DELETE"));
  assert.equal(deletes.length, success ? 2 : 0);
  if (success) {
    assert.match(deletes[0].statement, /leases_v2 WHERE connection_id = \$1/);
    assert.match(deletes[1].statement, /browser_session_connection_aliases/);
  }
});

test("人工解绑的 cancelled 连接不允许旧任务再次自动认领", async () => {
  const fake = createFakePool((sql) => ({ rows: sql.startsWith("SELECT") ? [{
    connection_id: 42, lifecycle_state: "active", container_id: null, reservation_state: "cancelled",
  }] : [] }));
  const result = await createBrowserSessionContainerRepository(fake.pool).claimConnection({
    sourceType: "compass", roomName: "room", accountName: "account", containerId: "original", deviceId: "pc-1",
  });
  assert.equal(result.status, "reservation_required");
  assert.equal(fake.calls.some(({ statement }) => statement.startsWith("UPDATE")), false);
});

for (const cleanupFails of [false, true]) test(`插件无需登记原会话，清理失败只警告：${cleanupFails}`, async () => {
  const calls = [];
  const connection = { connectionId: 42, sourceType: "compass", accountId: 41, accountName: "account",
    containerId: "original", bindingStatus: "bound" };
  const controller = create({
    registerBrowserSessionInstallation: async () => { throw new Error("browser recognition broken"); },
    resolveBrowserSessionWorkstation: async () => ({ id: "pc-1", credential: "secret" }),
    normalizeLiveDashboardDataSource: (input) => ({ ...input, id: "source-42", sessionContainerId: input.containerId }),
    getBrowserSessionLauncherClient: () => ({ cancelBindingIntent: async (input) => {
      assert.equal(input.containerId, "original");
      if (cleanupFails) throw new Error("native cleanup failed");
    } }),
    requestJson: async (path, { body }) => {
      calls.push(path);
      assert.equal(body.deviceId, "pc-1");
      if (path.endsWith("/owned")) return [connection];
      assert.equal(body.connectionId, 42);
      assert.equal(body.expectedContainerId, "original");
      return { ...connection, containerId: "", bindingStatus: "unbound" };
    },
  });
  const result = await controller.unbindLiveDashboardConnection({ sourceId: "source-42" });
  assert.equal(result.source.bindingStatus, "unbound");
  assert.equal(Boolean(result.cleanupWarning), cleanupFails);
  assert.equal(calls.length, 2);
});
