const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const request = require("supertest");
const { Pool } = require("pg");
const { assertGateConnectionString } = require("./postgres-gate-harness");
const { migrate } = require("../src/db/migrate");
const { createBrowserSessionContainerRepository } = require("../src/db/repositories/browser-session-container-repository");
const { createBrowserSessionContainerService } = require("../src/services/browser-session-container-service");
const { createBrowserSessionContainersRouter } = require("../src/routes/browser-session-containers");
const { createApp } = require("../src/app");
const { createRegistrationPlugin } = require("./verify-browser-session-registration-auth");
const BrowserSessionContext = require("../extensions/qianchuan-material-capture/browser-session-context");
const ConnectionController = require("../extensions/qianchuan-material-capture/live-dashboard-connection-controller");

// Evaluate the actual pure source normalizers without booting unrelated background services.
const background = fs.readFileSync(path.join(__dirname, "../extensions/qianchuan-material-capture/background.js"), "utf8");
const start = background.indexOf("function normalizeLiveDashboardSourceTags(");
const end = background.indexOf("function isLiveDashboardRuntimePage(", start);
assert.ok(start >= 0 && end > start);
const normalizeSource = vm.runInNewContext(background.slice(start, end) + "\nnormalizeLiveDashboardDataSource", { BrowserSessionContext });
const pageUrls = {
  compass: "https://compass.jinritemai.com/screen/live/talent?fixture=1",
  qianchuan: "https://qianchuan.jinritemai.com/board-next?fixture=1",
};

async function main() {
  const pool = new Pool({ connectionString: assertGateConnectionString(process.env.POSTGRES_GATE_URL), max: 3 });
  const checks = [];
  const ok = value => { checks.push(value); process.stdout.write("PASS " + value + "\n"); };
  try {
    await migrate(pool);
    const repository = createBrowserSessionContainerRepository(pool);
    const service = createBrowserSessionContainerService({ repository });
    const app = createApp({ browserSessionContainerRouter: createBrowserSessionContainersRouter({ service }) });
    const base = "/api/browser-sessions/connections";
    const post = (suffix, body) => request(app).post(base + suffix).send(body);
    async function snapshot() {
      const result = {};
      for (const table of ["browser_session_connections", "browser_session_connection_bindings", "browser_session_connection_aliases",
        "browser_session_connection_leases", "browser_session_connection_leases_v2"]) {
        result[table] = (await pool.query("SELECT * FROM " + table + " ORDER BY 1,2")).rows;
      }
      return result;
    }
    async function requestJson(url, options) {
      assert.equal(options.method, "POST");
      const response = await request(app).post(url).send(options.body);
      if (response.status >= 400) throw Object.assign(new Error(response.body.error), { status: response.status });
      assert.ok(!response.text.includes("fixture-proof-"));
      return response.body.data;
    }
    for (const sourceType of ["compass", "qianchuan"]) {
      const workstation = { id: "device-" + sourceType, label: "Fixture", credential: "fixture-proof-" + sourceType };
      const context = { installationId: "installation-" + sourceType, containerId: "container-" + sourceType,
        label: "Fixture", mode: "isolated", deviceCredential: workstation.credential };
      const registered = createRegistrationPlugin({ requestJson, context, workstation });
      await registered.controller.registerBrowserSessionInstallation();
      await repository.authorizeDevice(workstation.id);
      const other = { id: "other-" + sourceType, label: "Other", credential: "fixture-proof-other-" + sourceType };
      await service.registerInstallation({ container: { id: context.containerId, label: "Fixture", mode: "isolated" },
        installation: { id: "other-installation-" + sourceType, containerId: context.containerId, extensionVersion: "fixture" },
        device: other });
      await repository.authorizeDevice(other.id);
      const accountId = (await pool.query("INSERT INTO live_accounts(display_name,normalized_name) VALUES($1,$1) RETURNING id", ["fixture-" + sourceType])).rows[0].id;
      const source = { sourceType, roomName: "fixture-room", accountName: "fixture-" + sourceType, accountId };
      const identity = { ...source, installationId: context.installationId, containerId: context.containerId };
      const empty = await snapshot();
      await post("", identity).expect(409);
      assert.deepEqual(await snapshot(), empty);
      const intents = [], cleanups = [];
      const plugin = ConnectionController.create({
        BrowserSessionContext,
        normalizeLiveDashboardDataSource: normalizeSource,
        registerBrowserSessionInstallation: () => registered.controller.registerBrowserSessionInstallation(),
        resolveBrowserSessionWorkstation: () => registered.controller.resolveBrowserSessionWorkstation(),
        getBrowserSessionDeviceStatus: () => registered.controller.getBrowserSessionDeviceStatus(),
        saveBrowserSessionDeviceStatus: () => {}, // UI-only feedback, not an authentication/HTTP result.
        requestJson,
        updateCurrentBrowserSessionBindingIntent: async value => intents.push(value),
        getBrowserSessionLauncherClient: () => ({ cancelBindingIntent: async value => cleanups.push(value) }),
      });
      const reserved = await plugin.reserveLiveDashboardConnection(source);
      const beforeStale = await snapshot();
      await post("", { ...identity, deviceCredential: workstation.credential, reservationToken: "stale" }).expect(409);
      assert.deepEqual(await snapshot(), beforeStale);
      const claimed = await plugin.claimLiveDashboardConnection(reserved.source);
      const scope = { ...claimed.captureContext };
      const connectionId = claimed.connection.connectionId;
      assert.equal(claimed.connection.ownerDeviceId, workstation.id);
      assert.equal((await repository.getConnectionLeaseV2({ connectionId })).device_id, workstation.id);
      const page = await plugin.syncLiveDashboardConnectionPage(claimed.source, pageUrls[sourceType]);
      assert.equal(page.connection.pageUrl, pageUrls[sourceType]);
      assert.equal(intents.at(-1).status, "ready");
      ok(sourceType + ": actual plugin registration/reservation/claim/lease/page controllers with HTTP and SQL; stale reservation rejected");

      for (const suffix of ["", "/page", "/unbind"]) {
        const body = { ...scope, pageUrl: pageUrls[sourceType] + "&updated=1" };
        for (const proof of [undefined, "", "wrong", other.credential]) {
          const before = await snapshot();
          const result = await post(suffix, { ...body, deviceCredential: proof });
          assert.ok([401, 409].includes(result.status), "denied credentials for " + suffix);
          assert.deepEqual(await snapshot(), before);
        }
        for (const status of ["pending", "revoked"]) {
          await pool.query("UPDATE browser_session_devices SET status=$2 WHERE id=$1", [workstation.id, status]);
          const before = await snapshot();
          await post(suffix, body).expect(409);
          assert.deepEqual(await snapshot(), before);
        }
        await repository.authorizeDevice(workstation.id);
        await pool.query("UPDATE browser_plugin_installations SET device_id=NULL WHERE id=$1", [context.installationId]);
        const beforeOrphan = await snapshot();
        await post(suffix, body).expect(409);
        assert.deepEqual(await snapshot(), beforeOrphan);
        await pool.query("UPDATE browser_plugin_installations SET device_id=$2 WHERE id=$1", [context.installationId, workstation.id]);
        const beforeOther = await snapshot();
        await post(suffix, { ...body, installationId: "other-installation-" + sourceType,
          deviceCredential: other.credential }).expect(409);
        assert.deepEqual(await snapshot(), beforeOther);
      }
      ok(sourceType + ": all three plugin writes reject ID-only, wrong/cross-device proof, pending/revoked and orphan installation without connection/lease mutations");

      const beforeTerminal = await snapshot();
      await post("/unbind", { connectionId, expectedContainerId: context.containerId,
        deviceId: other.id, deviceCredential: other.credential }).expect(403);
      assert.deepEqual(await snapshot(), beforeTerminal);
      // Seed the legacy lease too: the current canonical plugin only creates v2.
      await pool.query("INSERT INTO browser_session_connection_leases(source_type,room_name,account_name,device_id,expires_at) VALUES($1,$2,$3,$4,'2099-01-01')",
        [sourceType, source.roomName, source.accountName, workstation.id]);
      let afterConcurrentChange, scopedUnbindCalls = 0;
      const racingRepository = { ...repository,
        async unbindConnection() { assert.fail("unsafe legacy unbind must not be called"); },
        async unbindConnectionBinding(input) {
          scopedUnbindCalls += 1;
          assert.deepEqual(input, { connectionId, deviceId: workstation.id, containerId: context.containerId });
          // Real competing ownership change after service read, before actual repository write.
          await pool.query("UPDATE browser_session_connections SET owner_device_id=$2 WHERE connection_id=$1",
            [connectionId, other.id]);
          await pool.query("UPDATE browser_session_connection_bindings SET device_id=$2 WHERE connection_id=$1 AND container_id=$3",
            [connectionId, other.id, context.containerId]);
          afterConcurrentChange = await snapshot();
          return repository.unbindConnectionBinding(input);
        },
      };
      const racingService = createBrowserSessionContainerService({ repository: racingRepository });
      await assert.rejects(racingService.unbindConnection(scope), error => error.status === 409);
      assert.equal(scopedUnbindCalls, 1);
      assert.deepEqual(await snapshot(), afterConcurrentChange,
        "failed legacy unbind changed leases after losing ownership");
      ok(sourceType + ": binding unbind ownership race returns 409 without deleting either lease or changing the competing owner");
      // Restore this isolated fixture's owner so the ordinary success path can run.
      await pool.query("UPDATE browser_session_connections SET owner_device_id=$2 WHERE connection_id=$1",
        [connectionId, workstation.id]);
      await pool.query("UPDATE browser_session_connection_bindings SET device_id=$2 WHERE connection_id=$1 AND container_id=$3",
        [connectionId, workstation.id, context.containerId]);
      await post("/unbind", scope).expect(200);
      assert.equal(await repository.getConnectionLeaseV2({ connectionId }), null);
      assert.equal(await repository.getConnectionLease(source), null);
      const legacyUnbound = await repository.getConnectionById(connectionId);
      assert.equal(legacyUnbound.container_id, null);
      assert.equal(legacyUnbound.owner_device_id, null);
      assert.equal(legacyUnbound.page_url, "");
      assert.equal(legacyUnbound.page_updated_at, null);
      assert.equal(legacyUnbound.reservation_token, null);
      assert.equal(legacyUnbound.reservation_state, "cancelled");
      await post("/page", { ...scope, pageUrl: pageUrls[sourceType] }).expect(404);
      await post("", scope).expect(409);
      ok(sourceType + ": legacy plugin unbind clears both leases and ownership/page state, and fences stale contexts");
      // Explicit new reservation is required before exercising the unchanged workstation path.
      const reReserved = await plugin.reserveLiveDashboardConnection(source);
      const reClaimed = await plugin.claimLiveDashboardConnection(reReserved.source);
      assert.equal(reClaimed.connection.connectionId, connectionId);
      assert.notEqual(reReserved.source.reservationToken, reserved.source.reservationToken);
      await pool.query("INSERT INTO browser_session_connection_leases(source_type,room_name,account_name,device_id,expires_at) VALUES($1,$2,$3,$4,'2099-01-01')",
        [sourceType, source.roomName, source.accountName, workstation.id]);
      const unbound = await plugin.unbindLiveDashboardConnection({ sourceId: claimed.source.id });
      assert.equal(unbound.source.bindingStatus, "unbound");
      assert.equal(cleanups.length, 1);
      assert.equal(await repository.getConnectionLeaseV2({ connectionId }), null);
      assert.equal(await repository.getConnectionLease(source), null);
      await post("/page", { ...scope, pageUrl: pageUrls[sourceType] }).expect(404);
      await post("", scope).expect(409); // cancelled reservation cannot be silently reused.
      ok(sourceType + ": existing workstation unbind retains ownership checks, clears both lease generations and fences stale contexts");
    }
    process.stdout.write(JSON.stringify({ status: "passed", groups: checks.length, database: "local-isolated", installedPlugin: false }) + "\n");
  } finally { await pool.end(); }
}
if (require.main === module) main().catch(error => {
  process.stderr.write("Connection auth gate failed: " + (error.code || error.name) + "\n");
  if (error.code === "ERR_ASSERTION" || error.message?.startsWith("expected ")) process.stderr.write(error.message + "\n");
  process.exitCode = 1;
});
