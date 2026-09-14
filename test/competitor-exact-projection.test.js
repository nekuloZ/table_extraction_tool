const test = require("node:test");
const assert = require("node:assert/strict");
const { createCompetitorService } = require("../src/services/competitor-service");
const { createCompetitorRepository } = require("../src/db/repositories/competitor-repository");

const payload = { opened: { uid: "page-id", name: "same name", profileUrl: "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=page-id" }, overview: {}, sceneTable: {} };

test("exact projection updates only collection fields by stored key", async () => {
  let calls = 0;
  const repo = createCompetitorRepository({ async query(sql, args) {
    calls++;
    assert.match(sql, /WHERE uid = \$1 AND metadata_revision > 0/);
    assert.doesNotMatch(sql, /INSERT|DELETE|LOWER\(|name\s*=|avatar\s*=|profile_url\s*=|metadata_revision\s*=/);
    assert.equal(args[0], "stored-key");
    return { rows: [{ uid: "stored-key" }] };
  } });
  assert.equal((await repo.updateCollectedProfile("stored-key", {})).uid, "stored-key");
  assert.equal(calls, 1);
});

test("claim key wins over result identity and payload projection hints", async () => {
  const service = createCompetitorService({ repository: {
    async upsertProfile() { throw new Error("fuzzy matching forbidden"); },
    async updateCollectedProfile(uid) { assert.equal(uid, "stored-key"); return { uid }; },
    async upsertSessions(rows) { assert.ok(rows.every(row => row.profileUid === "stored-key")); return []; },
  } });
  const result = await service.importPayload({ ...payload, confirmedProfile: { profileUid: "attacker" } }, { profileUid: "stored-key" });
  assert.equal(result.profile.uid, "stored-key");
});

test("missing confirmed profile never creates a profile or writes sessions", async () => {
  const service = createCompetitorService({ repository: {
    async updateCollectedProfile() { return null; },
    async upsertProfile() { throw new Error("must not insert"); },
    async upsertSessions() { throw new Error("must not write sessions"); },
  } });
  await assert.rejects(service.importPayload(payload, { profileUid: "deleted" }), { code: "CONFIRMED_PROFILE_MISSING" });
});

test("legacy payload cannot opt into trusted projection context", async () => {
  const service = createCompetitorService({ repository: {
    async upsertProfile() { return { uid: "legacy" }; },
    async updateCollectedProfile() { throw new Error("untrusted context"); },
    async upsertSessions() { return []; },
  } });
  assert.equal((await service.importPayload({ ...payload, confirmedProfile: { profileUid: "other" } })).profile.uid, "legacy");
});
