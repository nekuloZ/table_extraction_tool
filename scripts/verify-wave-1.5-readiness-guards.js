const assert = require("node:assert/strict");
const { Pool } = require("pg");
const { migrate } = require("../src/db/migrate");
const {
  createScheduleRepository,
} = require("../src/db/repositories/schedule-repository");
const {
  createScheduleReadinessRepository,
} = require("../src/db/repositories/schedule-readiness-repository");
const {
  createScheduleShareRepository,
} = require("../src/db/repositories/schedule-share-repository");
const {
  createScheduleShareService,
} = require("../src/services/schedule-share-service");
const {
  evaluateScheduleReadiness,
} = require("../src/services/schedule-readiness");
const { assertGateConnectionString } = require("./postgres-gate-harness");
const { seedLegacyFixture } = require("./verify-wave-1.5-room-identity");

function gateConnectionString() {
  return assertGateConnectionString(process.env.POSTGRES_GATE_URL);
}

async function insertFutureEntry(pool, {
  date,
  roomId = 1,
  startMinute,
  endMinute,
  accountName,
  streamerId = 1,
}) {
  const result = await pool.query(
    `
      INSERT INTO schedule_entries (
        schedule_date, room_id, room_name, room_name_snapshot,
        streamer_id, host_name_snapshot,
        start_minute, end_minute, host_names, account_name, source
      )
      VALUES ($1::date, $2, NULL, $3, $4, '主播 A', $5, $6, '["主播 A"]'::jsonb, $7, 'manual')
      RETURNING id
    `,
    [date, roomId, `直播间 ${roomId}`, streamerId, startMinute, endMinute, accountName]
  );
  return Number(result.rows[0].id);
}

function streamerPatch(streamer, roomIds) {
  return {
    name: streamer.name,
    roomIds,
    cooperationStatus: streamer.cooperation_status,
    startedOn: streamer.started_on,
    trialStartedOn: streamer.trial_started_on,
    notes: streamer.notes,
    isActive: streamer.is_active,
  };
}

async function assertReadinessAndGuards(pool) {
  const scheduleRepository = createScheduleRepository(pool);
  const readinessRepository = createScheduleReadinessRepository(pool);
  const shareRepository = createScheduleShareRepository(pool);

  // The current room contract stores stable account IDs, not accountNames patches.
  const knownAccounts = await scheduleRepository.listLiveAccounts();
  const accountIds = [];
  for (const displayName of ["大号", "小号"]) {
    const account = knownAccounts.find(row => row.display_name === displayName && !row.merged_into_account_id)
      || await scheduleRepository.createLiveAccount({ displayName, normalizedName: displayName });
    accountIds.push(Number(account.id));
  }
  const configuredRoom = await scheduleRepository.updateRoom(1, {
    larkChatId: "oc_readiness_gate",
    accountIds,
  });
  const missingAccountEntryId = await insertFutureEntry(pool, {
    date: "2099-06-10",
    startMinute: 600,
    endMinute: 720,
    accountName: null,
  });
  const roomTwoFutureEntryId = await insertFutureEntry(pool, {
    date: "2099-06-11",
    roomId: 2,
    startMinute: 600,
    endMinute: 720,
    accountName: "大号",
  });
  const accountInUseEntryId = await insertFutureEntry(pool, {
    date: "2099-06-12",
    startMinute: 600,
    endMinute: 720,
    accountName: "大号",
  });
  const overnightEntryId = await insertFutureEntry(pool, {
    date: "2099-06-13",
    startMinute: 1380,
    endMinute: 1500,
    accountName: null,
  });

  const context = await readinessRepository.loadContext({
    roomId: 1,
    from: "2099-06-10",
    to: "2099-06-11",
  });
  const readiness = evaluateScheduleReadiness({
    ...context,
    roomId: 1,
    from: "2099-06-10",
    to: "2099-06-11",
  });
  assert.equal(readiness.isReady, false);
  assert.ok(readiness.issues.some((issue) => issue.issueKey === `ACCOUNT_MISSING:${missingAccountEntryId}`));

  const overnightContext = await readinessRepository.loadContext({
    roomId: 1,
    from: "2099-06-14",
    to: "2099-06-15",
  });
  const overnightReadiness = evaluateScheduleReadiness({
    ...overnightContext,
    roomId: 1,
    from: "2099-06-14",
    to: "2099-06-15",
  });
  assert.ok(
    overnightReadiness.issues.some(
      (issue) => issue.issueKey === `ACCOUNT_MISSING:${overnightEntryId}`
    )
  );

  const shareService = createScheduleShareService({
    repository: shareRepository,
    messenger: {
      isConfigured: true,
      async sendInteractiveMessage() {
        throw new Error("readiness 阻断时不应调用飞书");
      },
    },
    now: () => new Date("2099-06-10T12:00:00.000Z"),
    createUuid: () => "11111111-1111-4111-8111-111111111111",
  });
  await assert.rejects(
    () => shareService.create({
      requestId: "readiness-blocks-share",
      roomId: 1,
      date: "2099-06-10",
      expectedGeneration: 0,
      expectedRoomRevision: Number(configuredRoom.revision),
    }),
    (error) =>
      error.status === 409 &&
      error.code === "SCHEDULE_NOT_READY" &&
      error.details.issues.some((issue) => issue.issueKey === `ACCOUNT_MISSING:${missingAccountEntryId}`)
  );
  const shareCount = await pool.query("SELECT COUNT(*)::integer AS count FROM schedule_share_records");
  assert.equal(shareCount.rows[0].count, 0);

  const roomBeforeRejectedAccountRemoval = await scheduleRepository.findRoomById(1);
  assert.deepEqual(roomBeforeRejectedAccountRemoval.live_accounts.map(account => Number(account.id)), accountIds);
  assert.deepEqual(roomBeforeRejectedAccountRemoval.live_accounts.map(account => account.displayName), ["大号", "小号"]);
  const roomAccountLinks = async () => (await pool.query(
    "SELECT * FROM schedule_room_accounts WHERE room_id = 1 ORDER BY sort_order, account_id"
  )).rows;
  const linksBeforeRejectedAccountRemoval = await roomAccountLinks();
  assert.deepEqual(linksBeforeRejectedAccountRemoval.map(link => Number(link.account_id)), accountIds);
  const entriesBeforeRejectedAccountRemoval = (await pool.query("SELECT * FROM schedule_entries ORDER BY id")).rows;
  await assert.rejects(
    () => scheduleRepository.updateRoom(
      1,
      { accountIds: [accountIds[1]] },
      { futureFrom: new Date("2000-01-01T00:00:00Z") }
    ),
    (error) =>
      error.status === 409 &&
      error.code === "ACCOUNT_IN_USE" &&
      error.details.entries.some((entry) => entry.id === accountInUseEntryId)
  );
  const roomAfterRejectedAccountRemoval = await scheduleRepository.findRoomById(1);
  // account_names is a legacy snapshot, not the current room-account association.
  // A rejected edit must preserve both the current association and all old facts.
  assert.deepEqual(roomAfterRejectedAccountRemoval, roomBeforeRejectedAccountRemoval);
  assert.deepEqual(await roomAccountLinks(), linksBeforeRejectedAccountRemoval);
  assert.deepEqual((await pool.query("SELECT * FROM schedule_entries ORDER BY id")).rows, entriesBeforeRejectedAccountRemoval);

  const streamer = await scheduleRepository.getStreamer(1);
  await scheduleRepository.updateStreamer(
      1,
      streamerPatch(streamer, [1]),
      Number(streamer.revision),
      { futureFrom: new Date("2000-01-01T00:00:00Z") }
  );
  // Legacy room input is display compatibility only; no room removal is persisted.
  const streamerAfterRejectedRoomRemoval = await scheduleRepository.getStreamer(1);
  assert.deepEqual(streamerAfterRejectedRoomRemoval.room_ids, [1, 2]);

  // Unknown legacy history is never inferred from room bindings or future schedules.
  const legacyBefore = await scheduleRepository.getStreamer(1);
  await assert.rejects(scheduleRepository.archiveStreamer(1, Number(legacyBefore.revision)),
    {code:"STREAMER_LIFECYCLE_ACTION_REQUIRED"});
  await assert.rejects(scheduleRepository.restoreStreamer(1, Number(legacyBefore.revision)),
    {code:"STREAMER_LIFECYCLE_ACTION_REQUIRED"});
  const requestId = () => require("node:crypto").randomUUID();
  const endInput = (revision, cooperationId) => ({expectedRevision:Number(revision),requestId:requestId(),
    reason:"Gate明确结束",cooperationId,endDate:"2026-09-23",endType:"cooperation_ended"});
  await assert.rejects(scheduleRepository.archiveStreamer(1,endInput(legacyBefore.revision,99999999)),
    {code:"STREAMER_HISTORY_INCOMPLETE"});
  assert.deepEqual(await scheduleRepository.getStreamer(1),legacyBefore);
  assert.equal((await pool.query("SELECT 1 FROM schedule_streamer_cooperation_periods WHERE streamer_id=1")).rowCount,0);

  // Explicit synthetic lifecycle, unrelated to migration of the legacy profile above.
  const product=(await pool.query("INSERT INTO operating_products(name) VALUES ('Gate就绪测试品') RETURNING id")).rows[0];
  const target=await scheduleRepository.createStreamer({name:"Gate已知合作日期",stage:"part_time",
    startDate:"2026-09-01",productIds:[Number(product.id)],requestId:requestId()});
  const targetId=target.streamer.id;
  const retainedId=await insertFutureEntry(pool,{date:"2099-06-15",roomId:2,startMinute:600,endMinute:720,
    accountName:"大号",streamerId:targetId});
  const entriesBeforeArchive=(await pool.query("SELECT * FROM schedule_entries ORDER BY id")).rows;
  const archived=await scheduleRepository.archiveStreamer(targetId,
    endInput(target.streamer.revision,target.cooperationPeriods[0].id),
    {futureFrom:new Date("2000-01-01T00:00:00Z")});
  assert.equal(archived.streamer.is_active,false);
  assert.ok(archived.affectedEntries.some(entry=>Number(entry.id)===retainedId));
  assert.deepEqual((await pool.query("SELECT * FROM schedule_entries ORDER BY id")).rows,entriesBeforeArchive);
  const restored=await scheduleRepository.restoreStreamer(targetId,{action:"undo_archive",
    expectedRevision:Number(archived.streamer.revision),requestId:requestId(),reason:"Gate撤销测试归档",
    targetOperationId:archived.operation.operationId});
  assert.equal(restored.streamer.is_active,true);
  assert.equal(restored.cooperationPeriods.length,1);
  assert.deepEqual((await pool.query("SELECT * FROM schedule_entries ORDER BY id")).rows,entriesBeforeArchive);

  const constraints = await pool.query(
    `SELECT conname
     FROM pg_constraint
     WHERE conrelid = 'schedule_entries'::regclass
       AND conname = 'schedule_entries_account_required_check'`
  );
  assert.equal(constraints.rows.length, 0);
}

async function main() {
  const pool = new Pool({ connectionString: gateConnectionString(), max: 3 });
  try {
    await seedLegacyFixture(pool);
    await migrate(pool);
    await migrate(pool);
    await assertReadinessAndGuards(pool);
    console.log("Wave 1.5 readiness guards PostgreSQL gate passed");
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.stack || error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  assertReadinessAndGuards,
  gateConnectionString,
  insertFutureEntry,
};
