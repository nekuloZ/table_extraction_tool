const test = require("node:test");
const assert = require("node:assert/strict");
const { serializeWatchTarget } = require("../src/services/competitor-collection-service");
const { collectionTargetSelect } = require("../src/db/repositories/competitor-collection-repository-support");
test("target query joins only small confirmed profile fields by unique key", () => {
  const sql = collectionTargetSelect();
  assert.match(sql, /LEFT JOIN competitor_profiles profile ON profile.uid = target.confirmed_profile_uid/);
  assert.doesNotMatch(sql, /profile\.\*|profile\.raw_payload|LOWER\(.*name/);
});
test("target DTO returns exact profile reference without raw payload", () => {
  const result = serializeWatchTarget({ id: 1, profile_uid: "p", profile_revision: "7", confirmed_profile_url: "url", confirmed_profile_avatar: "avatar", raw_payload: { secret: true } });
  assert.deepEqual(result.confirmedProfile, { profileUid: "p", revision: "7", profileUrl: "url", avatar: "avatar" });
  assert.equal(result.raw_payload, undefined);
});
test("missing profile retains target with explicit null", () => {
  const result = serializeWatchTarget({ id: 1, confirmed_profile_uid: "missing" });
  assert.equal(result.id, 1);
  assert.equal(result.confirmedProfile, null);
});
