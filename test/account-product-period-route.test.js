const test = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { createApp } = require("../src/app");
const { createSchedulesRouter } = require("../src/routes/schedules");

function app(service, collaboration = null) {
  return createApp({ config: { trustProxy: false },
    scheduleRouter: createSchedulesRouter({ service: {}, collaboration, accountProductPeriodService: service }) });
}
test("all six product routes preserve parameters and data envelope", async () => {
  const calls = []; const service = {};
  for (const name of ["listProducts", "createProduct", "renameProduct", "getPeriods", "preview", "apply"]) {
    service[name] = async (...args) => { calls.push([name, ...args]); return { ok: true }; };
  }
  const cases = [["get", "/operating-products", "listProducts", [], 200],
    ["post", "/operating-products", "createProduct", [{ name: "水泵" }], 201],
    ["patch", "/operating-products/2", "renameProduct", ["2", { name: "水泵" }], 200],
    ["get", "/accounts/1/product-periods", "getPeriods", ["1"], 200],
    ["post", "/accounts/1/product-periods/preview", "preview", ["1", { operation: {} }], 200],
    ["post", "/accounts/1/product-periods/apply", "apply", ["1", { operationId: "uuid" }], 200]];
  for (const [method, path, name, args, status] of cases) {
    let req = request(app(service))[method]("/api/schedules" + path);
    if (method !== "get") req = req.send(args.at(-1));
    const response = await req.expect(status);
    assert.deepEqual(response.body, { data: { ok: true } });
    assert.deepEqual(calls.at(-1), [name, ...args]);
  }
});
test("route exposes safe conflict code and revision details", async () => {
  const response = await request(app({ async apply() {
    throw Object.assign(new Error("PRODUCT_REVISION_CONFLICT"), { status: 409, expose: true,
      code: "PRODUCT_REVISION_CONFLICT", details: { currentRevision: 4 } });
  } })).post("/api/schedules/accounts/1/product-periods/apply").send({}).expect(409);
  assert.deepEqual(response.body, { error: "PRODUCT_REVISION_CONFLICT", code: "PRODUCT_REVISION_CONFLICT", details: { currentRevision: 4 } });
});
test("unexpected storage error never exposes SQL or receipt content", async () => {
  const response = await request(app({ async apply() { throw new Error("private SQL and receipt"); } }))
    .post("/api/schedules/accounts/1/product-periods/apply").send({}).expect(500);
  assert.deepEqual(response.body, { error: "Internal server error" });
});


test("product writes notify only after success; read/preview/failure never notify", async () => {
  const events = [], order = [];
  const service = {
    listProducts: async () => [],
    preview: async () => ({ revision: 0 }),
    createProduct: async () => { order.push("committed"); return { id: 5 }; },
    renameProduct: async () => ({ id: 5 }),
    apply: async () => { order.push("committed"); return { accountId: 1, revision: 1 }; },
  };
  const application = app(service, { async recordChange(event) { order.push("notified"); events.push(event); } });
  await request(application).get("/api/schedules/operating-products").expect(200);
  await request(application).post("/api/schedules/accounts/1/product-periods/preview").send({}).expect(200);
  assert.equal(events.length, 0);
  await request(application).post("/api/schedules/operating-products").send({}).expect(201);
  await request(application).post("/api/schedules/accounts/1/product-periods/apply").send({}).expect(200);
  assert.deepEqual(order, ["committed","notified","committed","notified"]);
  assert.equal(events[0].resourceId, 5);
  assert.equal(String(events[1].resourceId), "1");
  assert.ok(events.every(e => e.topics.includes("account-products") && e.topics.includes("comparison")));
  service.apply = async () => { throw Object.assign(new Error("conflict"), { status: 409 }); };
  await request(application).post("/api/schedules/accounts/1/product-periods/apply").send({}).expect(409);
  assert.equal(events.length, 2);
});
