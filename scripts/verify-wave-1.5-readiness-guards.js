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

  const configuredRoom = await scheduleRepository.updateRoom(1, {
    larkChatId: "oc_readiness_gate",
    accountNames: ["大号", "小号"],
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

  await assert.rejects(
    () => scheduleRepository.updateRoom(
      1,
      { accountNames: ["小号"] },
      { futureFromDate: "2000-01-01" }
    ),
    (error) =>
      error.status === 409 &&
      error.code === "ACCOUNT_IN_USE" &&
      error.details.entries.some((entry) => entry.id === accountInUseEntryId)
  );
  const roomAfterRejectedAccountRemoval = await scheduleRepository.findRoomById(1);
  assert.deepEqual(roomAfterRejectedAccountRemoval.account_names, ["大号", "小号"]);

  const streamer = await scheduleRepository.getStreamer(1);
  await assert.rejects(
    () => scheduleRepository.updateStreamer(
      1,
      streamerPatch(streamer, [1]),
      Number(streamer.revision),
      { futureFromDate: "2000-01-01" }
    ),
    (error) =>
      error.status === 409 &&
      error.code === "STREAMER_ROOM_IN_USE" &&
      error.details.entries.some((entry) => entry.id === roomTwoFutureEntryId)
  );
  const streamerAfterRejectedRoomRemoval = await scheduleRepository.getStreamer(1);
  assert.deepEqual(streamerAfterRejectedRoomRemoval.room_ids, [1, 2]);

  const archived = await scheduleRepository.archiveStreamer(
    1,
    Number(streamerAfterRejectedRoomRemoval.revision),
    { futureFromDate: "2000-01-01" }
  );
  assert.equal(archived.streamer.is_active, false);
  assert.ok(archived.affectedEntries.some((entry) => Number(entry.id) === roomTwoFutureEntryId));
  const restored = await scheduleRepository.restoreStreamer(
    1,
    Number(archived.streamer.revision)
  );
  assert.equal(restored.is_active, true);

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
