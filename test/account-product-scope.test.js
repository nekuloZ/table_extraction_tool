const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeProductScope, createProductResolver, groupProductRows } = require("../src/domain/account-product-scope");
const { metricComparison } = require("../src/services/live-comparison-chains-service");
test("scope distinguishes all/unclassified/formal IDs and rejects ambiguous values", () => {
  assert.deepEqual(normalizeProductScope({}), { productId: "all", accountId: null });
  assert.equal(normalizeProductScope({ productId: "unclassified", accountId: "42" }).accountId, 42);
  for (const productId of ["", "0", "-1", [], "x", "1.2"]) assert.throws(() => normalizeProductScope({ productId }));
});
test("business date determines product, not current product, room or display name", () => {
  const resolve = createProductResolver([
    { accountId: 42, productId: 1, startDate: "2026-09-01", endDate: "2026-09-09" },
    { accountId: 42, productId: 2, startDate: "2026-09-10", endDate: null },
  ]);
  assert.equal(resolve({ account_id: 42, business_date: new Date("2026-09-09T16:00:00Z") }).productId, 2);
  assert.equal(resolve({ account_id: 42, business_date: "2026-09-09" }).productId, 1);
  assert.equal(resolve({ account_id: 42, business_date: "2026-08-31" }).productId, "unclassified");
  assert.equal(resolve({ account_id: 42, mapped_live_account_id: 7, business_date: "2026-09-10" }).productId, "unclassified");
  assert.equal(resolve({ comparison_account_id: 42, business_date: "2026-09-10" }).productId, "unclassified");
});

test("group scope validates stable identity syntax and rejects conflicting selectors", () => {
  assert.equal(normalizeProductScope({groupKey:"unclassified:unresolved:2"}).groupKey,"unclassified:unresolved:2");
  assert.equal(normalizeProductScope({productId:2,accountId:42,groupKey:"2:account:42"}).groupKey,"2:account:42");
  for (const groupKey of ["",null,[],{}, "all:account:2","1:unresolved:2","unclassified:unresolved:0","1:account:9007199254740992","1:account:2 OR true"])
    assert.throws(()=>normalizeProductScope({groupKey}),{status:400});
  assert.throws(()=>normalizeProductScope({productId:2,groupKey:"1:account:42"}),{status:400});
  assert.throws(()=>normalizeProductScope({accountId:43,groupKey:"1:account:42"}),{status:400});
  assert.throws(()=>normalizeProductScope({accountId:42,groupKey:"unclassified:unresolved:42"}),{status:400});
});
test("groups are product plus formal account, unknown rows retained independently", () => {
  const rows = [1,2,3].map(id => ({ id, account_id: id === 3 ? null : 42, business_date: id === 1 ? "2026-09-09" : "2026-09-10" }));
  const resolve = createProductResolver([{accountId:42, productId:1,startDate:"2026-09-01",endDate:"2026-09-09"},
    {accountId:42,productId:2,startDate:"2026-09-10",endDate:null}]);
  const groups = groupProductRows(rows, resolve);
  assert.equal(groups.size, 3);
  assert.deepEqual([...groups.values()].flatMap(g => g.rows.map(row => row.id)).sort(), [1,2,3]);
});
test("missing metrics are not coerced to zero in comparison", () => {
  const result = metricComparison({ x: {value: null}, y: {value: 10} }, { x:{value: 5}, y:{value: null} });
  assert.equal(result.x.delta, null);
  assert.equal(result.y.delta, null);
});
