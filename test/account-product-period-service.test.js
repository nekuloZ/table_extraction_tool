const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { createAccountProductPeriodService } = require("../src/services/account-product-period-service");

function fixture() {
  let state = { account: { id: 1, status: "confirmed", merged_into_account_id: null, product_period_revision: 0 }, periods: [], receipts: {} };
  let snapshot;
  const calls = [];
  const client = { async query(sql) {
    calls.push(sql);
    if (sql === "BEGIN") snapshot = structuredClone(state);
    if (sql === "ROLLBACK") state = snapshot;
  }, release() { calls.push("release"); } };
  function check(options) { assert.equal(options.client, client); }
  const repository = {
    async getAccount(id, options) { check(options); calls.push(options.forUpdate ? "lock" : "read"); return id === 1 ? state.account : null; },
    async getProduct(id, options) { check(options); return id === 1 ? { id, name: "水泵" } : null; },
    async listPeriods(id, options) { check(options); return structuredClone(state.periods); },
    async replacePeriods(id, rows, options) { check(options); state.periods = structuredClone(rows); },
    async advanceRevision(id, expected, options) { check(options); state.account.product_period_revision++; return state.account; },
    async getOperation(id, options) { check(options); calls.push("receipt"); return state.receipts[id] || null; },
    async appendChange(row, options) { check(options); state.receipts[row.operationId] = {
      account_id: row.accountId, request_payload: row.request, result: row.result }; },
    async createProduct(name) { return { id: 1, name }; },
    async renameProduct(id, name) { return id === 1 ? { id, name } : null; },
  };
  const clock = { value: new Date("2026-09-07T01:00:00Z") };
  const service = createAccountProductPeriodService({ pool: { async connect() { return client; } }, repository, now: () => clock.value });
  const input = { operationId: randomUUID(), expectedRevision: 0,
    operation: { type: "switch", startDate: "2026-09-01", productId: 1 } };
  return { service, repository, calls, input, clock, state: () => state };
}
const code = (value, status) => error => error.code === value && error.status === status && error.expose;

test("preview uses a read-only consistent snapshot and leaves all state unchanged", async () => {
  const f = fixture(); const before = structuredClone(f.state());
  const result = await f.service.preview("1", f.input);
  assert.equal(result.revision, 0); assert.equal(result.after.length, 1);
  assert.deepEqual(f.state(), before);
  assert.ok(f.calls.includes("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"));
  assert.ok(!f.calls.includes("lock")); assert.equal(f.calls.at(-1), "release");
});

test("apply locks before receipt lookup and saves one atomic revision", async () => {
  const f = fixture(); const result = await f.service.apply(1, f.input);
  assert.deepEqual(f.calls.slice(0, 3), ["BEGIN", "lock", "receipt"]);
  assert.equal(result.revision, 1); assert.deepEqual(result.after, f.state().periods);
  assert.deepEqual((await f.service.getPeriods(1)).periods, result.after);
  assert.equal(Object.keys(f.state().receipts).length, 1);
});

test("retry returns immutable original receipt after later revision and account merge", async () => {
  const f = fixture(); const first = await f.service.apply(1, f.input);
  await f.service.apply(1, { operationId: randomUUID(), expectedRevision: 1,
    operation: { type: "clear", startDate: "2026-09-02", endDate: "2026-09-03" } });
  f.state().account.merged_into_account_id = 2;
  assert.deepEqual(await f.service.apply("1", { ...f.input, operationId: f.input.operationId.toUpperCase(),
    expectedRevision: "0", operation: { productId: "1", startDate: "2026-09-01", type: "switch" } }), first);
  assert.equal(f.state().account.product_period_revision, 2);
});

test("cancel retry after effective date still returns original receipt", async () => {
  const f = fixture(); f.state().periods = [{ productId: 1, startDate: "2026-09-01", endDate: "2026-09-09" },
    { productId: 1, startDate: "2026-09-10", endDate: null }];
  const input = { ...f.input, operation: { type: "cancel", startDate: "2026-09-10" } };
  const result = await f.service.apply(1, input);
  f.clock.value = new Date("2026-09-11T00:00:00Z");
  assert.deepEqual(await f.service.apply(1, input), result);
});

test("UUID parameter collision and stale revision reject without changes", async () => {
  const f = fixture(); await f.service.apply(1, f.input); const before = structuredClone(f.state());
  await assert.rejects(f.service.apply(1, { ...f.input, expectedRevision: 1 }), code("PRODUCT_OPERATION_CONFLICT", 409));
  await assert.rejects(f.service.apply(1, { ...f.input, operationId: randomUUID() }), code("PRODUCT_REVISION_CONFLICT", 409));
  assert.deepEqual(f.state(), before);
});

test("failure after receipt insert rolls back periods revision and receipt", async () => {
  const f = fixture(); const before = structuredClone(f.state()); const append = f.repository.appendChange;
  f.repository.appendChange = async (...args) => { await append(...args); throw new Error("injected"); };
  await assert.rejects(f.service.apply(1, f.input), /injected/);
  assert.deepEqual(f.state(), before); assert.deepEqual(f.calls.slice(-2), ["ROLLBACK", "release"]);
});

test("missing and inactive account or product cannot preview or save", async () => {
  const f = fixture();
  await assert.rejects(f.service.apply(99, f.input), code("ACCOUNT_NOT_FOUND", 404));
  await assert.rejects(f.service.preview(1, { operation: { ...f.input.operation, productId: 99 } }), code("PRODUCT_NOT_FOUND", 404));
  for (const account of [{ status: "candidate" }, { merged_into_account_id: 2 }]) {
    Object.assign(f.state().account, account);
    await assert.rejects(f.service.preview(1, f.input), code("ACCOUNT_NOT_ACTIVE", 409));
    await assert.rejects(f.service.apply(1, f.input), code("ACCOUNT_NOT_ACTIVE", 409));
  }
  assert.equal(Object.keys(f.state().receipts).length, 0);
});

test("reject malformed request fields rather than silently ignore a proposed change", async () => {
  const f = fixture();
  for (const input of [null, {}, { ...f.input, expectedRevision: true }, { ...f.input, operationId: "no" },
    { ...f.input, operation: { ...f.input.operation, type: "toString" } },
    { ...f.input, operation: { ...f.input.operation, endDate: "2026-09-10" } },
    { ...f.input, operation: { type: "clear", startDate: "2026-09-01" } },
    { ...f.input, operation: { ...f.input.operation, startDate: "2026-02-30" } }]) {
    await assert.rejects(f.service.apply(1, input), error => error.status === 400);
  }
  assert.equal(f.calls.length, 0);
});

test("product names normalize and known uniqueness errors map to conflict", async () => {
  const f = fixture(); assert.equal((await f.service.createProduct({ name: " 水泵 " })).name, "水泵");
  await assert.rejects(f.service.createProduct({ name: " " }), code("PRODUCT_NAME_INVALID", 400));
  await assert.rejects(f.service.renameProduct(99, { name: "水泵" }), code("PRODUCT_NOT_FOUND", 404));
  f.repository.createProduct = async () => { throw Object.assign(new Error("SQL"), { code: "23505", constraint: "operating_products_name_unique" }); };
  await assert.rejects(f.service.createProduct({ name: "水泵" }), code("PRODUCT_NAME_CONFLICT", 409));
});
