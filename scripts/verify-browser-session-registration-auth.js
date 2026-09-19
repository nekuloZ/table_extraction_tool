const assert = require("node:assert/strict");
const request = require("supertest");
const { Pool } = require("pg");
const { assertGateConnectionString } = require("./postgres-gate-harness");
const { migrate } = require("../src/db/migrate");
const { createBrowserSessionContainerRepository } = require("../src/db/repositories/browser-session-container-repository");
const { createBrowserSessionContainerService } = require("../src/services/browser-session-container-service");
const { createBrowserSessionContainersRouter } = require("../src/routes/browser-session-containers");
const { createApp } = require("../src/app");

const Controller = require("../extensions/qianchuan-material-capture/browser-session-controller");
const Context = require("../extensions/qianchuan-material-capture/browser-session-context");

function createRegistrationPlugin({ requestJson, context, workstation }) {
  const local = { session: structuredClone(context) };
  const controller = Controller.create({
    BrowserSessionContext: Context,
    BrowserSessionLauncherClient: { createBrowserSessionAgentClient: () => ({
      getWorkstationIdentity: async () => structuredClone(workstation),
    }) },
    browserExtensionVersion: () => "fixture",
    browserSessionContextKey: "session",
    browserSessionDeviceStatusKey: "deviceStatus",
    createBrowserSessionId: () => "unexpected-new-id",
    requestBrowserSessionJson: requestJson,
    chrome: { storage: { local: {
      get: async () => structuredClone(local),
      set: async values => Object.assign(local, structuredClone(values)),
    } } },
  });
  return { controller, local };
}

function registration(name, deviceId = name, credential = "fixture-" + deviceId) {
  return { container: { id: "container-" + name, label: "Fixture", mode: "isolated" },
    installation: { id: name, containerId: "container-" + name, extensionVersion: "fixture" },
    device: { id: deviceId, label: "Fixture", credential } };
}

async function main() {
  const pool = new Pool({ connectionString: assertGateConnectionString(process.env.POSTGRES_GATE_URL), max: 5 });
  const checks = [];
  const ok = name => { checks.push(name); process.stdout.write("PASS " + name + "\n"); };
  try {
    await migrate(pool);
    const repository = createBrowserSessionContainerRepository(pool);
    const service = createBrowserSessionContainerService({ repository });
    const app = createApp({ browserSessionContainerRouter: createBrowserSessionContainersRouter({ service }) });
    const post = body => request(app).post("/api/browser-sessions/register").send(body);
    const snapshot = async () => {
      const result = {};
      for (const table of ["browser_session_devices", "browser_plugin_installations", "browser_session_containers",
        "browser_session_connections", "browser_session_connection_leases", "browser_session_connection_leases_v2",
        "browser_session_upload_attempts"]) {
        result[table] = (await pool.query("SELECT * FROM " + table + " ORDER BY 1")).rows;
      }
      return result;
    };
    await post(registration("legacy")).expect(201);
    await repository.authorizeDevice("legacy");
    const initial = await snapshot();
    await post(registration("legacy", "attacker")).expect(409);
    assert.deepEqual(await snapshot(), initial);
    await post({ ...registration("legacy", "attacker"), previousDeviceCredential: "wrong" }).expect(409);
    assert.deepEqual(await snapshot(), initial);
    ok("existing authorized installation cannot be acquired by ID; missing and wrong legacy proof leave no writes");
    await post({ ...registration("fresh"), device: undefined }).expect(400);
    const fresh = await post(registration("fresh", "workstation")).expect(201);
    assert.equal(fresh.body.data.device.status, "pending");
    await repository.authorizeDevice("workstation");
    await post(registration("fresh", "workstation", "wrong")).expect(409);
    await post(registration("another", "workstation")).expect(201);
    await post(registration("fresh", "another-device")).expect(409);
    await post(registration("fresh", "workstation")).expect(201);
    ok("new device remains pending, same-device retries and multiple installations succeed; wrong proof and rebinding fail");

    const connection = (await pool.query(
      "INSERT INTO browser_session_connections(source_type,room_name,account_name,container_id,owner_device_id) VALUES('compass','fixture-room','fixture-account','container-legacy','legacy') RETURNING *"
    )).rows[0];
    await pool.query("INSERT INTO browser_session_connection_leases(source_type,room_name,account_name,device_id,expires_at) VALUES('compass','fixture-room','fixture-account','legacy','2099-01-01')");
    await pool.query("INSERT INTO browser_session_connection_leases_v2(connection_id,device_id,expires_at) VALUES($1,'legacy','2099-01-01')", [connection.connection_id]);
    await pool.query("INSERT INTO browser_session_upload_attempts(installation_id,device_id,status) VALUES('legacy','legacy','succeeded')");
    const beforeMigration = await snapshot();
    const migration = { ...registration("legacy", "workstation"), previousDeviceCredential: "fixture-legacy" };
    await repository.revokeDevice("workstation");
    const revoked = await snapshot();
    await post(migration).expect(409);
    assert.deepEqual(await snapshot(), revoked);
    await repository.authorizeDevice("workstation");
    // Inject an actual late SQL error: all earlier device/container/installation writes must roll back.
    await pool.query("CREATE FUNCTION reject_fixture_lease() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture rollback'; END $$");
    await pool.query("CREATE TRIGGER reject_fixture_lease BEFORE UPDATE ON browser_session_connection_leases_v2 FOR EACH ROW EXECUTE FUNCTION reject_fixture_lease()");
    const beforeFailure = await snapshot();
    await assert.rejects(service.registerInstallation({ ...migration, device: registration("legacy", "rollback-target").device }), error => error.code === "P0001");
    assert.deepEqual(await snapshot(), beforeFailure);
    await pool.query("DROP TRIGGER reject_fixture_lease ON browser_session_connection_leases_v2");
    await pool.query("DROP FUNCTION reject_fixture_lease()");
    ok("revoked destination cannot regain authorization; late SQL failure rolls back every registration/migration write");

    await post(migration).expect(201);
    const afterMigration = await snapshot();
    for (const table of ["browser_session_connection_leases", "browser_session_connection_leases_v2"]) {
      const before = beforeMigration[table][0], after = afterMigration[table][0];
      assert.equal(after.device_id, "workstation");
      assert.deepEqual(after.expires_at, before.expires_at);
      assert.deepEqual(after.created_at, before.created_at);
    }
    assert.equal(afterMigration.browser_session_connections[0].owner_device_id, "workstation");
    assert.equal(afterMigration.browser_plugin_installations.find(row => row.id === "legacy").device_id, "workstation");
    assert.equal(afterMigration.browser_session_devices.find(row => row.id === "legacy").status, "revoked");
    assert.deepEqual(afterMigration.browser_session_upload_attempts, beforeMigration.browser_session_upload_attempts);
    await post(migration).expect(201); // lost success receipt: old proof is harmless once new binding exists.
    await post(registration("legacy")).expect(409);
    ok("successful migration preserves both lease generations and historical upload attribution; retry is idempotent");

    await post(registration("race")).expect(201);
    await repository.authorizeDevice("race");
    const outcomes = await Promise.all(["race-a", "race-b"].map(id => post({
      ...registration("race", id), previousDeviceCredential: "fixture-race",
    })));
    assert.deepEqual(outcomes.map(item => item.status).sort(), [201, 409]);
    const winner = (await repository.getInstallation("race")).device_id;
    const loser = winner === "race-a" ? "race-b" : "race-a";
    assert.equal(await repository.getDevice(loser), null);
    assert.equal((await repository.getDevice(winner)).status, "authorized");
    const newRace = await Promise.all(["new-a", "new-b"].map(id => post(registration("new-race", id))));
    assert.deepEqual(newRace.map(item => item.status).sort(), [201, 409]);
    ok("concurrent legacy transfer and new installation registration have one winner without orphan device writes");

    await post(registration("plugin-legacy")).expect(201);
    await repository.authorizeDevice("plugin-legacy");
    const context = { installationId: "plugin-legacy", containerId: "container-plugin-legacy",
      label: "Fixture", mode: "isolated", deviceCredential: "fixture-plugin-legacy" };
    let loseReply = true;
    const plugin = createRegistrationPlugin({ context, workstation: registration("unused", "plugin-workstation").device,
      requestJson: async (url, options) => {
        assert.equal(options.body.previousDeviceCredential, context.deviceCredential);
        const response = await request(app).post(url).send(options.body).expect(201);
        assert.ok(!response.text.includes("fixture-plugin-legacy"));
        assert.ok(!response.text.includes("fixture-plugin-workstation"));
        if (loseReply) throw new Error("fixture lost reply");
        return response.body.data;
      },
    });
    await assert.rejects(plugin.controller.registerBrowserSessionInstallation(), /lost reply/);
    assert.deepEqual(plugin.local.session, context);
    loseReply = false;
    await plugin.controller.registerBrowserSessionInstallation();
    assert.equal(plugin.local.session.deviceCredential, "fixture-plugin-workstation");
    assert.equal((await repository.getInstallation("plugin-legacy")).device_id, "plugin-workstation");
    ok("actual plugin/context to HTTP/service/repository/PG migrates with both proofs and retries a lost success reply");

    const paired = createRegistrationPlugin({ context: plugin.local.session,
      workstation: registration("unused", "plugin-workstation").device,
      requestJson: async (url, options) => {
        const response = await request(app).post(url).send(options.body).expect(201);
        return response.body.data;
      },
    });
    await paired.controller.saveBrowserSessionContainerContext({ id: "paired-container", label: "Paired", mode: "isolated" });
    await paired.controller.registerBrowserSessionInstallation();
    assert.equal((await repository.getInstallation("plugin-legacy")).container_id, "paired-container");
    assert.equal((await repository.getInstallation("plugin-legacy")).device_id, "plugin-workstation");
    ok("actual existing pairing flow retains installation identity while authenticated device selects its container");

    await post(registration("pending-legacy")).expect(201);
    const pending = await post({ ...registration("pending-legacy", "pending-target"),
      previousDeviceCredential: "fixture-pending-legacy" }).expect(201);
    assert.equal(pending.body.data.device.status, "pending");
    await post(registration("revoked-legacy")).expect(201);
    await repository.revokeDevice("revoked-legacy");
    const beforeRevoked = await snapshot();
    await post({ ...registration("revoked-legacy", "workstation"),
      previousDeviceCredential: "fixture-revoked-legacy" }).expect(409);
    assert.deepEqual(await snapshot(), beforeRevoked);
    await post({ ...registration("fresh", "workstation", "wrong"),
      container: { id: "different-container", label: "Fixture", mode: "isolated" },
      installation: { id: "fresh", containerId: "different-container", extensionVersion: "fixture" },
    }).expect(409);
    await repository.registerInstallation({ container: { id: "unowned-container", label: "Fixture", mode: "isolated" },
      installation: { id: "unowned", containerId: "unowned-container", extensionVersion: "fixture" } });
    await post({ ...registration("unowned", "workstation"),
      container: { id: "unowned-container", label: "Fixture", mode: "isolated" },
      installation: { id: "unowned", containerId: "unowned-container", extensionVersion: "fixture" },
    }).expect(409);
    ok("pending migration never grants authority; revoked source, wrong pairing proof and ownerless installation cannot be acquired");

    await post(registration("busy-legacy")).expect(201);
    await repository.authorizeDevice("busy-legacy");
    const access = (await pool.query("INSERT INTO competitor_access_accounts(name) VALUES('fixture-access') RETURNING id")).rows[0].id;
    const session = (await pool.query("INSERT INTO competitor_collection_sessions(access_account_id,owner_device_id,container_id,label) VALUES($1,'busy-legacy','container-busy-legacy','Fixture') RETURNING *", [access])).rows[0];
    const beforeBusy = await snapshot();
    const busy = await post({ ...registration("busy-legacy", "workstation"),
      previousDeviceCredential: "fixture-busy-legacy" }).expect(409);
    assert.match(busy.body.error, /关联会话/);
    assert.deepEqual(await snapshot(), beforeBusy);
    assert.deepEqual((await pool.query("SELECT * FROM competitor_collection_sessions WHERE id=$1", [session.id])).rows[0], session);
    ok("existing competitor session blocks automatic migration without changing its ownership");

    await post(registration("capturing-legacy")).expect(201);
    await repository.authorizeDevice("capturing-legacy");
    const account = (await pool.query("INSERT INTO live_accounts(display_name,normalized_name) VALUES('Fixture','fixture') RETURNING id")).rows[0].id;
    const captureConnection = (await pool.query(
      "INSERT INTO browser_session_connections(source_type,room_name,account_name,container_id,owner_device_id) VALUES('qianchuan','fixture-room','capture-account','container-capturing-legacy','capturing-legacy') RETURNING connection_id"
    )).rows[0].connection_id;
    const capture = (await pool.query(
      "INSERT INTO plugin_capture_contexts(capture_id,connection_id,account_id,installation_id,device_id,captured_at,payload_hash) " +
      "VALUES('00000000-0000-4000-8000-000000000001',$1,$2,'capturing-legacy','capturing-legacy',NOW(),$3) RETURNING *",
      [captureConnection, account, "0".repeat(64)]
    )).rows[0];
    const captureMigration = { ...registration("capturing-legacy", "capture-workstation"),
      previousDeviceCredential: "fixture-capturing-legacy" };
    const beforeCapture = await snapshot();
    await post(captureMigration).expect(409);
    assert.deepEqual(await snapshot(), beforeCapture);
    assert.deepEqual((await pool.query("SELECT * FROM plugin_capture_contexts WHERE id=$1", [capture.id])).rows[0], capture);
    // A finished record is history, not a reason to delete its device FK or block a valid migration.
    await pool.query("UPDATE plugin_capture_contexts SET state='uploaded' WHERE id=$1", [capture.id]);
    const finishedCapture = (await pool.query("SELECT * FROM plugin_capture_contexts WHERE id=$1", [capture.id])).rows[0];
    await post(captureMigration).expect(201);
    assert.deepEqual((await pool.query("SELECT * FROM plugin_capture_contexts WHERE id=$1", [capture.id])).rows[0], finishedCapture);
    assert.equal((await repository.getDevice("capturing-legacy")).status, "revoked");
    ok("unfinished capture blocks migration; finished capture and historical device attribution remain intact");


    // Hold a real revocation transaction. Signal only the SQL boundary; do not mock its result.
    for (const revokedId of ["concurrent-legacy", "workstation"]) {
      const id = revokedId === "workstation" ? "concurrent-target-case" : "concurrent-legacy";
      await post(registration(id)).expect(201);
      await repository.authorizeDevice(id);
      const revoker = await pool.connect();
      let observed;
      const selectIssued = new Promise(resolve => { observed = resolve; });
      const tracedPool = { async connect() {
        const client = await pool.connect();
        return {
          query(sql, params) {
            const result = client.query(sql, params);
            if (String(sql).includes("FROM browser_session_devices") && String(sql).includes("FOR UPDATE")) observed();
            return result;
          },
          release: () => client.release(),
        };
      } };
      try {
        await revoker.query("BEGIN");
        await revoker.query("UPDATE browser_session_devices SET status='revoked' WHERE id=$1", [revokedId]);
        const registrationTask = createBrowserSessionContainerService({
          repository: createBrowserSessionContainerRepository(tracedPool),
        }).registerInstallation({ ...registration(id, "workstation"), previousDeviceCredential: "fixture-" + id });
        const rejected = assert.rejects(registrationTask, error => error.status === 409 && /撤销/.test(error.message));
        let timeout;
        try {
          await Promise.race([selectIssued, new Promise((_, reject) => {
            timeout = setTimeout(() => reject(new Error("fixture lock boundary timeout")), 5000);
          })]);
          await revoker.query("COMMIT");
        } finally { clearTimeout(timeout); }
        await rejected;
        assert.equal((await repository.getInstallation(id)).device_id, id);
      } finally {
        await revoker.query("ROLLBACK");
        revoker.release();
      }
    }
    ok("in-flight source and destination revocation serialize with migration and cannot be overwritten");

    process.stdout.write(JSON.stringify({ status: "passed", groups: checks.length, database: "local-isolated", realInstalledPlugin: false }) + "\n");
  } finally { await pool.end(); }
}
if (require.main === module) main().catch(error => {
  process.stderr.write("Registration auth gate failed: " + (error.code || error.name) + "\n");
  if (error.code === "ERR_ASSERTION" || error.message?.startsWith("expected ")) process.stderr.write(error.message + "\n");
  process.exitCode = 1;
});

module.exports = { createRegistrationPlugin };
