const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { Readable } = require("node:stream");
const express = require("express");
const request = require("supertest");
const { createR2Storage } = require("../src/storage/r2");
const { createCompetitorAvatarService, downloadAvatar, validateAvatarUrl, inspectAvatar, publicLookup, MAX_AVATAR_BYTES } = require("../src/services/competitor-avatar-service");
const { createCompetitorCollectionService } = require("../src/services/competitor-collection-service");
const { createCompetitorCollectionRouter } = require("../src/routes/competitor-collection");
const { MIGRATION_GROUPS } = require("../src/db/migrations");
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVQImWOokNOtkNNlgFAAFo4DDeBZ0YkAAAAASUVORK5CYII=", "base64");
const jpeg = Buffer.from("/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAACAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABAb/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCRgDLJ/9k=", "base64");
const webp = Buffer.from("UklGRjQAAABXRUJQVlA4ICgAAABwAQCdASoCAAIAAUAmJaACdAFAAAD+98RdJdLkN/+Zo/+SP/YHqoAA", "base64");
const sourceUrl = "https://p3-sign.douyinpic.com/aweme/avatar.png?x-expires=100&x-signature=private";

function fakeGet(replies, visited = []) {
  return (url, options, callback) => {
    visited.push(url.href);
    assert.equal(options.family, 4);
    assert.equal(typeof options.lookup, "function");
    assert.equal(options.headers.Cookie, undefined);
    const req = new EventEmitter();
    req.destroy = error => { if (error) queueMicrotask(() => req.emit("error", error)); };
    const reply = replies.shift();
    if (reply !== "timeout") queueMicrotask(() => {
      const response = Readable.from(reply.chunks || [reply.body || png]);
      response.statusCode = reply.status || 200;
      response.headers = reply.headers || { "content-type": "image/png" };
      callback(response);
    });
    return req;
  };
}

test("avatar downloader accepts verified image and validates every redirect", async () => {
  const visited = [];
  const image = await downloadAvatar(sourceUrl, { get: fakeGet([
    { status: 302, headers: { location: "https://p26-sign.douyinpic.com/avatar.png" } }, {},
  ], visited) });
  assert.deepEqual(image.buffer, png);
  assert.equal(image.contentType, "image/png");
  assert.equal(visited.length, 2);
  const unsafe = [];
  await assert.rejects(downloadAvatar(sourceUrl, { get: fakeGet([
    { status: 302, headers: { location: "http://127.0.0.1/private" } },
  ], unsafe) }), { code: "AVATAR_URL_REJECTED" });
  assert.equal(unsafe.length, 1);
});

test("avatar URLs reject non-CDN, credentials, ports, protocols and lookalike domains", () => {
  for (const value of ["http://p3.douyinpic.com/a", "https://127.0.0.1/a", "https://p3.douyinpic.com.evil.test/a",
    "https://user:pass@p3.douyinpic.com/a", "https://p3.douyinpic.com:444/a", "https://p3.douyinpic.com/a#x",
    "data:image/png;base64,AAA", "/avatar", "https://example.com/a"]) {
    assert.throws(() => validateAvatarUrl(value), { code: "AVATAR_URL_REJECTED" });
  }
  assert.equal(validateAvatarUrl(sourceUrl).hostname, "p3-sign.douyinpic.com");
});

test("DNS filtering pins public IPv4 and rejects private or mixed answers", async t => {
  const dns = require("node:dns");
  let addresses;
  t.mock.method(dns, "lookup", (host, options, callback) => callback(null, addresses));
  const lookup = all => new Promise((resolve, reject) => publicLookup("p3.douyinpic.com", { all }, (error, value, family) => error ? reject(error) : resolve({ value, family })));
  for (const ip of ["127.0.0.1", "10.0.0.1", "169.254.169.254", "192.168.1.1", "172.16.0.1", "100.64.0.1", "0.0.0.0"]) {
    addresses = [{ address: "8.8.8.8", family: 4 }, { address: ip, family: 4 }];
    await assert.rejects(lookup(true), { code: "AVATAR_URL_REJECTED" });
  }
  addresses = [{ address: "8.8.8.8", family: 4 }];
  assert.deepEqual(await lookup(true), { value: addresses, family: undefined });
  assert.deepEqual(await lookup(false), { value: "8.8.8.8", family: 4 });
});

test("avatar download rejects expired, oversized, disguised and non-image responses", async () => {
  for (const reply of [{ status: 403 }, { headers: { "content-type": "text/html" } },
    { body: Buffer.from("<svg></svg>") }, { headers: { "content-type": "image/jpeg" } },
    { headers: { "content-type": "image/png", "content-length": String(MAX_AVATAR_BYTES + 1) } },
    { chunks: [png, Buffer.alloc(MAX_AVATAR_BYTES)] }]) {
    await assert.rejects(downloadAvatar(sourceUrl, { get: fakeGet([reply]) }), error => error.code.startsWith("AVATAR_"));
  }
  await assert.rejects(downloadAvatar(sourceUrl, { get: fakeGet(["timeout"]), timeoutMs: 10 }), { code: "AVATAR_DOWNLOAD_TIMEOUT" });
  await assert.rejects(downloadAvatar(sourceUrl, { get: fakeGet(Array.from({ length: 3 }, () => ({ status: 302, headers: { location: sourceUrl } }))) }),
    { code: "AVATAR_REDIRECT_LIMIT" });
  await assert.rejects(inspectAvatar(Buffer.alloc(0)), { code: "AVATAR_IMAGE_REJECTED" });
});

function fixture({ kind = "creator", download = async () => ({ buffer: png }), storageFailure = false } = {}) {
  const objects = new Map();
  let writes = 0;
  const storage = createR2Storage({ encryptionKey: Buffer.alloc(32, 7).toString("base64"), bucket: "isolated-test", prefix: "avatar-test" }, {
    client: {
      async putObject(bucket, key, bytes) { if (storageFailure) throw new Error("provider secret"); objects.set(key, bytes); },
      async getObject(bucket, key) { return Readable.from([objects.get(key)]); },
    },
  });
  const lookup = { id: 10, status: "succeeded", result_valid: true, collection_session_id: 8, executor_device_id: "device1", watch_target_id: 4,
    expected_profile_identity: { targetKind: kind, canonicalPlatformUid: "account1" },
    confirmed_profile: { name: "目标", targetKind: kind, canonicalPlatformUid: "account1", douyinAccountId: "account1",
      pageUid: "page1", profileUrl: "https://buyin.jinritemai.com/dashboard/servicehall/daren-profile?uid=page1", avatar: sourceUrl } };
  const target = { id: 4, collection_session_id: 8, target_kind: kind, canonical_platform_uid: "account1" };
  let savedAsset = null;
  const repository = {
    async getIdentityLookup() { return lookup; },
    async getCollectionWatchTarget() { return target; },
    async getCollectionSession() { return { id: 8, status: "ready", protocol_version: 3, owner_device_id: "device1" }; },
    async saveConfirmedTargetProfile(input) {
      if (lookup.profile_save_receipt) return lookup.profile_save_receipt;
      writes++;
      savedAsset = input.avatarAsset;
      lookup.profile_save_receipt = { profileUid: "profile1", targetId: 4, revision: "2" };
      return lookup.profile_save_receipt;
    },
    async getProfileAvatarAsset(uid) { return uid === "profile1" && savedAsset ? { avatar_object_key: savedAsset.objectKey, avatar_content_type: savedAsset.contentType } : null; },
  };
  const service = createCompetitorCollectionService({ repository, browserSessionContainerService: {},
    avatarService: createCompetitorAvatarService({ storage, download }) });
  const app = express();
  app.use("/api/competitors/collection", createCompetitorCollectionRouter({ service }));
  app.use((error, req, res, next) => res.status(error.status || 500).json({ error: error.message, code: error.code }));
  return { service, lookup, target, repository, objects, app, writes: () => writes };
}
const saveInput = { lookupId: 10, expectedProfileUid: "profile1", expectedRevision: 1 };

for (const kind of ["creator", "enterprise"]) test(`${kind}: confirmed image is encrypted in R2 and served without source URL`, async () => {
  let downloads = 0;
  const f = fixture({ kind, download: async () => { if (++downloads > 1) throw new Error("source expired"); return { buffer: png }; } });
  const receipt = await f.service.saveTargetProfile(4, saveInput);
  assert.equal(f.objects.size, 1);
  assert.notDeepEqual([...f.objects.values()][0], png, "actual R2 module encrypts the image");
  assert.deepEqual(await f.service.saveTargetProfile(4, saveInput), receipt);
  assert.equal(downloads, 1, "idempotent save never redownloads");
  const response = await request(f.app).get("/api/competitors/collection/avatars/profile1").expect(200);
  assert.deepEqual(response.body, png);
  assert.equal(response.headers["content-type"], "image/png");
  assert.equal(response.headers["x-content-type-options"], "nosniff");
  assert.equal(response.headers["cache-control"], "private, no-cache");
  assert.equal(downloads, 1, "read does not contact the CDN");
  await request(f.app).get("/api/competitors/collection/avatars/missing").expect(404);
});

test("download/storage failure does not invoke metadata save or leak provider details", async () => {
  for (const options of [{ storageFailure: true }, { download: async () => { throw new Error(sourceUrl); } }]) {
    const f = fixture(options);
    await assert.rejects(f.service.saveTargetProfile(4, saveInput), error => {
      assert.equal(error.code, "AVATAR_SAVE_FAILED");
      assert.doesNotMatch(error.message, /private|secret|https:/);
      return true;
    });
    assert.equal(f.writes(), 0);
  }
});

test("truncated avatar pixels are rejected before object upload and profile save", async () => {
  // Preserve the IHDR dimensions and the start of IDAT, but truncate pixel data.
  // Exercise the real downloader and services with only external I/O replaced.
  const f = fixture({
    download: url => downloadAvatar(url, { get: fakeGet([{ body: png.subarray(0, png.indexOf("IDAT") + 6) }]) }),
  });
  let failure;
  try { await f.service.saveTargetProfile(4, saveInput); }
  catch (error) { failure = error; }
  assert.deepEqual({
    code: failure?.code || null,
    uploadedObjects: f.objects.size,
    metadataWrites: f.writes(),
  }, {
    code: "AVATAR_IMAGE_REJECTED",
    uploadedObjects: 0,
    metadataWrites: 0,
  });
});

for (const [contentType, buffer] of [["image/png", png], ["image/jpeg", jpeg], ["image/webp", webp]]) {
  test(`${contentType}: complete pixels survive download, encrypted storage and HTTP read`, async () => {
    const f = fixture({ download: url => downloadAvatar(url, {
      get: fakeGet([{ body: buffer, headers: { "content-type": contentType } }]),
    }) });
    await f.service.saveTargetProfile(4, saveInput);
    const response = await request(f.app).get("/api/competitors/collection/avatars/profile1").expect(200);
    assert.equal(response.headers["content-type"], contentType);
    assert.deepEqual(response.body, buffer, "validation does not transcode the original image");
    assert.equal(f.objects.size, 1);
    assert.equal(f.writes(), 1);
  });
}

test("corrupt pixel data cannot replace a previously saved avatar", async () => {
  const corrupt = Buffer.from(png);
  corrupt[png.indexOf("IDAT") + 4] ^= 0xff;
  // Header-only checks still succeed; the pixel decoder must reject the update.
  assert.deepEqual(require("image-size").imageSize(corrupt), require("image-size").imageSize(png));
  const replies = [{ body: png }, { body: corrupt }];
  const f = fixture({ download: url => downloadAvatar(url, { get: fakeGet(replies) }) });
  await f.service.saveTargetProfile(4, saveInput);
  const oldAsset = await f.repository.getProfileAvatarAsset("profile1");
  f.lookup.profile_save_receipt = null;
  f.lookup.confirmed_profile.avatar = "https://p3-sign.douyinpic.com/new-avatar.png";
  await assert.rejects(f.service.saveTargetProfile(4, { ...saveInput, expectedRevision: 2 }), { code: "AVATAR_IMAGE_REJECTED" });
  assert.equal(f.objects.size, 1);
  assert.equal(f.writes(), 1);
  assert.deepEqual(await f.repository.getProfileAvatarAsset("profile1"), oldAsset);
  const response = await request(f.app).get("/api/competitors/collection/avatars/profile1").expect(200);
  assert.deepEqual(response.body, png);
});

test("full avatar validation retains byte and dimension limits", async () => {
  await assert.rejects(inspectAvatar(Buffer.alloc(MAX_AVATAR_BYTES + 1)), { code: "AVATAR_IMAGE_REJECTED" });
  for (const [width, height] of [[4097, 1], [1, 4097]]) {
    const buffer = await require("sharp")({ create: { width, height, channels: 3, background: "red" } }).png().toBuffer();
    await assert.rejects(inspectAvatar(buffer), { code: "AVATAR_IMAGE_REJECTED" });
  }
});

test("missing avatar preserves old image; invalid or mismatched confirmation never downloads", async () => {
  const f = fixture({ download() { throw new Error("must not download"); } });
  f.lookup.confirmed_profile.avatar = "";
  await f.service.saveTargetProfile(4, saveInput);
  assert.equal(f.objects.size, 0);
  for (const mutate of [f => { f.lookup.result_valid = false; }, f => { f.lookup.watch_target_id = 99; },
    f => { f.lookup.executor_device_id = "other"; }, f => { f.lookup.confirmed_profile.canonicalPlatformUid = "other"; }]) {
    const bad = fixture({ download() { throw new Error("must not download"); } }); mutate(bad);
    await assert.rejects(bad.service.saveTargetProfile(4, saveInput), error => error.status === 409);
    assert.equal(bad.writes(), 0);
  }
});

test("avatar asset fields cannot be supplied by Web and migration never backfills old URLs", async () => {
  const f = fixture();
  await assert.rejects(f.service.saveTargetProfile(4, { ...saveInput, avatarAsset: { objectKey: "secret" } }), { code: "INVALID_PROFILE_SAVE_INPUT" });
  const sql = MIGRATION_GROUPS.find(group => group.name === "competitor_avatar_storage").migrations.join("\n");
  assert.match(sql, /ADD COLUMN IF NOT EXISTS avatar_object_key TEXT/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS avatar_content_type TEXT/);
  assert.doesNotMatch(sql, /UPDATE |DELETE |DROP /);
});
