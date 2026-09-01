const assert = require("node:assert/strict");
const { Pool } = require("pg");
const { migrate } = require("../src/db/migrate");
const { assertGateConnectionString } = require("./postgres-gate-harness");
const {
  createAccountIntervalRepository,
} = require("../src/db/repositories/account-interval-repository");
const {
  effectiveAccountIntervals,
  findAccountIntervalConflict,
} = require("../src/domain/effective-account-interval");

function gateConnectionString() {
  return assertGateConnectionString(process.env.POSTGRES_GATE_URL);
}

async function main() {
  const pool = new Pool({ connectionString: gateConnectionString(), max: 3 });
  try {
    // First replay creates the legacy browser-session schema. The fixture is
    // then inserted as an upgrade state and replayed again to exercise the
    // additive seed path rather than only an empty-database path.
    await migrate(pool);
    await pool.query(`
      INSERT INTO browser_session_containers (id, label, mode)
      VALUES ('account-target-container', 'Account target fixture', 'isolated')
    `);
    await pool.query(`
      INSERT INTO browser_session_devices (id, label, credential_hash, status)
      VALUES ('account-target-device', 'Account target device', 'fixture-hash', 'authorized')
    `);
    const account = await pool.query(`
      INSERT INTO live_accounts (display_name, normalized_name, status)
      VALUES ('fixture-account', 'fixture-account', 'confirmed')
      RETURNING id
    `);
    const accountId = account.rows[0].id;
    await pool.query(`
      INSERT INTO browser_session_connections (
        source_type, room_name, account_name, account_id, rebound_at,
        container_id, owner_device_id
      )
      VALUES ('compass', 'legacy-room', 'fixture-account', $1, NOW(),
        'account-target-container', 'account-target-device')
    `, [accountId]);
    await pool.query(`
      INSERT INTO browser_session_connections (
        source_type, room_name, account_name, container_id, owner_device_id
      )
      VALUES ('compass', 'legacy-only-room', 'legacy-only-account',
        'account-target-container', 'account-target-device')
    `);
    await pool.query(`
      INSERT INTO browser_session_connection_leases (
        source_type, room_name, account_name, device_id, expires_at
      )
      VALUES ('compass', 'legacy-room', 'fixture-account', 'account-target-device',
        NOW() + INTERVAL '5 minutes')
    `);

    await migrate(pool);
    const aliases = await pool.query(`
      SELECT alias.room_name, alias.legacy_only, alias.connection_id, connection.account_id
      FROM browser_session_connection_aliases AS alias
      JOIN browser_session_connections AS connection
        ON connection.connection_id = alias.connection_id
      WHERE alias.source_type = 'compass'
      ORDER BY alias.room_name
    `);
    assert.deepEqual(
      aliases.rows.map((row) => [row.room_name, row.legacy_only, Number(row.account_id) > 0]),
      [
        ["legacy-only-room", true, false],
        ["legacy-room", false, true],
      ],
      "upgrade must retain both legacy aliases and classify only confirmed accounts as canonical"
    );
    const leases = await pool.query(`
      SELECT lease.connection_id, lease.device_id
      FROM browser_session_connection_leases_v2 AS lease
      JOIN browser_session_connection_aliases AS alias
        ON alias.connection_id = lease.connection_id
      WHERE alias.source_type = 'compass'
        AND alias.room_name = 'legacy-room'
    `);
    assert.equal(leases.rowCount, 1, "confirmed legacy lease must receive one v2 projection");
    assert.equal(leases.rows[0].device_id, "account-target-device");

    await migrate(pool);
    const replay = await pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM browser_session_connection_aliases) AS alias_count,
        (SELECT COUNT(*)::int FROM browser_session_connection_leases_v2) AS lease_count,
        to_regclass('public.account_target_cutover_mappings') AS cutover_mappings
    `);
    assert.equal(replay.rows[0].alias_count, 2, "migration replay must not duplicate aliases");
    assert.equal(replay.rows[0].lease_count, 1, "migration replay must not duplicate v2 leases");
    assert.ok(replay.rows[0].cutover_mappings, "reviewed cutover mapping table must exist");

    // The same account must not pass two overlapping writers merely because
    // they begin before either has inserted its schedule row. The repository's
    // per-account advisory lock serializes the second check behind the first
    // transaction, where it sees the committed interval and rejects it.
    const writerA = await pool.connect();
    const writerB = await pool.connect();
    try {
      const first = {
        business_date: "2026-09-01",
        account_id: accountId,
        start_minute: 600,
        end_minute: 660,
      };
      const second = {
        business_date: "2026-09-01",
        account_id: accountId,
        start_minute: 630,
        end_minute: 690,
      };
      await writerA.query("BEGIN");
      await createAccountIntervalRepository(writerA).assertAvailable({ scheduleEntries: [first] });
      await writerA.query(
        `
          INSERT INTO schedule_entries (
            schedule_date, room_name, room_name_snapshot, room_id, start_minute, end_minute,
            host_names, account_name, account_id
          )
          VALUES ('2026-09-01', '直播间 1', '直播间 1', 1, $1, $2, '["fixture-host"]'::jsonb, 'fixture-account', $3)
        `,
        [first.start_minute, first.end_minute, accountId]
      );
      await writerB.query("BEGIN");
      let secondSettled = false;
      const secondCheck = createAccountIntervalRepository(writerB)
        .assertAvailable({ scheduleEntries: [second] })
        .then(() => {
          secondSettled = true;
          return null;
        })
        .catch((error) => {
          secondSettled = true;
          throw error;
        });
      await new Promise((resolve) => setTimeout(resolve, 40));
      assert.equal(secondSettled, false, "second writer must wait on the same account lock");
      await writerA.query("COMMIT");
      let secondError = null;
      try {
        await secondCheck;
      } catch (error) {
        secondError = error;
      }
      await writerB.query("ROLLBACK");
      const debugSchedules = await pool.query(
        `SELECT id, schedule_date, account_id, start_minute, end_minute, cancelled_at
         FROM schedule_entries WHERE account_id = $1`,
        [accountId]
      );
      const directConflict = findAccountIntervalConflict(
        effectiveAccountIntervals({ scheduleEntries: debugSchedules.rows }),
        effectiveAccountIntervals({ scheduleEntries: [second] })
      );
      assert.equal(
        secondError?.code,
        "ACCOUNT_INTERVAL_OVERLAP",
        `second writer unexpectedly passed; rows=${JSON.stringify(debugSchedules.rows)} directConflict=${JSON.stringify(directConflict)}`
      );
      assert.equal(secondError?.status, 409);
    } finally {
      await writerA.query("ROLLBACK").catch(() => undefined);
      await writerB.query("ROLLBACK").catch(() => undefined);
      writerA.release();
      writerB.release();
    }
    console.log("Account-target upgrade PostgreSQL gate passed");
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

module.exports = { gateConnectionString };
