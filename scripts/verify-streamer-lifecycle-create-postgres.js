const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Pool } = require('pg');
const { migrate } = require('../src/db/migrate');
const { MIGRATIONS } = require('../src/db/migrations');
const { withTransaction } = require('../src/db/repositories/transaction');
const { createScheduleStreamerRepository } = require('../src/db/repositories/schedule-streamer-repository');
const { ELIGIBILITY_LOCK_NAMESPACE } = require('../src/db/repositories/schedule-eligibility-repository');
const { assertGateConnectionString } = require('./postgres-gate-harness');
const { seedHistoricalSnapshotsFixture } = require('./verify-wave-0-postgres-gate');
const { verifyStreamerTransitions } = require('./verify-streamer-transitions-postgres');
const { verifyStreamerEnd } = require('./verify-streamer-end-postgres');
const { verifyStreamerUndo } = require('./verify-streamer-undo-postgres');
const { verifyStreamerHistory } = require('./verify-streamer-history-postgres');
const { verifyStreamerLifecycleApi } = require('./verify-streamer-lifecycle-api-postgres');
const { verifyStreamerDetail } = require('./verify-streamer-detail-postgres');
const { verifyStreamerWorkload } = require('./verify-streamer-workload-postgres');
const { verifyStreamerHistoryBrowser } = require('./verify-streamer-history-browser');

const code = expected => error => error.code === expected;
const tables = ['schedule_streamers','schedule_streamer_products','schedule_streamer_aliases',
  'schedule_streamer_cooperation_periods','schedule_streamer_stage_periods','schedule_streamer_lifecycle_operations'];

async function main() {
  const pool=new Pool({connectionString:assertGateConnectionString(process.env.POSTGRES_GATE_URL),
    max:6,statement_timeout:15000,connectionTimeoutMillis:5000,application_name:'streamer_create_gate'});
  const results=[];
  const output=path.resolve(`.runtime/streamer-lifecycle-create-${randomUUID()}.json`);
  const scenario=async (name,run)=>{
    const start=Date.now();
    try {await run(); results.push({name,status:'passed',elapsedMs:Date.now()-start}); console.log(`PASS ${name}`);}
    catch(error){results.push({name,status:'failed',code:error.code});throw error;}
  };
  const state=async()=>Promise.all(tables.map(async table=>(await pool.query(
    `SELECT to_jsonb(t) AS value FROM ${table} t ORDER BY to_jsonb(t)::text`)).rows));
  const input=(name,overrides={})=>({name,stage:'trialing',startDate:'2026-09-23',
    productIds:[902,901],notes:'创建备注',requestId:randomUUID(),...overrides});
  const repo=createScheduleStreamerRepository(pool);
  let created, original;
  try {
    assert.equal((await pool.query("SELECT tablename FROM pg_tables WHERE schemaname='public'")).rowCount,0);
    await seedHistoricalSnapshotsFixture(pool);
    await migrate(pool);
    await pool.query("INSERT INTO operating_products(id,name) VALUES (901,'Gate水泵'),(902,'Gate吹风机')");
    await scenario('create commits identity, alias, products, periods and receipt together without room binding',async()=>{
      original=input('Gate新主播');
      created=await repo.createStreamerWithLifecycle(original);
      assert.deepEqual(created.streamer.room_ids,[]);
      assert.deepEqual(created.streamer.room_names,[]);
      assert.equal(created.streamer.started_on,'2026-09-23');
      assert.equal(created.streamer.trial_started_on,'2026-09-23');
      assert.equal(created.streamer.cooperation_status,'trialing');
      assert.deepEqual(created.streamer.products.map(p=>Number(p.id)),[901,902]);
      assert.equal(created.cooperationPeriods.length,1); assert.equal(created.stagePeriods.length,1);
      assert.equal(created.operation.resultRevision,1); assert.equal(created.operation.replayed,false);
      const receipt=(await pool.query('SELECT * FROM schedule_streamer_lifecycle_operations WHERE operation_id=$1',[original.requestId])).rows[0];
      assert.equal(receipt.before_revision,'0'); assert.equal(receipt.after_revision,'1');
      assert.deepEqual(receipt.result,created); assert.equal(receipt.before_state,null);
      assert.equal((await repo.getStreamer(created.streamer.id)).name,original.name);
    });
    await scenario('equivalent retry returns exact receipt; different payload cannot reuse request ID',async()=>{
      const before=await state();
      const replay=await repo.createStreamerWithLifecycle({...original,name:' Gate新主播 ',productIds:['901','902']});
      assert.deepEqual(replay,{...created,operation:{...created.operation,replayed:true}});
      for(const change of [{name:'不同名字'},{stage:'part_time'},{startDate:'2026-09-24'},
        {productIds:[901]},{notes:'不同原因'}]) {
        await assert.rejects(repo.createStreamerWithLifecycle({...original,...change}),code('STREAMER_REQUEST_CONFLICT'));
      }
      assert.deepEqual(await state(),before);
    });
    await scenario('explicit full-time and part-time preserve initial stage without fabricated trial dates',async()=>{
      for(const stage of ['full_time','part_time']) {
        const result=await repo.createStreamerWithLifecycle(input(`Gate-${stage}`,{stage}));
        assert.equal(result.streamer.cooperation_status,stage);
        assert.equal(result.streamer.trial_started_on,null);
        assert.equal(result.stagePeriods[0].stage,stage);
      }
    });
    await scenario('two actual connections wait on eligibility lock then share one committed creation',async()=>{
      const holder=await pool.connect();
      let first,second;
      try {
        await holder.query('BEGIN');
        await holder.query('SELECT pg_advisory_xact_lock(hashtext($1),0)',[ELIGIBILITY_LOCK_NAMESPACE]);
        const command=input('Gate并发同请求');
        first=repo.createStreamerWithLifecycle(command);
        second=repo.createStreamerWithLifecycle(command);
        // Observe actual blocked backends rather than assuming Promise.all forced concurrency.
        const deadline=Date.now()+2000;
        let blocked=0;
        while(Date.now()<deadline) {
          blocked=Number((await pool.query(`SELECT count(*) AS n FROM pg_stat_activity
            WHERE application_name='streamer_create_gate' AND wait_event='advisory'`)).rows[0].n);
          if(blocked>=2)break;
          await new Promise(resolve=>setTimeout(resolve,20));
        }
        assert.equal(blocked,2);
        await holder.query('COMMIT');
        const saved=await Promise.all([first,second]);
        assert.equal(saved[0].streamer.id,saved[1].streamer.id);
        assert.deepEqual(saved.map(x=>x.operation.replayed).sort(),[false,true]);
        assert.equal((await pool.query('SELECT count(*)::int AS n FROM schedule_streamers WHERE name=$1',[command.name])).rows[0].n,1);
      } finally {
        await holder.query('ROLLBACK'); holder.release();
        await Promise.allSettled([first,second].filter(Boolean));
      }
    });
    await scenario('different requests for same normalized identity create only one profile',async()=>{
      const both=await Promise.allSettled([repo.createStreamerWithLifecycle(input('GateSameName')),
        repo.createStreamerWithLifecycle(input(' gatesamename '))]);
      assert.equal(both.filter(x=>x.status==='fulfilled').length,1);
      assert.equal(both.find(x=>x.status==='rejected').reason.code,'STREAMER_NAME_CONFLICT');
    });
    await scenario('current and archived alias owners both protect identity; missing products do not half-create',async()=>{
      const before=await state();
      await assert.rejects(repo.createStreamerWithLifecycle(input(original.name)),code('STREAMER_NAME_CONFLICT'));
      await assert.rejects(repo.createStreamerWithLifecycle(input('Gate无效品',{productIds:[999999]})),code('SCHEDULE_PRODUCT_CONFLICT'));
      assert.deepEqual(await state(),before);
      const archived=await repo.createStreamerWithLifecycle(input('Gate旧名'));
      await pool.query("UPDATE schedule_streamers SET name='Gate已归档名',is_active=FALSE,revision=revision+1 WHERE id=$1",[archived.streamer.id]);
      const archivedState=await state();
      await assert.rejects(repo.createStreamerWithLifecycle(input(' gate旧名 ')),code('STREAMER_NAME_CONFLICT'));
      assert.deepEqual(await state(),archivedState);
    });
    await scenario('real failure at final receipt insert rolls back all earlier writes; same request can retry',async()=>{
      const command=input('Gate故障回滚');
      await pool.query(`CREATE FUNCTION gate_reject_create_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN IF NEW.request_payload->>'name'='Gate故障回滚' THEN RAISE EXCEPTION 'gate injected receipt failure'; END IF;
        RETURN NEW; END $$`);
      await pool.query(`CREATE TRIGGER gate_reject_create_receipt BEFORE INSERT ON schedule_streamer_lifecycle_operations
        FOR EACH ROW EXECUTE FUNCTION gate_reject_create_receipt()`);
      const before=await state();
      try {
        await assert.rejects(repo.createStreamerWithLifecycle(command),code('P0001'));
        assert.deepEqual(await state(),before);
      } finally {
        await pool.query('DROP TRIGGER gate_reject_create_receipt ON schedule_streamer_lifecycle_operations');
        await pool.query('DROP FUNCTION gate_reject_create_receipt()');
      }
      assert.equal((await repo.createStreamerWithLifecycle(command)).operation.replayed,false);
    });
    await scenario('lost response replay never overwrites later name, notes, products or revision',async()=>{
      await pool.query("UPDATE schedule_streamers SET name='Gate后来姓名',notes='后来备注',revision=revision+1 WHERE id=$1",[created.streamer.id]);
      await pool.query('DELETE FROM schedule_streamer_products WHERE streamer_id=$1 AND product_id=902',[created.streamer.id]);
      const before=await state();
      const replay=await repo.createStreamerWithLifecycle(original);
      assert.equal(replay.streamer.name,'Gate新主播');
      assert.equal(replay.operation.resultRevision,1); assert.equal(replay.operation.replayed,true);
      assert.deepEqual(await state(),before);
      assert.equal((await repo.getStreamer(created.streamer.id)).name,'Gate后来姓名');
    });
    await scenario('same request ID from another lifecycle action cannot be replayed as create',async()=>{
      const command=input('Gate异动作');
      await pool.query(`INSERT INTO schedule_streamer_lifecycle_operations
        (operation_id,streamer_id,action,request_payload,before_revision,after_revision,before_state,after_state,result)
        VALUES ($1,$2,'correct_history','{"action":"correct_history"}',9,10,'{}','{}','{}')`,[command.requestId,created.streamer.id]);
      const before=await state();
      await assert.rejects(repo.createStreamerWithLifecycle(command),code('STREAMER_REQUEST_CONFLICT'));
      assert.deepEqual(await state(),before);
    });
    await scenario('full startup replay twice preserves intentional empty rooms, products, current profile and periods',async()=>{
      const before=await state();
      await migrate(pool); await migrate(pool);
      const after=await state();
      // Old alias backfill may append a current name after synthetic direct-SQL renames;
      // it cannot remove historical aliases or alter the actual profile/periods/receipt.
      for(const index of [0,1,3,4,5])assert.deepEqual(after[index],before[index]);
      for(const row of before[2])assert.ok(after[2].some(x=>x.value.id===row.value.id));
      assert.deepEqual((await repo.getStreamer(created.streamer.id)).room_ids,[]);
    });
    await scenario('legacy unresolved room names still stop migration and rollback; invalid room arrays stay rejected',async()=>{
      const before=await state();
      await assert.rejects(withTransaction(pool,async client=>{
        await client.query(`INSERT INTO schedule_streamers(name,room_names) VALUES ('Gate未解析旧档案','["不存在的旧直播间"]')`);
        for(const sql of MIGRATIONS)await client.query(sql);
      }),error=>error.message.includes('unresolved room mappings'));
      assert.deepEqual(await state(),before);
      for(const rooms of [[6],[1,1],[null]]) {
        await assert.rejects(pool.query('INSERT INTO schedule_streamers(name,room_ids) VALUES ($1,$2)',
          ['Gate非法房间',rooms]),code('23514'));
      }
    });
    await verifyStreamerTransitions(pool,scenario);
    await verifyStreamerEnd(pool,scenario);
    await verifyStreamerUndo(pool,scenario);
    await verifyStreamerHistory(pool,scenario);
    await verifyStreamerLifecycleApi(pool,scenario);
    await verifyStreamerDetail(pool,scenario);
    await verifyStreamerWorkload(pool,scenario);
    await verifyStreamerHistoryBrowser(pool,scenario);
  } finally {
    await pool.end();
    await fs.mkdir(path.dirname(output),{recursive:true});
    await fs.writeFile(output,JSON.stringify({scope:'Lifecycle commands, detail, workload and real history UI on isolated PostgreSQL; legacy N-1 import has its own gate; no production acceptance',results},null,2));
  }
  console.log(`Streamer lifecycle create PostgreSQL gate passed: ${results.length} scenarios`);
}
if(require.main===module)main().catch(error=>{console.error(error.stack||error.message);process.exitCode=1;});
