const assert = require("node:assert/strict");
const test = require("node:test");
const { createCompetitorRepository } = require("../src/db/repositories/competitor-repository");
const { MIGRATION_GROUPS } = require("../src/db/migrations");

const input = { profileUid: "stored-profile", expectedRevision: "3", name: "目标", avatar: "", profileUrl: "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=page-1" };
const repository = createCompetitorRepository({ query() { throw new Error("must use the caller transaction"); } });

test("metadata update uses caller transaction and exact profile revision", async () => {
  let calls = 0;
  const row = { uid: input.profileUid, metadata_revision: "4" };
  const result = await repository.updateConfirmedProfileMetadata(input, { async query(sql, values) {
    calls++;
    assert.match(sql, /WHERE uid = \$1 AND metadata_revision = \$2::bigint/);
    assert.match(sql, /metadata_revision = metadata_revision \+ 1/);
    assert.match(sql, /avatar = COALESCE\(NULLIF\(\$4, ''\), avatar\)/);
    assert.doesNotMatch(sql, /overview|raw_payload|last_scraped_at|manual_tags|summary|douyin_account_id|INSERT|LOWER\(/);
    assert.deepEqual(values, [input.profileUid, "3", input.name, "", input.profileUrl, null, null]);
    return { rows: [row] };
  } });
  assert.equal(result, row);
  assert.equal(calls, 1);
});

test("stale or missing profile returns null without creating or matching another", async () => {
  let calls = 0;
  assert.equal(await repository.updateConfirmedProfileMetadata(input, { async query() { calls++; return { rows: [] }; } }), null);
  assert.equal(calls, 1);
});

test("save refuses implicit pool transaction", async () => {
  await assert.rejects(repository.updateConfirmedProfileMetadata(input), /transaction client/);
});

test("invalid identity and revision do not execute SQL", async () => {
  const executor = { query() { throw new Error("unexpected SQL"); } };
  for (const expectedRevision of [null, undefined, -1, 1.5, true, {}, "-1", "", "01", Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(repository.updateConfirmedProfileMetadata({ ...input, expectedRevision }, executor), /Invalid profile/);
  }
  await assert.rejects(repository.updateConfirmedProfileMetadata({ ...input, profileUid: " " }, executor), /Invalid profile/);
});

test("SQL failure propagates to caller transaction for rollback", async () => {
  const failure = new Error("database failure");
  await assert.rejects(repository.updateConfirmedProfileMetadata(input, { async query() { throw failure; } }), error => error === failure);
});

test("new migration is additive, nullable association and no historical backfill", () => {
  const group = MIGRATION_GROUPS.find(group => group.name === "competitor_profile_metadata");
  assert.equal(group.name, "competitor_profile_metadata");
  const sql = group.migrations.join("\n");
  assert.match(sql, /metadata_revision BIGINT NOT NULL DEFAULT 0/);
  assert.match(sql, /confirmed_profile_uid TEXT\s+REFERENCES competitor_profiles\(uid\) ON DELETE SET NULL/);
  assert.match(sql, /WHERE confirmed_profile_uid IS NOT NULL/);
  assert.doesNotMatch(sql, /UPDATE competitor|DELETE FROM|DROP |LOWER\(name/);
});
