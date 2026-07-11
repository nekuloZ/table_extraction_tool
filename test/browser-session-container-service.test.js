const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createBrowserSessionContainerService,
} = require("../src/services/browser-session-container-service");

function createMemoryRepository() {
  const containers = new Map();
  const installations = new Map();
  const connections = new Map();
  const connectionKey = ({ sourceType, roomName, accountName }) =>
    [sourceType, roomName, accountName].join("|");

  return {
    async registerInstallation({ container, installation }) {
      const containerRow = {
        id: container.id,
        label: container.label,
        mode: container.mode,
      };
      const installationRow = {
        id: installation.id,
        container_id: installation.containerId,
        extension_version: installation.extensionVersion,
      };
      containers.set(container.id, containerRow);
      installations.set(installation.id, installationRow);
      return { container: containerRow, installation: installationRow };
    },
    async getInstallation(id) {
      return installations.get(id) || null;
    },
    async getConnection(scope) {
      return connections.get(connectionKey(scope)) || null;
    },
    async claimConnection(connection) {
      const key = connectionKey(connection);
      const existing = connections.get(key);
      if (existing && existing.container_id !== connection.containerId) {
        return { status: "conflict", connection: existing };
      }
      const row = existing || {
        source_type: connection.sourceType,
        room_name: connection.roomName,
        account_name: connection.accountName,
        container_id: connection.containerId,
      };
      connections.set(key, row);
      return { status: "claimed", connection: row };
    },
  };
}

async function register(service, suffix = "big") {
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
    containerId: "container-big",
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
  });

  await assert.rejects(
    () =>
      service.claimConnection({
        installationId: "install-small",
        containerId: "container-small",
        sourceType: "compass",
        roomName: "水泵直播间",
        accountName: "大号",
      }),
    (error) => error.status === 409 && /已归属/.test(error.message)
  );
});

test("罗盘提交必须匹配安装实例、连接归属和直播数据单范围", async () => {
  const repository = createMemoryRepository();
  const service = createBrowserSessionContainerService({ repository });
  await register(service, "big");
  await service.claimConnection({
    installationId: "install-big",
    containerId: "container-big",
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
  });
  const captureContext = {
    installationId: "install-big",
    containerId: "container-big",
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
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


function createP2MemoryRepository() {
  const containers = new Map();
  const installations = new Map();
  const connections = new Map();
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
    async registerInstallation({ container, installation }) {
      const containerRow = { id: container.id, label: container.label, mode: container.mode };
      const installationRow = {
        id: installation.id,
        container_id: installation.containerId,
        extension_version: installation.extensionVersion,
      };
      containers.set(container.id, containerRow);
      installations.set(installation.id, installationRow);
      return { container: containerRow, installation: installationRow };
    },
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
    async migrateConnection({ sourceType, roomName, accountName, containerId, targetContainerId }) {
      const key = keyFor({ sourceType, roomName, accountName });
      const existing = connections.get(key);
      if (!existing || existing.container_id !== containerId) return null;
      const row = { ...existing, container_id: targetContainerId };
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
    containerId: "container-big",
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
  });

  const updated = await service.updateConnectionPage({
    installationId: "install-big",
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
      containerId: "container-small",
      sourceType: "compass",
      roomName: "水泵直播间",
      accountName: "大号",
      pageUrl: "https://compass.jinritemai.com/screen/live/talent?live_room_id=2",
    }),
    (error) => error.status === 409 && /不属于/.test(error.message)
  );
});

test("连接迁移必须由原归属容器显式发起，不能自动改写", async () => {
  const repository = createP2MemoryRepository();
  const service = createBrowserSessionContainerService({ repository });
  await register(service, "big");
  await register(service, "small");
  await service.claimConnection({
    installationId: "install-big",
    containerId: "container-big",
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
  });

  const migrated = await service.migrateConnection({
    installationId: "install-big",
    containerId: "container-big",
    targetContainerId: "container-small",
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
  });
  assert.equal(migrated.containerId, "container-small");

  await assert.rejects(
    () => service.migrateConnection({
      installationId: "install-big",
      containerId: "container-big",
      targetContainerId: "container-small",
      sourceType: "compass",
      roomName: "水泵直播间",
      accountName: "大号",
    }),
    (error) => error.status === 409 && /不属于/.test(error.message)
  );
});
