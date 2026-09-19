const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createBrowserSessionContainerService,
} = require("../src/services/browser-session-container-service");

function createRepository() {
  const connections = new Map();
  const installations = new Map();
  const devices = new Map();
  const keyFor = ({ sourceType, roomName, accountName }) =>
    [sourceType, roomName, accountName].join("|");

  return {
    // Successful registration fixture; transaction/security assertions use the real PostgreSQL gate.
    async registerAuthenticatedInstallation({ container, installation, device }) {
      const registered = this.registerDevice
        ? await this.registerDevice(device)
        : { device: { id: device.id, status: "authorized" } };
      installation = { ...installation, deviceId: device.id };
      const row = {
        id: installation.id,
        container_id: container.id,
        device_id: installation.deviceId || null,
      };
      installations.set(row.id, row);
      return { status: "registered", device: registered.device, container, installation: row };
    },
    async registerDevice({ id, label, credentialHash }) {
      const row = { id, label, credential_hash: credentialHash, status: "authorized" };
      devices.set(id, row);
      return { status: "registered", device: row };
    },
    async getInstallation(id) {
      return installations.get(id) || null;
    },
    async getDevice(id) {
      return devices.get(id) || null;
    },
    async listConnectionsByDevice(deviceId) {
      return Array.from(connections.values()).filter(
        (connection) => connection.owner_device_id === deviceId
      );
    },
    async getConnection(scope) {
      return connections.get(keyFor(scope)) || null;
    },
    async reserveConnection(scope) {
      const key = keyFor(scope);
      const existing = connections.get(key);
      if (existing?.container_id) {
        return { status: "conflict", reason: "already_bound", connection: existing };
      }
      if (existing?.owner_device_id && existing.owner_device_id !== scope.deviceId) {
        return { status: "conflict", reason: "owned_by_another_device", connection: existing };
      }
      const row = existing || {
        source_type: scope.sourceType,
        room_name: scope.roomName,
        account_name: scope.accountName,
        container_id: null,
      };
      row.owner_device_id = scope.deviceId;
      connections.set(key, row);
      return { status: "reserved", connection: row };
    },
  };
}

test("预留连接不占用浏览器会话，已绑定连接不能被再次预留", async () => {
  const repository = createRepository();
  const service = createBrowserSessionContainerService({ repository });
  await service.registerInstallation({
    container: { id: "container-one", label: "默认浏览器", mode: "shared" },
    installation: { id: "install-one", containerId: "container-one", extensionVersion: "0.1.51" },
    device: { id: "device-one", label: "运营电脑", credential: "secret-one" },
  });
  const scope = {
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "小号",
    installationId: "install-one",
    deviceCredential: "secret-one",
  };

  const reserved = await service.reserveConnection(scope);
  assert.equal(reserved.bindingStatus, "unbound");
  assert.equal(reserved.containerId, "");
  assert.equal(reserved.ownerDeviceId, "device-one");
  assert.equal((await service.listConnectionsForDevice(scope)).length, 1);

  await service.registerInstallation({
    container: { id: "container-two", label: "同事浏览器", mode: "shared" },
    installation: { id: "install-two", containerId: "container-two", extensionVersion: "0.1.51" },
    device: { id: "device-two", label: "同事电脑", credential: "secret-two" },
  });
  await assert.rejects(
    () => service.reserveConnection({
      ...scope,
      installationId: "install-two",
      deviceCredential: "secret-two",
    }),
    (error) => error.status === 409 && error.code === "connection_reserved_by_another_device"
  );

  await repository.reserveConnection({ ...scope, containerId: "container-one" });
  const bound = await repository.getConnection(scope);
  bound.container_id = "container-one";

  await assert.rejects(
    () => service.reserveConnection(scope),
    (error) => error.status === 409 && error.code === "connection_already_bound"
  );
});
