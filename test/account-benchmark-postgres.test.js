const test = require("node:test");
const assert = require("node:assert/strict");
const { Pool } = require("pg");
const request = require("supertest");
const { migrate } = require("../src/db/migrate");
const { assertGateConnectionString } = require("../scripts/postgres-gate-harness");
const { createApp } = require("../src/app");
const { createAccountBenchmarkRepository } = require("../src/db/repositories/account-benchmark-repository");
const { createAccountBenchmarkService } = require("../src/services/account-benchmark-service");
const { createAccountBenchmarkRouter } = require("../src/routes/account-benchmark");
const fixture = require("./fixtures/account-benchmark/water-pump.json");

const scope = { productId:1, ownAccountId:7, competitorTargetIds:"7", startDate:"2026-09-09", endDate:"2026-09-15" };
function apiFor(pool, now) {
  return request(createApp({ accountBenchmarkRouter:createAccountBenchmarkRouter({
    service:createAccountBenchmarkService({ repository:createAccountBenchmarkRepository({pool}), now }),
  }) }));
}
function observePool(pool, afterQuery = async () => {}) {
  const statements = [];
  let released = 0;
  return { statements, get released() { return released; },
    async connect() {
      const client = await pool.connect();
      return {
        async query(sql, params) {
          statements.push({sql, params});
          const result = await client.query(sql, params);
          await afterQuery(sql, result, client);
          return result;
        },
        release() { released++; client.release(); },
      };
    },
  };
}
async function seed(pool) {
  await pool.query("INSERT INTO operating_products(id,name) VALUES (1,'水泵'),(2,'其他品')");
  await pool.query(`INSERT INTO live_accounts(id,display_name,normalized_name) VALUES
    (7,'水泵小号','水泵小号'),(9,'无线水泵工厂店','无线水泵工厂店'),(10,'无样本账号','无样本账号'),(11,'他品账号','他品账号')`);
  await pool.query(`INSERT INTO account_product_periods(account_id,product_id,start_date) VALUES
    (7,1,'2026-06-01'),(9,1,'2026-06-01'),(10,1,'2026-06-01'),(11,2,'2026-06-01')`);
  await pool.query(`INSERT INTO competitor_profiles(uid,name,avatar,avatar_object_key,metadata_revision,raw_payload) VALUES
    ('fixture-peer-profile','无线水泵工厂店','https://never.invalid/?token=PRIVATE','fixture-object',2,'{"token":"PRIVATE"}'),
    ('fixture-other-profile','其他同行','','',0,'{}')`);
  await pool.query(`INSERT INTO competitor_watch_targets(id,douyin_account_id,target_kind,name,confirmed_profile_uid) VALUES
    (7,'fixture-7','creator','旧名称','fixture-peer-profile'),
    (8,'fixture-8','enterprise','未确认同行',NULL),
    (9,'fixture-9','creator','同资料另一目标','fixture-peer-profile'),
    (10,'fixture-10','creator','无场次同行','fixture-other-profile'),
    (11,'fixture-11','creator','已删除同行','fixture-peer-profile')`);
  await pool.query("UPDATE competitor_watch_targets SET deleted_at=NOW() WHERE id=11");
  await pool.query("UPDATE competitor_watch_targets SET analysis_segment='无线水泵' WHERE id=7");
  for (const [id,date,start,end,v,b,g,r,s,vr,br] of fixture.own) {
    const metrics = {cumulativeViewers:{value:v,raw:vr},dealPeople:{value:b,raw:br},
      liveRevenue:{value:g},refundAmount:{value:r},qianchuanSpend:{value:s}};
    await pool.query(`INSERT INTO live_data_sheets(id,business_date,room_name,host_name,account_name,
      start_minute,end_minute,account_id,status,occurrence_state,has_actual_input,room_id,room_name_snapshot,final_metrics)
      VALUES ($1,$2,'测试直播间','测试主播','水泵小号',$3,$4,7,'completed','recorded',true,1,'测试直播间',$5::jsonb)`,
      [id,date,start,end,JSON.stringify(metrics)]);
  }
  // Same display name as the competitor is not the selected internal account.
  await pool.query(`INSERT INTO live_data_sheets(id,business_date,room_name,host_name,account_name,
    start_minute,end_minute,account_id,status,occurrence_state,has_actual_input,room_id,room_name_snapshot,final_metrics)
    VALUES (900001,'2026-09-09','测试','测试','无线水泵工厂店',0,60,9,'completed','recorded',true,1,'测试',
      '{"cumulativeViewers":{"value":999999,"raw":"999999"}}'),
    (900002,'2026-09-08','测试','测试','水泵小号',0,60,7,'completed','recorded',true,1,'测试','{}')`);
  await pool.query("UPDATE live_data_sheets SET predecessor_sheet_id=900002 WHERE id=$1",[fixture.own[0][0]]);
  for (const [id,start,seconds,viewers,buyers,raw] of fixture.peer) {
    await pool.query(`INSERT INTO competitor_live_sessions
      (id,profile_uid,live_key,live_started_at,duration_seconds,viewers,transaction_users,raw_row,scraped_at)
      VALUES ($1,'fixture-peer-profile',$2,$3,$4,$5,$6,$7::jsonb,'2026-09-16T00:01:00Z')`,
      [id,"fixture-"+id,start,seconds,viewers,buyers,JSON.stringify({rowByHeader:{"观看人数":raw,"成交人数":String(buyers)},
        unrelated:"PRIVATE"})]);
  }
}

test("isolated PostgreSQL: real route/service/repository/domain gate", {
  skip: !process.env.POSTGRES_GATE_URL ? "Set POSTGRES_GATE_URL to an isolated localhost gate database" : false,
}, async t => {
  // Refuse a production/shared database even when an environment variable is accidentally copied.
  assertGateConnectionString(process.env.POSTGRES_GATE_URL);
  const pool = new Pool({connectionString:process.env.POSTGRES_GATE_URL});
  t.after(() => pool.end());
  const existing = await pool.query("SELECT COUNT(*)::int AS count FROM pg_tables WHERE schemaname='public'");
  assert.equal(existing.rows[0].count, 0, "Gate requires a fresh empty database; do not migrate an existing workspace database");
  await migrate(pool);
  await seed(pool);
  const api = apiFor(pool);

  await t.test("full water-pump fixture uses actual SQL and same-name isolation; payload is compact", async () => {
    const start = performance.now();
    const res = await api.get("/api/account-benchmark/overview").query(scope);
    assert.equal(res.status,200,JSON.stringify(res.body));
    const data = res.body.data;
    assert.equal(data.own.period.metrics.durationSeconds.value,4405*60);
    assert.equal(data.own.period.metrics.viewers.value,112263);
    assert.equal(data.own.period.metrics.buyers.value,302);
    assert.equal(data.competitors[0].period.metrics.durationSeconds.value,484638);
    assert.equal(data.competitors[0].period.metrics.viewers.value,437600);
    assert.equal(data.competitors[0].period.metrics.buyers.value,1137);
    assert.equal(data.own.evidence.filter(row=>row.included).length,24);
    assert.equal(data.competitors[0].evidence.length,14);
    assert.equal(data.own.evidence.find(row=>row.sourceId===900002).inScope,false);
    assert.ok(!data.own.evidence.some(row=>row.sourceId===900001));
    assert.equal(data.competitors[0].evidence[0].scrapedAt,"2026-09-16T00:01:00.000Z");
    for (const [date,,minutes,viewers,buyers] of fixture.expectedOwnDaily) {
      const daily = data.own.daily.find(row=>row.date===date);
      assert.equal(daily.metrics.durationSeconds.value,minutes*60);
      assert.equal(daily.metrics.viewers.value,viewers);
      assert.equal(daily.metrics.buyers.value,buyers);
    }
    assert.ok(!res.text.includes("PRIVATE"));
    assert.ok(!res.text.includes("avatar_object_key"));
    t.diagnostic("fixture overview: "+Buffer.byteLength(res.text)+" bytes; "+Math.round(performance.now()-start)+" ms (local gate only)");
  });
  await t.test("options retains no-sample/unconfirmed targets and respects product periods", async () => {
    const res = await api.get("/api/account-benchmark/options").query({
      productId:1,startDate:scope.startDate,endDate:scope.endDate});
    assert.equal(res.status,200);
    assert.deepEqual(res.body.data.ownAccounts.map(row=>row.id),[7,9,10]);
    assert.deepEqual(res.body.data.competitors.map(row=>row.targetId),[7,8,9,10]);
    assert.equal(res.body.data.competitors[1].profileStatus,"unavailable");
    assert.equal(res.body.data.competitors[0].analysisSegment,"无线水泵");
    assert.deepEqual(res.body.data.competitors.map(row=>row.hasSamples),[true,null,true,false]);
    const empty=await api.get("/api/account-benchmark/options").query({productId:1,startDate:"2026-08-01",endDate:"2026-08-02"});
    assert.deepEqual(empty.body.data.competitors.map(row=>row.hasSamples),[false,null,false,false]);
    assert.equal((await api.get("/api/account-benchmark/overview").query({...scope,ownAccountId:11})).status,422);
    assert.equal((await api.get("/api/account-benchmark/overview").query({...scope,productId:999})).status,404);
    assert.equal((await api.get("/api/account-benchmark/overview").query({...scope,competitorTargetIds:11})).status,404);
  });
  await t.test("multi-account SQL stays batched, isolates periods and retains missing-account coverage", async()=>{
    const single=observePool(pool),multi=observePool(pool);
    assert.equal((await apiFor(single).get("/api/account-benchmark/overview").query(scope)).status,200);
    const {ownAccountId,...range}=scope;
    const separate=await apiFor(multi).get("/api/account-benchmark/overview").query({...range,ownAccountIds:"7,9",baselineAccountId:"9"});
    assert.equal(separate.status,200,JSON.stringify(separate.body));
    assert.deepEqual(separate.body.data.ownAccounts.map(row=>row.accountId),[7,9]);
    assert.equal(separate.body.data.own.accountId,9);
    assert.equal(separate.body.data.ownAccounts[0].period.metrics.buyers.value,302);
    assert.equal(separate.body.data.ownAccounts[1].period.metrics.viewers.value,999999);
    assert.equal(multi.statements.length,single.statements.length,"query count does not grow with selected accounts");
    const combined=await api.get("/api/account-benchmark/overview").query({...range,ownAccountIds:"7,10",viewMode:"combined"});
    assert.equal(combined.status,200);
    assert.equal(combined.body.data.own.status,"partial");
    assert.deepEqual(combined.body.data.own.period.coverage.missingAccountIds,[10]);
    assert.equal(combined.body.data.own.period.metrics.buyers.value,null);
    assert.equal(combined.body.data.own.period.metrics.buyers.partialValue,302);
    assert.equal((await api.get("/api/account-benchmark/overview").query({...range,ownAccountIds:"7,11"})).status,422);
  });
  await t.test("shared profile joins do not multiply rows; missing baseline or profile does not erase peers", async () => {
    const res = await api.get("/api/account-benchmark/overview").query({...scope,ownAccountId:10,competitorTargetIds:"9,8,7,10"});
    assert.equal(res.status,200);
    assert.equal(res.body.data.own.status,"empty");
    assert.deepEqual(res.body.data.competitors.map(row=>row.targetId),[9,8,7,10]);
    assert.equal(res.body.data.competitors[0].evidence.length,14);
    assert.equal(res.body.data.competitors[1].status,"unavailable");
    assert.equal(res.body.data.competitors[2].evidence.length,14);
    assert.equal(res.body.data.competitors[3].status,"empty");
    assert.equal(res.body.data.competitors[0].differences.buyers.value,null);
  });
  await t.test("Shanghai half-open SQL boundaries and more than 200 rows have no silent LIMIT", async () => {
    await pool.query(`INSERT INTO competitor_live_sessions
      (profile_uid,live_key,live_started_at,duration_seconds,viewers,transaction_users,raw_row)
      SELECT 'fixture-other-profile','many-'||n,
        '2026-09-08T16:00:00Z'::timestamptz+n*INTERVAL '2 seconds',1,1,0,
        '{"rowByHeader":{"观看人数":"1","成交人数":"0"}}'::jsonb FROM generate_series(0,204) n`);
    await pool.query(`INSERT INTO competitor_live_sessions(profile_uid,live_key,live_started_at) VALUES
      ('fixture-other-profile','before','2026-09-08T15:59:59Z'),
      ('fixture-other-profile','end','2026-09-15T16:00:00Z'),
      ('fixture-other-profile','null-time',NULL)`);
    const observed = observePool(pool);
    const res = await apiFor(observed).get("/api/account-benchmark/overview").query({...scope,competitorTargetIds:10});
    assert.equal(res.status,200);
    assert.equal(res.body.data.competitors[0].evidence.length,205);
    assert.equal(res.body.data.competitors[0].period.metrics.viewers.value,205);
    assert.equal(res.body.data.competitors[0].daily[0].metrics.viewers.value,205);
    const sql = observed.statements.find(row=>row.sql.includes("FROM competitor_live_sessions"));
    assert.ok(!/\bLIMIT\b/i.test(sql.sql));
    const plan = await pool.query("EXPLAIN (FORMAT JSON) "+sql.sql,sql.params);
    assert.ok(JSON.stringify(plan.rows).includes("competitor_live_sessions"));
    const options=await api.get("/api/account-benchmark/options").query({startDate:scope.startDate,endDate:scope.endDate});
    assert.equal(options.body.data.competitors.find(row=>row.targetId===10).hasSamples,true);
    const before=await api.get("/api/account-benchmark/options").query({startDate:"2026-09-07",endDate:"2026-09-07"});
    assert.equal(before.body.data.competitors.find(row=>row.targetId===10).hasSamples,false);
  });
  await t.test("concurrent peer/profile updates cannot mix versions inside one overview", async () => {
    let changed = false;
    const observed = observePool(pool, async sql => {
      if (!changed && sql.includes("sheet.*")) {
        changed = true;
        await pool.query("UPDATE competitor_live_sessions SET transaction_users=transaction_users+10 WHERE id=$1",[fixture.peer[0][0]]);
        await pool.query("UPDATE competitor_profiles SET name='并发更新',metadata_revision=3 WHERE uid='fixture-peer-profile'");
      }
    });
    const res = await apiFor(observed, () => {
      assert.equal(observed.released,1,"calculation/metadata generation happens after release");
      return new Date();
    }).get("/api/account-benchmark/overview").query(scope);
    assert.equal(res.status,200);
    assert.equal(changed,true);
    assert.equal(res.body.data.competitors[0].period.metrics.buyers.value,1137);
    assert.equal(res.body.data.competitors[0].name,"无线水泵工厂店");
    assert.equal(observed.statements.at(-1).sql,"COMMIT");
    const fresh = await api.get("/api/account-benchmark/overview").query(scope);
    assert.equal(fresh.body.data.competitors[0].period.metrics.buyers.value,1147);
    assert.equal(fresh.body.data.competitors[0].name,"并发更新");
    await pool.query("UPDATE competitor_live_sessions SET transaction_users=transaction_users-10 WHERE id=$1",[fixture.peer[0][0]]);
  });
  await t.test("stale options is revalidated: deleted target rejected; missing mapping retained", async () => {
    await pool.query("UPDATE competitor_watch_targets SET deleted_at=NOW() WHERE id=9");
    assert.equal((await api.get("/api/account-benchmark/overview").query({...scope,competitorTargetIds:9})).status,404);
    await pool.query("UPDATE competitor_watch_targets SET confirmed_profile_uid=NULL WHERE id=8");
    const res = await api.get("/api/account-benchmark/overview").query({...scope,competitorTargetIds:"7,8"});
    assert.equal(res.status,200);
    assert.equal(res.body.data.competitors[1].status,"unavailable");
  });
  await t.test("product changes use record business dates, not current product or account display name", async () => {
    await pool.query("UPDATE account_product_periods SET end_date='2026-09-11' WHERE account_id=7");
    await pool.query("INSERT INTO account_product_periods(account_id,product_id,start_date) VALUES (7,2,'2026-09-12')");
    try {
      const res = await api.get("/api/account-benchmark/overview").query(scope);
      assert.equal(res.status,200);
      const expected = fixture.expectedOwnDaily.filter(row=>row[0]<="2026-09-11").reduce((sum,row)=>sum+row[4],0);
      assert.equal(res.body.data.own.period.metrics.buyers.value,expected);
      assert.ok(res.body.data.own.evidence.some(row=>row.date==="2026-09-12" && !row.inScope));
      assert.equal(res.body.data.competitors[0].evidence.length,14);
    } finally {
      await pool.query("DELETE FROM account_product_periods WHERE account_id=7 AND product_id=2");
      await pool.query("UPDATE account_product_periods SET end_date=NULL WHERE account_id=7");
    }
  });
  await t.test("explicit legacy account mapping works; conflicting formal mapping is partial", async () => {
    // The production trigger already created this alias while inserting fixture sheets.
    const mapping = (await pool.query(`UPDATE comparison_accounts SET live_account_id=7
      WHERE room_id=1 AND primary_alias_key='水泵小号' RETURNING id`)).rows[0];
    assert.ok(mapping);
    await pool.query("UPDATE live_data_sheets SET account_id=NULL WHERE id=$1",[fixture.own[0][0]]);
    try {
      const mapped = await api.get("/api/account-benchmark/overview").query(scope);
      assert.equal(mapped.status,200);
      assert.equal(mapped.body.data.own.period.metrics.buyers.value,302);
      await pool.query("UPDATE live_data_sheets SET account_id=7 WHERE id=$1",[fixture.own[0][0]]);
      await pool.query("UPDATE comparison_accounts SET live_account_id=9 WHERE id=$1",[mapping.id]);
      const conflict = await api.get("/api/account-benchmark/overview").query(scope);
      assert.equal(conflict.status,200);
      assert.equal(conflict.body.data.own.status,"partial");
      assert.equal(conflict.body.data.own.period.metrics.buyers.value,null);
      assert.equal(conflict.body.data.own.period.coverage.excludedSources,24);
    } finally {
      await pool.query("UPDATE live_data_sheets SET account_id=7 WHERE id=$1",[fixture.own[0][0]]);
      await pool.query("UPDATE comparison_accounts SET live_account_id=NULL WHERE id=$1",[mapping.id]);
    }
  });
  await t.test("real peer SQL error returns 500, rolls back, and cannot masquerade as one-sided data", async t => {
    t.mock.method(console,"error",()=>{});
    const observed = observePool(pool);
    await pool.query("ALTER TABLE competitor_live_sessions RENAME TO benchmark_unavailable_sessions");
    try {
      const res = await apiFor(observed).get("/api/account-benchmark/overview").query(scope);
      assert.equal(res.status,500);
      assert.equal(res.body.data,undefined);
      assert.equal(res.body.error,"Internal server error");
      assert.equal(observed.statements.at(-1).sql,"ROLLBACK");
      assert.equal(observed.released,1);
    } finally {
      await pool.query("ALTER TABLE benchmark_unavailable_sessions RENAME TO competitor_live_sessions");
    }
  });
  await t.test("database enforces read-only transaction; failing query rolls back and releases", async () => {
    let attempted = false;
    const observed = observePool(pool, async (sql, result, client) => {
      if (!attempted && sql.includes("FROM operating_products")) {
        attempted = true;
        await client.query("UPDATE operating_products SET name=name WHERE id=1");
      }
    });
    await assert.rejects(createAccountBenchmarkRepository({pool:observed}).readOverview({
      ...scope,competitorTargetIds:[7]}), error => error.code==="25006");
    assert.equal(observed.statements.at(-1).sql,"ROLLBACK");
    assert.equal(observed.released,1);
    assert.ok(!observed.statements.some(row=>row.sql==="COMMIT"));
    assert.equal((await api.get("/api/account-benchmark/overview").query(scope)).status,200);
  });
});
