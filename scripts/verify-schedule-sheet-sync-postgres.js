const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { Pool } = require("pg");
const { assertGateConnectionString } = require("./postgres-gate-harness");
const { seedHistoricalSnapshotsFixture } = require("./verify-wave-0-postgres-gate");
const { MIGRATION_GROUPS } = require("../src/db/migrations");
const { migrate } = require("../src/db/migrate");
const { withTransaction } = require("../src/db/repositories/transaction");
const { createScheduleSheetSyncService: createService } = require("../src/services/schedule-sheet-sync-service");
const createScheduleSheetSyncService = options => createService({ ...options, now: () => Date.parse("2026-09-09T00:00:00Z") });
const { createScheduleSheetDraft } = require("../src/domain/schedule-sheet-sync");
const { createScheduleSheetSyncConfigurationService } = require("../src/services/schedule-sheet-sync-configuration-service");
async function main() {
  const pool = new Pool({ connectionString: assertGateConnectionString(process.env.POSTGRES_GATE_URL), max: 4, statement_timeout: 15000 });
  try {
    const existing = await pool.query("SELECT to_regclass('snapshots') AS snapshots, to_regclass('schedule_sheet_sync_attempts') AS attempts");
    assert.equal(existing.rows[0].snapshots, null); assert.equal(existing.rows[0].attempts, null);
    await seedHistoricalSnapshotsFixture(pool);
    await withTransaction(pool, async client => {
      for (const group of MIGRATION_GROUPS.filter(g => g.name !== "schedule_sheet_sync")) {
        for (const sql of group.migrations) await client.query(sql);
      }
    });
    await migrate(pool); await migrate(pool);
    const baseline = Number((await pool.query("SELECT COALESCE(MAX(id),0) AS id FROM schedule_entries")).rows[0].id);
    // Real ledger/transactions; source reader is an isolated fixture, not production source integration.
    const context = { entry: { id: baseline + 1, accountId: 1, roomId: 1, scheduleDate: "2026-09-10", startMinute: 600, endMinute: 720, hostName: "fixture", revision: 1, source: "manual" },
      account: { id: 1, displayName: "fixture" }, periods: [{ accountId: 1, productId: 1, startDate: "2026-09-01", endDate: null }],
      targets: [{ roomId: 1, productId: 1, month: "2026-09", region: "left", spreadsheetToken: "fixture", sheetId: "fixture" }] };
    const service = createScheduleSheetSyncService({ pool, readContext: async () => context });
    const activations = await Promise.all([service.activate(), service.activate()]);
    assert.equal(String(activations[0].baseline_max_id), String(baseline));
    assert.equal(String(activations[1].baseline_max_id), String(baseline));
    const expectedDraft = createScheduleSheetDraft(context), operationId = randomUUID();
    const replay = await Promise.all([service.reserve({ operationId, expectedDraft }), service.reserve({ operationId, expectedDraft })]);
    assert.equal(replay.filter(r => !r.replay).length, 1);
    await service.bindRow({ operationId, row: 5 });
    await service.recordOutcome({ operationId, state: "unknown" });
    assert.equal((await pool.query("SELECT receipt FROM schedule_sheet_sync_attempts WHERE operation_id=$1", [operationId])).rows[0].receipt.row, 5);
    await assert.rejects(service.reserve({ operationId: randomUUID(), expectedDraft }), e => e.code === "SYNC_ACTIVE_ATTEMPT");
    await service.recordOutcome({ operationId, state: "succeeded", evidence: { complete: true, row: 5, verification: "row_values", revision: 2, target: expectedDraft.target, values: expectedDraft.values } });
    const races = await Promise.allSettled([service.reserve({ operationId: randomUUID(), expectedDraft }), service.reserve({ operationId: randomUUID(), expectedDraft })]);
    assert.ok(races.every(r => r.status === "fulfilled" && r.value.replay));
    const activeContext = structuredClone(context); activeContext.entry.id = baseline + 10;
    await createScheduleSheetSyncService({ pool, readContext: async () => activeContext }).reserve({ operationId: randomUUID(), expectedDraft: createScheduleSheetDraft(activeContext) });
    // Distinct schedules still serialize within one region; left/right have independent slots.
    const secondContext = structuredClone(context);
    secondContext.entry.id = baseline + 2;
    const secondService = createScheduleSheetSyncService({ pool, readContext: async () => secondContext });
    await assert.rejects(secondService.reserve({ operationId: randomUUID(), expectedDraft: createScheduleSheetDraft(secondContext) }), e => e.code === "SYNC_ACTIVE_ATTEMPT");
    secondContext.targets[0].region = "right";
    const rightId = randomUUID();
    const rightDraft = createScheduleSheetDraft(secondContext);
    assert.equal((await secondService.reserve({ operationId: rightId, expectedDraft: rightDraft })).replay, false);
    // Same schedule cannot escape its active attempt by switching to another sheet.
    secondContext.targets[0].sheetId = "other-fixture-sheet";
    await assert.rejects(secondService.reserve({ operationId: randomUUID(), expectedDraft: createScheduleSheetDraft(secondContext) }), e => e.code === "SYNC_ACTIVE_ATTEMPT");
    await assert.rejects(secondService.recordOutcome({ operationId: rightId, state: "succeeded", evidence: {
      complete: true, row: 8, marker: rightDraft.marker, target: rightDraft.target, values: { ...rightDraft.values, hostName: "manual-edit" }
    } }), e => e.code === "SYNC_READBACK_MISMATCH");
    assert.equal((await pool.query("SELECT state FROM schedule_sheet_sync_attempts WHERE operation_id=$1", [rightId])).rows[0].state, "running");
    const before = Number((await pool.query("SELECT COUNT(*) AS n FROM schedule_sheet_sync_attempts")).rows[0].n);
    await assert.rejects(withTransaction(pool, async client => {
      await client.query("INSERT INTO schedule_sheet_sync_attempts(operation_id,schedule_id,region_key,draft) VALUES($1,$2,'rollback','{}')", [randomUUID(), baseline + 3]);
      throw new Error("ROLLBACK_PROBE");
    }), /ROLLBACK_PROBE/);
    assert.equal(Number((await pool.query("SELECT COUNT(*) AS n FROM schedule_sheet_sync_attempts")).rows[0].n), before);
    // Real business rows: source reader no longer substituted for this section.
    await pool.query("INSERT INTO schedule_rooms(slot_index,name) VALUES(5,'sync-fixture-room') ON CONFLICT DO NOTHING");
    await pool.query("INSERT INTO live_accounts(id,display_name,normalized_name,status) VALUES(990001,'sync-account','sync-account','confirmed')");
    await pool.query("INSERT INTO operating_products(id,name) VALUES(990001,'sync-product')");
    await pool.query("INSERT INTO account_product_periods(account_id,product_id,start_date) VALUES(990001,990001,'2026-09-01')");
    await pool.query("INSERT INTO schedule_streamers(id,name,room_ids) VALUES(990001,'sync-streamer',ARRAY[5]::smallint[])");
    await pool.query(`INSERT INTO schedule_entries(id,schedule_date,room_id,room_name_snapshot,streamer_id,host_name_snapshot,
      account_id,account_name,start_minute,end_minute,host_names,source)
      VALUES(990001,'2026-09-10',5,'sync-fixture-room',990001,'sync-streamer',990001,'old-name',1200,1500,'["sync-streamer"]','manual')`);
    const configs = createScheduleSheetSyncConfigurationService({ pool });
    const target = { roomId: 5, productId: 990001, month: "2026-09", spreadsheetToken: "real-reader-fixture", sheetId: "september", region: "left" };
    assert.equal((await configs.save({ target, expectedRevision: 0 })).revision, 1);
    await assert.rejects(configs.save({ target, expectedRevision: 0 }), e => e.code === "SYNC_TARGET_REVISION_CONFLICT");
    const authoritative = createScheduleSheetSyncService({ pool });
    const preview = await authoritative.preview(990001);
    assert.equal(preview.eligibility, "eligible");
    assert.equal(preview.draft.values.accountName, "sync-account");
    assert.equal(preview.draft.values.timeRange, "20:00–次日 01:00");
    assert.equal(preview.draft.productId, 990001);
    assert.equal(preview.draft.contextRevisions.target, 1);
    assert.equal((await configs.save({ target, expectedRevision: 1 })).revision, 2);
    await assert.rejects(authoritative.reserve({ operationId: randomUUID(), expectedDraft: preview.draft }), e => e.code === "SYNC_PREVIEW_STALE");
    const secondPreview = await authoritative.preview(990001);
    await pool.query("UPDATE live_accounts SET display_name='renamed-account',revision=revision+1 WHERE id=990001");
    await assert.rejects(authoritative.reserve({ operationId: randomUUID(), expectedDraft: secondPreview.draft }), e => e.code === "SYNC_PREVIEW_STALE");
    const fresh = await authoritative.preview(990001);
    assert.equal(fresh.draft.values.accountName, "renamed-account");
    await authoritative.reserve({ operationId: randomUUID(), expectedDraft: fresh.draft });
    await assert.rejects(configs.save({ target, expectedRevision: 2 }), e => e.code === "SYNC_ACTIVE_ATTEMPT");
    const configRace = await Promise.allSettled([
      configs.save({ target: { ...target, month: "2026-10", sheetId: "october" }, expectedRevision: 0 }),
      configs.save({ target: { ...target, month: "2026-10", sheetId: "october" }, expectedRevision: 0 })
    ]);
    assert.equal(configRace.filter(r => r.status === "fulfilled").length, 1);
    assert.equal(configRace.find(r => r.status === "rejected").reason.code, "SYNC_TARGET_REVISION_CONFLICT");
    await assert.rejects(configs.save({ target: { ...target, month: "2026-11" }, expectedRevision: 0 }), e => e.code === "SYNC_SHEET_MONTH_CONFLICT");
    await migrate(pool);
    assert.equal((await authoritative.preview(990001)).draft.values.accountName, "renamed-account");
    process.stdout.write("schedule-sheet-sync authoritative context gate passed: SQL source, account rename, config CAS, stale preview, config concurrency, replay preservation\n");
    process.stdout.write("schedule-sheet-sync PostgreSQL gate passed: migration replay, activation, concurrent reservation, region isolation, schedule fencing, readback rejection, unknown recovery, rollback\n");
  } finally { await pool.end(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
