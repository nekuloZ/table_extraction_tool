const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const request = require("supertest");
const { createCompetitorCollectionRouter } = require("../src/routes/competitor-collection");
function appFor(service) {
  const app = express(); app.use(express.json());
  app.use(createCompetitorCollectionRouter({ service }));
  app.use((error, req, res, next) => res.status(error.status || 500).json({ error: error.message, code: error.code }));
  return app;
}
test("profile routes forward exact references and preserve target URL identity", async () => {
  const calls = [];
  const service = Object.fromEntries(["createNewProfileConfirmation", "createWatchTargetFromConfirmation", "createTargetProfileConfirmation", "saveTargetProfile"]
    .map(name => [name, async (...args) => { calls.push([name, ...args]); return { id: 9 }; }]));
  const app = appFor(service);
  await request(app).post("/profile-confirmations").send({ requestId: "r" }).expect(201);
  await request(app).post("/targets/confirmed").send({ target: { name: "a" }, confirmation: { lookupId: 4, expectedRevision: 0 } }).expect(201);
  await request(app).post("/targets/9/profile-confirmations").send({ requestId: "u" }).expect(201);
  await request(app).post("/targets/9/profile").send({ lookupId: 4, expectedProfileUid: null, expectedRevision: 0 }).expect(200);
  assert.deepEqual(calls, [
    ["createNewProfileConfirmation", { requestId: "r" }],
    ["createWatchTargetFromConfirmation", { name: "a" }, { lookupId: 4, expectedRevision: 0 }],
    ["createTargetProfileConfirmation", "9", { requestId: "u" }],
    ["saveTargetProfile", "9", { lookupId: 4, expectedProfileUid: null, expectedRevision: 0 }],
  ]);
});
test("invalid create envelope never invokes persistence", async () => {
  const app = appFor({ createWatchTargetFromConfirmation() { throw new Error("must not call"); } });
  for (const body of [{}, { target: {} }, { target: {}, confirmation: {}, profileUrl: "untrusted" }]) {
    await request(app).post("/targets/confirmed").send(body).expect(400);
  }
});
test("save conflict is not reported as success", async () => {
  const app = appFor({ async saveTargetProfile() { throw Object.assign(new Error("stale"), { status: 409, code: "PROFILE_REVISION_CONFLICT" }); } });
  const response = await request(app).post("/targets/9/profile").send({}).expect(409);
  assert.equal(response.body.code, "PROFILE_REVISION_CONFLICT");
  assert.equal(response.body.data, undefined);
});
