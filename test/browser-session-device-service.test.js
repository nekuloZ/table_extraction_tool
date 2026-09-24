const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createBrowserSessionContainerService,
} = require("../src/services/browser-session-container-service");
const { decideConnectionLease } = require("../src/domain/browser-session-device");

function createMemoryRepository() {
  const containers = new Map();
  const installations = new Map();
  const devices = new Map();
  const connections = new Map();
  const leases = new Map();
  const keyFor = ({ sourceType, roomName, accountName }) =>
    [sourceType, roomName, accountName].join("|");

  return {
    async registerDevice({ id, label, credentialHash }) {
      const existing = devices.get(id);
      if (existing && existing.credential_hash !== credentialHash) {
        return { status: "credential_conflict", device: existing };
      }
      const device = {
        id,
        label,
        credential_hash: credentialHash,
        status: existing?.status || "pending",
      };
      devices.set(id, device);
      return { status: existing ? "registered" : "created", device };
    },
    async getDevice(id) {
      return devices.get(id) || null;
    },
    async authorizeDevice(id) {
      const device = devices.get(id);
      if (!device) return null;
      const authorized = { ...device, status: "authorized" };
      devices.set(id, authorized);
      return authorized;
    },
    async mergeLegacyDeviceIntoWorkstation({ legacyDeviceId, workstationId }) {
      const legacy = devices.get(legacyDeviceId);
      const workstation = devices.get(workstationId);
      if (!legacy || !workstation) return workstation || null;
      const merged = {
        ...workstation,
        status:
          legacy.status === "authorized" || workstation.status === "authorized"
            ? "authorized"
            : workstation.status,
      };
      devices.set(workstationId, merged);
      devices.set(legacyDeviceId, { ...legacy, status: "revoked" });
      for (const [id, installation] of installations.entries()) {
        if (installation.device_id === legacyDeviceId) {
          installations.set(id, { ...installation, device_id: workstationId });
        }
      }
      return merged;
    },
    // Memory fixture for service behavior; real atomicity is covered by the PostgreSQL gate.
    async registerAuthenticatedInstallation({ container, installation, device, previousCredentialHash }) {
      const old = installations.get(installation.id);
      if (old && old.device_id !== device.id && devices.get(old.device_id)?.credential_hash !== previousCredentialHash) {
        return { status: "migration_proof_required" };
      }
      const registered = await this.registerDevice(device);
      if (registered.status === "credential_conflict") return registered;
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
      const savedDevice = old && old.device_id !== device.id
        ? await this.mergeLegacyDeviceIntoWorkstation({ legacyDeviceId: old.device_id, workstationId: device.id })
        : registered.device;
      return { status: "registered", container: containerRow, installation: installationRow, device: savedDevice };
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
    async claimConnection(connection) {
      const key = keyFor(connection);
      const existing = connections.get(key);
      if (existing && existing.container_id !== connection.containerId) {
        return { status: "conflict", connection: existing };
      }
      const saved = existing || {
        source_type: connection.sourceType,
        room_name: connection.roomName,
        account_name: connection.accountName,
        container_id: connection.containerId,
      };
      connections.set(key, saved);
      return { status: "claimed", connection: saved };
    },
    async acquireConnectionLease({ connection, deviceId, now, ttlMs }) {
      const key = keyFor(connection);
      const decision = decideConnectionLease({
        existing: leases.get(key),
        deviceId,
        now,
        ttlMs,
      });
      if (decision.status === "conflict") return { status: "conflict", expiresAt: decision.expiresAt };
      const lease = { device_id: deviceId, expires_at: decision.expiresAt };
      leases.set(key, lease);
      return { status: decision.status, lease };
    },
    async getConnectionLease(connection) {
      return leases.get(keyFor(connection)) || null;
    },
  };
}

async function register(service, suffix = "a") {
  return service.registerInstallation({
    container: { id: `container-${suffix}`, label: `浏览器${suffix}`, mode: "isolated" },
    installation: {
      id: `installation-${suffix}`,
      containerId: `container-${suffix}`,
      extensionVersion: "0.1.25",
    },
    device: {
      label: `设备${suffix}`,
      credential: `secret-${suffix}`,
    },
  });
}

async function registerOnWorkstation(service, suffix, workstationId = "workstation-office", previousDeviceCredential = "") {
  return service.registerInstallation({
    container: { id: `container-${suffix}`, label: `浏览器${suffix}`, mode: "isolated" },
    installation: {
      id: `installation-${suffix}`,
      containerId: `container-${suffix}`,
      extensionVersion: "0.1.25",
    },
    previousDeviceCredential,
    device: {
      id: workstationId,
      label: "运营电脑",
      credential: "workstation-secret",
    },
  });
}

function captureContext(suffix = "a") {
  return {
    installationId: `installation-${suffix}`,
    containerId: `container-${suffix}`,
    deviceCredential: `secret-${suffix}`,
    sourceType: "compass",
    roomName: "水泵直播间",
    accountName: "大号",
  };
}

test("待授权设备不能认领连接，授权后才能申请租约", async () => {
  const service = createBrowserSessionContainerService({
    repository: createMemoryRepository(),
    now: () => new Date("2026-07-11T03:00:00.000Z"),
  });
  const registered = await register(service);
  assert.equal(registered.device.status, "pending");

  await assert.rejects(
    () => service.claimConnection(captureContext()),
    (error) => error.status === 409 && /等待运营授权/.test(error.message)
  );

  await service.authorizeDevice({ deviceId: "installation-a" });
  await service.claimConnection(captureContext());
  const lease = await service.acquireConnectionLease(captureContext());
  assert.equal(lease.status, "acquire");
  assert.equal(lease.expiresAt, "2026-07-11T03:02:00.000Z");
});

test("同一电脑上的多个插件实例继承一次授权", async () => {
  const repository = createMemoryRepository();
  const service = createBrowserSessionContainerService({ repository });

  const first = await registerOnWorkstation(service, "a");
  assert.equal(first.device.id, "workstation-office");
  assert.equal(first.device.status, "pending");

  await service.authorizeDevice({ deviceId: "workstation-office" });
  const second = await registerOnWorkstation(service, "b");

  assert.equal(second.installation.deviceId, "workstation-office");
  assert.equal(second.device.status, "authorized");
});

test("旧版浏览器实例授权在升级后自动并入电脑授权", async () => {
  const repository = createMemoryRepository();
  const service = createBrowserSessionContainerService({ repository });

  await register(service, "a");
  await service.authorizeDevice({ deviceId: "installation-a" });
  const upgraded = await registerOnWorkstation(service, "a", "workstation-office", "secret-a");

  assert.equal(upgraded.installation.deviceId, "workstation-office");
  assert.equal(upgraded.device.status, "authorized");
  assert.equal((await repository.getDevice("installation-a")).status, "revoked");
});

test("结构化提交缺少设备凭据时拒绝上传", async () => {
  const service = createBrowserSessionContainerService({
    repository: createMemoryRepository(),
  });
  await register(service);
  const context = { ...captureContext() };
  delete context.deviceCredential;

  await assert.rejects(
    () => service.assertCompassSubmission({
      captureContext: context,
      sheet: { room_name: "水泵直播间", account_name: "大号" },
    }),
    (error) => error.status === 409 && /缺少授权凭据/.test(error.message)
  );
});

test("有效租约阻止另一台已授权设备提交同一连接", async () => {
  const repository = createMemoryRepository();
  const service = createBrowserSessionContainerService({
    repository,
    now: () => new Date("2026-07-11T03:00:00.000Z"),
  });
  await register(service, "a");
  await service.registerInstallation({
    container: { id: "container-a", label: "浏览器a", mode: "isolated" },
    installation: {
      id: "installation-b",
      containerId: "container-a",
      extensionVersion: "0.1.25",
    },
    device: { label: "设备b", credential: "secret-b" },
  });
  await service.authorizeDevice({ deviceId: "installation-a" });
  await service.authorizeDevice({ deviceId: "installation-b" });
  await service.claimConnection(captureContext("a"));
  await service.acquireConnectionLease(captureContext("a"));

  const secondDevice = {
    ...captureContext("b"),
    containerId: "container-a",
  };
  await assert.rejects(
    () => service.acquireConnectionLease(secondDevice),
    (error) => error.status === 409 && error.code === "CAPTURE_CHANNEL_OCCUPIED"
  );
  await assert.rejects(
    () => service.assertCompassSubmission({
      captureContext: secondDevice,
      sheet: { room_name: "水泵直播间", account_name: "大号" },
    }),
    (error) => error.status === 409 && /租约/.test(error.message)
  );
});
