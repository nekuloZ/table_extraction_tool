const test = require("node:test");
const assert = require("node:assert/strict");
const { createBrowserSessionContainerService } = require("../src/services/browser-session-container-service");
const { hashBrowserSessionCredential } = require("../src/domain/browser-session-device");
const { createRegistrationPlugin } = require("../scripts/verify-browser-session-registration-auth");
const input = {
  container: { id: "container", label: "Fixture", mode: "isolated" },
  installation: { id: "installation", containerId: "container", extensionVersion: "fixture" },
  device: { id: "workstation", label: "Fixture", credential: "new-fixture-proof" },
  previousDeviceCredential: "old-fixture-proof",
};

test("registration requires device proof before repository writes", async () => {
  const service = createBrowserSessionContainerService({ repository: {} });
  await assert.rejects(service.registerInstallation({ ...input, device: undefined }),
    error => error.status === 400 && /设备/.test(error.message));
});
test("service delegates proofs and registration to one atomic repository operation", async () => {
  let calls = 0;
  const service = createBrowserSessionContainerService({ repository: {
    async registerAuthenticatedInstallation(value) {
      calls++;
      assert.equal(value.device.credentialHash, hashBrowserSessionCredential(input.device.credential));
      assert.equal(value.previousCredentialHash, hashBrowserSessionCredential(input.previousDeviceCredential));
      assert.ok(!JSON.stringify(value).includes("fixture-proof"));
      return { status: "registered", container: input.container,
        installation: { id: "installation", container_id: "container", device_id: "workstation" },
        device: { id: "workstation", status: "pending" } };
    },
  } });
  const result = await service.registerInstallation(input);
  assert.equal(calls, 1);
  assert.equal(result.device.status, "pending");
});
test("atomic rejection statuses are exposed without credentials", async () => {
  for (const status of ["credential_conflict", "ownership_conflict", "migration_proof_required", "device_revoked", "migration_requires_review"]) {
    const service = createBrowserSessionContainerService({ repository: {
      registerAuthenticatedInstallation: async () => ({ status }),
    } });
    await assert.rejects(service.registerInstallation(input), error =>
      error.status === 409 && !error.message.includes("fixture-proof"));
  }
});
test("actual plugin forwards old proof and replaces it only after successful registration", async () => {
  const context = { installationId: "installation", containerId: "container", label: "Fixture", mode: "isolated", deviceCredential: "old-fixture-proof" };
  let fails = true;
  const plugin = createRegistrationPlugin({ context, workstation: input.device, requestJson: async (_url, options) => {
    assert.equal(options.body.previousDeviceCredential, context.deviceCredential);
    assert.equal(options.body.device.credential, input.device.credential);
    if (fails) throw new Error("fixture registration rejected");
    return { device: { id: "workstation", status: "authorized" } };
  } });
  await assert.rejects(plugin.controller.registerBrowserSessionInstallation());
  assert.deepEqual(plugin.local.session, context);
  fails = false;
  await plugin.controller.registerBrowserSessionInstallation();
  assert.equal(plugin.local.session.deviceCredential, input.device.credential);
  assert.equal(plugin.local.session.installationId, context.installationId);
});
module.exports = { createRegistrationPlugin };
