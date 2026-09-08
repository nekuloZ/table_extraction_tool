const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { Pool } = require("pg");
const { MIGRATION_GROUPS } = require("../src/db/migrations");
const { migrate } = require("../src/db/migrate");
const { withTransaction } = require("../src/db/repositories/transaction");
const { createAccountProductPeriodRepository } = require("../src/db/repositories/account-product-period-repository");
const { assertGateConnectionString } = require("./postgres-gate-harness");
const { seedHistoricalSnapshotsFixture } = require("./verify-wave-0-postgres-gate");
const request = require("supertest");
const { createApp } = require("../src/app");
const { createSchedulesRouter } = require("../src/routes/schedules");
const { createAccountProductPeriodService } = require("../src/services/account-product-period-service");

const p = (productId, startDate, endDate = null) => ({ productId: Number(productId), startDate, endDate });
const expectedCode = code => error => error.code === code;
async function main() {
  const pool = new Pool({ connectionString: assertGateConnectionString(process.env.POSTGRES_GATE_URL),
    max: 4, statement_timeout: 10000 });
  try {
    // 拒绝复用已存在业务表的库，不清理/覆盖任意现有 schema。
    const existing = await pool.query("SELECT to_regclass('snapshots') AS snapshots, to_regclass('live_accounts') AS accounts");
    assert.equal(existing.rows[0].snapshots, null, "gate requires a fresh disposable database");
    assert.equal(existing.rows[0].accounts, null, "gate requires a fresh disposable database");
    await seedHistoricalSnapshotsFixture(pool);
    const currentGroup = MIGRATION_GROUPS.find(group => group.name === "account_product_periods");
    assert.ok(currentGroup);
    // N-1 schema：除 T3 追加组以外的完整现行迁移。
    await withTransaction(pool, async client => {
      for (const group of MIGRATION_GROUPS.filter(group => group !== currentGroup)) {
        for (const sql of group.migrations) await client.query(sql);
      }
    });
    await pool.query(`INSERT INTO live_accounts (id, display_name, normalized_name, status)
      VALUES (90001, 'Gate甲', 'gate甲', 'confirmed'), (90002, 'Gate乙', 'gate乙', 'confirmed')`);
    const snapshotsBefore = (await pool.query("SELECT * FROM snapshots ORDER BY id")).rows;
    await withTransaction(pool, async client => {
      for (const sql of currentGroup.migrations) await client.query(sql);
    });
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM account_product_periods")).rows[0].n,0);
    const repo = createAccountProductPeriodRepository(pool);
    assert.equal(Number((await repo.getAccount(90001)).product_period_revision),0);
    const a = await repo.createProduct("  吹风机  ");
    const b = await repo.createProduct("水泵");
    const renamed = await repo.renameProduct(a.id, "吹风机新名");
    assert.equal(renamed.id, a.id);
    assert.equal((await repo.listProducts()).length,2);
    assert.equal(await repo.renameProduct(999999,"不存在"),null);
    await assert.rejects(repo.createProduct("吹风机新名"),expectedCode("23505"));
    await assert.rejects(repo.renameProduct(a.id,"水泵"),expectedCode("23505"));
    for (const name of ["", " ", "\t", " 水泵", "品".repeat(31)]) {
      await assert.rejects(pool.query("INSERT INTO operating_products(name) VALUES ($1)",[name]),expectedCode("23514"));
    }
    const duplicate = await Promise.allSettled([repo.createProduct("Pump"),repo.createProduct("pump")]);
    assert.equal(duplicate.filter(result=>result.status==="fulfilled").length,1);
    assert.equal(duplicate.find(result=>result.status==="rejected").reason.code,"23505");
    const initial=[p(a.id,"2026-09-01","2026-09-09"),p(b.id,"2026-09-10")];
    await withTransaction(pool, client => repo.replacePeriods(90001, initial,{client}));
    assert.deepEqual((await repo.listPeriods(90001)).map(row=>p(row.productId,row.startDate,row.endDate)),initial);
    // 相邻日期合法，首尾同一天重叠、开放段重叠均由真实排他约束拒绝。
    for (const [start,end] of [["2026-09-09","2026-09-11"],["2026-09-11",null]]) {
      await assert.rejects(pool.query(`INSERT INTO account_product_periods VALUES ($1,$2,$3,$4)`,
        [90001,a.id,start,end]),expectedCode("23P01"));
    }
    await assert.rejects(pool.query("INSERT INTO account_product_periods VALUES (90002,$1,'2026-09-02','2026-09-01')",[a.id]));
    await assert.rejects(pool.query("INSERT INTO account_product_periods VALUES (90002,$1,'infinity',NULL)",[a.id]));
    await assert.rejects(pool.query("INSERT INTO account_product_periods VALUES (90002,999999,'2026-09-01',NULL)"),expectedCode("23503"));
    await assert.rejects(pool.query("INSERT INTO account_product_periods VALUES (999999,$1,'2026-09-01',NULL)",[a.id]),expectedCode("23503"));
    await assert.rejects(pool.query("DELETE FROM operating_products WHERE id=$1",[b.id]),expectedCode("23503"));
    // 两连接首段并发创建，必须恰好一个成功。
    const firstWriter = await pool.connect();
    try {
      await firstWriter.query("BEGIN");
      await firstWriter.query("INSERT INTO account_product_periods VALUES (90002,$1,'2026-09-01',NULL)",[a.id]);
      const competing = pool.query("INSERT INTO account_product_periods VALUES (90002,$1,'2026-09-02',NULL)",[b.id])
        .then(() => null, error => error);
      await firstWriter.query("COMMIT");
      assert.equal((await competing)?.code,"23P01");
    } finally {
      await firstWriter.query("ROLLBACK");
      firstWriter.release();
    }

    // repository 不偷偷另取连接；配置/版本/成功回执同一事务写入，失败整体回滚。
    const op = randomUUID();
    const next=[p(a.id,"2026-09-01","2026-09-14"),p(b.id,"2026-09-15")];
    async function writeBundle(client, operationId) {
      const account=await repo.getAccount(90001,{client,forUpdate:true});
      const before=await repo.listPeriods(90001,{client});
      await repo.replacePeriods(90001,next,{client});
      const revision=await repo.advanceRevision(90001,Number(account.product_period_revision),{client});
      assert.ok(revision);
      await repo.appendChange({operationId,accountId:90001,request:{type:"replace"},
        beforeRevision:Number(account.product_period_revision),before,after:next,
        result:{revision:Number(revision.product_period_revision)}},{client});
    }
    await assert.rejects(withTransaction(pool, async client=>{
      await writeBundle(client,op);
      throw new Error("injected failure after receipt");
    }),/injected failure/);
    assert.deepEqual((await repo.listPeriods(90001)).map(row=>p(row.productId,row.startDate,row.endDate)),initial);
    assert.equal(Number((await repo.getAccount(90001)).product_period_revision),0);
    assert.equal(await repo.getOperation(op),null);
    await withTransaction(pool,client=>writeBundle(client,op));
    assert.equal((await repo.getOperation(op)).result.revision,1);
    await withTransaction(pool,async client=>{
      assert.equal(await repo.advanceRevision(90001,0,{client}),null);
    });
    await assert.rejects(withTransaction(pool,client=>writeBundle(client,op)),expectedCode("23505"));
    assert.equal(Number((await repo.getAccount(90001)).product_period_revision),1);
    assert.equal((await repo.getOperation(op)).result.revision,1);
    await assert.rejects(repo.replacePeriods(90001,[]),/TRANSACTION_CLIENT_REQUIRED/);

    const periodsBefore=(await pool.query("SELECT * FROM account_product_periods ORDER BY account_id,start_date")).rows;
    const changesBefore=(await pool.query("SELECT * FROM account_product_period_changes")).rows;
    const productsBefore=(await pool.query("SELECT * FROM operating_products ORDER BY id")).rows;
    // 当前完整迁移两次重放，配置与回执不重置，既有截图数据保持原样。
    await migrate(pool);
    await migrate(pool);
    assert.deepEqual((await pool.query("SELECT * FROM account_product_periods ORDER BY account_id,start_date")).rows,periodsBefore);
    assert.deepEqual((await pool.query("SELECT * FROM account_product_period_changes")).rows,changesBefore);
    assert.deepEqual((await pool.query("SELECT * FROM operating_products ORDER BY id")).rows,productsBefore);
    assert.deepEqual((await pool.query("SELECT * FROM snapshots ORDER BY id")).rows,snapshotsBefore);
    assert.equal(Number((await repo.getAccount(90001)).product_period_revision),1);
    console.log("T3 PostgreSQL gate passed: N-1 upgrade, full replay x2, unique names, adjacent/open ranges, FK, concurrent overlap, atomic rollback/receipt");
    await verifyT4(pool, repo, a.id, b.id);
  } finally {
    await pool.end();
  }
}
async function verifyT4(pool, repo, productA, productB) {
  await pool.query(`INSERT INTO live_accounts (id, display_name, normalized_name, status) VALUES
    (90003,'Gate丙','gate丙','confirmed'), (90004,'Gate丁','gate丁','confirmed'),
    (90005,'Gate历史非正式','gate历史非正式','candidate'), (90006,'Gate已合并','gate已合并','confirmed')`);
  await pool.query("UPDATE live_accounts SET merged_into_account_id=90003 WHERE id=90006");
  const service = createAccountProductPeriodService({ pool, repository: repo, now: () => new Date("2026-09-07T01:00:00Z") });
  const makeApp = productService => createApp({ config: { trustProxy: false },
    scheduleRouter: createSchedulesRouter({ service: {}, accountProductPeriodService: productService }) });
  const app = makeApp(service);
  const path = id => `/api/schedules/accounts/${id}/product-periods`;
  const body = revision => ({ operationId: randomUUID(), expectedRevision: revision,
    operation: { type: "replace", productId: Number(productA), startDate: "2026-09-01", endDate: "2026-09-30" } });
  const post = (id, input) => request(app).post(path(id) + "/apply").send(input);
  const read = async id => (await request(app).get(path(id)).expect(200)).body.data;

  await request(app).post("/api/schedules/operating-products").send({ name: " API经营品 " }).expect(201);
  await request(app).post("/api/schedules/operating-products").send({ name: "API经营品" }).expect(409);
  await request(app).patch(`/api/schedules/operating-products/${productA}`).send({ name: "水泵" }).expect(409);
  await request(app).patch("/api/schedules/operating-products/999999").send({ name: "不存在" }).expect(404);
  await request(app).get("/api/schedules/operating-products").expect(200);
  const input = body(0);
  const preview = (await request(app).post(path(90003) + "/preview").send(input).expect(200)).body.data;
  assert.equal(preview.revision, 0); assert.equal(preview.after.length, 1);
  assert.deepEqual(await read(90003), { accountId: 90003, revision: 0, periods: [] });
  assert.equal(await repo.getOperation(input.operationId), null);

  // 相同 UUID 真并发，两个请求均拿到相同回执，但仅写入一版。
  const same = await Promise.all([post(90003, input).expect(200), post(90003, input).expect(200)]);
  assert.deepEqual(same[0].body, same[1].body);
  assert.equal((await read(90003)).revision, 1);
  // 不同 UUID 同一旧版本，恰好一个成功，另一个必须是版本冲突。
  const distinct = await Promise.all([post(90003, body(1)), post(90003, body(1))]);
  assert.deepEqual(distinct.map(result => result.status).sort(), [200, 409]);
  assert.equal(distinct.find(result => result.status === 409).body.code, "PRODUCT_REVISION_CONFLICT");
  assert.equal((await read(90003)).revision, 2);
  assert.deepEqual((await post(90003, input).expect(200)).body, same[0].body);
  await post(90003, { ...input, expectedRevision: 2 }).expect(409);
  await post(90004, input).expect(409);

  // 跨账号同时误用同一个 UUID：全局唯一约束阻止回执泄漏，失败账号配置回滚。
  const global = body(2);
  const cross = await Promise.all([post(90003, global), post(90004, { ...global, expectedRevision: 0 })]);
  assert.deepEqual(cross.map(result => result.status).sort(), [200, 409]);
  assert.equal(cross.find(result => result.status === 409).body.code, "PRODUCT_OPERATION_CONFLICT");
  assert.equal((await read(90003)).revision + (await read(90004)).revision, 3);

  for (const [id, status] of [[999999, 404], [90005, 409], [90006, 409]]) {
    await post(id, body(0)).expect(status);
    await request(app).post(path(id) + "/preview").send(body(0)).expect(status);
  }
  const current = await read(90003);
  await post(90003, { ...body(current.revision), operation: { ...input.operation, productId: 999999 } }).expect(404);
  await post(90003, { ...body(current.revision), operation: { ...input.operation, startDate: "2026-02-30" } }).expect(400);
  const rollbackInput = body(current.revision);
  const broken = createAccountProductPeriodService({ pool, repository: { ...repo,
    async appendChange(...args) { await repo.appendChange(...args); throw new Error("T4 injected after receipt"); } } });
  await assert.rejects(broken.apply(90003, rollbackInput), /T4 injected/);
  assert.deepEqual(await read(90003), current);
  assert.equal(await repo.getOperation(rollbackInput.operationId), null);

  // 提交已成功但响应没有交付结果；客户端以同 UUID 恢复，而非重复修改。
  const lostInput = body(current.revision);
  const lostApp = makeApp({ ...service, async apply(...args) {
    await service.apply(...args);
    throw Object.assign(new Error("simulated response unavailable"), { status: 408, expose: true });
  } });
  await request(lostApp).post(path(90003) + "/apply").send(lostInput).expect(408);
  const recovered = (await post(90003, lostInput).expect(200)).body.data;
  assert.deepEqual(recovered, (await repo.getOperation(lostInput.operationId)).result);
  assert.equal((await read(90003)).revision, current.revision + 1);
  const config = await read(90003);
  await request(app).patch(`/api/schedules/operating-products/${productA}`).send({ name: "T4改名不换ID" }).expect(200);
  assert.deepEqual(await read(90003), config);
  // 真实领域冲突经 HTTP 返回明细，预览不推进版本。
  const future = { operation: { type: "switch", startDate: "2026-08-31", productId: Number(productB) } };
  const conflict = await request(app).post(path(90003) + "/preview").send(future).expect(409);
  assert.equal(conflict.body.code, "PRODUCT_PERIOD_FUTURE_CONFLICT");
  assert.ok(conflict.body.details.conflicts.length);
  assert.deepEqual(await read(90003), config);
  console.log("T4 PostgreSQL/API gate passed: read-only preview, same/different/cross-account UUID concurrency, stale revision, rollback, committed-response recovery, invalid account/product, rename stability");
}
if (require.main === module) main().catch(error=>{
  console.error(error.stack || error.message);
  process.exitCode=1;
});
