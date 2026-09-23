const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Pool } = require('pg');
const { MIGRATION_GROUPS } = require('../src/db/migrations');
const { migrate } = require('../src/db/migrate');
const { withTransaction } = require('../src/db/repositories/transaction');
const { createStreamerProductMappingRepository, ELIGIBILITY_LOCK_NAMESPACE } = require('../src/db/repositories/streamer-product-mapping-repository');
const { manifestHash } = require('../src/domain/streamer-product-mapping');
const { assertGateConnectionString } = require('./postgres-gate-harness');
const { seedHistoricalSnapshotsFixture } = require('./verify-wave-0-postgres-gate');
const { createScheduleRepository } = require('../src/db/repositories/schedule-repository');
const { loadScheduleReadinessContext } = require('../src/db/repositories/schedule-readiness-repository');
const { serializeRoom, serializeStreamer } = require('../src/services/schedule-service');
const { evaluateStreamerProductEligibility } = require('../src/domain/streamer-product-eligibility');
const { verifyStreamerEligibility } = require('./verify-streamer-eligibility-postgres');
const { verifyStreamerPeriods } = require('./verify-streamer-periods-postgres');

const code = expected => error => error.code === expected;
async function main() {
  const pool = new Pool({ connectionString: assertGateConnectionString(process.env.POSTGRES_GATE_URL),
    max: 5, statement_timeout: 15000, connectionTimeoutMillis: 5000 });
  const results = [];
  const output = path.resolve(`.runtime/streamer-product-mapping-${randomUUID()}.json`);
  const scenario = async (name, run) => {
    const start = Date.now();
    try { await run(); } catch (error) {
      results.push({name,status:'failed',elapsedMs:Date.now()-start,code:error.code});
      throw error;
    }
    results.push({ name, status: 'passed', elapsedMs: Date.now() - start });
    console.log(`PASS ${name}`);
  };
  try {
    const tables = await pool.query("SELECT tablename FROM pg_tables WHERE schemaname='public'");
    assert.equal(tables.rowCount, 0, 'Fresh isolated database required; never erase existing tables');
    await seedHistoricalSnapshotsFixture(pool);
    const group = MIGRATION_GROUPS.find(item => item.name === 'streamer_lifecycle');
    await withTransaction(pool, async client => {
      for (const item of MIGRATION_GROUPS.filter(item => item !== group))
        for (const sql of item.migrations) await client.query(sql);
    });
    await pool.query("INSERT INTO operating_products(id,name) VALUES (901,'Gate水泵'),(902,'Gate吹风机')");
    await pool.query(`UPDATE schedule_rooms SET name = 'Gate房间' || slot_index,
      product_name = CASE WHEN slot_index=5 THEN '' ELSE '旧品名' END, revision=2`);
    await pool.query(`INSERT INTO schedule_streamers(id,name,room_ids,room_names,cooperation_status,is_active,revision)
      SELECT 90000+n, 'Gate主播' || n, ARRAY[1,2,3,4,5]::smallint[],
      '["Gate房间1","Gate房间2","Gate房间3","Gate房间4","Gate房间5"]'::jsonb,
      CASE WHEN n%2=0 THEN 'part_time' ELSE 'trialing' END, n<=16, 3
      FROM generate_series(1,42) n`);
    await pool.query(`INSERT INTO schedule_entries(id,schedule_date,room_id,room_name,room_name_snapshot,
      start_minute,end_minute,streamer_id,host_names,host_name_snapshot)
      VALUES (90001,'2026-09-01',1,'Gate房间1','Gate房间1',60,120,90001,'["Gate主播1"]','Gate主播1')`);
    const manifest = { schemaVersion: 1, products: [{id:901,name:'Gate水泵'},{id:902,name:'Gate吹风机'}],
      rooms: Array.from({length:5}, (_, i) => ({ id:i+1, name:`Gate房间${i+1}`,
        productName:i===4?'':'旧品名', revision:2, productId:i===4?null:(i%2?901:902) })),
      streamers:Array.from({length:42}, (_,i) => ({id:90001+i,name:`Gate主播${i+1}`,
        cooperationStatus:(i+1)%2===0?'part_time':'trialing', isActive:i<16,
        roomIds:[1,2,3,4,5], revision:3, productIds:i>=16?[901,902]:[i%2?901:902]})) };
    const repo = createStreamerProductMappingRepository(pool);
    const options = { apply:true, operationId:randomUUID(), expectedHash:manifestHash(manifest) };
    const readState = async () => (await pool.query(`SELECT
      (SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM schedule_streamers s) AS streamers,
      (SELECT jsonb_agg(to_jsonb(r) ORDER BY slot_index) FROM schedule_rooms r) AS rooms,
      (SELECT COALESCE(jsonb_agg(to_jsonb(p) ORDER BY streamer_id,product_id),'[]') FROM schedule_streamer_products p) AS products,
      (SELECT COALESCE(jsonb_agg(to_jsonb(m) ORDER BY operation_id),'[]') FROM schedule_streamer_product_mapping_runs m) AS runs`)).rows[0];
    const history = async () => (await pool.query(`SELECT
      (SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM snapshots s) AS snapshots,
      (SELECT jsonb_agg(to_jsonb(e) ORDER BY id) FROM schedule_entries e) AS entries`)).rows[0];

    await scenario('N-1 upgrade adds empty mapping without source backfill', async () => {
      await withTransaction(pool, async client => { for (const sql of group.migrations) await client.query(sql); });
      const state = await readState();
      assert.equal(state.streamers.length,42); assert.equal(state.streamers.filter(s=>!s.is_active).length,26);
      assert.deepEqual(state.products,[]); assert.ok(state.rooms.every(r=>r.product_id===null));
    });
    const initial = await readState();
    const historical = await history();
    await scenario('default dry-run is read-only and preserves all rows', async () => {
      const result = await repo.run(manifest);
      assert.equal(result.mode,'dry-run'); assert.equal(result.manifestHash,options.expectedHash);
      assert.equal(result.streamerCount,42); assert.equal(result.roomCount,5);
      assert.deepEqual(await readState(), initial);
      const readOnlyProbe = { async connect() {
        const client = await pool.connect();
        return { release:()=>client.release(), async query(sql,params) {
          if (sql.startsWith('SELECT id, name FROM operating_products'))
            await client.query('UPDATE schedule_rooms SET revision=revision+1 WHERE slot_index=1');
          return client.query(sql,params);
        } };
      } };
      await assert.rejects(createStreamerProductMappingRepository(readOnlyProbe).run(manifest), code('25006'));
      assert.deepEqual(await readState(), initial);
    });
    await scenario('revision, missing/new population and changed dictionary reject atomically', async () => {
      for (const mutate of [
        m=>{m.streamers[25].revision++;}, m=>m.streamers.pop(),
        m=>m.streamers.push({...m.streamers[0],id:99999}), m=>{m.products[0].name='已改名';},
        m=>{m.rooms[0].productName='不同原名';},
      ]) {
        const changed=structuredClone(manifest); mutate(changed);
        await assert.rejects(repo.run(changed,{...options,expectedHash:manifestHash(changed)}), code('STREAMER_MAPPING_SOURCE_CHANGED'));
        assert.deepEqual(await readState(),initial);
      }
      await assert.rejects(repo.run(manifest,{...options,expectedHash:'0'.repeat(64)}),code('STREAMER_MAPPING_CONFIRMATION_REQUIRED'));
      await pool.query('INSERT INTO schedule_streamer_products VALUES (90001,901)');
      await assert.rejects(repo.run(manifest,options),code('STREAMER_MAPPING_ALREADY_INITIALIZED'));
      await pool.query('DELETE FROM schedule_streamer_products WHERE streamer_id=90001 AND product_id=901');
      assert.deepEqual(await readState(),initial);
    });
    await scenario('actual mid-transaction SQL failure rolls back all mappings and revisions', async () => {
      await pool.query(`CREATE FUNCTION gate_fail_room() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'gate forced failure'; END $$`);
      await pool.query('CREATE TRIGGER gate_fail_room BEFORE UPDATE ON schedule_rooms FOR EACH ROW EXECUTE FUNCTION gate_fail_room()');
      await assert.rejects(repo.run(manifest,options),code('P0001'));
      await pool.query('DROP TRIGGER gate_fail_room ON schedule_rooms');
      assert.deepEqual(await readState(),initial);
    });
    await scenario('legacy concurrent writer commits before latest source check', async () => {
      const writer=await pool.connect();
      let attempt;
      try {
        await writer.query('BEGIN');
        await writer.query('UPDATE schedule_rooms SET revision=revision+1 WHERE slot_index=1');
        attempt=repo.run(manifest,options).then(value=>({value}),error=>({error}));
        const deadline=Date.now()+2500;
        let blocked=false;
        while(Date.now()<deadline) {
          blocked=(await pool.query(`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database()
            AND pid<>pg_backend_pid() AND wait_event_type='Lock' AND query LIKE 'LOCK TABLE operating_products%') AS blocked`)).rows[0].blocked;
          if(blocked) break;
          await new Promise(resolve=>setImmediate(resolve));
        }
        assert.equal(blocked,true,'must observe the actual database lock wait');
        await writer.query('COMMIT');
        assert.equal((await attempt).error?.code,'STREAMER_MAPPING_SOURCE_CHANGED');
        assert.deepEqual((await readState()).products,[]);
        await pool.query('UPDATE schedule_rooms SET revision=2 WHERE slot_index=1');
      } finally { await writer.query('ROLLBACK'); writer.release(); if(attempt) await attempt; }
    });
    await scenario('eligibility lock timeout fails closed and releases the transaction', async () => {
      const holder=await pool.connect();
      try {
        await holder.query('BEGIN');
        await holder.query('SELECT pg_advisory_xact_lock(hashtext($1),0)',[ELIGIBILITY_LOCK_NAMESPACE]);
        await assert.rejects(repo.run(manifest,options),code('SCHEDULE_ELIGIBILITY_BUSY'));
        assert.deepEqual((await readState()).products,[]);
      } finally { await holder.query('ROLLBACK'); holder.release(); }
    });
    await scenario('concurrent same request commits once, 42 streamers and 5 rooms read back', async () => {
      const responses=await Promise.all([repo.run(manifest,options),repo.run(manifest,options)]);
      assert.equal(responses.filter(r=>r.replayed).length,1);
      const state=await readState();
      assert.equal(state.runs.length,1); assert.equal(state.products.length,68);
      assert.equal(state.streamers.filter(s=>!s.is_active).length,26);
      assert.ok(state.streamers.every(s=>Number(s.revision)===4));
      assert.equal(state.rooms.find(r=>r.slot_index===5).product_id,null);
      for(const row of manifest.streamers) assert.deepEqual(state.products.filter(p=>Number(p.streamer_id)===row.id).map(p=>Number(p.product_id)),row.productIds);
      assert.deepEqual(await history(),historical);
    });
    await scenario('T2a real list/detail/name/ID reads share dictionary identities without N+1', async () => {
      const before = await readState();
      let queries = 0;
      const reader = createScheduleRepository({query(sql, params) { queries++; return pool.query(sql, params); }});
      const streamers = (await reader.listStreamers()).map(serializeStreamer);
      assert.equal(queries, 1, 'one SQL statement for all 42 streamers and their products');
      assert.equal(streamers.length, 42);
      assert.equal(streamers.filter(s => !s.isActive).length, 26, 'archived history still returned');
      for (const expected of manifest.streamers) {
        const actual = streamers.find(s => s.id === expected.id);
        assert.deepEqual(actual.productIds, expected.productIds);
        assert.deepEqual(actual.products, expected.productIds.map(id => manifest.products.find(p => p.id === id)));
        assert.deepEqual(actual.roomIds, expected.roomIds, 'legacy display preserved, not used for product inference');
      }
      const one = streamers.find(s => s.id === 90001);
      assert.deepEqual(serializeStreamer(await reader.getStreamer(90001)), one);
      assert.deepEqual((await reader.findStreamersByIds([90001])).map(serializeStreamer), [one]);
      assert.deepEqual(serializeStreamer(await reader.findStreamerByName(one.name)), one);
      assert.deepEqual((await reader.findStreamersByNames([one.name])).map(serializeStreamer), [one]);
      const beforeRooms = queries;
      const rooms = (await reader.listRooms()).map(serializeRoom);
      assert.equal(queries - beforeRooms, 1, 'one SQL statement for all room products');
      for (const expected of manifest.rooms) {
        const actual = rooms.find(r => r.slotIndex === expected.id);
        assert.equal(actual.productId, expected.productId);
        assert.equal(actual.productName, manifest.products.find(p => p.id === expected.productId)?.name || expected.productName);
        assert.deepEqual(serializeRoom(await reader.findRoomById(expected.id)), actual);
        assert.deepEqual(serializeRoom(await reader.findRoomByName(expected.name)), actual);
      }
      assert.deepEqual(evaluateStreamerProductEligibility({room: rooms[0], streamer: one}), {eligible: true, reasonCode: null});
      assert.equal(evaluateStreamerProductEligibility({room: rooms[1], streamer: one}).reasonCode, 'STREAMER_PRODUCT_MISMATCH');
      assert.equal(evaluateStreamerProductEligibility({room: rooms[4], streamer: one}).reasonCode, 'ROOM_PRODUCT_MISSING');
      assert.equal(evaluateStreamerProductEligibility({room: rooms[0], streamer: streamers.find(s => s.id === 90042)}).reasonCode, 'STREAMER_ARCHIVED');
      assert.deepEqual(await readState(), before);
      assert.deepEqual(await history(), historical);
    });
    await scenario('T2a readiness loads current product evidence without changing historical entries', async () => {
      let queries = 0;
      const client = {query(sql, params) { queries++; return pool.query(sql, params); }};
      const context = await loadScheduleReadinessContext(client, {roomId: 1, from: '2026-09-01', to: '2026-09-02'});
      assert.equal(queries, 4, 'bounded context reads, not one query per entry');
      assert.equal(Number(context.room.product_id), 902);
      assert.equal(context.entries.length, 1);
      assert.equal(Number(context.entries[0].room_product_id), 902);
      assert.deepEqual(context.entries[0].streamer_product_ids.map(Number), [902]);
      assert.equal(context.entries[0].streamer_cooperation_status, 'trialing');
      assert.deepEqual(context.entries[0].streamer_room_ids.map(Number), [1,2,3,4,5]);
      assert.deepEqual(await history(), historical);
    });
    await scenario('T2a unmapped streamer remains unassigned and product rename uses current dictionary', async () => {
      await withTransaction(pool, async client => {
        const reader = createScheduleRepository(client);
        await client.query('SAVEPOINT t2_read_contract');
        await client.query('DELETE FROM schedule_streamer_products WHERE streamer_id=90001');
        const streamer = serializeStreamer(await reader.getStreamer(90001));
        assert.deepEqual(streamer.productIds, []);
        assert.deepEqual(streamer.products, []);
        assert.deepEqual(streamer.roomIds, [1,2,3,4,5]);
        const room = serializeRoom(await reader.findRoomById(1));
        assert.equal(evaluateStreamerProductEligibility({room, streamer}).reasonCode, 'STREAMER_PRODUCT_MISSING');
        await client.query("UPDATE operating_products SET name='Gate字典更名' WHERE id=902");
        assert.equal(serializeRoom(await reader.findRoomById(1)).productName, 'Gate字典更名');
        assert.equal(serializeStreamer(await reader.getStreamer(90003)).products[0].name, 'Gate字典更名');
        await client.query('ROLLBACK TO SAVEPOINT t2_read_contract');
      });
      assert.deepEqual(await history(), historical);
    });
    await scenario('receipt recovery preserves later edits; new IDs cannot reinitialize', async () => {
      await pool.query("UPDATE schedule_streamers SET name='Gate更名', notes='后来备注', revision=revision+1 WHERE id=90001");
      await pool.query('DELETE FROM schedule_streamer_products WHERE streamer_id=90001');
      await pool.query('INSERT INTO schedule_streamer_products VALUES (90001,901)');
      const later=await readState();
      const replay=await repo.run(manifest,options);
      assert.equal(replay.replayed,true); assert.equal(replay.streamerRevisions[0].revision,4);
      assert.deepEqual(await readState(),later);
      assert.equal((await repo.run(manifest,{operationId:options.operationId})).replayed,true);
      const changed=structuredClone(manifest); changed.rooms[4].productId=901;
      await assert.rejects(repo.run(changed,{...options,expectedHash:manifestHash(changed)}),code('STREAMER_MAPPING_REQUEST_CONFLICT'));
      await assert.rejects(repo.run(manifest,{...options,operationId:randomUUID()}),error=>
        ['STREAMER_MAPPING_SOURCE_CHANGED','STREAMER_MAPPING_ALREADY_INITIALIZED'].includes(error.code));
      // Even an updated source manifest cannot turn initialization into a second overwrite.
      const refreshed=structuredClone(manifest);
      refreshed.streamers.forEach(row=>{row.revision=row.id===90001?5:4;if(row.id===90001) row.name='Gate更名';});
      refreshed.rooms.forEach(row=>{row.revision=3;});
      await assert.rejects(repo.run(refreshed,{...options,operationId:randomUUID(),expectedHash:manifestHash(refreshed)}),code('STREAMER_MAPPING_ALREADY_INITIALIZED'));
      assert.deepEqual(await readState(),later);
    });
    await scenario('real FKs, unique relation and one initialization receipt', async () => {
      await assert.rejects(pool.query('INSERT INTO schedule_streamer_products VALUES (90001,901)'),code('23505'));
      await assert.rejects(pool.query('INSERT INTO schedule_streamer_products VALUES (90001,999999)'),code('23503'));
      await assert.rejects(pool.query('INSERT INTO schedule_streamer_products VALUES (999999,901)'),code('23503'));
      await assert.rejects(pool.query('UPDATE schedule_rooms SET product_id=999999 WHERE slot_index=5'),code('23503'));
      await assert.rejects(pool.query('DELETE FROM operating_products WHERE id=901'),code('23503'));
      await assert.rejects(pool.query('DELETE FROM schedule_streamers WHERE id=90042'),code('23503'));
      await assert.rejects(pool.query(`INSERT INTO schedule_streamer_product_mapping_runs SELECT $1,manifest_hash,source_snapshot,result,NOW()
        FROM schedule_streamer_product_mapping_runs`,[randomUUID()]),code('23505'));
    });
    await scenario('full startup migration replay twice preserves applied mapping and later edits', async () => {
      const before=await readState();
      await migrate(pool); await migrate(pool);
      assert.deepEqual(await readState(),before);
      assert.deepEqual(await history(),historical);
    });
    await scenario('T2a existing room save response retains product identity and dictionary label', async () => {
      const reader = createScheduleRepository(pool);
      const before = serializeRoom(await reader.findRoomById(1));
      const saved = serializeRoom(await reader.updateRoom(1, {}));
      assert.equal(saved.productId, before.productId);
      assert.equal(saved.productName, before.productName);
      assert.equal(saved.revision, before.revision + 1);
      const reread = serializeRoom(await reader.findRoomById(1));
      assert.equal(saved.productId, reread.productId);
      assert.equal(saved.productName, reread.productName);
      assert.deepEqual(await history(), historical);
    });
    await verifyStreamerPeriods(pool, scenario);
    await verifyStreamerEligibility(pool, scenario);
  } finally {
    await pool.end();
    await fs.mkdir(path.dirname(output),{recursive:true});
    await fs.writeFile(output,JSON.stringify({scope:'T1/T2 product eligibility plus T3a period and operation storage constraints; synthetic data; frontend verified separately; lifecycle commands, legacy import and HTTP not accepted; no production',results},null,2));
  }
  console.log(`Streamer product mapping PostgreSQL gate passed: ${results.length} scenarios`);
}
if(require.main===module) main().catch(error=>{console.error(error.stack||error.message);process.exitCode=1;});
