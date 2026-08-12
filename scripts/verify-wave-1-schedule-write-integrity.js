const assert = require("node:assert/strict");
const { Pool } = require("pg");
const { migrate } = require("../src/db/migrate");
const {
  createScheduleMutationRepository,
} = require("../src/db/repositories/schedule-mutation-repository");
const { assertGateConnectionString } = require("./postgres-gate-harness");

function gateConnectionString() {
  return assertGateConnectionString(process.env.POSTGRES_GATE_URL);
}

function deferred() {
  let resolve;
  const promise = new Promise((nextResolve) => {
    resolve = nextResolve;
  });
  return { promise, resolve };
}

function scheduleEntry({
  scheduleDate,
  roomId = 1,
  roomName = "直播间 1",
  startMinute = 600,
  endMinute = 720,
  hostName = "主播 A",
  accountName = "大号",
  source = "manual",
}) {
  return {
    scheduleDate,
    roomId,
    roomName,
    roomNameSnapshot: roomName,
    startMinute,
    endMinute,
    hostNames: [hostName],
    accountName,
    notes: "",
    source,
  };
}

function fullDayScope(roomId, scheduleDate) {
  return { roomId, scheduleDate, startMinute: 0, endMinute: 2880 };
}

async function seedLegacyScheduleFixture(pool) {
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
  for (let room = 1; room <= 6; room += 1) {
    await pool.query(
      `
        INSERT INTO schedule_entries (
          schedule_date, room_name, start_minute, end_minute,
          host_names, account_name, source, created_at
        )
        VALUES ($1, $2, 600, 720, $3::jsonb, '大号', 'manual', $4)
      `,
      [
        "2026-08-18",
        `直播间 ${room}`,
        JSON.stringify([`历史主播 ${room}`]),
        `2026-08-18T00:00:0${Math.min(room, 9)}.000Z`,
      ]
    );
  }
}

async function assertMigrationPreflight(pool) {
  await seedLegacyScheduleFixture(pool);
  await assert.rejects(
    migrate(pool),
    /schedule room identity preflight failed: unresolved room mappings/
  );

  await pool.query("DELETE FROM schedule_entries WHERE room_name = '直播间 6'");
  await pool.query(
    `
      INSERT INTO schedule_entries (
        schedule_date, room_name, start_minute, end_minute,
        host_names, account_name, source
      )
      VALUES ('2026-08-18', '直播间 1', 660, 780, '["重叠主播"]'::jsonb, '大号', 'manual')
    `
  );
  await assert.rejects(migrate(pool), /schedule overlap preflight failed/);

  await pool.query(
    "DELETE FROM schedule_entries WHERE host_names = '[\"重叠主播\"]'::jsonb"
  );
  await migrate(pool);
  await migrate(pool);

  const rows = await pool.query(`
    SELECT room_id, room_name_snapshot
    FROM schedule_entries
    ORDER BY id
  `);
  assert.equal(rows.rowCount, 5);
  assert.ok(rows.rows.every((row) => Number.isInteger(Number(row.room_id))));
  assert.deepEqual(
    rows.rows.map((row) => row.room_name_snapshot),
    ["直播间 1", "直播间 2", "直播间 3", "直播间 4", "直播间 5"]
  );

  const schema = await pool.query(`
    SELECT
      EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'btree_gist') AS has_btree_gist,
      condeferrable,
      condeferred
    FROM pg_constraint
    WHERE conrelid = 'schedule_entries'::regclass
      AND conname = 'schedule_entries_room_time_excl'
  `);
  assert.equal(schema.rowCount, 1);
  assert.equal(schema.rows[0].has_btree_gist, true);
  assert.equal(schema.rows[0].condeferrable, true);
  assert.equal(schema.rows[0].condeferred, true);
}

async function insertEntry(pool, entry) {
  const result = await pool.query(
    `
      INSERT INTO schedule_entries (
        schedule_date, room_id, room_name, room_name_snapshot,
        start_minute, end_minute, host_names, account_name, notes, source
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10)
      RETURNING *
    `,
    [
      entry.scheduleDate,
      entry.roomId,
      entry.roomName,
      entry.roomNameSnapshot || entry.roomName,
      entry.startMinute,
      entry.endMinute,
      JSON.stringify(entry.hostNames),
      entry.accountName,
      entry.notes || "",
      entry.source || "manual",
    ]
  );
  return result.rows[0];
}

async function assertExclusionConstraint(pool, repository) {
  await insertEntry(pool, scheduleEntry({ scheduleDate: "2026-10-01", startMinute: 600, endMinute: 720 }));
  await insertEntry(pool, scheduleEntry({ scheduleDate: "2026-10-01", startMinute: 720, endMinute: 840 }));
  await assert.rejects(
    insertEntry(pool, scheduleEntry({ scheduleDate: "2026-10-01", startMinute: 719, endMinute: 840 })),
    (error) => error.code === "23P01"
  );

  await insertEntry(pool, scheduleEntry({ scheduleDate: "2026-10-02", startMinute: 1320, endMinute: 1560 }));
  await assert.rejects(
    insertEntry(pool, scheduleEntry({ scheduleDate: "2026-10-03", startMinute: 0, endMinute: 120 })),
    (error) => error.code === "23P01"
  );

  await assert.rejects(
    repository.executeScheduleMutation(
      { entries: [scheduleEntry({ scheduleDate: "2026-10-01", startMinute: 610, endMinute: 700 })] },
      async (commands) => commands.createEntry(scheduleEntry({ scheduleDate: "2026-10-01", startMinute: 610, endMinute: 700 }))
    ),
    (error) => error.status === 409 && error.code === "SCHEDULE_OVERLAP"
  );
}

async function assertFactTaskAtomicity(pool, repository) {
  const failedEntry = scheduleEntry({ scheduleDate: "2026-09-01", startMinute: 600, endMinute: 720 });
  await assert.rejects(
    repository.executeScheduleMutation({ entries: [failedEntry] }, async (commands) => {
      const created = await commands.createEntry(failedEntry);
      await commands.enqueueProjectionTasks([created]);
      throw new Error("forced fact rollback");
    }),
    /forced fact rollback/
  );
  const rolledBack = await pool.query(
    `
      SELECT
        (SELECT COUNT(*) FROM schedule_entries WHERE schedule_date = '2026-09-01') AS entries,
        (SELECT COUNT(*) FROM schedule_projection_tasks WHERE business_date = '2026-09-01') AS tasks
    `
  );
  assert.deepEqual(rolledBack.rows[0], { entries: "0", tasks: "0" });

  const committed = await repository.executeScheduleMutation(
    { entries: [failedEntry] },
    async (commands) => {
      const created = await commands.createEntry(failedEntry);
      const tasks = await commands.enqueueProjectionTasks([created]);
      return { created, tasks };
    }
  );
  assert.equal(committed.tasks.length, 2);
  const persisted = await pool.query(
    `
      SELECT COUNT(*) AS entries
      FROM schedule_entries
      WHERE schedule_date = '2026-09-01'
    `
  );
  assert.equal(persisted.rows[0].entries, "1");
}

async function assertConcurrentWrites(repository, pool) {
  const entry = scheduleEntry({ scheduleDate: "2026-09-02", startMinute: 600, endMinute: 720 });
  const firstEntered = deferred();
  const releaseFirst = deferred();
  const first = repository.executeScheduleMutation({ entries: [entry] }, async (commands) => {
    assert.equal(await commands.findOverlap(entry), null);
    const created = await commands.createEntry(entry);
    firstEntered.resolve();
    await releaseFirst.promise;
    await commands.enqueueProjectionTasks([created]);
  });
  await firstEntered.promise;
  const second = repository.executeScheduleMutation({ entries: [entry] }, async (commands) => {
    const overlap = await commands.findOverlap(entry);
    if (overlap) throw new Error("serialized overlap rejected");
    return commands.createEntry(entry);
  });
  releaseFirst.resolve();
  await first;
  await assert.rejects(second, /serialized overlap rejected/);

  const rows = await pool.query(
    "SELECT COUNT(*) AS count FROM schedule_entries WHERE schedule_date = '2026-09-02'"
  );
  assert.equal(rows.rows[0].count, "1");
}

async function replaceGroup(repository, group, pause = null) {
  return repository.executeScheduleMutation(
    {
      entries: [fullDayScope(group.roomId, group.scheduleDate), ...group.entries],
    },
    async (commands) => {
      const existing = (await commands.listEntries(group.scheduleDate)).filter(
        (entry) => Number(entry.room_id) === group.roomId
      );
      const replaced = await commands.replaceGroup(group);
      if (pause) await pause;
      await commands.enqueueProjectionTasks([...existing, ...replaced.rows]);
      return replaced.rows;
    }
  );
}

async function assertGroupReplacementSerialization(repository, pool) {
  const seed = scheduleEntry({ scheduleDate: "2026-09-03", startMinute: 600, endMinute: 720, hostName: "旧主播" });
  await repository.executeScheduleMutation({ entries: [seed] }, async (commands) => {
    const created = await commands.createEntry(seed);
    await commands.enqueueProjectionTasks([created]);
  });
  const firstGroup = {
    scheduleDate: "2026-09-03",
    roomId: 1,
    entries: [scheduleEntry({ scheduleDate: "2026-09-03", startMinute: 720, endMinute: 840, hostName: "第一批主播", source: "import" })],
  };
  const secondGroup = {
    scheduleDate: "2026-09-03",
    roomId: 1,
    entries: [scheduleEntry({ scheduleDate: "2026-09-03", startMinute: 840, endMinute: 960, hostName: "第二批主播", source: "import" })],
  };
  const firstEntered = deferred();
  const releaseFirst = deferred();
  const first = replaceGroup(repository, firstGroup, (async () => {
    firstEntered.resolve();
    await releaseFirst.promise;
  })());
  await firstEntered.promise;
  const second = replaceGroup(repository, secondGroup);
  releaseFirst.resolve();
  await first;
  await second;

  const finalRows = await pool.query(
    `
      SELECT start_minute, end_minute, host_names
      FROM schedule_entries
      WHERE schedule_date = '2026-09-03' AND room_id = 1
      ORDER BY start_minute
    `
  );
  assert.deepEqual(finalRows.rows, [
    { start_minute: 840, end_minute: 960, host_names: ["第二批主播"] },
  ]);
}

async function assertRevisionConflicts(repository, pool) {
  const original = scheduleEntry({ scheduleDate: "2026-09-04", startMinute: 600, endMinute: 720 });
  const created = await repository.executeScheduleMutation(
    { entries: [original] },
    async (commands) => commands.createEntry(original)
  );
  const updatedEntry = { ...original, endMinute: 780 };
  const updated = await repository.executeScheduleMutation(
    { entries: [original, updatedEntry], entryIds: [created.id] },
    async (commands) => commands.updateEntry(created.id, updatedEntry, 1)
  );
  assert.equal(Number(updated.revision), 2);

  const staleUpdate = await repository.executeScheduleMutation(
    { entries: [updatedEntry], entryIds: [created.id] },
    async (commands) => commands.updateEntry(created.id, original, 1)
  );
  assert.equal(staleUpdate, null);
  const staleDelete = await repository.executeScheduleMutation(
    { entries: [updatedEntry], entryIds: [created.id] },
    async (commands) => commands.deleteEntry(created.id, 1)
  );
  assert.equal(staleDelete, null);

  const rows = await pool.query("SELECT revision FROM schedule_entries WHERE id = $1", [created.id]);
  assert.equal(Number(rows.rows[0].revision), 2);
}

async function main() {
  const pool = new Pool({ connectionString: gateConnectionString(), max: 4 });
  try {
    await assertMigrationPreflight(pool);
    const repository = createScheduleMutationRepository(pool);
    await assertExclusionConstraint(pool, repository);
    await assertFactTaskAtomicity(pool, repository);
    await assertConcurrentWrites(repository, pool);
    await assertGroupReplacementSerialization(repository, pool);
    await assertRevisionConflicts(repository, pool);
    console.log("Wave 1 schedule write integrity PostgreSQL gate passed");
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
  gateConnectionString,
  seedLegacyScheduleFixture,
};
