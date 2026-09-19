const test = require("node:test");
const assert = require("node:assert/strict");
const { createBrowserSessionContainerService } = require("../src/services/browser-session-container-service");
const { hashBrowserSessionCredential } = require("../src/domain/browser-session-device");

function fixture({ status = "authorized", associated = true, owner = "device-a", lostOwnership = false } = {}) {
  const writes = [];
  const connection = { connection_id: 1, source_type: "compass", room_name: "room", account_name: "account",
    container_id: "container-a", owner_device_id: owner };
  const repository = {
    getInstallation: async () => ({ id: "installation-a", container_id: "container-a", device_id: associated ? "device-a" : null }),
    getDevice: async () => ({ id: "device-a", status, credential_hash: hashBrowserSessionCredential("fixture-proof-a") }),
    getContainer: async () => ({ id: "container-a", mode: "isolated" }),
    getConnection: async () => connection,
    getConnectionById: async () => connection,
    listConnectionsByContainer: async () => [connection],
    claimConnection: async input => { writes.push(input); return { status: "claimed", connection }; },
    updateConnectionPage: async input => { writes.push(input); return connection; },
    unbindConnection: async () => { assert.fail("legacy unscoped unbind must not be called"); },
    unbindOwnedConnection: async input => { writes.push(input); return lostOwnership ? null : connection; },
  };
  return { service: createBrowserSessionContainerService({ repository }), writes,
    input: { installationId: "installation-a", containerId: "container-a", connectionId: 1,
      sourceType: "compass", roomName: "room", accountName: "account",
      pageUrl: "https://compass.jinritemai.com/screen/live/talent?fixture=1", deviceCredential: "fixture-proof-a" } };
}
for (const method of ["claimConnection", "updateConnectionPage", "unbindConnection"]) {
  test(method + " rejects missing proof, wrong proof and missing device association before writing", async () => {
    for (const [options, proof, status] of [
      [{}, undefined, 409], [{}, "", 409], [{}, "wrong", 401], [{ associated: false }, "fixture-proof-a", 409],
    ]) {
      const { service, input, writes } = fixture(options);
      await assert.rejects(service[method]({ ...input, deviceCredential: proof }), error => error.status === status);
      assert.deepEqual(writes, []);
    }
  });
  test(method + " rejects pending and revoked devices before writing", async () => {
    for (const status of ["pending", "revoked"]) {
      const { service, input, writes } = fixture({ status });
      await assert.rejects(service[method](input), error => error.status === 409);
      assert.deepEqual(writes, []);
    }
  });
  test(method + " passes the verified stored device to its scoped write", async () => {
    const { service, input, writes } = fixture();
    await service[method](input);
    assert.equal(writes.length, 1);
    assert.equal(writes[0].deviceId, "device-a");
    if (method === "unbindConnection") {
      assert.deepEqual(writes[0], { connectionId: 1, deviceId: "device-a", containerId: "container-a" });
    }
  });
}

test("plugin unbind reports conflict when the scoped transaction loses ownership", async () => {
  const { service, input, writes } = fixture({ lostOwnership: true });
  await assert.rejects(service.unbindConnection(input), error => error.status === 409);
  assert.deepEqual(writes, [{ connectionId: 1, deviceId: "device-a", containerId: "container-a" }]);
});
