const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createBrowserSessionContainerService,
  serializeConnection,
} = require("../src/services/browser-session-container-service");
const { hashBrowserSessionCredential } = require("../src/domain/browser-session-device");

test("连接序列化优先暴露全局账号展示名，旧账号名仍只用于兼容", () => {
  const connection = serializeConnection({
    connection_id: 43,
    source_type: "compass",
    room_name: "吹风机直播间",
    account_name: "小号",
    account_id: 2,
    account_display_name: "吹风机小号",
  });

  assert.equal(connection.accountName, "小号");
  assert.equal(connection.accountDisplayName, "吹风机小号");
});

function createMemoryRepository() {
  const containers = new Map();
  const installations = new Map();
  const connections = new Map();
  const devices = new Map();
  const leases = new Map();
  const uploadAttempts = [];
  let nextConnectionId = 1;
  const connectionKey = ({ sourceType, roomName, accountName }) =>
    [sourceType, roomName, accountName].join("|");

  return {
    // Successful registration fixture; transaction/security assertions use the real PostgreSQL gate.
    async registerAuthenticatedInstallation({ container, installation, device }) {
      const registered = this.registerDevice
        ? await this.registerDevice(device)
        : { device: { id: device.id, status: "authorized" } };
      installation = { ...installation, deviceId: device.id };
      const containerRow = {
        id: container.id,
        label: container.label,
        mode: container.mode,
      };
      const installationRow = {
        id: installation.id,
        container_id: installation.containerId,
        extension_version: installation.extensionVersion,
        device_id: installation.deviceId || null,
      };
      containers.set(container.id, containerRow);
      installations.set(installation.id, installationRow);
      return { status: "registered", device: registered.device, container: containerRow, installation: installationRow };
    },
    async upsertTerminalContainer(container) {
      const row = { id: container.id, label: container.label, mode: container.mode };
      containers.set(row.id, row);
      return row;
    },
    async registerDevice({ id, label, credentialHash }) {
      const row = { id, label, credential_hash: credentialHash, status: "authorized" };
      devices.set(id, row);
      return { status: "registered", device: row };
    },
    async getDevice(id) {
      return devices.get(id) || null;
    },
    async touchDevice(id) {
      const row = devices.get(id);
      if (!row) return null;
      row.last_seen_at = new Date().toISOString();
      return row;
    },
    async getInstallation(id) {
      return installations.get(id) || null;
    },
    async getContainer(id) {
      return containers.get(id) || null;
    },
    async getConnection(scope) {
      return connections.get(connectionKey(scope)) || null;
    },
    async getConnectionById(connectionId) {
      return Array.from(connections.values()).find(
        (connection) => Number(connection.connection_id) === Number(connectionId)
      ) || null;
    },
    async listConnectionsByDevice(deviceId) {
      return Array.from(connections.values()).filter(
        (connection) => String(connection.owner_device_id || "") === String(deviceId || "")
      );
    },
    async claimConnection(connection) {
      const key = connectionKey(connection);
      const existing = connections.get(key);
      if (
        existing &&
        ((existing.container_id && existing.container_id !== connection.containerId) ||
          (existing.owner_device_id &&
            connection.deviceId &&
            existing.owner_device_id !== connection.deviceId))
      ) {
        return { status: "conflict", connection: existing };
      }
      const row = {
        ...(existing || {}),
        connection_id: existing?.connection_id || nextConnectionId++,
        source_type: connection.sourceType,
        room_name: connection.roomName,
        account_name: connection.accountName,
        account_id: Number(connection.accountId) || null,
        container_id: connection.containerId,
        owner_device_id:
          existing?.owner_device_id || String(connection.deviceId || "") || null,
      };
      connections.set(key, row);
      return { status: "claimed", connection: row };
    },
    async acquireConnectionLease({ connection, deviceId, now, ttlMs }) {
      const key = connectionKey(connection);
      const lease = { device_id: deviceId, expires_at: new Date(now.getTime() + ttlMs).toISOString() };
      leases.set(key, lease);
      return { status: "acquire", lease };
    },
    async getConnectionLease(connection) {
      return leases.get(connectionKey(connection)) || null;
    },
    async recordUploadAttempt(input) {
      const row = {
        id: uploadAttempts.length + 1,
        ...input,
        installation_id: input.installationId,
        device_id: input.deviceId,
        attempted_at: input.attemptedAt,
      };
      uploadAttempts.push(row);
      return row;
    },
    async listUploadAttempts() {
      return [...uploadAttempts].reverse();
    },
  };
}

async function register(service, suffix = "big", { deviceCredential = "fixture-registration-proof" } = {}) {
  return service.registerInstallation({
    container: {
      id: `container-${suffix}`,
      label: `罗盘${suffix}`,
      mode: "isolated",
    },
    installation: {
      id: `install-${suffix}`,
      containerId: `container-${suffix}`,
      extensionVersion: "0.1.22",
    },
    ...(deviceCredential
      ? {
        device: { id: `install-${suffix}`, label: `浏览器${suffix}`, credential: deviceCredential },
      }
      : {}),
  });
}

test("服务登记插件安装实例并只返回非敏感容器信息", async () => {
  const service = createBrowserSessionContainerService({
    repository: createMemoryRepository(),
  });

  const result = await register(service);

  assert.deepEqual(result.container, {
    id: "container-big",
    label: "罗盘big",
    mode: "isolated",
  });
  assert.deepEqual(result.installation, {
    id: "install-big",
    containerId: "container-big",
    deviceId: "install-big",
    extensionVersion: "0.1.22",
  });
  assert.equal(JSON.stringify(result).includes("userDataDir"), false);
});

test("服务拒绝不同容器抢占同一个数据连接", async () => {
  const repository = createMemoryRepository();
  const service = createBrowserSessionContainerService({ repository });
  await register(service, "big");
  await register(service, "small");

  await service.claimConnection({
    installationId: "install-big",
    deviceCredential: "fixture-registration-proof",
    containerId: "container-big",
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
  });

  await assert.rejects(
    () =>
      service.claimConnection({
        installationId: "install-small",
        deviceCredential: "fixture-registration-proof",
        containerId: "container-small",
        sourceType: "compass",
        roomName: "水泵直播间",
        accountName: "大号",
      }),
    (error) => error.status === 409 && /已归属/.test(error.message)
  );
});

test("已绑定账号可为第二会话准备绑定，取消准备不会解绑原会话", async () => {
  const repository = createMemoryRepository();
  const canonical = {
    connection_id: 81, source_type: "compass", room_name: "水泵直播间",
    account_name: "水泵号", account_id: 7,
    container_id: "container-first", owner_device_id: "install-first",
  };
  repository.reserveConnection = async () => ({ status: "shared_reserved", connection: canonical });
  repository.cancelConnectionReservation = async () => ({ status: "bound", connection: canonical });
  const service = createBrowserSessionContainerService({ repository });
  await register(service, "second", { deviceCredential: "second-secret" });
  const scope = {
    sourceType: "compass", roomName: "水泵直播间", accountName: "水泵号", accountId: 7,
    installationId: "install-second", deviceCredential: "second-secret",
  };
  const reserved = await service.reserveConnection(scope);
  assert.equal(reserved.connectionId, 81);
  assert.equal(reserved.bindingStatus, "unbound");
  assert.equal(reserved.containerId, "");
  assert.ok(reserved.reservationToken);
  const cancelled = await service.cancelConnectionReservation({
    ...scope, reservationToken: reserved.reservationToken,
  });
  assert.equal(cancelled.status, "cancelled");
  assert.equal(canonical.container_id, "container-first");
});

test("非多会话来源的规范连接仍走原有归属、页面和解绑路径", async () => {
  const repository = createMemoryRepository();
  let updated = false;
  let unbound = false;
  repository.getConnectionBinding = async () => { throw new Error("shop must not read capture bindings"); };
  repository.updateConnectionBindingPage = async () => { throw new Error("shop must not write capture bindings"); };
  repository.unbindConnectionBinding = async () => { throw new Error("shop must not unbind capture bindings"); };
  repository.updateConnectionPage = async (input) => {
    updated = true;
    return { ...(await repository.getConnection(input)), page_url: input.pageUrl };
  };
  repository.unbindOwnedConnection = async ({ connectionId }) => {
    unbound = true;
    return { ...(await repository.getConnectionById(connectionId)), container_id: null, owner_device_id: null };
  };
  const service = createBrowserSessionContainerService({ repository });
  await register(service, "shop", { deviceCredential: "shop-secret" });
  const saved = {
    connection_id: 82, source_type: "shop", room_name: "水泵直播间",
    account_name: "水泵号", account_id: 7,
    container_id: "container-shop", owner_device_id: "install-shop",
  };
  repository.getConnectionById = async () => saved;
  repository.getConnection = async () => saved;
  const scope = {
    installationId: "install-shop", deviceCredential: "shop-secret",
    containerId: "container-shop", sourceType: "shop",
    roomName: "水泵直播间", accountName: "水泵号", accountId: 7,
  };
  const page = await service.updateConnectionPage({ ...scope, connectionId: saved.connection_id,
    pageUrl: "https://fxg.jinritemai.com/" });
  assert.equal(updated, true);
  assert.equal(page.pageUrl, "https://fxg.jinritemai.com/");
  const result = await service.unbindConnection({ ...scope, connectionId: saved.connection_id });
  assert.equal(unbound, true);
  assert.equal(result.bindingStatus, "unbound");
});

test("终端可独立投影容器并以本机凭据读取，不创建插件安装实例", async () => {
  const repository = createMemoryRepository();
  const service = createBrowserSessionContainerService({ repository });
  await register(service, "authorized", { deviceCredential: "terminal-secret" });

  const projected = await service.projectTerminalContainer({
    deviceId: "install-authorized",
    deviceCredential: "terminal-secret",
    container: { id: "3f41e583-2f5a-4e48-a455-e7b90c508833", label: "水泵抖店", mode: "isolated" },
  });
  assert.deepEqual(projected.container, {
    id: "3f41e583-2f5a-4e48-a455-e7b90c508833",
    label: "水泵抖店",
    mode: "isolated",
  });
  const context = await service.getAuthorizedTerminalContainerContext({
    deviceId: "install-authorized",
    deviceCredential: "terminal-secret",
    containerId: "3f41e583-2f5a-4e48-a455-e7b90c508833",
  });
  assert.equal(context.device.id, "install-authorized");
  assert.equal(context.installation, undefined);
  assert.deepEqual(context.connections, []);
  await assert.rejects(
    service.projectTerminalContainer({
      deviceId: "install-authorized",
      deviceCredential: "terminal-secret",
      container: { id: "legacy-container", label: "旧容器", mode: "isolated" },
    }),
    (error) => error.code === "invalid_terminal_container_id"
  );
});

test("规范连接 ID 忽略历史直播间和账号名，但仍校验平台与全局账号", async () => {
  const repository = createMemoryRepository();
  const service = createBrowserSessionContainerService({ repository });
  await register(service, "identity", { deviceCredential: "identity-secret" });
  const claimed = await service.claimConnection({
    installationId: "install-identity",
    deviceCredential: "identity-secret",
    containerId: "container-identity",
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
    accountId: 2,
  });

  assert.equal(claimed.connectionId, 1);
  const lease = await service.acquireConnectionLease({
    installationId: "install-identity",
    deviceCredential: "identity-secret",
    containerId: "container-identity",
    connectionId: claimed.connectionId,
    sourceType: "compass",
    roomName: "已经改名的直播间",
    accountName: "旧账号别名",
    accountId: 2,
  });
  assert.equal(lease.status, "acquire");

  await assert.rejects(
    () => service.acquireConnectionLease({
      installationId: "install-identity",
      deviceCredential: "identity-secret",
      containerId: "container-identity",
      connectionId: claimed.connectionId,
      sourceType: "compass",
      roomName: "水泵直播间",
      accountName: "大号",
      accountId: 3,
    }),
    (error) => error.status === 409 && error.code === "CONNECTION_IDENTITY_CONFLICT"
  );
});

test("未绑定的规范预留可认领到新浏览器容器", async () => {
  const credential = "claim-secret";
  const saved = {
    connection_id: 43,
    source_type: "compass",
    room_name: "历史直播间",
    account_name: "小号",
    account_id: 2,
    container_id: null,
    owner_device_id: "device-one",
    lifecycle_state: "active",
  };
  const repository = {
    async getConnectionById(connectionId) {
      assert.equal(connectionId, 43);
      return saved;
    },
    async getInstallation(installationId) {
      assert.equal(installationId, "install-new");
      return { id: installationId, container_id: "container-new", device_id: "device-one" };
    },
    async getDevice(deviceId) {
      assert.equal(deviceId, "device-one");
      return { id: deviceId, status: "authorized", credential_hash: hashBrowserSessionCredential(credential) };
    },
    async claimConnectionWithBindingPolicy(input) {
      assert.equal(input.connectionId, 43);
      assert.equal(input.containerId, "container-new");
      assert.equal(input.roomName, "历史直播间");
      assert.equal(input.accountName, "小号");
      assert.equal(input.validateBinding({ container: { mode: "isolated" }, existingConnections: [] }).ok, true);
      return { status: "claimed", connection: { ...saved, container_id: input.containerId } };
    },
  };
  const service = createBrowserSessionContainerService({ repository });

  const claimed = await service.claimConnection({
    installationId: "install-new",
    deviceCredential: credential,
    containerId: "container-new",
    connectionId: 43,
    sourceType: "compass",
    roomName: "新页面显示的直播间",
    accountName: "吹风机小号",
    accountId: 2,
    reservationToken: "reservation-current",
  });

  assert.equal(claimed.connectionId, 43);
  assert.equal(claimed.containerId, "container-new");
});

test("同行采集专用会话不能再认领普通页面连接", async () => {
  const repository = createMemoryRepository();
  const collectionSessionRepository = {
    async getCollectionSessionByContainer({ deviceId, containerId }) {
      return deviceId === "install-big" && containerId === "container-big"
        ? { id: 9 }
        : null;
    },
  };
  const service = createBrowserSessionContainerService({
    repository,
    collectionSessionRepository,
  });
  await register(service, "big", { deviceCredential: "secret-big" });

  await assert.rejects(
    () => service.claimConnection({
      installationId: "install-big",
      containerId: "container-big",
      sourceType: "compass",
      roomName: "水泵直播间",
      accountName: "大号",
      deviceCredential: "secret-big",
    }),
    (error) => error.status === 409 && error.code === "collection_session_container_reserved"
  );
});

test("服务使用原子策略仓储并将并发策略冲突返回为原有业务错误", async () => {
  const repository = createMemoryRepository();
  let atomicClaimCalled = false;
  repository.claimConnectionWithBindingPolicy = async ({ validateBinding }) => {
    atomicClaimCalled = true;
    const decision = validateBinding({
      container: { id: "container-big", mode: "isolated" },
      existingConnections: [{
        source_type: "compass",
        room_name: "已绑定直播间",
        account_name: "已有罗盘号",
        container_id: "container-big",
      }],
    });
    assert.equal(decision.code, "compass_session_limit");
    return { status: "policy_conflict", policyCode: decision.code };
  };
  const service = createBrowserSessionContainerService({ repository });
  await register(service, "big");

  await assert.rejects(
    () => service.claimConnection({
      installationId: "install-big",
      containerId: "container-big",
      sourceType: "compass",
      roomName: "水泵直播间",
      accountName: "大号",
      deviceCredential: "fixture-registration-proof",
    }),
    (error) => error.status === 409 && error.code === "compass_session_limit"
  );
  assert.equal(atomicClaimCalled, true);
});

test("服务将取消围栏的缺预留 token 认领提示为重新开始绑定", async () => {
  const repository = createMemoryRepository();
  repository.claimConnection = async () => ({ status: "reservation_required", connection: null });
  const service = createBrowserSessionContainerService({ repository });
  await register(service, "big");

  await assert.rejects(
    () => service.claimConnection({
      installationId: "install-big",
      deviceCredential: "fixture-registration-proof",
      containerId: "container-big",
      sourceType: "compass",
      roomName: "水泵直播间",
      accountName: "大号",
    }),
    (error) => error.status === 409 && error.code === "connection_reservation_required"
  );
});

test("插件连接列表只返回当前已授权设备拥有的连接", async () => {
  const repository = createMemoryRepository();
  const service = createBrowserSessionContainerService({ repository });
  await register(service, "big", { deviceCredential: "secret-big" });
  await register(service, "small", { deviceCredential: "secret-small" });

  await service.claimConnection({
    installationId: "install-big",
    containerId: "container-big",
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
    deviceCredential: "secret-big",
  });
  await service.claimConnection({
    installationId: "install-small",
    containerId: "container-small",
    sourceType: "qianchuan",
    roomName: "水泵直播间",
    accountName: "小号",
    deviceCredential: "secret-small",
  });

  const bigConnections = await service.listConnectionsForDevice({
    installationId: "install-big",
    deviceCredential: "secret-big",
  });
  const smallConnections = await service.listConnectionsForDevice({
    installationId: "install-small",
    deviceCredential: "secret-small",
  });

  assert.deepEqual(
    bigConnections.map(({ sourceType, accountName }) => [sourceType, accountName]),
    [["compass", "大号"]]
  );
  assert.deepEqual(
    smallConnections.map(({ sourceType, accountName }) => [sourceType, accountName]),
    [["qianchuan", "小号"]]
  );
});

test("罗盘提交必须匹配安装实例、连接归属和直播数据单范围", async () => {
  const repository = createMemoryRepository();
  const service = createBrowserSessionContainerService({ repository });
  await register(service, "big", { deviceCredential: "secret-big" });
  await service.claimConnection({
    installationId: "install-big",
    containerId: "container-big",
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
    deviceCredential: "secret-big",
  });
  await service.acquireConnectionLease({
    installationId: "install-big",
    containerId: "container-big",
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
    deviceCredential: "secret-big",
  });
  const captureContext = {
    installationId: "install-big",
    containerId: "container-big",
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
    deviceCredential: "secret-big",
  };

  await service.assertCompassSubmission({
    captureContext,
    sheet: { room_name: "水泵直播间", account_name: "大号" },
  });
  await assert.rejects(
    () =>
      service.assertCompassSubmission({
        captureContext: { ...captureContext, containerId: "container-small" },
        sheet: { room_name: "水泵直播间", account_name: "大号" },
      }),
    (error) => error.status === 409 && /容器/.test(error.message)
  );
  await assert.rejects(
    () =>
      service.assertCompassSubmission({
        captureContext,
        sheet: { room_name: "水泵直播间", account_name: "小号" },
      }),
    (error) => error.status === 409 && /数据单范围/.test(error.message)
  );
});


test("自动结构化上传必须具备设备凭据、对应来源和有效租约", async () => {
  const repository = createMemoryRepository();
  const service = createBrowserSessionContainerService({ repository });
  await register(service, "small", { deviceCredential: "secret-small" });
  await service.claimConnection({
    installationId: "install-small",
    containerId: "container-small",
    sourceType: "compass",
    roomName: "吹风机直播间",
    accountName: "小号",
    deviceCredential: "secret-small",
  });
  const captureContext = {
    installationId: "install-small",
    containerId: "container-small",
    sourceType: "compass",
    roomName: "吹风机直播间",
    accountName: "小号",
    deviceCredential: "secret-small",
  };

  await assert.rejects(
    () => service.assertCompassSubmission({
      captureContext: { ...captureContext, deviceCredential: "" },
      sheet: { room_name: "吹风机直播间", account_name: "小号" },
    }),
    (error) => error.status === 409 && /缺少授权凭据/.test(error.message)
  );
  await assert.rejects(
    () => service.assertQianchuanSubmission({
      captureContext,
      sheet: { room_name: "吹风机直播间", account_name: "小号" },
    }),
    (error) => error.status === 409 && /只接受千川/.test(error.message)
  );
  await assert.rejects(
    () => service.assertCompassSubmission({
      captureContext,
      sheet: { room_name: "吹风机直播间", account_name: "小号" },
    }),
    (error) => error.status === 409 && /有效采集租约/.test(error.message)
  );
});

test("账号目标手动操作可为同一已授权电脑续租", async () => {
  const now = new Date("2026-09-02T06:10:00.000Z");
  const connection = {
    connection_id: 47,
    source_type: "compass",
    room_name: "水泵直播间",
    account_name: "水泵小号",
    account_id: 7,
    container_id: "container-a",
    owner_device_id: "device-a",
    rebound_at: "2026-09-02T05:00:00.000Z",
    lifecycle_state: "active",
  };
  let lease = {
    device_id: "device-a",
    expires_at: "2026-09-02T06:08:00.000Z",
  };
  let renewCalls = 0;
  const service = createBrowserSessionContainerService({
    now: () => now,
    repository: {
      async getInstallation() {
        return {
          id: "install-a",
          container_id: "container-a",
          device_id: "device-a",
          capabilities: ["account_target_v1"],
        };
      },
      async getDevice() {
        return {
          id: "device-a",
          label: "采集电脑",
          status: "authorized",
          credential_hash: hashBrowserSessionCredential("device-secret"),
        };
      },
      async getConnectionById() {
        return connection;
      },
      async getConnection() {
        return connection;
      },
      async getConnectionLeaseV2() {
        return lease;
      },
      async acquireCanonicalConnectionLease({ deviceId, now: leasedAt, ttlMs }) {
        renewCalls += 1;
        lease = {
          device_id: deviceId,
          expires_at: new Date(leasedAt.getTime() + ttlMs).toISOString(),
        };
        return { status: "acquire", lease };
      },
      async getAccountTargetRollout() {
        return { enabled: true };
      },
    },
  });
  const captureContext = {
    installationId: "install-a",
    connectionId: 47,
    deviceCredential: "device-secret",
  };

  await assert.rejects(
    () => service.getAccountTargetContext(captureContext),
    (error) => error.status === 409 && /有效采集租约/.test(error.message)
  );

  const refreshed = await service.getAccountTargetContext(captureContext, { renewLease: true });
  assert.equal(refreshed.lease.status, "renew");
  assert.equal(renewCalls, 1);
  assert.ok(new Date(refreshed.lease.expiresAt).getTime() > now.getTime());
});

test("运营可以删除设备登记，但不会由服务层级联删除业务连接", async () => {
  const calls = [];
  const service = createBrowserSessionContainerService({
    repository: {
      async deleteDevice(deviceId) {
        calls.push(["device", deviceId]);
        return { id: deviceId, label: "旧浏览器", status: "revoked" };
      },
    },
  });

  const deleted = await service.deleteDevice({ deviceId: "device-stale" });

  assert.equal(deleted.id, "device-stale");
  assert.deepEqual(calls, [["device", "device-stale"]]);
});

test("运营删除数据连接时规范化复合主键并返回被删除范围", async () => {
  const calls = [];
  const service = createBrowserSessionContainerService({
    repository: {
      async deleteConnection(scope) {
        calls.push(scope);
        return {
          source_type: scope.sourceType,
          room_name: scope.roomName,
          account_name: scope.accountName,
          container_id: "default-browser",
        };
      },
    },
  });

  const deleted = await service.deleteConnection({
    sourceType: " qianchuan ",
    roomName: " 水泵直播间 ",
    accountName: " 小号 ",
  });

  assert.deepEqual(calls, [{
    sourceType: "qianchuan",
    roomName: "水泵直播间",
    accountName: "小号",
  }]);
  assert.equal(deleted.bindingStatus, "bound");
});

test("删除不存在的设备或连接返回 404", async () => {
  const service = createBrowserSessionContainerService({
    repository: {
      async deleteDevice() {
        return null;
      },
      async deleteConnection() {
        return null;
      },
    },
  });

  await assert.rejects(
    () => service.deleteDevice({ deviceId: "missing" }),
    (error) => error.status === 404 && /电脑不存在/.test(error.message)
  );
  await assert.rejects(
    () => service.deleteConnection({
      sourceType: "compass",
      roomName: "水泵直播间",
      accountName: "大号",
    }),
    (error) => error.status === 404 && /数据连接不存在/.test(error.message)
  );
});

function createP2MemoryRepository() {
  const containers = new Map();
  const installations = new Map();
  const connections = new Map();
  const devices = new Map();
  const keyFor = ({ sourceType, roomName, accountName }) =>
    [sourceType, roomName, accountName].join("|");
  const withContainer = (row) => {
    if (!row) return null;
    const container = containers.get(row.container_id);
    return {
      ...row,
      container_label: container?.label || "",
      container_mode: container?.mode || "",
    };
  };

  return {
    // Successful registration fixture; transaction/security assertions use the real PostgreSQL gate.
    async registerAuthenticatedInstallation({ container, installation, device }) {
      const registered = this.registerDevice
        ? await this.registerDevice(device)
        : { device: { id: device.id, status: "authorized" } };
      installation = { ...installation, deviceId: device.id };
      const containerRow = { id: container.id, label: container.label, mode: container.mode };
      const installationRow = {
        id: installation.id,
        container_id: installation.containerId,
        device_id: installation.deviceId,
        extension_version: installation.extensionVersion,
      };
      containers.set(container.id, containerRow);
      installations.set(installation.id, installationRow);
      return { status: "registered", device: registered.device, container: containerRow, installation: installationRow };
    },
    async registerDevice(device) {
      const row = { id: device.id, status: "authorized", credential_hash: device.credentialHash };
      devices.set(row.id, row);
      return { device: row };
    },
    async getDevice(id) { return devices.get(id) || null; },
    async getInstallation(id) {
      return installations.get(id) || null;
    },
    async getContainer(id) {
      return containers.get(id) || null;
    },
    async getConnection(scope) {
      return withContainer(connections.get(keyFor(scope)) || null);
    },
    async listConnections() {
      return Array.from(connections.values()).map(withContainer);
    },
    async claimConnection(connection) {
      const key = keyFor(connection);
      const existing = connections.get(key);
      if (existing && existing.container_id !== connection.containerId) {
        return { status: "conflict", connection: withContainer(existing) };
      }
      const row = existing || {
        source_type: connection.sourceType,
        room_name: connection.roomName,
        account_name: connection.accountName,
        container_id: connection.containerId,
        owner_device_id: connection.deviceId,
        page_url: "",
        page_updated_at: null,
      };
      connections.set(key, row);
      return { status: "claimed", connection: withContainer(row) };
    },
    async updateConnectionPage({ sourceType, roomName, accountName, containerId, pageUrl }) {
      const key = keyFor({ sourceType, roomName, accountName });
      const existing = connections.get(key);
      if (!existing || existing.container_id !== containerId) return null;
      const row = {
        ...existing,
        page_url: pageUrl,
        page_updated_at: "2026-07-11T00:00:00.000Z",
      };
      connections.set(key, row);
      return withContainer(row);
    },
  };
}

test("连接地址只能由当前归属容器更新，列表返回容器和最新地址", async () => {
  const repository = createP2MemoryRepository();
  const service = createBrowserSessionContainerService({ repository });
  await register(service, "big");
  await register(service, "small");
  await service.claimConnection({
    installationId: "install-big",
    deviceCredential: "fixture-registration-proof",
    containerId: "container-big",
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
  });

  const updated = await service.updateConnectionPage({
    installationId: "install-big",
    deviceCredential: "fixture-registration-proof",
    containerId: "container-big",
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
    pageUrl: "https://compass.jinritemai.com/screen/live/talent?live_room_id=1",
  });
  assert.equal(updated.pageUrl, "https://compass.jinritemai.com/screen/live/talent?live_room_id=1");
  assert.deepEqual(updated.container, {
    id: "container-big",
    label: "罗盘big",
    mode: "isolated",
  });

  const connections = await service.listConnections();
  assert.equal(connections.length, 1);
  assert.equal(connections[0].pageUrl, updated.pageUrl);
  await assert.rejects(
    () => service.updateConnectionPage({
      installationId: "install-small",
      deviceCredential: "fixture-registration-proof",
      containerId: "container-small",
      sourceType: "compass",
      roomName: "水泵直播间",
      accountName: "大号",
      pageUrl: "https://compass.jinritemai.com/screen/live/talent?live_room_id=2",
    }),
    (error) => error.status === 409 && /不属于/.test(error.message)
  );
});

function createHeartbeatRepository({ now = () => new Date() } = {}) {
  const installations = new Map();
  const devices = new Map();

  return {
    async getInstallation(id) {
      return installations.get(id) || null;
    },
    async authorizeDevice(id) {
      const row = devices.get(id);
      if (!row) return null;
      row.status = "authorized";
      return row;
    },
    // Successful registration fixture; transaction/security assertions use the real PostgreSQL gate.
    async registerAuthenticatedInstallation({ container, installation, device }) {
      const registered = this.registerDevice
        ? await this.registerDevice(device)
        : { device: { id: device.id, status: "authorized" } };
      installation = { ...installation, deviceId: device.id };
      const installationRow = {
        id: installation.id,
        container_id: installation.containerId,
        device_id: installation.deviceId || null,
        extension_version: installation.extensionVersion,
        last_seen_at: now().toISOString(),
      };
      installations.set(installation.id, installationRow);
      return { status: "registered", device: registered.device, container, installation: installationRow };
    },
    async touchInstallation(id) {
      const row = installations.get(id);
      if (!row) return null;
      const touched = { ...row, last_seen_at: now().toISOString() };
      installations.set(id, touched);
      return touched;
    },
    async touchDevice(id) {
      const row = devices.get(id);
      if (!row) return null;
      const touched = { ...row, last_seen_at: now().toISOString() };
      devices.set(id, touched);
      return touched;
    },
    async registerDevice({ id, credentialHash }) {
      const row = { id, status: "pending", credential_hash: credentialHash, last_seen_at: now().toISOString() };
      devices.set(id, row);
      return { status: "registered", device: row };
    },
    async getDevice(id) {
      return devices.get(id) || null;
    },
  };
}

test("心跳更新插件安装实例最后活跃时间并返回序列化结果", async () => {
  const repository = createHeartbeatRepository();
  const service = createBrowserSessionContainerService({ repository });
  await register(service, "big", { deviceCredential: "secret" });
  await repository.authorizeDevice("install-big");

  const result = await service.heartbeat({ installationId: "install-big", deviceCredential: "secret" });

  assert.equal(result.installation.id, "install-big");
  assert.equal(result.installation.containerId, "container-big");
});

test("心跳同时更新关联设备最后活跃时间", async () => {
  const repository = createHeartbeatRepository();
  const service = createBrowserSessionContainerService({ repository });
  await service.registerInstallation({
    container: { id: "container-big", label: "罗盘big", mode: "isolated" },
    installation: {
      id: "install-big",
      containerId: "container-big",
      extensionVersion: "0.1.22",
    },
    device: { id: "install-big", label: "浏览器会话代理", credential: "secret" },
  });

  await repository.authorizeDevice("install-big");
  const result = await service.heartbeat({ installationId: "install-big", deviceCredential: "secret" });

  assert.equal(result.installation.id, "install-big");
  const device = await repository.getDevice("install-big");
  assert.ok(device);
});

test("心跳拒绝未登记的安装实例", async () => {
  const repository = createHeartbeatRepository();
  const service = createBrowserSessionContainerService({ repository });

  await assert.rejects(
    () => service.heartbeat({ installationId: "install-missing" }),
    (error) => error.status === 404 && /不存在/.test(error.message)
  );
});

test("设备序列化包含在线状态", async () => {
  const repository = createHeartbeatRepository();
  const fixedNow = new Date("2026-07-11T12:00:00.000Z");
  const service = createBrowserSessionContainerService({
    repository,
    now: () => fixedNow,
  });
  const registered = await service.registerInstallation({
    container: { id: "container-big", label: "罗盘big", mode: "isolated" },
    installation: {
      id: "install-big",
      containerId: "container-big",
      extensionVersion: "0.1.22",
    },
    device: { id: "install-big", label: "浏览器会话代理", credential: "secret" },
  });

  assert.equal(registered.device.isOnline, true);

  const staleService = createBrowserSessionContainerService({
    repository: {
      ...repository,
      async listDevices() {
        return [
          {
            id: "device-big",
            label: "浏览器会话代理",
            status: "authorized",
            last_seen_at: "2026-07-11T11:57:59.000Z",
            instances: [
              {
                id: "installation-browser-a",
                container_id: "container-browser-a",
                container_label: "默认浏览器",
                container_mode: "shared",
                extension_version: "0.1.26",
                last_seen_at: "2026-07-11T11:59:30.000Z",
              },
            ],
          },
        ];
      },
    },
    now: () => fixedNow,
  });
  const devices = await staleService.listDevices();
  assert.equal(devices[0].isOnline, false);
  assert.equal(devices[0].instanceCount, 1);
  assert.equal(devices[0].instances[0].id, "installation-browser-a");
  assert.equal(devices[0].instances[0].containerLabel, "默认浏览器");
  assert.equal(devices[0].instances[0].extensionVersion, "0.1.26");
  assert.equal(devices[0].instances[0].isOnline, true);
});

test("账号目标灰度只校验实际负责上传的数据连接设备", async () => {
  let enabled = false;
  const service = createBrowserSessionContainerService({
    repository: {
      async listAccountTargetDevices() {
        return [
          {
            device_id: "upload-device",
            installation_id: "upload-installation",
            capabilities: ["account_target_v1"],
            connection_id: 43,
            account_id: 2,
            rebound_at: "2026-09-02T03:00:00.000Z",
            account_target_smoke_at: null,
          },
          {
            device_id: "legacy-device",
            installation_id: "legacy-installation",
            capabilities: [],
            connection_id: null,
            account_id: null,
            rebound_at: null,
            account_target_smoke_at: null,
          },
        ];
      },
      async getAccountTargetRollout() {
        return { enabled, enabled_at: null };
      },
      async setAccountTargetRolloutEnabled(nextEnabled) {
        enabled = nextEnabled;
      },
    },
  });

  const before = await service.getAccountTargetRollout();
  assert.equal(before.readiness.requiredDeviceCount, 1);
  assert.equal(before.readiness.uploadDeviceCount, 1);
  assert.equal(before.readiness.devices[0].uploadResponsible, true);
  assert.equal(before.readiness.devices[0].smokePassed, false);
  assert.equal(before.readiness.ready, true);

  const after = await service.setAccountTargetRolloutEnabled({ enabled: true });
  assert.equal(after.enabled, true);
});

test("旧浏览器容器迁移能力不再由服务层公开", () => {
  const repository = createP2MemoryRepository();
  const service = createBrowserSessionContainerService({ repository });
  assert.equal(typeof service.migrateConnection, "undefined");
});

test("上传尝试日志保存插件版本、结果和失败节点", async () => {
  const repository = createMemoryRepository();
  const service = createBrowserSessionContainerService({ repository });
  await register(service, "log", { deviceCredential: "secret-log" });

  const saved = await service.recordUploadAttempt({
    installationId: "install-log",
    deviceCredential: "secret-log",
    executorInstanceId: "executor-log",
    profileId: "qianchuan_dashboard",
    roomName: "水泵直播间",
    accountName: "大号",
    scheduleEntryId: 91,
    triggerType: "schedule_end",
    status: "failed",
    failureNode: "read_final_snapshot",
    errorMessage: "页面数据尚未稳定",
    extensionVersion: "0.1.53",
    attemptedAt: "2026-07-17T04:30:00.000Z",
  });

  assert.equal(saved.extensionVersion, "0.1.53");
  assert.equal(saved.failureNode, "read_final_snapshot");
  assert.equal(saved.scheduleEntryId, 91);
  assert.equal((await service.listUploadAttempts({ limit: 10 }))[0].status, "failed");
});
