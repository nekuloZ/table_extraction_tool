const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createBrowserSessionContainerService,
} = require("../src/services/browser-session-container-service");
const {
  hashBrowserSessionCredential,
} = require("../src/domain/browser-session-device");

function canonicalConnection({ legacyOnly = false } = {}) {
  return {
    connection_id: 88,
    source_type: "compass",
    room_name: "吹风机直播间3",
    account_name: "吹风机小号",
    account_id: legacyOnly ? null : 2,
    rebound_at: legacyOnly ? null : "2026-09-01T00:00:00.000Z",
    container_id: "container-one",
    owner_device_id: "device-one",
  };
}

function createAliasRepository({ legacyOnly = false, deleteStatus = "blocked" } = {}) {
  const connection = canonicalConnection({ legacyOnly });
  const activeLease = {
    connection_id: connection.connection_id,
    device_id: "device-one",
    container_id: "container-one",
    expires_at: "2099-09-01T00:00:00.000Z",
  };
  const calls = [];
  const deviceCredential = "device-secret";
  return {
    calls,
    deviceCredential,
    async getInstallation(id) {
      return id === "install-one"
        ? {
          id,
          container_id: "container-one",
          device_id: "device-one",
          capabilities: ["account_target_v1"],
        }
        : null;
    },
    async getDevice(id) {
      return id === "device-one"
        ? {
          id,
          status: "authorized",
          credential_hash: hashBrowserSessionCredential(deviceCredential),
        }
        : null;
    },
    async getConnection(scope) {
      calls.push(["getConnection", scope]);
      return scope.sourceType === "compass" &&
        scope.roomName === "直播间3" && scope.accountName === "小号"
        ? connection
        : (Number(scope.connectionId) === connection.connection_id ? connection : null);
    },
    async getConnectionById(connectionId) {
      return Number(connectionId) === connection.connection_id ? connection : null;
    },
    async getConnectionAlias(scope) {
      return scope.sourceType === "compass" &&
        scope.roomName === "直播间3" && scope.accountName === "小号"
        ? { connection_id: connection.connection_id }
        : null;
    },
    async getConnectionLeaseV2({ connectionId }) {
      calls.push(["getLeaseV2", connectionId]);
      return Number(connectionId) === connection.connection_id ? activeLease : null;
    },
    async acquireCanonicalConnectionLease({ connectionId, deviceId }) {
      calls.push(["acquireLeaseV2", connectionId, deviceId]);
      return { status: "renew", lease: activeLease };
    },
    async getConnectionLease() {
      throw new Error("canonical alias must not fall back to legacy lease");
    },
    async deleteCanonicalConnection({ connectionId }) {
      calls.push(["deleteCanonical", connectionId]);
      return { status: deleteStatus, connection: deleteStatus === "deleted" ? connection : null };
    },
  };
}

test("旧名称别名续租和结构化上传都解析到同一唯一账号连接", async () => {
  const repository = createAliasRepository();
  const service = createBrowserSessionContainerService({ repository });
  const legacyScope = {
    installationId: "install-one",
    deviceCredential: repository.deviceCredential,
    containerId: "container-one",
    sourceType: "compass",
    roomName: "直播间3",
    accountName: "小号",
  };

  const lease = await service.acquireConnectionLease(legacyScope);
  assert.equal(lease.status, "renew");
  assert.deepEqual(
    repository.calls.find(([kind]) => kind === "acquireLeaseV2"),
    ["acquireLeaseV2", 88, "device-one"]
  );

  const context = await service.assertCompassSubmission({
    captureContext: legacyScope,
    sheet: { account_id: 2 },
  });
  assert.equal(context.connection.connectionId, 88);
  assert.equal(context.connection.roomName, "吹风机直播间3");
  assert.ok(repository.calls.some(([kind, connectionId]) => kind === "getLeaseV2" && connectionId === 88));
});

test("旧名称的破坏性操作被拒绝，唯一连接有别名或业务引用时不能删除", async () => {
  const repository = createAliasRepository();
  const service = createBrowserSessionContainerService({ repository });
  const legacyScope = {
    sourceType: "compass",
    roomName: "直播间3",
    accountName: "小号",
  };

  await assert.rejects(
    () => service.deleteConnection(legacyScope),
    (error) => error.status === 409 && error.code === "CONNECTION_MIGRATION_REBIND_REQUIRED"
  );
  assert.equal(repository.calls.some(([kind]) => kind === "deleteCanonical"), false);

  await assert.rejects(
    () => service.deleteConnection({ ...legacyScope, connectionId: 88 }),
    (error) => error.status === 409 && error.code === "CONNECTION_CANONICAL_DELETE_BLOCKED"
  );
  assert.deepEqual(
    repository.calls.find(([kind]) => kind === "deleteCanonical"),
    ["deleteCanonical", 88]
  );
});

test("legacy-only 连接不能领取账号目标上传令牌", async () => {
  const repository = createAliasRepository({ legacyOnly: true });
  const service = createBrowserSessionContainerService({ repository });

  await assert.rejects(
    () => service.getAccountTargetContext({
      installationId: "install-one",
      deviceCredential: repository.deviceCredential,
      connectionId: 88,
    }),
    (error) => error.status === 409 && error.code === "PLUGIN_ACCOUNT_REBIND_REQUIRED"
  );
});
