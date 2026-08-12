const assert = require("node:assert/strict");
const { Pool } = require("pg");
const { migrate } = require("../src/db/migrate");
const {
  createScheduleRepository,
} = require("../src/db/repositories/schedule-repository");
const {
  createScheduleMutationRepository,
} = require("../src/db/repositories/schedule-mutation-repository");
const { assertGateConnectionString } = require("./postgres-gate-harness");

function gateConnectionString() {
  return assertGateConnectionString(process.env.POSTGRES_GATE_URL);
}

async function seedLegacyFixture(pool) {
  await pool.query(`
    CREATE TABLE schedule_entries (
      id BIGSERIAL PRIMARY KEY,
      schedule_date DATE NOT NULL,
      room_name TEXT NOT NULL,
      start_minute SMALLINT NOT NULL,
      end_minute SMALLINT NOT NULL,
      host_names JSONB NOT NULL DEFAULT '[]'::jsonb,
      account_name TEXT,
      operator_name TEXT,
      notes TEXT,
      source TEXT NOT NULL DEFAULT 'manual',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`
    CREATE TABLE schedule_streamers (
      id BIGSERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      room_names JSONB NOT NULL DEFAULT '[]'::jsonb,
      cooperation_status TEXT NOT NULL DEFAULT 'full_time',
      started_on DATE,
      trial_started_on DATE,
      notes TEXT NOT NULL DEFAULT '',
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(
    `INSERT INTO schedule_streamers (name, room_names)
     VALUES ('主播 A', '["直播间 1", "直播间 2"]'::jsonb)`
  );
  await pool.query(`
    INSERT INTO schedule_entries (
      schedule_date, room_name, start_minute, end_minute, host_names, account_name
    )
    VALUES ('2026-10-10', '直播间 1', 600, 720, '["主播 A"]'::jsonb, '大号')
  `);
}

async function assertStableRoomIdentity(pool) {
  const repository = createScheduleRepository(pool);
  const mutationRepository = createScheduleMutationRepository(pool);

  const beforeRename = await pool.query(`
    SELECT room_id, room_name, room_name_snapshot
    FROM schedule_entries
    WHERE id = 1
  `);
  assert.deepEqual(beforeRename.rows[0], {
    room_id: 1,
    room_name: "直播间 1",
    room_name_snapshot: "直播间 1",
  });
  const streamerBeforeRename = await pool.query(
    "SELECT room_ids FROM schedule_streamers WHERE id = 1"
  );
  assert.deepEqual(streamerBeforeRename.rows[0].room_ids, [1, 2]);

  await repository.updateRoom(1, { name: "直播间 1（改名后）" });

  const afterRename = await pool.query(`
    SELECT room_id, room_name, room_name_snapshot
    FROM schedule_entries
    WHERE id = 1
  `);
  assert.deepEqual(afterRename.rows[0], beforeRename.rows[0]);
  const streamerAfterRename = await pool.query(
    "SELECT room_ids FROM schedule_streamers WHERE id = 1"
  );
  assert.deepEqual(streamerAfterRename.rows[0].room_ids, [1, 2]);

  const entries = await repository.listEntries("2026-10-10");
  assert.equal(entries[0].room_name, "直播间 1（改名后）");
  assert.equal(entries[0].room_name_snapshot, "直播间 1");
  const streamers = await repository.listStreamers();
  assert.deepEqual(streamers[0].room_ids, [1, 2]);
  assert.deepEqual(streamers[0].room_names, ["直播间 1（改名后）", "直播间 2"]);

  const newEntry = await mutationRepository.executeScheduleMutation(
    {
      entries: [
        {
          scheduleDate: "2026-10-10",
          roomId: 1,
          roomName: "直播间 1（改名后）",
          roomNameSnapshot: "直播间 1（改名后）",
          startMinute: 720,
          endMinute: 840,
          hostNames: ["主播 A"],
          accountName: "大号",
        },
      ],
    },
    async (commands) =>
      commands.createEntry({
        scheduleDate: "2026-10-10",
        roomId: 1,
        roomName: "直播间 1（改名后）",
        roomNameSnapshot: "直播间 1（改名后）",
        startMinute: 720,
        endMinute: 840,
        hostNames: ["主播 A"],
        accountName: "大号",
      })
  );
  const persistedNewEntry = await pool.query(
    `SELECT room_id, room_name, room_name_snapshot
     FROM schedule_entries WHERE id = $1`,
    [newEntry.id]
  );
  assert.deepEqual(persistedNewEntry.rows[0], {
    room_id: 1,
    room_name: null,
    room_name_snapshot: "直播间 1（改名后）",
  });
}

async function main() {
  const pool = new Pool({ connectionString: gateConnectionString(), max: 3 });
  try {
    await seedLegacyFixture(pool);
    await migrate(pool);
    await migrate(pool);
    await assertStableRoomIdentity(pool);
    console.log("Wave 1.5 room identity PostgreSQL gate passed");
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

module.exports = { gateConnectionString, seedLegacyFixture };
