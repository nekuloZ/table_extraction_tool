const assert = require("node:assert/strict");
const test = require("node:test");

const {
  hashBrowserSessionCredential,
} = require("../src/domain/browser-session-device");
const {
  createBrowserSessionContainerService,
} = require("../src/services/browser-session-container-service");

const NOW = new Date("2026-09-02T02:00:00.000Z");

function connection(overrides = {}) {
  return {
    connection_id: 12,
    source_type: "compass",
    room_name: "吹风机直播间3",
    account_name: "吹风机小号",
    account_id: null,
    container_id: "container-old",
    owner_device_id: "device-old",
    page_url: "https://compass.jinritemai.com/screen/live/talent?live_room_id=12",
    lifecycle_state: "active",
    updated_at: "2026-09-02T01:00:00.000Z",
    ...overrides,
  };
}

test("身份迁移预览返回候选账号、阻塞状态和缺失连接", async () => {
  const service = createBrowserSessionContainerService({
    now: () => NOW,
    repository: {
      async previewIdentityMigrations() {
        return [connection({
          pending_capture_count: 2,
          candidate_accounts: [{ accountId: 44, displayName: "吹风机小号", matchType: "manual" }],
        })];
      },
    },
  });

  const result = await service.previewConnectionIdentityMigrations({ sourceConnectionIds: [99, 12, 12] });

  assert.deepEqual(result.sourceConnectionIds, [12, 99]);
  assert.deepEqual(result.items[0], {
    connection: {
      connectionId: 12,
      sourceType: "compass",
      roomName: "吹风机直播间3",
      accountName: "吹风机小号",
      lifecycleState: "active",
      availableRoomNames: [],
      containerId: "container-old",
      primaryBinding: true,
      ownerDeviceId: "device-old",
      bindingStatus: "bound",
      pageUrl: "https://compass.jinritemai.com/screen/live/talent?live_room_id=12",
      pageUpdatedAt: null,
      container: { id: "container-old", label: "", mode: "" },
    },
    previewRevision: "",
    lifecycleState: "active",
    candidateAccounts: [{ accountId: 44, displayName: "吹风机小号", matchType: "manual" }],
    pendingCaptureCount: 2,
    leaseActive: false,
    status: "pending_capture",
  });
  assert.deepEqual(result.items[1], { connectionId: 99, status: "not_found" });
});

test("身份迁移会拒绝活跃租约，并允许相同 operationId 幂等返回", async () => {
  const baseInput = {
    sourceConnectionId: 12,
    targetAccountId: 44,
    operationId: "3ea5b9de-6005-4f81-8987-d38a429f7640",
    previewRevision: "12:compass:0:active:container-old:device-old:2026-09-02T01:00:00.000Z",
  };
  const blockedService = createBrowserSessionContainerService({
    now: () => NOW,
    repository: {
      async applyIdentityMigration() {
        return { status: "active_lease", source: connection(), target: null };
      },
    },
  });
  await assert.rejects(
    () => blockedService.applyConnectionIdentityMigration(baseInput),
    (error) => error.status === 409 && error.code === "MIGRATION_BLOCKED_ACTIVE_LEASE"
  );

  const completedService = createBrowserSessionContainerService({
    now: () => NOW,
    repository: {
      async applyIdentityMigration(input) {
        assert.equal(input.operationId, baseInput.operationId);
        return {
          status: "already_applied",
          source: connection({ lifecycle_state: "superseded", superseded_by_connection_id: 20 }),
          target: connection({ connection_id: 20, account_id: 44, container_id: "container-new" }),
        };
      },
    },
  });
  const result = await completedService.applyConnectionIdentityMigration(baseInput);

  assert.equal(result.status, "already_applied");
  assert.equal(result.source.lifecycleState, "superseded");
  assert.equal(result.target.connectionId, 20);
  assert.equal(result.requiresRebind, false);
});

test("重新绑定必须由当前电脑明确确认，且只更新服务端连接归属", async () => {
  const credential = "device-secret";
  const calls = [];
  const repository = {
    async getConnectionById(connectionId) {
      assert.equal(connectionId, 20);
      return connection({ connection_id: 20, account_id: 44, container_id: null, owner_device_id: null });
    },
    async getInstallation(installationId) {
      assert.equal(installationId, "install-new");
      return { id: installationId, container_id: "container-new", device_id: "device-new" };
    },
    async getDevice(deviceId) {
      assert.equal(deviceId, "device-new");
      return { id: deviceId, status: "authorized", credential_hash: hashBrowserSessionCredential(credential) };
    },
    async rebindIdentityConnection(input) {
      calls.push(input);
      assert.equal(
        input.validateBinding({ container: { mode: "isolated" }, existingConnections: [] }).ok,
        true
      );
      return {
        status: "rebound",
        connection: connection({ connection_id: 20, account_id: 44, container_id: "container-new", owner_device_id: "device-new" }),
        superseded: [connection({ connection_id: 12, lifecycle_state: "superseded", container_id: null })],
      };
    },
  };
  const service = createBrowserSessionContainerService({ now: () => NOW, repository });
  const input = {
    connectionId: 20,
    installationId: "install-new",
    containerId: "container-new",
    deviceCredential: credential,
    pageUrl: "https://compass.jinritemai.com/screen/live/talent?live_room_id=20",
  };

  await assert.rejects(
    () => service.rebindConnectionIdentity(input),
    (error) => error.status === 400 && /确认/.test(error.message)
  );
  const result = await service.rebindConnectionIdentity({ ...input, confirmed: true });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].connectionId, 20);
  assert.equal(calls[0].containerId, "container-new");
  assert.equal(calls[0].deviceId, "device-new");
  assert.equal(result.connection.connectionId, 20);
  assert.equal(result.cleanedConnections[0].lifecycleState, "superseded");
});

test("重新绑定可从迁移中的旧连接 ID 跟随到规范账号连接", async () => {
  const credential = "device-secret";
  const calls = [];
  const repository = {
    async getConnectionById(connectionId) {
      if (Number(connectionId) === 12) {
        return connection({
          connection_id: 12,
          lifecycle_state: "migration_pending_rebind",
          superseded_by_connection_id: 20,
        });
      }
      return connection({ connection_id: 20, account_id: 44, container_id: null, owner_device_id: null });
    },
    async getInstallation() {
      return { id: "install-new", container_id: "container-new", device_id: "device-new" };
    },
    async getDevice() {
      return { id: "device-new", status: "authorized", credential_hash: hashBrowserSessionCredential(credential) };
    },
    async rebindIdentityConnection(input) {
      calls.push(input);
      return { status: "rebound", connection: connection({ connection_id: 20, account_id: 44 }) };
    },
  };
  const service = createBrowserSessionContainerService({ now: () => NOW, repository });
  const result = await service.rebindConnectionIdentity({
    connectionId: 12,
    accountId: 44,
    sourceType: "compass",
    installationId: "install-new",
    containerId: "container-new",
    deviceCredential: credential,
    pageUrl: "https://compass.jinritemai.com/screen/live/talent?live_room_id=20",
    confirmed: true,
  });

  assert.equal(calls[0].connectionId, 20);
  assert.equal(result.reboundFromConnectionId, 12);
});

test("已迁移连接不会继续取得采集租约", async () => {
  const service = createBrowserSessionContainerService({
    repository: {
      async getConnectionById() {
        return connection({ lifecycle_state: "migration_pending_rebind", superseded_by_connection_id: 20 });
      },
    },
  });

  await assert.rejects(
    () => service.acquireConnectionLease({
      installationId: "install-old",
      connectionId: 12,
      sourceType: "compass",
      roomName: "吹风机直播间3",
      accountName: "吹风机小号",
      containerId: "container-old",
    }),
    (error) => error.status === 409 && error.code === "CONNECTION_REBIND_REQUIRED" && error.targetConnectionId === 20
  );
});
