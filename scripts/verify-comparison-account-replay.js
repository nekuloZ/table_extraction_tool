const assert = require('node:assert/strict');
const { Pool } = require('pg');
const { migrate } = require('../src/db/migrate');
const { assertGateConnectionString } = require('./postgres-gate-harness');

async function main() {
  const pool = new Pool({ connectionString: assertGateConnectionString(process.env.POSTGRES_GATE_URL), max: 2 });
  try {
    await migrate(pool);
    await pool.query("INSERT INTO schedule_rooms(slot_index,name) VALUES (3,'replay fixture') ON CONFLICT DO NOTHING");
    const account = (await pool.query(`INSERT INTO live_accounts(display_name,normalized_name,status)
      VALUES ('renamed fixture','renamed fixture','confirmed') RETURNING id`)).rows[0].id;
    await pool.query('INSERT INTO schedule_room_accounts(room_id,account_id) VALUES (3,$1)', [account]);
    const canonical = (await pool.query(`INSERT INTO comparison_accounts(room_id,primary_alias_key,primary_display_name,live_account_id)
      VALUES (3,'original fixture','original fixture',$1) RETURNING id`, [account])).rows[0].id;
    await pool.query(`INSERT INTO comparison_account_aliases(account_id,room_id,source,alias_key,alias_display_name)
      VALUES ($1,3,'live','original fixture','original fixture')`, [canonical]);
    const identity = async () => (await pool.query(`SELECT id,room_id,primary_alias_key,live_account_id,merged_into_account_id
      FROM comparison_accounts WHERE room_id=3 ORDER BY id`)).rows;
    const before = await identity();
    await migrate(pool);
    await migrate(pool);
    assert.deepEqual(await identity(), before, 'renamed account must reuse its stable mapping during full replay');
    console.log('PASS: renamed canonical account survives two full startup replays');

    await pool.query(`INSERT INTO live_data_sheets(business_date,room_id,room_name,room_name_snapshot,host_name,account_name,start_minute,end_minute,status)
      VALUES ('2026-09-21',3,'replay fixture','replay fixture','fixture host','renamed fixture',600,660,'pending')`);
    const alias = (await pool.query(`SELECT account_id FROM comparison_account_aliases
      WHERE room_id=3 AND source='live' AND alias_key='renamed fixture'`)).rows[0];
    assert.equal(alias.account_id, canonical, 'actual sheet trigger must reuse the existing stable account');
    assert.deepEqual(await identity(), before, 'sheet trigger must not create another identity');
    console.log('PASS: real sheet insert trigger reuses canonical account after rename');

    // The historical name backfill may already have created an unbound row.
    await pool.query(`INSERT INTO comparison_accounts(room_id,primary_alias_key,primary_display_name)
      VALUES (3,'renamed fixture','renamed fixture')`);
    const withUnbound = await identity();
    const aliasesBefore = (await pool.query('SELECT account_id,room_id,source,alias_key FROM comparison_account_aliases ORDER BY room_id,source,alias_key')).rows;
    await migrate(pool);
    assert.deepEqual(await identity(), withUnbound, 'name matching must not steal the existing stable mapping');
    assert.deepEqual((await pool.query('SELECT account_id,room_id,source,alias_key FROM comparison_account_aliases ORDER BY room_id,source,alias_key')).rows, aliasesBefore);
    console.log('PASS: existing unbound name row cannot duplicate or replace stable mapping');

    const another = (await pool.query(`INSERT INTO live_accounts(display_name,normalized_name,status)
      VALUES ('other fixture','other fixture','confirmed') RETURNING id`)).rows[0].id;
    await pool.query(`UPDATE comparison_accounts SET live_account_id=$1 WHERE room_id=3 AND primary_alias_key='renamed fixture'`, [another]);
    const conflict = await identity();
    await migrate(pool);
    assert.deepEqual(await identity(), conflict, 'an existing different explicit binding must not be overwritten by a matching name');
    const guard = (await pool.query(`SELECT COUNT(*)::int AS count FROM pg_indexes WHERE indexname='comparison_accounts_active_room_live_account_uidx'`)).rows[0];
    assert.equal(guard.count, 1);
    console.log('PASS: explicit different binding and uniqueness protection remain intact');
  } finally { await pool.end(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
