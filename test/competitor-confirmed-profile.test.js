const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { parsePersistentProfileUrl: parse } = require("../extensions/qianchuan-material-capture/competitor-profile-url");
const { normalizeConfirmedProfile: normalize } = require("../src/domain/competitor-confirmed-profile");
const { resolveTargetProfileConfirmation: resolve } = require("../src/domain/competitor-confirmed-profile");
const base = "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile";
const valid = { name: "目标", targetKind: "creator", canonicalPlatformUid: "dy-account", douyinAccountId: "dy-account", pageUid: "page_123", profileUrl: `${base}?uid=page_123`, avatar: "https://example.com/avatar.png" };

test("save resolves only final server-held result for exact target and session", () => {
  const target = { id: 4, collection_session_id: 8, target_kind: "creator", canonical_platform_uid: "dy-account" };
  const lookup = { watch_target_id: 4, collection_session_id: 8, status: "succeeded", result_valid: true, confirmed_profile: valid };
  assert.deepEqual(resolve(target, lookup), valid);
  for (const change of [{ result_valid: false }, { result_valid: "true" }, { status: "claimed" }, { watch_target_id: null },
    { watch_target_id: 9 }, { collection_session_id: 7 }, { confirmed_profile: null },
    { confirmed_profile: { ...valid, canonicalPlatformUid: "other" } }, { confirmed_profile: { ...valid, targetKind: "enterprise" } }]) {
    assert.throws(() => resolve(target, { ...lookup, ...change }), error => error.status === 409);
  }
  assert.throws(() => resolve({ ...target, deleted_at: "2026-09-14" }, lookup), { code: "PROFILE_TARGET_UNAVAILABLE" });
  assert.throws(() => resolve(target, { ...lookup, confirmed_profile: undefined, candidates: [valid] }));
});

test("final URL normalizes an optional trailing slash, retaining only exact page identity", () => {
  assert.deepEqual(parse(`${base}/?uid=page_123`), { uid: "page_123", profileUrl: valid.profileUrl });
});

for (const value of [null, {}, "", `/dashboard/servicehall/daren-profile?uid=1`,
  `${base}?uid=`, `${base}?uid=1&uid=2`, `${base}?uid=1&token=secret`,
  `${base}?uid=1#token`, `${base}?uid=a%20b`, `${base}?uid=../bad`,
  `${base}/wrong?uid=1`, `${base}?uid=${"a".repeat(1025)}`,
  base.replace("https:", "http:") + "?uid=1",
  base.replace("buyin.jinritemai.com", "buyin.jinritemai.com.evil.test") + "?uid=1",
  base.replace("https://", "https://user:secret@") + "?uid=1",
  base.replace(".com/", ".com:444/") + "?uid=1",
  "https://buyin.jinritemai.com/index/xdLogin/?target_url=secret",
  `${base}?uid=1\n`, `${base}?uid=1\\bad`]) {
  test(`invalid final URL case ${JSON.stringify(value)}`, () => assert.equal(parse(value), null));
}

test("same source is usable as browser global without Node require", () => {
  const context = vm.createContext({ URL });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../extensions/qianchuan-material-capture/competitor-profile-url.js"), "utf8"), context);
  assert.equal(context.CompetitorProfileUrl.parsePersistentProfileUrl(valid.profileUrl).profileUrl, valid.profileUrl);
});

test("confirmed metadata keeps distinct page and account identifiers", () => {
  assert.deepEqual(normalize(valid), valid);
});

for (const length of [263, 1024]) {
  test(`opaque page UID length ${length} works in browser and server normalization`, () => {
    const pageUid = "a".repeat(length);
    const profileUrl = `${base}?uid=${pageUid}`;
    assert.equal(parse(profileUrl).uid, pageUid);
    assert.deepEqual(normalize({ ...valid, pageUid, profileUrl }), { ...valid, pageUid, profileUrl });
    const context = vm.createContext({ URL });
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../extensions/qianchuan-material-capture/competitor-profile-url.js"), "utf8"), context);
    assert.equal(context.CompetitorProfileUrl.parsePersistentProfileUrl(profileUrl).uid, pageUid);
    assert.throws(() => normalize({ ...valid, pageUid, profileUrl, canonicalPlatformUid: "a".repeat(121) }),
      { code: "CONFIRMED_PROFILE_IDENTITY_MISSING" });
  });
}

test("normalization rejects identity gaps rather than guessing by name", () => {
  for (const input of [null, {}, { ...valid, pageUid: "other" }, { ...valid, canonicalPlatformUid: "" }, { ...valid, targetKind: "unknown" }, { ...valid, name: "" }]) {
    assert.throws(() => normalize(input), error => error.status === 409 && Boolean(error.code));
  }
});

test("enterprise Author ID is not relabeled as a Douyin account ID", () => {
  const result = normalize({ ...valid, targetKind: "enterprise", canonicalPlatformUid: "author-1", douyinAccountId: "" });
  assert.equal(result.canonicalPlatformUid, "author-1");
  assert.equal(result.douyinAccountId, "");
  assert.equal(result.pageUid, "page_123");
});

test("optional avatar failure does not block confirmed profile", () => {
  for (const avatar of [null, "", "broken", "data:image/png;base64,abc", "javascript:alert(1)", "https://user:secret@example.com/a"]) {
    assert.equal(normalize({ ...valid, avatar }).avatar, "");
  }
});

test("errors never include login parameters or rejected input", () => {
  assert.throws(() => normalize({ ...valid, profileUrl: `${base}?uid=1&token=private-value` }), error => {
    assert.equal(error.code, "INVALID_CONFIRMED_PROFILE_URL");
    assert.doesNotMatch(error.message, /private-value|token=/);
    return true;
  });
});
