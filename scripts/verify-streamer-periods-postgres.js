const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { withTransaction } = require('../src/db/repositories/transaction');
const { migrate } = require('../src/db/migrate');
const { validateStreamerPeriods } = require('../src/domain/streamer-lifecycle');

const code = expected => error => error.code === expected;
const TABLES = ['schedule_streamer_cooperation_periods','schedule_streamer_stage_periods',
  'schedule_streamer_lifecycle_operations'];

// Only called by the existing fresh-isolated-database gate. These are storage
// constraints, not acceptance of the future lifecycle HTTP/command handlers.
async function verifyStreamerPeriods(pool, scenario) {
  const readTables = async (tables) => Promise.all(tables.map(async table =>
    (await pool.query(`SELECT to_jsonb(t) AS value FROM ${table} t ORDER BY to_jsonb(t)::text`)).rows));
  const existingTables = ['schedule_streamers','schedule_entries','schedule_streamer_products'];
  const existingBefore = await readTables(existingTables);
  const insertCooperation = async (db, owner, start, end, state, legacy=false) =>
    (await db.query(`INSERT INTO schedule_streamer_cooperation_periods
      (streamer_id,start_date,end_date,state,legacy_unverified) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
    [owner,start,end,state,legacy])).rows[0].id;
  const insertStage = async (db, parent, owner, start, end, state, legacy=false, stage='trialing') =>
    (await db.query(`INSERT INTO schedule_streamer_stage_periods
      (cooperation_id,streamer_id,start_date,end_date,state,legacy_unverified,stage)
      VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,[parent,owner,start,end,state,legacy,stage])).rows[0].id;
  const insertOperation = (db, {id=randomUUID(),owner=90030,action='end_cooperation',before=3,after=4}={}) =>
    db.query(`INSERT INTO schedule_streamer_lifecycle_operations
      (operation_id,streamer_id,action,request_payload,before_revision,after_revision,before_state,after_state,result)
      VALUES ($1,$2,$3,'{}',$4,$5,'{}','{}','{}')`,[id,owner,action,before,after]);
  const readPeriods = async (db, owner) => {
    const columns = `id, streamer_id AS "streamerId", state, legacy_unverified AS "legacyUnverified",
      to_char(start_date,'YYYY-MM-DD') AS "startDate", to_char(end_date,'YYYY-MM-DD') AS "endDate"`;
    return {streamerId:owner,
      cooperationPeriods:(await db.query(`SELECT ${columns} FROM schedule_streamer_cooperation_periods WHERE streamer_id=$1 ORDER BY id`,[owner])).rows,
      stagePeriods:(await db.query(`SELECT ${columns}, cooperation_id AS "cooperationId", stage FROM schedule_streamer_stage_periods WHERE streamer_id=$1 ORDER BY id`,[owner])).rows};
  };
  let closed, current;
  await scenario('T3a startup creates exactly one unverified summary and audit for each old profile', async () => {
    const [parents,stages,operations]=await readTables(TABLES);
    assert.equal(parents.length,42); assert.equal(stages.length,42); assert.equal(operations.length,42);
    for (const {value:row} of [...parents,...stages]) {
      assert.equal(row.legacy_unverified,true); assert.equal(row.start_date,null); assert.equal(row.end_date,null);
    }
    assert.ok(operations.every(({value:r})=>r.action==='legacy_import' && r.before_revision===r.after_revision));
  });
  await scenario('T3a inclusive cooperation ranges reject same-day overlap and allow next-day continuation', async () => {
    closed = await insertCooperation(pool,90030,'2026-09-01','2026-09-10','closed');
    await assert.rejects(insertCooperation(pool,90030,'2026-09-10','2026-09-11','closed'),code('23P01'));
    current = await insertCooperation(pool,90030,'2026-09-11',null,'open');
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM schedule_streamer_cooperation_periods WHERE streamer_id=90030 AND NOT legacy_unverified')).rows[0].n,2);
  });
  await scenario('T3a stage exclusion, composite ownership FK and protected parent deletion use real SQL', async () => {
    await insertStage(pool,closed,90030,'2026-09-01','2026-09-05','closed');
    await assert.rejects(insertStage(pool,closed,90030,'2026-09-05','2026-09-10','closed'),code('23P01'));
    await insertStage(pool,closed,90030,'2026-09-06','2026-09-10','closed',false,'part_time');
    await assert.rejects(insertStage(pool,current,90031,'2026-09-11',null,'open'),code('23503'));
    await insertStage(pool,current,90030,'2026-09-11',null,'open',false,'full_time');
    await assert.rejects(pool.query('DELETE FROM schedule_streamer_cooperation_periods WHERE id=$1',[closed]),code('23503'));
  });
  await scenario('T3a unknown closed legacy dates do not occupy infinite ranges; unknown open is still unique', async () => {
    const legacy = await insertCooperation(pool,90031,null,null,'closed',true);
    await insertStage(pool,legacy,90031,null,null,'closed',true,null);
    await insertCooperation(pool,90031,'2026-08-01',null,'closed',true);
    const verified = await insertCooperation(pool,90031,'2026-09-01',null,'open');
    await insertStage(pool,verified,90031,'2026-09-01',null,'open');
    const unknown = await insertCooperation(pool,90032,null,null,'open',true);
    await assert.rejects(insertCooperation(pool,90032,null,null,'open',true),code('23505'));
    await insertStage(pool,unknown,90032,null,null,'open',true,null);
    await assert.rejects(insertStage(pool,unknown,90032,null,null,'open',true,null),code('23505'));
    const saved = (await pool.query('SELECT start_date,end_date,legacy_unverified FROM schedule_streamer_cooperation_periods WHERE id=$1',[legacy])).rows[0];
    assert.deepEqual(saved,{start_date:null,end_date:null,legacy_unverified:true});
  });
  await scenario('T3a storage rejects incomplete verified periods, invalid states/stages and infinite dates', async () => {
    for (const [start,end,state] of [[null,null,'open'],['2026-09-01',null,'closed'],
      ['2026-09-01','2026-09-02','open'],['infinity',null,'open'],['0001-01-01 BC',null,'open'],
      ['2026-09-01',null,'invalid']]) {
      await assert.rejects(insertCooperation(pool,90033,start,end,state),code('23514'));
    }
    await assert.rejects(insertStage(pool,current,90030,null,null,'closed'),code('23514'));
    await assert.rejects(insertStage(pool,current,90030,'2025-01-01','2025-01-02','closed',false,null),code('23514'));
    await assert.rejects(insertStage(pool,current,90030,'2025-01-01','2025-01-02','closed',false,'converted'),code('23514'));
  });
  await scenario('T3a operation request and revision uniqueness plus once-only legacy receipt are enforced', async () => {
    const id = randomUUID();
    await insertOperation(pool,{id});
    await assert.rejects(insertOperation(pool,{id,before:4,after:5}),code('23505'));
    await assert.rejects(insertOperation(pool),code('23505'));
    await assert.rejects(insertOperation(pool,{before:4,after:6}),code('23514'));
    assert.equal((await pool.query("SELECT count(*)::int n FROM schedule_streamer_lifecycle_operations WHERE streamer_id=90031 AND action='legacy_import'")).rows[0].n,1);
    await assert.rejects(insertOperation(pool,{owner:90031,action:'legacy_import',before:4,after:4}),code('23505'));
    await assert.rejects(insertOperation(pool,{owner:90033,action:'legacy_import',before:3,after:4}),code('23514'));
    // An operation-only reference also prevents physical deletion, without products masking the FK.
    await withTransaction(pool,async client => {
      await client.query('SAVEPOINT protected_identity');
      const row=(await client.query("INSERT INTO schedule_streamers(name,room_ids) VALUES ('Gate audit FK only',ARRAY[1]::smallint[]) RETURNING id")).rows[0];
      await insertOperation(client,{owner:row.id});
      await client.query('SAVEPOINT deletion');
      await assert.rejects(client.query('DELETE FROM schedule_streamers WHERE id=$1',[row.id]),code('23503'));
      await client.query('ROLLBACK TO SAVEPOINT protected_identity');
    });
  });
  await scenario('T3a failure after profile, period, stage and receipt writes rolls back every row', async () => {
    const before = await readTables(TABLES);
    const profileBefore = (await pool.query('SELECT to_jsonb(s) AS value FROM schedule_streamers s WHERE id=90034')).rows;
    await assert.rejects(withTransaction(pool,async client => {
      await client.query('UPDATE schedule_streamers SET revision=revision+1 WHERE id=90034');
      const parent=await insertCooperation(client,90034,'2026-09-01',null,'open');
      await insertStage(client,parent,90034,'2026-09-01',null,'open');
      await insertOperation(client,{owner:90034});
      await insertOperation(client,{owner:90034,before:4,after:9});
    }),code('23514'));
    assert.deepEqual(await readTables(TABLES),before);
    assert.deepEqual((await pool.query('SELECT to_jsonb(s) AS value FROM schedule_streamers s WHERE id=90034')).rows,profileBefore);
  });
  await scenario('T3a deferred exclusion is checked at commit and rollback preserves original periods', async () => {
    const before = await readTables(TABLES);
    await assert.rejects(withTransaction(pool,async client => {
      await client.query('SET CONSTRAINTS streamer_cooperation_dates_excl DEFERRED');
      await insertCooperation(client,90030,'2026-09-01','2026-09-02','closed');
    }),code('23P01'));
    assert.deepEqual(await readTables(TABLES),before);
  });
  await scenario('T3a actual SQL rows pass domain validation; cross-table date failure rolls back under profile lock', async () => {
    const validated=validateStreamerPeriods(await readPeriods(pool,90030));
    assert.equal(validated.historyIssues.length,2);
    assert.ok(validated.historyIssues.every(issue=>[...validated.cooperationPeriods,...validated.stagePeriods]
      .some(row=>row.id===issue.periodId && row.legacyUnverified)));
    const before = await readTables(TABLES);
    await assert.rejects(withTransaction(pool,async client => {
      await client.query('SELECT id FROM schedule_streamers WHERE id=90035 FOR UPDATE');
      const parent=await insertCooperation(client,90035,'2026-09-05',null,'open');
      await insertStage(client,parent,90035,'2026-09-04',null,'open');
      validateStreamerPeriods(await readPeriods(client,90035));
    }),error=>error.code==='STREAMER_PERIOD_CONFLICT' && error.details.reason==='outside_cooperation');
    assert.deepEqual(await readTables(TABLES),before);
  });
  await scenario('T3a replaying full migrations twice preserves new history and all existing identities and schedules', async () => {
    const before = await readTables(TABLES);
    await migrate(pool); await migrate(pool);
    assert.deepEqual(await readTables(TABLES),before);
    assert.deepEqual(await readTables(existingTables),existingBefore);
  });
}
module.exports = { verifyStreamerPeriods };
