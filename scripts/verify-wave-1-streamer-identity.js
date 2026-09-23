const assert = require("node:assert/strict");
const { Pool } = require("pg");
const { migrate } = require("../src/db/migrate");
const {
  createScheduleStreamerRepository,
} = require("../src/db/repositories/schedule-streamer-repository");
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
    `INSERT INTO schedule_streamers (name, room_names) VALUES ('Alice', '["直播间 1"]'::jsonb)`
  );
  await pool.query(`
    INSERT INTO schedule_entries (
      schedule_date, room_name, start_minute, end_minute, host_names, account_name
    )
    VALUES
      ('2026-10-10', '直播间 1', 600, 660, '["Alice"]'::jsonb, '大号'),
      ('2026-10-10', '直播间 1', 660, 720, '["Alice（试播）"]'::jsonb, '大号'),
      ('2026-10-10', '直播间 1', 720, 780, '["Unknown"]'::jsonb, '大号'),
      ('2026-10-10', '直播间 1', 780, 840, '["Alice", "Unknown"]'::jsonb, '大号')
  `);
}

async function assertBackfillAndIssues(pool) {
  const entries = await pool.query(`
    SELECT id, host_name_snapshot, streamer_id
    FROM schedule_entries
    ORDER BY id
  `);
  assert.deepEqual(entries.rows, [
    { id: "1", host_name_snapshot: "Alice", streamer_id: "1" },
    { id: "2", host_name_snapshot: "Alice（试播）", streamer_id: null },
    { id: "3", host_name_snapshot: "Unknown", streamer_id: null },
    { id: "4", host_name_snapshot: null, streamer_id: null },
  ]);
  const issues = await pool.query(`
    SELECT schedule_entry_id, host_name_snapshot, reason
    FROM schedule_streamer_identity_issues
    WHERE status = 'pending'
    ORDER BY schedule_entry_id
  `);
  assert.deepEqual(issues.rows, [
    { schedule_entry_id: "2", host_name_snapshot: "Alice（试播）", reason: "legacy_qualified_name" },
    { schedule_entry_id: "3", host_name_snapshot: "Unknown", reason: "no_matching_streamer" },
    { schedule_entry_id: "4", host_name_snapshot: "", reason: "missing_single_host_snapshot" },
  ]);
}

async function assertRenameAndRevision(pool) {
  const repository = createScheduleStreamerRepository(pool);
  const initial = await repository.getStreamer(1);
  assert.equal(initial.revision, "1");
  assert.deepEqual(initial.aliases, ["Alice"]);

  const renamed = await repository.updateStreamer(
    1,
    {
      name: "Alicia",
      roomIds: [1],
      roomNames: ["直播间 1"],
      cooperationStatus: "full_time",
      notes: "",
      isActive: true,
    },
    1
  );
  assert.equal(renamed.name, "Alicia");
  assert.equal(renamed.revision, "2");
  assert.deepEqual(renamed.aliases, ["Alice"]);

  const snapshot = await pool.query(`
    SELECT streamer_id, host_name_snapshot, host_names, revision
    FROM schedule_entries
    WHERE id = 1
  `);
  assert.deepEqual(snapshot.rows[0], {
    streamer_id: "1",
    host_name_snapshot: "Alice",
    host_names: ["Alice"],
    revision: "1",
  });
  assert.equal((await repository.findStreamersByNames(["Alice"])).at(0).name, "Alicia");

  const product = (await pool.query("INSERT INTO operating_products(name) VALUES ('Gate身份测试品') RETURNING id")).rows[0];
  const { streamer: other } = await repository.createStreamer({
    name: "Bob", stage: "full_time", startDate: "2026-09-01",
    productIds: [Number(product.id)], requestId: require("node:crypto").randomUUID(),
  });
  await assert.rejects(
    repository.updateStreamer(
      other.id,
      {
        name: "Alice",
        roomIds: [1],
        cooperationStatus: "full_time",
        notes: "",
        isActive: true,
      },
      other.revision
    ),
    (error) =>
      error.code === "STREAMER_NAME_CONFLICT" &&
      error.details?.name === "Alice" &&
      error.details?.ownerName === "Alicia"
  );

  const stale = await repository.updateStreamer(
    1,
    {
      name: "Alicia",
      roomIds: [1],
      roomNames: ["直播间 1"],
      cooperationStatus: "part_time",
      notes: "stale",
      isActive: true,
    },
    1
  );
  assert.equal(stale, null);
  await assert.rejects(
    repository.deleteStreamer(1, 2),
    (error) => error.code === "23503"
  );
}

async function main() {
  const pool = new Pool({ connectionString: gateConnectionString(), max: 3 });
  try {
    await seedLegacyFixture(pool);
    await migrate(pool);
    await migrate(pool);
    await assertBackfillAndIssues(pool);
    await assertRenameAndRevision(pool);
    console.log("Wave 1 streamer identity PostgreSQL gate passed");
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
