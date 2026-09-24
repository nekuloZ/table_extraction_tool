const assert = require("node:assert/strict");
const { Pool } = require("pg");
const { assertGateConnectionString } = require("./postgres-gate-harness");
const { migrate } = require("../src/db/migrate");
const { createBrowserSessionContainerRepository } = require("../src/db/repositories/browser-session-container-repository");
const { createBrowserSessionContainerService } = require("../src/services/browser-session-container-service");

async function main() {
  const pool = new Pool({ connectionString: assertGateConnectionString(process.env.POSTGRES_GATE_URL), max: 3 });
  try {
    await migrate(pool);
    const repository = createBrowserSessionContainerRepository(pool);
    const service = createBrowserSessionContainerService({ repository });
    const accountId = (await pool.query(
      "INSERT INTO live_accounts(display_name, normalized_name) VALUES($1, $1) RETURNING id",
      ["multi-session-gate"]
    )).rows[0].id;
    const operators = ["first", "second"].map((name) => ({
      installationId: `fixture-install-${name}`,
      containerId: `fixture-container-${name}`,
      deviceId: `fixture-device-${name}`,
      deviceCredential: `fixture-proof-${name}`,
    }));
    for (const operator of operators) {
      await service.registerInstallation({
        container: { id: operator.containerId, label: operator.deviceId, mode: "isolated" },
        installation: { id: operator.installationId, containerId: operator.containerId, extensionVersion: "gate" },
        device: { id: operator.deviceId, label: operator.deviceId, credential: operator.deviceCredential },
      });
      await repository.authorizeDevice(operator.deviceId);
    }
    const scope = { sourceType: "compass", roomName: "水泵直播间",
      accountName: "multi-session-gate", accountId };
    const bind = async (operator) => {
      const reserved = await service.reserveConnection({ ...scope, ...operator });
      assert.equal(reserved.status, "reserved");
      const claimed = await service.claimConnection({ ...scope, ...operator,
        connectionId: reserved.connectionId, reservationToken: reserved.reservationToken,
        allowSharedBinding: true });
      assert.equal(claimed.bindingStatus, "bound");
      return claimed;
    };
    const first = await bind(operators[0]);
    const second = await bind(operators[1]);
    assert.equal(first.connectionId, second.connectionId);
    assert.notEqual(first.containerId, second.containerId);
    const pageUrl = (name) => `https://compass.jinritemai.com/screen/live/talent?fixture=${name}`;
    for (const [index, operator] of operators.entries()) {
      await service.updateConnectionPage({ ...scope, ...operator, connectionId: first.connectionId,
        pageUrl: pageUrl(index ? "second" : "first") });
    }
    const [firstOwned, secondOwned] = await Promise.all(operators.map((operator) =>
      service.listConnectionsForDevice({ deviceId: operator.deviceId, deviceCredential: operator.deviceCredential })
    ));
    assert.equal(firstOwned[0].pageUrl, pageUrl("first"));
    assert.equal(secondOwned[0].pageUrl, pageUrl("second"));
    await service.acquireConnectionLease({ ...scope, ...operators[0], connectionId: first.connectionId });
    await assert.rejects(
      service.acquireConnectionLease({ ...scope, ...operators[1], connectionId: first.connectionId }),
      (error) => error.code === "CAPTURE_CHANNEL_OCCUPIED"
    );
    const occupied = await service.listConnectionsForDevice({ deviceId: operators[1].deviceId,
      deviceCredential: operators[1].deviceCredential });
    assert.equal(occupied[0].captureChannel.status, "occupied");
    assert.equal((await service.releaseConnectionLease({ ...scope, ...operators[0], connectionId: first.connectionId })).status, "released");
    await service.acquireConnectionLease({ ...scope, ...operators[1], connectionId: first.connectionId });
    const unbound = await service.unbindConnection({ connectionId: first.connectionId,
      expectedContainerId: operators[1].containerId, deviceId: operators[1].deviceId,
      deviceCredential: operators[1].deviceCredential });
    assert.equal(unbound.bindingStatus, "unbound");
    assert.equal((await service.listConnectionsForDevice({ deviceId: operators[0].deviceId,
      deviceCredential: operators[0].deviceCredential }))[0].pageUrl, pageUrl("first"));
    assert.equal((await service.listConnectionsForDevice({ deviceId: operators[1].deviceId,
      deviceCredential: operators[1].deviceCredential })).length, 0);
    assert.equal(await repository.getConnectionLeaseV2({ connectionId: first.connectionId }), null);
    const legacy = { installationId: "fixture-install-legacy", containerId: "fixture-container-legacy",
      deviceId: "fixture-device-legacy", deviceCredential: "fixture-proof-legacy" };
    await service.registerInstallation({
      container: { id: legacy.containerId, label: legacy.containerId, mode: "isolated" },
      installation: { id: legacy.installationId, containerId: legacy.containerId, extensionVersion: "legacy" },
      device: { id: legacy.deviceId, label: legacy.deviceId, credential: legacy.deviceCredential },
    });
    await repository.authorizeDevice(legacy.deviceId);
    const legacyAccountId = (await pool.query(
      "INSERT INTO live_accounts(display_name, normalized_name) VALUES($1, $1) RETURNING id",
      ["legacy-session-gate"]
    )).rows[0].id;
    const legacyScope = { sourceType: "compass", roomName: "旧版直播间",
      accountName: "legacy-session-gate", accountId: legacyAccountId };
    const legacyReservation = await service.reserveConnection({ ...legacyScope, ...legacy });
    const legacyClaim = await service.claimConnection({ ...legacyScope, ...legacy,
      connectionId: legacyReservation.connectionId, reservationToken: legacyReservation.reservationToken });
    assert.equal(legacyClaim.bindingStatus, "bound");
    assert.ok(await repository.getConnectionBinding({ connectionId: legacyClaim.connectionId,
      containerId: legacy.containerId, deviceId: legacy.deviceId }));
    await service.acquireConnectionLease({ ...legacyScope, ...legacy, connectionId: legacyClaim.connectionId });
    process.stdout.write("PASS two authorized sessions share one account, keep separate URLs, fence lease, release, and unbind independently\n");
    process.stdout.write("PASS legacy claim also creates an authenticated binding before lease\n");
  } finally {
    await pool.end();
  }
}

if (require.main === module) main().catch((error) => {
  process.stderr.write(`Multi-session capture gate failed: ${error.code || error.name}: ${error.message}\n`);
  process.exitCode = 1;
});
