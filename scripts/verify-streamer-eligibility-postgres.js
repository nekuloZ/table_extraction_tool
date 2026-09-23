// Runs only inside the fresh database created by verify-streamer-lifecycle-postgres.
const assert = require("node:assert/strict");
const { createScheduleRepository } = require("../src/db/repositories/schedule-repository");
const { createScheduleService } = require("../src/services/schedule-service");
const { withScheduleEligibility } = require("../src/db/repositories/schedule-eligibility-repository");
const { createScheduleReadinessRepository } = require("../src/db/repositories/schedule-readiness-repository");
const { evaluateScheduleReadiness } = require("../src/services/schedule-readiness");

const code = value => error => error.code === value;
const outcome = promise => promise.then(value => ({value}), error => ({error}));
function deferred() {
  let resolve;
  const promise = new Promise(r => {resolve = r;});
  return {promise, resolve};
}
function observedPool(pool, pauseAfterLock = false) {
  const connected = deferred(), acquired = deferred(), resume = deferred();
  return {connected, acquired, resume, pool: {
    async connect() {
      const client = await pool.connect();
      connected.resolve(client.processID);
      let paused = false;
      return {release: () => client.release(), async query(sql, params) {
        const result = await client.query(sql, params);
        if (!paused && sql.includes("pg_advisory_xact_lock") && params?.[0] === "schedule-streamer-product-eligibility") {
          paused = true; acquired.resolve(client.processID);
          if (pauseAfterLock) await resume.promise;
        }
        return result;
      }};
    },
  }};
}
async function waitBlocked(pool, pid) {
  const end = Date.now() + 2200;
  while (Date.now() < end) {
    const {rows} = await pool.query("SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1", [pid]);
    if (rows[0]?.wait_event_type === "Lock") return;
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.fail("expected real PostgreSQL lock wait");
}

async function verifyStreamerEligibility(pool, scenario) {
  const repo = createScheduleRepository(pool);
  // Explicitly confirm this synthetic fixture through the real history command.
  // Upgrade already supplies the unverified segment; never insert a second open one.
  const legacy=await repo.getStreamerLifecycleDetail(90002);
  assert.equal(legacy.cooperationPeriods.length,1);
  assert.equal(legacy.cooperationPeriods[0].legacyUnverified,true);
  const cooperationId=legacy.cooperationPeriods[0].id;
  await repo.transitionStreamerLifecycle(90002,{action:'correct_history',
    requestId:require('node:crypto').randomUUID(),expectedRevision:Number(legacy.streamer.revision),
    reason:'Gate明确核实测试期间',cooperationId,
    cooperationChanges:{startDate:'2026-08-01',legacyUnverified:false},
    stageChanges:[{stagePeriodId:legacy.stagePeriods[0].id,
      changes:{startDate:'2026-08-01',legacyUnverified:false}}]});
  let lastArchiveId;
  const requestId=()=>require("node:crypto").randomUUID();
  const archiveForFixture=async (repository,revision)=>{
    const result=await repository.archiveStreamer(90002,{expectedRevision:revision,requestId:requestId(),
      reason:"Gate结束已知测试合作",cooperationId,endDate:"2099-08-31",endType:"cooperation_ended"});
    lastArchiveId=result.operation.operationId;
    return result;
  };
  const restoreForFixture=revision=>repo.restoreStreamer(90002,{action:"undo_archive",expectedRevision:revision,
    requestId:requestId(),reason:"Gate撤销测试归档",targetOperationId:lastArchiveId});
  const entry = overrides => ({roomId:2, roomName:"Gate房间2", roomNameSnapshot:"Gate房间2",
    streamerId:90002, hostNameSnapshot:"Gate主播2", hostNames:["Gate主播2"],
    scheduleDate:"2099-09-01", startMinute:600, endMinute:660, ...overrides});
  const create = (repository, value) => repository.executeScheduleMutation({entries:[value]}, commands=>commands.createEntry(value));
  const count = async () => Number((await pool.query("SELECT COUNT(*) FROM schedule_entries")).rows[0].count);
  const changeProducts = async (id, productIds) => {
    const row = await repo.getStreamer(id);
    return repo.updateStreamer(id, {name:row.name,roomIds:row.room_ids,
      cooperationStatus:row.cooperation_status,startedOn:row.started_on,
      trialStartedOn:row.trial_started_on,notes:row.notes,isActive:row.is_active,productIds},
      Number(row.revision));
  };
  const changeRoom = async (roomId, productId) => {
    const row = await repo.findRoomById(roomId);
    return repo.updateRoom(roomId,{productId,expectedRevision:Number(row.revision)});
  };
  let saved;
  await scenario("T2b atomic writes use current products, stable identity, and rollback whole batch", async () => {
    saved = await create(repo, entry());
    assert.equal(Number(saved.streamer_id),90002);
    const before = await count();
    for(const value of [entry({roomId:1}),entry({roomId:5}),entry({streamerId:90042}),
      entry({streamerId:null}),entry({roomId:99})]) {
      await assert.rejects(create(repo,value),code("SCHEDULE_PRODUCT_CONFLICT"));
    }
    await assert.rejects(repo.executeScheduleMutation({entries:[entry({scheduleDate:"2099-09-02"}),entry({roomId:5})]},
      async commands => {
        await commands.createEntry(entry({scheduleDate:"2099-09-02"}));
        await commands.createEntry(entry({roomId:5}));
      }),code("SCHEDULE_PRODUCT_CONFLICT"));
    assert.equal(await count(),before);
    await assert.rejects(repo.executeScheduleMutation({entries:[entry({roomId:1})],entryIds:[Number(saved.id)]},
      commands=>commands.updateEntry(saved.id,entry({roomId:1}),Number(saved.revision))),code("SCHEDULE_PRODUCT_CONFLICT"));
    assert.equal(Number((await repo.getEntry(saved.id)).room_id),2);
  });
  await scenario("T2b configuration changes block only new future conflicts on both sides", async () => {
    await assert.rejects(changeProducts(90002,[902]),code("SCHEDULE_PRODUCT_CONFLICT"));
    await assert.rejects(changeRoom(2,902),code("SCHEDULE_PRODUCT_CONFLICT"));
    await assert.rejects(changeRoom(2,null),code("SCHEDULE_PRODUCT_CONFLICT"));
    await changeProducts(90002,[901,902]);
    await changeRoom(2,902);
    await changeRoom(2,901);
    await changeProducts(90002,[901]);
    await assert.rejects(changeProducts(90002,[999999]),code("SCHEDULE_PRODUCT_CONFLICT"));
    await assert.rejects(changeProducts(90002,[]),code("STREAMER_INPUT_INVALID"));
    await assert.rejects(repo.updateRoom(2,{productId:902,expectedRevision:1}),code("REVISION_CONFLICT"));
    await assert.rejects(repo.updateRoom(2,{productName:"按文字改错品"}),code("STREAMER_INPUT_INVALID"));
  });
  await scenario("T2b archive keeps future rows; unchanged references retained but moving is revalidated", async () => {
    const before = await repo.getStreamer(90002);
    const archived = await archiveForFixture(repo,Number(before.revision));
    assert.ok(archived.affectedEntries.some(row=>Number(row.id)===Number(saved.id)));
    assert.ok(await repo.getEntry(saved.id), "archive must not delete future schedules");
    const updated = await repo.executeScheduleMutation({entries:[entry()],entryIds:[Number(saved.id)]},
      commands=>commands.updateEntry(saved.id,entry({notes:"保留原班次"}),Number(saved.revision)));
    saved=updated;
    assert.equal(updated.notes,"保留原班次");
    await assert.rejects(repo.executeScheduleMutation({entries:[entry({startMinute:601})],entryIds:[Number(saved.id)]},
      commands=>commands.updateEntry(saved.id,entry({startMinute:601}),Number(saved.revision))),code("SCHEDULE_PRODUCT_CONFLICT"));
    // Already invalid because archived: changing products must not fabricate a NEW conflict.
    await changeProducts(90002,[902]); await changeProducts(90002,[901]);
    const current = await repo.getStreamer(90002);
    await restoreForFixture(Number(current.revision));
  });
  await scenario("T2b actual service create/import/batch/copy reach the same guarded commands", async () => {
    const service=createScheduleService({repository:repo, now:()=>new Date("2098-01-01T00:00:00Z")});
    const created=await service.create({...entry({scheduleDate:"2099-09-03"}),accountName:""});
    assert.equal(created.streamerId,90002);
    const copied=await service.copyDay({sourceDate:"2099-09-03",targetDate:"2099-09-04"});
    assert.equal(copied.count,1);
    assert.equal(copied.entries[0].streamerId,90002);
    const imported=await service.importGroups([{scheduleDate:"2099-09-11",roomName:"Gate房间2",
      entries:[entry({scheduleDate:"2099-09-11"})]}]);
    assert.equal(imported[0].count,1);
    const batch=await service.applyOperations({creates:[entry({scheduleDate:"2099-09-12"})]});
    assert.equal(batch.created[0].streamerId,90002);
    const before=await count();
    await assert.rejects(service.create({...entry({roomId:5,roomName:"Gate房间5",scheduleDate:"2099-09-05"}),accountName:""}),code("SCHEDULE_PRODUCT_CONFLICT"));
    await assert.rejects(service.applyOperations({creates:[entry({scheduleDate:"2099-09-13"}),
      entry({roomId:5,roomName:"Gate房间5",scheduleDate:"2099-09-14"})]}),code("SCHEDULE_PRODUCT_CONFLICT"));
    await assert.rejects(service.importGroups([
      {scheduleDate:"2099-09-11",roomName:"Gate房间2",entries:[entry({startMinute:720,endMinute:780})]},
      {scheduleDate:"2099-09-15",roomName:"Gate房间5",entries:[entry({roomId:5})]},
    ]),code("SCHEDULE_PRODUCT_CONFLICT"));
    assert.equal(await count(),before);
    const retained=await repo.listEntries("2099-09-11");
    assert.equal(retained[0].start_minute,600,"failed import must restore replaced original rows");
  });
  await scenario("T2b configuration wins: waiting schedule re-reads archived state", async () => {
    const config=observedPool(pool,true), schedule=observedPool(pool);
    const current=await repo.getStreamer(90002);
    const first=outcome(archiveForFixture(createScheduleRepository(config.pool),Number(current.revision)));
    let second;
    try {
      await config.acquired.promise;
      second=outcome(create(createScheduleRepository(schedule.pool),entry({scheduleDate:"2099-09-06"})));
      await waitBlocked(pool,await schedule.connected.promise);
      config.resume.resolve();
      assert.ok((await first).value);
      assert.equal((await second).error?.code,"SCHEDULE_PRODUCT_CONFLICT");
    } finally {
      config.resume.resolve(); await first; if(second) await second;
      const latest=await repo.getStreamer(90002); await restoreForFixture(Number(latest.revision));
    }
  });
  await scenario("T2b schedule wins: configuration sees newly committed future row", async () => {
    // Use an otherwise unused matching streamer so this conflict proves a NEW committed row was seen.
    const schedule=observedPool(pool,true), config=observedPool(pool);
    const value=entry({streamerId:90004,hostNameSnapshot:"Gate主播4",hostNames:["Gate主播4"],scheduleDate:"2099-09-07"});
    const first=outcome(create(createScheduleRepository(schedule.pool),value));
    let second;
    try {
      await schedule.acquired.promise;
      const current=await repo.getStreamer(90004);
      second=outcome(createScheduleRepository(config.pool).updateStreamer(90004,{
        name:current.name,roomIds:current.room_ids,cooperationStatus:current.cooperation_status,isActive:true,productIds:[902]},
        Number(current.revision)));
      await waitBlocked(pool,await config.connected.promise);
      schedule.resume.resolve();
      assert.ok((await first).value);
      assert.equal((await second).error?.code,"SCHEDULE_PRODUCT_CONFLICT");
    } finally {schedule.resume.resolve();await first;if(second)await second;}
  });
  await scenario("T2b two schedules share the gate, configuration waits for both", async () => {
    const left=observedPool(pool,true),right=observedPool(pool,true),config=observedPool(pool);
    const a=outcome(create(createScheduleRepository(left.pool),entry({scheduleDate:"2099-09-08"})));
    const b=outcome(create(createScheduleRepository(right.pool),entry({scheduleDate:"2099-09-09"})));
    let c;
    try {
      await Promise.all([left.acquired.promise,right.acquired.promise]);
      const room=await repo.findRoomById(5);
      c=outcome(createScheduleRepository(config.pool).updateRoom(5,{productId:901,expectedRevision:Number(room.revision)}));
      const pid=await config.connected.promise;
      await waitBlocked(pool,pid);
      left.resume.resolve(); assert.ok((await a).value);
      await waitBlocked(pool,pid);
      right.resume.resolve();assert.ok((await b).value);assert.ok((await c).value);
    } finally {left.resume.resolve();right.resume.resolve();await a;await b;if(c)await c;}
    await changeRoom(5,null);
  });
  await scenario("T2b real lock timeout rolls back without schedule insertion", async () => {
    const acquired=deferred(),resume=deferred();
    const held=withScheduleEligibility(pool,"exclusive",async()=>{acquired.resolve();await resume.promise;});
    try {
      await acquired.promise;const before=await count();
      await assert.rejects(create(repo,entry({scheduleDate:"2099-09-10"})),code("SCHEDULE_ELIGIBILITY_BUSY"));
      assert.equal(await count(),before);
    } finally {resume.resolve();await held;}
  });

  await scenario("T2b compatibility create/update/correction preserve IDs, revisions and audit", async () => {
    const input=entry({scheduleDate:"2100-01-01",source:"import",hostNameSnapshot:"旧快照"});
    const created=await repo.createEntry(input);
    assert.equal(Number(created.streamer_id),90002);
    assert.equal(created.host_name_snapshot,"旧快照");
    await assert.rejects(repo.createEntry({...input,roomId:5}),code("SCHEDULE_PRODUCT_CONFLICT"));
    await assert.rejects(repo.createEntry({...input,streamerId:null}),code("SCHEDULE_PRODUCT_CONFLICT"));
    const updated=await repo.updateEntry(created.id,{...input,notes:"兼容更新"});
    assert.equal(updated.source,"import");
    assert.equal(Number(updated.revision),Number(created.revision)+1);
    assert.equal(await repo.updateEntry(created.id,input,Number(created.revision)),null);
    await assert.rejects(repo.updateEntry(created.id,{...input,roomId:5}),code("SCHEDULE_PRODUCT_CONFLICT"));
    await assert.rejects(repo.correctEntry(created.id,{entry:input,revision:Number(created.revision),reason:"旧版本"}),code("REVISION_CONFLICT"));
    const auditBefore=Number((await pool.query("SELECT COUNT(*) FROM schedule_entry_corrections")).rows[0].count);
    await assert.rejects(repo.correctEntry(created.id,{entry:{...input,roomId:5},revision:Number(updated.revision),reason:"错品"}),code("SCHEDULE_PRODUCT_CONFLICT"));
    assert.equal(Number((await pool.query("SELECT COUNT(*) FROM schedule_entry_corrections")).rows[0].count),auditBefore);
    const corrected=await repo.correctEntry(created.id,{
      entry:{...input,startMinute:620,notes:"更正"},revision:Number(updated.revision),reason:"核对时间",
      snapshot:{date:input.scheduleDate,startMinute:0,endMinute:1440,handoffMinute:720,earlyOperator:"甲",lateOperator:"乙"},
    });
    assert.equal(Number(corrected.entry.streamer_id),90002);
    assert.equal(corrected.entry.start_minute,620);
    assert.equal(corrected.correction.reason,"核对时间");
    assert.equal(Number(corrected.correction.base_revision),Number(updated.revision));
    assert.equal((await pool.query("SELECT early_operator FROM control_shift_snapshots WHERE schedule_date=$1",[input.scheduleDate])).rows[0].early_operator,"甲");
  });
  await scenario("T2b compatibility batch rejects stale/invalid writes and restores prior deletes", async () => {
    const input=entry({scheduleDate:"2100-01-02"});
    const existing=await repo.createEntry(input);
    const before=await repo.getEntry(existing.id);
    await assert.rejects(repo.applyOperations({
      deletes:[{id:existing.id,revision:Number(existing.revision)}],
      creates:[entry({scheduleDate:"2100-01-03"}),entry({roomId:5,scheduleDate:"2100-01-04"})],
    }),code("SCHEDULE_PRODUCT_CONFLICT"));
    assert.deepEqual(await repo.getEntry(existing.id),before);
    assert.equal((await repo.listEntries("2100-01-03")).length,0);
    await assert.rejects(repo.applyOperations({updates:[{...input,id:existing.id,revision:99999}]}),code("REVISION_CONFLICT"));
    const result=await repo.applyOperations({
      updates:[{...input,id:existing.id,revision:Number(existing.revision),notes:"批量更新"}],
      creates:[entry({scheduleDate:"2100-01-03"})],
    });
    assert.equal(result.updated[0].notes,"批量更新");
    assert.equal(Number(result.created[0].streamer_id),90002);
    assert.deepEqual(result.deleted,[]);
  });
  await scenario("T2b compatibility imports share atomic qualification and preserve old response shapes", async () => {
    const group={scheduleDate:"2100-01-05",roomId:2,roomName:"Gate房间2",entries:[entry()]};
    const rows=await repo.replaceGroup(group);
    assert.equal(rows[0].source,"import");
    assert.equal(Number(rows[0].streamer_id),90002);
    const before=await repo.getEntry(rows[0].id);
    await assert.rejects(repo.replaceGroups([group,{...group,roomId:5,roomName:"Gate房间5"}]),code("SCHEDULE_PRODUCT_CONFLICT"));
    assert.deepEqual(await repo.getEntry(rows[0].id),before);
    const result=await repo.replaceGroups([{...group,scheduleDate:"2100-01-06"}]);
    assert.equal(result[0].roomName,group.roomName);
    assert.equal(result[0].scheduleDate,"2100-01-06");
    assert.equal(Number(result[0].rows[0].streamer_id),90002);
  });
  await scenario("T2b compatibility day/week copy retains source identity and rolls back invalid replacement", async () => {
    const input=entry({scheduleDate:"2100-02-01",hostNameSnapshot:"复制快照",notes:"来源备注"});
    const source=await repo.createEntry(input);
    const target=await repo.createEntry(entry({scheduleDate:"2100-02-02",notes:"保留目标"}));
    assert.deepEqual(await repo.copyDay("2100-02-20","2100-02-02"),[]);
    assert.ok(await repo.getEntry(target.id));
    const current=await repo.getStreamer(90002);
    await archiveForFixture(repo,Number(current.revision));
    try {
      await assert.rejects(repo.copyDay("2100-02-01","2100-02-02"),code("SCHEDULE_PRODUCT_CONFLICT"));
      await assert.rejects(repo.copyWeek("2100-02-01","2100-02-08"),code("SCHEDULE_PRODUCT_CONFLICT"));
      assert.ok(await repo.getEntry(target.id));
      assert.equal((await repo.listEntries("2100-02-08")).length,0);
    } finally {
      const latest=await repo.getStreamer(90002);await restoreForFixture(Number(latest.revision));
    }
    const copied=await repo.copyDay("2100-02-01","2100-02-02");
    assert.equal(copied.length,1);
    for(const field of ["streamer_id","host_name_snapshot","host_names","account_id","operator_name","notes"]) {
      assert.deepEqual(copied[0][field],source[field],field);
    }
    assert.equal(copied[0].source,"manual");
    assert.equal(await repo.getEntry(target.id),null);
    const week=await repo.copyWeek("2100-02-01","2100-02-08");
    assert.equal(week.length,2);
    assert.ok(week.every(row=>Number(row.streamer_id)===90002));
    const unchanged=await repo.listEntries("2100-02-08");
    assert.deepEqual(await repo.copyWeek("2100-03-01","2100-02-08"),[]);
    assert.deepEqual(await repo.listEntries("2100-02-08"),unchanged);
  });
  await scenario("T2b compatibility deletion retains actual data sheets, including batch delete", async () => {
    for(const batch of [false,true]) {
      const date=batch?"2100-04-02":"2100-04-01";
      const saved=await repo.createEntry(entry({scheduleDate:date}));
      const sheet=(await pool.query(`INSERT INTO live_data_sheets
        (schedule_entry_id,business_date,room_id,room_name,room_name_snapshot,host_name,account_name,
         start_minute,end_minute,raw_metrics)
        VALUES ($1,$2,2,'Gate房间2','Gate房间2','Gate主播2','',600,660,'{"gmv":123}')
        RETURNING *`,[saved.id,date])).rows[0];
      const removed=batch
        ?(await repo.applyOperations({deletes:[{id:saved.id,revision:Number(saved.revision)}]})).deleted[0]
        :await repo.deleteEntry(saved.id);
      assert.equal(removed.id,saved.id);
      const retained=(await pool.query("SELECT * FROM live_data_sheets WHERE id=$1",[sheet.id])).rows[0];
      assert.deepEqual(retained,{...sheet,schedule_entry_id:null});
    }
  });
  await scenario("T2b compatibility copy waits for configuration then checks latest archive", async () => {
    const config=observedPool(pool,true),copy=observedPool(pool);
    const current=await repo.getStreamer(90002);
    const first=outcome(archiveForFixture(createScheduleRepository(config.pool),Number(current.revision)));
    let second;
    try {
      await config.acquired.promise;
      second=outcome(createScheduleRepository(copy.pool).copyDay("2100-02-01","2100-05-01"));
      await waitBlocked(pool,await copy.connected.promise);
      config.resume.resolve();assert.ok((await first).value);
      assert.equal((await second).error?.code,"SCHEDULE_PRODUCT_CONFLICT");
      assert.equal((await repo.listEntries("2100-05-01")).length,0);
    } finally {
      config.resume.resolve();await first;if(second)await second;
      const latest=await repo.getStreamer(90002);await restoreForFixture(Number(latest.revision));
    }
  });
  await scenario("T2c real readiness reads current product qualification and archive state", async () => {
    const input=entry({scheduleDate:"2101-09-23",accountName:"核验账号"});
    const saved=await repo.createEntry(input);
    const readiness=createScheduleReadinessRepository(pool);
    const query={roomId:2,from:"2101-09-23",to:"2101-09-24"};
    const evaluate=async()=>evaluateScheduleReadiness({
      ...query,...await readiness.loadContext(query),now:new Date("2098-01-01T00:00:00Z"),
      requireRoomTarget:false,
    });
    const before=await repo.getEntry(saved.id);
    const context=await readiness.loadContext(query);
    assert.equal(Number(context.room.product_id),901);
    assert.deepEqual(context.entries[0].streamer_product_ids.map(Number),[901]);
    assert.equal((await evaluate()).isReady,true);
    const current=await repo.getStreamer(90002);
    await archiveForFixture(repo,Number(current.revision));
    try {
      const result=await evaluate();
      assert.deepEqual(result.issues.map(issue=>issue.ruleCode),["STREAMER_ARCHIVED"]);
      assert.equal(Number(result.issues[0].entryId),Number(saved.id));
      assert.deepEqual(await repo.getEntry(saved.id),before,"readiness and archive must retain the schedule");
    } finally {
      const latest=await repo.getStreamer(90002);
      await restoreForFixture(Number(latest.revision));
    }
    assert.equal((await evaluate()).isReady,true,"refresh observes current qualification");
  });
}
module.exports={verifyStreamerEligibility};
