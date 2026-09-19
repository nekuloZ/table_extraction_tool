const assert = require("node:assert/strict");
const request = require("supertest");
const { Pool } = require("pg");
const { assertGateConnectionString } = require("./postgres-gate-harness");
const { MIGRATION_GROUPS } = require("../src/db/migrations");
const { migrate } = require("../src/db/migrate");
const { hashBrowserSessionCredential } = require("../src/domain/browser-session-device");
const { createCaptureRepository } = require("../src/db/repositories/capture-repository");
const { createQianchuanMaterialRepository } = require("../src/db/repositories/qianchuan-material-repository");
const { createQianchuanMaterialService } = require("../src/services/qianchuan-material-service");
const { createCaptureService } = require("../src/services/capture-service");
const { createCaptureRouter } = require("../src/routes/capture");
const { createApp } = require("../src/app");
const Plugin = require("../extensions/qianchuan-material-capture/capture-executor-controller");

async function main() {
  const pool = new Pool({ connectionString: assertGateConnectionString(process.env.POSTGRES_GATE_URL), max: 3 });
  const checks = [];
  const ok = label => { checks.push(label); process.stdout.write("PASS " + label + "\n"); };
  const device = { id: "executor-device", credential: "fixture-executor-device-proof" };
  const other = { id: "other-device", credential: "fixture-other-device-proof" };
  const proof = { deviceId: device.id, deviceCredential: device.credential };
  try {
    for (const group of MIGRATION_GROUPS.filter(group => group.name !== "capture_executor_auth")) {
      for (const sql of group.migrations) await pool.query(sql);
    }
    const legacy = (await pool.query(`INSERT INTO capture_executors
      (name,executor_type,room_name,account_name,page_kind,secret_hash,status)
      VALUES('legacy','qianchuan_material','fixture-room','fixture-account','qianchuan_material',$1,'idle') RETURNING *`,
    [hashBrowserSessionCredential("fixture-legacy-secret")])).rows[0];
    for (const status of ["pending", "assigned", "running"]) {
      await pool.query(`INSERT INTO capture_tasks(target_type,target_id,executor_id,business_date,room_name,account_name,
        capture_method,trigger_type,status,expires_at,idempotency_key) VALUES
        ('qianchuan_material_sheet',999,$1,'2026-09-18','fixture-room','fixture-account','js','manual',$2,'2099-01-01',$2)`,
      [legacy.id, status]);
    }
    const oldTasks = (await pool.query("SELECT * FROM capture_tasks ORDER BY id")).rows;
    await migrate(pool);
    await migrate(pool);
    const upgraded = (await pool.query("SELECT * FROM capture_executors WHERE id=$1", [legacy.id])).rows[0];
    const { device_id, connection_id, container_id, ...oldColumns } = upgraded;
    assert.deepEqual(oldColumns, legacy);
    assert.deepEqual([device_id, connection_id, container_id], [null, null, null]);
    assert.deepEqual((await pool.query("SELECT * FROM capture_tasks ORDER BY id")).rows, oldTasks);
    ok("N-1 upgrade and replay preserve legacy executor and pending/assigned/running tasks without inferred ownership");

    for (const item of [device, other]) {
      await pool.query("INSERT INTO browser_session_devices(id,label,credential_hash,status) VALUES($1,$1,$2,'authorized')",
        [item.id, hashBrowserSessionCredential(item.credential)]);
    }
    await pool.query("INSERT INTO browser_session_containers(id,label,mode) VALUES('executor-container','fixture','isolated')");
    const accountId = (await pool.query("INSERT INTO live_accounts(display_name,normalized_name) VALUES('fixture-account','fixture-account') RETURNING id")).rows[0].id;
    const otherAccountId = (await pool.query("INSERT INTO live_accounts(display_name,normalized_name) VALUES('foreign-account','foreign-account') RETURNING id")).rows[0].id;
    const repository = createCaptureRepository(pool);
    const materials = createQianchuanMaterialRepository(pool);
    const service = createCaptureService({ repository, qianchuanMaterialRepository: materials,
      qianchuanMaterialService: createQianchuanMaterialService({ repository: materials }) });
    const app = createApp({ captureRouter: createCaptureRouter({ service }) });
    const post = (url, body) => request(app).post("/api/capture" + url).send(body);
    async function snapshot() {
      const state = {};
      for (const table of ["capture_executors", "capture_tasks", "capture_artifacts", "qianchuan_material_batches",
        "qianchuan_material_tab_snapshots", "qianchuan_material_asset_snapshots"]) {
        state[table] = (await pool.query("SELECT * FROM " + table + " ORDER BY id")).rows;
      }
      return state;
    }
    async function denied(url, body, expected = 401) {
      const before = await snapshot();
      const result = await post(url, body);
      assert.equal(result.status, expected, url + ": " + result.body.error);
      assert.deepEqual(await snapshot(), before, "denied request changed persistent business state");
      assert.ok(!result.text.includes(device.credential));
    }
    await denied("/executors/" + legacy.id + "/heartbeat",
      { ...proof, secret: "fixture-legacy-secret" });

    const connections = {};
    for (const source of ["compass", "qianchuan"]) {
      connections[source] = (await pool.query(`INSERT INTO browser_session_connections
        (source_type,room_name,account_name,container_id,owner_device_id,account_id)
        VALUES($1,'fixture-room','fixture-account','executor-container',$2,$3) RETURNING connection_id`,
      [source, device.id, accountId])).rows[0].connection_id;
    }
    for (const executorType of ["live_console", "qianchuan_detail", "qianchuan_material"]) {
      const connectionId = connections[executorType === "live_console" ? "compass" : "qianchuan"];
      const registration = { executorType, roomName: "fixture-room", accountName: "fixture-account", connectionId };
      await denied("/executors", registration);
      await denied("/executors", { ...registration, ...proof, deviceCredential: "wrong" }, 403);
      await denied("/executors", { ...registration, deviceId: other.id, deviceCredential: other.credential }, 403);
      await denied("/executors", { ...registration, ...proof, accountName: "foreign-account" }, 403);
      await denied("/executors", { ...registration, ...proof, connectionId: null }, 400);
      await denied("/executors", { ...registration, ...proof,
        connectionId: connections[executorType === "live_console" ? "qianchuan" : "compass"] }, 403);
      const storage = {};
      const plugin = Plugin.create({ executorKey: "executor", activeTaskKey: "task", normalizeBaseUrl: value => value,
        resolveBrowserSessionWorkstation: async () => device,
        chrome: { storage: { sync: { set: async () => {} }, local: {
          get: async keys => Object.fromEntries(keys.map(key => [key, storage[key]])),
          set: async values => Object.assign(storage, values),
          remove: async keys => keys.forEach(key => delete storage[key]),
        } } },
        requestJson: async (url, options) => {
          const response = await request(app).post(url).send(options.body);
          if (response.status >= 400) throw Object.assign(new Error(response.body.error), { status: response.status });
          assert.ok(!response.text.includes(device.credential));
          return response.body.data;
        },
      });
      const executor = await plugin.registerExecutor(registration);
      assert.equal(executor.deviceId, device.id);
      assert.equal(executor.connectionId, Number(connectionId));
      assert.ok(executor.secret);
      await plugin.heartbeat();

      const table = executorType === "live_console" ? "live_data_sheets" : "qianchuan_data_sheets";
      const targetType = executorType === "live_console" ? "live_data_sheet"
        : executorType === "qianchuan_detail" ? "qianchuan_data_sheet" : "qianchuan_material_sheet";
      async function seedSheet(ownerAccount) {
        const liveId = (await pool.query(`INSERT INTO live_data_sheets
          (business_date,room_id,room_name,room_name_snapshot,host_name,account_name,account_id,start_minute,end_minute)
          VALUES('2026-09-18',1,'fixture-room','fixture-room','fixture-host','fixture-account',$1,600,660) RETURNING id`,
        [ownerAccount])).rows[0].id;
        if (table === "live_data_sheets") return liveId;
        return (await pool.query(`INSERT INTO qianchuan_data_sheets
          (business_date,room_id,room_name,room_name_snapshot,host_name,account_name,live_data_sheet_id,start_minute,end_minute)
          VALUES('2026-09-18',1,'fixture-room','fixture-room','fixture-host','fixture-account',$1,600,660) RETURNING id`,
        [liveId])).rows[0].id;
      }
      async function seedTask(targetId, label) {
        return repository.createTask({ targetType, targetId, executorId: executor.id, businessDate: "2026-09-18",
          roomName: "fixture-room", accountName: "fixture-account", captureMethod: "js", triggerType: "manual",
          status: "assigned", expiresAt: "2099-01-01", idempotencyKey: executorType + label });
      }
      const foreignSheet = await seedSheet(otherAccountId);
      const foreignTask = await seedTask(foreignSheet, "-foreign");
      assert.equal(await plugin.claimTask(), null);
      const ownSheet = await seedSheet(accountId);
      const ownTask = await seedTask(ownSheet, "-own");
      const claimed = await plugin.claimTask();
      assert.equal(claimed.id, Number(ownTask.id));
      const suffixes = ["/executors/" + executor.id + "/heartbeat", "/executors/" + executor.id + "/claim",
        "/tasks/" + ownTask.id + "/upload", "/tasks/" + ownTask.id + "/fail"];
      for (const suffix of suffixes) {
        const body = { executorId: executor.id, secret: executor.secret, ...proof };
        for (const badProof of [undefined, "", "wrong", other.credential]) {
          await denied(suffix, { ...body, deviceCredential: badProof });
        }
        await denied(suffix, { ...body, deviceId: other.id, deviceCredential: other.credential });
        await denied(suffix, { ...body, secret: "wrong" });
      }
      for (const status of ["pending", "revoked"]) {
        await pool.query("UPDATE browser_session_devices SET status=$1 WHERE id=$2", [status, device.id]);
        await denied("/executors", { ...registration, ...proof }, 403);
        for (const suffix of suffixes) await denied(suffix, { executorId: executor.id, secret: executor.secret, ...proof });
        const before = await snapshot();
        await assert.rejects(plugin.claimTask(), { status: 401 }); // cached task must also reauthenticate.
        assert.deepEqual(await snapshot(), before);
        assert.equal(storage.task.id, Number(ownTask.id));
      }
      await pool.query("UPDATE browser_session_devices SET status='authorized' WHERE id=$1", [device.id]);
      await pool.query("UPDATE browser_session_connections SET owner_device_id=$1 WHERE connection_id=$2", [other.id, connectionId]);
      await denied(suffixes[0], { ...proof, secret: executor.secret });
      await pool.query("UPDATE browser_session_connections SET owner_device_id=$1 WHERE connection_id=$2", [device.id, connectionId]);
      await pool.query("UPDATE browser_session_connections SET container_id=NULL WHERE connection_id=$1", [connectionId]);
      await denied(suffixes[0], { ...proof, secret: executor.secret });
      await pool.query("UPDATE browser_session_connections SET container_id='executor-container' WHERE connection_id=$1", [connectionId]);
      for (const suffix of ["/upload", "/fail"]) {
        await denied("/tasks/" + foreignTask.id + suffix, { ...proof, executorId: executor.id, secret: executor.secret }, 403);
      }
      assert.equal(await repository.findMatchingExecutor({ executorType, roomName: "fixture-room",
        accountName: "fixture-account", accountId: otherAccountId }), null);
      assert.equal(Number((await repository.findMatchingExecutor({ executorType, roomName: "fixture-room",
        accountName: "fixture-account", accountId })).id), executor.id);
      await assert.rejects(plugin.registerExecutor(registration), /未完成/);
      ok(executorType + ": actual plugin/HTTP/SQL rejects missing/cross-device proof, revoked/pending and foreign account; cached task retained on denial");

      if (executorType === "qianchuan_material") {
        const uploaded = await plugin.uploadTask({ taskId: ownTask.id, payload: { tabs: [{
          tabType: "video",
          materialContext: { roomName: "foreign-room", accountName: "foreign-account", businessDate: "2026-09-18", rawMatch: {} },
          records: [{ materialId: "fixture-material", title: "fixture",
            impressions: 100, clicks: 10, revenue: 50, spend: 20 }],
        }] } });
        assert.equal(uploaded.task.status, "succeeded");
        const batches = (await pool.query("SELECT * FROM qianchuan_material_batches WHERE executor_capture_task_id=$1", [ownTask.id])).rows;
        assert.equal(batches.length, 1);
        // Existing material batches are account-level; source sheet is evidence, not a forced FK.
        assert.equal(batches[0].qianchuan_data_sheet_id, null);
        assert.equal(batches[0].account_name, "fixture-account");
        assert.equal(batches[0].raw_payload.materialMatch.sourceQianchuanDataSheetId, Number(ownSheet));
        assert.equal(await repository.getMaterialTargetAccountId(ownSheet), accountId);
        const items = (await pool.query("SELECT * FROM qianchuan_material_asset_snapshots WHERE batch_id=$1", [batches[0].id])).rows;
        assert.equal(items.length, 1);
        assert.equal(items[0].material_id, "fixture-material");
        assert.equal(Number(items[0].revenue), 50);
        assert.equal((await pool.query("SELECT * FROM capture_artifacts WHERE capture_task_id=$1", [ownTask.id])).rowCount, 1);
        assert.equal(storage.task, undefined);
        ok("actual material import persists original payload, batch and target attribution; plugin clears only acknowledged task");
      } else {
        const failed = await plugin.failTask({ taskId: ownTask.id, errorCode: "fixture_failure" });
        assert.equal(failed.status, "failed");
        assert.equal(storage.task, undefined);
      }
    }
    assert.deepEqual((await pool.query("SELECT * FROM capture_tasks WHERE executor_id=$1 ORDER BY id", [legacy.id])).rows, oldTasks);
    ok("legacy history and in-flight tasks untouched; no automatic reassignment or re-registration");
    const executorCount = (await pool.query("SELECT COUNT(*)::int AS n FROM capture_executors")).rows[0].n;
    await pool.query("DELETE FROM browser_session_connections WHERE connection_id=$1", [connections.qianchuan]);
    assert.equal((await pool.query("SELECT COUNT(*)::int AS n FROM capture_executors")).rows[0].n, executorCount);
    assert.equal((await pool.query("SELECT COUNT(*)::int AS n FROM capture_executors WHERE executor_type LIKE 'qianchuan%' AND connection_id IS NOT NULL")).rows[0].n, 0);
    ok("connection deletion invalidates execution without blocking deletion or cascading historical executors");
    process.stdout.write(JSON.stringify({ status: "passed", groups: checks.length,
      database: "local-isolated", installedPlugin: false, externalPageCapture: false }) + "\n");
  } finally { await pool.end(); }
}
if (require.main === module) main().catch(error => {
  process.stderr.write("Executor auth gate failed: " + (error.code || error.name) + " " + error.message + "\n");
  process.exitCode = 1;
});
