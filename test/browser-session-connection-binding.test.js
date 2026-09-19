const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createBrowserSessionContainerService,
} = require("../src/services/browser-session-container-service");

function createRepository() {
  const containers = new Map();
  const installations = new Map();
  const devices = new Map();
  const connections = new Map();
  let nextConnectionId = 1;
  const keyFor = ({ sourceType, roomName, accountName }) =>
    [sourceType, roomName, accountName].join("|");

  return {
    async registerAuthenticatedInstallation({ container, installation, device }) {
      containers.set(container.id, container);
      devices.set(device.id, { id: device.id, status: "authorized", credential_hash: device.credentialHash });
      const row = {
        id: installation.id,
        container_id: installation.containerId,
        device_id: device.id,
        extension_version: installation.extensionVersion,
      };
      installations.set(installation.id, row);
      return { status: "registered", container, installation: row, device: devices.get(device.id) };
    },
    async getDevice(id) { return devices.get(id) || null; },
    async getInstallation(id) {
      return installations.get(id) || null;
    },
    async getContainer(id) {
      return containers.get(id) || null;
    },
    async getConnection(scope) {
      return connections.get(keyFor(scope)) || null;
    },
    async getConnectionById(id) {
      return [...connections.values()].find(row => row.connection_id === id) || null;
    },
    async listConnections() {
      return Array.from(connections.values());
    },
    async listConnectionsByContainer(containerId) {
      return Array.from(connections.values()).filter(
        (connection) => connection.container_id === containerId
      );
    },
    async reserveConnection(connection) {
      const key = keyFor(connection);
      const existing = connections.get(key);
      assert.ok(existing && !existing.container_id, "fixture reserves only a previously unbound connection");
      const row = { ...existing, owner_device_id: connection.deviceId,
        reservation_token: connection.reservationToken, reservation_state: "reserved" };
      connections.set(key, row);
      return { status: "reserved", connection: row };
    },
    async claimConnection(connection) {
      const key = keyFor(connection);
      const existing = connections.get(key);
      if (existing?.reservation_state === "cancelled") return { status: "reservation_required" };
      if (existing?.reservation_token && existing.reservation_token !== connection.reservationToken) {
        return { status: "reservation_expired" };
      }
      if (existing?.container_id && existing.container_id !== connection.containerId) {
        return { status: "conflict", connection: existing };
      }
      const row = {
        ...(existing || {}),
        connection_id: existing?.connection_id || nextConnectionId++,
        source_type: connection.sourceType,
        room_name: connection.roomName,
        account_name: connection.accountName,
        container_id: connection.containerId,
        owner_device_id: connection.deviceId,
      };
      connections.set(key, row);
      return { status: "claimed", connection: row };
    },
    async unbindOwnedConnection(connection) {
      const entry = [...connections.entries()].find(([, row]) => row.connection_id === connection.connectionId);
      if (!entry) return null;
      const [key, existing] = entry;
      if (existing.container_id !== connection.containerId || existing.owner_device_id !== connection.deviceId) return null;
      const row = {
        ...existing,
        container_id: null,
        owner_device_id: null,
        page_url: "",
        page_updated_at: null,
        reservation_state: "cancelled",
        reservation_token: null,
      };
      connections.set(key, row);
      return row;
    },
  };
}

async function register(service, suffix) {
  return service.registerInstallation({
    device: { label: "Fixture", credential: "fixture-registration-proof" },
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
    deviceCredential: "fixture-registration-proof",
    containerId: "container-one",
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
  });

  await assert.rejects(
    () => service.claimConnection({
      installationId: "install-one",
      deviceCredential: "fixture-registration-proof",
      containerId: "container-one",
      sourceType: "compass",
      roomName: "吹风机直播间",
      accountName: "小号",
    }),
    (error) => error.status === 409 && error.code === "compass_session_limit"
  );
});

test("解绑清空会话归属后，另一个会话必须重新预留才能绑定", async () => {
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
    deviceCredential: "fixture-registration-proof",
    containerId: "container-one",
    ...scope,
  });
  const unbound = await service.unbindConnection({
    installationId: "install-one",
    deviceCredential: "fixture-registration-proof",
    containerId: "container-one",
    ...scope,
  });

  assert.equal(unbound.bindingStatus, "unbound");
  assert.equal(unbound.containerId, "");
  await assert.rejects(service.claimConnection({
    installationId: "install-two", deviceCredential: "fixture-registration-proof",
    containerId: "container-two", ...scope,
  }), error => error.code === "connection_reservation_required");
  const reserved = await service.reserveConnection({
    installationId: "install-two", deviceCredential: "fixture-registration-proof", ...scope,
  });
  const rebound = await service.claimConnection({
    installationId: "install-two",
    deviceCredential: "fixture-registration-proof",
    containerId: "container-two",
    reservationToken: reserved.reservationToken,
    ...scope,
  });
  assert.equal(rebound.containerId, "container-two");
});
