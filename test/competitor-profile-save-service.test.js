const assert = require("node:assert/strict");
const test = require("node:test");
const { createCompetitorCollectionService } = require("../src/services/competitor-collection-service");

test("new profile confirmation fixes expected identity without trusting profile metadata", async () => {
  const calls = [];
  const service = createCompetitorCollectionService({ browserSessionContainerService: {}, repository: {
    async createNewProfileConfirmation(input) { calls.push(input); return { id: 2, expected_profile_identity: input.expectedIdentity }; },
  } });
  const input = { requestId: "new-1", accountName: "目标", canonicalPlatformUid: "dy1", targetKind: "creator", collectionSessionId: 7 };
  assert.equal((await service.createNewProfileConfirmation(input)).purpose, "profile_confirmation");
  assert.deepEqual(calls[0].expectedIdentity, { targetKind: "creator", canonicalPlatformUid: "dy1" });
  for (const invalid of [{ ...input, profileUrl: "https://example.com" }, { ...input, targetKind: "unknown" },
    { ...input, canonicalPlatformUid: "" }, { ...input, requestId: "x".repeat(121) }]) {
    await assert.rejects(service.createNewProfileConfirmation(invalid), { code: "INVALID_PROFILE_CONFIRMATION_INPUT" });
  }
  assert.equal(calls.length, 1);
});

test("confirmation creation accepts only target and request references", async () => {
  const calls = [];
  const service = createCompetitorCollectionService({ browserSessionContainerService: {}, repository: {
    async createTargetProfileConfirmation(input) {
      calls.push(input);
      return { id: 1, watch_target_id: input.targetId, expected_profile_identity: { targetKind: "creator", canonicalPlatformUid: "dy" } };
    },
  } });
  const result = await service.createTargetProfileConfirmation(4, { requestId: "request-1" });
  assert.equal(result.purpose, "profile_confirmation");
  assert.equal(result.watchTargetId, 4);
  assert.deepEqual(calls, [{ targetId: 4, requestId: "request-1" }]);
  for (const input of [{ requestId: "" }, { requestId: "r", collectionSessionId: 99 },
    { requestId: "r", canonicalPlatformUid: "other" }, { requestId: "r", profileUrl: "https://example.com" }]) {
    await assert.rejects(service.createTargetProfileConfirmation(4, input), { code: "INVALID_PROFILE_CONFIRMATION_INPUT" });
  }
  assert.equal(calls.length, 1);
});

test("profile save passes references only, never client metadata", async () => {
  const calls = [];
  const service = createCompetitorCollectionService({ browserSessionContainerService: {}, repository: {
    async getIdentityLookup() { return { status: "succeeded", result_valid: true, profile_save_receipt: { targetId: 4 } }; },
    async saveConfirmedTargetProfile(input) { calls.push(input); return { targetId: input.targetId }; },
  } });
  const request = { lookupId: 10, expectedProfileUid: null, expectedRevision: 0 };
  assert.deepEqual(await service.saveTargetProfile(4, request), { targetId: 4 });
  assert.deepEqual(calls, [{ targetId: 4, ...request, avatarAsset: null }]);
  for (const input of [{ ...request, profileUrl: "https://untrusted.test" }, { ...request, avatar: "client image" },
    { ...request, expectedRevision: -1 }, { ...request, expectedRevision: "0" }, { lookupId: 10, expectedRevision: 0 }]) {
    await assert.rejects(service.saveTargetProfile(4, input), error => error.code === "INVALID_PROFILE_SAVE_INPUT");
  }
  assert.equal(calls.length, 1);
});

test("transaction errors reach caller unchanged", async () => {
  const failure = Object.assign(new Error("stale"), { code: "PROFILE_REVISION_CONFLICT" });
  const service = createCompetitorCollectionService({ browserSessionContainerService: {}, repository: {
    async getIdentityLookup() { return { status: "succeeded", result_valid: true, profile_save_receipt: { targetId: 4 } }; },
    async saveConfirmedTargetProfile() { throw failure; },
  } });
  await assert.rejects(service.saveTargetProfile(4, { lookupId: 10, expectedProfileUid: "profile-1", expectedRevision: 3 }), error => error === failure);
});
