const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createBrowserSessionContainerService,
} = require("../src/services/browser-session-container-service");

function createRepository() {
  const containers = new Map();
  const installations = new Map();
  const connections = new Map();
  const keyFor = ({ sourceType, roomName, accountName }) =>
    [sourceType, roomName, accountName].join("|");

  return {
    async registerInstallation({ container, installation }) {
      containers.set(container.id, container);
      const row = {
        id: installation.id,
        container_id: installation.containerId,
        extension_version: installation.extensionVersion,
      };
      installations.set(installation.id, row);
      return { container, installation: row };
    },
    async getInstallation(id) {
      return installations.get(id) || null;
    },
    async getContainer(id) {
      return containers.get(id) || null;
    },
    async getConnection(scope) {
      return connections.get(keyFor(scope)) || null;
    },
    async listConnections() {
      return Array.from(connections.values());
    },
    async listConnectionsByContainer(containerId) {
      return Array.from(connections.values()).filter(
        (connection) => connection.container_id === containerId
      );
    },
    async claimConnection(connection) {
      const key = keyFor(connection);
      const existing = connections.get(key);
      if (existing?.container_id && existing.container_id !== connection.containerId) {
        return { status: "conflict", connection: existing };
      }
      const row = {
        ...(existing || {}),
        source_type: connection.sourceType,
        room_name: connection.roomName,
        account_name: connection.accountName,
        container_id: connection.containerId,
      };
      connections.set(key, row);
      return { status: "claimed", connection: row };
    },
    async unbindConnection(connection) {
      const key = keyFor(connection);
      const existing = connections.get(key);
      if (!existing || existing.container_id !== connection.containerId) return null;
      const row = {
        ...existing,
        container_id: null,
        page_url: "",
        page_updated_at: null,
      };
      connections.set(key, row);
      return row;
    },
  };
}

async function register(service, suffix) {
  return service.registerInstallation({
    container: { id: `container-${suffix}`, label: suffix, mode: "isolated" },
    installation: {
      id: `install-${suffix}`,
      containerId: `container-${suffix}`,
      extensionVersion: "0.1.0",
    },
  });
}

test("服务拒绝在同一个会话里绑定第二个罗盘连接", async () => {
  const service = createBrowserSessionContainerService({ repository: createRepository() });
  await register(service, "one");

  await service.claimConnection({
    installationId: "install-one",
    containerId: "container-one",
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
  });

  await assert.rejects(
    () => service.claimConnection({
      installationId: "install-one",
      containerId: "container-one",
      sourceType: "compass",
      roomName: "吹风机直播间",
      accountName: "小号",
    }),
    (error) => error.status === 409 && error.code === "compass_session_limit"
  );
});

test("解绑清空会话归属后允许另一个会话重新绑定", async () => {
  const service = createBrowserSessionContainerService({ repository: createRepository() });
  await register(service, "one");
  await register(service, "two");
  const scope = {
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
  };

  await service.claimConnection({
    installationId: "install-one",
    containerId: "container-one",
    ...scope,
  });
  const unbound = await service.unbindConnection({
    installationId: "install-one",
    containerId: "container-one",
    ...scope,
  });

  assert.equal(unbound.bindingStatus, "unbound");
  assert.equal(unbound.containerId, "");
  const rebound = await service.claimConnection({
    installationId: "install-two",
    containerId: "container-two",
    ...scope,
  });
  assert.equal(rebound.containerId, "container-two");
});
